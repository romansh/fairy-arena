// Fairy Dust earned at the end of every round, won or lost, from what the player did.
// Pure: Game passes the round's stats (LivesSystem.RoundStats) and the round number.
//
// Worked example, round 1: a win after 2 minutes with 60 pushes and 2 scoops gives
// 5 base + 12 pushes + 6 scoops + 4 time + 15 win = 42; a loss after 1 minute with 25 pushes
// gives 5 + 5 + 0 + 2 = 12. The first look (40) is in reach after one won round plus a bit,
// about 3 to 4 minutes of play. Later rounds pay more (+8% per round, at most double).
// `bonusDust` (Star Fairy and combo scoops, src/meta/RoundFeatures.js) is added as it was shown
// in the round, outside the multiplier.

export const ROUND_REWARD = Object.freeze({
  base: 5, // every finished round
  pushesPerDust: 5, // 1 dust per 5 shots that pushed an enemy...
  maxPushDust: 20, // ...up to 100 pushes
  perScoop: 3, // enemy pushed into the cloud by the player
  maxScoopDust: 30,
  secondsPerDust: 30, // time alive, summed over the lives
  maxTimeDust: 6,
  winBonus: 15,
  roundStep: 0.08, // multiplier growth per round after the first
  maxMultiplier: 2,
});

function count(value) {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/** 1 in round 1, +8% per round after that, at most 2. */
export function getRoundRewardMultiplier(roundNumber = 1, table = ROUND_REWARD) {
  const round = Math.max(1, count(roundNumber));
  return Math.min(table.maxMultiplier, 1 + (round - 1) * table.roundStep);
}

/**
 * @returns {{ total: number, base: number, pushes: number, scoops: number, time: number, win: number, bonus: number, multiplier: number }}
 *   `total` is what the player gets (always at least 1); the rest is the breakdown before the
 *   multiplier (`bonus` is not multiplied).
 */
export function computeRoundReward({ won = false, roundNumber = 1, pushes = 0, scoops = 0, survivedSec = 0, bonusDust = 0 } = {}, table = ROUND_REWARD) {
  const base = table.base;
  const pushDust = Math.min(table.maxPushDust, Math.floor(count(pushes) / table.pushesPerDust));
  const scoopDust = Math.min(table.maxScoopDust, count(scoops) * table.perScoop);
  const timeDust = Math.min(table.maxTimeDust, Math.floor(count(survivedSec) / table.secondsPerDust));
  const winDust = won === true ? table.winBonus : 0;
  const multiplier = getRoundRewardMultiplier(roundNumber, table);
  const bonus = count(bonusDust);
  const total = Math.max(1, Math.round((base + pushDust + scoopDust + timeDust + winDust) * multiplier) + bonus);
  return { total, base, pushes: pushDust, scoops: scoopDust, time: timeDust, win: winDust, bonus, multiplier };
}
