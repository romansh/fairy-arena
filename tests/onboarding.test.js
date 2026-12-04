import { describe, expect, it, vi } from 'vitest';
import {
  ONBOARDING_DEFAULTS,
  ONBOARDING_STEPS,
  ONBOARDING_STORAGE_KEY,
  Onboarding,
  markOnboarded,
  parseOnboardingOverride,
  shouldRunOnboarding,
} from '../src/ui/Onboarding.js';

/** Steps the machine in 0.1 s ticks and returns the hint of every tick. */
function run(onboarding, seconds, perTick = null) {
  const hints = [];
  const ticks = Math.round(seconds / 0.1);
  for (let i = 0; i < ticks; i++) {
    if (perTick) perTick(i);
    hints.push(onboarding.update(0.1));
  }
  return hints;
}

function create(overrides = {}) {
  const events = { steps: [], done: [] };
  const onboarding = new Onboarding({
    onStep: (step) => events.steps.push(step),
    onDone: (result) => events.done.push(result),
    ...overrides,
  });
  return { onboarding, events };
}

describe('Onboarding sequence', () => {
  it('does nothing before start()', () => {
    const { onboarding, events } = create();
    expect(onboarding.active).toBe(false);
    expect(onboarding.update(5)).toBeNull();
    onboarding.notify('enemyHit');
    onboarding.addTurn(5);
    expect(events.steps).toEqual([]);
    expect(events.done).toEqual([]);
  });

  it('waits a moment, then shows the steer hint first', () => {
    const { onboarding, events } = create();
    onboarding.start();
    expect(onboarding.active).toBe(true);
    expect(onboarding.hint).toBeNull();
    expect(onboarding.update(ONBOARDING_DEFAULTS.startDelaySec - 0.2)).toBeNull();
    expect(onboarding.update(0.3)).toBe('steer');
    expect(onboarding.hint).toBe('steer');
    expect(events.steps).toEqual(['steer']);
  });

  it('shows the three hints one after the other when the player does nothing', () => {
    const { onboarding, events } = create();
    onboarding.start();
    const hints = run(onboarding, 40);
    const order = hints.filter((hint, i) => hint && hint !== hints[i - 1]);
    expect(order).toEqual(ONBOARDING_STEPS);
    expect(events.steps).toEqual([...ONBOARDING_STEPS]);
    expect(events.done).toEqual([{ reason: 'completed', shown: 3, timedOut: 3 }]);
    expect(onboarding.active).toBe(false);
    expect(onboarding.finished).toBe(true);
  });

  it('keeps each hint up for its timeout when nothing is done', () => {
    const { onboarding } = create();
    onboarding.start();
    onboarding.update(ONBOARDING_DEFAULTS.startDelaySec + 0.01);
    expect(onboarding.hint).toBe('steer');
    run(onboarding, ONBOARDING_DEFAULTS.timeoutSec.steer - 0.3);
    expect(onboarding.hint).toBe('steer');
    run(onboarding, 0.5);
    expect(onboarding.hint).not.toBe('steer');
  });

  it('never shows two hints at once and leaves a gap between them', () => {
    const { onboarding } = create();
    onboarding.start();
    const hints = run(onboarding, 40);
    let previous = null;
    let gapSeen = false;
    for (const hint of hints) {
      if (previous && hint && hint !== previous) throw new Error('a hint replaced another without a gap');
      if (previous && !hint) gapSeen = true;
      previous = hint;
    }
    expect(gapSeen).toBe(true);
  });

  it('the steer hint goes away once the player has turned about a radian', () => {
    const { onboarding } = create();
    onboarding.start();
    onboarding.update(1);
    expect(onboarding.hint).toBe('steer');
    onboarding.addTurn(0.4);
    onboarding.addTurn(-0.4);
    onboarding.update(0.1);
    expect(onboarding.hint).toBe('steer');
    onboarding.addTurn(0.3); // 1.1 rad in total, left and right both count
    onboarding.update(0.1);
    expect(onboarding.hint).toBeNull();
    run(onboarding, ONBOARDING_DEFAULTS.gapSec + 0.2);
    expect(onboarding.hint).toBe('aim');
  });

  it('the aim hint goes away on the first hit and the cloud hint on the first scoop', () => {
    const { onboarding, events } = create();
    onboarding.start();
    onboarding.update(1);
    onboarding.addTurn(2);
    run(onboarding, 1);
    expect(onboarding.hint).toBe('aim');
    onboarding.notify('enemyHit');
    onboarding.update(0.1);
    expect(onboarding.hint).toBeNull();
    run(onboarding, 1);
    expect(onboarding.hint).toBe('cloud');
    onboarding.notify('enemyScooped');
    onboarding.update(0.1);
    expect(onboarding.hint).toBeNull();
    expect(onboarding.finished).toBe(true);
    expect(events.done).toEqual([{ reason: 'completed', shown: 3, timedOut: 0 }]);
  });

  it('skips a step the player has already done before its turn', () => {
    const { onboarding, events } = create();
    onboarding.start();
    onboarding.notify('enemyHit'); // before any hint showed
    onboarding.addTurn(3);
    const hints = run(onboarding, 4);
    expect(hints.find(Boolean)).toBe('cloud');
    expect(events.steps).toEqual(['cloud']);
  });

  it('ends at once when every goal was reached before the first hint', () => {
    const { onboarding, events } = create();
    onboarding.start();
    onboarding.addTurn(3);
    onboarding.notify('enemyHit');
    onboarding.notify('enemyScooped');
    onboarding.update(2);
    expect(events.steps).toEqual([]);
    expect(events.done).toEqual([{ reason: 'completed', shown: 0, timedOut: 0 }]);
  });

  it('finish() ends it early, reports once and hides the hint', () => {
    const { onboarding, events } = create();
    onboarding.start();
    onboarding.update(1);
    expect(onboarding.hint).toBe('steer');
    onboarding.finish('round_end');
    expect(onboarding.hint).toBeNull();
    expect(onboarding.active).toBe(false);
    onboarding.finish('menu');
    expect(events.done).toEqual([{ reason: 'round_end', shown: 1, timedOut: 0 }]);
    expect(onboarding.update(10)).toBeNull();
  });

  it('start() begins a fresh sequence after one has finished', () => {
    const { onboarding, events } = create();
    onboarding.start();
    run(onboarding, 40);
    expect(onboarding.finished).toBe(true);
    onboarding.start();
    expect(onboarding.active).toBe(true);
    run(onboarding, 2);
    expect(onboarding.hint).toBe('steer');
    expect(events.steps.filter((step) => step === 'steer')).toHaveLength(2);
  });

  it('ignores junk input', () => {
    const { onboarding } = create();
    onboarding.start();
    onboarding.addTurn(NaN);
    onboarding.addTurn(undefined);
    onboarding.notify('something else');
    expect(onboarding.update(NaN)).toBeNull();
    expect(onboarding.update(-5)).toBeNull();
    onboarding.update(1);
    expect(onboarding.hint).toBe('steer');
  });

  it('timeouts and timings are configurable', () => {
    const onStep = vi.fn();
    const onboarding = new Onboarding({ onStep, startDelaySec: 0, gapSec: 0, timeoutSec: { steer: 1, aim: 1, cloud: 1 } });
    onboarding.start();
    run(onboarding, 4);
    expect(onStep.mock.calls.map(([step]) => step)).toEqual(['steer', 'aim', 'cloud']);
  });
});

