import { getSafeLocalStorage } from '../utils/safeStorage.js';
import { DEV_TOOLS } from '../buildFlags.js';
import { assetUrl } from '../utils/assetUrl.js';

const STORAGE_KEY = 'fairy-arena-editor-map';
const FILE_URL = assetUrl('arena-config.json');
const SAVE_URL = assetUrl('__arena-config'); // dev-server endpoint (vite.config.js)
const STORAGE_SCHEMA_VERSION = 2;
const EMBEDDED_ARENA_CONFIG_KEY = '__FAIRY_ARENA_ARENA_CONFIG__';
let cachedFileArenaConfig = null;

export const ARENA_SHAPES = Object.freeze(['spherical', 'cylindrical', 'rectangular']);
export const ARENA_TEXTURE_PRESETS = Object.freeze(['sky-panels', 'ion-mesh', 'neon-grid', 'glass-grid', 'hex-grid', 'concrete', 'warning-stripes', 'brick', 'cement', 'tiles']);
export const GLASS_TREE_HEIGHT_MIN = 2;
export const GLASS_TREE_HEIGHT_MAX = 220;
export const TRAIL_LENGTH_MIN = 3;
export const TRAIL_LENGTH_MAX = 30;
export const ROUND_COUNT_MIN = 1;
export const ROUND_COUNT_MAX = 20;

export const DEFAULT_ARENA_CONFIG = Object.freeze({
  version: 2,
  name: 'arena',
  shape: 'spherical',
  width: 62.5,
  depth: 62.5,
  height: 25,
  roundingStartHeight: 24.5,
  wallTexture: 'glass-grid',
  ceilingTexture: 'ion-mesh',
  ceilingNeonEnabled: true,
  dividerNeonEnabled: true,
  glassTreeHeight: 15,
  trailLengthMeters: 10,
  roundCount: 10,
  glassColumnHeightFifths: 3,
  visualOffset: Object.freeze({ x: 0, y: 0, z: 0 }),
  collisionOffset: Object.freeze({ x: 0, y: 0, z: 0 }),
  staticObjects: Object.freeze([]),
});

export function getFileArenaConfigDefaults() {
  return normalizeArenaConfig(cachedFileArenaConfig ?? DEFAULT_ARENA_CONFIG);
}

function clampValue(value, min, max, fallback) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function slugifyName(value) {
  const normalized = String(value ?? '').trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || DEFAULT_ARENA_CONFIG.name;
}

function normalizeOffset(value, fallback) {
  return {
    x: clampValue(value?.x, -80, 80, fallback.x),
    y: clampValue(value?.y, -40, 40, fallback.y),
    z: clampValue(value?.z, -80, 80, fallback.z),
  };
}

function cloneOffset(value) {
  return {
    x: value.x,
    y: value.y,
    z: value.z,
  };
}

function normalizeToggle(value, fallback = true) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value !== 0;
  return fallback;
}

function pickLegacyGeometryFields(value = {}) {
  return {
    shape: value.shape,
    width: value.width,
    depth: value.depth,
    height: value.height,
    wallTexture: value.wallTexture,
    ceilingTexture: value.ceilingTexture,
    ceilingNeonEnabled: value.ceilingNeonEnabled,
    dividerNeonEnabled: value.dividerNeonEnabled,
    glassTreeHeight: value.glassTreeHeight,
    trailLengthMeters: value.trailLengthMeters,
    roundCount: value.roundCount,
    treeHeightFifths: value.treeHeightFifths,
    glassColumnHeightFifths: value.glassColumnHeightFifths,
  };
}

function deriveGlassTreeHeight(value, height) {
  if (Number.isFinite(value.glassTreeHeight)) {
    return clampValue(value.glassTreeHeight, GLASS_TREE_HEIGHT_MIN, GLASS_TREE_HEIGHT_MAX, DEFAULT_ARENA_CONFIG.glassTreeHeight);
  }

  const legacyFifths = Number.isFinite(value.treeHeightFifths)
    ? Math.round(value.treeHeightFifths)
    : (Number.isFinite(value.glassColumnHeightFifths)
      ? Math.round(value.glassColumnHeightFifths)
      : null);

  if (Number.isFinite(legacyFifths)) {
    return clampValue(height * (legacyFifths / 5), GLASS_TREE_HEIGHT_MIN, GLASS_TREE_HEIGHT_MAX, DEFAULT_ARENA_CONFIG.glassTreeHeight);
  }

  return clampValue(DEFAULT_ARENA_CONFIG.glassTreeHeight, GLASS_TREE_HEIGHT_MIN, GLASS_TREE_HEIGHT_MAX, DEFAULT_ARENA_CONFIG.glassTreeHeight);
}

