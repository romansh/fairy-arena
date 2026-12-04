import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CLOUD_CLEARANCE,
  CROWN_REACH,
  FAIRY_CLEARANCE,
  TREE_CLEARANCE,
  buildKeepOutCapsules,
  isInsideCapsule,
  pushOutOfCapsule,
  pushOutOfSphere,
  resolveSpectatorClearance,
} from '../src/core/spectatorCamera.js';

const tree = (x, z, radius = 4, top = 20, y = 0.02) => ({
  position: new THREE.Vector3(x, y, z),
  userData: { isObstacle: true, radius, collisionTop: top, groundDecor: 'glass-tree' },
});

describe('buildKeepOutCapsules', () => {
  it('wraps every tree in a capsule that clears the crown by the safety margin', () => {
    const [cap] = buildKeepOutCapsules([tree(3, -5, 4, 20)]);
    expect(cap.x).toBe(3);
    expect(cap.z).toBe(-5);
    expect(cap.radius).toBeCloseTo(4 * CROWN_REACH + TREE_CLEARANCE, 9);
    expect(cap.top).toBeCloseTo(0.02 + 20 + TREE_CLEARANCE, 9);
  });

  it('skips shells, walls and things without a collision size', () => {
    const out = buildKeepOutCapsules([
      tree(0, 0, 60, 30), // arena shell
      tree(1, 1, 0, 10),
      { position: new THREE.Vector3(), userData: {} },
      { userData: { radius: 2, collisionTop: 4 } },
      null,
    ]);
    expect(out).toEqual([]);
  });

  it('reuses the array it is given', () => {
    const out = [{ stale: true }];
    expect(buildKeepOutCapsules([tree(0, 0)], out)).toBe(out);
    expect(out).toHaveLength(1);
    expect(out[0].stale).toBeUndefined();
  });
});

describe('pushOutOfCapsule', () => {
  const cap = { x: 0, z: 0, radius: 10, top: 25 }; // cylinder up to y = 15, rounded top up to y = 25

  it('leaves a point outside alone', () => {
    const p = new THREE.Vector3(12, 8, 0);
    expect(pushOutOfCapsule(p, cap)).toBe(false);
    expect(p.toArray()).toEqual([12, 8, 0]);
    const above = new THREE.Vector3(0, 26, 0);
    expect(pushOutOfCapsule(above, cap)).toBe(false);
  });

  it('pushes a point beside the trunk sideways onto the surface', () => {
    const p = new THREE.Vector3(4, 8, 3);
    expect(pushOutOfCapsule(p, cap)).toBe(true);
    expect(p.y).toBe(8);
    expect(Math.hypot(p.x, p.z)).toBeCloseTo(10, 9);
    expect(p.x / p.z).toBeCloseTo(4 / 3, 9);
  });

  it('lifts a point over the crown straight up, to the rounded top', () => {
    const p = new THREE.Vector3(0.001, 18, 0);
    expect(pushOutOfCapsule(p, cap)).toBe(true);
    expect(p.y).toBeCloseTo(25, 2);
    const q = new THREE.Vector3(5, 20, 0);
    pushOutOfCapsule(q, cap);
    expect(Math.hypot(q.x, q.y - 15, q.z)).toBeCloseTo(10, 9);
  });

  it('is continuous: a small move of the point gives a small move of its projection', () => {
    let last = null;
    for (let x = 6; x <= 9.5; x += 0.05) { // the shell of the capsule: the middle is a seam by nature
      const p = new THREE.Vector3(x, 16.5, 0);
      pushOutOfCapsule(p, cap);
      if (last) expect(p.distanceTo(last)).toBeLessThan(0.15);
      last = p;
    }
  });

  it('handles a point exactly on the axis', () => {
    const p = new THREE.Vector3(0, 5, 0);
    expect(pushOutOfCapsule(p, cap)).toBe(true);
    expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true);
    expect(isInsideCapsule(p, cap)).toBe(false);
  });

  it('goes sideways instead of through a low ceiling', () => {
    const p = new THREE.Vector3(2, 14, 1);
    expect(pushOutOfCapsule(p, cap, 20)).toBe(true);
    expect(p.y).toBeLessThanOrEqual(20);
    expect(isInsideCapsule(p, cap)).toBe(false);
  });
});

