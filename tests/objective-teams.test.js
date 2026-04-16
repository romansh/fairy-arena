import { describe, it, expect } from 'vitest';
import { getAvailableObjectiveTeams, pickObjectiveTeams, getDesiredBotCountFromTeams } from '../src/core/Game.js';

describe('Objective team selection', () => {
  it('only uses active enemy teams with free bots', () => {
    const teams = getAvailableObjectiveTeams([
      { teamId: 0, isDead: false, gameState: 'active' },
      { teamId: 1, isDead: false, gameState: 'active' },
      { teamId: 1, isDead: false, gameState: 'active' },
      { teamId: 2, isDead: true, gameState: 'active' },
      { teamId: 3, isDead: false, gameState: 'cloud-tail' },
      { teamId: 4, isDead: false, gameState: 'active' },
    ]);

    expect(teams).toEqual([1, 4]);
  });

  it('shrinks the target set when fewer than three free enemy teams remain', () => {
    const selected = pickObjectiveTeams([2, 5], 3);

    expect(selected).toHaveLength(2);
    expect(new Set(selected)).toEqual(new Set([2, 5]));
  });

  it('derives bot count from team count with the player included in one team slot', () => {
    expect(getDesiredBotCountFromTeams(2)).toBe(5);
    expect(getDesiredBotCountFromTeams(7)).toBe(20);
  });
});