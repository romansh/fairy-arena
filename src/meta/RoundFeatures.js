// One new thing in each early round, so the rounds after the first do not only differ by one more
// fairy per team and speed (retention plan, 2026-12-08). A feature starts in its round and stays in
// every round after it (endless rounds have them all). The round card before it says "New: ..."
// and the player is told what it does once flying.
//
// All of them reuse what the game already draws: the Star Fairy is the bot "objective" glow that
// was there but never switched on; combos and Star Power only add popups and the HUD boost chip.
//
// Pure: Game asks which features a round has and keeps the per-round state (the star, the combo
// chain, the Star Power timer).

export const ROUND_FEATURES = Object.freeze([
  Object.freeze({
    id: 'star-fairy',
    round: 2,
    title: 'Star Fairy',
    text: 'Push the glowing enemy into the cloud for bonus Fairy Dust',
  }),
  Object.freeze({
    id: 'combo',
    round: 3,
    title: 'Combo Scoops',
    text: 'Scoop enemies back to back for bonus Fairy Dust',
  }),
  Object.freeze({
    id: 'star-power',
    round: 4,
    title: 'Star Power',
    text: 'Scoop the Star Fairy and your shots push harder for a while',
  }),
]);

/** Fairy Dust for a Star Fairy the player pushed into the cloud. */
export const STAR_FAIRY_DUST = 5;

/**
 * Combo scoops: a player scoop within `windowMs` of the previous one extends the chain. The second
 * scoop of a chain pays `dustPerStep`, each further one `dustPerStep` more, at most `maxDust`.
 */
export const COMBO = Object.freeze({ windowMs: 10000, dustPerStep: 2, maxDust: 8 });

/** Star Power: how long and how much harder the player's shots push after a Star Fairy scoop. */
export const STAR_POWER = Object.freeze({ durationSec: 8, pushScale: 1.4, color: '#ffe27a' });

function roundOf(roundNumber) {
  const round = Math.round(Number(roundNumber));
  return Number.isFinite(round) && round > 0 ? round : 1;
}

/** Whether feature `id` is on in round `roundNumber`. */
export function hasRoundFeature(roundNumber, id, features = ROUND_FEATURES) {
  const feature = features.find((entry) => entry.id === id);
  return Boolean(feature) && roundOf(roundNumber) >= feature.round;
}

/** The feature that starts in round `roundNumber`, or null. */
export function getNewRoundFeature(roundNumber, features = ROUND_FEATURES) {
  const round = roundOf(roundNumber);
  return features.find((feature) => feature.round === round) ?? null;
}

/** Fairy Dust for the `chain`-th scoop of a combo (0 for the first one). */
export function getComboDust(chain, combo = COMBO) {
  const length = Math.floor(Number(chain));
  if (!Number.isFinite(length) || length < 2) return 0;
  return Math.min(combo.maxDust, combo.dustPerStep * (length - 1));
}

/** The chain of player scoops, timed in milliseconds of the caller's clock. */
export class ComboTracker {
  constructor(combo = COMBO) {
    this.combo = combo;
    this.reset();
  }

  reset() {
    this.chain = 0;
    this._lastAt = -Infinity;
  }

  /** A player scoop at `nowMs`: returns the chain length it makes (1 = a new chain). */
  note(nowMs) {
    const now = Number(nowMs);
    this.chain = Number.isFinite(now) && now - this._lastAt <= this.combo.windowMs ? this.chain + 1 : 1;
    this._lastAt = Number.isFinite(now) ? now : -Infinity;
    return this.chain;
  }
}