describe('pushOutOfSphere', () => {
  it('moves a point onto the surface along the line from the centre', () => {
    const p = new THREE.Vector3(1, 0, 0);
    expect(pushOutOfSphere(p, new THREE.Vector3(), 3)).toBe(true);
    expect(p.toArray()).toEqual([3, 0, 0]);
    expect(pushOutOfSphere(p, new THREE.Vector3(), 3)).toBe(false);
  });

  it('copes with a point at the exact centre', () => {
    const p = new THREE.Vector3(2, 2, 2);
    pushOutOfSphere(p, new THREE.Vector3(2, 2, 2), 3);
    expect(p.y).toBe(5);
  });
});

describe('resolveSpectatorClearance', () => {
  const capsules = buildKeepOutCapsules([tree(0, 0, 4, 20), tree(14, 0, 4, 20)]);

  it('keeps the camera clear of crowns, the cloud and fairies', () => {
    const fairy = { position: new THREE.Vector3(-30, 10, 0), isDead: false, gameState: 'active' };
    const cloud = { position: new THREE.Vector3(0, 40, 30), radius: 1.8, isActive: () => true };
    const camera = new THREE.Vector3(1, 12, 1);
    expect(resolveSpectatorClearance(camera, { capsules, cloud, entities: [fairy], maxY: 29.4 })).toBe(true);
    for (const cap of capsules) expect(isInsideCapsule(camera, cap)).toBe(false);

    const nearFairy = new THREE.Vector3(-30.5, 10.5, 0.2);
    resolveSpectatorClearance(nearFairy, { entities: [fairy] });
    expect(nearFairy.distanceTo(fairy.position)).toBeGreaterThanOrEqual(FAIRY_CLEARANCE - 1e-9);

    const nearCloud = new THREE.Vector3(0, 40.5, 30);
    resolveSpectatorClearance(nearCloud, { cloud });
    expect(nearCloud.distanceTo(cloud.position)).toBeGreaterThanOrEqual(1.8 * 1.2 + CLOUD_CLEARANCE - 1e-9);
  });

  it('ignores dead and inactive fairies and an inactive cloud', () => {
    const dead = { position: new THREE.Vector3(), isDead: true, gameState: 'active' };
    const inactive = { position: new THREE.Vector3(), isDead: false, gameState: 'inactive' };
    const cloud = { position: new THREE.Vector3(), radius: 2, isActive: () => false };
    const camera = new THREE.Vector3(0.5, 0.5, 0.5);
    expect(resolveSpectatorClearance(camera, { cloud, entities: [dead, inactive] })).toBe(false);
    expect(camera.toArray()).toEqual([0.5, 0.5, 0.5]);
  });

  it('two crowns side by side cannot trap the camera between them', () => {
    const between = new THREE.Vector3(7, 16, 0.2);
    resolveSpectatorClearance(between, { capsules, maxY: 29.4 });
    for (const cap of capsules) expect(isInsideCapsule(between, cap)).toBe(false);
  });

  it('a camera that glides along a straight line across the arena never ends a frame inside a crown', () => {
    const camera = new THREE.Vector3(-30, 14, 0.3);
    const goal = new THREE.Vector3(30, 14, 0.3);
    for (let i = 0; i < 600; i++) {
      camera.lerp(goal, 0.02);
      resolveSpectatorClearance(camera, { capsules, maxY: 29.4 });
      for (const cap of capsules) expect(isInsideCapsule(camera, cap)).toBe(false);
    }
  });
});
