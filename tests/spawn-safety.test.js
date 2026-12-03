import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { SpawnSystem, chooseSpawnHeading, getDangerDistance } from '../src/arena/SpawnSystem.js';
import { Game } from '../src/core/Game.js';
import { Fairy } from '../src/entities/Fairy.js';
import { Bot } from '../src/entities/Bot.js';
import { CloudMonster } from '../src/entities/CloudMonster.js';
import {
  PLAYER_SPAWN_PROTECTION_DURATION,
  PLAYER_SAFE_SPAWN_DISTANCE,
  SPAWN_PROTECTION_DURATION,
} from '../src/constants.js';

// Same layout as Greenhouse._generateSpawnPoints for the shipped arena: 8 points on a ring.
function ringPoints(radius = 21.5) {
  const heights = [4.8, 7.2, 9.8, 12.6, 15.2];
  return Array.from({ length: 8 }, (_, i) => {
    const angle = (i / 8) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(angle) * radius, heights[i % 5], Math.sin(angle) * radius);
  });
}

function headingOf(yaw) {
  return new THREE.Vector2(Math.sin(yaw), Math.cos(yaw));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Safe player spawn point', () => {
  it('only picks points at least the safe distance from the cloud head and tail', () => {
    const system = new SpawnSystem();
    const points = ringPoints();
    system.init(points);
    const head = { position: new THREE.Vector3(21.5, 10, 0) }; // on top of point 0
    const tail = [{ position: new THREE.Vector3(0, 10, 21.5) }]; // on top of point 2
    // A crowd of fairies far from the cloud makes the cloud side attractive by the old scoring.
    const crowd = [new THREE.Vector3(-21.5, 9, 3), new THREE.Vector3(-18, 12, -10), new THREE.Vector3(-15, 6, 14)]
      .map((position) => ({ isDead: false, position }));

    for (let i = 0; i < 40; i++) {
      const spawn = system.selectSpawn(crowd, [], null, { dangerNodes: [head, ...tail] });
      expect(getDangerDistance(spawn, [head, ...tail])).toBeGreaterThanOrEqual(PLAYER_SAFE_SPAWN_DISTANCE);
    }
  });

  it('falls back to the farthest point from the cloud when none is far enough', () => {
    const system = new SpawnSystem();
    system.init([
      new THREE.Vector3(5, 8, 0),
      new THREE.Vector3(12, 8, 0),
      new THREE.Vector3(-3, 8, 0),
    ]);
    const cloud = [{ position: new THREE.Vector3(0, 8, 0) }];
    for (let i = 0; i < 10; i++) {
      expect(system.selectSpawn([], [], null, { dangerNodes: cloud }).x).toBe(12);
    }
  });

  it('keeps the existing plant clearance rule', () => {
    const system = new SpawnSystem();
    system.init([
      new THREE.Vector3(20, 8, 0), // safest, but inside a flower
      new THREE.Vector3(-20, 8, 0), // right next to the cloud
      new THREE.Vector3(0, 8, 20),
    ]);
    const arena = {
      flowers: { getFlowers: () => [{ mesh: { position: new THREE.Vector3(20, 0, 0) }, collisionRadius: 2 }] },
      group: { children: [] },
    };
    const cloud = [{ position: new THREE.Vector3(-20, 8, 0) }];
    for (let i = 0; i < 10; i++) {
      const spawn = system.selectSpawn([], [], arena, { dangerNodes: cloud });
      expect(spawn.z).toBe(20);
    }
  });

  it('does not change selection when no cloud is given (bots)', () => {
    const system = new SpawnSystem();
    system.init([new THREE.Vector3(0, 6, 0), new THREE.Vector3(12, 6, 0)]);
    const arena = {
      flowers: { getFlowers: () => [{ mesh: { position: new THREE.Vector3(0, 0, 0) }, collisionRadius: 2 }] },
      group: { children: [] },
    };
    expect(system.selectSpawn([], [], arena).x).toBe(12);
  });
});

describe('Spawn heading', () => {
  it('faces along the arena tangent, never toward the centre', () => {
    for (const point of ringPoints()) {
      const yaw = chooseSpawnHeading(point, { dangerNodes: [{ position: new THREE.Vector3(0, 10, 0) }] });
      const radial = new THREE.Vector2(point.x, point.z).normalize();
      expect(Math.abs(radial.dot(headingOf(yaw)))).toBeLessThan(1e-9);
    }
  });

  it('picks the tangent direction that stays clear of the cloud', () => {
    const spawn = new THREE.Vector3(21.5, 9, 0);
    // Counter-clockwise from (21.5, 0) heads toward +z; put the cloud there.
    const cloudAhead = [{ position: new THREE.Vector3(15, 9, 15) }];
    const yaw = chooseSpawnHeading(spawn, { dangerNodes: cloudAhead, speed: 14 });
    expect(headingOf(yaw).y).toBeLessThan(-0.99); // flies toward -z instead

    const cloudBehind = [{ position: new THREE.Vector3(15, 9, -15) }];
    expect(headingOf(chooseSpawnHeading(spawn, { dangerNodes: cloudBehind, speed: 14 })).y).toBeGreaterThan(0.99);
  });

  it('uses the cloud velocity to predict where the head is going', () => {
    const spawn = new THREE.Vector3(21.5, 9, 0);
    const head = { position: new THREE.Vector3(0, 9, 0) };
    // Cloud in the centre drifting toward +z: fly toward -z.
    const yaw = chooseSpawnHeading(spawn, { dangerNodes: [head], dangerVelocity: new THREE.Vector3(0, 0, 8), speed: 14 });
    expect(headingOf(yaw).y).toBeLessThan(-0.99);
  });
});

