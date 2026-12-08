// Rendering quality tiers and the automatic tier selection. Pure logic: no three.js, no DOM;
// storage and the URL query are passed in, so everything here is unit-testable.
//
// HIGH   the game's normal look.
// MEDIUM looks the same at a glance: the glass tree trunks use the cheap look-alike instead of
//        the transmission pass (that pass draws every opaque object a second time), the bloom
//        runs at half its usual resolution and the pixel ratio is capped at 1.
// LOW    for weak integrated GPUs: no post-processing (the scene is drawn straight into the
//        canvas, whose MSAA then applies), look-alike trunks, two fewer lights, a pixel budget
//        and fewer particles. No glow, same colours, same models.

import { getSafeLocalStorage } from '../utils/safeStorage.js';
import { DEV_TOOLS } from '../buildFlags.js';

export const QUALITY_TIER_IDS = Object.freeze(['low', 'medium', 'high']); // ascending
export const QUALITY_PREFERENCES = Object.freeze(['auto', 'high', 'medium', 'low']);
export const QUALITY_STORAGE_KEY = 'fairy-arena-quality';
export const QUALITY_URL_PARAM = 'quality';

/**
 * Renderer-facing settings of each tier.
 * - postProcessing: EffectComposer chain (bloom + RGB shift) on, else straight to the canvas.
 * - bloomResolutionScale: bloom render targets relative to their usual size.
 * - glassTransmission: tree trunks use MeshPhysicalMaterial.transmission (extra scene pass).
 * - lightSet: 'full' or 'reduced' (no warm rim light, no pink halo at the cloud).
 * - pixelRatioCap: extra cap on the device pixel ratio (null = the viewport caps only).
 * - pixelBudget: max drawing-buffer pixels; the pixel ratio drops below 1 to stay under it.
 * - particleEmissionScale: share of particles emitted.
 */
export const QUALITY_TIERS = Object.freeze({
  high: Object.freeze({
    id: 'high',
    postProcessing: true,
    bloomResolutionScale: 1,
    glassTransmission: true,
    lightSet: 'full',
    pixelRatioCap: null,
    pixelBudget: null,
    particleEmissionScale: 1,
  }),
  medium: Object.freeze({
    id: 'medium',
    postProcessing: true,
    bloomResolutionScale: 0.5,
    glassTransmission: false,
    lightSet: 'full',
    pixelRatioCap: 1,
    pixelBudget: null,
    particleEmissionScale: 1,
  }),
  low: Object.freeze({
    id: 'low',
    postProcessing: false,
    bloomResolutionScale: 0.5,
    glassTransmission: false,
    lightSet: 'reduced',
    pixelRatioCap: 1,
    pixelBudget: 1_100_000,
    particleEmissionScale: 0.7,
  }),
});

/**
 * Auto mode. Frame intervals are collected only while a round is really being played, in
 * windows of at least `windowMs` and `minWindowFrames` frames; the median of a window decides.
 *
 * - stepDownMedianMs 25: the window median is above 25 ms (under 40 fps). rAF intervals are
 *   quantised to the display: a 60 Hz machine that needs 18-33 ms per frame shows 33.3 ms,
 *   which is exactly the weak laptop this is for. High-refresh displays at 72 fps stay put.
 * - A slow window starts a probe: one tier down, and the next window there is compared with
 *   the median that started it. At or under the threshold: stay (target reached). Still above
 *   it: one more tier down (HIGH -> MEDIUM may show no gain behind vsync while LOW does). On the
 *   lowest tier and still slow: a gain of `gainRatio` (20 % shorter median) means real load -
 *   stay on LOW; no gain means a frame-rate cap (energy saver, 30 Hz output) - back to the
 *   tier the probe started from, and no more probes this session ("capped", never stored).
 *   The probe stores its result only once it is decided.
 * - graceMs: frames right after a tier change, a resume or a gap are ignored (shader warm-up,
 *   pointer-lock and audio resume hitches).
 * - maxFrameGapMs: a longer interval is a pause / hidden tab / blocking overlay, not a frame.
 * - Stepping up: only at a round boundary, only after `stepUpStableMs` of play in which every
 *   window held `stepUpMedianMs` (the display rate with margin), only up to `ceiling`. When a
 *   step-up is undone within `probationMs` of play, the ceiling drops below that tier and is
 *   stored, so a device flips at most once per tier and never again in later sessions.
 */
