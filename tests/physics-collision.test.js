import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Physics, getArenaMaxRadiusAtHeight, getWallRicochetVelocity, WALL_RICOCHET } from '../src/core/Physics.js';
import { Fairy } from '../src/entities/Fairy.js';
import { createStaticObjectMesh } from '../src/arena/ArenaShell.js';

describe('Fairy collisions', () => {
  it('separates overlapping fairies and applies collision impulse', () => {
    const physics = new Physics();
    const a = new Fairy(0xffffff);
    const b = new Fairy(0xff00ff);
    a.isDead = false;
    b.isDead = false;
    a.position.set(0, 1, 0);
    b.position.set(0.3, 1, 0);
    a.velocity.set(1, 0, 0);
    b.velocity.set(-1, 0, 0);

    physics.checkEntityCollisions([a, b]);

    expect(a.position.distanceTo(b.position)).toBeGreaterThanOrEqual(a.radius + b.radius - 0.001);
    expect(a.velocity.x).toBeLessThan(0.5);
    expect(b.velocity.x).toBeGreaterThan(-0.5);
  });

  it('bounces fairies even when they cross through each other within one frame', () => {
    const physics = new Physics();
    const a = new Fairy(0xffffff);
    const b = new Fairy(0xff00ff);
    a.isDead = false;
    b.isDead = false;
    a.previousPosition = new THREE.Vector3(-2.4, 1, 0);
    b.previousPosition = new THREE.Vector3(2.4, 1, 0);
    a.position.set(1.8, 1, 0);
    b.position.set(-1.8, 1, 0);
    a.velocity.set(12, 0, 0);
    b.velocity.set(-12, 0, 0);

    physics.checkEntityCollisions([a, b]);

    expect(a.velocity.x).toBeLessThan(0);
    expect(b.velocity.x).toBeGreaterThan(0);
  });

  it('slides along plant obstacles instead of sticking into them', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(0.2, 1.0, 0);
    fairy.velocity.set(-1.2, 0, 2.4);

    const greenhouse = {
      group: {
        children: [
          {
            position: new THREE.Vector3(0, 0, 0),
            userData: { isObstacle: true, radius: 1.0 },
          },
        ],
      },
      flowers: { getFlowers() { return []; } },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(Math.abs(fairy.velocity.x)).toBeLessThan(0.25);
    expect(Math.abs(fairy.velocity.z)).toBeGreaterThan(1.5);
  });

  it('preserves most tangential speed while gliding around a plant obstacle', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(0.28, 1.0, 0);
    fairy.velocity.set(-2.8, 0, 5.4);

    const greenhouse = {
      group: {
        children: [
          {
            position: new THREE.Vector3(0, 0, 0),
            userData: { isObstacle: true, radius: 1.0 },
          },
        ],
      },
      flowers: { getFlowers() { return []; } },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(Math.hypot(fairy.velocity.x, fairy.velocity.z)).toBeGreaterThan(4.8);
    expect(fairy.velocity.z).toBeGreaterThan(4.6);
  });

  it('slides around a raised cluster lobe even when the trunk radius would miss', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.previousPosition = new THREE.Vector3(2.1, 4.1, 0);
    fairy.position.set(1.22, 4.1, 0);
    fairy.velocity.set(-4.8, 0, 0.12);

    const greenhouse = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() {
        return [{
          position: new THREE.Vector3(0, 0, 0),
          rotation: { y: 0 },
          userData: {
            isObstacle: true,
            radius: 0.28,
            collisionTop: 2.2,
            collisionNodes: [{ offsetX: 0.82, offsetZ: 0, radius: 0.64, top: 5.0 }],
          },
        }];
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.x).toBeGreaterThan(1.55);
    expect(fairy.velocity.x).toBeGreaterThan(-2.8);
  });

  it('pushes sideways on wing-only contact with a glass-tree crown shell', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.previousPosition = new THREE.Vector3(2.35, 3.6, 0);
    fairy.position.set(2.05, 3.6, 0);
    fairy.velocity.set(-3.4, 0, 0.08);

    const greenhouse = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() {
        return [{
          position: new THREE.Vector3(0, 0, 0),
          rotation: { y: 0 },
          userData: {
            isObstacle: true,
            groundDecor: 'glass-tree',
            radius: 0.3,
            collisionTop: 2.4,
            collisionNodes: [{ offsetX: 0, offsetZ: 0, radius: 1.0, top: 5.2, bottom: 2.3, wingAvoidance: 1.2 }],
          },
        }];
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.x).toBeGreaterThan(2.12);
    expect(fairy.velocity.x).toBeGreaterThan(-3.0);
  });

  it('blocks side entries through flower petals', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.previousPosition = new THREE.Vector3(2.4, 4.2, 0);
    fairy.position.set(0.25, 4.2, 0);
    fairy.velocity.set(-8, 0, 0.2);

    const greenhouse = {
      group: { children: [] },
      flowers: {
        getFlowers() {
          return [{
            mesh: { position: new THREE.Vector3(0, 0, 0) },
            height: 5.2,
            collisionBaseRadius: 0.45,
            collisionRadius: 1.55,
            collisionTop: 5.8,
          }];
        },
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.x).toBeGreaterThan(1.2);
    expect(fairy.velocity.x).toBeGreaterThan(-2.5);
  });

  it('treats elevated obstacle tops as relative to the obstacle position', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.previousPosition = new THREE.Vector3(1.8, 2.2, 0);
    fairy.position.set(0.22, 2.2, 0);
    fairy.velocity.set(-6.2, 0, 0.1);

    const greenhouse = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() {
        return [{
          position: new THREE.Vector3(0, 1.6, 0),
          rotation: { y: 0 },
          userData: {
            isObstacle: true,
            radius: 0.9,
            collisionTop: 1.0,
            collisionNodes: [],
          },
        }];
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.x).toBeGreaterThan(1.0);
    expect(fairy.velocity.x).toBeGreaterThan(-4.8);
  });

  it('keeps scaled static arena props solid after reshaping', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.previousPosition = new THREE.Vector3(4.2, 0.8, 0);
    fairy.position.set(0.4, 0.8, 0);
    fairy.velocity.set(-7.4, 0, 0.08);

    const obstacle = createStaticObjectMesh({
      id: 'crate-1',
      type: 'crate',
      x: 0,
      y: 0,
      z: 0,
      rotationY: 0,
      scaleX: 2.2,
      scaleY: 1.1,
      scaleZ: 2.2,
    });

    const greenhouse = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() {
        return [obstacle];
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.x).toBeGreaterThan(2.2);
    expect(fairy.velocity.x).toBeGreaterThan(-4.6);
  });

  it('uses wing span when sliding around flower petals from the side', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.previousPosition = new THREE.Vector3(2.15, 4.2, 0);
    fairy.position.set(1.46, 4.2, 0);
    fairy.velocity.set(-4.8, 0, 0.15);

    const greenhouse = {
      group: { children: [] },
      flowers: {
        getFlowers() {
          return [{
            mesh: { position: new THREE.Vector3(0, 0, 0) },
            height: 5.2,
            collisionBaseRadius: 0.45,
            collisionRadius: 1.0,
            collisionTop: 5.8,
          }];
        },
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.x).toBeGreaterThan(1.6);
    expect(fairy.velocity.x).toBeGreaterThan(-2.8);
  });

  it('blocks a side pass through a wide petal lobe even when the flower center radius would miss', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.previousPosition = new THREE.Vector3(2.45, 4.2, 0);
    fairy.position.set(1.78, 4.2, 0);
    fairy.velocity.set(-5.4, 0, 0.1);

    const greenhouse = {
      group: { children: [] },
      flowers: {
        getFlowers() {
          return [{
            mesh: { position: new THREE.Vector3(0, 0, 0), rotation: { y: 0 } },
            height: 5.2,
            collisionBaseRadius: 0.45,
            collisionRadius: 0.78,
            collisionTop: 5.8,
            collisionNodes: [{ offsetX: 1.2, offsetZ: 0, radius: 0.82, top: 5.45 }],
          }];
        },
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.x).toBeGreaterThan(2.15);
    expect(fairy.velocity.x).toBeGreaterThan(-3);
  });

  it('blocks a low side pass through a leaf lobe instead of letting it cut through the stem gap', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.previousPosition = new THREE.Vector3(1.9, 2.7, 0);
    fairy.position.set(1.2, 2.7, 0);
    fairy.velocity.set(-4.2, 0, 0.1);

    const greenhouse = {
      group: { children: [] },
      flowers: {
        getFlowers() {
          return [{
            mesh: { position: new THREE.Vector3(0, 0, 0), rotation: { y: 0 } },
            height: 5.2,
            collisionBaseRadius: 0.32,
            collisionRadius: 0.7,
            collisionTop: 5.8,
            collisionNodes: [{ offsetX: 0.85, offsetZ: 0, radius: 0.5, top: 3.1 }],
          }];
        },
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.x).toBeGreaterThan(1.5);
    expect(fairy.velocity.x).toBeGreaterThan(-2.7);
  });

  it('bounces inward from the arena wall with vertical deviation', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.knockbackTimer = 1.0;
    fairy.position.set(40, 4, 0);
    fairy.velocity.set(12, 0, 6);

    physics.enforceBounds(fairy);

    expect(fairy.velocity.x).toBeLessThan(-1.5);
    expect(Math.abs(fairy.velocity.z)).toBeLessThan(4.8);
    expect(Math.abs(fairy.velocity.y)).toBeGreaterThan(0.1);
  });

  it('keeps wing span outside the arena wall instead of letting it clip through', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    const wallX = getArenaMaxRadiusAtHeight(4, fairy.mesh?.userData?.domeCollisionRadius ?? fairy.radius);
    fairy.position.set(wallX + 0.9, 4, 0);
    fairy.velocity.set(6, 0, 2);

    physics.enforceBounds(fairy);

    expect(fairy.position.x).toBeLessThan(wallX + 0.01);
    expect(fairy.velocity.x).toBeLessThan(6);
  });

  it('treats ceiling fans as solid and throws sideways instead of letting fairies pass through', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(0.3, 16.2, 0.2);
    fairy.velocity.set(0, 2, 0);

    const greenhouse = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      wind: {
        fans: [
          {
            isFloor: false,
            position: new THREE.Vector3(0, 16, 0),
            collisionRadius: 2.15,
            collisionHeight: 1.55,
            topCoreRadius: 1.12,
            bottomCoreY: 15.02,
          },
        ],
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(Math.hypot(fairy.position.x, fairy.position.z)).toBeGreaterThan(0.5);
    expect(Math.hypot(fairy.velocity.x, fairy.velocity.z)).toBeGreaterThan(1.2);
    expect(fairy.position.y).toBeLessThan(15.05);
    expect(fairy.velocity.y).toBeLessThanOrEqual(-2.4);
  });

  it('lets fairies skim around the side of a ceiling fan without wing-sticking', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(2.35, 16.25, 0.15);
    fairy.velocity.set(0.8, 0.3, 4.6);

    const greenhouse = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      wind: {
        fans: [
          {
            isFloor: false,
            position: new THREE.Vector3(0, 16, 0),
            collisionRadius: 2.15,
            collisionHeight: 1.55,
            topCoreRadius: 1.12,
            bottomCoreY: 15.02,
          },
        ],
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.x).toBeGreaterThan(2.1);
    expect(fairy.velocity.z).toBeGreaterThan(3.2);
    expect(fairy.velocity.y).toBeGreaterThan(-1.1);
  });

  it('uses wing span when a fairy grazes the edge of a ceiling fan', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(2.62, 16.18, 0.08);
    fairy.velocity.set(-0.15, -0.2, 4.1);

    const greenhouse = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      wind: {
        fans: [
          {
            isFloor: false,
            position: new THREE.Vector3(0, 16, 0),
            collisionRadius: 2.15,
            collisionHeight: 1.55,
            topCoreRadius: 1.12,
            bottomCoreY: 15.02,
          },
        ],
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.x).toBeGreaterThan(2.68);
    expect(fairy.velocity.z).toBeGreaterThan(3.2);
    expect(Math.abs(fairy.velocity.x)).toBeGreaterThan(0.3);
    expect(fairy.velocity.y).toBeGreaterThan(-0.35);
  });

  it('does not let wing-only contact rise through the underside of a ceiling fan', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(2.72, 15.42, 0.04);
    fairy.velocity.set(-0.05, 2.6, 0.3);

    const greenhouse = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      wind: {
        fans: [
          {
            isFloor: false,
            position: new THREE.Vector3(0, 16, 0),
            collisionRadius: 2.15,
            collisionHeight: 1.55,
            topCoreRadius: 1.12,
            bottomCoreY: 15.02,
          },
        ],
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.y).toBeLessThan(15.45);
    expect(fairy.velocity.y).toBeLessThanOrEqual(0.5);
    expect(fairy.position.x).toBeGreaterThan(2.72);
  });

  it('keeps fairies above a ceiling fan when they descend across its top edge', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(2.08, 16.68, 0.18);
    fairy.velocity.set(0.2, -3.4, 4.2);

    const greenhouse = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      wind: {
        fans: [
          {
            isFloor: false,
            position: new THREE.Vector3(0, 16, 0),
            collisionRadius: 2.15,
            collisionHeight: 1.55,
            topCoreRadius: 1.12,
            bottomCoreY: 15.02,
          },
        ],
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.y).toBeGreaterThan(16.55);
    expect(fairy.velocity.y).toBeGreaterThan(0);
    expect(fairy.velocity.z).toBeGreaterThan(3);
  });

  it('ejects fairies upward and sideways when they clip a floor fan from the side', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(1.9, 0.9, 0.2);
    fairy.velocity.set(-3.5, 0.2, 0.1);

    const greenhouse = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      wind: {
        fans: [
          {
            isFloor: true,
            position: new THREE.Vector3(0, 0, 0),
            collisionRadius: 2.15,
            collisionHeight: 1.45,
          },
        ],
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.x).toBeGreaterThan(1.95);
    expect(fairy.velocity.y).toBeGreaterThan(2.5);
    expect(Math.hypot(fairy.velocity.x, fairy.velocity.z)).toBeGreaterThan(2.5);
  });

  it('lifts fairies onto the top of a floor fan instead of letting them sink into the core', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(0.4, 0.5, 0.1);
    fairy.velocity.set(0, -1.2, 0);

    const greenhouse = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      wind: {
        fans: [
          {
            isFloor: true,
            position: new THREE.Vector3(0, 0, 0),
            collisionRadius: 2.15,
            collisionHeight: 1.45,
            topCoreRadius: 1.48,
            topSurfaceY: 0.96,
          },
        ],
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(fairy.position.y).toBeGreaterThanOrEqual(1.35);
    expect(fairy.velocity.y).toBeGreaterThan(0);
  });
});
describe('wall ricochet toward the cloud', () => {
  const cloudPoint = new THREE.Vector3(-10, 4, 0);

  function knockedFairy(x, y, z, vx, vy, vz) {
    const fairy = new Fairy(0xff6600);
    fairy.isDead = false;
    fairy.knockbackTimer = 1.0;
    fairy.position.set(x, y, z);
    fairy.velocity.set(vx, vy, vz);
    return fairy;
  }

  it('sends a knocked-back enemy that hits the side wall back toward the cloud', () => {
    const physics = new Physics();
    physics.setWallRicochetTarget(() => cloudPoint);
    const fairy = knockedFairy(40, 12, 0, 25, 0, 4);

    physics.enforceBounds(fairy);

    const toCloud = cloudPoint.clone().sub(fairy.position).normalize();
    const direction = fairy.velocity.clone().normalize();
    expect(direction.dot(toCloud)).toBeGreaterThan(0.9);
    expect(fairy.velocity.length()).toBeGreaterThanOrEqual(WALL_RICOCHET.minSpeed);
    expect(fairy.velocity.y).toBeLessThan(0); // the cloud is below
  });

  it('bounces a knocked-back enemy off the ceiling toward the cloud instead of sticking there', () => {
    const physics = new Physics();
    physics.setWallRicochetTarget(() => cloudPoint);
    const fairy = knockedFairy(0, 40, 0, 10, 14, 0);

    physics.enforceBounds(fairy);

    expect(fairy.velocity.y).toBeLessThan(-5);
    expect(fairy.velocity.x).toBeLessThan(0); // turned toward the cloud
  });

  it('keeps the plain bounce without a target, outside knockback and for glancing touches', () => {
    const plain = new Physics();
    const withTarget = new Physics();
    withTarget.setWallRicochetTarget(() => cloudPoint);

    const a = knockedFairy(40, 12, 0, 25, 0, 4);
    const b = knockedFairy(40, 12, 0, 25, 0, 4);
    plain.enforceBounds(a);
    plain.setWallRicochetTarget(() => null);
    plain.enforceBounds(b);
    expect(b.velocity.x).toBeCloseTo(a.velocity.x, 6);

    const free = knockedFairy(40, 12, 0, 12, 0, 0);
    free.knockbackTimer = 0;
    withTarget.enforceBounds(free);
    expect(free.velocity.y).toBeGreaterThan(-3); // not thrown down at the cloud

    const graze = knockedFairy(0, 12, 0, 0, 0, 0);
    const wallX = getArenaMaxRadiusAtHeight(12, graze.mesh?.userData?.domeCollisionRadius ?? graze.radius);
    graze.position.set(wallX + 0.05, 12, 0);
    graze.velocity.set(1, 0, 14);
    withTarget.enforceBounds(graze);
    expect(graze.velocity.z).toBeGreaterThan(0); // still sliding along the wall
  });

  it('always leaves the wall, even when the cloud lies along it', () => {
    const out = getWallRicochetVelocity(
      new THREE.Vector3(30, 10, 0),
      new THREE.Vector3(20, 0, 0),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(30, 10, 20), // straight along the wall
    );
    expect(-out.x / out.length()).toBeGreaterThanOrEqual(WALL_RICOCHET.minInward - 1e-6);
    expect(out.z).toBeGreaterThan(0);
    expect(out.length()).toBeCloseTo(20 * WALL_RICOCHET.speedRetention, 5);
  });
});

