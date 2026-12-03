// Round-based difficulty curve for the cloud monster.
//
// The values in game-tuning.json describe the FINAL round. Round 1 starts from the
// gentle values below and every round in between is a linear blend. A mercy rule
// plays one step easier after the player lost several rounds in a row.
// Everything here is pure: Game feeds in the round state and applies the result
// to the cloud without persisting it.

import { DEFAULT_RUNTIME_TUNING } from './RuntimeTuning.js';

export const ROUND_ONE_CLOUD_AGGRESSION = 0.4;
export const ROUND_ONE_CLOUD_SPEED_PERCENT = 55;
export const ROUND_ONE_CLOUD_CAPTURE_DIAMETER = 2.4;
// The cloud only goes for the player when the player is closer than this
// fraction of the nearest bot's distance. 1 = no preference.
export const ROUND_ONE_PLAYER_TARGET_RATIO = 0.55;
export const FINAL_ROUND_PLAYER_TARGET_RATIO = 1;

export const MERCY_LOSS_STREAK = 2;
export const MERCY_CLOUD_SPEED_FACTOR = 0.9;

export const OVERTIME_AGGRESSION_BONUS = 0.08;
export const MAX_CLOUD_AGGRESSION = 0.95;

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function isMercyActive(consecutiveLosses = 0) {
  return finiteOr(consecutiveLosses, 0) >= MERCY_LOSS_STREAK;
}

// Round index actually used for the curve: one round earlier while mercy is active.
export function getDifficultyRoundIndex(roundIndex = 0, consecutiveLosses = 0) {
  const index = Math.max(0, Math.round(finiteOr(roundIndex, 0)));
  return isMercyActive(consecutiveLosses) ? Math.max(0, index - 1) : index;
}

// 0 in round 1, 1 in the final round, linear in between.
export function getRoundProgress(roundIndex = 0, roundLimit = 1) {
  const limit = Math.max(1, Math.round(finiteOr(roundLimit, 1)));
  if (limit <= 1) return 1;
  const index = Math.min(limit - 1, Math.max(0, finiteOr(roundIndex, 0)));
  return index / (limit - 1);
}

export function computeCloudDifficulty({
  roundIndex = 0,
  roundLimit = 1,
  consecutiveLosses = 0,
  tuning = {},
  overtime = false,
} = {}) {
  const mercy = isMercyActive(consecutiveLosses);
  const effectiveRoundIndex = getDifficultyRoundIndex(roundIndex, consecutiveLosses);
  const progress = getRoundProgress(effectiveRoundIndex, roundLimit);

  const finalAggression = finiteOr(tuning?.cloudAggression, DEFAULT_RUNTIME_TUNING.cloudAggression);
  const finalSpeedPercent = finiteOr(tuning?.cloudSpeedPercent, DEFAULT_RUNTIME_TUNING.cloudSpeedPercent);
  const finalCaptureDiameter = finiteOr(tuning?.cloudCaptureDiameter, DEFAULT_RUNTIME_TUNING.cloudCaptureDiameter);

  // If the file is tuned below the round-one values, never make round 1 harder than the final round.
  const startAggression = Math.min(ROUND_ONE_CLOUD_AGGRESSION, finalAggression);
  const startSpeedPercent = Math.min(ROUND_ONE_CLOUD_SPEED_PERCENT, finalSpeedPercent);
  const startCaptureDiameter = Math.min(ROUND_ONE_CLOUD_CAPTURE_DIAMETER, finalCaptureDiameter);

  let cloudAggression = lerp(startAggression, finalAggression, progress);
  let cloudSpeedPercent = lerp(startSpeedPercent, finalSpeedPercent, progress);
  const cloudCaptureDiameter = lerp(startCaptureDiameter, finalCaptureDiameter, progress);
  const cloudPlayerTargetRatio = lerp(ROUND_ONE_PLAYER_TARGET_RATIO, FINAL_ROUND_PLAYER_TARGET_RATIO, progress);

  if (mercy) cloudSpeedPercent *= MERCY_CLOUD_SPEED_FACTOR;
  if (overtime) {
    cloudAggression = Math.max(cloudAggression, Math.min(MAX_CLOUD_AGGRESSION, cloudAggression + OVERTIME_AGGRESSION_BONUS));
  }

  return {
    roundIndex: effectiveRoundIndex,
    progress,
    mercy,
    overtime: overtime === true,
    cloudAggression,
    cloudSpeedPercent,
    cloudCaptureDiameter,
    cloudPlayerTargetRatio,
  };
}

// Tuning object for CloudMonster.setRuntimeTuning: the file values with the cloud
// fields replaced by the round's values. The input object is not modified.
export function applyCloudDifficulty(tuning = {}, difficulty = computeCloudDifficulty({ tuning })) {
  return {
    ...tuning,
    cloudAggression: difficulty.cloudAggression,
    cloudSpeedPercent: difficulty.cloudSpeedPercent,
    cloudCaptureDiameter: difficulty.cloudCaptureDiameter,
    cloudPlayerTargetRatio: difficulty.cloudPlayerTargetRatio,
  };
}
