import { describe, it, expect } from 'vitest';
import {
  computeCloudDifficulty,
  applyCloudDifficulty,
  getRoundProgress,
  getDifficultyRoundIndex,
  isMercyActive,
  ROUND_ONE_CLOUD_AGGRESSION,
  ROUND_ONE_CLOUD_SPEED_PERCENT,
  ROUND_ONE_CLOUD_CAPTURE_DIAMETER,
  ROUND_ONE_PLAYER_TARGET_RATIO,
  MERCY_CLOUD_SPEED_FACTOR,
  OVERTIME_AGGRESSION_BONUS,
} from '../src/core/Difficulty.js';

// public/game-tuning.json: these now describe the final round.
const FILE_TUNING = Object.freeze({
  cloudAggression: 0.95,
  cloudCaptureDiameter: 4,
  cloudSpeedPercent: 90,
  playerFlightSpeed: 1.45,
  botFlightSpeed: 1.65,
});

describe('Difficulty curve', () => {
  it('starts round 1 at the gentle values', () => {
    const d = computeCloudDifficulty({ roundIndex: 0, roundLimit: 5, tuning: FILE_TUNING });
    expect(ROUND_ONE_CLOUD_AGGRESSION).toBe(0.4);
    expect(ROUND_ONE_CLOUD_SPEED_PERCENT).toBe(55);
    expect(ROUND_ONE_CLOUD_CAPTURE_DIAMETER).toBe(2.4);
    expect(d.cloudAggression).toBeCloseTo(0.4, 10);
    expect(d.cloudSpeedPercent).toBeCloseTo(55, 10);
    expect(d.cloudCaptureDiameter).toBeCloseTo(2.4, 10);
    expect(d.cloudPlayerTargetRatio).toBeCloseTo(ROUND_ONE_PLAYER_TARGET_RATIO, 10);
    expect(d.cloudPlayerTargetRatio).toBeLessThanOrEqual(0.6);
    expect(d.mercy).toBe(false);
  });

  it('reaches the tuning file values in the final round, with no player preference', () => {
    const d = computeCloudDifficulty({ roundIndex: 4, roundLimit: 5, tuning: FILE_TUNING });
    expect(d.cloudAggression).toBeCloseTo(0.95, 10);
    expect(d.cloudSpeedPercent).toBeCloseTo(90, 10);
    expect(d.cloudCaptureDiameter).toBeCloseTo(4, 10);
    expect(d.cloudPlayerTargetRatio).toBeCloseTo(1, 10);
  });

  it('is linear in between', () => {
    const rounds = [0, 1, 2, 3, 4].map((roundIndex) => computeCloudDifficulty({ roundIndex, roundLimit: 5, tuning: FILE_TUNING }));
    const mid = rounds[2];
    expect(mid.cloudAggression).toBeCloseTo((0.4 + 0.95) / 2, 10);
    expect(mid.cloudSpeedPercent).toBeCloseTo((55 + 90) / 2, 10);
    expect(mid.cloudCaptureDiameter).toBeCloseTo((2.4 + 4) / 2, 10);
    for (let i = 1; i < rounds.length; i++) {
      const step = rounds[i].cloudSpeedPercent - rounds[i - 1].cloudSpeedPercent;
      expect(step).toBeCloseTo(35 / 4, 10);
      expect(rounds[i].cloudPlayerTargetRatio).toBeGreaterThan(rounds[i - 1].cloudPlayerTargetRatio);
    }
  });

  it('clamps round progress and handles a single-round match', () => {
    expect(getRoundProgress(0, 5)).toBe(0);
    expect(getRoundProgress(4, 5)).toBe(1);
    expect(getRoundProgress(9, 5)).toBe(1);
    expect(getRoundProgress(-3, 5)).toBe(0);
    expect(getRoundProgress(0, 1)).toBe(1);
  });

  it('never makes round 1 harder than a softer final-round file', () => {
    const soft = { cloudAggression: 0.3, cloudSpeedPercent: 40, cloudCaptureDiameter: 2 };
    const first = computeCloudDifficulty({ roundIndex: 0, roundLimit: 5, tuning: soft });
    expect(first.cloudAggression).toBeCloseTo(0.3, 10);
    expect(first.cloudSpeedPercent).toBeCloseTo(40, 10);
    expect(first.cloudCaptureDiameter).toBeCloseTo(2, 10);
  });

  it('falls back to the runtime defaults when tuning values are missing', () => {
    const d = computeCloudDifficulty({ roundIndex: 0, roundLimit: 5, tuning: {} });
    expect(Number.isFinite(d.cloudAggression)).toBe(true);
    expect(Number.isFinite(d.cloudSpeedPercent)).toBe(true);
    expect(Number.isFinite(d.cloudCaptureDiameter)).toBe(true);
  });
});

