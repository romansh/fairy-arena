import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { applyBalancedFlight } from '../src/systems/FlightModel.js';

describe('Balanced flight model', () => {
  it('keeps planar speed close across shallow and climbing trajectories', () => {
    const shallow = { velocity: new THREE.Vector3() };
    const climbing = { velocity: new THREE.Vector3() };
    const shallowDir = new THREE.Vector3(0, -0.05, 1).normalize();
    const climbingDir = new THREE.Vector3(0, 0.55, 1).normalize();

    for (let i = 0; i < 40; i++) {
      applyBalancedFlight(shallow, shallowDir, 1 / 60, { thrust: 20, cruiseSpeed: 10, response: 4 });
      applyBalancedFlight(climbing, climbingDir, 1 / 60, { thrust: 20, cruiseSpeed: 10, response: 4 });
    }

    const shallowPlanar = Math.hypot(shallow.velocity.x, shallow.velocity.z);
    const climbingPlanar = Math.hypot(climbing.velocity.x, climbing.velocity.z);
    expect(Math.abs(shallowPlanar - climbingPlanar)).toBeLessThan(1.25);
  });

  it('allows a stronger intentional dive when looking downward', () => {
    const diving = { velocity: new THREE.Vector3() };
    const downDir = new THREE.Vector3(0, -0.72, 1).normalize();

    for (let i = 0; i < 20; i++) {
      applyBalancedFlight(diving, downDir, 1 / 60, { thrust: 20, cruiseSpeed: 10, response: 4, diveAssist: 0.7 });
    }

    expect(diving.velocity.y).toBeLessThan(-3);
  });

  it('pulls upward more aggressively when looking up', () => {
    const climbing = { velocity: new THREE.Vector3() };
    const upDir = new THREE.Vector3(0, 0.78, 1).normalize();

    for (let i = 0; i < 20; i++) {
      applyBalancedFlight(climbing, upDir, 1 / 60, { thrust: 22, cruiseSpeed: 10, response: 4.15, climbAssist: 0.42 });
    }

    expect(climbing.velocity.y).toBeGreaterThan(5);
  });
});