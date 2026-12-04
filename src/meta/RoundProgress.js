// The saved round progress (`fairy-arena-round-progress`) and the endless-round copy.
//
// The round is still derived from the team size (round 1 = the initial team size, +1 fairy per
// team per scripted round). Once the team size is at its cap, `endlessRounds` counts the rounds
// played past the last scripted one, so round = teamSize - initialTeamSize + 1 + endlessRounds.
// Saves written before endless rounds existed have no `endlessRounds` and load as 0.

import { ENDLESS_MAX_STEP } from '../core/Difficulty.js';

export const ROUND_PROGRESS_STORAGE_KEY = 'fairy-arena-round-progress';
const MAX_ENDLESS_ROUNDS = 9999;

function whole(value) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/**
 * JSON text (or null) -> { teamSize, clearCounts, endlessRounds }. Bad or missing values fall back
 * to round 1; the team size is kept within 1..cap, the counts array has one entry per round.
 */
export function parseRoundProgress(text, { initialTeamSize = 3, roundLimit = 5 } = {}) {
  const limit = Math.max(1, Math.round(Number(roundLimit)) || 1);
  const initial = Math.max(1, Math.round(Number(initialTeamSize)) || 1);
  const maxTeamSize = initial + limit - 1;
  let value = null;
  try {
    value = JSON.parse(typeof text === 'string' && text ? text : 'null');
  } catch {
    value = null;
  }
  if (!value || typeof value !== 'object') value = {};

  let teamSize = Math.round(Number(value.currentTeamSize ?? initial));
  if (!Number.isFinite(teamSize)) teamSize = initial;
  teamSize = Math.min(maxTeamSize, Math.max(1, teamSize));

  const source = Array.isArray(value.roundClearCounts) ? value.roundClearCounts : [];
  const clearCounts = Array.from({ length: limit }, (_, index) => whole(source[index]));

  const endlessRounds = teamSize >= maxTeamSize ? Math.min(MAX_ENDLESS_ROUNDS, whole(value.endlessRounds)) : 0;
  return { teamSize, clearCounts, endlessRounds };
}

export function serializeRoundProgress({ teamSize, completedRounds, roundLimit, clearCounts, endlessRounds = 0, roundNumber }) {
  return JSON.stringify({
    currentTeamSize: teamSize,
    completedRounds,
    roundLimit,
    roundClearCounts: clearCounts,
    endlessRounds: Math.min(MAX_ENDLESS_ROUNDS, whole(endlessRounds)),
    roundNumber,
  });
}

/** Copy of the round-advance overlay for a round past the last scripted one. */
export function getEndlessAdvanceCopy(roundNumber, roundLimit, maxStep = ENDLESS_MAX_STEP) {
  const step = Math.round(Number(roundNumber)) - Math.round(Number(roundLimit));
  if (!(step > 1)) return { line1: 'Endless rounds', line2: 'The cloud speeds up every round', line3: 'How far can you go?' };
  if (step >= maxStep) return { line1: 'Endless round', line2: 'Top speed', line3: 'Hold on!' };
  return { line1: 'Endless round', line2: 'Cloud speed increased', line3: '' };
}
