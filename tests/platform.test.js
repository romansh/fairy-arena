import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlatform } from '../src/platform/Platform.js';
import { CrazyGamesAdapter } from '../src/platform/CrazyGamesAdapter.js';

/**
 * A fake of window.CrazyGames.SDK (v3). Every module method is a spy; `ad.lastRequest` holds the
 * callbacks of the latest requestAd so a test decides when and how an ad ends.
 */
function createFakeSdk(overrides = {}) {
  const settingsListeners = new Set();
  const dataStore = new Map();
  const sdk = {
    environment: 'crazygames',
    init: vi.fn(async () => {}),
    game: {
      settings: { muteAudio: false, disableChat: false },
      loadingStart: vi.fn(),
      loadingStop: vi.fn(),
      gameplayStart: vi.fn(),
      gameplayStop: vi.fn(),
      happytime: vi.fn(),
      reportGameCompletedPercentage: vi.fn(),
      addSettingsChangeListener: vi.fn((fn) => settingsListeners.add(fn)),
      removeSettingsChangeListener: vi.fn((fn) => settingsListeners.delete(fn)),
    },
    ad: {
      lastRequest: null,
      requestAd: vi.fn((type, callbacks) => {
        sdk.ad.lastRequest = { type, ...callbacks };
      }),
      hasAdblock: vi.fn(async () => false),
    },
    data: {
      getItem: vi.fn((key) => (dataStore.has(key) ? dataStore.get(key) : null)),
      setItem: vi.fn((key, value) => {
        dataStore.set(key, String(value));
      }),
      removeItem: vi.fn((key) => {
        dataStore.delete(key);
      }),
      clear: vi.fn(() => dataStore.clear()),
    },
  };
  Object.assign(sdk, overrides);
  return {
    sdk,
    dataStore,
    emitSettings(settings) {
      sdk.game.settings = { ...sdk.game.settings, ...settings };
      for (const listener of [...settingsListeners]) listener(sdk.game.settings);
    },
    settingsListenerCount: () => settingsListeners.size,
  };
}

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: vi.fn((key) => (map.has(key) ? map.get(key) : null)),
    setItem: vi.fn((key, value) => {
      map.set(key, String(value));
    }),
    removeItem: vi.fn((key) => {
      map.delete(key);
    }),
  };
}

async function readyPlatform(sdk, options = {}) {
  const platform = createPlatform({ sdk, fallbackStorage: createMemoryStorage(), ...options });
  await platform.init();
  return platform;
}

const TRACKED_GAME_CALLS = ['loadingStart', 'loadingStop', 'gameplayStart', 'gameplayStop', 'happytime', 'reportGameCompletedPercentage'];

/** Names of the SDK.game calls made so far, in call order across the tracked methods. */
const gameCalls = (sdk, names = TRACKED_GAME_CALLS) => names
  .flatMap((name) => sdk.game[name].mock.invocationCallOrder.map((order) => [order, name]))
  .sort((a, b) => a[0] - b[0])
  .map(([, name]) => name);

/** Every call of any SDK.game spy (for the disabled environment: there must be none). */
const anyGameCall = (sdk) => gameCalls(sdk, Object.keys(sdk.game).filter((name) => typeof sdk.game[name]?.mock === 'object'));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  delete globalThis.window;
  delete globalThis.CrazyGames;
});

