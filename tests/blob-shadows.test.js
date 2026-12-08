import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  BlobShadows,
  getBlobShadowShape,
  BLOB_SHADOW_CAPACITY,
  BLOB_SHADOW_FADE_HEIGHT,
  BLOB_SHADOW_MAX_ALPHA,
  BLOB_SHADOW_Y,
} from '../src/systems/BlobShadows.js';

function caster(x, y, z, extra = {}) {
  return { position: new THREE.Vector3(x, y, z), radius: 0.42, isDead: false, mesh: { visible: true }, ...extra };
}

function instance(shadows, index) {
  const m = shadows.mesh.instanceMatrix.array;
  const o = index * 16;
  return {
    x: m[o + 12], y: m[o + 13], z: m[o + 14],
    radius: m[o],
    depth: m[o + 10],
    alpha: shadows.mesh.geometry.getAttribute('blobAlpha').array[index],
  };
}

describe('blob shadow shape', () => {
  it('is darkest and smallest at the floor', () => {
    const shape = getBlobShadowShape(0, 1);
    expect(shape.radius).toBe(1);
    expect(shape.alpha).toBe(BLOB_SHADOW_MAX_ALPHA);
  });

  it('widens and fades as the caster climbs, and is gone at the fade height', () => {
    const low = getBlobShadowShape(2, 1);
    const mid = getBlobShadowShape(BLOB_SHADOW_FADE_HEIGHT / 2, 1);
    const top = getBlobShadowShape(BLOB_SHADOW_FADE_HEIGHT, 1);
    expect(mid.radius).toBeGreaterThan(low.radius);
    expect(mid.alpha).toBeLessThan(low.alpha);
    expect(mid.alpha).toBeGreaterThan(0);
    expect(top.alpha).toBe(0);
    expect(getBlobShadowShape(BLOB_SHADOW_FADE_HEIGHT * 3, 1).alpha).toBe(0);
  });

  it('treats a caster below the floor as standing on it and a broken height as no shadow', () => {
    expect(getBlobShadowShape(-5, 1)).toEqual(getBlobShadowShape(0, 1));
    expect(getBlobShadowShape(NaN, 1).alpha).toBe(0);
  });
});

describe('BlobShadows', () => {
  it('adds one instanced mesh to the scene and draws nothing until there are casters', () => {
    const scene = new THREE.Scene();
    const shadows = new BlobShadows(scene);
    expect(scene.children).toEqual([shadows.mesh]);
    expect(shadows.mesh.isInstancedMesh).toBe(true);
    expect(shadows.mesh.count).toBe(0);
    expect(shadows.mesh.material.depthWrite).toBe(false);

    shadows.update(null, [], null);
    expect(shadows.mesh.count).toBe(0);
    expect(shadows.mesh.visible).toBe(false);
  });

  it('puts a spot on the floor straight under the player, every bot and the cloud', () => {
    const shadows = new BlobShadows(new THREE.Scene());
    const player = caster(3, 2, -4);
    const bots = [caster(-6, 5, 1), caster(10, 12, 9)];
    const cloud = caster(0, 9, 0, { radius: 1.8 });
    shadows.update(player, bots, cloud);

    expect(shadows.mesh.count).toBe(4);
    expect(shadows.mesh.visible).toBe(true);
    expect(instance(shadows, 0)).toMatchObject({ x: 3, z: -4 });
    expect(instance(shadows, 1)).toMatchObject({ x: -6, z: 1 });
    expect(instance(shadows, 2)).toMatchObject({ x: 10, z: 9 });
    expect(instance(shadows, 3)).toMatchObject({ x: 0, z: 0 });
    // All on the floor (the matrix is 32-bit).
    for (let i = 0; i < 4; i++) expect(instance(shadows, i).y).toBeCloseTo(BLOB_SHADOW_Y, 6);

    // The disc is round, the higher bot's spot is wider and fainter, the cloud's is the largest.
    for (let i = 0; i < 4; i++) expect(instance(shadows, i).depth).toBe(instance(shadows, i).radius);
    expect(instance(shadows, 2).radius).toBeGreaterThan(instance(shadows, 1).radius);
    expect(instance(shadows, 2).alpha).toBeLessThan(instance(shadows, 1).alpha);
    expect(instance(shadows, 3).radius).toBeGreaterThan(instance(shadows, 0).radius);
  });

  it('skips dead and hidden fairies, a hidden cloud and casters too high to cast', () => {
    const shadows = new BlobShadows(new THREE.Scene());
    const bots = [
      caster(1, 3, 1, { isDead: true }),
      caster(2, 3, 2, { mesh: { visible: false } }),
      caster(3, BLOB_SHADOW_FADE_HEIGHT + 5, 3),
      caster(4, 3, 4),
    ];
    shadows.update(caster(0, 3, 0, { isDead: true }), bots, caster(0, 9, 0, { radius: 1.8, mesh: { visible: false } }));
    expect(shadows.mesh.count).toBe(1);
    expect(instance(shadows, 0)).toMatchObject({ x: 4, z: 4 });
  });

  it('never writes past its capacity', () => {
    const shadows = new BlobShadows(new THREE.Scene());
    const bots = Array.from({ length: BLOB_SHADOW_CAPACITY + 12 }, (_, i) => caster(i, 2, 0));
    shadows.update(caster(0, 2, 5), bots, caster(0, 9, 0, { radius: 1.8 }));
    expect(shadows.mesh.count).toBe(BLOB_SHADOW_CAPACITY);
    expect(shadows.mesh.instanceMatrix.array.length).toBe(BLOB_SHADOW_CAPACITY * 16);
  });

  it('removes itself from the scene on dispose', () => {
    const scene = new THREE.Scene();
    const shadows = new BlobShadows(scene);
    shadows.dispose();
    expect(scene.children).toEqual([]);
  });
});
