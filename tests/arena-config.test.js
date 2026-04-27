import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_ARENA_CONFIG,
  createArenaMapPayload,
  formatArenaMapTimestamp,
  getArenaMapFilename,
  loadArenaConfig,
  normalizeArenaConfig,
} from '../src/core/ArenaConfig.js';

describe('ArenaConfig normalization', () => {
  it('returns defaults for empty input', () => {
    const result = normalizeArenaConfig({});
    expect(result).toEqual(DEFAULT_ARENA_CONFIG);
  });

  it('clamps geometry and offsets to supported ranges', () => {
    const result = normalizeArenaConfig({
      shape: 'unknown-shape',
      width: 999,
      depth: 4,
      height: 3,
      wallTexture: 'bad',
      ceilingTexture: 'bad',
      ceilingNeonEnabled: 'unknown',
      dividerNeonEnabled: null,
      glassTreeHeight: 999,
      trailLengthMeters: 999,
      visualOffset: { x: 120, y: -55, z: -120 },
      collisionOffset: { x: -120, y: 55, z: 120 },
      staticObjects: [{ x: 999, y: -999, z: 999, scaleX: 0.01, scaleY: 100, scaleZ: 0.01 }],
    });

    expect(result.shape).toBe('spherical');
    expect(result.width).toBe(220);
    expect(result.depth).toBe(12);
    expect(result.height).toBe(8);
    expect(result.roundingStartHeight).toBe(8);
    expect(result.wallTexture).toBe('glass-grid');
    expect(result.ceilingTexture).toBe('ion-mesh');
    expect(result.ceilingNeonEnabled).toBe(true);
    expect(result.dividerNeonEnabled).toBe(true);
    expect(result.glassTreeHeight).toBe(220);
    expect(result.trailLengthMeters).toBe(30);
    expect(result.visualOffset).toEqual({ x: 80, y: -40, z: -80 });
    expect(result.collisionOffset).toEqual({ x: 80, y: -40, z: -80 });
    expect(result.staticObjects).toEqual([]);
  });

  it('keeps realistic texture presets instead of dropping back to defaults', () => {
    const result = normalizeArenaConfig({
      wallTexture: 'cement',
      ceilingTexture: 'brick',
    });

    expect(result.wallTexture).toBe('cement');
    expect(result.ceilingTexture).toBe('brick');
  });

  it('clamps and rounds roundCount within supported limits', () => {
    expect(normalizeArenaConfig({ roundCount: -9 }).roundCount).toBe(1);
    expect(normalizeArenaConfig({ roundCount: 7.6 }).roundCount).toBe(8);
    expect(normalizeArenaConfig({ roundCount: 999 }).roundCount).toBe(20);
  });

  it('normalizes neon toggles and keeps explicit off values', () => {
    const toggledOff = normalizeArenaConfig({
      ceilingNeonEnabled: false,
      dividerNeonEnabled: 0,
    });
    expect(toggledOff.ceilingNeonEnabled).toBe(false);
    expect(toggledOff.dividerNeonEnabled).toBe(false);

    const toggledOn = normalizeArenaConfig({
      ceilingNeonEnabled: 'true',
      dividerNeonEnabled: 1,
    });
    expect(toggledOn.ceilingNeonEnabled).toBe(true);
    expect(toggledOn.dividerNeonEnabled).toBe(true);
  });

  it('keeps collision and visual shell offsets aligned', () => {
    const result = normalizeArenaConfig({
      visualOffset: { x: 12, y: -3, z: 7 },
      collisionOffset: { x: -45, y: 20, z: 30 },
    });

    expect(result.visualOffset).toEqual({ x: 12, y: -3, z: 7 });
    expect(result.collisionOffset).toEqual({ x: 12, y: -3, z: 7 });
  });

  it('drops legacy static objects while preserving editable arena fields', () => {
    const result = normalizeArenaConfig({
      shape: 'rectangular',
      width: 88,
      depth: 52,
      height: 29,
      wallTexture: 'neon-grid',
      ceilingTexture: 'tiles',
      staticObjects: [{ id: 'old', type: 'pillar', x: 1, y: 2, z: 3 }],
    });

    expect(result.shape).toBe('rectangular');
    expect(result.width).toBe(88);
    expect(result.wallTexture).toBe('neon-grid');
    expect(result.ceilingTexture).toBe('tiles');
    expect(result.staticObjects).toEqual([]);
  });

  it('builds timestamped filenames from normalized names', () => {
    const date = new Date('2026-04-18T08:09:10Z');
    expect(formatArenaMapTimestamp(date)).toBe('20260418-080910');
    expect(getArenaMapFilename({ name: ' My Fancy Arena ' }, date)).toBe('my-fancy-arena-20260418-080910.json');
  });

  it('serializes payloads with save timestamps', () => {
    const payload = createArenaMapPayload({ name: 'debug shell' });
    expect(payload.name).toBe('debug-shell');
    expect(typeof payload.savedAt).toBe('string');
    expect(new Date(payload.savedAt).toString()).not.toBe('Invalid Date');
  });

  it('merges stored user arena overrides over the build-time arena file', async () => {
    const originalFetch = globalThis.fetch;
    const originalStorage = globalThis.localStorage;
    const storage = {
      _store: new Map([[
        'fairy-arena-editor-map',
        JSON.stringify({ version: 2, mode: 'patch', values: { width: 88, wallTexture: 'cement' } }),
      ]]),
      getItem(key) { return this._store.has(key) ? this._store.get(key) : null; },
      setItem(key, value) { this._store.set(key, value); },
      removeItem(key) { this._store.delete(key); },
    };

    globalThis.localStorage = storage;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ width: 64, height: 31, wallTexture: 'brick' }),
    }));

    try {
      const result = await loadArenaConfig({ preferFile: true });
      expect(result.width).toBe(88);
      expect(result.height).toBe(31);
      expect(result.wallTexture).toBe('cement');
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.localStorage = originalStorage;
    }
  });
});