describe('platform init', () => {
  it('uses the CrazyGames adapter after a successful SDK init', async () => {
    const { sdk } = createFakeSdk();
    const platform = createPlatform({ sdk, fallbackStorage: createMemoryStorage() });

    await expect(platform.init()).resolves.toEqual({ name: 'crazygames', environment: 'crazygames' });
    expect(sdk.init).toHaveBeenCalledTimes(1);
    expect(platform.adsAvailable()).toBe(true);
    expect(platform.getInfo()).toMatchObject({ name: 'crazygames', environment: 'crazygames', reason: 'ok' });
  });

  it('reports the local environment of localhost / ?useLocalSdk=true', async () => {
    const { sdk } = createFakeSdk({ environment: 'local' });
    const platform = createPlatform({ sdk, fallbackStorage: createMemoryStorage() });

    await expect(platform.init()).resolves.toEqual({ name: 'crazygames', environment: 'local' });
  });

  it('is idempotent: every call returns the same promise and the SDK is initialised once', async () => {
    const { sdk } = createFakeSdk();
    const platform = createPlatform({ sdk, fallbackStorage: createMemoryStorage() });

    const first = platform.init();
    const second = platform.init();

    expect(second).toBe(first);
    await first;
    await platform.init();
    expect(sdk.init).toHaveBeenCalledTimes(1);
  });

  it('finds the SDK on window.CrazyGames.SDK', async () => {
    const { sdk } = createFakeSdk();
    globalThis.window = { CrazyGames: { SDK: sdk } };
    const platform = createPlatform({ fallbackStorage: createMemoryStorage() });

    await expect(platform.init()).resolves.toEqual({ name: 'crazygames', environment: 'crazygames' });
  });

  it('falls back to the null adapter when there is no SDK', async () => {
    const platform = createPlatform({ fallbackStorage: createMemoryStorage() });

    await expect(platform.init()).resolves.toEqual({ name: 'none', environment: 'none' });
    expect(platform.adsAvailable()).toBe(false);
    expect(platform.getInfo().reason).toBe('no-sdk');
  });

  it("uses the null adapter and never touches the SDK when the environment is 'disabled'", async () => {
    const { sdk } = createFakeSdk({ environment: 'disabled' });
    // every SDK call throws on a disabled domain
    sdk.init = vi.fn(() => { throw new Error('disabled'); });
    for (const spy of Object.values(sdk.game)) if (typeof spy === 'function') spy.mockImplementation(() => { throw new Error('disabled'); });
    sdk.ad.requestAd.mockImplementation(() => { throw new Error('disabled'); });
    const platform = createPlatform({ sdk, fallbackStorage: createMemoryStorage() });

    await expect(platform.init()).resolves.toEqual({ name: 'none', environment: 'disabled' });
    platform.loadingStart();
    platform.loadingStop();
    platform.gameplayStart();
    platform.gameplayStop();
    platform.happyTime();
    platform.reportProgress(50);
    platform.isMuted();
    await platform.requestMidgameAd();
    await platform.requestRewardedAd();
    await platform.hasAdblock();
    platform.storage.setItem('k', 'v');
    platform.storage.getItem('k');

    expect(sdk.init).not.toHaveBeenCalled();
    expect(anyGameCall(sdk)).toEqual([]);
    expect(sdk.ad.requestAd).not.toHaveBeenCalled();
    expect(sdk.ad.hasAdblock).not.toHaveBeenCalled();
    expect(sdk.data.setItem).not.toHaveBeenCalled();
    expect(sdk.data.getItem).not.toHaveBeenCalled();
  });

  it("uses the null adapter when init() reveals a 'disabled' environment", async () => {
    const { sdk } = createFakeSdk({ environment: undefined });
    sdk.init = vi.fn(async () => {
      sdk.environment = 'disabled';
    });
    const platform = createPlatform({ sdk, fallbackStorage: createMemoryStorage() });

    await expect(platform.init()).resolves.toEqual({ name: 'none', environment: 'disabled' });
    platform.gameplayStart();
    expect(sdk.game.gameplayStart).not.toHaveBeenCalled();
  });

  it('uses the null adapter when the SDK init rejects with { code, message }', async () => {
    const { sdk } = createFakeSdk();
    sdk.init = vi.fn(() => Promise.reject({ code: 'initFailed', message: 'nope' }));
    const onError = vi.fn();
    const platform = createPlatform({ sdk, onError, fallbackStorage: createMemoryStorage() });

    await expect(platform.init()).resolves.toEqual({ name: 'none', environment: 'none' });
    expect(platform.getInfo().reason).toBe('init-failed');
    expect(onError).toHaveBeenCalledWith('init', { code: 'initFailed', message: 'nope' });
    platform.gameplayStart();
    expect(sdk.game.gameplayStart).not.toHaveBeenCalled();
  });

  it('uses the null adapter when the SDK init throws synchronously or does not exist', async () => {
    const throwing = createFakeSdk().sdk;
    throwing.init = () => { throw new Error('boom'); };
    await expect(createPlatform({ sdk: throwing }).init()).resolves.toEqual({ name: 'none', environment: 'none' });

    const missing = createFakeSdk().sdk;
    delete missing.init;
    await expect(createPlatform({ sdk: missing }).init()).resolves.toEqual({ name: 'none', environment: 'none' });
  });

  it('gives up on a hanging SDK init after the timeout and ignores a late result', async () => {
    const { sdk } = createFakeSdk();
    let resolveInit;
    sdk.init = vi.fn(() => new Promise((resolve) => { resolveInit = resolve; }));
    const platform = createPlatform({ sdk, initTimeoutMs: 4000, fallbackStorage: createMemoryStorage() });

    let settled = null;
    platform.init().then((value) => { settled = value; });
    await vi.advanceTimersByTimeAsync(3999);
    expect(settled).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toEqual({ name: 'none', environment: 'none' });
    expect(platform.getInfo().reason).toBe('init-timeout');

    resolveInit();
    await vi.advanceTimersByTimeAsync(0);
    platform.gameplayStart();
    expect(sdk.game.gameplayStart).not.toHaveBeenCalled();
    expect(platform.adsAvailable()).toBe(false);
  });

  it('does not leave timers behind after a quick init', async () => {
    const { sdk } = createFakeSdk();
    await readyPlatform(sdk);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('gameplay and loading state', () => {
  it('sends one gameplayStart for two in a row and one gameplayStop for two in a row', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);

    platform.gameplayStart();
    platform.gameplayStart();
    expect(sdk.game.gameplayStart).toHaveBeenCalledTimes(1);

    platform.gameplayStop();
    platform.gameplayStop();
    expect(sdk.game.gameplayStop).toHaveBeenCalledTimes(1);

    platform.gameplayStart();
    expect(sdk.game.gameplayStart).toHaveBeenCalledTimes(2);
  });

  it('sends nothing for a gameplayStop without a start', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);

    platform.gameplayStop();
    platform.loadingStop();

    expect(gameCalls(sdk)).toEqual([]);
  });

  it('de-duplicates loadingStart / loadingStop the same way', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);

    platform.loadingStart();
    platform.loadingStart();
    platform.loadingStop();
    platform.loadingStop();

    expect(gameCalls(sdk)).toEqual(['loadingStart', 'loadingStop']);
  });

  it('remembers state requested before init settled and sends it once the SDK is ready', async () => {
    const { sdk } = createFakeSdk();
    let finishInit;
    sdk.init = vi.fn(() => new Promise((resolve) => { finishInit = resolve; }));
    const platform = createPlatform({ sdk, fallbackStorage: createMemoryStorage() });
    const ready = platform.init();

    platform.loadingStart();
    platform.gameplayStart();
    platform.gameplayStart();
    expect(gameCalls(sdk)).toEqual([]);

    finishInit();
    await ready;

    expect(gameCalls(sdk).sort()).toEqual(['gameplayStart', 'loadingStart']);
  });

  it('clamps and rounds reported progress and ignores junk', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);

    platform.reportProgress(37.5);
    platform.reportProgress(150);
    platform.reportProgress(-5);
    platform.reportProgress(Number.NaN);
    platform.reportProgress('abc');
    platform.reportProgress(undefined);

    expect(sdk.game.reportGameCompletedPercentage.mock.calls).toEqual([[38], [100], [0]]);
  });

  it('forwards happyTime', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);

    platform.happyTime();

    expect(sdk.game.happytime).toHaveBeenCalledTimes(1);
  });

  it('never throws when SDK methods throw synchronously, and does not retry', async () => {
    const { sdk } = createFakeSdk();
    for (const spy of Object.values(sdk.game)) if (typeof spy === 'function') spy.mockImplementation(() => { throw new Error('boom'); });
    const platform = await readyPlatform(sdk);

    expect(() => {
      platform.loadingStart();
      platform.loadingStop();
      platform.gameplayStart();
      platform.gameplayStart();
      platform.gameplayStop();
      platform.happyTime();
      platform.reportProgress(10);
      platform.isMuted();
      platform.onMuteChange(() => {})();
    }).not.toThrow();
    expect(sdk.game.gameplayStart).toHaveBeenCalledTimes(1);
    expect(platform.isMuted()).toBe(false);
  });

  it('is a no-op on the null adapter', async () => {
    const platform = createPlatform({ fallbackStorage: createMemoryStorage() });
    await platform.init();

    expect(() => {
      platform.loadingStart();
      platform.gameplayStart();
      platform.gameplayStop();
      platform.happyTime();
      platform.reportProgress(10);
    }).not.toThrow();
    expect(platform.isMuted()).toBe(false);
  });
});

