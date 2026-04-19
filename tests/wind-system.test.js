import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { WindSystem } from '../src/systems/WindSystem.js';
import { getArenaMaxRadiusAtHeight } from '../src/core/Physics.js';

describe('WindSystem fan placement', () => {
  it('anchors floor fans to the floor surface instead of floating above it', () => {
    const scene = new THREE.Group();
    const wind = new WindSystem(scene);

    wind.create(3, 0);

    expect(wind.fans).toHaveLength(3);
    for (const fan of wind.fans) {
      expect(fan.isFloor).toBe(true);
      expect(fan.position.y).toBe(0);
      expect(fan.mesh.children[0].position.y).toBeGreaterThan(0);
    }
  });

  it('overpowers local self-flight near the core of a strong floor fan', () => {
    const scene = new THREE.Group();
    const wind = new WindSystem(scene);
    const fan = wind._createFan(0, 0, 0, 1, 10);
    wind.setRuntimeTuning({ fanLift: 6.5 });

    const fairy = {
      id: 7,
      isDead: false,
      gameState: 'active',
      position: new THREE.Vector3(0.2, 0.95, 0.1),
      velocity: new THREE.Vector3(4, -2, 3),
    };

    wind._applyWindForce(fan, fairy, 1 / 60);

    expect(fairy.velocity.y).toBeGreaterThan(20);
    expect(Math.abs(fairy.velocity.x)).toBeLessThan(4);
    expect(Math.abs(fairy.velocity.z)).toBeLessThan(3);
  });

  it('keeps ceiling fans inside the dome clearance instead of spawning into the roof', () => {
    const scene = new THREE.Group();
    const wind = new WindSystem(scene);

    wind.create(0, 12);

    const ceilingFans = wind.fans.filter((fan) => !fan.isFloor);
    expect(ceilingFans.length).toBe(12);
    for (const fan of ceilingFans) {
      const radialDistance = Math.hypot(fan.position.x, fan.position.z);
      expect(radialDistance).toBeLessThanOrEqual(getArenaMaxRadiusAtHeight(fan.position.y, 3.05) + 0.01);
    }
  });

  it('keeps fan footprints separated using arena-size spacing', () => {
    const scene = new THREE.Group();
    const wind = new WindSystem(scene);

    wind.setArenaConfig({ width: 92, depth: 92, height: 30 });
    wind.create(6, 4);

    const minDistance = Math.min(92, 92) * 0.2;
    for (let i = 0; i < wind.fans.length; i++) {
      for (let j = i + 1; j < wind.fans.length; j++) {
        const dx = wind.fans[i].position.x - wind.fans[j].position.x;
        const dz = wind.fans[i].position.z - wind.fans[j].position.z;
        expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(minDistance - 1.25);
      }
    }
  });
});
