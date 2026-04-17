import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Greenhouse } from '../src/arena/Greenhouse.js';
import { ARENA_GROUND_Y, FAIRY_CLOUD_CAPTURE_RADIUS } from '../src/constants.js';
import { getArenaMaxRadiusAtHeight } from '../src/core/Physics.js';

describe('Greenhouse runtime hazards', () => {
  const corridor = FAIRY_CLOUD_CAPTURE_RADIUS * 3.2;
  const floorInteriorRadius = getArenaMaxRadiusAtHeight(ARENA_GROUND_Y, 0);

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

  it('keeps enough flight corridor between flower obstacles and the arena wall', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    const flowers = greenhouse.flowers.getFlowers();
    for (let i = 0; i < flowers.length; i++) {
      const flower = flowers[i];
      const distFromCenter = Math.hypot(flower.mesh.position.x, flower.mesh.position.z);
      expect(distFromCenter + (flower.occupancyRadius ?? flower.collisionRadius ?? 0) + corridor).toBeLessThanOrEqual(floorInteriorRadius + 0.001);

      for (let j = i + 1; j < flowers.length; j++) {
        const other = flowers[j];
        const dx = flower.mesh.position.x - other.mesh.position.x;
        const dz = flower.mesh.position.z - other.mesh.position.z;
        const minDist = (flower.occupancyRadius ?? flower.collisionRadius ?? 0)
          + (other.occupancyRadius ?? other.collisionRadius ?? 0)
          + corridor;
        expect(dx * dx + dz * dz).toBeGreaterThanOrEqual(minDist * minDist);
      }
    }
  });

  it('keeps obstacle trees clear of flower flight corridors and arena walls', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    const trees = greenhouse.group.children.filter((child) => child.userData?.isObstacle);
    const flowers = greenhouse.flowers.getFlowers();
    for (const tree of trees) {
      const treeRadius = tree.userData?.placementRadius ?? tree.userData?.radius ?? 0;
      const distFromCenter = Math.hypot(tree.position.x, tree.position.z);
      expect(distFromCenter + treeRadius + corridor).toBeLessThanOrEqual(floorInteriorRadius + 0.001);

      for (const flower of flowers) {
        const dx = tree.position.x - flower.mesh.position.x;
        const dz = tree.position.z - flower.mesh.position.z;
        const minDist = treeRadius + (flower.occupancyRadius ?? flower.collisionRadius ?? 0) + corridor;
        expect(dx * dx + dz * dz).toBeGreaterThanOrEqual(minDist * minDist);
      }
    }
  });

  it('keeps brown floor decorations away from the wall so there is room behind them', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    const mushrooms = greenhouse.group.children.filter((child) => child.userData?.groundDecor === 'mushroom');
    for (const mushroom of mushrooms) {
      const radius = mushroom.userData?.groundFootprintRadius ?? 0;
      const distFromCenter = Math.hypot(mushroom.position.x, mushroom.position.z);
      expect(distFromCenter + radius + corridor * 0.55).toBeLessThanOrEqual(floorInteriorRadius + 0.001);
    }
  });

  it('updates safely when fireflies are disabled', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    expect(() => greenhouse.update(0.016)).not.toThrow();
  });
});
