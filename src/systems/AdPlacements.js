// Ad placement policy: WHEN an ad may be requested. Pure state, no timers, no platform access:
// Game feeds it what happens (gameplay time, round ends, round starts, ads shown) and asks it
// two questions. The portal applies its own ad cooldown; nothing here adds a second timer.
//
// Vocabulary
//  - break:   the time between two rounds. It starts when a round is decided (won, or lost on the
//             last life) and ends when the next round (or retry) starts, or when a revive carries
//             the same round on.
//  - round:   one attempt. A retry after a loss is a new round, a revive is not.
//
// Midgame rules (canRequestMidgame)
//  - only inside a break, never while the player is in control of the fairy;
//  - not before the player has finished a round AND has played MIN_SESSION_GAMEPLAY_SEC in this session;
//  - not in a break where a rewarded ad was already shown, and not in the break that ends a round
//    the player continued with a rewarded revive (it also keeps two ads from following each other
//    within seconds when the revived player is caught again at once);
//  - not in a break whose round offered the rewarded revive, watched or not. CrazyGames: "It's not
//    allowed to combine a midgame ad between levels with a rewarded to keep playing the current
//    level" (docs.crazygames.com/requirements/ads/): between two rounds there is either the revive
//    offer or a midgame ad before the retry, never both;
//  - at most one request per break; otherwise every break is eligible.
//
// Rewarded revive rules (canOfferRevive)
//  - ads must be available and not blocked (the adblock check is resolved once, early, and cached);
//  - at most one offer per round.
//
// Rewarded round-boost rules (canOfferRoundBoost: a second boost for the next round, for an ad,
// offered after the player took the free one)
//  - ads available and not blocked, as above;
//  - only in the break after a won round, at most one offer per break.

/** Seconds of actual play (the player in control, game not paused) before the first midgame ad. */
export const MIN_SESSION_GAMEPLAY_SEC = 45;

/**
 * Loss screen countdown while the revive offer is up (it is 2.5 s without one): long enough to read the
 * button and reach it. The countdown still runs; Space / Enter / a click elsewhere still retry at once.
 */
export const REVIVE_OFFER_COUNTDOWN_SEC = 4.5;

/** After a declined offer the countdown keeps at least this long, so the note can be read. */
export const REVIVE_DECLINED_MIN_COUNTDOWN_SEC = 1.5;

/**
 * How long the round-clear overlay stays up while the free round-boost cards are on it (it is
 * ROUND_RESET_DELAY_MS, 2.8 s, without them): time to read three short cards and pick one.
 */
export const ROUND_BOOST_OFFER_SHOW_MS = 6000;

/** After the free pick, how long the two cards left stay offered for an ad. */
export const ROUND_BOOST_SECOND_SHOW_MS = 4500;

/** After the boost ad settled, the overlay stays this long so the result can be read. */
export const ROUND_BOOST_RESULT_SHOW_MS = 1600;

export const MIDGAME_PLACEMENTS = Object.freeze({
  WIN: 'round_win',
  RETRY: 'round_retry',
});

export const REWARDED_PLACEMENTS = Object.freeze({
  REVIVE: 'revive',
  ROUND_BOOST: 'round_boost',
});

