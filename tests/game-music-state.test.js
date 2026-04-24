import { describe, it, expect, vi } from 'vitest';
import { Game } from '../src/core/Game.js';

describe('Game music and perf state', () => {
  it('prioritizes victory music over pause and gameplay', () => {
    const game = Object.create(Game.prototype);
    game.audio = { isReady: true };
    game._finalVictoryCelebration = { active: false };
    game.pauseMenu = { isPaused: false };
    game.startFlow = { isGameplayActive: () => true };
    game._freeSpectatorState = { active: false };
    game.respawnFlow = { isBlockingGameplay: () => false };

    expect(game._resolveMusicState()).toBe('gameplay');

    game.pauseMenu.isPaused = true;
    expect(game._resolveMusicState()).toBe('pause');

    game._finalVictoryCelebration.active = true;
    expect(game._resolveMusicState()).toBe('victory');
  });

  it('updates music loop state only when it changes', () => {
    const game = Object.create(Game.prototype);
    game.audio = {
      isReady: true,
      setMusicState: vi.fn(),
    };
    game._activeMusicState = 'none';
    game._finalVictoryCelebration = { active: false };
    game.pauseMenu = { isPaused: false };
    game.startFlow = { isGameplayActive: () => true };
    game._freeSpectatorState = { active: false };
    game.respawnFlow = { isBlockingGameplay: () => false };

    game._updateMusicState();
    game._updateMusicState();

    expect(game.audio.setMusicState).toHaveBeenCalledTimes(1);
    expect(game.audio.setMusicState).toHaveBeenCalledWith('gameplay', expect.objectContaining({ fadeTime: expect.any(Number) }));

    game.pauseMenu.isPaused = true;
    game._updateMusicState();
    expect(game.audio.setMusicState).toHaveBeenCalledTimes(2);
    expect(game.audio.setMusicState).toHaveBeenLastCalledWith('pause', expect.objectContaining({ fadeTime: expect.any(Number) }));
  });

  it('reduces and recovers FX emission scale based on frame time', () => {
    const game = Object.create(Game.prototype);
    game._frameTimeEmaMs = 16.7;
    game._fxBudgetScale = 1;
    game.particles = { setEmissionScale: vi.fn() };

    for (let i = 0; i < 16; i++) {
      game._updateRuntimePerformanceBudget(0.04);
    }

    const loweredScale = game._fxBudgetScale;
    expect(loweredScale).toBeLessThan(1);

    for (let i = 0; i < 30; i++) {
      game._updateRuntimePerformanceBudget(0.012);
    }

    expect(game._fxBudgetScale).toBeGreaterThan(loweredScale);
    expect(game.particles.setEmissionScale).toHaveBeenCalled();
  });
});