export const AUTO_QUALITY_CONFIG = Object.freeze({
  windowMs: 3000,
  minWindowFrames: 5,
  stepDownMedianMs: 25,
  gainRatio: 0.8,
  graceMs: 1000,
  maxFrameGapMs: 5000,
  stepUpMedianMs: 18,
  stepUpStableMs: 45000,
  probationMs: 30000,
});

export function isQualityTierId(value) {
  return QUALITY_TIER_IDS.includes(value);
}

export function normalizeQualityPreference(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return QUALITY_PREFERENCES.includes(normalized) ? normalized : 'auto';
}

export function getQualityTierSettings(tierId) {
  return QUALITY_TIERS[isQualityTierId(tierId) ? tierId : 'high'];
}

export function getLowerQualityTier(tierId) {
  const index = QUALITY_TIER_IDS.indexOf(tierId);
  return index > 0 ? QUALITY_TIER_IDS[index - 1] : null;
}

export function getHigherQualityTier(tierId) {
  const index = QUALITY_TIER_IDS.indexOf(tierId);
  return index >= 0 && index < QUALITY_TIER_IDS.length - 1 ? QUALITY_TIER_IDS[index + 1] : null;
}

function compareTiers(a, b) {
  return QUALITY_TIER_IDS.indexOf(a) - QUALITY_TIER_IDS.indexOf(b);
}

