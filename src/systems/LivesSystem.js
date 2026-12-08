import { PLAYER_LIVES_PER_ROUND, PLAYER_RESPAWN_DELAY_SEC } from '../constants.js';

/**
 * The player's lives in one round (and in every retry of it). A cloud touch costs one life;
 * while lives are left the player comes back by itself after a short delay, and the round is
 * lost only with the last life. Pure state: Game advances the delay with game time, so a pause
 * freezes it.
 */
export class LivesSystem {
  constructor({ maxLives = PLAYER_LIVES_PER_ROUND, respawnDelaySec = PLAYER_RESPAWN_DELAY_SEC } = {}) {
    this.maxLives = Math.max(1, Math.round(Number(maxLives)) || 1);
    this.respawnDelaySec = Math.max(0, Number(respawnDelaySec) || 0);
    this.bonusLives = 0; // extra lives of this round only (the Extra Life boost)
    this.lives = this.maxLives;
    this._respawnInSec = null; // seconds until the automatic respawn; null when none is due
  }

  /** Lives the current round started with: the maximum plus this round's bonus. */
  get roundMaxLives() {
    return this.maxLives + this.bonusLives;
  }

  /** Full lives and no pending respawn: every round start and retry. `bonusLives`: extra for this round. */
  reset({ bonusLives = 0 } = {}) {
    this.bonusLives = Math.max(0, Math.round(Number(bonusLives)) || 0);
    this.lives = this.roundMaxLives;
    this._respawnInSec = null;
  }

  /**
   * One cloud touch. While lives remain a respawn is scheduled; `roundLost` is true when this
   * was the last life (no respawn then).
   */
  loseLife() {
    this.lives = Math.max(0, this.lives - 1);
    const roundLost = this.lives === 0;
    this._respawnInSec = roundLost ? null : this.respawnDelaySec;
    return { livesLeft: this.lives, roundLost };
  }

  /** A life won back (the rewarded revive): never above the round's maximum, and no pending respawn is left over. */
  grantLife(count = 1) {
    const extra = Math.max(0, Math.round(Number(count)) || 0);
    this.lives = Math.min(this.roundMaxLives, this.lives + extra);
    this._respawnInSec = null;
    return this.lives;
  }

  isRespawnPending() {
    return this._respawnInSec != null;
  }

  /** Advances the respawn delay; returns true exactly once, when the player should come back. */
  update(dt) {
    if (this._respawnInSec == null) return false;
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this._respawnInSec = Math.max(0, this._respawnInSec - step);
    if (this._respawnInSec > 0) return false;
    this._respawnInSec = null;
    return true;
  }

  cancelRespawn() {
    this._respawnInSec = null;
  }
}

/** Text for the death beat after a lost life: big title plus how many lives are left. */
export function formatLifeLostMessage(livesLeft) {
  const left = Math.max(0, Math.round(Number(livesLeft)) || 0);
  return {
    title: 'Life lost',
    sub: left === 1 ? '1 life left' : `${left} lives left`,
  };
}

/**
 * What the player did in the current round attempt, for the loss screen: time alive (summed
 * over all lives), shots that pushed an enemy, and enemies scooped with the player's credit.
 */
export class RoundStats {
  constructor() {
    this.reset();
  }

  reset() {
    this.survivedSec = 0;
    this.pushes = 0;
    this.scoops = 0;
    this.bonusDust = 0; // Star Fairy and combo scoops (src/meta/RoundFeatures.js)
  }

  addSurvivalTime(dt) {
    if (Number.isFinite(dt) && dt > 0) this.survivedSec += dt;
  }

  notePush() {
    this.pushes += 1;
  }

  noteScoop() {
    this.scoops += 1;
  }

  noteBonusDust(amount) {
    const add = Math.floor(Number(amount));
    if (Number.isFinite(add) && add > 0) this.bonusDust += add;
  }

  snapshot() {
    return { survivedSec: this.survivedSec, pushes: this.pushes, scoops: this.scoops, bonusDust: this.bonusDust };
  }
}
