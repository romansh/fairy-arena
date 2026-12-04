import { describe, it, expect } from 'vitest';
import {
  QualityManager,
  QUALITY_TIERS,
  QUALITY_STORAGE_KEY,
  AUTO_QUALITY_CONFIG,
  parseQualityOverride,
  normalizeQualityPreference,
  loadQualityState,
  getLowerQualityTier,
  getHigherQualityTier,
  median,
} from '../src/core/QualityManager.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); return true; },
    removeItem: (key) => { data.delete(key); return true; },
  };
}

function stored(storage) {
  return JSON.parse(storage.getItem(QUALITY_STORAGE_KEY));
}

// Feeds frames of `intervalMs` (a number, or a function of the active tier) for `durationMs`;
// returns the changes and the end time.
function play(manager, { from = 0, intervalMs = 16.7, durationMs = 1000, eligible = true } = {}) {
  const changes = [];
  let t = from;
  const end = from + durationMs;
  while (t < end) {
    t += typeof intervalMs === 'function' ? intervalMs(manager.getActiveTier()) : intervalMs;
    const change = manager.sampleFrame(t, eligible);
    if (change) changes.push({ ...change, at: t });
  }
  return { changes, t };
}

describe('quality tiers', () => {
  it('defines HIGH as the full pipeline and LOW without post-processing', () => {
    expect(QUALITY_TIERS.high).toMatchObject({ postProcessing: true, glassTransmission: true, lightSet: 'full', pixelRatioCap: null, pixelBudget: null, bloomResolutionScale: 1, particleEmissionScale: 1 });
    expect(QUALITY_TIERS.medium).toMatchObject({ postProcessing: true, glassTransmission: false, lightSet: 'full' });
    expect(QUALITY_TIERS.low).toMatchObject({ postProcessing: false, glassTransmission: false, lightSet: 'reduced' });
    expect(QUALITY_TIERS.low.pixelBudget).toBeGreaterThan(0);
  });

  it('orders tiers low < medium < high', () => {
    expect(getLowerQualityTier('high')).toBe('medium');
    expect(getLowerQualityTier('medium')).toBe('low');
    expect(getLowerQualityTier('low')).toBe(null);
    expect(getHigherQualityTier('low')).toBe('medium');
    expect(getHigherQualityTier('high')).toBe(null);
  });

  it('parses the URL override and normalizes preferences', () => {
    expect(parseQualityOverride('?quality=low')).toBe('low');
    expect(parseQualityOverride('?perf=1&quality=MEDIUM')).toBe('medium');
    expect(parseQualityOverride('?quality=auto')).toBe(null);
    expect(parseQualityOverride('?quality=ultra')).toBe(null);
    expect(parseQualityOverride('')).toBe(null);
    expect(normalizeQualityPreference('High')).toBe('high');
    expect(normalizeQualityPreference('nonsense')).toBe('auto');
    expect(normalizeQualityPreference(undefined)).toBe('auto');
  });

  it('computes medians', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});

describe('QualityManager preference and storage', () => {
  it('starts in auto mode on HIGH without stored state', () => {
    const manager = new QualityManager({ storage: memoryStorage(), search: '' });
    expect(manager.getPreference()).toBe('auto');
    expect(manager.getActiveTier()).toBe('high');
    expect(manager.isAuto()).toBe(true);
  });

  it('starts from the tier the previous session picked automatically', () => {
    const storage = memoryStorage({ [QUALITY_STORAGE_KEY]: JSON.stringify({ preference: 'auto', autoTier: 'low', autoCeiling: 'high' }) });
    const manager = new QualityManager({ storage, search: '' });
    expect(manager.getActiveTier()).toBe('low');
  });

  it('uses a stored manual preference', () => {
    const storage = memoryStorage({ [QUALITY_STORAGE_KEY]: JSON.stringify({ preference: 'medium', autoTier: 'low' }) });
    const manager = new QualityManager({ storage, search: '' });
    expect(manager.getPreference()).toBe('medium');
    expect(manager.getActiveTier()).toBe('medium');
    expect(manager.isAuto()).toBe(false);
  });

  it('survives broken or missing storage', () => {
    expect(loadQualityState(memoryStorage({ [QUALITY_STORAGE_KEY]: '{not json' }))).toEqual({ preference: 'auto', autoTier: 'high', autoCeiling: 'high' });
    const manager = new QualityManager({ storage: null, search: '' });
    expect(manager.getActiveTier()).toBe('high');
    expect(manager.setPreference('low')).toBe('low');
  });

  it('lets the URL override win without storing it', () => {
    const storage = memoryStorage({ [QUALITY_STORAGE_KEY]: JSON.stringify({ preference: 'high' }) });
    const manager = new QualityManager({ storage, search: '?quality=low' });
    expect(manager.getActiveTier()).toBe('low');
    expect(manager.getPreference()).toBe('high');
    expect(manager.isAuto()).toBe(false);
    expect(stored(storage).preference).toBe('high');
    // an explicit choice ends the override
    expect(manager.setPreference('medium')).toBe('medium');
    expect(manager.getOverride()).toBe(null);
    expect(stored(storage).preference).toBe('medium');
  });

  it('stores the preference and reports changes', () => {
    const storage = memoryStorage();
    const manager = new QualityManager({ storage, search: '' });
    const seen = [];
    manager.onChange((tier, reason) => seen.push([tier, reason]));
    manager.setPreference('low');
    manager.setPreference('low');
    manager.setPreference('auto');
    expect(seen).toEqual([['low', 'preference'], ['high', 'preference']]);
    expect(stored(storage)).toMatchObject({ preference: 'auto', autoTier: 'high' });
  });
});

// Frame intervals on a 60 Hz display: the frame cost rounded up to whole vsync periods.
const VSYNC = 1000 / 60;
const vsync60 = (costByTier) => (tier) => Math.ceil(costByTier[tier] / VSYNC - 1e-9) * VSYNC;

describe('QualityManager auto mode', () => {
  it('steps down after a slow window and stores the tier once it proved fast enough', () => {
    const storage = memoryStorage();
    const manager = new QualityManager({ storage, search: '' });
    const { changes } = play(manager, { intervalMs: vsync60({ high: 45, medium: 12, low: 8 }), durationMs: 12000 });
    expect(changes).toEqual([expect.objectContaining({ tier: 'medium', reason: 'auto-step-down' })]);
    // first window: 1 s grace + 3 s of frames
    expect(changes[0].at).toBeGreaterThanOrEqual(AUTO_QUALITY_CONFIG.graceMs + AUTO_QUALITY_CONFIG.windowMs);
    expect(changes[0].at).toBeLessThan(AUTO_QUALITY_CONFIG.graceMs + AUTO_QUALITY_CONFIG.windowMs + 200);
    expect(manager.getActiveTier()).toBe('medium');
    expect(manager.isProbing()).toBe(false);
    expect(stored(storage).autoTier).toBe('medium');
  });

  it('30 fps from load (vsync): steps down until a tier reaches 60 fps', () => {
    // 22 ms on HIGH shows as 33.3 ms; MEDIUM at 15 ms holds 60 fps
    let manager = new QualityManager({ storage: memoryStorage(), search: '' });
    let r = play(manager, { intervalMs: vsync60({ high: 22, medium: 15, low: 10 }), durationMs: 40000 });
    expect(r.changes.map((c) => c.tier)).toEqual(['medium']);
    expect(manager.getActiveTier()).toBe('medium');
    // 28 ms on HIGH and 20 ms on MEDIUM both read 33.3 ms (no visible gain); LOW at 14 ms does 60
    const storage = memoryStorage();
    manager = new QualityManager({ storage, search: '' });
    r = play(manager, { intervalMs: vsync60({ high: 28, medium: 20, low: 14 }), durationMs: 40000 });
    expect(r.changes.map((c) => [c.tier, c.reason])).toEqual([['medium', 'auto-step-down'], ['low', 'auto-step-down']]);
    expect(manager.getActiveTier()).toBe('low');
    expect(manager.isCapped()).toBe(false);
    expect(stored(storage).autoTier).toBe('low');
  });

  it('30 fps cap: no tier is faster, so it goes back to HIGH and stops probing', () => {
    const storage = memoryStorage();
    const manager = new QualityManager({ storage, search: '' });
    const { changes } = play(manager, { intervalMs: 1000 / 30, durationMs: 90000 });
    expect(changes.map((c) => [c.tier, c.reason])).toEqual([
      ['medium', 'auto-step-down'],
      ['low', 'auto-step-down'],
      ['high', 'auto-capped'],
    ]);
    expect(manager.getActiveTier()).toBe('high');
    expect(manager.isCapped()).toBe(true);
    // nothing about the probe was stored: the next session starts on HIGH and may probe again
    expect(storage.getItem(QUALITY_STORAGE_KEY)).toBe(null);
    const next = new QualityManager({ storage, search: '' });
    expect(next.getActiveTier()).toBe('high');
    expect(next.isCapped()).toBe(false);
  });

  it('20 fps real load: ends on LOW even though LOW is still under 40 fps', () => {
    const storage = memoryStorage();
    const manager = new QualityManager({ storage, search: '' });
    const { changes } = play(manager, { intervalMs: vsync60({ high: 48, medium: 40, low: 30 }), durationMs: 60000 });
    expect(changes.map((c) => c.tier)).toEqual(['medium', 'low']);
    expect(manager.getActiveTier()).toBe('low');
    expect(manager.isCapped()).toBe(false);
    expect(stored(storage).autoTier).toBe('low');
  });

  it('steps down on a hopelessly slow device with very long frames', () => {
    const manager = new QualityManager({ storage: memoryStorage(), search: '' });
    const { changes } = play(manager, { intervalMs: (tier) => ({ high: 1600, medium: 600, low: 300 })[tier], durationMs: 60000 });
    expect(changes.map((c) => c.tier)).toEqual(['medium', 'low']);
  });

  it('leaves 72 fps on a 144 Hz display alone', () => {
    const manager = new QualityManager({ storage: memoryStorage(), search: '' });
    const { changes } = play(manager, { intervalMs: 1000 / 72, durationMs: 30000 });
    expect(changes).toEqual([]);
    expect(manager.getActiveTier()).toBe('high');
  });

  it('switches at most once per direction in a probe and not at all once capped', () => {
    const manager = new QualityManager({ storage: memoryStorage(), search: '' });
    const { changes } = play(manager, { intervalMs: 1000 / 30, durationMs: 300000 });
    expect(changes).toHaveLength(3);
    expect(changes.filter((c) => c.reason === 'auto-capped')).toHaveLength(1);
  });

  it('a manual choice during a probe ends it without storing the probed tier', () => {
    const storage = memoryStorage();
    const manager = new QualityManager({ storage, search: '' });
    const { changes } = play(manager, { intervalMs: 1000 / 30, durationMs: 4500 });
    expect(changes.map((c) => c.tier)).toEqual(['medium']);
    expect(manager.isProbing()).toBe(true);
    manager.setPreference('auto');
    expect(manager.isProbing()).toBe(false);
    expect(manager.getActiveTier()).toBe('high');
    expect(stored(storage).autoTier).toBe('high');
  });

  it('is not moved by isolated hitches', () => {
    const manager = new QualityManager({ storage: memoryStorage(), search: '' });
    let t = 0;
    for (let i = 0; i < 2000; i++) {
      t += i % 10 === 0 ? 120 : 16.7;
      expect(manager.sampleFrame(t, true)).toBe(null);
    }
  });

  it('ignores frames outside of active play', () => {
    const manager = new QualityManager({ storage: memoryStorage(), search: '' });
    const { changes } = play(manager, { intervalMs: 80, durationMs: 20000, eligible: false });
    expect(changes).toEqual([]);
  });

  it('ignores the first second after play resumes', () => {
    const manager = new QualityManager({ storage: memoryStorage(), search: '' });
    // 2.5 s of slow play, a pause (ineligible), then fast play: no full slow window ever forms
    let r = play(manager, { intervalMs: 50, durationMs: 2500 });
    r = play(manager, { from: r.t, intervalMs: 50, durationMs: 500, eligible: false });
    r = play(manager, { from: r.t, intervalMs: 50, durationMs: 900 });
    r = play(manager, { from: r.t, intervalMs: 16.7, durationMs: 10000 });
    expect(manager.getActiveTier()).toBe('high');
  });

  it('treats a very long gap as a discontinuity, not a frame', () => {
    const manager = new QualityManager({ storage: memoryStorage(), search: '' });
    let r = play(manager, { intervalMs: 16.7, durationMs: 2000 });
    const gapEnd = r.t + AUTO_QUALITY_CONFIG.maxFrameGapMs + 100;
    expect(manager.sampleFrame(gapEnd, true)).toBe(null);
    r = play(manager, { from: gapEnd, intervalMs: 16.7, durationMs: 8000 });
    expect(r.changes).toEqual([]);
  });

  it('does nothing with a manual preference', () => {
    const manager = new QualityManager({ storage: memoryStorage(), search: '' });
    manager.setPreference('high');
    const { changes } = play(manager, { intervalMs: 80, durationMs: 20000 });
    expect(changes).toEqual([]);
    expect(manager.getActiveTier()).toBe('high');
  });

  it('steps up only at a round boundary after long stable play', () => {
    const storage = memoryStorage({ [QUALITY_STORAGE_KEY]: JSON.stringify({ preference: 'auto', autoTier: 'low', autoCeiling: 'high' }) });
    const manager = new QualityManager({ storage, search: '' });
    let r = play(manager, { intervalMs: 16.7, durationMs: AUTO_QUALITY_CONFIG.stepUpStableMs / 2 });
    expect(manager.hasPendingStepUp()).toBe(false);
    expect(manager.takeStepUpAtRoundBoundary(r.t)).toBe(null);
    r = play(manager, { from: r.t, intervalMs: 16.7, durationMs: AUTO_QUALITY_CONFIG.stepUpStableMs });
    expect(r.changes).toEqual([]);
    expect(manager.getActiveTier()).toBe('low'); // not applied mid-round
    expect(manager.hasPendingStepUp()).toBe(true);
    expect(manager.takeStepUpAtRoundBoundary(r.t)).toEqual({ tier: 'medium', reason: 'auto-step-up' });
    expect(manager.getActiveTier()).toBe('medium');
    expect(stored(storage).autoTier).toBe('medium');
  });

  it('does not step up when play is merely at 30 fps', () => {
    const storage = memoryStorage({ [QUALITY_STORAGE_KEY]: JSON.stringify({ preference: 'auto', autoTier: 'low' }) });
    const manager = new QualityManager({ storage, search: '' });
    play(manager, { intervalMs: 33.3, durationMs: 120000 });
    expect(manager.hasPendingStepUp()).toBe(false);
  });

  it('lowers the ceiling for good when a step-up fails right away', () => {
    const storage = memoryStorage({ [QUALITY_STORAGE_KEY]: JSON.stringify({ preference: 'auto', autoTier: 'medium', autoCeiling: 'high' }) });
    const manager = new QualityManager({ storage, search: '' });
    let r = play(manager, { intervalMs: 16.7, durationMs: AUTO_QUALITY_CONFIG.stepUpStableMs + 5000 });
    expect(manager.takeStepUpAtRoundBoundary(r.t)?.tier).toBe('high');
    // HIGH is too slow: back to MEDIUM within the probation time
    r = play(manager, { from: r.t, intervalMs: 45, durationMs: 6000 });
    expect(r.changes).toEqual([expect.objectContaining({ tier: 'medium', reason: 'auto-step-up-failed' })]);
    expect(manager.getAutoCeiling()).toBe('medium');
    expect(stored(storage)).toMatchObject({ autoTier: 'medium', autoCeiling: 'medium' });
    // long stable play never earns HIGH again, also not in a later session
    r = play(manager, { from: r.t, intervalMs: 16.7, durationMs: AUTO_QUALITY_CONFIG.stepUpStableMs * 2 });
    expect(manager.hasPendingStepUp()).toBe(false);
    const next = new QualityManager({ storage, search: '' });
    expect(next.getActiveTier()).toBe('medium');
    expect(next.getAutoCeiling()).toBe('medium');
    // choosing Auto again in the settings forgets it
    next.setPreference('auto');
    expect(next.getAutoCeiling()).toBe('high');
  });

  it('re-applies the grace period after a tier switch', () => {
    const manager = new QualityManager({ storage: memoryStorage(), search: '' });
    let r = play(manager, { intervalMs: 16.7, durationMs: 2000 });
    manager.noteTierApplied(r.t);
    // the first second after the switch is slow (shader warm-up), the rest is fine
    r = play(manager, { from: r.t, intervalMs: 60, durationMs: 950 });
    r = play(manager, { from: r.t, intervalMs: 16.7, durationMs: 8000 });
    expect(manager.getActiveTier()).toBe('high');
  });
});
