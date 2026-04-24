import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Fairy } from '../src/entities/Fairy.js';
import { Game } from '../src/core/Game.js';

describe('Respawn state reset', () => {
  it('clears freeze and knockback timers on respawn', () => {
    const fairy = new Fairy(0xffffff);
    fairy.freezeTimer = 0.8;
    fairy.knockbackTimer = 0.6;
    fairy.gameState = 'cloud-tail';

    fairy.respawn(new THREE.Vector3(3, 7, -2));

    expect(fairy.freezeTimer).toBe(0);
    expect(fairy.knockbackTimer).toBe(0);
    expect(fairy.gameState).toBe('active');
    expect(fairy.position.equals(new THREE.Vector3(3, 7, -2))).toBe(true);
  });

  it('realigns player facing to the new spawn direction on game respawn', () => {
    const spawnPos = new THREE.Vector3(6, 5, -2);
    const player = new Fairy(0xffffff);
    player.type = 'player';
    player.facingYaw = 1.2;
    player.lookPitch = 0.37;

    const game = Object.create(Game.prototype);
    game.player = player;
    game.allFairies = [player];
    game.runtimeTuning = { playerFlightSpeed: 1, botFlightSpeed: 1 };
    game.refreshRuntimeTuningFromFile = () => {};
    game._getEffectiveFlightSpeed = (value) => value;
    game.arena = { spawnSystem: { selectSpawn: () => spawnPos } };
    game.combat = { recentExplosions: [] };
    game.particles = { emit() {} };
    game.renderer = { setCameraMode() {}, startFlyIn() {} };
    game._setPointerUnlockGrace = () => {};

    game._doRespawn(player);

    expect(player.position.equals(spawnPos)).toBe(true);
    expect(player.facingYaw).toBeCloseTo(Math.atan2(-spawnPos.x, -spawnPos.z), 6);
    expect(player.lookPitch).toBeCloseTo(-0.12, 6);
  });
});