import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdBreaks, MIDGAME_START_WAIT_MS } from '../src/systems/AdBreaks.js';
import { AdPlacements } from '../src/systems/AdPlacements.js';

/** Fake platform facade: ad requests stay open until the test settles them. */
function createFakePlatform({ adsAvailable = true, adblock = false } = {}) {
  const requests = { midgame: [], rewarded: [] };
  const listeners = new Set();
  const platform = {
    init: vi.fn(() => Promise.resolve({ name: 'fake' })),
    adsAvailable: vi.fn(() => adsAvailable),
    hasAdblock: vi.fn(() => Promise.resolve(adblock)),
    isAdActive: vi.fn(() => platform.active),
    active: false,
    requestMidgameAd: vi.fn(() => new Promise((resolve) => { requests.midgame.push(resolve); })),
    requestRewardedAd: vi.fn(() => new Promise((resolve) => { requests.rewarded.push(resolve); })),
    onAdStateChange: vi.fn((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
    emitAdState(active, type) {
      platform.active = active;
      for (const listener of [...listeners]) listener({ active, type });
    },
  };
  return { platform, requests, listeners };
}

function createAnalytics() {
  return { track: vi.fn() };
}

async function flush() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

/** A session that is eligible for a midgame ad at the current break. */
function eligiblePlacements(kind = 'win') {
  const placements = new AdPlacements();
  placements.noteRoundStarted();
  placements.addGameplayTime(120);
  placements.noteRoundEnded(kind);
  return placements;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('adblock check', () => {
  it('resolves once, after the platform init, and caches the answer', async () => {
    const { platform } = createFakePlatform({ adblock: true });
    const adBreaks = createAdBreaks({ platform });

    expect(adBreaks.placements.adblock).toBeNull();
    await adBreaks.primeAdblock();

    expect(platform.init).toHaveBeenCalledTimes(1);
    expect(platform.hasAdblock).toHaveBeenCalledTimes(1);
    expect(adBreaks.placements.adblock).toBe(true);

    await adBreaks.primeAdblock(); // idempotent
    expect(platform.hasAdblock).toHaveBeenCalledTimes(1);
  });

  it('waits for the given ready promise before asking', async () => {
    const { platform } = createFakePlatform();
    let release;
    const ready = new Promise((resolve) => { release = resolve; });
    const adBreaks = createAdBreaks({ platform, ready });
    await flush();
    expect(platform.hasAdblock).not.toHaveBeenCalled();

    release();
    await adBreaks.primeAdblock();
    expect(platform.hasAdblock).toHaveBeenCalledTimes(1);
  });

  it('counts a failing check as "no adblock" and works without a platform', async () => {
    const { platform } = createFakePlatform();
    platform.hasAdblock = vi.fn(() => Promise.reject(new Error('boom')));
    const failing = createAdBreaks({ platform });
    await failing.primeAdblock();
    expect(failing.placements.adblock).toBe(false);

    const bare = createAdBreaks({});
    await bare.primeAdblock();
    expect(bare.placements.adblock).toBe(false);
  });
});

describe('midgame break', () => {
  it('runs the next round at once when the policy says no (nothing is requested)', async () => {
    const { platform } = createFakePlatform();
    const analytics = createAnalytics();
    const adBreaks = createAdBreaks({ platform, analytics, placements: new AdPlacements() }); // not in a break
    const proceed = vi.fn();

    expect(adBreaks.runMidgameBreak(proceed)).toBe(false);

    expect(proceed).toHaveBeenCalledTimes(1);
    expect(platform.requestMidgameAd).not.toHaveBeenCalled();
    expect(analytics.track).not.toHaveBeenCalled();
  });

  it('runs the next round at once without ads available (no SDK, disabled environment)', () => {
    const { platform } = createFakePlatform({ adsAvailable: false });
    const adBreaks = createAdBreaks({ platform, placements: eligiblePlacements() });
    const proceed = vi.fn();

    expect(adBreaks.runMidgameBreak(proceed)).toBe(false);

    expect(proceed).toHaveBeenCalledTimes(1);
    expect(platform.requestMidgameAd).not.toHaveBeenCalled();
  });

  it('is a no-op wrapper without a platform at all', () => {
    const adBreaks = createAdBreaks({ placements: eligiblePlacements() });
    const proceed = vi.fn();

    expect(adBreaks.runMidgameBreak(proceed)).toBe(false);
    expect(proceed).toHaveBeenCalledTimes(1);
  });

  it('does not request while another ad is on screen', () => {
    const { platform } = createFakePlatform();
    platform.active = true;
    const adBreaks = createAdBreaks({ platform, placements: eligiblePlacements() });
    const proceed = vi.fn();

    expect(adBreaks.runMidgameBreak(proceed)).toBe(false);
    expect(proceed).toHaveBeenCalledTimes(1);
    expect(platform.requestMidgameAd).not.toHaveBeenCalled();
  });

  it('requests the ad and holds the next round until the request settled (shown)', async () => {
    const { platform, requests } = createFakePlatform();
    const analytics = createAnalytics();
    const adBreaks = createAdBreaks({ platform, analytics, placements: eligiblePlacements('win') });
    const proceed = vi.fn();

    expect(adBreaks.runMidgameBreak(proceed)).toBe(true);
    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1);
    expect(analytics.track).toHaveBeenCalledWith('ad_requested', { type: 'midgame', placement: 'round_win' });

    platform.emitAdState(true, 'midgame'); // the ad is on screen
    await vi.advanceTimersByTimeAsync(MIDGAME_START_WAIT_MS * 4); // however long it plays
    expect(proceed).not.toHaveBeenCalled();

    platform.emitAdState(false, 'midgame');
    requests.midgame[0]({ shown: true });
    await flush();

    expect(proceed).toHaveBeenCalledTimes(1);
    expect(analytics.track).toHaveBeenCalledWith('ad_result', { type: 'midgame', placement: 'round_win', shown: true, reason: undefined });
  });

  it('uses the retry placement after a lost round', () => {
    const { platform } = createFakePlatform();
    const analytics = createAnalytics();
    const adBreaks = createAdBreaks({ platform, analytics, placements: eligiblePlacements('loss') });

    adBreaks.runMidgameBreak(vi.fn());

    expect(analytics.track).toHaveBeenCalledWith('ad_requested', { type: 'midgame', placement: 'round_retry' });
  });

  it('goes on within a few microtasks when the request fails (no timer wait)', async () => {
    const { platform, requests } = createFakePlatform();
    const analytics = createAnalytics();
    const adBreaks = createAdBreaks({ platform, analytics, placements: eligiblePlacements() });
    const proceed = vi.fn();

    adBreaks.runMidgameBreak(proceed);
    requests.midgame[0]({ shown: false, reason: 'adCooldown' });
    await flush();

    expect(proceed).toHaveBeenCalledTimes(1);
    expect(analytics.track).toHaveBeenCalledWith('ad_result', { type: 'midgame', placement: 'round_win', shown: false, reason: 'adCooldown' });
    expect(vi.getTimerCount()).toBe(0); // the start-wait timer is cleaned up
  });

  it('does not hold the round for a request that never starts, and still records the late result', async () => {
    const { platform, requests } = createFakePlatform();
    const analytics = createAnalytics();
    const adBreaks = createAdBreaks({ platform, analytics, placements: eligiblePlacements() });
    const proceed = vi.fn();

    adBreaks.runMidgameBreak(proceed);
    await vi.advanceTimersByTimeAsync(MIDGAME_START_WAIT_MS - 1);
    expect(proceed).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2);
    expect(proceed).toHaveBeenCalledTimes(1);

    requests.midgame[0]({ shown: false, reason: 'timeout' });
    await flush();
    expect(proceed).toHaveBeenCalledTimes(1); // exactly once
    expect(analytics.track).toHaveBeenCalledWith('ad_result', expect.objectContaining({ type: 'midgame', shown: false, reason: 'timeout' }));
  });

  it('survives a platform that throws or rejects', async () => {
    const { platform } = createFakePlatform();
    platform.requestMidgameAd = vi.fn(() => { throw new Error('boom'); });
    const analytics = createAnalytics();
    const adBreaks = createAdBreaks({ platform, analytics, placements: eligiblePlacements() });
    const proceed = vi.fn();

    expect(adBreaks.runMidgameBreak(proceed)).toBe(true);
    await flush();

    expect(proceed).toHaveBeenCalledTimes(1);
    expect(analytics.track).toHaveBeenCalledWith('ad_result', expect.objectContaining({ shown: false, reason: 'other' }));
  });

  it('asks only once per break', async () => {
    const { platform, requests } = createFakePlatform();
    const adBreaks = createAdBreaks({ platform, placements: eligiblePlacements() });

    adBreaks.runMidgameBreak(vi.fn());
    requests.midgame[0]({ shown: false, reason: 'unfilled' });
    await flush();
    const second = vi.fn();
    expect(adBreaks.runMidgameBreak(second)).toBe(false);

    expect(second).toHaveBeenCalledTimes(1);
    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1);
  });
});