describe('Onboarding flag and URL override', () => {
  const memory = (initial = {}) => {
    const data = { ...initial };
    return {
      getItem: (key) => (key in data ? data[key] : null),
      setItem: (key, value) => { data[key] = String(value); },
      data,
    };
  };

  it('parses ?onboarding=1 and =0, nothing else', () => {
    expect(parseOnboardingOverride('?onboarding=1')).toBe(true);
    expect(parseOnboardingOverride('?a=b&onboarding=0')).toBe(false);
    expect(parseOnboardingOverride('?onboarding=maybe')).toBeNull();
    expect(parseOnboardingOverride('')).toBeNull();
    expect(parseOnboardingOverride(undefined)).toBeNull();
  });

  it('runs for a first-time player only', () => {
    const storage = memory();
    expect(shouldRunOnboarding({ search: '', storage })).toBe(true);
    markOnboarded(storage);
    expect(storage.data[ONBOARDING_STORAGE_KEY]).toBe('1');
    expect(shouldRunOnboarding({ search: '', storage })).toBe(false);
  });

  it('the URL override wins over the stored flag', () => {
    const done = memory({ [ONBOARDING_STORAGE_KEY]: '1' });
    expect(shouldRunOnboarding({ search: '?onboarding=1', storage: done })).toBe(true);
    expect(shouldRunOnboarding({ search: '?onboarding=0', storage: memory() })).toBe(false);
  });

  it('survives missing or throwing storage', () => {
    expect(shouldRunOnboarding({ search: '', storage: null })).toBe(true);
    const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
    expect(shouldRunOnboarding({ search: '', storage: broken })).toBe(true);
    expect(() => markOnboarded(broken)).not.toThrow();
    expect(() => markOnboarded(null)).not.toThrow();
  });
});
