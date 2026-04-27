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
  it('tracks player knockback path with pre-hit and post-hit points', () => {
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

    // Player (non-bot) gets a trail; bots are skipped for performance.
    const player = {
      id: 77,
      type: 'player',
      color: 0xff88aa,
      isDead: false,
      gameState: 'active',
      radius: 0.5,
      position: new THREE.Vector3(0, 3, 0),
      previousPosition: new THREE.Vector3(-0.8, 3, 0),
      knockbackTimer: 1.1,
      _lastStaticCollisionTime: 0,
    };

    game._registerKnockbackTrail(player, new THREE.Vector3(-1.1, 3, 0));
    player.position.set(0.7, 3.1, 0.15);
    player._lastStaticCollisionTime = performance.now();

    game._updateKnockbackTrails();

    expect(game.hud.upsertKnockbackTrail).toHaveBeenCalledTimes(1);
    const [id, points] = game.hud.upsertKnockbackTrail.mock.calls[0];
    expect(id).toBe('77');
    expect(points.length).toBeGreaterThanOrEqual(3);
  });

  it('registers knockback trails for bots (canvas renderer is cheap enough)', () => {
    const game = Object.create(Game.prototype);
    game.hud = {
      upsertKnockbackTrail: vi.fn(),
      clearKnockbackTrail: vi.fn(),
    };
    game.renderer = { camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500) };
    game._knockbackTrails = new Map();
    game._registerKnockbackTrail = Game.prototype._registerKnockbackTrail;
    game._updateKnockbackTrails = Game.prototype._updateKnockbackTrails;

    const bot = {
      id: 88,
      type: 'bot',
      color: 0x00ffcc,
      isDead: false,
      gameState: 'active',
      radius: 0.5,
      position: new THREE.Vector3(1, 3, 0),
      knockbackTimer: 1.0,
      _lastStaticCollisionTime: 0,
    };

    game._registerKnockbackTrail(bot, new THREE.Vector3(0, 3, 0));

    expect(game._knockbackTrails.size).toBe(1);
    expect(game._knockbackTrails.get('88')).toBeDefined();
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

  it('passes team-colored gradient options to the HUD trail renderer', () => {
    const game = Object.create(Game.prototype);
    game.hud = {
      upsertKnockbackTrail: vi.fn(),
      clearKnockbackTrail: vi.fn(),
      clearKnockbackTrails: vi.fn(),
    };
    game.renderer = { camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500) };
    game._knockbackTrails = new Map();
    game._updateKnockbackTrails = Game.prototype._updateKnockbackTrails;
    game._getTrailPalette = Game.prototype._getTrailPalette;

    const bot = {
      id: 20,
      type: 'bot',
      teamId: 1,
      color: 0xff6600,
      isDead: false,
      gameState: 'active',
      radius: 0.5,
      position: new THREE.Vector3(4, 3, 0),
      knockbackTimer: 1.2,
      _lastStaticCollisionTime: 0,
    };

    game._knockbackTrails.set('20', {
      id: '20',
      entity: bot,
      points: [new THREE.Vector3(0, 3, 0), new THREE.Vector3(4, 3, 0)],
      yOffset: 0.3,
      lastCollisionAt: 0,
      expiresAt: performance.now() + 600,
      burstUntil: performance.now() - 1,
      color: 0xff6600,
    });

    game._updateKnockbackTrails();

    const [, , , options] = game.hud.upsertKnockbackTrail.mock.calls[0];
    expect(options.startColor).toBe('#ffd8a8');
    expect(options.midColor).toBe('#ff8844');
    expect(options.endColor).toBe('#ff4f22');
  });

  it('briefly thickens the trail when the knocked fairy collides with geometry', () => {
    const game = Object.create(Game.prototype);
    game.hud = {
      upsertKnockbackTrail: vi.fn(),
      clearKnockbackTrail: vi.fn(),
      clearKnockbackTrails: vi.fn(),
    };
    game.renderer = { camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500) };
    game._knockbackTrails = new Map();
    game._updateKnockbackTrails = Game.prototype._updateKnockbackTrails;
    game._getTrailPalette = Game.prototype._getTrailPalette;

    const now = performance.now();
    const bot = {
      id: 21,
      type: 'bot',
      teamId: 0,
      color: 0x00ffff,
      isDead: false,
      gameState: 'active',
      radius: 0.5,
      position: new THREE.Vector3(5, 3, 0),
      knockbackTimer: 1.2,
      _lastStaticCollisionTime: now,
    };

    game._knockbackTrails.set('21', {
      id: '21',
      entity: bot,
      points: [new THREE.Vector3(0, 3, 0), new THREE.Vector3(4, 3, 0)],
      yOffset: 0.3,
      lastCollisionAt: 0,
      expiresAt: now + 600,
      burstUntil: 0,
      color: 0x00ffff,
    });

    game._updateKnockbackTrails();

    const [, , , options] = game.hud.upsertKnockbackTrail.mock.calls[0];
    expect(options.burst).toBeGreaterThan(1);
  });
});
