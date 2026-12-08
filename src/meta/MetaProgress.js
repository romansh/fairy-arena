// What a round leaves behind once it is over: the Fairy Dust reward (with the daily gift on the
// first round of the day), the best round, the looks bought with the dust. Game owns one instance
// and calls it at round start / round end / on a pick in the title-screen strip; everything that
// is not DOM or scene work lives here.

import { ProfileStore } from './Profile.js';
import { computeRoundReward } from './Rewards.js';
import { getDailyGiftState, isDayKey, localDayKey } from './DailyGift.js';
import { FAIRY_LOOKS, buildLookStripModel, getFairyLook, getNextLookProgress, pickFairyLook } from './Cosmetics.js';
import { formatDailyGiftHint, formatDailyGiftStatus, formatRewardHint } from '../ui/roundReward.js';

// Analytics event names (snake_case like the funnel events).
export const META_EVENTS = Object.freeze({
  ROUND_REWARD: 'round_reward',
  LOOK_UNLOCK: 'cosmetic_unlock',
  LOOK_SELECT: 'cosmetic_select',
  ENDLESS_ROUND: 'endless_round',
  DAILY_GIFT: 'daily_gift',
});

export class MetaProgress {
  /**
   * @param {object} options
   * @param {object|null} options.storage        platform.storage (or any getItem / setItem store)
   * @param {object|null} [options.legacyStorage] the page's localStorage, copied from once when `storage` has no profile
   * @param {object|null} [options.analytics]    { track(name, props) }
   * @param {() => string|null} [options.today] today's local day ('YYYY-MM-DD'); anything else turns the daily gift off
   */
  constructor({ storage = null, legacyStorage = null, analytics = null, looks = FAIRY_LOOKS, today = () => localDayKey() } = {}) {
    this.profile = new ProfileStore(storage, { legacyStorage });
    this.analytics = analytics;
    this.looks = looks;
    this._today = typeof today === 'function' ? today : () => null;
    this._roundSerial = 0;
    this._lastReward = null;
  }

  /** The runtime look of the selected cosmetic (see Cosmetics.getFairyLook). */
  get look() {
    return getFairyLook(this.profile.selected, this.looks);
  }

  /** A new round attempt starts: the next settleRound pays again. */
  beginRound() {
    this._roundSerial += 1;
  }

  /**
   * A rewarded revive took the loss back and the same round goes on: when it ends it is settled
   * again, paying only what the longer round adds to what the loss already paid.
   */
  resumeRound() {
    const last = this._lastReward;
    if (last && last.serial === this._roundSerial) last.resumed = true;
  }

  /** The daily gift today (see DailyGift.getDailyGiftState), or null while it is off. */
  dailyGiftState() {
    const today = this._today();
    return isDayKey(today) ? { ...getDailyGiftState(this.profile.data, today), day: today } : null;
  }

  /**
   * The round is over (won or lost): pays its Fairy Dust and records it. Pays once per round
   * attempt; a second call returns the first result (unless resumeRound reopened it). The first
   * round settled on a day also takes the daily gift (`daily` in the result).
   */
  settleRound({ won = false, roundNumber = 1, stats = {}, score = 0 } = {}) {
    const last = this._lastReward;
    const sameAttempt = Boolean(last) && last.serial === this._roundSerial;
    if (sameAttempt && last.resumed !== true) return last;
    const reward = computeRoundReward({ won, roundNumber, ...stats });
    const roundPaid = sameAttempt ? last.roundPaid : 0;
    // A revived round settled again took its gift (if any) the first time.
    const gift = sameAttempt ? null : this.dailyGiftState();
    const daily = gift?.ready ? { day: gift.day, streak: gift.streakDay, amount: gift.amount } : null;
    const result = this.profile.recordRound({
      won,
      roundNumber,
      score,
      reward: Math.max(0, reward.total - roundPaid) + (daily?.amount ?? 0),
      repeat: sameAttempt, // the round was counted when it was first settled
      daily,
    });
    const dailyAdded = Math.min(daily?.amount ?? 0, result.added);
    const keptDaily = sameAttempt ? last.daily : (daily ? { streak: daily.streak, amount: dailyAdded } : null);
    const newRoundPaid = roundPaid + result.added - dailyAdded;
    this._lastReward = {
      serial: this._roundSerial,
      round: Math.max(1, Math.round(roundNumber) || 1),
      won: won === true,
      amount: newRoundPaid + (keptDaily?.amount ?? 0),
      roundPaid: newRoundPaid,
      daily: keptDaily,
      breakdown: reward,
      newBestRound: sameAttempt ? last.newBestRound : result.newBestRound,
      previousBestRound: sameAttempt ? last.previousBestRound : result.previousBestRound,
    };
    this.analytics?.track?.(META_EVENTS.ROUND_REWARD, {
      round: this._lastReward.round,
      won: this._lastReward.won,
      amount: result.added,
      balance: result.balance,
    });
    if (daily) this.analytics?.track?.(META_EVENTS.DAILY_GIFT, { streak: daily.streak, amount: dailyAdded });
    return this._lastReward;
  }

  /** The reward of the round that ended last, or null before the first one. */
  getLastReward() {
    const last = this._lastReward;
    if (!last) return null;
    return { round: last.round, won: last.won, amount: last.amount, total: last.amount };
  }

  /**
   * What the reward line shows for `record` (default: the last reward): the amount and a hint,
   * the daily gift in it when this round took one, otherwise how far the next look is.
   */
  rewardView(record = this._lastReward) {
    if (!record) return null;
    return {
      amount: record.amount,
      hint: record.daily?.amount > 0
        ? formatDailyGiftHint(record.daily)
        : formatRewardHint(getNextLookProgress(this.profile.data, this.looks)),
    };
  }

  /** The new best round to celebrate on the loss screen, or 0. Round 1 is not a record worth a line. */
  newBestRoundOf(record = this._lastReward) {
    return record?.newBestRound && record.round > 1 ? record.round : 0;
  }

  /** The title-screen strip: the looks (Cosmetics.buildLookStripModel) and the daily gift line. */
  stripModel() {
    return { ...buildLookStripModel(this.profile.data, this.looks), daily: formatDailyGiftStatus(this.dailyGiftState()) };
  }

  /** A click on a look in the strip: select / buy / nothing (see Cosmetics.pickFairyLook). */
  pickLook(id) {
    const result = pickFairyLook(this.profile, id, this.looks);
    if (result.action === 'bought') {
      this.analytics?.track?.(META_EVENTS.LOOK_UNLOCK, { id, price: result.price, balance: this.profile.balance });
    }
    if (result.action === 'bought' || (result.action === 'selected' && result.changed)) {
      this.analytics?.track?.(META_EVENTS.LOOK_SELECT, { id });
    }
    return result;
  }

  noteEndlessRound(roundNumber) {
    this.analytics?.track?.(META_EVENTS.ENDLESS_ROUND, { round: Math.round(roundNumber) || 0 });
  }

  /** The profile store became authoritative (portal SDK ready): see ProfileStore.reconcile. */
  reconcile() {
    return this.profile.reconcile();
  }
}
