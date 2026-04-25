/**
 * Tests covering the performance optimizations from the 2026-04-25 session:
 *   - CloudMonster.getDangerNodes() frame cache
 *   - CloudMonster._getNearestDangerInfo() reused result object
 *   - CloudMonster.touchesEntity() public helper
 *   - CloudMonster tail visual culling beyond _maxVisibleTailSegments
 *   - CombatSystem: cloud no longer takes damage from laser / rocket hits
 *   - Physics.checkEntityCollisions() no longer returns an array
 *   - Physics: bottom-crown hit detection (isBottomHit deflects downward)
 *   - Bot._cloudFrame stored from gameState.cloudFrame
 *   - ParticleSystem.update() uses setFromUnitVectors (no lookAt crash)
 *   - WindSystem stream particle update runs without errors after rotation removal
 */

import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CloudMonster } from '../src/entities/CloudMonster.js';
import { Fairy } from '../src/entities/Fairy.js';
import { Bot } from '../src/entities/Bot.js';
import { CombatSystem } from '../src/systems/CombatSystem.js';
import { Physics } from '../src/core/Physics.js';
import { ParticleSystem } from '../src/systems/ParticleSystem.js';
import { WindSystem } from '../src/systems/WindSystem.js';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function makeScene() {
  return { add() {}, remove() {} };
}

function makeCloud() {
  const cloud = new CloudMonster(makeScene());
  cloud.position.set(0, 10, 0);
  cloud.velocity.set(0, 0, 0);
  return cloud;
}

function makeFairy({ pos = [0, 10, 0], dead = false } = {}) {
  const f = new Fairy(0xffffff);
  f.position.set(...pos);
  f.isDead = dead;
  f.gameState = dead ? 'dead' : 'active';
  f.isInvulnerable = false;
  return f;
}

// ---------------------------------------------------------------------------
// CloudMonster.getDangerNodes() frame cache
// ---------------------------------------------------------------------------

describe('CloudMonster.getDangerNodes frame cache', () => {
  it('returns same array reference for the same frame number', () => {
    const cloud = makeCloud();
    const first = cloud.getDangerNodes(42);
    const second = cloud.getDangerNodes(42);
    expect(first).toBe(second);
  });

  it('rebuilds the array when the frame number changes', () => {
    const cloud = makeCloud();
    const first = cloud.getDangerNodes(1);
    const second = cloud.getDangerNodes(2);
    // The reference is the same (reused) but the content is rebuilt; we verify
    // the rebuild ran by checking that _dangerNodesFrame was updated.
    expect(cloud._dangerNodesFrame).toBe(2);
    // Both calls must still contain at least the head node.
    expect(first.length).toBeGreaterThanOrEqual(1);
    expect(second.length).toBeGreaterThanOrEqual(1);
  });

  it('skips the cache when frame is -1 (default)', () => {
    const cloud = makeCloud();
    cloud.getDangerNodes(-1);
    // frame -1 must never be stored as the cached frame
    expect(cloud._dangerNodesFrame).toBe(-1);
    // calling again must not throw and must return a valid array
    const nodes = cloud.getDangerNodes(-1);
    expect(Array.isArray(nodes)).toBe(true);
    expect(nodes[0].position).toBe(cloud.position);
  });

  it('includes tail segments in the danger nodes array', () => {
    const cloud = makeCloud();
    // Simulate a one-segment tail by directly pushing a minimal node object.
    cloud.tail.push({
      segmentPosition: new THREE.Vector3(2, 10, 0),
      segmentMesh: { visible: true, position: new THREE.Vector3(), rotation: { y: 0 }, userData: {} },
      bot: { facingYaw: 0, lookPitch: 0, mesh: null, position: new THREE.Vector3() },
    });

    const nodes = cloud.getDangerNodes(5);
    expect(nodes.length).toBe(2);
    expect(nodes[1].position).toBe(cloud.tail[0].segmentPosition);
  });
});

// ---------------------------------------------------------------------------
// CloudMonster._getNearestDangerInfo reused result object
// ---------------------------------------------------------------------------

