// Storage helpers shared by the platform facade and the analytics store.
// Everything here swallows storage errors: a browser with blocked, full or missing
// localStorage must never break the game.

/** The page's localStorage, or null when it is missing or access to it throws (privacy modes, sandboxed frames). */
export function getDefaultStorage() {
  try {
    const storage = globalThis.localStorage;
    if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') return storage;
  } catch {
    // access itself can throw (SecurityError)
  }
  return null;
}

/**
 * Wraps a localStorage-like object so getItem / setItem / removeItem never throw.
 * A value whose write fails is kept in memory for the rest of the session, so the game
 * still behaves as if it had been saved. With no primary storage it is memory only.
 */
export function createSafeStorage(primary = null) {
  const memory = new Map();
  return {
    getItem(key) {
      const k = String(key);
      try {
        const value = primary?.getItem?.(k);
        if (value !== null && value !== undefined) return value;
      } catch {
        // fall through to the in-memory copy
      }
      return memory.has(k) ? memory.get(k) : null;
    },
    setItem(key, value) {
      const k = String(key);
      const v = String(value);
      try {
        if (!primary || typeof primary.setItem !== 'function') throw new Error('no storage');
        primary.setItem(k, v);
        memory.delete(k);
      } catch {
        memory.set(k, v);
      }
    },
    removeItem(key) {
      const k = String(key);
      memory.delete(k);
      try {
        primary?.removeItem?.(k);
      } catch {
        // nothing to clean up
      }
    },
  };
}
