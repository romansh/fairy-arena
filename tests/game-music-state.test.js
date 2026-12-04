import { describe, it, expect, vi } from 'vitest';
import { Game } from '../src/core/Game.js';
import { QualityManager, QUALITY_TIERS } from '../src/core/QualityManager.js';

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

  it('sets the particle emission of the active quality tier every frame', () => {
    const game = Object.create(Game.prototype);
    game._qualityManager = new QualityManager({ storage: null, search: '?quality=low' });
    game._qualityPauseMark = 0;
    game._lastPauseToggleAt = 0;
    game._qualitySceneSynced = true;
    game.particles = { setEmissionScale: vi.fn() };

    game._updateRuntimePerformanceBudget(1 / 60);

    expect(game.particles.setEmissionScale).toHaveBeenCalledWith(QUALITY_TIERS.low.particleEmissionScale);
  });
});
