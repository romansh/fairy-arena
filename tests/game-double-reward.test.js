import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/core/Game.js';
import { AdPlacements, DOUBLE_REWARD_OFFER_SHOW_MS, DOUBLE_REWARD_RESULT_SHOW_MS } from '../src/systems/AdPlacements.js';

// The rewarded "double the round's Fairy Dust" offer on the round-clear overlay, with a fake
// platform whose rewarded requests the tests settle by hand (same approach as game-ads.test.js).

function createFakePlatform({ adsAvailable = true, adblock = false } = {}) {
  const requests = { midgame: [], rewarded: [] };
  const platform = {
    init: vi.fn(() => Promise.resolve({ name: 'fake' })),
    adsAvailable: vi.fn(() => adsAvailable),
    hasAdblock: vi.fn(() => Promise.resolve(adblock)),
    isAdActive: vi.fn(() => false),
    gameplayStart: vi.fn(),
    gameplayStop: vi.fn(),
    happyTime: vi.fn(),
    reportProgress: vi.fn(),
    requestMidgameAd: vi.fn(() => new Promise((resolve) => { requests.midgame.push(resolve); })),
    requestRewardedAd: vi.fn(() => new Promise((resolve) => { requests.rewarded.push(resolve); })),
  };
  return { platform, requests };
}

async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

/** A game whose player team just cleared round 1 (`win()`), with the round overlay stubbed. */
async function createWinGame({ platformOptions, gameplaySec = 120, teamSize = 3 } = {}) {
  const fake = createFakePlatform(platformOptions);
  const game = Object.create(Game.prototype);
  const slot = { innerHTML: '' };
  const rewardLine = { innerHTML: '' };
  Object.assign(game, {
    platform: fake.platform,
    _platformReady: fake.platform.init(),
    analytics: { track: vi.fn(), trackOnce: vi.fn() },
    startFlow: { isGameplayActive: () => true, isHandoff: () => false, setRoundIntro: vi.fn(), setMeta: vi.fn() },
    hud: { showCaptureAlert: vi.fn(), showKillFeed: vi.fn(), playCoinAward: vi.fn(), updateRoundProgress: vi.fn(), showPointerLockHint: vi.fn() },
    _currentTeamSize: teamSize,
    runtimeTuning: { initialTeamSize: 3 },
    arenaConfig: { roundCount: 5 },
    _roundClearCounts: [0, 0, 0, 0, 0],
    _overlayQueue: [],
    _roundOverlay: {
      querySelector: (selector) => (selector.includes('rewarded-offer-slot') ? slot : selector.includes('round-reward') ? rewardLine : null),
    },
    _getTeamColorHex: () => '#ffeeaa',
    _spawnTreeFireworks: vi.fn(),
    _startFinalVictoryCelebration: vi.fn(),
    _persistRoundProgress: vi.fn(),
    _showRoundOverlay: vi.fn(),
    _hideRoundOverlay: vi.fn(),
    _resetCombatLoop: vi.fn(function resetLike() { this._doubleRewardOffer = null; this._adBreakToken = null; }),
    _releasePointerLockForOverlayClick: vi.fn(),
  });
  game._getAdBreaks();
  await game._adBreaks.primeAdblock();
  game._adBreaks.placements.noteRoundStarted();
  game._adBreaks.placements.addGameplayTime(gameplaySec);
  game._getMeta().beginRound();
  const win = () => game._handleFullTeamCapture(1);
  return { game, ...fake, slot, rewardLine, win };
}

function clickOffer(game, offer = 'double-reward') {
  const button = { disabled: false, dataset: { offer }, blur: vi.fn() };
  game._handleRoundOverlayClick({ target: { closest: () => button }, preventDefault: vi.fn(), stopPropagation: vi.fn() });
  return button;
}

