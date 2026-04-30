import { describe, it, expect, vi } from 'vitest';
import { normalizeRuntimeTuning, DEFAULT_RUNTIME_TUNING, loadRuntimeTuning } from '../src/core/RuntimeTuning.js';

describe('RuntimeTuning normalization', () => {
  it('returns defaults for empty input', () => {
    const result = normalizeRuntimeTuning({});
    expect(result.cloudAggression).toBe(DEFAULT_RUNTIME_TUNING.cloudAggression);
    expect(result.cloudSpeedPercent).toBe(DEFAULT_RUNTIME_TUNING.cloudSpeedPercent);
    expect(result.playerFlightSpeed).toBe(DEFAULT_RUNTIME_TUNING.playerFlightSpeed);
    expect(result.botFlightSpeed).toBe(DEFAULT_RUNTIME_TUNING.botFlightSpeed);
    expect(result.pointBlankPushRadii).toBe(DEFAULT_RUNTIME_TUNING.pointBlankPushRadii);
    expect(result.freezeDuration).toBe(DEFAULT_RUNTIME_TUNING.freezeDuration);
    expect(result.crystalSpeedMul).toBe(DEFAULT_RUNTIME_TUNING.crystalSpeedMul);
    expect(result.crystalDuration).toBe(DEFAULT_RUNTIME_TUNING.crystalDuration);
    expect(result.teamCount).toBe(DEFAULT_RUNTIME_TUNING.teamCount);
    expect(result.initialTeamSize).toBe(DEFAULT_RUNTIME_TUNING.initialTeamSize);
    expect(result.capturedBotsForRespawn).toBe(DEFAULT_RUNTIME_TUNING.capturedBotsForRespawn);
    expect(result.masterVolume).toBe(DEFAULT_RUNTIME_TUNING.masterVolume);
    expect(result.shootAudioStyle).toBe(DEFAULT_RUNTIME_TUNING.shootAudioStyle);
  });

  it('uses 0.5s as the default freeze duration', () => {
    expect(DEFAULT_RUNTIME_TUNING.freezeDuration).toBe(0.5);
    expect(normalizeRuntimeTuning({}).freezeDuration).toBe(0.5);
  });

  it('clamps values to valid ranges', () => {
    const result = normalizeRuntimeTuning({
      cloudAggression: -5,
      cloudCaptureDiameter: -5,
      cloudSpeedPercent: -5,
      cloudAggressionMax: 99,
      fanLift: 99,
      playerFlightSpeed: 99,
      botFlightSpeed: 0.1,
      pointBlankPushRadii: 999,
      shotPower: 999,
      freezeDuration: 100,
      initialTeamSize: 999,
      crystalSpeedMul: 0.1,
      capturedBotsForRespawn: -1,
      masterVolume: 999,
      shootAudioStyle: 'broken',
    });
    expect(result.cloudAggression).toBe(0.2); // min
    expect(result.cloudCaptureDiameter).toBe(0.8); // min
    expect(result.cloudSpeedPercent).toBe(10); // min
    expect(result.fanLift).toBe(8.0); // max
    expect(result.playerFlightSpeed).toBe(2.2); // max
    expect(result.botFlightSpeed).toBe(0.6); // min
    expect(result.pointBlankPushRadii).toBe(50); // max
    expect(result.shotPower).toBe(40); // max
    expect(result.freezeDuration).toBe(3.0); // max
    expect(result.teamCount).toBe(2); // fixed
    expect(result.initialTeamSize).toBe(10); // max
    expect(result.crystalSpeedMul).toBe(1.0); // min
    expect(result.capturedBotsForRespawn).toBe(1); // min
    expect(result.masterVolume).toBe(2); // max
    expect(result.shootAudioStyle).toBe('classic');
  });

  it('rounds initialTeamSize to integer', () => {
    const result = normalizeRuntimeTuning({ initialTeamSize: 5.7, capturedBotsForRespawn: 4.6 });
    expect(result.teamCount).toBe(2);
    expect(result.initialTeamSize).toBe(6);
    expect(result.capturedBotsForRespawn).toBe(5);
  });

  it('migrates legacy botCount values into initialTeamSize', () => {
    const result = normalizeRuntimeTuning({ botCount: 20 });
    expect(result.teamCount).toBe(2);
    expect(result.initialTeamSize).toBe(10);
  });

  it('merges stored user overrides over the build-time tuning file', async () => {
    const originalFetch = globalThis.fetch;
    const originalStorage = globalThis.localStorage;
    const storage = {
      _store: new Map([[
        'fairy-arena-runtime-tuning',
        JSON.stringify({ version: 2, mode: 'patch', values: { masterVolume: 0.35, shootAudioStyle: 'flak' } }),
      ]]),
      getItem(key) { return this._store.has(key) ? this._store.get(key) : null; },
      setItem(key, value) { this._store.set(key, value); },
      removeItem(key) { this._store.delete(key); },
    };

    globalThis.localStorage = storage;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ playerFlightSpeed: 1.8, masterVolume: 1, shootAudioStyle: 'classic' }),
    }));

    try {
      const result = await loadRuntimeTuning({ preferFile: true });
      expect(result.playerFlightSpeed).toBe(1.8);
      expect(result.masterVolume).toBe(0.35);
      expect(result.shootAudioStyle).toBe('flak');
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.localStorage = originalStorage;
    }
  });

  it('ignores stored overrides when allowStoredOverrides is disabled', async () => {
    const originalStorage = globalThis.localStorage;
    const storage = {
      _store: new Map([[
        'fairy-arena-runtime-tuning',
        JSON.stringify({ version: 2, mode: 'patch', values: { masterVolume: 0 } }),
      ]]),
      getItem(key) { return this._store.has(key) ? this._store.get(key) : null; },
      setItem(key, value) { this._store.set(key, value); },
      removeItem(key) { this._store.delete(key); },
    };

    const previousEmbedded = globalThis.__FAIRY_ARENA_RUNTIME_TUNING__;
    globalThis.localStorage = storage;
    globalThis.__FAIRY_ARENA_RUNTIME_TUNING__ = { masterVolume: 1.35, shootAudioStyle: 'classic' };

    try {
      const result = await loadRuntimeTuning({ preferFile: false, allowStoredOverrides: false });
      expect(result.masterVolume).toBe(1.35);
    } finally {
      if (previousEmbedded === undefined) delete globalThis.__FAIRY_ARENA_RUNTIME_TUNING__;
      else globalThis.__FAIRY_ARENA_RUNTIME_TUNING__ = previousEmbedded;
      globalThis.localStorage = originalStorage;
    }
  });
});