export function normalizeArenaConfig(value = {}) {
  const shape = ARENA_SHAPES.includes(value.shape) ? value.shape : DEFAULT_ARENA_CONFIG.shape;
  const width = clampValue(value.width, 12, 220, DEFAULT_ARENA_CONFIG.width);
  const depth = clampValue(value.depth, 12, 220, DEFAULT_ARENA_CONFIG.depth);
  const height = clampValue(value.height, 8, 120, DEFAULT_ARENA_CONFIG.height);
  const roundingStartHeight = clampValue(
    value.roundingStartHeight,
    1,
    height,
    Math.min(DEFAULT_ARENA_CONFIG.roundingStartHeight, height),
  );
  const glassTreeHeight = deriveGlassTreeHeight(value, height);
  const trailLengthMeters = clampValue(value.trailLengthMeters, TRAIL_LENGTH_MIN, TRAIL_LENGTH_MAX, DEFAULT_ARENA_CONFIG.trailLengthMeters);
  const roundCount = clampValue(
    Math.round(value.roundCount ?? DEFAULT_ARENA_CONFIG.roundCount),
    ROUND_COUNT_MIN,
    ROUND_COUNT_MAX,
    DEFAULT_ARENA_CONFIG.roundCount,
  );
  const sharedOffset = value.visualOffset != null
    ? normalizeOffset(value.visualOffset, DEFAULT_ARENA_CONFIG.visualOffset)
    : normalizeOffset(value.collisionOffset, DEFAULT_ARENA_CONFIG.collisionOffset);

  return {
    version: DEFAULT_ARENA_CONFIG.version,
    name: slugifyName(value.name),
    shape,
    width,
    depth,
    height,
    roundingStartHeight,
    wallTexture: ARENA_TEXTURE_PRESETS.includes(value.wallTexture) ? value.wallTexture : DEFAULT_ARENA_CONFIG.wallTexture,
    ceilingTexture: ARENA_TEXTURE_PRESETS.includes(value.ceilingTexture) ? value.ceilingTexture : DEFAULT_ARENA_CONFIG.ceilingTexture,
    ceilingNeonEnabled: normalizeToggle(value.ceilingNeonEnabled, DEFAULT_ARENA_CONFIG.ceilingNeonEnabled),
    dividerNeonEnabled: normalizeToggle(value.dividerNeonEnabled, DEFAULT_ARENA_CONFIG.dividerNeonEnabled),
    glassTreeHeight,
    trailLengthMeters,
    roundCount,
    glassColumnHeightFifths: clampValue(value.glassColumnHeightFifths, 1, 5, DEFAULT_ARENA_CONFIG.glassColumnHeightFifths),
    visualOffset: cloneOffset(sharedOffset),
    collisionOffset: cloneOffset(sharedOffset),
    staticObjects: [],
  };
}

export function createArenaMapPayload(value = {}) {
  const normalized = normalizeArenaConfig(value);
  return {
    savedAt: new Date().toISOString(),
    ...normalized,
  };
}

export function formatArenaMapTimestamp(date = new Date()) {
  const year = `${date.getUTCFullYear()}`;
  const month = `${date.getUTCMonth() + 1}`.padStart(2, '0');
  const day = `${date.getUTCDate()}`.padStart(2, '0');
  const hours = `${date.getUTCHours()}`.padStart(2, '0');
  const minutes = `${date.getUTCMinutes()}`.padStart(2, '0');
  const seconds = `${date.getUTCSeconds()}`.padStart(2, '0');
  return `${year}${month}${day}-${hours}${minutes}${seconds}`;
}

export function getArenaMapFilename(value = {}, date = new Date()) {
  const normalized = normalizeArenaConfig(value);
  return `${normalized.name}-${formatArenaMapTimestamp(date)}.json`;
}

