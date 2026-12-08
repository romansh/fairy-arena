/**
 * First-round onboarding: at most three short hints, one at a time, while the player flies their
 * first round. Pure logic (no DOM, no timers of its own): Game feeds it time and events and shows
 * the hint it returns. A hint never blocks or pauses anything.
 *
 *   steer  - until the player has really turned (about 1 rad of heading change) or 6 s
 *   aim    - until the player's first hit on an enemy, or 10 s
 *   cloud  - until the first enemy was scooped by the cloud, or 8 s
 *
 * A step whose goal was already reached before its turn comes is skipped. The sequence ends when
 * the last step is over, or when the round ends (`finish`).
 */

import { DEV_TOOLS } from '../buildFlags.js';

export const ONBOARDING_STORAGE_KEY = 'fairy-arena-onboarded';

export const ONBOARDING_STEPS = Object.freeze(['steer', 'aim', 'cloud']);

export const ONBOARDING_DEFAULTS = Object.freeze({
  /** Pause before the first hint, so the player sees the arena first. */
  startDelaySec: 0.8,
  /** Pause between two hints. */
  gapSec: 0.6,
  /** Accumulated heading change that counts as "has turned" (radians). */
  turnRad: 1,
  /** Longest a hint stays when the player does not do the thing (seconds). */
  timeoutSec: Object.freeze({ steer: 6, aim: 10, cloud: 8 }),
});

/** `?onboarding=1` forces the hints, `?onboarding=0` turns them off, anything else: no override. */
export function parseOnboardingOverride(search) {
  if (!DEV_TOOLS) return null; // a test switch: not in the portal build
  if (typeof search !== 'string' || search === '') return null;
  let value = null;
  try {
    value = new URLSearchParams(search).get('onboarding');
  } catch {
    return null;
  }
  if (value === '1' || value === 'true') return true;
  if (value === '0' || value === 'false') return false;
  return null;
}

function readFlag(storage) {
  try {
    return storage?.getItem?.(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Should the first-round hints run? The URL override wins; otherwise only until the flag is set. */
export function shouldRunOnboarding({ search = '', storage = null } = {}) {
  const override = parseOnboardingOverride(search);
  if (override !== null) return override;
  return !readFlag(storage);
}

/** Remembers that this player has been through the first round. Never throws. */
export function markOnboarded(storage) {
  try {
    storage?.setItem?.(ONBOARDING_STORAGE_KEY, '1');
  } catch {
    // Storage is best effort: the hints would just show once more.
  }
}

export class Onboarding {
  /**
   * @param {object} [options]
   * @param {(step: string) => void} [options.onStep] a hint starts showing
   * @param {(result: { reason: string, shown: number, timedOut: number }) => void} [options.onDone] the sequence ended (once)
   */
  constructor({ onStep = null, onDone = null, startDelaySec, gapSec, turnRad, timeoutSec } = {}) {
    this._onStep = onStep;
    this._onDone = onDone;
    this._startDelay = startDelaySec ?? ONBOARDING_DEFAULTS.startDelaySec;
    this._gap = gapSec ?? ONBOARDING_DEFAULTS.gapSec;
    this._turnRad = turnRad ?? ONBOARDING_DEFAULTS.turnRad;
    this._timeouts = { ...ONBOARDING_DEFAULTS.timeoutSec, ...(timeoutSec ?? {}) };
    this._reset();
  }

  _reset() {
    this._phase = 'idle'; // idle -> running -> done
    this._index = 0; // current step
    this._visible = false; // the hint of the current step is showing
    this._wait = 0; // seconds until the current step may show
    this._shownFor = 0; // seconds the current hint has been up
    this._turned = 0;
    this._hit = false;
    this._scooped = false;
    this._shown = 0;
    this._timedOut = 0;
  }

  /** Begins the sequence (again). */
  start() {
    this._reset();
    this._phase = 'running';
    this._wait = this._startDelay;
  }

  get active() { return this._phase === 'running'; }

  get finished() { return this._phase === 'done'; }

  /** Id of the hint to show right now, or null (before the first hint, in a gap, finished). */
  get hint() {
    return this._phase === 'running' && this._visible ? ONBOARDING_STEPS[this._index] : null;
  }

  /** Heading change of the player's fairy since the last call, in radians (sign does not matter). */
  addTurn(radians) {
    if (this._phase !== 'running' || !Number.isFinite(radians)) return;
    this._turned += Math.abs(radians);
  }

  /** The player's shot pushed an enemy (`'enemyHit'`) or the cloud scooped an enemy (`'enemyScooped'`). */
  notify(event) {
    if (this._phase !== 'running') return;
    if (event === 'enemyHit') this._hit = true;
    else if (event === 'enemyScooped') this._scooped = true;
  }

  /** Time passes (seconds of live play). Returns the hint to show. */
  update(dt) {
    if (this._phase !== 'running') return null;
    const step = Math.max(0, Number.isFinite(dt) ? dt : 0);

    if (this._visible) {
      this._shownFor += step;
      const id = ONBOARDING_STEPS[this._index];
      const done = this._isDone(id);
      const timedOut = !done && this._shownFor >= this._timeouts[id];
      if (done || timedOut) {
        if (timedOut) this._timedOut++;
        this._visible = false;
        this._index++;
        this._wait = this._gap;
        if (this._index >= ONBOARDING_STEPS.length) {
          this._end('completed');
          return null;
        }
      }
      return this.hint;
    }

    this._wait -= step;
    if (this._wait > 0) return null;
    // The step is due. Skip the ones the player has already mastered.
    while (this._index < ONBOARDING_STEPS.length && this._isDone(ONBOARDING_STEPS[this._index])) this._index++;
    if (this._index >= ONBOARDING_STEPS.length) {
      this._end('completed');
      return null;
    }
    this._visible = true;
    this._shownFor = 0;
    this._shown++;
    this._onStep?.(ONBOARDING_STEPS[this._index]);
    return this.hint;
  }

  /** Ends the sequence early (round over, back to the menu). No-op when it is not running. */
  finish(reason = 'round_end') {
    if (this._phase !== 'running') return;
    this._end(reason);
  }

  _isDone(id) {
    if (id === 'steer') return this._turned >= this._turnRad;
    if (id === 'aim') return this._hit;
    return this._scooped;
  }

  _end(reason) {
    this._phase = 'done';
    this._visible = false;
    this._onDone?.({ reason, shown: this._shown, timedOut: this._timedOut });
  }
}
