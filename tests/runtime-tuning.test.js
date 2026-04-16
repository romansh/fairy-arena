import { describe, it, expect } from 'vitest';
import { normalizeRuntimeTuning, DEFAULT_RUNTIME_TUNING } from '../src/core/RuntimeTuning.js';

describe('RuntimeTuning normalization', () => {
  it('returns defaults for empty input', () => {
    const result = normalizeRuntimeTuning({});
    expect(result.cloudAggression).toBe(DEFAULT_RUNTIME_TUNING.cloudAggression);
    expect(result.cloudSpeed).toBe(DEFAULT_RUNTIME_TUNING.cloudSpeed);
    expect(result.freezeDuration).toBe(DEFAULT_RUNTIME_TUNING.freezeDuration);
    expect(result.crystalSpeedMul).toBe(DEFAULT_RUNTIME_TUNING.crystalSpeedMul);
    expect(result.crystalDuration).toBe(DEFAULT_RUNTIME_TUNING.crystalDuration);
    expect(result.botCount).toBe(DEFAULT_RUNTIME_TUNING.botCount);
    expect(result.capturedBotsForRespawn).toBe(DEFAULT_RUNTIME_TUNING.capturedBotsForRespawn);
  });

  it('clamps values to valid ranges', () => {
    const result = normalizeRuntimeTuning({
      cloudSpeed: -5,
      freezeDuration: 100,
      botCount: 999,
      crystalSpeedMul: 0.1,
      capturedBotsForRespawn: -1,
    });
    expect(result.cloudSpeed).toBe(1.0); // min
    expect(result.freezeDuration).toBe(3.0); // max
    expect(result.botCount).toBe(20); // max
    expect(result.crystalSpeedMul).toBe(1.0); // min
    expect(result.capturedBotsForRespawn).toBe(1); // min
  });

  it('rounds botCount to integer', () => {
    const result = normalizeRuntimeTuning({ botCount: 5.7, capturedBotsForRespawn: 4.6 });
    expect(result.botCount).toBe(6);
    expect(result.capturedBotsForRespawn).toBe(5);
  });
});
