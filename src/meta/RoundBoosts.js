// Boosts for the next round, picked on the round-clear overlay after every won round. Each one
// helps in that round only and in a way the player notices at once: harder pushes, a fourth life,
// a cloud that sucks enemies in from farther away.
//
// One boost is free: the player picks it from the three cards (or gets DEFAULT_FREE_BOOST_ID when
// the overlay's timer runs out first). Where rewarded ads are allowed, a second one of the two left
// can be added for an ad. The free pick exists because the rounds after the first differed only by
// "+1 fairy per team" and speed, and the paid-only offer was never seen during the portal's Basic
// Launch, where ads are off (2026-12-08).
//
// Pure: Game owns one RoundBoostState, grants the picked boosts for the round that follows, and
// they are active in every attempt at that round (a retry after a loss keeps them, so does a
// revive). Another round starts without them unless new ones were picked for it.

/** Cloud Magnet: how much farther (pull shell) and harder (pull) the cloud reaches for enemies. */
export const CLOUD_MAGNET = Object.freeze({ shellScale: 3, pullScale: 1.8 });

export const ROUND_BOOSTS = Object.freeze([
  Object.freeze({ id: 'power-shot', title: 'Power Shot', text: 'Shots push 1.5x harder', color: '#ffd36b', pushScale: 1.5 }),
  Object.freeze({ id: 'extra-life', title: 'Extra Life', text: 'Start with +1 life', color: '#9ff6a9', extraLives: 1 }),
  Object.freeze({ id: 'cloud-magnet', title: 'Cloud Magnet', text: 'The cloud sucks enemies in', color: '#b9e2ff', cloudMagnet: true }),
]);

export function getRoundBoost(id, boosts = ROUND_BOOSTS) {
  return boosts.find((boost) => boost.id === id) ?? null;
}

/** The free boost of a pick the player left unanswered: the one that helps every player. */
export const DEFAULT_FREE_BOOST_ID = 'extra-life';

/**
 * What a boost, a list of boosts or none changes in a round: { pushScale, extraLives, cloudMagnet }.
 * Two boosts are always two different ones, so their effects simply add up.
 */
export function getRoundBoostEffects(boosts) {
  const list = Array.isArray(boosts) ? boosts : [boosts];
  let pushScale = 1;
  let extraLives = 0;
  let cloudMagnet = false;
  for (const boost of list) {
    if (!boost) continue;
    if (Number.isFinite(boost.pushScale) && boost.pushScale > 0) pushScale *= boost.pushScale;
    extraLives += Math.max(0, Math.round(Number(boost.extraLives) || 0));
    if (boost.cloudMagnet === true) cloudMagnet = true;
  }
  return { pushScale, extraLives, cloudMagnet };
}

export class RoundBoostState {
  constructor(boosts = ROUND_BOOSTS) {
    this.boosts = boosts;
    this.granted = []; // picked in the last break, for `grantedRound`
    this.grantedRound = null; // null: for whatever round starts next, once
    this.active = []; // the round in play has these
  }

  /**
   * `id` is a boost of round `round` (picked in the break before it). Boosts granted earlier for
   * another round are dropped. Returns its definition (null if unknown).
   */
  grant(id, round = null) {
    const boost = getRoundBoost(id, this.boosts);
    if (!boost) return null;
    const forRound = Number.isFinite(round) ? Math.round(round) : null;
    if (forRound !== this.grantedRound) {
      this.granted = [];
      this.grantedRound = forRound;
    }
    if (!this.granted.includes(boost)) this.granted.push(boost);
    return boost;
  }

  /**
   * Round `round` starts (or is retried): the boosts granted for it are active, any others end.
   * Boosts granted without a round are active once, in whatever round starts next.
   */
  beginRound(round = null) {
    if (this.grantedRound === null) {
      this.active = this.granted;
      this.granted = [];
    } else if (Number.isFinite(round) && Math.round(round) === this.grantedRound) {
      this.active = [...this.granted];
    } else {
      this.active = [];
      this.granted = [];
      this.grantedRound = null;
    }
    return this.active;
  }

  /** No round in play (title screen, spectating): nothing active, granted boosts keep waiting. */
  clearActive() {
    this.active = [];
  }

  reset() {
    this.granted = [];
    this.grantedRound = null;
    this.active = [];
  }
}
