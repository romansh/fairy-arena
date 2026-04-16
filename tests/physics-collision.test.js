import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Physics } from '../src/core/Physics.js';
import { Fairy } from '../src/entities/Fairy.js';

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

  it('slides along the arena wall and gains lift instead of stopping dead', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.knockbackTimer = 1.0;
    fairy.position.set(40, 4, 0);
    fairy.velocity.set(12, 0, 6);

    physics.enforceBounds(fairy);

    expect(fairy.velocity.z).toBeGreaterThan(4);
    expect(fairy.velocity.y).toBeGreaterThan(0);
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
          },
        ],
      },
    };

    physics.handleStaticCollisions([fairy], greenhouse);

    expect(Math.hypot(fairy.position.x, fairy.position.z)).toBeGreaterThan(0.5);
    expect(Math.hypot(fairy.velocity.x, fairy.velocity.z)).toBeGreaterThan(1.2);
    expect(fairy.velocity.y).toBeLessThanOrEqual(-1.8);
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