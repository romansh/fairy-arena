import { describe, it, expect } from 'vitest';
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

describe('Arena shell stripe polish', () => {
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
