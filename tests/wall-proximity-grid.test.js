import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildArenaShell } from '../src/arena/ArenaShell.js';
import {
  WallProximityGrid,
  computeWallProximity,
  getWallGridStrength,
  WALL_GRID_REVEAL_DISTANCE,
  WALL_GRID_FULL_DISTANCE,
} from '../src/arena/WallProximityGrid.js';

const CYLINDER = { shape: 'cylindrical', width: 75, depth: 75, height: 30, roundingStartHeight: 30 };
const RECT = { shape: 'rectangular', width: 50, depth: 38, height: 20 };

function findGridMaterial(root) {
  let found = null;
  root.traverse((node) => {
    if (found || !node.isMesh) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    found = materials.find((material) => material?.userData?.wallProximityGrid) ?? null;
  });
  return found;
}

describe('wall proximity', () => {
  it('finds the nearest point of a cylindrical wall', () => {
    const p = computeWallProximity(CYLINDER, { x: 30, y: 5, z: 0 });
    expect(p.x).toBeCloseTo(37.5);
    expect(p.z).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(5);
    expect(p.distance).toBeCloseTo(7.5);

    const diagonal = computeWallProximity(CYLINDER, { x: -20, y: 10, z: -20 });
    expect(Math.hypot(diagonal.x, diagonal.z)).toBeCloseTo(37.5);
    expect(diagonal.distance).toBeCloseTo(37.5 - Math.hypot(20, 20));
  });

  it('clamps the height to the wall and handles the arena centre', () => {
    const above = computeWallProximity(CYLINDER, { x: 36, y: 40, z: 0 });
    expect(above.y).toBeCloseTo(30);
    expect(above.distance).toBeCloseTo(Math.hypot(1.5, 10));
    const centre = computeWallProximity(CYLINDER, { x: 0, y: 3, z: 0 });
    expect(centre.distance).toBeCloseTo(37.5);
  });

  it('respects the visual offset', () => {
    const p = computeWallProximity({ ...CYLINDER, visualOffset: { x: 10, y: 0, z: -5 } }, { x: 40, y: 2, z: -5 });
    expect(p.x).toBeCloseTo(47.5);
    expect(p.z).toBeCloseTo(-5);
    expect(p.distance).toBeCloseTo(7.5);
  });

  it('picks the nearest of the four rectangular walls', () => {
    const east = computeWallProximity(RECT, { x: 22, y: 4, z: 3 });
    expect(east).toMatchObject({ x: 25, z: 3 });
    expect(east.distance).toBeCloseTo(3);
    const south = computeWallProximity(RECT, { x: -5, y: 4, z: -17 });
    expect(south.x).toBeCloseTo(-5);
    expect(south.z).toBeCloseTo(-19);
    expect(south.distance).toBeCloseTo(2);
  });

  it('fades in from the reveal distance to full strength at the wall', () => {
    expect(getWallGridStrength(WALL_GRID_REVEAL_DISTANCE + 1)).toBe(0);
    expect(getWallGridStrength(WALL_GRID_REVEAL_DISTANCE)).toBe(0);
    expect(getWallGridStrength(WALL_GRID_FULL_DISTANCE)).toBe(1);
    expect(getWallGridStrength(0)).toBe(1);
    expect(getWallGridStrength(Infinity)).toBe(0);
    let previous = 1;
    for (let d = WALL_GRID_FULL_DISTANCE; d <= WALL_GRID_REVEAL_DISTANCE; d += 0.5) {
      const s = getWallGridStrength(d);
      expect(s).toBeLessThanOrEqual(previous);
      previous = s;
    }
    expect(getWallGridStrength(6)).toBeGreaterThan(0.6);
    expect(getWallGridStrength(11)).toBeGreaterThan(0);
    expect(getWallGridStrength(11)).toBeLessThan(0.15);
  });
});

describe('WallProximityGrid', () => {
  it('eases the strength toward the target and back to exactly zero', () => {
    const grid = new WallProximityGrid(CYLINDER);
    expect(grid.update({ x: 0, y: 5, z: 0 }, 1 / 60)).toBe(0);
    for (let i = 0; i < 60; i++) grid.update({ x: 36, y: 5, z: 0 }, 1 / 60);
    expect(grid.getStrength()).toBeGreaterThan(0.99);
    expect(grid.uniforms.wallGridCenter.value.x).toBeCloseTo(37.5);
    for (let i = 0; i < 120; i++) grid.update(null, 1 / 60);
    expect(grid.getStrength()).toBe(0);
  });

  it('keeps the grid lines fixed to the wall by snapping the angle origin to a cell boundary', () => {
    const grid = new WallProximityGrid(CYLINDER);
    const cellAngle = grid.uniforms.wallGridShape.value.z;
    expect(Math.abs((Math.PI * 2) / cellAngle - Math.round((Math.PI * 2) / cellAngle))).toBeLessThan(1e-9);
    grid.update({ x: 30 * Math.cos(1), y: 5, z: 30 * Math.sin(1) }, 1 / 60);
    const origin = grid.uniforms.wallGridAngleOrigin.value;
    expect(Math.abs(origin / cellAngle - Math.round(origin / cellAngle))).toBeLessThan(1e-9);
    expect(Math.abs(origin - 1)).toBeLessThanOrEqual(cellAngle / 2 + 1e-9);
  });

  it('patches the wall material with shared uniforms and its own program key', () => {
    const grid = new WallProximityGrid(RECT);
    const material = new THREE.MeshStandardMaterial({ transparent: true });
    grid.patchMaterial(material);
    grid.patchMaterial(material); // once only
    expect(material.customProgramCacheKey()).toBe('wall-proximity-grid-v1');

    const compile = () => {
      const shader = {
        uniforms: { diffuse: { value: new THREE.Color() } },
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      };
      material.onBeforeCompile(shader, null);
      return shader;
    };
    const first = compile();
    const second = compile(); // e.g. the program variant of another quality tier
    expect(first.uniforms.wallGridStrength).toBe(grid.uniforms.wallGridStrength);
    expect(second.uniforms.wallGridStrength).toBe(grid.uniforms.wallGridStrength);
    expect(first.uniforms.wallGridShape.value.w).toBe(1);
    expect(first.vertexShader).toContain('vWallGridWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    expect(first.fragmentShader).toContain('if ( wallGridStrength > 0.0 )');
    expect(first.fragmentShader.indexOf('wallGridStrength > 0.0')).toBeGreaterThan(first.fragmentShader.indexOf('#include <opaque_fragment>'));
    expect(first.fragmentShader.match(/uniform float wallGridStrength;/g)).toHaveLength(1);
  });

  it('is built into the arena shell for round and rectangular arenas', () => {
    for (const config of [CYLINDER, RECT, { shape: 'spherical', width: 62.5, depth: 62.5, height: 25 }]) {
      const shell = buildArenaShell(config);
      const grid = shell.userData.wallProximityGrid;
      expect(grid).toBeInstanceOf(WallProximityGrid);
      expect(findGridMaterial(shell)?.userData.wallProximityGrid).toBe(grid);
    }
  });
});