function safeParse(json) {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function readStoredArenaConfigSource(storage = getSafeLocalStorage()) {
  if (!DEV_TOOLS) return null; // the stored map is the arena editor's: the portal build keeps none
  if (!storage?.getItem) return null;
  const value = safeParse(storage.getItem(STORAGE_KEY) || 'null');
  if (!value) return null;
  if (value?.version === STORAGE_SCHEMA_VERSION && value?.mode === 'patch' && value.values && typeof value.values === 'object') {
    return value.values;
  }
  return value;
}

function readEmbeddedArenaConfig() {
  const value = globalThis?.[EMBEDDED_ARENA_CONFIG_KEY];
  if (!value || typeof value !== 'object') return null;
  return normalizeArenaConfig(value);
}

function buildArenaConfigStoragePatch(value, baseValue = cachedFileArenaConfig ?? DEFAULT_ARENA_CONFIG) {
  const normalized = normalizeArenaConfig(value);
  const normalizedBase = normalizeArenaConfig(baseValue);
  const patch = {};

  for (const key of Object.keys(DEFAULT_ARENA_CONFIG)) {
    const left = normalized[key];
    const right = normalizedBase[key];
    if (JSON.stringify(left) !== JSON.stringify(right)) {
      patch[key] = left;
    }
  }

  return patch;
}

export function loadArenaConfigFromStorage(storage = getSafeLocalStorage(), fallback = cachedFileArenaConfig ?? DEFAULT_ARENA_CONFIG) {
  const value = readStoredArenaConfigSource(storage);
  if (!value) return normalizeArenaConfig(fallback);
  if (value.version !== DEFAULT_ARENA_CONFIG.version) {
    return normalizeArenaConfig({
      ...fallback,
      ...pickLegacyGeometryFields(value),
    });
  }
  return normalizeArenaConfig({
    ...fallback,
    ...value,
  });
}

export function saveArenaConfigToStorage(value, storage = getSafeLocalStorage(), baseValue = cachedFileArenaConfig ?? DEFAULT_ARENA_CONFIG) {
  const normalized = normalizeArenaConfig(value);
  if (!DEV_TOOLS) return normalized;
  const patch = buildArenaConfigStoragePatch(normalized, baseValue);
  if (Object.keys(patch).length === 0) {
    storage?.removeItem?.(STORAGE_KEY);
    return normalized;
  }
  storage?.setItem?.(STORAGE_KEY, JSON.stringify({
    version: STORAGE_SCHEMA_VERSION,
    mode: 'patch',
    values: patch,
  }));
  return normalized;
}

export async function loadArenaConfig({ preferFile = false, allowStoredOverrides = true } = {}) {
  const storedSource = allowStoredOverrides ? readStoredArenaConfigSource() : null;

  const embeddedData = readEmbeddedArenaConfig();
  if (embeddedData) {
    cachedFileArenaConfig = embeddedData;
    const merged = normalizeArenaConfig(storedSource ? { ...embeddedData, ...storedSource } : embeddedData);
    saveArenaConfigToStorage(merged);
    return merged;
  }

  if (preferFile) {
    try {
      const response = await fetch(`${FILE_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (response.ok) {
        const fileData = normalizeArenaConfig(await response.json());
        cachedFileArenaConfig = fileData;
        const merged = normalizeArenaConfig(storedSource ? { ...fileData, ...storedSource } : fileData);
        saveArenaConfigToStorage(merged);
        return merged;
      }
    } catch {
      // fallback below
    }
  }

  const fallback = cachedFileArenaConfig ?? DEFAULT_ARENA_CONFIG;
  if (storedSource) {
    return normalizeArenaConfig({
      ...fallback,
      ...storedSource,
    });
  }
  if (preferFile) {
    cachedFileArenaConfig = normalizeArenaConfig(fallback);
  }
  return normalizeArenaConfig(fallback);
}

export async function saveArenaConfig(value) {
  const normalized = saveArenaConfigToStorage(value);
  if (!DEV_TOOLS) return normalized;
  try {
    await fetch(SAVE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(normalized),
    });
    cachedFileArenaConfig = normalized;
    saveArenaConfigToStorage(normalized);
  } catch {
    // localStorage save already applied
  }
  return normalized;
}