describe('Mercy rule', () => {
  it('starts after two consecutive losses', () => {
    expect(isMercyActive(0)).toBe(false);
    expect(isMercyActive(1)).toBe(false);
    expect(isMercyActive(2)).toBe(true);
    expect(isMercyActive(5)).toBe(true);
  });

  it('plays one round earlier, never before round 1', () => {
    expect(getDifficultyRoundIndex(3, 2)).toBe(2);
    expect(getDifficultyRoundIndex(3, 1)).toBe(3);
    expect(getDifficultyRoundIndex(0, 4)).toBe(0);
  });

  it('uses the previous round values and a further 10% slower cloud', () => {
    const normalRound3 = computeCloudDifficulty({ roundIndex: 2, roundLimit: 5, tuning: FILE_TUNING });
    const mercyRound4 = computeCloudDifficulty({ roundIndex: 3, roundLimit: 5, consecutiveLosses: 2, tuning: FILE_TUNING });
    expect(mercyRound4.mercy).toBe(true);
    expect(mercyRound4.roundIndex).toBe(2);
    expect(mercyRound4.cloudAggression).toBeCloseTo(normalRound3.cloudAggression, 10);
    expect(mercyRound4.cloudCaptureDiameter).toBeCloseTo(normalRound3.cloudCaptureDiameter, 10);
    expect(mercyRound4.cloudPlayerTargetRatio).toBeCloseTo(normalRound3.cloudPlayerTargetRatio, 10);
    expect(mercyRound4.cloudSpeedPercent).toBeCloseTo(normalRound3.cloudSpeedPercent * MERCY_CLOUD_SPEED_FACTOR, 10);
    expect(MERCY_CLOUD_SPEED_FACTOR).toBeCloseTo(0.9, 10);
  });

  it('still slows the cloud in round 1', () => {
    const d = computeCloudDifficulty({ roundIndex: 0, roundLimit: 5, consecutiveLosses: 3, tuning: FILE_TUNING });
    expect(d.cloudSpeedPercent).toBeCloseTo(55 * 0.9, 10);
    expect(d.cloudAggression).toBeCloseTo(0.4, 10);
  });
});

describe('Overtime and application', () => {
  it('bumps aggression in overtime, capped at the tuning maximum', () => {
    const calm = computeCloudDifficulty({ roundIndex: 0, roundLimit: 5, tuning: FILE_TUNING });
    const overtime = computeCloudDifficulty({ roundIndex: 0, roundLimit: 5, tuning: FILE_TUNING, overtime: true });
    expect(overtime.cloudAggression).toBeCloseTo(calm.cloudAggression + OVERTIME_AGGRESSION_BONUS, 10);
    const finalOvertime = computeCloudDifficulty({ roundIndex: 4, roundLimit: 5, tuning: FILE_TUNING, overtime: true });
    expect(finalOvertime.cloudAggression).toBeCloseTo(0.95, 10);
  });

  it('builds the cloud tuning without touching the file values', () => {
    const tuning = { ...FILE_TUNING };
    const d = computeCloudDifficulty({ roundIndex: 0, roundLimit: 5, tuning });
    const cloudTuning = applyCloudDifficulty(tuning, d);
    expect(cloudTuning).not.toBe(tuning);
    expect(cloudTuning.cloudAggression).toBeCloseTo(0.4, 10);
    expect(cloudTuning.cloudSpeedPercent).toBeCloseTo(55, 10);
    expect(cloudTuning.cloudCaptureDiameter).toBeCloseTo(2.4, 10);
    expect(cloudTuning.cloudPlayerTargetRatio).toBeCloseTo(0.55, 10);
    expect(cloudTuning.playerFlightSpeed).toBe(1.45);
    expect(tuning).toEqual(FILE_TUNING);
  });
});
