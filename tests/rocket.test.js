import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Rocket } from '../src/entities/Rocket.js';
import { emitRocketFlightEffects, emitLauncherBackblast } from '../src/systems/RocketEffects.js';
import { steerRocket } from '../src/systems/RocketGuidance.js';
import { Fairy } from '../src/entities/Fairy.js';
import { ROCKET_SPEED } from '../src/constants.js';

describe('Rocket behavior', () => {
  it('emits both fire and trail particles while flying', () => {
    const emitted = [];
    const particles = {
      emit: (name) => emitted.push(name),
    };
    const rocket = {
      hasExploded: false,
      trailCooldown: 0,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(2, 0.2, 0),
      direction: new THREE.Vector3(1, 0, 0),
    };

    const didEmit = emitRocketFlightEffects(particles, rocket, 0.1);

    expect(didEmit).toBe(true);
    expect(emitted).toEqual(['rocketTrail', 'rocketFire']);
    expect(rocket.trailCooldown).toBeGreaterThan(0);
  });

  it('self-detonates after its bounce-armed fuse expires', () => {
    const rocket = new Rocket(null, new THREE.Vector3(), new THREE.Vector3(1, 0, 0), 1);
    rocket.armFuse();

    rocket.update(rocket.lifetime + 0.01);

    expect(rocket.hasExploded).toBe(true);
    expect(rocket.isDead).toBe(true);
  });

  it('uses the slower guided rocket speed', () => {
    const rocket = new Rocket(null, new THREE.Vector3(), new THREE.Vector3(1, 0, 0), 1);

    expect(rocket.velocity.length()).toBe(ROCKET_SPEED);
  });

  it('steers toward the owners current look direction', () => {
    const owner = {
      isDead: false,
      getLookDirection(target) {
        return target.set(0, 0, 1).normalize();
      },
    };
    const rocket = new Rocket(owner, new THREE.Vector3(), new THREE.Vector3(1, 0, 0), 1);

    steerRocket(rocket, 0.2);

    expect(rocket.direction.z).toBeGreaterThan(0.6);
    expect(rocket.direction.x).toBeLessThan(0.8);
  });

  it('keeps some inertial lag instead of snapping instantly to the new heading', () => {
    const owner = {
      isDead: false,
      getLookDirection(target) {
        return target.set(0, 0, 1).normalize();
      },
    };
    const rocket = new Rocket(owner, new THREE.Vector3(), new THREE.Vector3(1, 0, 0), 1);

    steerRocket(rocket, 1 / 60);

    expect(rocket.direction.x).toBeGreaterThan(0.5);
    expect(rocket.direction.z).toBeLessThan(0.5);
  });

  it('player aim defaults to exact look direction without hidden auto-aim', () => {
    const fairy = new Fairy(0xffffff);
    fairy.facingYaw = 0;
    fairy.lookPitch = 0;
    const target = { isDead: false, position: new THREE.Vector3(10, 0, 10) };

    const aim = fairy.getAimDirection([target]);

    expect(aim.x).toBeCloseTo(0, 5);
    expect(aim.z).toBeCloseTo(1, 5);
  });

  it('emits backblast from the launcher barrel when firing', () => {
    const emitted = [];
    const particles = { emit: (name) => emitted.push(name) };
    const barrel = new THREE.Object3D();
    barrel.position.set(1, 2, 3);
    barrel.lookAt(new THREE.Vector3(1, 2, 10));
    barrel.updateMatrixWorld(true);
    const owner = {
      mesh: {
        userData: { launcherBarrel: barrel },
      },
    };

    const didEmit = emitLauncherBackblast(particles, owner, new THREE.Vector3(0, 0, 1));

    expect(didEmit).toBe(true);
    expect(emitted).toEqual(['rocketFire']);
  });
});
