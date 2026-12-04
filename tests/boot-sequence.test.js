import { describe, expect, it, vi } from 'vitest';
import { BootProgress, runBootSequence, yieldToEventLoop } from '../src/core/BootSequence.js';

describe('BootProgress', () => {
  const stages = [
    { id: 'a', label: 'A', weight: 1 },
    { id: 'b', label: 'B', weight: 3 },
    { id: 'c', label: 'C', weight: 0 },
    { id: 'd', label: 'D', weight: 4 },
  ];

  it('maps stage-local progress onto the weighted total', () => {
    const progress = new BootProgress(stages);
    expect(progress.value).toBe(0);
    progress.begin('a');
    expect(progress.label).toBe('A');
    progress.update(0.5);
    expect(progress.value).toBeCloseTo(0.5 / 8);
    progress.complete();
    expect(progress.value).toBeCloseTo(1 / 8);
    progress.begin('b');
    progress.update(1 / 3);
    expect(progress.value).toBeCloseTo(2 / 8);
    progress.complete();
    progress.begin('c');
    progress.complete();
    expect(progress.value).toBeCloseTo(4 / 8);
    progress.begin('d');
    progress.complete();
    expect(progress.value).toBe(1);
  });

  it('never moves backwards and clamps bad input', () => {
    const progress = new BootProgress(stages);
    progress.begin('b');
    progress.update(0.9);
    const high = progress.value;
    progress.update(0.2);
    progress.update(Number.NaN);
    progress.update(-3);
    expect(progress.value).toBe(high);
    progress.update(7);
    expect(progress.value).toBeCloseTo(4 / 8);
  });

  it('counts skipped stages as done and rejects going back', () => {
    const progress = new BootProgress(stages);
    progress.begin('d');
    expect(progress.value).toBeCloseTo(4 / 8);
    expect(() => progress.begin('a')).toThrow();
    expect(() => progress.begin('nope')).toThrow();
  });

  it('treats a missing weight as 1', () => {
    const progress = new BootProgress([{ id: 'x' }, { id: 'y' }]);
    progress.begin('y');
    expect(progress.value).toBeCloseTo(0.5);
  });
});

describe('runBootSequence', () => {
  it('runs stages in order and yields to the browser between them, not after the last', async () => {
    const events = [];
    const yieldToBrowser = vi.fn(async () => {
      events.push('yield');
    });
    const stages = ['one', 'two', 'three'].map((id) => ({
      id,
      label: id.toUpperCase(),
      run: async () => {
        events.push(id);
      },
    }));

    const result = await runBootSequence(stages, { yieldToBrowser });

    expect(events).toEqual(['one', 'yield', 'two', 'yield', 'three']);
    expect(result).toBe(1);
  });

  it('reports labels and monotonic progress, including progress inside a stage', async () => {
    const updates = [];
    await runBootSequence([
      { id: 'load', label: 'Loading models', weight: 1, run: ({ report }) => { report(0.5); report(0.25); } },
      { id: 'warm', label: 'Warming up shaders', weight: 3, run: () => {} },
    ], {
      yieldToBrowser: async () => {},
      onUpdate: (state) => updates.push(state),
    });

    expect(updates[0]).toEqual({ stageId: 'load', label: 'Loading models', progress: 0 });
    expect(updates.some((u) => u.stageId === 'load' && Math.abs(u.progress - 0.125) < 1e-9)).toBe(true);
    expect(updates.at(-1)).toEqual({ stageId: 'warm', label: 'Warming up shaders', progress: 1 });
    for (let i = 1; i < updates.length; i++) {
      expect(updates[i].progress).toBeGreaterThanOrEqual(updates[i - 1].progress);
    }
  });

  it('lets a long stage yield inside its own work', async () => {
    const yieldToBrowser = vi.fn(async () => {});
    await runBootSequence([
      {
        id: 'bots',
        label: 'Summoning the fairies',
        run: async ({ yieldToBrowser: yieldInside }) => {
          await yieldInside();
          await yieldInside();
        },
      },
    ], { yieldToBrowser });
    expect(yieldToBrowser).toHaveBeenCalledTimes(2);
  });

  it('stops at a failing stage and tags the error with the stage id', async () => {
    const later = vi.fn();
    const failure = new Error('no WebGL');
    await expect(runBootSequence([
      { id: 'ok', label: 'OK', run: () => {} },
      { id: 'graphics', label: 'Starting the graphics', run: () => { throw failure; } },
      { id: 'never', label: 'Never', run: later },
    ], { yieldToBrowser: async () => {} })).rejects.toBe(failure);
    expect(failure.bootStage).toBe('graphics');
    expect(later).not.toHaveBeenCalled();
  });
});

describe('yieldToEventLoop', () => {
  it('resolves in a later task', async () => {
    let microtaskRan = false;
    Promise.resolve().then(() => {
      microtaskRan = true;
    });
    await yieldToEventLoop();
    expect(microtaskRan).toBe(true);
  });
});