describe('midgame ads', () => {
  it('resolves { shown: true } after adFinished and reports the ad state around it', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);
    const log = [];
    platform.onAdStateChange((state) => log.push(['state', state.active, state.type]));

    const promise = platform.requestMidgameAd().then((result) => {
      log.push(['result', result]);
      return result;
    });
    expect(sdk.ad.requestAd).toHaveBeenCalledWith('midgame', expect.objectContaining({
      adStarted: expect.any(Function),
      adFinished: expect.any(Function),
      adError: expect.any(Function),
    }));
    sdk.ad.lastRequest.adStarted();
    sdk.ad.lastRequest.adFinished();

    await expect(promise).resolves.toEqual({ shown: true });
    expect(log).toEqual([
      ['state', true, 'midgame'],
      ['state', false, 'midgame'],
      ['result', { shown: true }],
    ]);
    expect(platform.isAdActive()).toBe(false);
  });

  for (const code of ['adsDisabled', 'unfilled', 'adblock', 'adCooldown', 'other']) {
    it(`resolves { shown: false, reason: '${code}' } on adError ${code}`, async () => {
      const { sdk } = createFakeSdk();
      const platform = await readyPlatform(sdk);
      const states = [];
      platform.onAdStateChange((state) => states.push(state));

      const promise = platform.requestMidgameAd();
      sdk.ad.lastRequest.adError({ code, message: 'm' });

      await expect(promise).resolves.toEqual({ shown: false, reason: code });
      expect(states).toEqual([]); // the ad never started, so the game was never paused
    });
  }

  it("uses 'other' for an adError without a code", async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);

    const promise = platform.requestMidgameAd();
    sdk.ad.lastRequest.adError(undefined);

    await expect(promise).resolves.toEqual({ shown: false, reason: 'other' });
  });

  it('resumes (active: false) when an ad that started then fails', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);
    const states = [];
    platform.onAdStateChange((state) => states.push(state.active));

    const promise = platform.requestMidgameAd();
    sdk.ad.lastRequest.adStarted();
    sdk.ad.lastRequest.adError({ code: 'other', message: 'x' });

    await expect(promise).resolves.toEqual({ shown: false, reason: 'other' });
    expect(states).toEqual([true, false]);
  });

  it('gives up after the start timeout when neither callback ever fires', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk, { adStartTimeoutMs: 5000 });
    const states = [];
    platform.onAdStateChange((state) => states.push(state.active));

    let result = null;
    platform.requestMidgameAd().then((value) => { result = value; });
    await vi.advanceTimersByTimeAsync(4999);
    expect(result).toBeNull();
    await vi.advanceTimersByTimeAsync(1);

    expect(result).toEqual({ shown: false, reason: 'timeout' });
    expect(states).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on an ad that started but never finishes, and unfreezes the game', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk, { adStartTimeoutMs: 5000, adMaxDurationMs: 60000 });
    const states = [];
    platform.onAdStateChange((state) => states.push(state.active));

    let result = null;
    platform.requestMidgameAd().then((value) => { result = value; });
    sdk.ad.lastRequest.adStarted();
    await vi.advanceTimersByTimeAsync(30000); // a long ad is fine: the short timeout no longer applies
    expect(result).toBeNull();
    expect(states).toEqual([true]);
    await vi.advanceTimersByTimeAsync(30000);

    expect(result).toEqual({ shown: false, reason: 'timeout' });
    expect(states).toEqual([true, false]);
    expect(platform.isAdActive()).toBe(false);
  });

  it('ignores callbacks that arrive after the timeout', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk, { adStartTimeoutMs: 1000 });
    const states = [];
    platform.onAdStateChange((state) => states.push(state.active));

    const promise = platform.requestRewardedAd();
    const request = sdk.ad.lastRequest;
    await vi.advanceTimersByTimeAsync(1000);
    await expect(promise).resolves.toEqual({ rewarded: false, reason: 'timeout' });

    request.adStarted();
    request.adFinished();

    expect(states).toEqual([]);
    expect(platform.isAdActive()).toBe(false);
  });

  it('survives double callbacks: one result, one state pair', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);
    const states = [];
    platform.onAdStateChange((state) => states.push(state.active));

    const promise = platform.requestMidgameAd();
    const request = sdk.ad.lastRequest;
    request.adStarted();
    request.adStarted();
    request.adFinished();
    request.adFinished();
    request.adError({ code: 'other', message: 'late' });

    await expect(promise).resolves.toEqual({ shown: true });
    expect(states).toEqual([true, false]);
  });

  it('answers an overlapping request immediately as not shown', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);

    const first = platform.requestMidgameAd();
    const second = await platform.requestMidgameAd();
    const third = await platform.requestRewardedAd();

    expect(second).toEqual({ shown: false, reason: 'busy' });
    expect(third).toEqual({ rewarded: false, reason: 'busy' });
    expect(sdk.ad.requestAd).toHaveBeenCalledTimes(1);

    sdk.ad.lastRequest.adFinished();
    await expect(first).resolves.toEqual({ shown: true });

    const next = platform.requestMidgameAd();
    expect(sdk.ad.requestAd).toHaveBeenCalledTimes(2);
    sdk.ad.lastRequest.adFinished();
    await expect(next).resolves.toEqual({ shown: true });
  });

  it('copes with an SDK that calls back synchronously inside requestAd', async () => {
    const { sdk } = createFakeSdk();
    sdk.ad.requestAd.mockImplementation((_type, callbacks) => {
      callbacks.adStarted();
      callbacks.adFinished();
    });
    const platform = await readyPlatform(sdk);
    const states = [];
    platform.onAdStateChange((state) => states.push(state.active));

    await expect(platform.requestMidgameAd()).resolves.toEqual({ shown: true });
    expect(states).toEqual([true, false]);
  });

  it('copes with requestAd throwing synchronously and does not stay busy', async () => {
    const { sdk } = createFakeSdk();
    sdk.ad.requestAd.mockImplementationOnce(() => { throw new Error('boom'); });
    const platform = await readyPlatform(sdk);

    await expect(platform.requestMidgameAd()).resolves.toEqual({ shown: false, reason: 'other' });
    expect(vi.getTimerCount()).toBe(0);

    const next = platform.requestMidgameAd();
    sdk.ad.lastRequest.adFinished();
    await expect(next).resolves.toEqual({ shown: true });
  });

  it('resolves as unavailable on the null adapter and before init', async () => {
    const { sdk } = createFakeSdk();
    const beforeInit = createPlatform({ sdk });
    await expect(beforeInit.requestMidgameAd()).resolves.toEqual({ shown: false, reason: 'unavailable' });
    expect(sdk.ad.requestAd).not.toHaveBeenCalled();

    const none = createPlatform({});
    await none.init();
    await expect(none.requestMidgameAd()).resolves.toEqual({ shown: false, reason: 'unavailable' });
    await expect(none.requestRewardedAd()).resolves.toEqual({ rewarded: false, reason: 'unavailable' });
  });
});