function finiteNonNegative(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

export class AdPlacements {
  /** @param {{ minGameplaySec?: number }} [options] */
  constructor({ minGameplaySec = MIN_SESSION_GAMEPLAY_SEC } = {}) {
    this.minGameplaySec = finiteNonNegative(minGameplaySec, MIN_SESSION_GAMEPLAY_SEC);
    this._gameplaySec = 0;
    this._roundsFinished = 0;
    this._breakKind = null; // null while a round is in play, else 'win' | 'loss'
    this._breakCounted = false; // this break added one to _roundsFinished
    this._rewardedInBreak = false;
    this._rewardedSinceRoundStart = false; // a rewarded ad was shown since the last round start (revive)
    this._midgameRequestedInBreak = false;
    this._reviveOfferedThisRound = false;
    this._roundBoostOfferedInBreak = false;
    this._adblock = null; // null = not known yet
  }

  // --- what happened -------------------------------------------------------------------------

  /** Seconds the player was in control of the fairy (game time: a pause or an ad adds nothing). */
  addGameplayTime(sec) {
    const step = Number(sec);
    if (Number.isFinite(step) && step > 0) this._gameplaySec += step;
  }

  /** A round was decided. kind: 'win' | 'loss'. Opens a break. */
  noteRoundEnded(kind) {
    this._breakKind = kind === 'win' ? 'win' : 'loss';
    if (!this._breakCounted) this._roundsFinished += 1;
    this._breakCounted = true;
    this._rewardedInBreak = false;
    this._midgameRequestedInBreak = false;
    this._roundBoostOfferedInBreak = false;
  }

  /** The next round (or a retry) started: the break is over and the new round may offer a revive again. */
  noteRoundStarted() {
    this._breakKind = null;
    this._breakCounted = false;
    this._reviveOfferedThisRound = false;
    this._rewardedSinceRoundStart = false;
  }

  /** A revive carries the SAME round on: the break never happened, the round is not finished and keeps its offer. */
  noteRoundResumed() {
    if (this._breakKind === null) return;
    if (this._breakCounted) this._roundsFinished = Math.max(0, this._roundsFinished - 1);
    this._breakKind = null;
    this._breakCounted = false;
  }

  /** A rewarded ad was shown (or started) in the current break. */
  noteRewardedShown() {
    this._rewardedInBreak = true;
    this._rewardedSinceRoundStart = true;
  }

  /** A midgame ad was requested for the current break. */
  noteMidgameRequested() {
    this._midgameRequestedInBreak = true;
  }

  noteReviveOffered() {
    this._reviveOfferedThisRound = true;
  }

  noteRoundBoostOffered() {
    this._roundBoostOfferedInBreak = true;
  }

  /** Result of the one-time adblock check. Anything but `true` counts as "no adblock". */
  setAdblock(blocked) {
    this._adblock = blocked === true;
  }

  // --- reads ---------------------------------------------------------------------------------

  get gameplaySec() {
    return this._gameplaySec;
  }

  get roundsFinished() {
    return this._roundsFinished;
  }

  /** null until the adblock check settled. */
  get adblock() {
    return this._adblock;
  }

  get inBreak() {
    return this._breakKind !== null;
  }

  /** 'win' | 'loss' while in a break, else null. */
  get breakKind() {
    return this._breakKind;
  }

  // --- questions -----------------------------------------------------------------------------

  /**
   * May a midgame ad be requested now? { allowed, placement, reason }: `placement` is set when
   * allowed (round_win after a win, round_retry before the retry of a lost round), `reason` when not.
   */
  canRequestMidgame({ adsAvailable = false } = {}) {
    if (this._breakKind === null) return deny('not-in-break');
    if (adsAvailable !== true) return deny('ads-unavailable');
    if (this._adblock === true) return deny('adblock');
    if (this._roundsFinished < 1) return deny('first-round-unfinished');
    if (this._gameplaySec < this.minGameplaySec) return deny('too-little-gameplay');
    if (this._rewardedInBreak) return deny('rewarded-this-break');
    if (this._rewardedSinceRoundStart) return deny('rewarded-this-round');
    if (this._reviveOfferedThisRound) return deny('revive-offered');
    if (this._midgameRequestedInBreak) return deny('already-requested');
    return { allowed: true, placement: this._breakKind === 'win' ? MIDGAME_PLACEMENTS.WIN : MIDGAME_PLACEMENTS.RETRY };
  }

  /** May the rewarded revive be offered now? { allowed, reason }. */
  canOfferRevive({ adsAvailable = false } = {}) {
    if (adsAvailable !== true) return deny('ads-unavailable');
    if (this._adblock === null) return deny('adblock-unknown');
    if (this._adblock === true) return deny('adblock');
    if (this._reviveOfferedThisRound) return deny('already-offered');
    return { allowed: true };
  }

  /** May the round-boost cards be shown on the round-clear overlay? { allowed, reason }. */
  canOfferRoundBoost({ adsAvailable = false } = {}) {
    if (this._breakKind !== 'win') return deny('not-in-win-break');
    if (adsAvailable !== true) return deny('ads-unavailable');
    if (this._adblock === null) return deny('adblock-unknown');
    if (this._adblock === true) return deny('adblock');
    if (this._roundBoostOfferedInBreak) return deny('already-offered');
    return { allowed: true };
  }
}

function deny(reason) {
  return { allowed: false, reason };
}
