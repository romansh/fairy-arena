import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Physics, getArenaFloorY, getArenaMaxRadiusAtHeight } from '../src/core/Physics.js';
import { ARENA_GROUND_Y, ARENA_HEIGHT, ARENA_RADIUS } from '../src/constants.js';
import { Fairy } from '../src/entities/Fairy.js';
import { CombatSystem } from '../src/systems/CombatSystem.js';

describe('Floor collision', () => {
  it('prevents fairies and bots from falling through the floor', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.velocity.y = -100; // falling fast
    fairy.position.set(0, -10, 0); // already below floor
    
    physics.update([fairy], 0.1);
    physics.handleStaticCollisions([fairy], { group: new THREE.Group() }); 
    
    expect(fairy.position.y).toBe(getArenaFloorY(fairy.radius));
    expect(fairy.position.y).toBeCloseTo(fairy.radius + ARENA_GROUND_Y, 5);
    expect(fairy.velocity.y).toBe(0);
  });

  it('clamps entities to the narrowing dome radius near the roof', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(24, ARENA_HEIGHT - 0.2, 0);

    physics.enforceBounds(fairy);

    expect(getArenaMaxRadiusAtHeight(ARENA_HEIGHT - 0.2, fairy.radius)).toBeLessThan(getArenaMaxRadiusAtHeight(ARENA_HEIGHT - 0.4, fairy.radius));
    expect(Math.hypot(fairy.position.x, fairy.position.z)).toBeLessThanOrEqual(getArenaMaxRadiusAtHeight(fairy.position.y, fairy.radius));
  });

  it('does not leave entities above the dome apex where they can bunch up outside the arena', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(24, ARENA_HEIGHT + 5, 0);
    fairy.velocity.set(0, 8, 0);

    physics.enforceBounds(fairy);

    expect(fairy.position.y).toBeLessThan(ARENA_HEIGHT);
  const domeRadius = fairy.mesh.userData.domeCollisionRadius;
  expect(Math.hypot(fairy.position.x, fairy.position.z)).toBeLessThanOrEqual(getArenaMaxRadiusAtHeight(fairy.position.y, domeRadius));
  expect(Math.hypot(fairy.position.x, fairy.position.z)).toBeGreaterThan(12);
  });

  it('keeps the fairy visual mesh below the top tiles instead of letting half the body clip through', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(0, ARENA_HEIGHT + 2, 0);

    physics.enforceBounds(fairy);
    fairy.syncMesh();

    expect(fairy.position.y + (fairy.mesh.userData.ceilingClearanceY ?? 0)).toBeLessThanOrEqual(ARENA_HEIGHT + 0.001);
  });

  it('softens a self-driven ceiling touch instead of slamming the fairy back down', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(0, ARENA_HEIGHT + 1.5, 0);
    fairy.velocity.set(1.8, 10, 0.6);

    physics.enforceBounds(fairy);

    expect(fairy.velocity.y).toBeGreaterThan(-1.3);
    expect(fairy.velocity.y).toBeLessThanOrEqual(0);
    expect(Math.hypot(fairy.velocity.x, fairy.velocity.z)).toBeGreaterThan(1.7);
  });

  it('redirects a recoil-driven ceiling hit along the shot vector instead of dropping straight to center', () => {
    const physics = new Physics();
    const combat = new CombatSystem();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(0, ARENA_HEIGHT - 0.2, 0);
    fairy.velocity.set(0, 7.5, 0);

    combat.applyRecoil(fairy, new THREE.Vector3(1, -0.6, 0.35), 2.8);
    fairy.position.y = ARENA_HEIGHT + 0.8;

    physics.enforceBounds(fairy);

    expect(fairy.velocity.x).toBeGreaterThan(1.2);
    expect(fairy.velocity.z).toBeGreaterThan(0.3);
    expect(fairy.velocity.y).toBeGreaterThan(-2.5);
    expect(fairy.recoilRedirectTimer).toBe(0);
  });

  it('does not funnel a ceiling-touched fairy all the way into the center under the dome', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(18.5, ARENA_HEIGHT + 1.2, 0);
    fairy.velocity.set(0.6, 8.5, 0.2);

    physics.enforceBounds(fairy);

    const domeRadius = fairy.mesh.userData.domeCollisionRadius;
    const allowedRadius = getArenaMaxRadiusAtHeight(fairy.position.y, domeRadius);
    expect(Math.hypot(fairy.position.x, fairy.position.z)).toBeGreaterThan(12);
    expect(Math.hypot(fairy.position.x, fairy.position.z)).toBeLessThanOrEqual(allowedRadius + 0.001);
  });

  it('keeps an inset from side-roof hex cells without killing tangential slide', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(27.2, 21.6, 0.2);
    fairy.velocity.set(2.2, 0.2, 5.4);

    physics.enforceBounds(fairy);

    const domeRadius = fairy.mesh.userData.domeCollisionRadius;
    const ceilingClearanceY = fairy.mesh.userData.ceilingClearanceY ?? 0;
    const domeWallRadius = ARENA_RADIUS - 1.55 - Math.max(fairy.radius, domeRadius);
    const rawRadialRatio = Math.min(1, Math.max(0, Math.hypot(fairy.position.x, fairy.position.z) / domeWallRadius));
    const radialBlend = Math.min(1, Math.max(0, (rawRadialRatio - 0.78) / 0.18));
    const lowRoofSampleOffset = Math.max(fairy.radius * 0.4, Math.min(ceilingClearanceY * 0.28, 0.7));
    const sideRoofSampleOffset = Math.max(lowRoofSampleOffset, Math.min(ceilingClearanceY * 0.94, ceilingClearanceY - fairy.radius * 0.03));
    const edgeBias = radialBlend * radialBlend * (1.15 - 0.15 * radialBlend);
    const roofSampleOffset = lowRoofSampleOffset + (sideRoofSampleOffset - lowRoofSampleOffset) * edgeBias;
    const roofSampleY = Math.min(ARENA_HEIGHT, fairy.position.y + roofSampleOffset);
    const rawMaxRadius = getArenaMaxRadiusAtHeight(roofSampleY, domeRadius);
    const roofHeightBlend = Math.min(1, Math.max(0, (roofSampleY - (ARENA_HEIGHT - 3.0)) / 3.0));
    const roofEdgeBlend = radialBlend * roofHeightBlend;
    const constrainedRadius = Math.max(0, rawMaxRadius - (0.45 + domeRadius * 0.18) * roofEdgeBlend);
    expect(Math.hypot(fairy.position.x, fairy.position.z)).toBeLessThanOrEqual(constrainedRadius + 0.001);

    const normal = new THREE.Vector3(fairy.position.x, 0, fairy.position.z).normalize();
    const tangent = new THREE.Vector3(-normal.z, 0, normal.x);
    expect(Math.abs(fairy.velocity.dot(tangent))).toBeGreaterThan(1.2);
  });
});
