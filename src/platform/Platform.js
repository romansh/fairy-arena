// Platform facade. The game talks to this object only; it never sees the portal SDK.
//
// Contract: no method here throws or returns a rejecting promise, whatever the SDK does
// (missing, disabled, hanging, throwing, calling back twice or never). Without a usable
// SDK every call is a no-op and ads resolve as "unavailable".
//
// Lifecycle: createPlatform() -> await init() once at boot. Until init() settles the null
// adapter is in charge: gameplay / loading state is only remembered and replayed to the SDK
// the moment it is ready, storage uses the fallback, ads are unavailable.

import { ADS } from '../buildFlags.js';
import { CrazyGamesAdapter } from './CrazyGamesAdapter.js';
import { createNullAdapter } from './NullAdapter.js';
import { createSafeStorage, getDefaultStorage } from './storage.js';

export const DEFAULT_INIT_TIMEOUT_MS = 4000;
/** An ad that neither starts nor fails within this long after the request is given up. */
export const DEFAULT_AD_START_TIMEOUT_MS = 15000;
/** Upper bound for an ad that did start but never reports adFinished / adError. */
export const DEFAULT_AD_MAX_DURATION_MS = 120000;
export const DEFAULT_ADBLOCK_TIMEOUT_MS = 3000;

const DEVICE_TYPES = new Set(['desktop', 'tablet', 'mobile']);

/**
 * The SDK's answer when the portal shows no ads in this session ("for example during Basic Launch,
 * in Kids mode, or in offline mode"). It only comes back from an ad request: there is no call that
 * tells it beforehand.
 */
export const ADS_DISABLED_REASON = 'adsDisabled';

/** SDK ad errors are { code, message } with code adsDisabled | unfilled | adblock | adCooldown | other. */
function adReasonFromError(error) {
  const code = error?.code;
  return typeof code === 'string' && code ? code : 'other';
}

/** Resolves { status: 'ok' | 'error' | 'timeout' } and never rejects. The timer is always cleared. */
function settleWithTimeout(promise, ms) {
  return new Promise((resolve) => {
    let done = false;
    let timer = null;
    const finish = (outcome) => {
      if (done) return;
      done = true;
      if (timer !== null) globalThis.clearTimeout(timer);
      resolve(outcome);
    };
    timer = globalThis.setTimeout(() => finish({ status: 'timeout' }), ms);
    Promise.resolve(promise).then(
      (value) => finish({ status: 'ok', value }),
      (error) => finish({ status: 'error', error }),
    );
  });
}

/**
 * @param {object} [options]
 * @param {object} [options.sdk]               SDK object to use instead of window.CrazyGames.SDK (tests).
 * @param {Storage-like} [options.fallbackStorage]  Used when the SDK has no data module. Default: localStorage.
 * @param {number} [options.initTimeoutMs]
 * @param {number} [options.adStartTimeoutMs]
 * @param {number} [options.adMaxDurationMs]
 * @param {number} [options.adblockTimeoutMs]
 * @param {(where: string, error: unknown) => void} [options.onError]  Called with swallowed errors (debugging).
 */
