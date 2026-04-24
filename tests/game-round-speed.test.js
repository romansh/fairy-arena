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

  it('keeps progressed team size above 10 when runtime tuning refreshes with same initial team size', () => {
    const game = Object.create(Game.prototype);
    game.runtimeTuning = { initialTeamSize: 3 };
    game._currentTeamSize = 11;
    game.cloud = { setRuntimeTuning: () => {} };
    game.arena = { setRuntimeTuning: () => {} };
    game.combat = { setLaserPushProfile: () => {}, setShotPower: () => {} };
    game.tuningPanel = { setValue: () => {} };
    game.player = { setSpeedMultiplier: () => {} };
    game.bots = [];
    game.hud = { showKillFeed: () => {} };
    game._persistRoundProgress = () => {};
    game._resetCombatLoop = () => {};
    game._running = false;

    game.applyRuntimeTuning({ initialTeamSize: 3, capturedBotsForRespawn: 3 });

    expect(game._currentTeamSize).toBe(11);
  });
});