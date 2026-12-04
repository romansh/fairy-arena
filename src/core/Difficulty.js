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

// Endless rounds (after the last scripted round): the team size stays at its cap and the cloud
// and the bots get a little harder each round, for ENDLESS_MAX_STEP rounds, then it plateaus.
// The caps are the ranges RuntimeTuning accepts, so the cloud never leaves its tested range.
export const ENDLESS_MAX_STEP = 6;
export const ENDLESS_CLOUD_SPEED_STEP = 1.5; // percentage points per endless round
export const ENDLESS_CAPTURE_DIAMETER_STEP = 0.05;
export const ENDLESS_AGGRESSION_STEP = 0.01;
export const MAX_CLOUD_SPEED_PERCENT = 100;
export const MAX_CLOUD_CAPTURE_DIAMETER = 4.4;
// Bot flight speed: +10% per scripted round, then +2% per endless round (same cap as above).
export const ROUND_BOT_SPEED_STEP = 0.10;
export const ENDLESS_BOT_SPEED_STEP = 0.02;

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

/** 0 in the scripted rounds, 1 in the first endless round, ... capped at ENDLESS_MAX_STEP. */
export function getEndlessStep(roundIndex = 0, roundLimit = 1) {
  const limit = Math.max(1, Math.round(finiteOr(roundLimit, 1)));
  const index = Math.max(0, Math.round(finiteOr(roundIndex, 0)));
  return Math.min(ENDLESS_MAX_STEP, Math.max(0, index - (limit - 1)));
}

/** Flight speed factor of the bots in a round: 1 in round 1, +10% per scripted round, +2% per endless round. */
export function getRoundBotSpeedMultiplier(roundIndex = 0, roundLimit = 1) {
  const limit = Math.max(1, Math.round(finiteOr(roundLimit, 1)));
  const index = Math.max(0, Math.round(finiteOr(roundIndex, 0)));
  return 1 + Math.min(index, limit - 1) * ROUND_BOT_SPEED_STEP + getEndlessStep(index, limit) * ENDLESS_BOT_SPEED_STEP;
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
  let cloudCaptureDiameter = lerp(startCaptureDiameter, finalCaptureDiameter, progress);
  const cloudPlayerTargetRatio = lerp(ROUND_ONE_PLAYER_TARGET_RATIO, FINAL_ROUND_PLAYER_TARGET_RATIO, progress);

  // Endless rounds: small steps on top of the final values, never above the caps (and never
  // lower than the final values when the file is already tuned above a cap).
  const endlessStep = getEndlessStep(effectiveRoundIndex, roundLimit);
  if (endlessStep > 0) {
    cloudAggression = Math.max(cloudAggression, Math.min(MAX_CLOUD_AGGRESSION, cloudAggression + endlessStep * ENDLESS_AGGRESSION_STEP));
    cloudSpeedPercent = Math.max(cloudSpeedPercent, Math.min(MAX_CLOUD_SPEED_PERCENT, cloudSpeedPercent + endlessStep * ENDLESS_CLOUD_SPEED_STEP));
    cloudCaptureDiameter = Math.max(cloudCaptureDiameter, Math.min(MAX_CLOUD_CAPTURE_DIAMETER, cloudCaptureDiameter + endlessStep * ENDLESS_CAPTURE_DIAMETER_STEP));
  }

  if (mercy) cloudSpeedPercent *= MERCY_CLOUD_SPEED_FACTOR;
  if (overtime) {
    cloudAggression = Math.max(cloudAggression, Math.min(MAX_CLOUD_AGGRESSION, cloudAggression + OVERTIME_AGGRESSION_BONUS));
  }

  return {
    roundIndex: effectiveRoundIndex,
    progress,
    endlessStep,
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