describe('rewarded ads', () => {
  it('rewards only after adFinished', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);

    const promise = platform.requestRewardedAd();
    expect(sdk.ad.requestAd).toHaveBeenCalledWith('rewarded', expect.any(Object));
    sdk.ad.lastRequest.adStarted();
    let settled = false;
    promise.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    sdk.ad.lastRequest.adFinished();

    await expect(promise).resolves.toEqual({ rewarded: true });
  });

  for (const code of ['adsDisabled', 'unfilled', 'adblock', 'adCooldown', 'other']) {
    it(`never rewards on adError ${code}, even after the ad started`, async () => {
      const { sdk } = createFakeSdk();
      const platform = await readyPlatform(sdk);

      const promise = platform.requestRewardedAd();
      sdk.ad.lastRequest.adStarted();
      sdk.ad.lastRequest.adError({ code, message: 'm' });
      sdk.ad.lastRequest.adFinished(); // a stray late callback must not grant it

      await expect(promise).resolves.toEqual({ rewarded: false, reason: code });
    });
  }

  it('does not reward when the ad times out', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk, { adStartTimeoutMs: 100 });

    const promise = platform.requestRewardedAd();
    await vi.advanceTimersByTimeAsync(100);

    await expect(promise).resolves.toEqual({ rewarded: false, reason: 'timeout' });
  });
});