/** `?quality=low|medium|high` (for testing): wins over the stored preference, never stored. */
export function parseQualityOverride(search) {
  if (!DEV_TOOLS) return null; // a test switch: not in the portal build
  if (typeof search !== 'string' || !search) return null;
  try {
    const value = new URLSearchParams(search).get(QUALITY_URL_PARAM);
    const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return isQualityTierId(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

export function loadQualityState(storage) {
  const fallback = { preference: 'auto', autoTier: 'high', autoCeiling: 'high' };
  const raw = storage?.getItem?.(QUALITY_STORAGE_KEY);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    const autoTier = isQualityTierId(parsed?.autoTier) ? parsed.autoTier : 'high';
    const autoCeiling = isQualityTierId(parsed?.autoCeiling) ? parsed.autoCeiling : 'high';
    return {
      preference: normalizeQualityPreference(parsed?.preference),
      autoTier: compareTiers(autoTier, autoCeiling) > 0 ? autoCeiling : autoTier,
      autoCeiling,
    };
  } catch {
    return fallback;
  }
}

export function saveQualityState(storage, state) {
  return storage?.setItem?.(QUALITY_STORAGE_KEY, JSON.stringify({
    v: 1,
    preference: state.preference,
    autoTier: state.autoTier,
    autoCeiling: state.autoCeiling,
  })) ?? false;
}

export function median(values) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Owns the quality preference and, in auto mode, picks the tier from measured frame times.
 * Feed it every rendered frame with sampleFrame(); it returns a tier change when one is due.
 */
export class QualityManager {
  /**
   * @param {{ storage?: object|null, search?: string, config?: object }} [options]
   */
  constructor({ storage, search, config } = {}) {
    this._storage = storage === undefined ? getSafeLocalStorage() : storage;
    this._config = { ...AUTO_QUALITY_CONFIG, ...(config ?? {}) };
    this._override = parseQualityOverride(search ?? globalThis.location?.search ?? '');
    const stored = loadQualityState(this._storage);
    this._preference = stored.preference;
    this._autoTier = stored.autoTier;
    this._autoCeiling = stored.autoCeiling;
    this._listeners = new Set();
    this._resetMeasurement();
    this._stablePlayMs = 0;
    this._playSinceStepUpMs = null; // play time since the last automatic step-up (probation)
    this._pendingStepUp = null;
    this._probe = null; // { startTier, baselineMedian } while stepping down to find a faster tier
    this._capped = false; // a frame-rate cap was detected this session: no more step-downs
  }

  _resetMeasurement() {
    this._lastFrameAt = null;
    this._graceUntil = -Infinity;
    this._window = [];
    this._windowStart = null;
  }

  /** 'auto' | 'high' | 'medium' | 'low' as chosen by the player (stored). */
  getPreference() {
    return this._preference;
  }

  /** The tier in use: the URL override, the manual choice or the auto-chosen tier. */
  getActiveTier() {
    if (this._override) return this._override;
    if (this._preference !== 'auto') return this._preference;
    return this._autoTier;
  }

  getActiveSettings() {
    return getQualityTierSettings(this.getActiveTier());
  }

  isAuto() {
    return !this._override && this._preference === 'auto';
  }

  getOverride() {
    return this._override;
  }

  /** Highest tier the auto mode may step up to (lowered after a failed step-up). */
  getAutoCeiling() {
    return this._autoCeiling;
  }

  /** True when this session's frame rate turned out to be capped (no tier was faster). */
  isCapped() {
    return this._capped;
  }

  /** True while a step-down probe waits for the verdict of the next window. */
  isProbing() {
    return this._probe !== null;
  }

  /** listener(tierId, reason) after every change of the active tier. Returns an unsubscribe. */
  onChange(listener) {
    if (typeof listener !== 'function') return () => {};
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  /**
   * Stores the player's choice. An explicit choice also ends a URL override. Choosing 'auto'
   * again forgets an earlier failed step-up, so the game re-evaluates the device.
   * @returns {string} the active tier afterwards
   */
  setPreference(value) {
    const preference = normalizeQualityPreference(value);
    const before = this.getActiveTier();
    this._override = null;
    this._preference = preference;
    if (preference === 'auto') this._autoCeiling = 'high';
    if (this._probe) this._autoTier = this._probe.startTier;
    this._probe = null;
    this._capped = false;
    this._pendingStepUp = null;
    this._stablePlayMs = 0;
    this._playSinceStepUpMs = null;
    this._resetMeasurement();
    this._persist();
    const after = this.getActiveTier();
    if (after !== before) this._emit(after, 'preference');
    return after;
  }

  /** The renderer finished switching: ignore the next graceMs of frames. */
  noteTierApplied(nowMs) {
    this._lastFrameAt = null;
    this._window = [];
    this._windowStart = null;
    this._graceUntil = nowMs + this._config.graceMs;
  }

  /** Pause, resume or anything else that breaks the frame sequence. */
  noteDiscontinuity(nowMs) {
    this._lastFrameAt = null;
    this._window = [];
    this._windowStart = null;
    this._graceUntil = nowMs + this._config.graceMs;
  }

  /**
   * One rendered frame. `eligible` is true only while a round is being played (not paused,
   * no overlay, tab visible, no tier switch in progress).
   * @returns {{ tier: string, reason: string }|null} a step-down that is due now
   */
  sampleFrame(nowMs, eligible) {
    if (!this.isAuto()) {
      this._lastFrameAt = null;
      return null;
    }
    if (!eligible) {
      // Coming back from anything ineligible starts with a grace period.
      if (this._lastFrameAt !== null) this.noteDiscontinuity(nowMs);
      this._lastFrameAt = null;
      return null;
    }
    const config = this._config;
    if (this._lastFrameAt === null) {
      this._lastFrameAt = nowMs;
      this._graceUntil = Math.max(this._graceUntil, nowMs + config.graceMs);
      return null;
    }
    const interval = nowMs - this._lastFrameAt;
    this._lastFrameAt = nowMs;
    if (!(interval > 0) || interval > config.maxFrameGapMs) {
      this.noteDiscontinuity(nowMs);
      this._lastFrameAt = nowMs;
      return null;
    }
    if (nowMs < this._graceUntil) return null;

    if (this._playSinceStepUpMs !== null) this._playSinceStepUpMs += interval;
    if (this._windowStart === null) this._windowStart = nowMs - interval;
    this._window.push(interval);
    const span = nowMs - this._windowStart;
    if (span < config.windowMs || this._window.length < config.minWindowFrames) return null;

    const windowMedian = median(this._window);
    this._window = [];
    this._windowStart = null;
    return this._evaluateWindow(windowMedian, span, nowMs);
  }

  _evaluateWindow(windowMedian, span, nowMs) {
    const config = this._config;
    if (this._probe) return this._continueProbe(windowMedian, nowMs);
    if (windowMedian > config.stepDownMedianMs) {
      this._stablePlayMs = 0;
      this._pendingStepUp = null;
      const lower = getLowerQualityTier(this._autoTier);
      const failedStepUp = this._playSinceStepUpMs !== null && this._playSinceStepUpMs <= config.probationMs;
      this._playSinceStepUpMs = null;
      if (!lower) return null;
      if (failedStepUp) {
        // the tier below was fine before the step-up: back to it, no probe needed
        this._autoCeiling = lower;
        return this._switchAutoTier(lower, 'auto-step-up-failed', nowMs, true);
      }
      if (this._capped) return null;
      this._probe = { startTier: this._autoTier, baselineMedian: windowMedian };
      return this._switchAutoTier(lower, 'auto-step-down', nowMs, false);
    }

    if (windowMedian <= config.stepUpMedianMs) {
      this._stablePlayMs += span;
      const higher = getHigherQualityTier(this._autoTier);
      if (higher && compareTiers(higher, this._autoCeiling) <= 0 && this._stablePlayMs >= config.stepUpStableMs) {
        this._pendingStepUp = higher;
      }
    } else {
      this._stablePlayMs = 0;
      this._pendingStepUp = null;
    }
    return null;
  }

  // First window on the tier a probe stepped down to (see AUTO_QUALITY_CONFIG).
  _continueProbe(windowMedian, nowMs) {
    const config = this._config;
    const probe = this._probe;
    if (windowMedian <= config.stepDownMedianMs) {
      // fast enough here: keep this tier
      this._probe = null;
      this._persist();
      return null;
    }
    const lower = getLowerQualityTier(this._autoTier);
    if (lower) return this._switchAutoTier(lower, 'auto-step-down', nowMs, false);
    this._probe = null;
    if (windowMedian <= probe.baselineMedian * config.gainRatio) {
      // real load: the lowest tier is faster, if not fast
      this._persist();
      return null;
    }
    // no tier was faster: the frame rate is capped, the look is all lowering would change
    this._capped = true;
    return this._switchAutoTier(probe.startTier, 'auto-capped', nowMs, false);
  }

  _switchAutoTier(tier, reason, nowMs, persist) {
    this._autoTier = tier;
    if (persist) this._persist();
    this.noteTierApplied(nowMs);
    this._emit(tier, reason);
    return { tier, reason };
  }

  /** True when a step-up has been earned; it is applied by takeStepUpAtRoundBoundary(). */
  hasPendingStepUp() {
    return this._pendingStepUp !== null && this.isAuto();
  }

  /**
   * Call at a round boundary (between rounds or on the title screen).
   * @returns {{ tier: string, reason: string }|null}
   */
  takeStepUpAtRoundBoundary(nowMs) {
    if (!this.hasPendingStepUp()) return null;
    const higher = this._pendingStepUp;
    this._pendingStepUp = null;
    this._stablePlayMs = 0;
    this._playSinceStepUpMs = 0;
    this._autoTier = higher;
    this._persist();
    this.noteTierApplied(nowMs);
    this._emit(higher, 'auto-step-up');
    return { tier: higher, reason: 'auto-step-up' };
  }

  _persist() {
    saveQualityState(this._storage, {
      preference: this._preference,
      autoTier: this._autoTier,
      autoCeiling: this._autoCeiling,
    });
  }

  _emit(tier, reason) {
    for (const listener of [...this._listeners]) {
      try {
        listener(tier, reason);
      } catch (error) {
        console.error(error);
      }
    }
  }
}
