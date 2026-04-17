import { describe, it, expect, vi } from 'vitest';
import { Game } from '../src/core/Game.js';

describe('Game pause on pointer unlock', () => {
  it('opens pause menu when pointer lock is lost during active play', () => {
    const game = Object.create(Game.prototype);
    game.input = { anyClickEver: true, isTouchDevice: false };
    game.pauseMenu = { isPaused: false, pause: vi.fn() };
    game.tuningPanel = { _isOpen: false };
    game.scoring = { clearRecords: vi.fn(), score: 0, getBestScore: () => 0 };
    game.hud = { updateObjectiveScore: vi.fn(), showKillFeed: vi.fn() };
    game._running = true;
    game._roundResetPending = false;
    game._resetRound = vi.fn();

    game._handlePointerLockChange(false);

    expect(game.pauseMenu.pause).toHaveBeenCalledTimes(1);
  });

  it('does not auto-pause when unlock was caused by opening the tuning panel', () => {
    const game = Object.create(Game.prototype);
    game.input = { anyClickEver: true, isTouchDevice: false };
    game.pauseMenu = { isPaused: false, pause: vi.fn() };
    game.tuningPanel = { _isOpen: true };
    game._running = true;
    game._roundResetPending = false;

    game._handlePointerLockChange(false);

    expect(game.pauseMenu.pause).not.toHaveBeenCalled();
  });
});