describe('rewarded request', () => {
  it('reports { rewarded: true } only for a finished ad and tells the policy', async () => {
    const { platform, requests } = createFakePlatform();
    const analytics = createAnalytics();
    const placements = eligiblePlacements('loss');
    const adBreaks = createAdBreaks({ platform, analytics, placements });

    const pending = adBreaks.requestRewarded('revive');
    expect(analytics.track).toHaveBeenCalledWith('ad_requested', { type: 'rewarded', placement: 'revive' });
    requests.rewarded[0]({ rewarded: true });

    await expect(pending).resolves.toEqual({ rewarded: true });
    expect(analytics.track).toHaveBeenCalledWith('ad_result', { type: 'rewarded', placement: 'revive', rewarded: true, reason: undefined });
    expect(placements.canRequestMidgame({ adsAvailable: true }).reason).toBe('rewarded-this-break');
  });

  it.each(['other', 'adblock', 'unfilled', 'timeout'])('gives nothing on %s', async (reason) => {
    const { platform, requests } = createFakePlatform();
    const analytics = createAnalytics();
    const adBreaks = createAdBreaks({ platform, analytics });

    const pending = adBreaks.requestRewarded('revive');
    requests.rewarded[0]({ rewarded: false, reason });

    await expect(pending).resolves.toEqual({ rewarded: false, reason });
    expect(analytics.track).toHaveBeenCalledWith('ad_result', { type: 'rewarded', placement: 'revive', rewarded: false, reason });
  });

  it('counts a rewarded ad that started but ended without a reward for the portal rule', async () => {
    const { platform, requests } = createFakePlatform();
    const placements = eligiblePlacements('loss');
    const adBreaks = createAdBreaks({ platform, placements });

    const pending = adBreaks.requestRewarded('revive');
    platform.emitAdState(true, 'rewarded');
    platform.emitAdState(false, 'rewarded');
    requests.rewarded[0]({ rewarded: false, reason: 'other' });
    await pending;

    expect(placements.canRequestMidgame({ adsAvailable: true }).reason).toBe('rewarded-this-break');
  });

  it('does not count a rewarded request that never showed anything', async () => {
    const { platform, requests } = createFakePlatform();
    const placements = eligiblePlacements('loss');
    const adBreaks = createAdBreaks({ platform, placements });

    const pending = adBreaks.requestRewarded('revive');
    requests.rewarded[0]({ rewarded: false, reason: 'adblock' });
    await pending;

    expect(placements.canRequestMidgame({ adsAvailable: true }).allowed).toBe(true);
  });

  it('refuses without ads, while an ad is active and while another rewarded request is open', async () => {
    const none = createFakePlatform({ adsAvailable: false });
    await expect(createAdBreaks({ platform: none.platform }).requestRewarded('revive'))
      .resolves.toEqual({ rewarded: false, reason: 'unavailable' });
    expect(none.platform.requestRewardedAd).not.toHaveBeenCalled();

    const busy = createFakePlatform();
    busy.platform.active = true;
    await expect(createAdBreaks({ platform: busy.platform }).requestRewarded('revive'))
      .resolves.toEqual({ rewarded: false, reason: 'busy' });

    const { platform, requests } = createFakePlatform();
    const adBreaks = createAdBreaks({ platform });
    const first = adBreaks.requestRewarded('revive');
    await expect(adBreaks.requestRewarded('revive')).resolves.toEqual({ rewarded: false, reason: 'busy' });
    requests.rewarded[0]({ rewarded: true });
    await expect(first).resolves.toEqual({ rewarded: true });
    expect(platform.requestRewardedAd).toHaveBeenCalledTimes(1);
  });

  it('survives a platform that throws', async () => {
    const { platform } = createFakePlatform();
    platform.requestRewardedAd = vi.fn(() => { throw new Error('boom'); });
    const adBreaks = createAdBreaks({ platform });

    await expect(adBreaks.requestRewarded('revive')).resolves.toEqual({ rewarded: false, reason: 'other' });
    // and the next request is not stuck behind a "busy" flag
    platform.requestRewardedAd = vi.fn(() => Promise.resolve({ rewarded: true }));
    await expect(adBreaks.requestRewarded('revive')).resolves.toEqual({ rewarded: true });
  });
});

describe('dispose', () => {
  it('stops listening to ad state changes', () => {
    const { platform, listeners } = createFakePlatform();
    const adBreaks = createAdBreaks({ platform });
    expect(listeners.size).toBe(1);

    adBreaks.dispose();
    expect(listeners.size).toBe(0);
  });
});
