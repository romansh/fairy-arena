import { describe, it, expect, vi } from 'vitest';
import {
  createSettings,
  sanitizeSettings,
  sensitivityFromSlider,
  sensitivityToSlider,
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  LEGACY_VOLUME_STORAGE_KEY,
  SENSITIVITY_MIN,
  SENSITIVITY_MAX,
} from '../src/core/Settings.js';

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); return true; },
    removeItem: (key) => { store.delete(key); return true; },
  };
}

function settingsOn(storage) {
  return createSettings({ getStorage: () => storage });
}

describe('sanitizeSettings', () => {
  it('fills missing fields from the defaults', () => {
    expect(sanitizeSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(['x'])).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings('text')).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps numbers into range', () => {
    expect(sanitizeSettings({ volume: 7, sensitivity: 99 })).toMatchObject({ volume: 1, sensitivity: SENSITIVITY_MAX });
    expect(sanitizeSettings({ volume: -3, sensitivity: -1 })).toMatchObject({ volume: 0, sensitivity: SENSITIVITY_MIN });
  });

  it('ignores values of the wrong type', () => {
    const clean = sanitizeSettings({ soundOn: 'maybe', musicOn: {}, volume: 'loud', sensitivity: NaN });
    expect(clean).toEqual(DEFAULT_SETTINGS);
    // true / false are accepted as strings (hand-edited storage) and nothing else
    expect(sanitizeSettings({ soundOn: 'false', musicOn: 'true' })).toMatchObject({ soundOn: false, musicOn: true });
    // a boolean is not a number, null is not zero
    expect(sanitizeSettings({ volume: true, sensitivity: null }).volume).toBe(1);
    expect(sanitizeSettings({ volume: null }).volume).toBe(1);
    expect(sanitizeSettings({ volume: '' }).volume).toBe(1);
  });

  it('keeps what is valid next to what is not', () => {
    expect(sanitizeSettings({ soundOn: false, volume: 'x' }, { ...DEFAULT_SETTINGS, volume: 0.4 }))
      .toEqual({ soundOn: false, musicOn: true, volume: 0.4, sensitivity: 1 });
  });
});

describe('settings store', () => {
  it('starts from the defaults when nothing is stored', () => {
    const settings = settingsOn(memoryStorage());
    expect(settings.getAll()).toEqual(DEFAULT_SETTINGS);
    expect(settings.get('musicOn')).toBe(true);
  });

  it('saves every change as one JSON value and reads it back', () => {
    const storage = memoryStorage();
    const settings = settingsOn(storage);

    expect(settings.set({ soundOn: false, volume: 0.35, sensitivity: 1.6 })).toBe(true);

    expect(JSON.parse(storage.store.get(SETTINGS_STORAGE_KEY))).toMatchObject({ soundOn: false, musicOn: true, volume: 0.35, sensitivity: 1.6 });
    expect(settingsOn(storage).getAll()).toEqual({ soundOn: false, musicOn: true, volume: 0.35, sensitivity: 1.6 });
  });

  it('validates and clamps what is set', () => {
    const settings = settingsOn(memoryStorage());
    settings.set({ volume: 5, sensitivity: 0, musicOn: 'nonsense' });
    expect(settings.getAll()).toEqual({ soundOn: true, musicOn: true, volume: 1, sensitivity: SENSITIVITY_MIN });
  });

  it('survives corrupt JSON and wrong shapes in storage', () => {
    for (const raw of ['{not json', '', 'null', '42', '"text"', '[1,2]', '{"volume":"x"}']) {
      const settings = settingsOn(memoryStorage({ [SETTINGS_STORAGE_KEY]: raw }));
      expect(settings.getAll()).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('fills keys that are missing from an older stored value and clamps stray ones', () => {
    const settings = settingsOn(memoryStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ musicOn: false, volume: 9 }) }));
    expect(settings.getAll()).toEqual({ soundOn: true, musicOn: false, volume: 1, sensitivity: 1 });
  });

  it('notifies listeners with the new values and the keys that changed, but not for a no-op', () => {
    const settings = settingsOn(memoryStorage());
    const listener = vi.fn();
    const off = settings.subscribe(listener);

    settings.set({ musicOn: false });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ musicOn: false }), ['musicOn']);

    settings.set({ musicOn: false }); // same value
    settings.set({});
    expect(listener).toHaveBeenCalledTimes(1);

    off();
    settings.set({ musicOn: true });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('a throwing listener does not stop the others or the change', () => {
    const settings = settingsOn(memoryStorage());
    const second = vi.fn();
    settings.subscribe(() => { throw new Error('boom'); });
    settings.subscribe(second);
    expect(() => settings.set({ soundOn: false })).not.toThrow();
    expect(second).toHaveBeenCalled();
    expect(settings.get('soundOn')).toBe(false);
  });

  it('reset goes back to the defaults and saves them', () => {
    const storage = memoryStorage();
    const settings = settingsOn(storage);
    settings.set({ soundOn: false, volume: 0.2 });
    settings.reset();
    expect(settings.getAll()).toEqual(DEFAULT_SETTINGS);
    expect(JSON.parse(storage.store.get(SETTINGS_STORAGE_KEY))).toMatchObject(DEFAULT_SETTINGS);
  });

  it('getAll returns a copy', () => {
    const settings = settingsOn(memoryStorage());
    settings.getAll().volume = 0;
    expect(settings.get('volume')).toBe(1);
  });
});

