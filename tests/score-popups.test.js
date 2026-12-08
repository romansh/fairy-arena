import { describe, it, expect } from 'vitest';
import {
  COMBO_WINDOW_MS,
  MERGE_WINDOW_MS,
  POPUP_LIFETIME_MS,
  ScorePopupQueue,
  formatComboLabel,
  formatPopupPoints,
} from '../src/ui/scorePopups.js';

describe('score popup formatting', () => {
  it('prefixes gains with a plus and rounds', () => {
    expect(formatPopupPoints(3)).toBe('+3');
    expect(formatPopupPoints(24.6)).toBe('+25');
  });

  it('shows penalties with an en dash, the dash the HUD font has (it has no U+2212 minus sign)', () => {
    expect(formatPopupPoints(-5)).toBe('\u20135');
    expect(formatPopupPoints(-5)).not.toContain('\u2212');
    expect(formatPopupPoints(-125.4)).toBe('\u2013125');
    expect(formatPopupPoints(0)).toBe('0');
  });

  it('only labels real combos', () => {
    expect(formatComboLabel(0)).toBe('');
    expect(formatComboLabel(1)).toBe('');
    expect(formatComboLabel(2)).toBe('x2');
    expect(formatComboLabel(7)).toBe('x7');
  });
});

describe('ScorePopupQueue', () => {
  it('ignores zero and invalid changes', () => {
    const queue = new ScorePopupQueue();
    expect(queue.push(0, 0)).toBeNull();
    expect(queue.push(NaN, 0)).toBeNull();
    expect(queue.push(0.2, 0)).toBeNull();
    expect(queue.active).toHaveLength(0);
  });

  it('creates a popup with a lifetime and anchor', () => {
    const queue = new ScorePopupQueue();
    const result = queue.push(3, 1000, 640, 300);
    expect(result.merged).toBe(false);
    expect(result.entry).toMatchObject({ points: 3, combo: 1, positive: true, x: 640, y: 300, slot: 0 });
    expect(result.entry.expiresMs).toBe(1000 + POPUP_LIFETIME_MS);
  });

  it('stacks gains inside the combo window into x2, x3', () => {
    const queue = new ScorePopupQueue();
    const first = queue.push(3, 0).entry;
    const second = queue.push(3, 600).entry; // beyond the merge window, inside the combo window
    const third = queue.push(25, 1300).entry;
    expect(first.combo).toBe(1);
    expect(second.combo).toBe(2);
    expect(third.combo).toBe(3);
    expect(formatComboLabel(third.combo)).toBe('x3');
  });

  it('restarts the combo after the window has passed', () => {
    const queue = new ScorePopupQueue();
    queue.push(3, 0);
    queue.push(3, 800);
    const late = queue.push(3, 800 + COMBO_WINDOW_MS + 1).entry;
    expect(late.combo).toBe(1);
  });

  it('keeps a streak alive as long as each gap is inside the window', () => {
    const queue = new ScorePopupQueue();
    let combo = 0;
    for (let i = 0; i < 6; i++) combo = queue.push(3, i * (COMBO_WINDOW_MS - 100)).entry.combo;
    expect(combo).toBe(6);
  });

  it('reports the live combo and lets it lapse', () => {
    const queue = new ScorePopupQueue();
    queue.push(3, 0);
    queue.push(3, 500);
    expect(queue.getCombo(900)).toBe(2);
    expect(queue.getCombo(500 + COMBO_WINDOW_MS + 1)).toBe(0);
  });

  it('merges a burst of hits into one popup', () => {
    const queue = new ScorePopupQueue();
    const first = queue.push(3, 0, 100, 100);
    const second = queue.push(3, MERGE_WINDOW_MS - 10, 110, 90);
    const third = queue.push(3, MERGE_WINDOW_MS + 100, 120, 80);
    expect(first.merged).toBe(false);
    expect(second.merged).toBe(true);
    expect(third.merged).toBe(true);
    expect(queue.active).toHaveLength(1);
    // one burst = one beat of the combo
    expect(queue.active[0]).toMatchObject({ points: 9, hits: 3, combo: 1, x: 120, y: 80, revision: 2 });
    expect(third.entry.expiresMs).toBe(MERGE_WINDOW_MS + 100 + POPUP_LIFETIME_MS);
  });

  it('counts bursts, not individual hits, towards the combo', () => {
    const queue = new ScorePopupQueue();
    // burst 1: three hits 100 ms apart
    queue.push(3, 0);
    queue.push(3, 100);
    queue.push(3, 200);
    // burst 2: starts 700 ms after the last hit of burst 1
    const next = queue.push(3, 900);
    expect(next.merged).toBe(false);
    expect(next.entry.combo).toBe(2);
    queue.push(3, 1000);
    expect(queue.active[queue.active.length - 1]).toMatchObject({ points: 6, combo: 2 });
  });

  it('does not merge a gain into a popup that is older than the merge window', () => {
    const queue = new ScorePopupQueue();
    queue.push(3, 0);
    const next = queue.push(3, MERGE_WINDOW_MS + 5);
    expect(next.merged).toBe(false);
    expect(queue.active).toHaveLength(2);
    expect(queue.active[1].slot).toBe(1);
  });

  it('a penalty breaks the combo and is never merged into a gain', () => {
    const queue = new ScorePopupQueue();
    queue.push(3, 0);
    queue.push(3, 600);
    const penalty = queue.push(-5, 700);
    expect(penalty.merged).toBe(false);
    expect(penalty.entry).toMatchObject({ positive: false, combo: 0, points: -5 });
    const next = queue.push(3, 1000).entry;
    expect(next.combo).toBe(1);
  });

  it('frees slots when popups expire and reuses the lowest one', () => {
    const queue = new ScorePopupQueue();
    const a = queue.push(3, 0).entry;
    const b = queue.push(3, 400).entry;
    expect([a.slot, b.slot]).toEqual([0, 1]);
    // a has expired, b is still alive
    const c = queue.push(3, POPUP_LIFETIME_MS + 10).entry;
    expect(queue.active.map((entry) => entry.id)).toEqual([b.id, c.id]);
    expect(c.slot).toBe(0);
  });

  it('never keeps more than maxActive popups and drops the oldest', () => {
    const queue = new ScorePopupQueue({ maxActive: 3 });
    for (let i = 0; i < 5; i++) queue.push(3, i * 300);
    expect(queue.active).toHaveLength(3);
    expect(queue.active.map((entry) => entry.id)).toEqual([3, 4, 5]);
    const slots = queue.active.map((entry) => entry.slot).sort();
    expect(new Set(slots).size).toBe(3);
    expect(Math.max(...slots)).toBeLessThan(3);
  });

  it('gives consecutive popups different sideways offsets', () => {
    const queue = new ScorePopupQueue();
    const offsets = [];
    for (let i = 0; i < 4; i++) offsets.push(queue.push(3, i * 400).entry.jitterX);
    expect(new Set(offsets).size).toBeGreaterThan(2);
  });

  it('clear() empties the queue and the combo', () => {
    const queue = new ScorePopupQueue();
    queue.push(3, 0);
    queue.push(3, 500);
    queue.clear();
    expect(queue.active).toHaveLength(0);
    expect(queue.getCombo(600)).toBe(0);
    expect(queue.push(3, 700).entry.combo).toBe(1);
  });
});
