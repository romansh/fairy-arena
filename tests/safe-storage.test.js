import { afterEach, describe, expect, it } from 'vitest';
import {
  getSafeLocalStorage,
  readStorageItem,
  removeStorageItem,
  writeStorageItem,
} from '../src/utils/safeStorage.js';

const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function setLocalStorage(descriptor) {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, ...descriptor });
}

function createMemoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

afterEach(() => {
  if (originalDescriptor) {
    Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
  } else {
    delete globalThis.localStorage;
  }
});

describe('safeStorage', () => {
  it('reads and writes through to a working localStorage', () => {
    setLocalStorage({ value: createMemoryStorage() });
    expect(writeStorageItem('k', 'v')).toBe(true);
    expect(readStorageItem('k')).toBe('v');
    expect(getSafeLocalStorage().getItem('k')).toBe('v');
    expect(removeStorageItem('k')).toBe(true);
    expect(readStorageItem('k')).toBeNull();
  });

  it('returns null when reading the localStorage global throws (blocked third-party iframe)', () => {
    setLocalStorage({
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
    expect(getSafeLocalStorage()).toBeNull();
    expect(readStorageItem('k')).toBeNull();
    expect(writeStorageItem('k', 'v')).toBe(false);
    expect(removeStorageItem('k')).toBe(false);
  });

  it('returns null when there is no localStorage at all', () => {
    setLocalStorage({ value: undefined });
    expect(getSafeLocalStorage()).toBeNull();
    expect(readStorageItem('k')).toBeNull();
  });

  it('swallows errors thrown by getItem, setItem and removeItem', () => {
    setLocalStorage({
      value: {
        getItem() { throw new Error('denied'); },
        setItem() { throw new DOMException('full', 'QuotaExceededError'); },
        removeItem() { throw new Error('denied'); },
      },
    });
    const storage = getSafeLocalStorage();
    expect(storage).not.toBeNull();
    expect(storage.getItem('k')).toBeNull();
    expect(storage.setItem('k', 'v')).toBe(false);
    expect(storage.removeItem('k')).toBe(false);
  });

  it('tolerates a storage object without the expected methods', () => {
    setLocalStorage({ value: {} });
    const storage = getSafeLocalStorage();
    expect(storage.getItem('k')).toBeNull();
    expect(storage.setItem('k', 'v')).toBe(false);
    expect(storage.removeItem('k')).toBe(false);
  });

  it('keeps the boot-path config loaders working when storage is blocked', async () => {
    const { loadArenaConfigFromStorage, saveArenaConfigToStorage } = await import('../src/core/ArenaConfig.js');
    const { loadRuntimeTuning } = await import('../src/core/RuntimeTuning.js');
    setLocalStorage({
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
    expect(() => loadArenaConfigFromStorage()).not.toThrow();
    expect(() => saveArenaConfigToStorage({})).not.toThrow();
    await expect(loadRuntimeTuning({ preferFile: false, allowStoredOverrides: true })).resolves.toBeTruthy();
  });

  it('picks up a storage object swapped in after start-up', () => {
    setLocalStorage({ value: undefined });
    expect(readStorageItem('k')).toBeNull();
    const memory = createMemoryStorage();
    memory.setItem('k', 'later');
    setLocalStorage({ value: memory });
    expect(readStorageItem('k')).toBe('later');
  });
});
