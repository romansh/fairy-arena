// Player settings: sound, music, volume and mouse sensitivity.
//
// One JSON value under `fairy-arena-settings`, kept in production builds as well. The store is
// plain data plus change listeners: it never touches audio or input itself, Game applies the
// values. Two more choices shown in the pause menu keep their own storage and are only read and
// set through Game: the mouse-capture preference (`fairy-arena-mouse-capture`) and the graphics
// quality preference.
//
// Storage may be missing or throw (private mode, blocked third-party storage, quota): every
// read and write here is guarded, and the settings then simply last for the session.

import { getSafeLocalStorage } from '../utils/safeStorage.js';

export const SETTINGS_STORAGE_KEY = 'fairy-arena-settings';
/** The master volume of earlier (dev-only) builds, 0..2. Migrated once into `volume`. */
export const LEGACY_VOLUME_STORAGE_KEY = 'fairy-arena-master-volume';

export const SENSITIVITY_MIN = 0.4;
export const SENSITIVITY_MAX = 2.5;

export const DEFAULT_SETTINGS = Object.freeze({
  soundOn: true,
  musicOn: true,
  volume: 1,
  sensitivity: 1,
});

const SETTINGS_VERSION = 1;

function clampNumber(value, min, max, fallback) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return fallback;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, numeric));
}

function asBoolean(value, fallback) {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 1) return true;
  if (value === 'false' || value === 0) return false;
  return fallback;
}

/**
 * Turns anything (a parsed JSON value, a partial patch, garbage) into a complete, valid settings
 * object. Fields that are missing or invalid come from `base`; numbers are clamped into range.
 */
export function sanitizeSettings(raw, base = DEFAULT_SETTINGS) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    soundOn: asBoolean(source.soundOn, base.soundOn),
    musicOn: asBoolean(source.musicOn, base.musicOn),
    volume: clampNumber(source.volume, 0, 1, base.volume),
    sensitivity: clampNumber(source.sensitivity, SENSITIVITY_MIN, SENSITIVITY_MAX, base.sensitivity),
  };
}

function sameSettings(a, b) {
  return a.soundOn === b.soundOn
    && a.musicOn === b.musicOn
    && a.volume === b.volume
    && a.sensitivity === b.sensitivity;
}

/**
 * @param {object} [options]
 * @param {() => ({ getItem, setItem, removeItem }|null)} [options.getStorage]  Defaults to the guarded localStorage.
 * @param {string} [options.storageKey]
 */
export function createSettings(options = {}) {
  const getStorage = typeof options.getStorage === 'function' ? options.getStorage : getSafeLocalStorage;
  const storageKey = options.storageKey ?? SETTINGS_STORAGE_KEY;
  const listeners = new Set();
  let current = { ...DEFAULT_SETTINGS };

  function storage() {
    try {
      return getStorage() ?? null;
    } catch {
      return null;
    }
  }

  function read(key) {
    try {
      return storage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  function write(key, value) {
    try {
      return storage()?.setItem(key, value) !== false;
    } catch {
      return false;
    }
  }

  function remove(key) {
    try {
      storage()?.removeItem?.(key);
    } catch {
      // nothing to clean up
    }
  }

  function persist() {
    write(storageKey, JSON.stringify({ v: SETTINGS_VERSION, ...current }));
  }

  /** Reads the stored settings (and migrates the old master volume once). Returns the current values. */
  function load() {
    const stored = read(storageKey);
    if (stored !== null) {
      try {
        current = sanitizeSettings(JSON.parse(stored));
      } catch {
        current = { ...DEFAULT_SETTINGS }; // corrupt JSON: start again from the defaults
      }
      return { ...current };
    }

    const legacy = read(LEGACY_VOLUME_STORAGE_KEY);
    current = { ...DEFAULT_SETTINGS };
    if (legacy !== null && legacy !== '') {
      // The old value ran 0..2 and only existed in dev builds; the new slider is 0..1.
      const volume = clampNumber(legacy, 0, 1, null);
      if (volume !== null) {
        current.volume = volume;
        persist();
        remove(LEGACY_VOLUME_STORAGE_KEY);
      }
    }
    return { ...current };
  }

  function emit(changedKeys) {
    const snapshot = { ...current };
    for (const listener of [...listeners]) {
      try {
        listener(snapshot, changedKeys);
      } catch {
        // one bad listener must not stop the others
      }
    }
  }

  function applyPatch(patch) {
    const next = sanitizeSettings(patch, current);
    if (sameSettings(next, current)) return false;
    const changedKeys = Object.keys(next).filter((key) => next[key] !== current[key]);
    current = next;
    persist();
    emit(changedKeys);
    return true;
  }

  load();

  return {
    /** A copy of every setting. */
    getAll: () => ({ ...current }),
    get: (key) => current[key],
    /** Merges a partial update (validated and clamped), saves it and tells the listeners. Returns true when something changed. */
    set: (patch) => applyPatch(patch),
    /** Back to the defaults, saved. */
    reset: () => applyPatch(DEFAULT_SETTINGS),
    /** listener(settings, changedKeys) after every change; returns an unsubscribe function. */
    subscribe(listener) {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Re-reads the storage (tests, another tab). Does not notify. */
    reload: load,
  };
}

// --- sensitivity slider mapping -------------------------------------------------------------
// 0.4 and 2.5 are reciprocal, so a logarithmic slider puts the default 1.0 exactly in the middle.

/** Slider position 0..1 -> multiplier. */
export function sensitivityFromSlider(position) {
  const t = clampNumber(position, 0, 1, 0.5);
  return SENSITIVITY_MIN * (SENSITIVITY_MAX / SENSITIVITY_MIN) ** t;
}

/** Multiplier -> slider position 0..1. */
export function sensitivityToSlider(multiplier) {
  const value = clampNumber(multiplier, SENSITIVITY_MIN, SENSITIVITY_MAX, 1);
  return Math.log(value / SENSITIVITY_MIN) / Math.log(SENSITIVITY_MAX / SENSITIVITY_MIN);
}