// The portal shows no ads in some sessions (Basic Launch, Kids mode) and only says so in the
// answer to a request. It also rejects a game with "rewarded ad buttons without effect".
describe('ads switched off for the session', () => {
  for (const [name, request] of [['midgame', 'requestMidgameAd'], ['rewarded', 'requestRewardedAd']]) {
    it(`after adsDisabled on a ${name} request no ad is available and none is requested again`, async () => {
      const { sdk } = createFakeSdk();
      const platform = await readyPlatform(sdk);
      expect(platform.adsAvailable()).toBe(true);

      const first = platform[request]();
      sdk.ad.lastRequest.adError({ code: 'adsDisabled', message: 'Ads are disabled during Basic Launch' });
      await first;

      expect(platform.adsAvailable()).toBe(false);
      await expect(platform.requestMidgameAd()).resolves.toEqual({ shown: false, reason: 'adsDisabled' });
      await expect(platform.requestRewardedAd()).resolves.toEqual({ rewarded: false, reason: 'adsDisabled' });
      await expect(platform.hasAdblock()).resolves.toBe(false);
      expect(sdk.ad.requestAd).toHaveBeenCalledTimes(1);
      expect(platform.isAdActive()).toBe(false);
    });
  }

  for (const code of ['unfilled', 'adblock', 'adCooldown', 'other']) {
    it(`adError ${code} leaves ads available: the next request goes to the SDK`, async () => {
      const { sdk } = createFakeSdk();
      const platform = await readyPlatform(sdk);

      const first = platform.requestRewardedAd();
      sdk.ad.lastRequest.adError({ code, message: 'm' });
      await first;

      expect(platform.adsAvailable()).toBe(true);
      const second = platform.requestRewardedAd();
      expect(sdk.ad.requestAd).toHaveBeenCalledTimes(2);
      sdk.ad.lastRequest.adFinished();
      await expect(second).resolves.toEqual({ rewarded: true });
    });
  }

  it('a timeout does not switch ads off', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk, { adStartTimeoutMs: 100 });

    const promise = platform.requestMidgameAd();
    await vi.advanceTimersByTimeAsync(100);
    await promise;

    expect(platform.adsAvailable()).toBe(true);
  });

  it('the rest of the SDK keeps working after adsDisabled', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);
    const request = platform.requestMidgameAd();
    sdk.ad.lastRequest.adError({ code: 'adsDisabled', message: 'm' });
    await request;

    platform.gameplayStart();
    platform.happyTime();

    expect(gameCalls(sdk)).toEqual(['gameplayStart', 'happytime']);
  });
});

