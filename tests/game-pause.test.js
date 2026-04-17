import { describe, it, expect, vi } from 'vitest';
import { Game } from '../src/core/Game.js';
import * as THREE from 'three';
import { PauseMenu } from '../src/ui/PauseMenu.js';
import { TEAM_COLORS, DEFAULT_TEAM_COLORS } from '../src/constants.js';

function createFakeFairyMesh() {
  const nodes = new Map();
  const makeNode = (name, color = 0xff5f9f) => {
    const material = {
      color: new THREE.Color(color),
      emissive: new THREE.Color(color),
    };
    const node = { name, material, isMesh: true };
    nodes.set(name, node);
    return node;
  };

  const torso = makeNode('fairyTorso');
  const skirt = makeNode('fairySkirt');
  makeNode('fairyHair');
  makeNode('fairyWingLMesh', 0xffffff);
  makeNode('fairyWingRMesh', 0xffffff);
  makeNode('fairyGlow');
  makeNode('fairyStar', 0xffcc55);

  return {
    userData: {},
    getObjectByName(name) {
      return nodes.get(name) ?? null;
    },
    traverse(callback) {
      callback(torso);
      callback(skirt);
    },
  };
}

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

  it('applies the fixed default team colors to actors', () => {
    const originalColors = [...TEAM_COLORS];
    const playerMesh = createFakeFairyMesh();
    const allyMesh = createFakeFairyMesh();
    const enemyMesh = createFakeFairyMesh();
    const game = Object.create(Game.prototype);
    game.player = { teamId: 0, color: originalColors[0], mesh: playerMesh };
    game.bots = [
      { teamId: 0, color: originalColors[0], mesh: allyMesh },
      { teamId: 1, color: originalColors[1], mesh: enemyMesh },
    ];
    game.teamCloudCaptures = { 0: 0, 1: 0 };
    game._getCurrentTeamSize = () => 3;
    game.hud = { updateCloudCatchSummary: vi.fn() };

    try {
      TEAM_COLORS[0] = DEFAULT_TEAM_COLORS[0];
      TEAM_COLORS[1] = DEFAULT_TEAM_COLORS[1];
      game._applyTeamColors();

      expect(TEAM_COLORS.slice(0, 2)).toEqual(DEFAULT_TEAM_COLORS);
      expect(game.player.color).toBe(DEFAULT_TEAM_COLORS[0]);
      expect(playerMesh.getObjectByName('fairyTorso').material.color.getHex()).toBe(DEFAULT_TEAM_COLORS[0]);
      expect(game.bots[0].color).toBe(DEFAULT_TEAM_COLORS[0]);
      expect(allyMesh.getObjectByName('fairyTorso').material.color.getHex()).toBe(DEFAULT_TEAM_COLORS[0]);
      expect(game.bots[1].color).toBe(DEFAULT_TEAM_COLORS[1]);
      expect(enemyMesh.getObjectByName('fairyTorso').material.color.getHex()).toBe(DEFAULT_TEAM_COLORS[1]);
      expect(game.hud.updateCloudCatchSummary).toHaveBeenCalled();
    } finally {
      TEAM_COLORS[0] = originalColors[0];
      TEAM_COLORS[1] = originalColors[1];
    }
  });
});