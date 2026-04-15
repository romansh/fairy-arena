const STORAGE_KEY = 'fairy-arena-runtime-tuning';
const FILE_URL = '/game-tuning.json';
const SAVE_URL = '/__runtime-tuning';

export const DEFAULT_RUNTIME_TUNING = Object.freeze({
  cloudAggression: 0.82,
  cloudCaptureDiameter: 5.1,
  cloudSpeed: 3.5,
  fanLift: 1.45,
  freezeDuration: 1.0,
  crystalSpeedMul: 1.5,
  crystalDuration: 5.0,
  botCount: 9,
  capturedBotsForRespawn: 3,
});

function clampValue(value, min, max, fallback) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function normalizeRuntimeTuning(value = {}) {
  return {
    cloudAggression: clampValue(value.cloudAggression, 0.45, 1.4, DEFAULT_RUNTIME_TUNING.cloudAggression),
    cloudCaptureDiameter: clampValue(value.cloudCaptureDiameter, 3.2, 8.2, DEFAULT_RUNTIME_TUNING.cloudCaptureDiameter),
    cloudSpeed: clampValue(value.cloudSpeed, 1.0, 8.0, DEFAULT_RUNTIME_TUNING.cloudSpeed),
    fanLift: clampValue(value.fanLift, 0.6, 2.8, DEFAULT_RUNTIME_TUNING.fanLift),
    freezeDuration: clampValue(value.freezeDuration, 0.2, 3.0, DEFAULT_RUNTIME_TUNING.freezeDuration),
    crystalSpeedMul: clampValue(value.crystalSpeedMul, 1.0, 3.0, DEFAULT_RUNTIME_TUNING.crystalSpeedMul),
    crystalDuration: clampValue(value.crystalDuration, 1.0, 15.0, DEFAULT_RUNTIME_TUNING.crystalDuration),
    botCount: clampValue(Math.round(value.botCount ?? DEFAULT_RUNTIME_TUNING.botCount), 1, 20, DEFAULT_RUNTIME_TUNING.botCount),
    capturedBotsForRespawn: clampValue(
      Math.round(value.capturedBotsForRespawn ?? DEFAULT_RUNTIME_TUNING.capturedBotsForRespawn),
      1,
      10,
      DEFAULT_RUNTIME_TUNING.capturedBotsForRespawn,
    ),
  };
}

function safeParse(json) {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export async function loadRuntimeTuning() {
  try {
    const response = await fetch(`${FILE_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (response.ok) {
      const data = normalizeRuntimeTuning(await response.json());
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return data;
    }
  } catch {
    // fall back to local storage below
  }

  const stored = safeParse(localStorage.getItem(STORAGE_KEY) || 'null');
  return normalizeRuntimeTuning(stored || DEFAULT_RUNTIME_TUNING);
}

export async function saveRuntimeTuning(value) {
  const normalized = normalizeRuntimeTuning(value);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));

  try {
    await fetch(SAVE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(normalized),
    });
  } catch {
    // localStorage fallback already persisted the tuning for static builds
  }

  return normalized;
}