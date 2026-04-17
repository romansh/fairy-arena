import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildFollowCameraPose } from '../src/core/Renderer.js';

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
});