import { describe, it, expect } from 'vitest';
import {
  getArenaHalfExtentsAtHeight,
  isArenaPointInsideBounds,
  sampleArenaPointAtHeight,
} from '../src/core/Physics.js';

describe('Arena bounds helpers', () => {
  it('returns axis extents for rectangular arenas', () => {
    const config = {
      shape: 'rectangular',
      width: 40,
      depth: 20,
      height: 24,
      roundingStartHeight: 18,
      collisionOffset: { x: 3, y: 2, z: -4 },
    };

    const extents = getArenaHalfExtentsAtHeight(6, 1, config);
    expect(extents.halfWidth).toBeCloseTo(18);
    expect(extents.halfDepth).toBeCloseTo(8);
    expect(isArenaPointInsideBounds(20, 6, -2, 1, config)).toBe(true);
    expect(isArenaPointInsideBounds(25, 6, -2, 1, config)).toBe(false);
  });

  it('samples rectangular points inside exact bounds', () => {
    const config = {
      shape: 'rectangular',
      width: 40,
      depth: 20,
      height: 24,
      roundingStartHeight: 18,
      collisionOffset: { x: 3, y: 2, z: -4 },
    };

    const point = sampleArenaPointAtHeight(6, 1, config, () => 0.75);
    expect(point.x).toBeCloseTo(12);
    expect(point.z).toBeCloseTo(0);
    expect(isArenaPointInsideBounds(point.x, 6, point.z, 1, config)).toBe(true);
  });

  it('keeps rectangular half-extents constant up to the ceiling', () => {
    const config = {
      shape: 'rectangular',
      width: 40,
      depth: 20,
      height: 24,
      roundingStartHeight: 18,
      collisionOffset: { x: 0, y: 0, z: 0 },
    };

    const nearCeiling = getArenaHalfExtentsAtHeight(23.5, 1, config);
    expect(nearCeiling.halfWidth).toBeCloseTo(18);
    expect(nearCeiling.halfDepth).toBeCloseTo(8);
    expect(isArenaPointInsideBounds(17.5, 23.5, 7.5, 1, config)).toBe(true);
  });
});