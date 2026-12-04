// localStorage that never throws.
//
// Reading `window.localStorage` itself throws a SecurityError when storage is
// blocked (third-party iframe with blocked cookies, some private modes), and
// setItem can throw QuotaExceededError. Portal embeds hit both, so code on the
// boot path goes through this helper instead of touching localStorage directly.

function wrapStorage(storage) {
  return {
    getItem(key) {
      try {
        return typeof storage.getItem === 'function' ? storage.getItem(key) : null;
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        if (typeof storage.setItem !== 'function') return false;
        storage.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    },
    removeItem(key) {
      try {
        if (typeof storage.removeItem !== 'function') return false;
        storage.removeItem(key);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/**
 * Returns a localStorage wrapper whose getItem/setItem/removeItem never throw,
 * or null when storage is unavailable. The global is looked up on every call,
 * so a storage object swapped in later (tests, polyfills) is picked up.
 * @returns {{ getItem(key: string): string|null, setItem(key: string, value: string): boolean, removeItem(key: string): boolean }|null}
 */
export function getSafeLocalStorage() {
  let storage = null;
  try {
    storage = globalThis?.localStorage ?? null;
  } catch {
    return null;
  }
  if (!storage || (typeof storage !== 'object' && typeof storage !== 'function')) return null;
  return wrapStorage(storage);
}

export function readStorageItem(key) {
  return getSafeLocalStorage()?.getItem(key) ?? null;
}

export function writeStorageItem(key, value) {
  return getSafeLocalStorage()?.setItem(key, value) ?? false;
}

export function removeStorageItem(key) {
  return getSafeLocalStorage()?.removeItem(key) ?? false;
}
