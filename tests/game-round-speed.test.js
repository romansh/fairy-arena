import { describe, it, expect } from 'vitest';
import { Game } from '../src/core/Game.js';

describe('Game round speed scaling', () => {
  it('starts slightly faster on round one and grows very gently each round', () => {
    const game = Object.create(Game.prototype);
    game._currentTeamSize = 3;
    game.runtimeTuning = { playerFlightSpeed: 1, botFlightSpeed: 1 };
    game._getInitialTeamSize = () => 3;

    expect(game._getRoundFlightSpeedMultiplier()).toBeCloseTo(1.08, 5);

    game._currentTeamSize = 4;
    expect(game._getRoundFlightSpeedMultiplier()).toBeCloseTo(1.085, 5);

    game._currentTeamSize = 5;
    expect(game._getRoundFlightSpeedMultiplier()).toBeCloseTo(1.09, 5);
  });
});