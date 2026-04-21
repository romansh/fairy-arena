import { describe, it, expect } from 'vitest';
import { Game } from '../src/core/Game.js';

describe('Game round speed scaling', () => {
  it('keeps round one at base speed and adds 15% each round after that', () => {
    const game = Object.create(Game.prototype);
    game._currentTeamSize = 3;
    game.runtimeTuning = { playerFlightSpeed: 1, botFlightSpeed: 1 };
    game._getInitialTeamSize = () => 3;

    expect(game._getRoundFlightSpeedMultiplier()).toBeCloseTo(1.0, 5);

    game._currentTeamSize = 4;
    expect(game._getRoundFlightSpeedMultiplier()).toBeCloseTo(1.15, 5);

    game._currentTeamSize = 5;
    expect(game._getRoundFlightSpeedMultiplier()).toBeCloseTo(1.3, 5);
  });
});