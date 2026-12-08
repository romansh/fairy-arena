import { getSafeLocalStorage } from '../utils/safeStorage.js';
import { DEV_TOOLS } from '../buildFlags.js';
import { assetUrl } from '../utils/assetUrl.js';

const STORAGE_KEY = 'fairy-arena-runtime-tuning';
const FILE_URL = assetUrl('game-tuning.json');
const SAVE_URL = assetUrl('__runtime-tuning'); // dev-server endpoint (vite.config.js)
const STORAGE_SCHEMA_VERSION = 2;
const EMBEDDED_RUNTIME_TUNING_KEY = '__FAIRY_ARENA_RUNTIME_TUNING__';
export const FIXED_TEAM_COUNT = 2;
let cachedFileRuntimeTuning = null;

export const DEFAULT_RUNTIME_TUNING = Object.freeze({
  cloudAggression: 0.75,
  cloudCaptureDiameter: 3.2,
  cloudSpeedPercent: 50,
  fanLift: 1.45,
  playerFlightSpeed: 1.0,
  botFlightSpeed: 1.0,
  pointBlankPushRadii: 10,
  shotPower: 5,
  freezeDuration: 0.5,
  crystalSpeedMul: 1.5,
  crystalDuration: 5.0,
  teamCount: FIXED_TEAM_COUNT,
  initialTeamSize: 3,
  capturedBotsForRespawn: 3,
  masterVolume: 1,
  shootAudioStyle: 'classic',
});

export function getFileRuntimeTuningDefaults() {
  return normalizeRuntimeTuning(cachedFileRuntimeTuning ?? DEFAULT_RUNTIME_TUNING);
}

export function getBotCountForTeamSize(teamSize) {
  return Math.max(1, Math.round(teamSize) * FIXED_TEAM_COUNT - 1);
}

export function getBotCountForTeamCount(teamCount) {
  return getBotCountForTeamSize(teamCount);
}

function clampValue(value, min, max, fallback) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function normalizeRuntimeTuning(value = {}) {
  const sourceTeamSize = Number.isFinite(value.initialTeamSize)
    ? value.initialTeamSize
    : (Number.isFinite(value.teamSize)
      ? value.teamSize
      : (Number.isFinite(value.botCount)
        ? Math.round((value.botCount + 1) / FIXED_TEAM_COUNT)
        : DEFAULT_RUNTIME_TUNING.initialTeamSize));
  const shootAudioStyle = value.shootAudioStyle === 'flak' ? 'flak' : DEFAULT_RUNTIME_TUNING.shootAudioStyle;

  return {
    cloudAggression: clampValue(value.cloudAggression, 0.2, 0.95, DEFAULT_RUNTIME_TUNING.cloudAggression),
    cloudCaptureDiameter: clampValue(value.cloudCaptureDiameter, 0.8, 4.4, DEFAULT_RUNTIME_TUNING.cloudCaptureDiameter),
    cloudSpeedPercent: clampValue(value.cloudSpeedPercent, 10, 100, DEFAULT_RUNTIME_TUNING.cloudSpeedPercent),
    fanLift: clampValue(value.fanLift, 0.4, 8.0, DEFAULT_RUNTIME_TUNING.fanLift),
    playerFlightSpeed: clampValue(value.playerFlightSpeed, 0.6, 2.2, DEFAULT_RUNTIME_TUNING.playerFlightSpeed),
    botFlightSpeed: clampValue(value.botFlightSpeed, 0.6, 2.2, DEFAULT_RUNTIME_TUNING.botFlightSpeed),
    pointBlankPushRadii: clampValue(value.pointBlankPushRadii, 0, 50, DEFAULT_RUNTIME_TUNING.pointBlankPushRadii),
    shotPower: clampValue(value.shotPower, 1, 40, DEFAULT_RUNTIME_TUNING.shotPower),
    freezeDuration: clampValue(value.freezeDuration, 0.2, 3.0, DEFAULT_RUNTIME_TUNING.freezeDuration),
    crystalSpeedMul: clampValue(value.crystalSpeedMul, 1.0, 3.0, DEFAULT_RUNTIME_TUNING.crystalSpeedMul),
    crystalDuration: clampValue(value.crystalDuration, 1.0, 15.0, DEFAULT_RUNTIME_TUNING.crystalDuration),
    teamCount: FIXED_TEAM_COUNT,
    initialTeamSize: clampValue(Math.round(sourceTeamSize), 1, 10, DEFAULT_RUNTIME_TUNING.initialTeamSize),
    capturedBotsForRespawn: clampValue(
      Math.round(value.capturedBotsForRespawn ?? DEFAULT_RUNTIME_TUNING.capturedBotsForRespawn),
      1,
      10,
      DEFAULT_RUNTIME_TUNING.capturedBotsForRespawn,
    ),
    masterVolume: clampValue(value.masterVolume, 0, 2, DEFAULT_RUNTIME_TUNING.masterVolume),
    shootAudioStyle,
  };
}

