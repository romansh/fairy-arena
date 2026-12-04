// What a round leaves behind once it is over: the Fairy Dust reward, the best round, the looks
// bought with the dust. Game owns one instance and calls it at round start / round end / on a
// pick in the title-screen strip; everything that is not DOM or scene work lives here.

import { ProfileStore } from './Profile.js';
import { computeRoundReward } from './Rewards.js';
import { FAIRY_LOOKS, buildLookStripModel, getFairyLook, getNextLookProgress, pickFairyLook } from './Cosmetics.js';
import { formatRewardHint } from '../ui/roundReward.js';

// Analytics event names (snake_case like the funnel events).
export const META_EVENTS = Object.freeze({
  ROUND_REWARD: 'round_reward',
  REWARD_DOUBLED: 'round_reward_doubled',
  DOUBLE_OFFERED: 'double_reward_offered',
  LOOK_UNLOCK: 'cosmetic_unlock',
  LOOK_SELECT: 'cosmetic_select',
  ENDLESS_ROUND: 'endless_round',
});

export class MetaProgress {
  /**
   * @param {object} options
   * @param {object|null} options.storage        platform.storage (or any getItem / setItem store)
   * @param {object|null} [options.legacyStorage] the page's localStorage, copied from once when `storage` has no profile
   * @param {object|null} [options.analytics]    { track(name, props) }
   */
  constructor({ storage = null, legacyStorage = null, analytics = null, looks = FAIRY_LOOKS } = {}) {
    this.profile = new ProfileStore(storage, { legacyStorage });
    this.analytics = analytics;
    this.looks = looks;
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

  /**
   * The round is over (won or lost): pays its Fairy Dust and records it. Pays once per round
   * attempt; a second call returns the first result (unless resumeRound reopened it).
   */
  settleRound({ won = false, roundNumber = 1, stats = {}, score = 0 } = {}) {
    const last = this._lastReward;
    const sameAttempt = Boolean(last) && last.serial === this._roundSerial;
    if (sameAttempt && last.resumed !== true) return last;
    const reward = computeRoundReward({ won, roundNumber, ...stats });
    const paid = sameAttempt ? last.amount : 0;
    const result = this.profile.recordRound({
      won,
      roundNumber,
      score,
      reward: Math.max(0, reward.total - paid),
      repeat: sameAttempt, // the round was counted when it was first settled
    });
    this._lastReward = {
      serial: this._roundSerial,
      round: Math.max(1, Math.round(roundNumber) || 1),
      won: won === true,
      amount: paid + result.added,
      bonus: 0,
      doubled: false,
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
    return this._lastReward;
  }

  /** The reward of the round that ended last, or null before the first one. */
  getLastReward() {
    const last = this._lastReward;
    if (!last) return null;
    return { round: last.round, won: last.won, amount: last.amount, bonus: last.bonus, doubled: last.doubled, total: last.amount + last.bonus };
  }

  /**
   * Pays the last round's reward a second time (the rewarded-ad bonus). Once per round: later
   * calls return 0. Returns the bonus actually granted.
   */
  doubleLastReward() {
    const last = this._lastReward;
    if (!last || last.doubled || !(last.amount > 0)) return 0;
    const bonus = this.profile.earn(last.amount);
    last.doubled = true;
    last.bonus = bonus;
    this.analytics?.track?.(META_EVENTS.REWARD_DOUBLED, { round: last.round, bonus, balance: this.profile.balance });
    return bonus;
  }

  /** What the reward line shows for `record` (default: the last reward). */
  rewardView(record = this._lastReward) {
    if (!record) return null;
    return {
      amount: record.amount,
      doubled: record.doubled === true,
      hint: formatRewardHint(getNextLookProgress(this.profile.data, this.looks)),
    };
  }

  /** The new best round to celebrate on the loss screen, or 0. Round 1 is not a record worth a line. */
  newBestRoundOf(record = this._lastReward) {
    return record?.newBestRound && record.round > 1 ? record.round : 0;
  }

  stripModel() {
    return buildLookStripModel(this.profile.data, this.looks);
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
