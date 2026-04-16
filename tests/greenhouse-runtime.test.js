import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Greenhouse } from '../src/arena/Greenhouse.js';

describe('Greenhouse runtime hazards', () => {
  it('does not spawn dew-drop crystal hazards into the arena', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    expect(greenhouse.getHazardZones().some((zone) => zone.type === 'dew')).toBe(false);
    expect(greenhouse.getHazardZones().every((zone) => zone.type === 'water')).toBe(true);
  });

  it('keeps obstacle trees outside fan footprints', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    const trees = greenhouse.group.children.filter((child) => child.userData?.isObstacle);
    for (const tree of trees) {
      for (const fan of greenhouse.wind.fans) {
        const dx = tree.position.x - fan.position.x;
        const dz = tree.position.z - fan.position.z;
        const clearRadius = (fan.collisionRadius ?? 2.15) + 3.8;
        expect(dx * dx + dz * dz).toBeGreaterThanOrEqual(clearRadius * clearRadius);
      }
    }
  });
});