describe('settings store with unusable storage', () => {
  it('works for the session when there is no storage at all', () => {
    const settings = createSettings({ getStorage: () => null });
    settings.set({ soundOn: false });
    expect(settings.get('soundOn')).toBe(false);
  });

  it('works when every storage call throws', () => {
    const boom = () => { throw new Error('SecurityError'); };
    const throwing = { getItem: boom, setItem: boom, removeItem: boom };
    const settings = createSettings({ getStorage: () => throwing });
    expect(settings.getAll()).toEqual(DEFAULT_SETTINGS);
    expect(() => settings.set({ volume: 0.5 })).not.toThrow();
    expect(settings.get('volume')).toBe(0.5);
  });

  it('works when looking the storage up throws', () => {
    const settings = createSettings({ getStorage: () => { throw new Error('blocked'); } });
    expect(() => settings.set({ musicOn: false })).not.toThrow();
    expect(settings.get('musicOn')).toBe(false);
  });

  it('works when a write is refused (quota)', () => {
    const storage = memoryStorage();
    storage.setItem = () => false;
    const settings = settingsOn(storage);
    settings.set({ volume: 0.1 });
    expect(settings.get('volume')).toBe(0.1);
  });
});

describe('migration of the old master volume', () => {
  it('takes the old value (0..2) into volume, clamped to 0..1, saves it and removes the old key', () => {
    const storage = memoryStorage({ [LEGACY_VOLUME_STORAGE_KEY]: '1.7' });
    const settings = settingsOn(storage);
    expect(settings.get('volume')).toBe(1);
    expect(storage.store.has(LEGACY_VOLUME_STORAGE_KEY)).toBe(false);
    expect(JSON.parse(storage.store.get(SETTINGS_STORAGE_KEY)).volume).toBe(1);

    const quiet = settingsOn(memoryStorage({ [LEGACY_VOLUME_STORAGE_KEY]: '0.35' }));
    expect(quiet.get('volume')).toBe(0.35);
  });

  it('keeps a stored zero (a muted game) as zero, not as the default', () => {
    expect(settingsOn(memoryStorage({ [LEGACY_VOLUME_STORAGE_KEY]: '0' })).get('volume')).toBe(0);
  });

  it('ignores a garbage old value and does not overwrite settings that exist', () => {
    expect(settingsOn(memoryStorage({ [LEGACY_VOLUME_STORAGE_KEY]: 'loud' })).get('volume')).toBe(1);
    const storage = memoryStorage({
      [SETTINGS_STORAGE_KEY]: JSON.stringify({ volume: 0.6 }),
      [LEGACY_VOLUME_STORAGE_KEY]: '0.1',
    });
    expect(settingsOn(storage).get('volume')).toBe(0.6);
  });
});

describe('sensitivity slider mapping', () => {
  it('puts the default exactly in the middle', () => {
    expect(sensitivityFromSlider(0.5)).toBeCloseTo(1, 10);
    expect(sensitivityToSlider(1)).toBeCloseTo(0.5, 10);
  });

  it('spans the whole range and round-trips', () => {
    expect(sensitivityFromSlider(0)).toBeCloseTo(SENSITIVITY_MIN, 10);
    expect(sensitivityFromSlider(1)).toBeCloseTo(SENSITIVITY_MAX, 10);
    for (const value of [0.4, 0.7, 1, 1.5, 2.5]) {
      expect(sensitivityFromSlider(sensitivityToSlider(value))).toBeCloseTo(value, 10);
    }
  });

  it('clamps out-of-range input', () => {
    expect(sensitivityFromSlider(-4)).toBeCloseTo(SENSITIVITY_MIN, 10);
    expect(sensitivityFromSlider(9)).toBeCloseTo(SENSITIVITY_MAX, 10);
    expect(sensitivityToSlider(100)).toBeCloseTo(1, 10);
  });
});
