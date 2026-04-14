import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { MomentumWeapon, getRocketSpawnPosition } from '../src/systems/MomentumWeapon.js';
import { Rocket } from '../src/entities/Rocket.js';

describe('MomentumWeapon ricochets', () => {
  it('bounces a rocket off the arena wall and arms the fuse instead of exploding immediately', () => {
    const weapon = new MomentumWeapon();
    const rocket = new Rocket(null, new THREE.Vector3(23.4, 5, 0), new THREE.Vector3(1, 0, 0), 1);
    const scene = { add() {}, remove() {} };
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
    };

    weapon.rockets.push(rocket);
    weapon.update([], 1 / 60, scene, arena);

    expect(rocket.hasExploded).toBe(false);
    expect(rocket.bounceCount).toBeGreaterThan(0);
    expect(rocket.fuseTimeRemaining).not.toBeNull();
    expect(rocket.velocity.x).toBeLessThan(0);
  });

  it('damps tangential speed after a wall ricochet to avoid water-skip sliding', () => {
    const weapon = new MomentumWeapon();
    const rocket = new Rocket(null, new THREE.Vector3(23.4, 5, 0), new THREE.Vector3(1, 0, 0.7), 1);
    const scene = { add() {}, remove() {} };
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
    };

    weapon.rockets.push(rocket);
    weapon.update([], 1 / 60, scene, arena);

    expect(Math.abs(rocket.velocity.z)).toBeLessThan(rocket.velocity.length() * 0.8);
    expect(rocket.bounceGrace).toBeGreaterThan(0);
  });

  it('spawns rockets from the launcher barrel when available', () => {
    const barrel = new THREE.Object3D();
    barrel.position.set(2, 3, 4);
    barrel.updateMatrixWorld(true);
    const fairy = {
      position: new THREE.Vector3(0, 0, 0),
      mesh: { userData: { launcherBarrel: barrel } },
    };

    const spawn = getRocketSpawnPosition(fairy, new THREE.Vector3(0, 0, 1));

    expect(spawn.x).toBeCloseTo(2, 5);
    expect(spawn.y).toBeCloseTo(3, 5);
    expect(spawn.z).toBeGreaterThan(4);
  });
});