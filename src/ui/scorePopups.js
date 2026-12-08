/**
 * Pure bookkeeping for the floating "+N" score popups (no DOM, no timers).
 *
 * - Gains that follow each other within COMBO_WINDOW_MS build a combo counter ("x2", "x3"
 *   ...). The counter is display only; it never changes the points.
 * - Gains that arrive within MERGE_WINDOW_MS of the previous popup (a laser burst)
 *   are folded into that popup (its +N grows) instead of spraying a new one per hit,
 *   and count as one beat of the combo.
 * - At most `maxActive` popups are alive; each lives in a numbered slot so the HUD can
 *   keep a fixed pool of elements and reuse them.
 * - A penalty (negative points) breaks the combo.
 */

export const COMBO_WINDOW_MS = 1500;
export const MERGE_WINDOW_MS = 250;
export const POPUP_LIFETIME_MS = 950;
export const MAX_ACTIVE_POPUPS = 5;

// Small deterministic sideways offsets so a streak of popups does not draw on one spot.
const JITTER_X = [0, 26, -26, 13, -13];

// The sign of a loss is an en dash (U+2013): the HUD's bundled display font has it, and it has no
// minus sign (U+2212), which would fall back to a thin system glyph next to the bold digits.
export const POPUP_MINUS = '\u2013';

export function formatPopupPoints(points) {
  const rounded = Math.round(points);
  return rounded > 0 ? `+${rounded}` : `${rounded}`.replace('-', POPUP_MINUS);
}

export function formatComboLabel(combo) {
  return combo >= 2 ? `x${combo}` : '';
}

export class ScorePopupQueue {
  constructor({
    comboWindowMs = COMBO_WINDOW_MS,
    mergeWindowMs = MERGE_WINDOW_MS,
    lifetimeMs = POPUP_LIFETIME_MS,
    maxActive = MAX_ACTIVE_POPUPS,
  } = {}) {
    this.comboWindowMs = comboWindowMs;
    this.mergeWindowMs = mergeWindowMs;
    this.lifetimeMs = lifetimeMs;
    this.maxActive = Math.max(1, Math.round(maxActive));
    this.active = [];
    this._seq = 0;
    this._combo = 0;
    this._lastGainMs = -Infinity;
  }

  /** Drop popups whose lifetime is over; their slots become free. */
  prune(nowMs) {
    if (this.active.length === 0) return;
    this.active = this.active.filter((entry) => entry.expiresMs > nowMs);
  }

  /** Current combo count, or 0 when the last gain is older than the combo window. */
  getCombo(nowMs) {
    return nowMs - this._lastGainMs <= this.comboWindowMs ? this._combo : 0;
  }

  /**
   * Register a score change. Returns { entry, merged } or null for a zero / invalid change.
   * entry: { id, slot, points, hits, combo, positive, x, y, jitterX, createdMs, updatedMs,
   * expiresMs, revision }. `revision` grows every time a merge rewrites the entry.
   */
  push(points, nowMs, x = 0, y = 0) {
    if (!Number.isFinite(points) || Math.round(points) === 0) return null;
    this.prune(nowMs);

    const positive = points > 0;
    const last = this.active[this.active.length - 1];
    const merge = !!last && last.positive === positive && nowMs - last.updatedMs <= this.mergeWindowMs;
    if (positive) {
      // Hits folded into the same popup are one beat of the combo, not one each.
      if (!merge) this._combo = this.getCombo(nowMs) > 0 ? this._combo + 1 : 1;
      this._lastGainMs = nowMs;
    } else {
      this._combo = 0;
      this._lastGainMs = -Infinity;
    }

    if (merge) {
      last.points += points;
      last.hits += 1;
      last.combo = this._combo;
      last.x = x;
      last.y = y;
      last.updatedMs = nowMs;
      last.expiresMs = nowMs + this.lifetimeMs;
      last.revision += 1;
      return { entry: last, merged: true };
    }

    if (this.active.length >= this.maxActive) this.active.shift(); // drop the oldest

    let slot = 0;
    while (this.active.some((entry) => entry.slot === slot)) slot += 1;

    const id = ++this._seq;
    const entry = {
      id,
      slot,
      points,
      hits: 1,
      combo: this._combo,
      positive,
      x,
      y,
      jitterX: JITTER_X[(id - 1) % JITTER_X.length],
      createdMs: nowMs,
      updatedMs: nowMs,
      expiresMs: nowMs + this.lifetimeMs,
      revision: 0,
    };
    this.active.push(entry);
    return { entry, merged: false };
  }

  clear() {
    this.active.length = 0;
    this._combo = 0;
    this._lastGainMs = -Infinity;
  }
}