export function createPlatform(options = {}) {
  const initTimeoutMs = options.initTimeoutMs ?? DEFAULT_INIT_TIMEOUT_MS;
  const adStartTimeoutMs = options.adStartTimeoutMs ?? DEFAULT_AD_START_TIMEOUT_MS;
  const adMaxDurationMs = options.adMaxDurationMs ?? DEFAULT_AD_MAX_DURATION_MS;
  const adblockTimeoutMs = options.adblockTimeoutMs ?? DEFAULT_ADBLOCK_TIMEOUT_MS;

  let adapter = null; // null until init() settles
  let info = { name: 'none', environment: 'none', reason: 'not-initialised' };
  let initPromise = null;

  // What the game asked for vs what was sent to the SDK (de-duplication).
  const wanted = { gameplay: false, loading: false };
  const sent = { gameplay: false, loading: false };

  let adActive = false; // an ad is actually on screen (adStarted seen)
  let activeAd = null; // the request in flight, if any

  const adListeners = new Set();
  const muteListeners = new Set();
  let lastMuted = false;

  const fallback = createSafeStorage(options.fallbackStorage ?? getDefaultStorage());

  function report(where, error) {
    try {
      options.onError?.(where, error);
    } catch {
      // the error hook itself must not throw either
    }
  }

  /** Runs fn and swallows whatever it throws. Returns fn's result or `fallbackValue`. */
  function safe(where, fn, fallbackValue) {
    try {
      return fn();
    } catch (error) {
      report(where, error);
      return fallbackValue;
    }
  }

  function readSdk() {
    return safe('readSdk', () => options.sdk ?? globalThis.window?.CrazyGames?.SDK ?? globalThis.CrazyGames?.SDK ?? null, null);
  }

  // --- gameplay / loading state -----------------------------------------------------------

  function flush() {
    if (!adapter) return; // init pending: remember, send later
    const wantGameplay = wanted.gameplay && !adActive; // an ad running implies gameplay stopped
    if (wantGameplay !== sent.gameplay) {
      sent.gameplay = wantGameplay;
      safe(wantGameplay ? 'gameplayStart' : 'gameplayStop', () => (wantGameplay ? adapter.gameplayStart() : adapter.gameplayStop()));
    }
    if (wanted.loading !== sent.loading) {
      sent.loading = wanted.loading;
      safe(wanted.loading ? 'loadingStart' : 'loadingStop', () => (wanted.loading ? adapter.loadingStart() : adapter.loadingStop()));
    }
  }

  function setWanted(key, value) {
    wanted[key] = value;
    flush();
  }

  // --- mute ---------------------------------------------------------------------------------

  function notify(listeners, payload, where) {
    for (const listener of [...listeners]) {
      safe(where, () => listener(payload));
    }
  }

  function onSettings(settings) {
    const muted = settings?.muteAudio === true;
    if (muted === lastMuted) return;
    lastMuted = muted;
    notify(muteListeners, muted, 'muteListener');
  }

  function isMuted() {
    return safe('isMuted', () => adapter?.getMuted() === true, false);
  }

  // --- init -----------------------------------------------------------------------------------

  function activate(nextAdapter, reason) {
    adapter = nextAdapter;
    info = { name: nextAdapter.name, environment: nextAdapter.environment, reason };
    safe('addSettingsListener', () => adapter.addSettingsListener(onSettings));
    // The portal may already be muted at boot: tell whoever subscribed early.
    onSettings({ muteAudio: isMuted() });
    flush();
    return { name: info.name, environment: info.environment };
  }

  async function runInit() {
    const sdk = readSdk();
    if (!sdk) return activate(createNullAdapter('none'), 'no-sdk');
    if (CrazyGamesAdapter.isDisabled(sdk)) return activate(createNullAdapter('disabled'), 'disabled');

    const candidate = new CrazyGamesAdapter(sdk);
    const outcome = await settleWithTimeout(candidate.init(), initTimeoutMs);
    if (outcome.status === 'timeout') return activate(createNullAdapter('none'), 'init-timeout');
    if (outcome.status === 'error') {
      report('init', outcome.error);
      return activate(createNullAdapter('none'), 'init-failed');
    }
    if (candidate.environment === 'disabled' || outcome.value?.environment === 'disabled') {
      return activate(createNullAdapter('disabled'), 'disabled');
    }
    return activate(candidate, 'ok');
  }

  /** Resolves { name: 'crazygames' | 'none', environment }. Idempotent: every call returns the same promise. */
  function init() {
    if (!initPromise) {
      initPromise = runInit().catch((error) => {
        report('init', error);
        return activate(createNullAdapter('none'), 'init-failed');
      });
    }
    return initPromise;
  }

  // --- ads ------------------------------------------------------------------------------------

  function setAdActive(active, type) {
    adActive = active;
    notify(adListeners, { active, type }, 'adStateListener');
    flush();
  }

  // No ads in this session: from the start in a build made without them (buildFlags.js: ADS), or
  // from the moment the portal answers a request with adsDisabled. From then on nothing is offered
  // and nothing is requested: the portal rejects "rewarded ad buttons without effect".
  let adsOff = !ADS;
  const adsUsable = () => !adsOff && Boolean(adapter?.adsAvailable);

  /** Runs one ad request. Resolves { finished, reason? } exactly once and never rejects. */
  function runAd(type) {
    if (activeAd) return Promise.resolve({ finished: false, reason: 'busy' });
    if (adsOff) return Promise.resolve({ finished: false, reason: ADS_DISABLED_REASON });
    if (!adapter || !adapter.adsAvailable) return Promise.resolve({ finished: false, reason: 'unavailable' });

    return new Promise((resolve) => {
      const ad = { type, started: false, done: false, timer: null };
      activeAd = ad;

      const clearTimer = () => {
        if (ad.timer !== null) globalThis.clearTimeout(ad.timer);
        ad.timer = null;
      };
      const arm = (ms) => {
        clearTimer();
        ad.timer = globalThis.setTimeout(() => finish(false, 'timeout'), ms);
      };
      const finish = (finished, reason) => {
        if (ad.done) return; // double callbacks, or a callback after the safety timeout
        ad.done = true;
        clearTimer();
        if (activeAd === ad) activeAd = null;
        if (!finished && reason === ADS_DISABLED_REASON) adsOff = true;
        if (ad.started) setAdActive(false, type);
        resolve(finished ? { finished: true } : { finished: false, reason: reason ?? 'other' });
      };

      arm(adStartTimeoutMs);
      try {
        adapter.requestAd(type, {
          adStarted: () => {
            if (ad.done || ad.started) return;
            ad.started = true;
            arm(adMaxDurationMs);
            setAdActive(true, type);
          },
          adFinished: () => finish(true),
          adError: (error) => finish(false, adReasonFromError(error)),
        });
      } catch (error) {
        report('requestAd', error);
        finish(false, 'other');
      }
    });
  }

  async function requestMidgameAd() {
    const result = await runAd('midgame');
    return result.finished ? { shown: true } : { shown: false, reason: result.reason };
  }

  async function requestRewardedAd() {
    const result = await runAd('rewarded');
    return result.finished ? { rewarded: true } : { rewarded: false, reason: result.reason };
  }

  async function hasAdblock() {
    if (!adsUsable()) return false;
    const outcome = await settleWithTimeout(
      Promise.resolve().then(() => adapter.hasAdblock()),
      adblockTimeoutMs,
    );
    return outcome.status === 'ok' && outcome.value === true;
  }

  // --- storage --------------------------------------------------------------------------------

  // On CrazyGames the SDK data module is the primary store. Values that only exist in the
  // fallback (saved before the portal build, or while the SDK was still starting) are still
  // read; a write the data module refuses (dataModuleDisabled, over 1 MB) goes to the fallback.
  const storage = {
    getItem(key) {
      const data = safe('data.data', () => adapter?.data ?? null, null);
      if (data) {
        const value = safe('data.getItem', () => data.getItem(String(key)), null);
        if (value !== null && value !== undefined) return value;
      }
      return fallback.getItem(key);
    },
    setItem(key, value) {
      const data = safe('data.data', () => adapter?.data ?? null, null);
      if (data) {
        try {
          data.setItem(String(key), String(value));
          return;
        } catch (error) {
          report('data.setItem', error);
        }
      }
      fallback.setItem(key, value);
    },
    removeItem(key) {
      const data = safe('data.data', () => adapter?.data ?? null, null);
      if (data) safe('data.removeItem', () => data.removeItem(String(key)));
      fallback.removeItem(key);
    },
  };

  return {
    init,
    /** { name, environment, reason } of the active adapter (reason explains a null adapter). */
    getInfo: () => ({ ...info }),

    loadingStart: () => setWanted('loading', true),
    loadingStop: () => setWanted('loading', false),
    gameplayStart: () => setWanted('gameplay', true),
    gameplayStop: () => setWanted('gameplay', false),
    happyTime() {
      if (adapter) safe('happytime', () => adapter.happytime());
    },
    reportProgress(percent) {
      const value = Number(percent);
      if (!adapter || !Number.isFinite(value)) return;
      const clamped = Math.min(100, Math.max(0, Math.round(value)));
      safe('reportProgress', () => adapter.reportProgress(clamped));
    },

    requestMidgameAd,
    requestRewardedAd,
    /** listener({ active, type }); returns an unsubscribe function. */
    onAdStateChange(listener) {
      if (typeof listener !== 'function') return () => {};
      adListeners.add(listener);
      return () => adListeners.delete(listener);
    },
    /** True while an ad is on screen. */
    isAdActive: () => adActive,
    hasAdblock,
    /** False without a usable SDK, in a build without ads, and once the portal said adsDisabled. */
    adsAvailable: () => adsUsable(),

    /** The portal's mute switch (overrides the in-game sound toggle). */
    isMuted,
    /** listener(muted: boolean) when the portal mute switch changes; returns an unsubscribe function. */
    onMuteChange(listener) {
      if (typeof listener !== 'function') return () => {};
      muteListeners.add(listener);
      return () => muteListeners.delete(listener);
    },

    /** 'desktop' | 'tablet' | 'mobile' as reported by the portal, or null (null adapter, unknown, bad value). */
    getDeviceType() {
      const type = safe('getDeviceType', () => adapter?.getDeviceType?.(), null);
      return DEVICE_TYPES.has(type) ? type : null;
    },

    storage,

    /** Detaches from the SDK (tests, hot reload). The facade stays safe to call. */
    destroy() {
      safe('removeSettingsListener', () => adapter?.removeSettingsListener(onSettings));
      adListeners.clear();
      muteListeners.clear();
    },
  };
}
