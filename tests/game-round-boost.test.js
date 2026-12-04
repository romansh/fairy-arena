import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/core/Game.js';
import { AdPlacements, ROUND_BOOST_OFFER_SHOW_MS, ROUND_BOOST_RESULT_SHOW_MS } from '../src/systems/AdPlacements.js';
import { ROUND_BOOSTS } from '../src/meta/RoundBoosts.js';

// The rewarded round-boost cards on the round-clear overlay, with a fake platform whose rewarded
// requests the tests settle by hand (same approach as game-ads.test.js).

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
    _resetCombatLoop: vi.fn(function resetLike() { this._boostOffer = null; this._adBreakToken = null; }),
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

function clickOffer(game, offer = 'boost:power-shot') {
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

describe('round boost cards on the round-clear overlay', () => {
  it('shows one card per boost under the reward line when the ad policy allows a rewarded offer', async () => {
    const { game, win } = await createWinGame();
    win();
    const subtitle = overlaySubtitle(game);
    expect(subtitle).toContain('Pick a boost for round 2');
    for (const boost of ROUND_BOOSTS) {
      expect(subtitle).toContain(`data-offer="boost:${boost.id}"`);
      expect(subtitle).toContain(boost.title);
    }
    expect(subtitle).toContain(`boostOfferCountdown ${ROUND_BOOST_OFFER_SHOW_MS}ms`);
    expect(subtitle.indexOf('round-reward')).toBeLessThan(subtitle.indexOf('boost:'));
    expect(subtitle).not.toContain('Fairy Dust (x2)');
    expect(game.analytics.track).toHaveBeenCalledWith('round_boost_offered', { round: 2 });
  });

  it('is not shown without ads, with an adblock, or on the final celebration', async () => {
    for (const platformOptions of [{ adsAvailable: false }, { adblock: true }]) {
      const { game, win } = await createWinGame({ platformOptions });
      win();
      expect(overlaySubtitle(game)).not.toContain('boost:');
      expect(game._boostOffer).toBeFalsy();
    }
    const { game, win } = await createWinGame({ teamSize: 7 }); // round 5 of 5: mastery
    win();
    expect(game._startFinalVictoryCelebration).toHaveBeenCalled();
    expect(overlaySubtitle(game)).not.toContain('boost:');
  });

  it('a watched ad grants the picked boost for the next round; the overlay then moves on by itself', async () => {
    const { game, platform, requests, slot, win } = await createWinGame();
    win();
    clickOffer(game, 'boost:cloud-magnet');
    expect(platform.requestRewardedAd).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledWith('round_boost_picked', { round: 2, boost: 'cloud-magnet' });
    expect(game.analytics.track).toHaveBeenCalledWith('ad_requested', { type: 'rewarded', placement: 'round_boost' });
    // the picked card loads, the others are off
    expect(slot.innerHTML).toMatch(/data-offer="boost:cloud-magnet"[^>]*disabled aria-busy="true"/);
    expect(slot.innerHTML).toMatch(/data-offer="boost:power-shot"[^>]* disabled/);

    clickOffer(game, 'boost:power-shot'); // a second pick while the first one loads does nothing
    expect(platform.requestRewardedAd).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30000); // a long ad: the overlay waits for it
    expect(game._resetCombatLoop).not.toHaveBeenCalled();

    requests.rewarded[0]({ rewarded: true });
    await flush();
    expect(game._getRoundBoosts().pending?.id).toBe('cloud-magnet');
    expect(slot.innerHTML).toContain('Cloud Magnet: on for round 2');
    expect(game.analytics.track).toHaveBeenCalledWith('round_boost_granted', { round: 2, boost: 'cloud-magnet' });

    await vi.advanceTimersByTimeAsync(ROUND_BOOST_RESULT_SHOW_MS);
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(platform.requestMidgameAd).not.toHaveBeenCalled(); // no midgame in a break with a rewarded ad
    expect(game._getRoundNumber()).toBe(2);

    clickOffer(game); // the cards are gone: a late click does nothing
    expect(platform.requestRewardedAd).toHaveBeenCalledTimes(1);
  });

  it('a failed ad gives nothing: a neutral note, then the next round', async () => {
    const { game, requests, slot, win } = await createWinGame();
    win();
    clickOffer(game);
    requests.rewarded[0]({ rewarded: false, reason: 'unfilled' });
    await flush();

    expect(game._getRoundBoosts().pending).toBe(null);
    expect(slot.innerHTML).toContain('No ad available');

    // No ad was shown in this break, so the usual break ad may still be asked for.
    await vi.advanceTimersByTimeAsync(ROUND_BOOST_RESULT_SHOW_MS);
    expect(requests.midgame).toHaveLength(1);
    requests.midgame[0]({ shown: false, reason: 'adCooldown' });
    await flush();
    expect(game._getRoundNumber()).toBe(2);
  });

  it('without a click the overlay ends on its own timer; a click after that does nothing', async () => {
    const { game, platform, requests, win } = await createWinGame();
    win();
    await vi.advanceTimersByTimeAsync(ROUND_BOOST_OFFER_SHOW_MS);
    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1); // the usual break ad

    clickOffer(game); // the reset is under way
    expect(platform.requestRewardedAd).not.toHaveBeenCalled();

    requests.midgame[0]({ shown: false, reason: 'adCooldown' });
    await flush();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
  });

  it('ignores unknown boost ids', async () => {
    const { game, platform, win } = await createWinGame();
    win();
    clickOffer(game, 'boost:nope');
    expect(platform.requestRewardedAd).not.toHaveBeenCalled();
    expect(game._boostOffer.state).toBe('ready');
  });

  it('gives a captured mouse back for the cards and waits for the relock click in the next round', async () => {
    const { game, requests, win } = await createWinGame({ gameplaySec: 0 });
    game.input = { isPointerLocked: false, wantsPointerLock: true, isTouchDevice: false };
    vi.stubGlobal('document', { pointerLockElement: {} });
    try {
      win();
      expect(game._releasePointerLockForOverlayClick).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(ROUND_BOOST_OFFER_SHOW_MS);
      expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
      expect(game._awaitingRelockClick).toBe(true);
      expect(requests.rewarded).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the boost in the next round', () => {
  function createRoundGame() {
    const game = Object.create(Game.prototype);
    Object.assign(game, {
      combat: { setPlayerPushScale: vi.fn() },
      cloud: { setEnemyMagnet: vi.fn() },
      hud: { setBoostChip: vi.fn(), showCaptureAlert: vi.fn() },
    });
    return game;
  }

  it('starts with the round after the grant and ends with the round after that', () => {
    const game = createRoundGame();
    game._getRoundBoosts().grant('power-shot');

    expect(game._beginRoundBoost({ playing: true })?.id).toBe('power-shot');
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(1.5);
    expect(game.cloud.setEnemyMagnet).toHaveBeenLastCalledWith(false);
    expect(game.hud.setBoostChip.mock.calls.at(-1)[0]).toContain('Power Shot');
    expect(game._boostAnnouncement?.id).toBe('power-shot'); // said once the player flies

    expect(game._beginRoundBoost({ playing: true })).toBe(null);
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(1);
    expect(game.hud.setBoostChip).toHaveBeenLastCalledWith('');
  });

  it('announces the boost once the player is flying', () => {
    const game = createRoundGame();
    Object.assign(game, {
      startFlow: { isGameplayActive: () => true },
      player: { isDead: false },
      _roundResetPending: false,
      _freeSpectatorState: { active: false },
      scoring: { roundTime: 0 },
      _getTeamActiveCount: () => 3,
      _getCurrentTeamSize: () => 3,
    });
    game._getRoundBoosts().grant('power-shot');
    game._beginRoundBoost({ playing: true });
    expect(game.hud.showCaptureAlert).not.toHaveBeenCalled();
    game._maybeShowRoundCommentary();
    expect(game.hud.showCaptureAlert).toHaveBeenCalledWith('Power Shot: shots push 1.5x harder', '#ffd36b', 'commentary');
    game.hud.showCaptureAlert.mockClear();
    game._maybeShowRoundCommentary();
    expect(game.hud.showCaptureAlert).not.toHaveBeenCalledWith('Power Shot: shots push 1.5x harder', expect.anything(), expect.anything());
  });

  it('turns the cloud magnet on for its round', () => {
    const game = createRoundGame();
    game._getRoundBoosts().grant('cloud-magnet');
    game._beginRoundBoost({ playing: true });
    expect(game.cloud.setEnemyMagnet).toHaveBeenLastCalledWith(true);
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(1);
  });

  it('keeps a granted boost waiting through the title screen', () => {
    const game = createRoundGame();
    game._getRoundBoosts().grant('extra-life');
    expect(game._beginRoundBoost({ playing: false })).toBe(null);
    expect(game._beginRoundBoost({ playing: true })?.id).toBe('extra-life');
  });
});

describe('round boost policy', () => {
  it('allows one offer per won break, never after a loss or with no ads / adblock', () => {
    const placements = new AdPlacements();
    placements.setAdblock(false);
    expect(placements.canOfferRoundBoost({ adsAvailable: true }).allowed).toBe(false); // in play
    placements.noteRoundEnded('loss');
    expect(placements.canOfferRoundBoost({ adsAvailable: true }).reason).toBe('not-in-win-break');
    placements.noteRoundStarted();
    placements.noteRoundEnded('win');
    expect(placements.canOfferRoundBoost({ adsAvailable: false }).reason).toBe('ads-unavailable');
    expect(placements.canOfferRoundBoost({ adsAvailable: true }).allowed).toBe(true);
    placements.noteRoundBoostOffered();
    expect(placements.canOfferRoundBoost({ adsAvailable: true }).reason).toBe('already-offered');
    placements.noteRoundStarted();
    placements.noteRoundEnded('win');
    expect(placements.canOfferRoundBoost({ adsAvailable: true }).allowed).toBe(true);
    placements.setAdblock(true);
    expect(placements.canOfferRoundBoost({ adsAvailable: true }).reason).toBe('adblock');
  });
});