describe('ad state listeners', () => {
  it('supports several listeners and unsubscribing', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);
    const a = vi.fn();
    const b = vi.fn();
    const unsubscribeA = platform.onAdStateChange(a);
    platform.onAdStateChange(b);
    unsubscribeA();

    const promise = platform.requestRewardedAd();
    sdk.ad.lastRequest.adStarted();
    sdk.ad.lastRequest.adFinished();
    await promise;

    expect(a).not.toHaveBeenCalled();
    expect(b.mock.calls).toEqual([[{ active: true, type: 'rewarded' }], [{ active: false, type: 'rewarded' }]]);
  });

  it('keeps working when a listener throws', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);
    const good = vi.fn();
    platform.onAdStateChange(() => { throw new Error('listener bug'); });
    platform.onAdStateChange(good);

    const promise = platform.requestMidgameAd();
    sdk.ad.lastRequest.adStarted();
    sdk.ad.lastRequest.adFinished();

    await expect(promise).resolves.toEqual({ shown: true });
    expect(good).toHaveBeenCalledTimes(2);
  });

  it('ignores a non-function listener', async () => {
    const platform = await readyPlatform(createFakeSdk().sdk);
    expect(() => platform.onAdStateChange(null)()).not.toThrow();
    expect(() => platform.onMuteChange(undefined)()).not.toThrow();
  });
});

describe('gameplay tracking around ads', () => {
  it('stops gameplay while an ad runs and resumes it afterwards if the game was playing', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);
    platform.gameplayStart();
    expect(gameCalls(sdk)).toEqual(['gameplayStart']);

    const promise = platform.requestMidgameAd();
    expect(gameCalls(sdk)).toEqual(['gameplayStart']); // not started yet: still playing
    sdk.ad.lastRequest.adStarted();
    expect(gameCalls(sdk)).toEqual(['gameplayStart', 'gameplayStop']);
    sdk.ad.lastRequest.adFinished();
    await promise;

    expect(gameCalls(sdk)).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart']);
  });

  it('does not resume gameplay after the ad when the game stopped it meanwhile', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);
    platform.gameplayStart();

    const promise = platform.requestMidgameAd();
    sdk.ad.lastRequest.adStarted();
    platform.gameplayStop();
    sdk.ad.lastRequest.adFinished();
    await promise;

    expect(gameCalls(sdk)).toEqual(['gameplayStart', 'gameplayStop']);
  });

  it('holds back a gameplayStart requested during the ad until the ad ended', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);

    const promise = platform.requestRewardedAd();
    sdk.ad.lastRequest.adStarted();
    platform.gameplayStart();
    expect(gameCalls(sdk)).toEqual([]);
    sdk.ad.lastRequest.adFinished();
    await promise;

    expect(gameCalls(sdk)).toEqual(['gameplayStart']);
  });

  it('sends no gameplay calls for a request the SDK refuses', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);
    platform.gameplayStart();

    const promise = platform.requestMidgameAd();
    sdk.ad.lastRequest.adError({ code: 'adCooldown', message: 'wait' });
    await promise;

    expect(gameCalls(sdk)).toEqual(['gameplayStart']);
  });
});

describe('adblock detection', () => {
  it('returns what the SDK reports', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);

    expect(await platform.hasAdblock()).toBe(false);
    sdk.ad.hasAdblock.mockResolvedValueOnce(true);
    expect(await platform.hasAdblock()).toBe(true);
  });

  it('is false on any failure: rejection, sync throw, non-boolean, hang, null adapter', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk, { adblockTimeoutMs: 1000 });

    sdk.ad.hasAdblock.mockRejectedValueOnce({ code: 'other', message: 'x' });
    expect(await platform.hasAdblock()).toBe(false);

    sdk.ad.hasAdblock.mockImplementationOnce(() => { throw new Error('boom'); });
    expect(await platform.hasAdblock()).toBe(false);

    sdk.ad.hasAdblock.mockResolvedValueOnce('yes');
    expect(await platform.hasAdblock()).toBe(false);

    sdk.ad.hasAdblock.mockImplementationOnce(() => new Promise(() => {}));
    let hung = null;
    platform.hasAdblock().then((value) => { hung = value; });
    await vi.advanceTimersByTimeAsync(1000);
    expect(hung).toBe(false);

    const none = createPlatform({});
    await none.init();
    expect(await none.hasAdblock()).toBe(false);
  });
});

