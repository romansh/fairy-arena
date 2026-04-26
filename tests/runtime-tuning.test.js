import { describe, it, expect } from 'vitest';
import { normalizeRuntimeTuning, DEFAULT_RUNTIME_TUNING } from '../src/core/RuntimeTuning.js';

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
});
