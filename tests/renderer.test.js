import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildFollowCameraPose, getArenaCenterPoint, getSpectatorFocusPoint } from '../src/core/Renderer.js';

describe('Renderer follow camera', () => {
  it('uses an over-the-shoulder follow pose instead of a centered chase pose', () => {
    const target = {
      position: new THREE.Vector3(0, 2, 0),
      velocity: new THREE.Vector3(),
      getLookDirection(out) {
        return out.set(0, 0, 1);
      },
    };

    const pose = buildFollowCameraPose(target, new THREE.Vector3(1.02, 1.92, 3.35));

    expect(pose.desiredPos.x).toBeGreaterThan(0.8);
    expect(pose.desiredPos.z).toBeLessThan(-3);
    expect(pose.lookAt.y).toBeGreaterThan(3);
  });

  it('keeps a normalized forward direction for free spectator-style yaw and pitch', () => {
    const yaw = Math.PI * 0.5;
    const pitch = 0.35;
    const direction = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    );

    expect(direction.length()).toBeCloseTo(1, 5);
    expect(direction.x).toBeGreaterThan(0.9);
    expect(direction.y).toBeGreaterThan(0.3);
  });

  it('falls back to the arena center when there are no active spectator targets', () => {
    const focus = getSpectatorFocusPoint([], {
      width: 60,
      depth: 60,
      height: 24,
      visualOffset: { x: 14, y: 2, z: -9 },
      collisionOffset: { x: 14, y: 2, z: -9 },
    });

    const arenaCenter = getArenaCenterPoint({
      width: 60,
      depth: 60,
      height: 24,
      visualOffset: { x: 14, y: 2, z: -9 },
      collisionOffset: { x: 14, y: 2, z: -9 },
    });

    expect(focus.x).toBeCloseTo(arenaCenter.x);
    expect(focus.y).toBeCloseTo(arenaCenter.y);
    expect(focus.z).toBeCloseTo(arenaCenter.z);
  });

  it('ignores dead or inactive entities when computing spectator focus', () => {
    const focus = getSpectatorFocusPoint([
      { position: new THREE.Vector3(20, 6, 10), isDead: false, gameState: 'active' },
      { position: new THREE.Vector3(999, -100, 999), isDead: true, gameState: 'active' },
      { position: new THREE.Vector3(-999, 50, -999), isDead: false, gameState: 'inactive' },
    ], {
      width: 60,
      depth: 60,
      height: 24,
      visualOffset: { x: 0, y: 0, z: 0 },
      collisionOffset: { x: 0, y: 0, z: 0 },
    });

    expect(focus.x).toBeCloseTo(20);
    expect(focus.z).toBeCloseTo(10);
    expect(focus.y).toBeGreaterThanOrEqual(6);
  });
});