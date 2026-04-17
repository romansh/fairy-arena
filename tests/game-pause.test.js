import { describe, it, expect, vi } from 'vitest';
import { Game } from '../src/core/Game.js';
import * as THREE from 'three';
import { PauseMenu } from '../src/ui/PauseMenu.js';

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

  it('enters free spectator mode without resetting the run state', () => {
    const game = Object.create(Game.prototype);
    game.player = {
      position: new THREE.Vector3(1, 2, 3),
      velocity: new THREE.Vector3(4, 5, 6),
      facingYaw: 0.8,
      lookPitch: -0.2,
      isDead: false,
      gameState: 'active',
      mesh: { visible: true },
    };
    game.renderer = { setCameraMode: vi.fn() };
    game._freeSpectatorState = { active: false, savedPlayerState: null };

    game._enterFreeSpectatorMode();

    expect(game._freeSpectatorState.active).toBe(true);
    expect(game._freeSpectatorState.savedPlayerState.position.equals(new THREE.Vector3(1, 2, 3))).toBe(true);
    expect(game.player.gameState).toBe('inactive');
    expect(game.player.mesh.visible).toBe(false);
    expect(game.renderer.setCameraMode).toHaveBeenCalledWith('spectator-free');
  });

  it('restores the saved player state when leaving free spectator mode', () => {
    const game = Object.create(Game.prototype);
    game.player = {
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      facingYaw: 0,
      lookPitch: 0,
      isDead: false,
      gameState: 'inactive',
      mesh: { visible: false },
    };
    game.renderer = { setCameraMode: vi.fn() };
    game._freeSpectatorState = {
      active: true,
      savedPlayerState: {
        position: new THREE.Vector3(7, 8, 9),
        velocity: new THREE.Vector3(1, 2, 3),
        facingYaw: 1.3,
        lookPitch: -0.35,
        isDead: false,
        gameState: 'active',
        meshVisible: true,
      },
    };

    game._restorePlayerFromFreeSpectator();

    expect(game.player.position.equals(new THREE.Vector3(7, 8, 9))).toBe(true);
    expect(game.player.velocity.equals(new THREE.Vector3(1, 2, 3))).toBe(true);
    expect(game.player.gameState).toBe('active');
    expect(game.player.mesh.visible).toBe(true);
    expect(game._freeSpectatorState.active).toBe(false);
    expect(game.renderer.setCameraMode).toHaveBeenCalledWith('follow');
  });

  it('does not invoke resume when free-fly spectator is chosen from the pause menu', () => {
    const pauseMenu = Object.create(PauseMenu.prototype);
    const onResume = vi.fn();
    const onExit = vi.fn();
    pauseMenu._paused = true;
    pauseMenu._overlay = { style: { display: 'flex' } };
    pauseMenu._onResume = onResume;

    onExit();
    pauseMenu.close({ invokeResume: false });

    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onResume).not.toHaveBeenCalled();
    expect(pauseMenu._overlay.style.display).toBe('none');
  });
});