function createSpawnGame({ cloudPosition = null } = {}) {
  const scene = { add() {}, remove() {} };
  const game = Object.create(Game.prototype);
  game.player = new Fairy(0xffffff);
  game.player.type = 'player';
  game.player.useVelocityFacing = false;
  game.player.isDead = true;
  game.allFairies = [game.player];
  game.runtimeTuning = { playerFlightSpeed: 1.45, botFlightSpeed: 1.65 };
  game.arena = { spawnSystem: new SpawnSystem() };
  game.arena.spawnSystem.init(ringPoints());
  game.combat = { recentExplosions: [] };
  game.cloud = new CloudMonster(scene);
  if (cloudPosition) game.cloud.position.copy(cloudPosition);
  game.cloud.velocity.set(0, 0, 0);
  game.renderer = { setCameraMode() {}, startFlyIn() {} };
  game.particles = { emit() {} };
  game._setPointerUnlockGrace = () => {};
  game._targetLookPitch = -0.5;
  return game;
}

describe('Player spawn in the game', () => {
  it('spawns away from the cloud, along the tangent away from it, level', () => {
    for (let i = 0; i < 20; i++) {
      const cloudPosition = new THREE.Vector3(15, 10, 15); // between ring points 0 and 2
      const game = createSpawnGame({ cloudPosition });
      game._spawnPlayer();
      const { player } = game;
      expect(player.position.distanceTo(cloudPosition)).toBeGreaterThanOrEqual(PLAYER_SAFE_SPAWN_DISTANCE);
      const radial = new THREE.Vector2(player.position.x, player.position.z).normalize();
      expect(Math.abs(radial.dot(headingOf(player.facingYaw)))).toBeLessThan(1e-9);
      // The first second of flight does not close in on the cloud.
      const toCloud = new THREE.Vector2(cloudPosition.x - player.position.x, cloudPosition.z - player.position.z);
      expect(headingOf(player.facingYaw).dot(toCloud)).toBeLessThanOrEqual(1e-9);
      expect(player.lookPitch).toBe(0);
      expect(game._targetLookPitch).toBe(0);
      expect(game._targetFacingYaw).toBe(player.facingYaw);
    }
  });

  it('gives the player 4 s of protection while bots keep 1.5 s', () => {
    let now = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const game = createSpawnGame();
    game._spawnPlayer();
    const bot = new Bot(0xffffff, 'easy');
    bot.respawn(new THREE.Vector3(0, 8, 10));

    expect(PLAYER_SPAWN_PROTECTION_DURATION).toBe(4000);
    expect(SPAWN_PROTECTION_DURATION).toBe(1500);
    expect(game.player.invulnerableUntil).toBe(now + 4000);
    expect(bot.invulnerableUntil).toBe(now + 1500);

    now += 3900;
    game.player.updateInvulnerability();
    bot.updateInvulnerability();
    expect(game.player.isInvulnerable).toBe(true);
    expect(bot.isInvulnerable).toBe(false);

    now += 200;
    game.player.updateInvulnerability();
    expect(game.player.isInvulnerable).toBe(false);
  });

  it('keeps the shimmer glow on and lets the player shoot while protected', () => {
    let now = 50_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const game = createSpawnGame();
    game._spawnPlayer();
    now += 3500;
    game.player.update(1 / 60);
    expect(game.player.isInvulnerable).toBe(true);
    const glow = game.player.mesh.userData.glow;
    expect(glow?.material).toBeTruthy();
    expect(glow.scale.x).toBeCloseTo(1.18, 5); // the invulnerable glow scale, 3.5 s in
    expect(game.player.canFire()).toBe(true);
  });

  it('applies the same safe spawn on respawn', () => {
    const cloudPosition = new THREE.Vector3(-15, 10, -15);
    const game = createSpawnGame({ cloudPosition });
    game._doRespawn(game.player);
    expect(game.player.position.distanceTo(cloudPosition)).toBeGreaterThanOrEqual(PLAYER_SAFE_SPAWN_DISTANCE);
    expect(game.player.isInvulnerable).toBe(true);
    expect(game.player.invulnerableUntil - performance.now()).toBeGreaterThan(3900);
    expect(game.player.lookPitch).toBe(0);
  });
});
