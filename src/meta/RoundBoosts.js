// Boosts for the next round, picked on the round-clear overlay for a rewarded ad. Each one helps
// in that round only and in a way the player notices at once: harder pushes, a fourth life, a
// cloud that sucks enemies in from farther away. They replace the old "double the round's Fairy
// Dust" offer, whose use was not clear to players (play-test, 2026-12-04).
//
// Pure: Game owns one RoundBoostState, grants the picked boost when the ad was watched and moves
// it to `active` at the next round start (see Game._resetCombatLoop). A revive keeps the round,
// and with it the boost; the round after that starts without one unless a new one was picked.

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

/** What `boost` (or none) changes in a round: { pushScale, extraLives, cloudMagnet }. */
export function getRoundBoostEffects(boost) {
  return {
    pushScale: Number.isFinite(boost?.pushScale) && boost.pushScale > 0 ? boost.pushScale : 1,
    extraLives: Math.max(0, Math.round(Number(boost?.extraLives) || 0)),
    cloudMagnet: boost?.cloudMagnet === true,
  };
}

export class RoundBoostState {
  constructor(boosts = ROUND_BOOSTS) {
    this.boosts = boosts;
    this.pending = null; // granted, waits for the next round start
    this.active = null; // the round in play has it
  }

  /** The ad was watched: `id` is the boost of the next round. Returns its definition (null if unknown). */
  grant(id) {
    const boost = getRoundBoost(id, this.boosts);
    if (boost) this.pending = boost;
    return boost;
  }

  /** A round starts: the granted boost (if any) becomes active, the last one ends. */
  beginRound() {
    this.active = this.pending;
    this.pending = null;
    return this.active;
  }

  /** No round in play (title screen, spectating): nothing active, a granted boost keeps waiting. */
  clearActive() {
    this.active = null;
  }

  reset() {
    this.pending = null;
    this.active = null;
  }
}
