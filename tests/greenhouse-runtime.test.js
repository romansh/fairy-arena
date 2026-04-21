import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Greenhouse } from '../src/arena/Greenhouse.js';
import { ARENA_GROUND_Y, FAIRY_CLOUD_CAPTURE_RADIUS } from '../src/constants.js';
import { getArenaMaxRadiusAtHeight } from '../src/core/Physics.js';

describe('Greenhouse runtime hazards', () => {
  const corridor = FAIRY_CLOUD_CAPTURE_RADIUS * 3.2;
  const floorInteriorRadius = getArenaMaxRadiusAtHeight(ARENA_GROUND_Y, 0);

  it('does not overlay the visual shell with the collision debug shell by default', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    const shellRoot = greenhouse.group.getObjectByName('arena-shell-root');
    expect(shellRoot.getObjectByName('arena-visual-shell')).toBeTruthy();
    expect(shellRoot.getObjectByName('arena-collision-shell')).toBeFalsy();
  });

  it('builds procedural shell props aligned with the arena shell offset', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene, {
      visualOffset: { x: 10, y: 2, z: -6 },
      collisionOffset: { x: 10, y: 2, z: -6 },
    });

    greenhouse.create();

    expect(greenhouse.getPlacedStaticMeshes()).toHaveLength(0);
  });

  it('does not add extra static floor props beyond the trees', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    expect(greenhouse.getPlacedStaticMeshes()).toHaveLength(0);
  });

  it('does not spawn dew-drop crystal hazards into the arena', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    expect(greenhouse.getHazardZones().some((zone) => zone.type === 'dew')).toBe(false);
    expect(greenhouse.getHazardZones()).toHaveLength(0);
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

  it('removes flowers from the arena floor', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    expect(greenhouse.flowers.getFlowers()).toHaveLength(0);
  });

  it('keeps orb trees clear of arena walls and fans', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    const trees = greenhouse.group.children.filter((child) => child.userData?.isObstacle);
    for (const tree of trees) {
      const treeRadius = tree.userData?.placementRadius ?? tree.userData?.radius ?? 0;
      const distFromCenter = Math.hypot(tree.position.x, tree.position.z);
      expect(distFromCenter + treeRadius + corridor).toBeLessThanOrEqual(floorInteriorRadius + 0.001);
      for (const fan of greenhouse.wind.fans) {
        const dx = tree.position.x - fan.position.x;
        const dz = tree.position.z - fan.position.z;
        const clearRadius = (fan.collisionRadius ?? 2.6) + 3.8;
        expect(dx * dx + dz * dz).toBeGreaterThanOrEqual(clearRadius * clearRadius);
      }
    }
  });

  it('clears the central cloud sightline and removes floor mushrooms', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    const mushrooms = greenhouse.group.children.filter((child) => child.userData?.groundDecor === 'mushroom');
    expect(mushrooms).toHaveLength(0);

    const trees = greenhouse.group.children.filter((child) => child.userData?.isObstacle);
    for (const tree of trees) {
      const clusterBias = tree.userData?.clusterHeightBias ?? 0;
      const distFromCenter = Math.hypot(tree.position.x, tree.position.z);
      expect(distFromCenter).toBeGreaterThanOrEqual(FAIRY_CLOUD_CAPTURE_RADIUS * 4.3 - 0.001);
      expect(clusterBias).toBeGreaterThan(0.15);
      expect(tree.userData?.collisionNodes?.length ?? 0).toBeGreaterThanOrEqual(3);
    }
  });

  it('builds animated glass trees instead of separate shell bubble columns', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    const glassTrees = greenhouse.group.children.filter((child) => child.userData?.groundDecor === 'glass-tree');
    const shellRoot = greenhouse.group.getObjectByName('arena-shell-root');
    const visualShell = shellRoot.getObjectByName('arena-visual-shell');
    expect(glassTrees.length).toBeGreaterThan(0);
    expect(glassTrees.every((tree) => (tree.userData?.bubbleCount ?? 0) > 0)).toBe(true);
    expect(visualShell.userData?.animatedBubbleColumns ?? []).toHaveLength(0);
    const shellColliders = greenhouse.getStaticObstacles().filter((obstacle) => obstacle.name === 'shell-glass-column-collider');
    expect(shellColliders).toHaveLength(0);
  });

  it('matches a cylindrical shell with a circular floor and no live audience props', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene, {
      shape: 'cylindrical',
      width: 34,
      depth: 34,
      height: 18,
    });

    greenhouse.create();

    const shellRoot = greenhouse.group.getObjectByName('arena-shell-root');
    const visualShell = shellRoot.getObjectByName('arena-visual-shell');
    const ground = visualShell.getObjectByName('arena-ground');
    expect(ground.geometry.type).toBe('CircleGeometry');
    expect(visualShell.userData?.audienceRowCount).toBe(0);
    expect(visualShell.userData?.animatedAudience ?? []).toHaveLength(0);
  });

  it('updates safely when fireflies are disabled', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();

    expect(() => greenhouse.update(0.016)).not.toThrow();
  });

  it('recomputes flowers and obstacle trees after an arena resize', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);

    greenhouse.create();
    const previousTrees = greenhouse.group.children.filter((child) => child.userData?.isObstacle);

    greenhouse.setArenaConfig({
      shape: 'cylindrical',
      width: 24,
      depth: 24,
      height: 18,
      visualOffset: { x: 18, y: 0, z: -12 },
      collisionOffset: { x: 18, y: 0, z: -12 },
    });

    expect(greenhouse.flowers.getFlowers()).toHaveLength(0);
    const nextTrees = greenhouse.group.children.filter((child) => child.userData?.isObstacle);

    for (const tree of nextTrees) {
      expect(previousTrees.includes(tree)).toBe(false);
    }
  });
});
