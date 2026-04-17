import { describe, it, expect } from 'vitest';
import { getDesiredBotCountFromTeamSize, getBotTeamForIndex } from '../src/core/Game.js';

describe('Two-team roster rules', () => {
  it('derives bot count from per-team size with the player occupying one slot', () => {
    expect(getDesiredBotCountFromTeamSize(1)).toBe(1);
    expect(getDesiredBotCountFromTeamSize(3)).toBe(5);
    expect(getDesiredBotCountFromTeamSize(6)).toBe(11);
  });

  it('assigns the first teamSize - 1 bots to the player team and the rest to the enemy team', () => {
    expect([0, 1, 2, 3, 4].map((index) => getBotTeamForIndex(index, 3))).toEqual([0, 0, 1, 1, 1]);
    expect([0, 1, 2].map((index) => getBotTeamForIndex(index, 1))).toEqual([1, 1, 1]);
  });
});