describe('portal mute switch', () => {
  it('reflects SDK.game.settings.muteAudio', async () => {
    const fake = createFakeSdk();
    const platform = await readyPlatform(fake.sdk);

    expect(platform.isMuted()).toBe(false);
    fake.emitSettings({ muteAudio: true });
    expect(platform.isMuted()).toBe(true);
    fake.emitSettings({ muteAudio: false });
    expect(platform.isMuted()).toBe(false);
  });

  it('notifies listeners only when the mute value changes', async () => {
    const fake = createFakeSdk();
    const platform = await readyPlatform(fake.sdk);
    const listener = vi.fn();
    platform.onMuteChange(listener);

    fake.emitSettings({ disableChat: true }); // unrelated setting
    expect(listener).not.toHaveBeenCalled();
    fake.emitSettings({ muteAudio: true });
    fake.emitSettings({ muteAudio: true, disableChat: false });
    fake.emitSettings({ muteAudio: false });

    expect(listener.mock.calls).toEqual([[true], [false]]);
  });

  it('stops notifying after unsubscribe and survives a throwing listener', async () => {
    const fake = createFakeSdk();
    const platform = await readyPlatform(fake.sdk);
    const survivor = vi.fn();
    platform.onMuteChange(() => { throw new Error('bug'); });
    const unsubscribe = platform.onMuteChange(survivor);

    expect(() => fake.emitSettings({ muteAudio: true })).not.toThrow();
    unsubscribe();
    fake.emitSettings({ muteAudio: false });

    expect(survivor).toHaveBeenCalledTimes(1);
  });

  it('tells a listener that subscribed before init if the portal was muted at boot', async () => {
    const fake = createFakeSdk();
    fake.sdk.game.settings.muteAudio = true;
    const platform = createPlatform({ sdk: fake.sdk, fallbackStorage: createMemoryStorage() });
    const listener = vi.fn();
    platform.onMuteChange(listener);
    expect(platform.isMuted()).toBe(false);

    await platform.init();

    expect(platform.isMuted()).toBe(true);
    expect(listener.mock.calls).toEqual([[true]]);
  });

  it('removes its settings listener on destroy', async () => {
    const fake = createFakeSdk();
    const platform = await readyPlatform(fake.sdk);
    expect(fake.settingsListenerCount()).toBe(1);

    platform.destroy();

    expect(fake.settingsListenerCount()).toBe(0);
  });

  it('survives an SDK whose settings listener registration throws', async () => {
    const fake = createFakeSdk();
    fake.sdk.game.addSettingsChangeListener.mockImplementation(() => { throw new Error('boom'); });

    const platform = await readyPlatform(fake.sdk);

    expect(platform.isMuted()).toBe(false);
  });
});

describe('device type', () => {
  it('returns desktop / tablet / mobile from SDK.user.systemInfo.device.type', async () => {
    const { sdk } = createFakeSdk();
    sdk.user = { systemInfo: { device: { type: 'tablet' } } };
    const platform = await readyPlatform(sdk);

    expect(platform.getDeviceType()).toBe('tablet');
    sdk.user.systemInfo.device.type = 'mobile';
    expect(platform.getDeviceType()).toBe('mobile');
    sdk.user.systemInfo.device.type = 'desktop';
    expect(platform.getDeviceType()).toBe('desktop');
  });

  it('is null when unknown, malformed or throwing', async () => {
    const { sdk } = createFakeSdk();
    const platform = await readyPlatform(sdk);

    expect(platform.getDeviceType()).toBeNull(); // no user module
    sdk.user = { systemInfo: { device: { type: 'console' } } };
    expect(platform.getDeviceType()).toBeNull();
    sdk.user = { systemInfo: { device: { type: 42 } } };
    expect(platform.getDeviceType()).toBeNull();
    sdk.user = { systemInfo: { device: null } };
    expect(platform.getDeviceType()).toBeNull();
    sdk.user = { get systemInfo() { throw new Error('boom'); } };
    expect(platform.getDeviceType()).toBeNull();
  });

  it('is null on the null adapter and before init', async () => {
    const { sdk } = createFakeSdk();
    sdk.user = { systemInfo: { device: { type: 'mobile' } } };
    const platform = createPlatform({ sdk, fallbackStorage: createMemoryStorage() });
    expect(platform.getDeviceType()).toBeNull();

    const none = createPlatform({});
    await none.init();
    expect(none.getDeviceType()).toBeNull();
  });
});

