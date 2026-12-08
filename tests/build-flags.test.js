import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveBuildFlags } from '../vite.config.js';
import { ADS, DEV_TOOLS, STATS } from '../src/buildFlags.js';

describe('resolveBuildFlags', () => {
  for (const mode of ['development', 'production', 'test', undefined]) {
    it(`keeps the developer tools and the statistics in mode ${String(mode)}`, () => {
      expect(resolveBuildFlags(mode)).toEqual({ devTools: true, stats: true, ads: true });
    });
  }

  it('the portal build ships without the developer tools and without statistics', () => {
    expect(resolveBuildFlags('crazygames')).toEqual({ devTools: false, stats: false, ads: true });
    expect(resolveBuildFlags('crazygames', {})).toEqual({ devTools: false, stats: false, ads: true });
  });

  it('FA_DEV_TOOLS and FA_STATS override the mode either way', () => {
    expect(resolveBuildFlags('crazygames', { FA_STATS: '1' })).toMatchObject({ devTools: false, stats: true });
    expect(resolveBuildFlags('crazygames', { FA_DEV_TOOLS: 'true' })).toMatchObject({ devTools: true, stats: false });
    expect(resolveBuildFlags('production', { FA_DEV_TOOLS: '0', FA_STATS: 'off' })).toMatchObject({ devTools: false, stats: false });
    expect(resolveBuildFlags('production', { FA_DEV_TOOLS: ' No ' })).toMatchObject({ devTools: false, stats: true });
  });

  it('a blank override counts as not set', () => {
    expect(resolveBuildFlags('crazygames', { FA_DEV_TOOLS: '', FA_STATS: '  ', FA_ADS: '' })).toEqual({ devTools: false, stats: false, ads: true });
    expect(resolveBuildFlags('production', { FA_DEV_TOOLS: '', FA_STATS: null, FA_ADS: ' ' })).toEqual({ devTools: true, stats: true, ads: true });
  });

  it('a beacon address turns the statistics on in the portal build, unless FA_STATS says no', () => {
    expect(resolveBuildFlags('crazygames', { VITE_ANALYTICS_URL: 'https://example.test/beacon' }).stats).toBe(true);
    expect(resolveBuildFlags('crazygames', { VITE_ANALYTICS_URL: '   ' }).stats).toBe(false);
    expect(resolveBuildFlags('crazygames', { VITE_ANALYTICS_URL: 'https://example.test/beacon', FA_STATS: '0' }).stats).toBe(false);
  });

  it('FA_ADS=0 builds without ads in any mode (the Basic Launch build); nothing else changes', () => {
    expect(resolveBuildFlags('crazygames', { FA_ADS: '0' })).toEqual({ devTools: false, stats: false, ads: false });
    expect(resolveBuildFlags('production', { FA_ADS: 'off' })).toEqual({ devTools: true, stats: true, ads: false });
    expect(resolveBuildFlags('crazygames', { FA_ADS: '1' }).ads).toBe(true);
  });
});