function overlaySubtitle(game) {
  return game._showRoundOverlay.mock.calls.at(-1)?.[1] ?? '';
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('double reward offer on the round-clear overlay', () => {
  it('shows one button under the reward line when the ad policy allows a rewarded offer', async () => {
    const { game, win } = await createWinGame();
    win();
    const subtitle = overlaySubtitle(game);
    expect(subtitle).toContain('data-offer="double-reward"');
    expect(subtitle).toContain('Watch an ad: +20 Fairy Dust');
    expect(subtitle.indexOf('round-reward')).toBeLessThan(subtitle.indexOf('double-reward'));
    expect(game.analytics.track).toHaveBeenCalledWith('double_reward_offered', { round: 1, amount: 20 });
  });

  it('is not shown without ads, with an adblock, or on the final celebration', async () => {
    for (const platformOptions of [{ adsAvailable: false }, { adblock: true }]) {
      const { game, win } = await createWinGame({ platformOptions });
      win();
      expect(overlaySubtitle(game)).not.toContain('double-reward');
      expect(game._doubleRewardOffer).toBeFalsy();
    }
    const { game, win } = await createWinGame({ teamSize: 7 }); // round 5 of 5: mastery
    win();
    expect(game._startFinalVictoryCelebration).toHaveBeenCalled();
    expect(overlaySubtitle(game)).not.toContain('double-reward');
  });

  it('a watched ad doubles the reward on screen, the button goes and the overlay moves on by itself', async () => {
    const { game, platform, requests, slot, rewardLine, win } = await createWinGame();
    win();
    clickOffer(game);
    expect(platform.requestRewardedAd).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledWith('ad_requested', { type: 'rewarded', placement: 'double_reward' });
    expect(slot.innerHTML).toContain('aria-busy');

    await vi.advanceTimersByTimeAsync(30000); // a long ad: the overlay waits for it
    expect(game._resetCombatLoop).not.toHaveBeenCalled();

    requests.rewarded[0]({ rewarded: true });
    await flush();
    expect(game._getMeta().profile.balance).toBe(40);
    expect(rewardLine.innerHTML).toContain('+40 Fairy Dust (x2)');
    expect(slot.innerHTML).toBe('');

    await vi.advanceTimersByTimeAsync(DOUBLE_REWARD_RESULT_SHOW_MS);
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(platform.requestMidgameAd).not.toHaveBeenCalled(); // no midgame in a break with a rewarded ad
    expect(game._getRoundNumber()).toBe(2);

    clickOffer(game); // the button is gone: a late click does nothing
    expect(platform.requestRewardedAd).toHaveBeenCalledTimes(1);
  });

  it('a failed ad gives nothing: a neutral note, then the next round', async () => {
    const { game, requests, slot, win } = await createWinGame();
    win();
    clickOffer(game);
    requests.rewarded[0]({ rewarded: false, reason: 'unfilled' });
    await flush();

    expect(game._getMeta().profile.balance).toBe(20);
    expect(game.getLastRoundReward().doubled).toBe(false);
    expect(slot.innerHTML).toContain('No ad available');

    // No ad was shown in this break, so the usual break ad may still be asked for.
    await vi.advanceTimersByTimeAsync(DOUBLE_REWARD_RESULT_SHOW_MS);
    expect(requests.midgame).toHaveLength(1);
    requests.midgame[0]({ shown: false, reason: 'adCooldown' });
    await flush();
    expect(game._getRoundNumber()).toBe(2);
  });

  it('without a click the overlay ends on its own timer; a click after that does nothing', async () => {
    const { game, platform, requests, win } = await createWinGame();
    win();
    await vi.advanceTimersByTimeAsync(DOUBLE_REWARD_OFFER_SHOW_MS);
    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1); // the usual break ad

    clickOffer(game); // the reset is under way
    expect(platform.requestRewardedAd).not.toHaveBeenCalled();

    requests.midgame[0]({ shown: false, reason: 'adCooldown' });
    await flush();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
  });

  it('gives a captured mouse back for the button and waits for the relock click in the next round', async () => {
    const { game, requests, win } = await createWinGame({ gameplaySec: 0 });
    game.input = { isPointerLocked: false, wantsPointerLock: true, isTouchDevice: false };
    vi.stubGlobal('document', { pointerLockElement: {} });
    try {
      win();
      expect(game._releasePointerLockForOverlayClick).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(DOUBLE_REWARD_OFFER_SHOW_MS);
      expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
      expect(game._awaitingRelockClick).toBe(true);
      expect(requests.rewarded).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('double reward policy', () => {
  it('allows one offer per won break, never after a loss or with no ads / adblock', () => {
    const placements = new AdPlacements();
    placements.setAdblock(false);
    expect(placements.canOfferDoubleReward({ adsAvailable: true }).allowed).toBe(false); // in play
    placements.noteRoundEnded('loss');
    expect(placements.canOfferDoubleReward({ adsAvailable: true }).reason).toBe('not-in-win-break');
    placements.noteRoundStarted();
    placements.noteRoundEnded('win');
    expect(placements.canOfferDoubleReward({ adsAvailable: false }).reason).toBe('ads-unavailable');
    expect(placements.canOfferDoubleReward({ adsAvailable: true }).allowed).toBe(true);
    placements.noteDoubleRewardOffered();
    expect(placements.canOfferDoubleReward({ adsAvailable: true }).reason).toBe('already-offered');
    placements.noteRoundStarted();
    placements.noteRoundEnded('win');
    expect(placements.canOfferDoubleReward({ adsAvailable: true }).allowed).toBe(true);
    placements.setAdblock(true);
    expect(placements.canOfferDoubleReward({ adsAvailable: true }).reason).toBe('adblock');
  });
});