describe('platform storage', () => {
  it('uses SDK.data on CrazyGames and leaves the fallback alone', async () => {
    const fake = createFakeSdk();
    const fallbackStorage = createMemoryStorage();
    const platform = await readyPlatform(fake.sdk, { fallbackStorage });

    platform.storage.setItem('progress', '3');

    expect(fake.sdk.data.setItem).toHaveBeenCalledWith('progress', '3');
    expect(fallbackStorage.setItem).not.toHaveBeenCalled();
    expect(platform.storage.getItem('progress')).toBe('3');
    expect(platform.storage.getItem('missing')).toBeNull();
    platform.storage.removeItem('progress');
    expect(fake.sdk.data.removeItem).toHaveBeenCalledWith('progress');
    expect(platform.storage.getItem('progress')).toBeNull();
  });

  it('still reads values that only exist in the fallback (saved before the portal build)', async () => {
    const fake = createFakeSdk();
    const fallbackStorage = createMemoryStorage({ legacy: 'old' });
    const platform = await readyPlatform(fake.sdk, { fallbackStorage });

    expect(platform.storage.getItem('legacy')).toBe('old');
    platform.storage.removeItem('legacy');
    expect(platform.storage.getItem('legacy')).toBeNull();
    expect(fallbackStorage.map.has('legacy')).toBe(false);
  });

  it('falls back to the fallback storage when the data module refuses (dataModuleDisabled)', async () => {
    const fake = createFakeSdk();
    const disabled = () => { throw { code: 'dataModuleDisabled', message: 'off' }; };
    fake.sdk.data.getItem.mockImplementation(disabled);
    fake.sdk.data.setItem.mockImplementation(disabled);
    fake.sdk.data.removeItem.mockImplementation(disabled);
    const fallbackStorage = createMemoryStorage();
    const platform = await readyPlatform(fake.sdk, { fallbackStorage });

    expect(() => platform.storage.setItem('k', 'v')).not.toThrow();
    expect(platform.storage.getItem('k')).toBe('v');
    expect(fallbackStorage.map.get('k')).toBe('v');
    expect(() => platform.storage.removeItem('k')).not.toThrow();
    expect(platform.storage.getItem('k')).toBeNull();
  });

  it('works without an SDK data module', async () => {
    const fake = createFakeSdk();
    delete fake.sdk.data;
    const fallbackStorage = createMemoryStorage();
    const platform = await readyPlatform(fake.sdk, { fallbackStorage });

    platform.storage.setItem('k', 'v');

    expect(fallbackStorage.map.get('k')).toBe('v');
    expect(platform.storage.getItem('k')).toBe('v');
  });

  it('uses the fallback storage on the null adapter and before init', async () => {
    const fallbackStorage = createMemoryStorage();
    const platform = createPlatform({ fallbackStorage });

    platform.storage.setItem('a', '1');
    await platform.init();
    platform.storage.setItem('b', '2');

    expect(fallbackStorage.map.get('a')).toBe('1');
    expect(platform.storage.getItem('b')).toBe('2');
    expect(platform.storage.getItem('nope')).toBeNull();
  });

  it('defaults to localStorage', async () => {
    const backing = createMemoryStorage();
    vi.stubGlobal('localStorage', backing);
    try {
      const platform = createPlatform({});
      await platform.init();

      platform.storage.setItem('k', 'v');

      expect(backing.map.get('k')).toBe('v');
      expect(platform.storage.getItem('k')).toBe('v');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('never throws when localStorage access itself throws, and keeps values in memory', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError');
      },
    });
    try {
      const platform = createPlatform({});
      await platform.init();

      expect(() => platform.storage.setItem('k', 'v')).not.toThrow();
      expect(platform.storage.getItem('k')).toBe('v');
      expect(() => platform.storage.removeItem('k')).not.toThrow();
      expect(platform.storage.getItem('k')).toBeNull();
    } finally {
      delete globalThis.localStorage;
    }
  });

  it('never throws when the fallback storage methods throw (quota, private mode)', async () => {
    const broken = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('denied'); },
    };
    const platform = createPlatform({ fallbackStorage: broken });
    await platform.init();

    expect(() => platform.storage.setItem('k', 'v')).not.toThrow();
    expect(platform.storage.getItem('k')).toBe('v');
    expect(() => platform.storage.removeItem('k')).not.toThrow();
    expect(platform.storage.getItem('k')).toBeNull();
  });

  it('the storage object stays the same across init, so callers can keep a reference', async () => {
    const platform = createPlatform({ sdk: createFakeSdk().sdk, fallbackStorage: createMemoryStorage() });
    const { storage } = platform;

    await platform.init();

    expect(platform.storage).toBe(storage);
  });
});

describe('CrazyGamesAdapter', () => {
  it('passes the exact SDK v3 call names through', async () => {
    const { sdk } = createFakeSdk();
    const adapter = new CrazyGamesAdapter(sdk);

    await adapter.init();
    adapter.loadingStart();
    adapter.loadingStop();
    adapter.gameplayStart();
    adapter.gameplayStop();
    adapter.happytime();
    adapter.reportProgress(40);
    adapter.requestAd('midgame', { adStarted() {}, adFinished() {}, adError() {} });
    await adapter.hasAdblock();

    expect(sdk.init).toHaveBeenCalled();
    expect(sdk.game.loadingStart).toHaveBeenCalled();
    expect(sdk.game.loadingStop).toHaveBeenCalled();
    expect(sdk.game.gameplayStart).toHaveBeenCalled();
    expect(sdk.game.gameplayStop).toHaveBeenCalled();
    expect(sdk.game.happytime).toHaveBeenCalled();
    expect(sdk.game.reportGameCompletedPercentage).toHaveBeenCalledWith(40);
    expect(sdk.ad.requestAd).toHaveBeenCalledWith('midgame', expect.any(Object));
    expect(sdk.ad.hasAdblock).toHaveBeenCalled();
  });

  it('does not call init on a disabled SDK', async () => {
    const { sdk } = createFakeSdk({ environment: 'disabled' });

    await expect(new CrazyGamesAdapter(sdk).init()).resolves.toEqual({ environment: 'disabled' });
    expect(sdk.init).not.toHaveBeenCalled();
  });
});