describe('build flags in the game code', () => {
  afterEach(() => {
    vi.doUnmock('../src/buildFlags.js');
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it('are all on under the test runner', () => {
    expect(DEV_TOOLS).toBe(true);
    expect(STATS).toBe(true);
    expect(ADS).toBe(true);
  });

  async function withFlags(flags) {
    vi.resetModules();
    vi.doMock('../src/buildFlags.js', () => ({ DEV_TOOLS: true, STATS: true, ADS: true, ...flags }));
  }

  it('without statistics the frame monitor is a no-op object that touches no DOM', async () => {
    await withFlags({ DEV_TOOLS: true, STATS: false });
    // No window / document here: the real monitor would throw in its constructor.
    const { createPerfMonitor } = await import('../src/debug/PerfMonitor.js');
    const perf = createPerfMonitor();

    expect(() => {
      perf.beginFrame();
      perf.section('physics', 1.5);
      perf.event('explosions', 2);
      perf.setMetric('rockets', 3);
      perf.endFrame();
      perf.destroy();
    }).not.toThrow();
    expect(perf.wantsDetailedMetrics()).toBe(false);
    expect(perf.getSnapshot()).toBeNull();
    expect(createPerfMonitor()).toBe(perf);
  });

  it('without statistics the shared analytics records, stores and exposes nothing', async () => {
    await withFlags({ DEV_TOOLS: true, STATS: false });
    const fakeWindow = { addEventListener: vi.fn() };
    const storage = { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('localStorage', storage);
    const { getAnalytics, resetSharedPlatform } = await import('../src/platform/index.js');
    resetSharedPlatform();
    const analytics = getAnalytics();

    expect(analytics.track('round_start', { round: 1 })).toBeNull();
    expect(analytics.trackOnce('play_clicked')).toBeNull();
    expect(analytics.getFunnel()).toBeNull();
    expect(() => analytics.flush()).not.toThrow();
    expect(typeof analytics.attachLifecycle()).toBe('function');
    expect(fakeWindow.addEventListener).not.toHaveBeenCalled();
    expect(fakeWindow.__fairyArenaFunnel).toBeUndefined();
    expect(storage.setItem).not.toHaveBeenCalled();
    resetSharedPlatform();
  });

  it('with statistics the shared analytics is the real funnel', async () => {
    const { getAnalytics, resetSharedPlatform } = await import('../src/platform/index.js');
    resetSharedPlatform();
    const analytics = getAnalytics();

    expect(analytics.track('round_start', { round: 1 })).toMatchObject({ name: 'round_start' });
    expect(analytics.getFunnel().counts.round_start).toBe(1);
    resetSharedPlatform();
  });

  it('without the developer tools the URL switches are ignored', async () => {
    await withFlags({ DEV_TOOLS: false, STATS: true });
    const { parseOnboardingOverride, shouldRunOnboarding } = await import('../src/ui/Onboarding.js');
    const { parseQualityOverride } = await import('../src/core/QualityManager.js');

    expect(parseOnboardingOverride('?onboarding=0')).toBeNull();
    expect(shouldRunOnboarding({ search: '?onboarding=0', storage: null })).toBe(true);
    expect(parseQualityOverride('?quality=low')).toBeNull();
  });

  it('with the developer tools the URL switches work', async () => {
    const { parseOnboardingOverride } = await import('../src/ui/Onboarding.js');
    const { parseQualityOverride } = await import('../src/core/QualityManager.js');

    expect(parseOnboardingOverride('?onboarding=0')).toBe(false);
    expect(parseQualityOverride('?quality=low')).toBe('low');
  });

  it('without the developer tools no tuning or arena override is read from or written to storage', async () => {
    await withFlags({ DEV_TOOLS: false, STATS: true });
    const stored = JSON.stringify({ version: 2, mode: 'patch', values: { height: 60, initialTeamSize: 9 } });
    const storage = { getItem: vi.fn(() => stored), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('localStorage', storage);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const tuning = await import('../src/core/RuntimeTuning.js');
    const arena = await import('../src/core/ArenaConfig.js');

    const loadedTuning = await tuning.loadRuntimeTuning({ allowStoredOverrides: true });
    const loadedArena = await arena.loadArenaConfig({ allowStoredOverrides: true });
    await tuning.saveRuntimeTuning({ ...loadedTuning, initialTeamSize: 7 });
    await arena.saveArenaConfig({ ...loadedArena, height: 40 });
    arena.saveArenaConfigToStorage({ ...loadedArena, height: 40 }, storage);

    expect(loadedTuning.initialTeamSize).toBe(tuning.DEFAULT_RUNTIME_TUNING.initialTeamSize);
    expect(loadedArena.height).toBe(arena.DEFAULT_ARENA_CONFIG.height);
    expect(arena.loadArenaConfigFromStorage(storage).height).toBe(arena.DEFAULT_ARENA_CONFIG.height);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // The portal's Basic Launch stage: ads are disabled there and a game that still shows a rewarded
  // button "without effect" is rejected, so that build never offers or requests an ad.
  it('without ads the platform reports none, asks the SDK for none and still drives the rest of it', async () => {
    await withFlags({ ADS: false });
    const { createPlatform } = await import('../src/platform/Platform.js');
    const sdk = {
      environment: 'crazygames',
      init: vi.fn(async () => {}),
      game: { settings: {}, gameplayStart: vi.fn(), gameplayStop: vi.fn(), addSettingsChangeListener: vi.fn() },
      ad: { requestAd: vi.fn(), hasAdblock: vi.fn(async () => true) },
    };
    const platform = createPlatform({ sdk, fallbackStorage: null });
    await expect(platform.init()).resolves.toEqual({ name: 'crazygames', environment: 'crazygames' });

    expect(platform.adsAvailable()).toBe(false);
    await expect(platform.requestMidgameAd()).resolves.toEqual({ shown: false, reason: 'adsDisabled' });
    await expect(platform.requestRewardedAd()).resolves.toEqual({ rewarded: false, reason: 'adsDisabled' });
    await expect(platform.hasAdblock()).resolves.toBe(false);
    expect(sdk.ad.requestAd).not.toHaveBeenCalled();
    expect(sdk.ad.hasAdblock).not.toHaveBeenCalled();
    expect(platform.isAdActive()).toBe(false);

    platform.gameplayStart();
    expect(sdk.game.gameplayStart).toHaveBeenCalledTimes(1);
  });

  it('without ads the placement policy allows no midgame ad, no revive offer and no boost cards', async () => {
    await withFlags({ ADS: false });
    const { createPlatform } = await import('../src/platform/Platform.js');
    const { createAdBreaks } = await import('../src/systems/AdBreaks.js');
    const sdk = {
      environment: 'crazygames',
      init: vi.fn(async () => {}),
      game: { settings: {}, addSettingsChangeListener: vi.fn() },
      ad: { requestAd: vi.fn(), hasAdblock: vi.fn(async () => false) },
    };
    const platform = createPlatform({ sdk, fallbackStorage: null });
    await platform.init();
    const ads = createAdBreaks({ platform });
    await ads.primeAdblock();
    const adsAvailable = platform.adsAvailable();

    // A lost round on the last life, after plenty of play: everything else would allow an ad.
    ads.placements.addGameplayTime(600);
    ads.placements.noteRoundEnded('loss');
    expect(ads.placements.canOfferRevive({ adsAvailable })).toEqual({ allowed: false, reason: 'ads-unavailable' });
    expect(ads.placements.canRequestMidgame({ adsAvailable })).toEqual({ allowed: false, reason: 'ads-unavailable' });
    ads.placements.noteRoundStarted();
    ads.placements.noteRoundEnded('win');
    expect(ads.placements.canOfferRoundBoost({ adsAvailable })).toEqual({ allowed: false, reason: 'ads-unavailable' });

    // The break between rounds does not wait for anything.
    const proceed = vi.fn();
    expect(ads.runMidgameBreak(proceed)).toBe(false);
    expect(proceed).toHaveBeenCalledTimes(1);
    await expect(ads.requestRewarded('revive')).resolves.toEqual({ rewarded: false, reason: 'unavailable' });
    expect(sdk.ad.requestAd).not.toHaveBeenCalled();
    ads.dispose();
  });

  it('with ads (the default) the same platform offers them', async () => {
    const { createPlatform } = await import('../src/platform/Platform.js');
    const sdk = {
      environment: 'crazygames',
      init: vi.fn(async () => {}),
      game: { settings: {}, addSettingsChangeListener: vi.fn() },
      ad: { requestAd: vi.fn(), hasAdblock: vi.fn(async () => false) },
    };
    const platform = createPlatform({ sdk, fallbackStorage: null });
    await platform.init();

    expect(platform.adsAvailable()).toBe(true);
  });

  it('without the developer tools `?dev=1` and `?capture=` do nothing', async () => {
    await withFlags({ DEV_TOOLS: false, STATS: true });
    const { isDevToolsEnabled, parseMouseCaptureOverride } = await import('../src/core/Game.js');

    expect(isDevToolsEnabled('?dev=1', false)).toBe(false);
    expect(isDevToolsEnabled('', true)).toBe(false);
    expect(parseMouseCaptureOverride('?capture=0')).toBeNull();
  });
});
