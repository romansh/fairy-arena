import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildArenaShell } from '../src/arena/ArenaShell.js';

function collectAccentMeshes(root, role, axis = null) {
  const result = [];
  root.traverse((node) => {
    if (!node?.isMesh) return;
    if (node.userData?.arenaAccentRole !== role) return;
    if (axis && node.userData?.stripeAxis !== axis) return;
    result.push(node);
  });
  return result;
}

function countAccentEntries(root, role, axis = null) {
  return collectAccentMeshes(root, role, axis)
    .reduce((count, mesh) => count + (mesh.isInstancedMesh ? mesh.count : 1), 0);
}

function getLayoutSpacing(length, edgeInset = 0.64, targetSpacing = 4.8, minCount = 3) {
  const usable = Math.max(1, length - edgeInset * 2);
  const count = Math.max(minCount, Math.round(usable / Math.max(0.001, targetSpacing)));
  return usable / Math.max(1, count);
}

describe('Arena shell stripe polish', () => {
  it('renders rectangular ceiling bands through instanced stripe batches', () => {
    const shell = buildArenaShell({
      shape: 'rectangular',
      width: 50,
      depth: 38,
      height: 20,
    });

    const ceilingStripes = collectAccentMeshes(shell, 'ceiling-stripe');
    const instancedXBands = ceilingStripes.filter((mesh) => mesh.userData?.stripeAxis === 'x' && mesh.isInstancedMesh);
    const instancedZBands = ceilingStripes.filter((mesh) => mesh.userData?.stripeAxis === 'z' && mesh.isInstancedMesh);

    expect(instancedXBands.length).toBe(1);
    expect(instancedZBands.length).toBe(1);
    expect(instancedXBands.every((mesh) => mesh.userData?.neonEnabled === true)).toBe(true);
    expect(instancedZBands.every((mesh) => mesh.userData?.neonEnabled === true)).toBe(true);
    expect(instancedXBands.every((mesh) => mesh.frustumCulled === false)).toBe(true);
    expect(instancedZBands.every((mesh) => mesh.frustumCulled === false)).toBe(true);
    expect(instancedXBands.every((mesh) => (mesh.geometry?.parameters?.width ?? 0) >= getLayoutSpacing(50))).toBe(true);
    expect(instancedZBands.every((mesh) => (mesh.geometry?.parameters?.depth ?? 0) >= getLayoutSpacing(38))).toBe(true);
  });

  it('distributes rectangular ceiling stripes proportionally by side length', () => {
    const shell = buildArenaShell({
      shape: 'rectangular',
      width: 64,
      depth: 28,
      height: 22,
    });

    const stripesAlongWidth = countAccentEntries(shell, 'ceiling-stripe', 'x');
    const stripesAlongDepth = countAccentEntries(shell, 'ceiling-stripe', 'z');

    expect(stripesAlongWidth).toBeGreaterThan(0);
    expect(stripesAlongDepth).toBeGreaterThan(0);
    expect(stripesAlongWidth).toBeGreaterThan(stripesAlongDepth);
  });

  it('turns off glow independently for ceiling and divider stripes', () => {
    const shell = buildArenaShell({
      shape: 'rectangular',
      width: 52,
      depth: 40,
      height: 20,
      ceilingNeonEnabled: false,
      dividerNeonEnabled: false,
    });

    const ceilingStripes = collectAccentMeshes(shell, 'ceiling-stripe');
    const dividerStripes = collectAccentMeshes(shell, 'divider-stripe');

    expect(ceilingStripes.length).toBeGreaterThan(0);
    expect(dividerStripes.length).toBeGreaterThan(0);
    expect(ceilingStripes.every((mesh) => mesh.userData?.neonEnabled === false)).toBe(true);
    expect(dividerStripes.every((mesh) => mesh.userData?.neonEnabled === false)).toBe(true);
    expect(ceilingStripes.every((mesh) => (mesh.material?.emissiveIntensity ?? 1) <= 0.04)).toBe(true);
    expect(dividerStripes.every((mesh) => (mesh.material?.emissiveIntensity ?? 1) <= 0.04)).toBe(true);
  });

  it('keeps glow enabled by default for stripe groups', () => {
    const shell = buildArenaShell({
      shape: 'rectangular',
      width: 50,
      depth: 50,
      height: 20,
    });

    const ceilingStripes = collectAccentMeshes(shell, 'ceiling-stripe');
    const dividerStripes = collectAccentMeshes(shell, 'divider-stripe');

    expect(ceilingStripes.length).toBeGreaterThan(0);
    expect(dividerStripes.length).toBeGreaterThan(0);
    expect(ceilingStripes.every((mesh) => mesh.userData?.neonEnabled === true)).toBe(true);
    expect(dividerStripes.every((mesh) => mesh.userData?.neonEnabled === true)).toBe(true);
  });
});

describe('Arena shell draw batching', () => {
  const rectConfig = { shape: 'rectangular', width: 50, depth: 38, height: 20 };

  it('draws the four rectangular corner columns as one opaque instanced mesh', () => {
    const shell = buildArenaShell(rectConfig);
    const columns = shell.getObjectByName('arena-corner-columns');

    expect(columns?.isInstancedMesh).toBe(true);
    expect(columns.count).toBe(4);
    expect(columns.material.transparent).toBe(false);
    const position = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    const corners = [];
    for (let i = 0; i < columns.count; i++) {
      columns.getMatrixAt(i, matrix);
      position.setFromMatrixPosition(matrix);
      corners.push([Math.sign(position.x), Math.sign(position.z)]);
      expect(Math.abs(position.x)).toBeCloseTo(25 - 0.45, 5);
      expect(Math.abs(position.z)).toBeCloseTo(19 - 0.45, 5);
      expect(position.y).toBeCloseTo(10, 5);
    }
    expect(new Set(corners.map((c) => c.join(','))).size).toBe(4);
  });

  it('batches unlit (opaque) divider stripes without changing their count', () => {
    for (const shape of ['rectangular', 'cylindrical']) {
      const config = { shape, width: 52, depth: 40, height: 20 };
      const neon = buildArenaShell({ ...config, dividerNeonEnabled: true });
      const plain = buildArenaShell({ ...config, dividerNeonEnabled: false });

      const plainMeshes = collectAccentMeshes(plain, 'divider-stripe');
      expect(countAccentEntries(plain, 'divider-stripe')).toBe(countAccentEntries(neon, 'divider-stripe'));
      expect(plainMeshes.every((mesh) => mesh.isInstancedMesh)).toBe(true);
      expect(plainMeshes.every((mesh) => mesh.material.transparent === false)).toBe(true);
      expect(plainMeshes.length).toBeLessThanOrEqual(3);
    }
  });

  it('keeps glowing (transparent) divider stripes as separately sorted meshes', () => {
    const shell = buildArenaShell({ shape: 'cylindrical', width: 60, depth: 60, height: 24 });
    const stripes = collectAccentMeshes(shell, 'divider-stripe');

    expect(stripes.length).toBeGreaterThan(1);
    expect(stripes.every((mesh) => !mesh.isInstancedMesh && mesh.material.transparent)).toBe(true);
  });
});