describe('shots on an enemy at the wall', () => {
  const cloudPoint = new THREE.Vector3(-10, 4, 0);

  function enemyAt(x, y, z) {
    const fairy = new Fairy(0xff6600);
    fairy.isDead = false;
    fairy.position.set(x, y, z);
    return fairy;
  }

  it('turns the part of the push that goes into a nearby wall toward the cloud', () => {
    const physics = new Physics();
    physics.setWallRicochetTarget(() => cloudPoint);
    const fairy = enemyAt(0, 10, 0);
    const wallX = getArenaMaxRadiusAtHeight(10, fairy.getStaticCollisionRadius());
    fairy.position.set(wallX - 0.6, 10, 0);
    const push = new THREE.Vector3(30, 0, 0);

    physics.deflectPushOffWalls(fairy, push);

    expect(push.x).toBeLessThan(0); // away from the wall...
    expect(push.y).toBeLessThan(0); // ...and down toward the cloud
    expect(push.length()).toBeGreaterThan(20);
  });

  it('leaves pushes alone in the open, away from the wall, or without a target', () => {
    const physics = new Physics();
    physics.setWallRicochetTarget(() => cloudPoint);
    const open = new THREE.Vector3(30, 5, 0);
    physics.deflectPushOffWalls(enemyAt(0, 10, 0), open);
    expect(open.toArray()).toEqual([30, 5, 0]);

    const fairy = enemyAt(0, 10, 0);
    const wallX = getArenaMaxRadiusAtHeight(10, fairy.getStaticCollisionRadius());
    fairy.position.set(wallX - 0.6, 10, 0);
    const away = new THREE.Vector3(-30, 0, 0);
    physics.deflectPushOffWalls(fairy, away);
    expect(away.toArray()).toEqual([-30, 0, 0]);

    const noTarget = new Physics();
    noTarget.setWallRicochetTarget(() => null);
    const into = new THREE.Vector3(30, 0, 0);
    noTarget.deflectPushOffWalls(fairy, into);
    expect(into.toArray()).toEqual([30, 0, 0]);
  });

  it('turns the upward part of a push under the ceiling', () => {
    const physics = new Physics();
    physics.setWallRicochetTarget(() => cloudPoint);
    const fairy = enemyAt(0, 30, 0);
    physics.enforceBounds(fairy); // puts it right under the ceiling
    const push = new THREE.Vector3(0, 12, 20);

    physics.deflectPushOffWalls(fairy, push);

    expect(push.y).toBeLessThan(0);
    expect(push.z).toBeGreaterThan(0); // the sideways part of the shot is kept
  });
});