describe('CloudMonster._getNearestDangerInfo reused result', () => {
  it('returns the same object reference on consecutive calls', () => {
    const cloud = makeCloud();
    const pos = new THREE.Vector3(3, 10, 0);
    const r1 = cloud._getNearestDangerInfo(pos, 0.42);
    const r2 = cloud._getNearestDangerInfo(pos, 0.42);
    expect(r1).toBe(r2);
  });

  it('updates the gap value correctly between calls with different positions', () => {
    const cloud = makeCloud();
    const near = new THREE.Vector3(0.5, 10, 0);
    const far = new THREE.Vector3(20, 10, 0);
    const nearResult = cloud._getNearestDangerInfo(near, 0.42);
    const nearGap = nearResult.gap;
    cloud._getNearestDangerInfo(far, 0.42);
    const farGap = nearResult.gap; // same object, updated in-place
    expect(nearGap).toBeLessThan(farGap);
  });
});

// ---------------------------------------------------------------------------
// CloudMonster.touchesEntity()
// ---------------------------------------------------------------------------

describe('CloudMonster.touchesEntity', () => {
  it('returns true when an active fairy overlaps the cloud head', () => {
    const cloud = makeCloud();
    const fairy = makeFairy({ pos: [0, 10, 0] });
    // fairy is at cloud center — definitely touching
    expect(cloud.touchesEntity(fairy)).toBe(true);
  });

  it('returns false when the fairy is far away', () => {
    const cloud = makeCloud();
    const fairy = makeFairy({ pos: [50, 10, 0] });
    expect(cloud.touchesEntity(fairy)).toBe(false);
  });

  it('returns false for a dead fairy', () => {
    const cloud = makeCloud();
    const fairy = makeFairy({ pos: [0, 10, 0], dead: true });
    expect(cloud.touchesEntity(fairy)).toBe(false);
  });

  it('returns false for a null entity', () => {
    const cloud = makeCloud();
    expect(cloud.touchesEntity(null)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// CloudMonster tail visual culling
// ---------------------------------------------------------------------------

describe('CloudMonster tail visual culling', () => {
  it('caps visible segments and keeps far tail growth visible after update', () => {
    const cloud = makeCloud();
    // Push more segments than the visible limit (default 8).
    for (let i = 0; i < 10; i++) {
      cloud.tail.push({
        segmentPosition: new THREE.Vector3(i * 2, 10, 0),
        segmentMesh: {
          visible: true,
          position: new THREE.Vector3(),
          rotation: { y: 0 },
          userData: { puffs: [] },
        },
        bot: {
          facingYaw: 0,
          lookPitch: 0,
          mesh: null,
          position: new THREE.Vector3(),
          velocity: new THREE.Vector3(),
          isDead: false,
          gameState: 'cloud-tail',
        },
      });
    }

    const player = {
      id: 1,
      type: 'player',
      isDead: false,
      isInvulnerable: false,
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(30, 10, 0),
    };

    cloud.update(1 / 60, player, []);

    const maxVisible = cloud._maxVisibleTailSegments;
    const visibleIndices = cloud.tail
      .map((node, index) => (node.segmentMesh.visible ? index : -1))
      .filter((index) => index >= 0);

    expect(visibleIndices.length).toBeLessThanOrEqual(maxVisible);
    expect(visibleIndices.at(-1)).toBe(cloud.tail.length - 1);
    expect(visibleIndices.some((index) => index > maxVisible - 1)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// CombatSystem: cloud no longer takes damage
// ---------------------------------------------------------------------------

describe('CombatSystem cloud no longer takes damage', () => {
  function makeShot({ pos = [0, 1, 0], dir = [1, 0, 0] } = {}) {
    return {
      owner: { id: 1, type: 'player', isDead: false },
      direction: new THREE.Vector3(...dir).normalize(),
      position: new THREE.Vector3(...pos),
      endPoint: new THREE.Vector3(10, 1, 0),
      hitEntity: null,
      hitCloud: true,
      power: 1,
      sideSign: 1,
      distance: 8,
    };
  }

  function makeCloudWithHealth(health = 100) {
    return {
      position: new THREE.Vector3(8, 1, 0),
      radius: 1.6,
      health,
      takeHit: () => { throw new Error('takeHit should not be called'); },
    };
  }

  it('does not call cloud.takeHit on a laser hit', () => {
    const combat = new CombatSystem();
    const shot = makeShot();
    const cloud = makeCloudWithHealth(100);

    // Should not throw (takeHit would throw)
    const result = combat.processLaserHit(shot, [], cloud);

    expect(result.hitCloud).toBe(true);
    expect(cloud.health).toBe(100);
  });

  it('does not call cloud.takeHit on a rocket explosion near the cloud', () => {
    const combat = new CombatSystem();
    const cloud = makeCloudWithHealth(100);
    const pos = new THREE.Vector3(7, 1, 0); // near cloud at [8,1,0]

    const result = combat.processRocketHit(
      { position: pos, owner: { id: 1, type: 'player' }, power: 1 },
      [],
      cloud,
    );

    expect(result.hitCloud).toBe(true);
    expect(cloud.health).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// Physics.checkEntityCollisions — no longer returns array
// ---------------------------------------------------------------------------

describe('Physics.checkEntityCollisions return value', () => {
  it('returns undefined (not an array) while still resolving collisions', () => {
    const physics = new Physics();
    const a = makeFairy({ pos: [0, 1, 0] });
    const b = makeFairy({ pos: [0.3, 1, 0] });
    a.velocity.set(1, 0, 0);
    b.velocity.set(-1, 0, 0);

    const result = physics.checkEntityCollisions([a, b]);

    expect(result).toBeUndefined();
    // Collision resolution still ran: fairies should be pushed apart.
    expect(a.position.distanceTo(b.position)).toBeGreaterThanOrEqual(a.radius + b.radius - 0.01);
  });
});

// ---------------------------------------------------------------------------
// Physics bottom-crown hit detection
// ---------------------------------------------------------------------------

describe('Physics bottom-crown hit deflects entity downward', () => {
  it('deflects a fairy flying upward into a crown bottom back downward', () => {
    const physics = new Physics();
    const fairy = makeFairy({ pos: [0.9, 1.0, 0] });
    // Flying upward fast into the crown of a tree above.
    fairy.velocity.set(0, 8, 0);
    fairy.previousPosition = new THREE.Vector3(0.9, 0.5, 0);

    // Obstacle: thin trunk (radius 0.1) + wide crown (radius 1.4) with a bottom surface.
    // Fairy at x=0.9 is OUTSIDE trunk (0.1 + 0.42 = 0.52 → miss) but INSIDE crown (1.4 + 0.42 = 1.82 → hit).
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() {
        return [{
          position: new THREE.Vector3(0, 0.5, 0),
          rotation: { y: 0 },
          userData: {
            isObstacle: true,
            radius: 0.1,        // thin trunk — fairy X=0.9 is outside this
            collisionTop: 4.0,
            collisionNodes: [{
              offsetX: 0,
              offsetZ: 0,
              radius: 1.4,      // wide crown — fairy X=0.9 is inside this
              top: 4.5,
              bottom: 1.0,      // crown bottom at obstacleBaseY(0.5) + 1.0 = 1.5 world units
            }],
          },
        }];
      },
    };

    physics.handleStaticCollisions([fairy], arena);

    // Crown bottom hit should have set velocity.y = min(8*0.25, -0.6-8*0.18) ≈ -2.04
    expect(fairy.velocity.y).toBeLessThan(0);
  });
});

// ---------------------------------------------------------------------------
// Bot._cloudFrame stored from gameState.cloudFrame
// ---------------------------------------------------------------------------

describe('Bot cloudFrame caching', () => {
  it('stores cloudFrame from gameState before making AI decisions', () => {
    const bot = new Bot(0xff00ff, 'easy');
    bot.position.set(0, 5, 0);
    bot.velocity.set(0, 0, 0);
    bot.isDead = false;
    bot.gameState = 'active';

    const gameState = {
      entities: [bot],
      flowers: [],
      hazards: [],
      cloud: null,
      cloudFrame: 77,
    };

    bot.updateAI(1 / 60, gameState);

    expect(bot._cloudFrame).toBe(77);
  });

  it('defaults _cloudFrame to -1 when gameState has no cloudFrame', () => {
    const bot = new Bot(0xff00ff, 'easy');
    bot.isDead = false;
    bot.gameState = 'active';

    bot.updateAI(1 / 60, {
      entities: [bot],
      flowers: [],
      hazards: [],
      cloud: null,
    });

    expect(bot._cloudFrame).toBe(-1);
  });
});

// ---------------------------------------------------------------------------
// ParticleSystem.update() — setFromUnitVectors instead of lookAt
// ---------------------------------------------------------------------------

describe('ParticleSystem.update uses setFromUnitVectors', () => {
  it('updates moving particles without errors and sets instance matrices', () => {
    const scene = { add() {} };
    const ps = new ParticleSystem(scene);

    ps.emit('rocketTrail', new THREE.Vector3(0, 5, 0), { count: 5, speed: 4 });
    expect(ps.activeCount).toBe(5);

    // Manually give particles a velocity to exercise the direction-alignment branch.
    for (const p of ps._particles) {
      p.vx = 0;
      p.vy = 3;
      p.vz = 0;
    }

    // Should not throw.
    expect(() => ps.update(1 / 60)).not.toThrow();
    // Instanced mesh should have been updated with at least some particles.
    expect(ps._instancedMesh.count).toBeGreaterThan(0);
  });

  it('handles near-zero velocity particles without NaN in the matrix', () => {
    const scene = { add() {} };
    const ps = new ParticleSystem(scene);

    ps.emit('deathCloud', new THREE.Vector3(0, 0, 0), { count: 3, speed: 0 });
    for (const p of ps._particles) {
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
    }

    ps.update(1 / 60);

    // Grab the first matrix set on the instanced mesh and verify it has no NaN.
    const mat = new THREE.Matrix4();
    ps._instancedMesh.getMatrixAt(0, mat);
    const elems = mat.elements;
    for (const v of elems) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// WindSystem stream particle update — rotation removed
// ---------------------------------------------------------------------------

describe('WindSystem stream particle update without rotation', () => {
  it('updates stream particles without throwing after rotation removal', () => {
    const scene = new THREE.Group();
    const wind = new WindSystem(scene);
    wind.create(2, 0);

    // Force-populate stream particles.
    for (let i = 0; i < 20; i++) {
      wind._streamParticles.push({
        x: 0, y: 1, z: 0,
        vy: 2,
        life: 1,
        maxLife: 1.4,
        drift: 0.4,
        driftPhase: i * 0.5,
        swirl: 1,
        width: 0.3,
      });
    }

    expect(() => wind.update(1 / 60, [], null)).not.toThrow();
    // Stream mesh should be updated with the particle count.
    expect(wind._streamMesh.count).toBeGreaterThan(0);
  });

  it('culls expired stream particles correctly', () => {
    const scene = new THREE.Group();
    const wind = new WindSystem(scene);
    wind.create(1, 0);

    // Two dead particles and one alive.
    wind._streamParticles.push(
      { x: 0, y: 1, z: 0, vy: 1, life: -0.1, maxLife: 1, drift: 0, driftPhase: 0, swirl: 1, width: 0.3 },
      { x: 0, y: 1, z: 0, vy: 1, life: -0.5, maxLife: 1, drift: 0, driftPhase: 0, swirl: 1, width: 0.3 },
      { x: 0, y: 1, z: 0, vy: 1, life: 0.8, maxLife: 1, drift: 0, driftPhase: 0, swirl: 1, width: 0.3 },
    );
    const before = wind._streamParticles.length;

    wind.update(1 / 60, [], null);

    // Two expired particles should be removed; at least the alive one remains.
    expect(wind._streamParticles.length).toBeLessThan(before);
    expect(wind._streamParticles.every((p) => p.life > 0)).toBe(true);
  });
});
