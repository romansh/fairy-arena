import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { Game } from '../src/core/Game.js';

function polylineLength(points = []) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += points[i - 1].distanceTo(points[i]);
  }
  return total;
}

describe('Game knockback trails', () => {
  it('tracks bot knockback path with pre-hit and post-hit points', () => {
    const game = Object.create(Game.prototype);
    game.hud = {
      upsertKnockbackTrail: vi.fn(),
      clearKnockbackTrail: vi.fn(),
      clearKnockbackTrails: vi.fn(),
    };
    game.renderer = { camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500) };
    game._knockbackTrails = new Map();
    game._registerKnockbackTrail = Game.prototype._registerKnockbackTrail;
    game._updateKnockbackTrails = Game.prototype._updateKnockbackTrails;

    const bot = {
      id: 77,
      type: 'bot',
      color: 0xff88aa,
      isDead: false,
      gameState: 'active',
      radius: 0.5,
      position: new THREE.Vector3(0, 3, 0),
      previousPosition: new THREE.Vector3(-0.8, 3, 0),
      knockbackTimer: 1.1,
      _lastStaticCollisionTime: 0,
    };

    game._registerKnockbackTrail(bot, new THREE.Vector3(-1.1, 3, 0));
    bot.position.set(0.7, 3.1, 0.15);
    bot._lastStaticCollisionTime = performance.now();

    game._updateKnockbackTrails();

    expect(game.hud.upsertKnockbackTrail).toHaveBeenCalledTimes(1);
    const [id, points] = game.hud.upsertKnockbackTrail.mock.calls[0];
    expect(id).toBe('77');
    expect(points.length).toBeGreaterThanOrEqual(3);
  });

  it('clears expired knockback trails', () => {
    const game = Object.create(Game.prototype);
    game.hud = {
      upsertKnockbackTrail: vi.fn(),
      clearKnockbackTrail: vi.fn(),
      clearKnockbackTrails: vi.fn(),
    };
    game.renderer = { camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500) };
    game._knockbackTrails = new Map();
    game._updateKnockbackTrails = Game.prototype._updateKnockbackTrails;

    const bot = {
      id: 42,
      type: 'bot',
      color: 0x88e8ff,
      isDead: false,
      gameState: 'active',
      radius: 0.5,
      position: new THREE.Vector3(0, 3, 0),
      knockbackTimer: 0,
      _lastStaticCollisionTime: 0,
    };

    game._knockbackTrails.set('42', {
      id: '42',
      entity: bot,
      points: [new THREE.Vector3(0, 3, 0), new THREE.Vector3(0.5, 3, 0)],
      yOffset: 0.3,
      lastCollisionAt: 0,
      expiresAt: performance.now() - 1,
      color: 0x88e8ff,
    });

    game._updateKnockbackTrails();

    expect(game.hud.clearKnockbackTrail).toHaveBeenCalledWith('42');
    expect(game._knockbackTrails.size).toBe(0);
  });

  it('caps trail growth from hit origin by configured max distance', () => {
    const game = Object.create(Game.prototype);
    game.hud = {
      upsertKnockbackTrail: vi.fn(),
      clearKnockbackTrail: vi.fn(),
      clearKnockbackTrails: vi.fn(),
    };
    game.renderer = { camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500) };
    game._knockbackTrails = new Map();
    game._knockbackTrailLengthMeters = 10;
    game._updateKnockbackTrails = Game.prototype._updateKnockbackTrails;

    const bot = {
      id: 19,
      type: 'bot',
      color: 0x88e8ff,
      isDead: false,
      gameState: 'active',
      radius: 0.5,
      position: new THREE.Vector3(16, 3, 0),
      knockbackTimer: 1.2,
      _lastStaticCollisionTime: 0,
    };

    game._knockbackTrails.set('19', {
      id: '19',
      entity: bot,
      points: [
        new THREE.Vector3(0, 3, 0),
        new THREE.Vector3(4, 3, 0),
        new THREE.Vector3(8, 3, 0),
        new THREE.Vector3(12, 3, 0),
        new THREE.Vector3(16, 3, 0),
      ],
      yOffset: 0.3,
      lastCollisionAt: 0,
      expiresAt: performance.now() + 600,
      color: 0x88e8ff,
    });

    game._updateKnockbackTrails();

    const [, points] = game.hud.upsertKnockbackTrail.mock.calls[0];
    expect(polylineLength(points)).toBeLessThanOrEqual(10.05);
  });
});