function safeParse(json) {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function readStoredRuntimeTuningSource(storage = getSafeLocalStorage()) {
  if (!storage?.getItem) return null;
  const raw = safeParse(storage.getItem(STORAGE_KEY) || 'null');
  if (!raw) return null;
  if (raw?.version === STORAGE_SCHEMA_VERSION && raw?.mode === 'patch' && raw.values && typeof raw.values === 'object') {
    return raw.values;
  }
  return raw;
}

function readEmbeddedRuntimeTuning() {
  const value = globalThis?.[EMBEDDED_RUNTIME_TUNING_KEY];
  if (!value || typeof value !== 'object') return null;
  return normalizeRuntimeTuning(value);
}

function buildRuntimeTuningStoragePatch(value, baseValue = cachedFileRuntimeTuning ?? DEFAULT_RUNTIME_TUNING) {
  const normalized = normalizeRuntimeTuning(value);
  const normalizedBase = normalizeRuntimeTuning(baseValue);
  const patch = {};

  for (const key of Object.keys(DEFAULT_RUNTIME_TUNING)) {
    if (normalized[key] !== normalizedBase[key]) {
      patch[key] = normalized[key];
    }
  }

  return patch;
}

function writeStoredRuntimeTuning(value, storage = getSafeLocalStorage(), baseValue = cachedFileRuntimeTuning ?? DEFAULT_RUNTIME_TUNING) {
  if (!DEV_TOOLS) return; // stored tuning is a developer override: the portal build keeps none
  if (!storage?.setItem) return;
  const patch = buildRuntimeTuningStoragePatch(value, baseValue);
  if (Object.keys(patch).length === 0) {
    storage.removeItem?.(STORAGE_KEY);
    return;
  }
  storage.setItem(STORAGE_KEY, JSON.stringify({
    version: STORAGE_SCHEMA_VERSION,
    mode: 'patch',
    values: patch,
  }));
}

export async function loadRuntimeTuning({ preferFile = false, allowStoredOverrides = true } = {}) {
  const storedSource = DEV_TOOLS ? readStoredRuntimeTuningSource() : null;

  const embeddedData = readEmbeddedRuntimeTuning();
  if (embeddedData) {
    cachedFileRuntimeTuning = embeddedData;
    const merged = normalizeRuntimeTuning((allowStoredOverrides && storedSource)
      ? { ...embeddedData, ...storedSource }
      : embeddedData);
    writeStoredRuntimeTuning(merged);
    return merged;
  }

  if (preferFile) {
    try {
      const response = await fetch(`${FILE_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (response.ok) {
        const fileData = normalizeRuntimeTuning(await response.json());
        cachedFileRuntimeTuning = fileData;
        const merged = normalizeRuntimeTuning((allowStoredOverrides && storedSource)
          ? { ...fileData, ...storedSource }
          : fileData);
        writeStoredRuntimeTuning(merged);
        return merged;
      }
    } catch {
      // fall back to local storage below
    }
  }

  if (allowStoredOverrides && storedSource) {
    return normalizeRuntimeTuning(storedSource);
  }

  const fallback = normalizeRuntimeTuning(DEFAULT_RUNTIME_TUNING);
  if (preferFile) {
    cachedFileRuntimeTuning = fallback;
  }
  return fallback;
}

export async function saveRuntimeTuning(value) {
  const normalized = normalizeRuntimeTuning(value);
  if (!DEV_TOOLS) return normalized;
  writeStoredRuntimeTuning(normalized);

  const isDev = typeof import.meta !== 'undefined' && import.meta?.env?.DEV === true;
  if (!isDev) {
    return normalized;
  }

  try {
    await fetch(SAVE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(normalized),
    });
    cachedFileRuntimeTuning = normalized;
    writeStoredRuntimeTuning(normalized);
  } catch {
    // localStorage fallback already persisted the tuning for static builds
  }

  return normalized;
}