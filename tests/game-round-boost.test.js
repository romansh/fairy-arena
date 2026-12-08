import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/core/Game.js';
import { AdPlacements, ROUND_BOOST_OFFER_SHOW_MS, ROUND_BOOST_RESULT_SHOW_MS, ROUND_BOOST_SECOND_SHOW_MS } from '../src/systems/AdPlacements.js';
import { ROUND_BOOSTS } from '../src/meta/RoundBoosts.js';

// The round-boost cards on the round-clear overlay (one free pick, a second boost for an ad), with
// a fake platform whose rewarded requests the tests settle by hand (same approach as game-ads.test.js).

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

function grantedIds(game) {
  return game._getRoundBoosts().granted.map((boost) => boost.id);
}

describe('round boost cards on the round-clear overlay', () => {
  it('shows the free cards under the reward line after every won round, with or without ads', async () => {
    for (const platformOptions of [{}, { adsAvailable: false }, { adblock: true }]) {
      const { game, win } = await createWinGame({ platformOptions });
      win();
      const subtitle = overlaySubtitle(game);
      expect(subtitle).toContain('Pick a boost for round 2');
      for (const boost of ROUND_BOOSTS) {
        expect(subtitle).toContain(`data-offer="boost:${boost.id}"`);
        expect(subtitle).toContain(boost.title);
      }
      expect(subtitle.match(/>Free</g)).toHaveLength(3);
      expect(subtitle).not.toContain('Watch ad');
      expect(subtitle).toContain(`boostOfferCountdown ${ROUND_BOOST_OFFER_SHOW_MS}ms`);
      expect(subtitle.indexOf('round-reward')).toBeLessThan(subtitle.indexOf('boost:'));
      expect(game.analytics.track).toHaveBeenCalledWith('round_boost_offered', { round: 2, paid: false });
    }
  });

  it('is not shown on the final celebration', async () => {
    const { game, win } = await createWinGame({ teamSize: 7 }); // round 5 of 5: mastery
    win();
    expect(game._startFinalVictoryCelebration).toHaveBeenCalled();
    expect(overlaySubtitle(game)).not.toContain('boost:');
    expect(game._boostOffer).toBeFalsy();
  });

  it('without ads a free pick is granted at once and the overlay moves on shortly', async () => {
    const { game, platform, slot, win } = await createWinGame({ platformOptions: { adsAvailable: false } });
    win();
    clickOffer(game, 'boost:power-shot');
    expect(platform.requestRewardedAd).not.toHaveBeenCalled();
    expect(grantedIds(game)).toEqual(['power-shot']);
    expect(game._getRoundBoosts().grantedRound).toBe(2);
    expect(slot.innerHTML).toContain('Power Shot: on for round 2');
    expect(game.analytics.track).toHaveBeenCalledWith('round_boost_picked', { round: 2, boost: 'power-shot', paid: false });

    clickOffer(game, 'boost:extra-life'); // the cards are gone: a second click does nothing
    expect(grantedIds(game)).toEqual(['power-shot']);

    await vi.advanceTimersByTimeAsync(ROUND_BOOST_RESULT_SHOW_MS);
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game._getRoundNumber()).toBe(2);
  });

  it('with ads the two cards left are offered for an ad; a watched ad adds the second boost', async () => {
    const { game, platform, requests, slot, win } = await createWinGame();
    win();
    clickOffer(game, 'boost:power-shot');
    expect(grantedIds(game)).toEqual(['power-shot']);
    expect(slot.innerHTML).toContain('Add a second boost?');
    expect(slot.innerHTML).toMatch(/data-offer="boost:power-shot"[^>]* disabled[^>]*>(?:(?!<\/button>).)*✓ Yours/);
    expect(slot.innerHTML.match(/▶ Watch ad/g)).toHaveLength(2);
    expect(slot.innerHTML).toContain(`boostOfferCountdown ${ROUND_BOOST_SECOND_SHOW_MS}ms`);
    expect(game.analytics.track).toHaveBeenCalledWith('round_boost_offered', { round: 2, paid: true });

    clickOffer(game, 'boost:power-shot'); // the free pick is not offered again
    expect(platform.requestRewardedAd).not.toHaveBeenCalled();

    clickOffer(game, 'boost:cloud-magnet');
    expect(platform.requestRewardedAd).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledWith('round_boost_picked', { round: 2, boost: 'cloud-magnet', paid: true });
    expect(game.analytics.track).toHaveBeenCalledWith('ad_requested', { type: 'rewarded', placement: 'round_boost' });
    expect(slot.innerHTML).toMatch(/data-offer="boost:cloud-magnet"[^>]*disabled aria-busy="true"/);

    clickOffer(game, 'boost:extra-life'); // a second ad pick while the first one loads does nothing
    expect(platform.requestRewardedAd).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30000); // a long ad: the overlay waits for it
    expect(game._resetCombatLoop).not.toHaveBeenCalled();

    requests.rewarded[0]({ rewarded: true });
    await flush();
    expect(grantedIds(game)).toEqual(['power-shot', 'cloud-magnet']);
    expect(slot.innerHTML).toContain('Power Shot + Cloud Magnet: on for round 2');
    expect(game.analytics.track).toHaveBeenCalledWith('round_boost_granted', { round: 2, boost: 'cloud-magnet', paid: true });

    await vi.advanceTimersByTimeAsync(ROUND_BOOST_RESULT_SHOW_MS);
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(platform.requestMidgameAd).not.toHaveBeenCalled(); // no midgame in a break with a rewarded ad
    expect(game._getRoundNumber()).toBe(2);
  });

  it('a failed ad keeps the free boost: a note, then the next round', async () => {
    const { game, requests, slot, win } = await createWinGame();
    win();
    clickOffer(game, 'boost:power-shot');
    clickOffer(game, 'boost:extra-life');
    requests.rewarded[0]({ rewarded: false, reason: 'unfilled' });
    await flush();

    expect(grantedIds(game)).toEqual(['power-shot']);
    expect(slot.innerHTML).toContain('No ad available');
    expect(slot.innerHTML).toContain('Power Shot: on for round 2');

    // No ad was shown in this break, so the usual break ad may still be asked for.
    await vi.advanceTimersByTimeAsync(ROUND_BOOST_RESULT_SHOW_MS);
    expect(requests.midgame).toHaveLength(1);
    requests.midgame[0]({ shown: false, reason: 'adCooldown' });
    await flush();
    expect(game._getRoundNumber()).toBe(2);
  });

  it('the offer of a second boost runs out on its own timer', async () => {
    const { game, platform, requests, win } = await createWinGame();
    win();
    clickOffer(game, 'boost:extra-life');
    await vi.advanceTimersByTimeAsync(ROUND_BOOST_SECOND_SHOW_MS);
    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1);
    clickOffer(game, 'boost:power-shot'); // too late
    expect(platform.requestRewardedAd).not.toHaveBeenCalled();
    requests.midgame[0]({ shown: false, reason: 'adCooldown' });
    await flush();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(grantedIds(game)).toEqual(['extra-life']);
  });

  it('an unanswered pick gives Extra Life when the overlay ends; a click after that does nothing', async () => {
    const { game, platform, requests, win } = await createWinGame();
    win();
    await vi.advanceTimersByTimeAsync(ROUND_BOOST_OFFER_SHOW_MS);
    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1); // the usual break ad

    clickOffer(game, 'boost:power-shot'); // the reset is under way
    expect(platform.requestRewardedAd).not.toHaveBeenCalled();

    requests.midgame[0]({ shown: false, reason: 'adCooldown' });
    await flush();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(grantedIds(game)).toEqual(['extra-life']);
    expect(game._getRoundBoosts().grantedRound).toBe(2);
    expect(game.analytics.track).toHaveBeenCalledWith('round_boost_picked', { round: 2, boost: 'extra-life', paid: false, auto: true });
  });

  describe('after the free pick', () => {
    // performance.now is not faked by vi.useFakeTimers: the skip delay reads this clock instead.
    let clock = 1000;
    beforeEach(() => {
      clock = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
    });

    it('without ads: a click or Space goes on at once (not before the pick, not on a double click)', async () => {
      const { game, slot, win } = await createWinGame({ platformOptions: { adsAvailable: false } });
      win();
      expect(game._completeRoundResetClickToContinue()).toBe(false); // the free pick must not be thrown away

      clickOffer(game, 'boost:power-shot');
      expect(slot.innerHTML).toContain('Power Shot: on for round 2');
      expect(slot.innerHTML).toContain('Click or press Space to continue');
      expect(game._roundResetClickOnly).toBe(true);

      clock += 399; // the second click of a double click on the card
      expect(game._completeRoundResetClickToContinue()).toBe(false);

      clock += 1;
      expect(game._completeRoundResetClickToContinue()).toBe(true);
      expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
      expect(game._getRoundNumber()).toBe(2);
      await vi.advanceTimersByTimeAsync(ROUND_BOOST_RESULT_SHOW_MS); // the overlay timer is gone with it
      expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    });

    it('says "Tap to continue" on touch', async () => {
      const { game, slot, win } = await createWinGame({ platformOptions: { adsAvailable: false } });
      game.input = { isTouchDevice: true };
      win();
      clickOffer(game, 'boost:power-shot');
      expect(slot.innerHTML).toContain('Tap to continue');
    });

    it('with ads: a click next to the "Watch ad" cards declines them; the break ad is announced, nothing left to click', async () => {
      const { game, platform, requests, slot, win } = await createWinGame();
      win();
      clickOffer(game, 'boost:power-shot');
      expect(slot.innerHTML).toContain('No thanks? Click anywhere or press Space');

      clock += 400;
      expect(game._completeRoundResetClickToContinue()).toBe(true);
      expect(platform.requestRewardedAd).not.toHaveBeenCalled();
      expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1);
      expect(game._resetCombatLoop).not.toHaveBeenCalled();

      const [title, subtitle] = game._showRoundOverlay.mock.calls.at(-1);
      expect(title).toBe('ROUND 2');
      expect(subtitle).toContain('Short ad break');
      expect(subtitle).toContain('Power Shot: on for round 2');
      expect(subtitle).not.toContain('data-role="rewarded-offer"');
      expect(game._boostOffer.state).toBe('done');

      requests.midgame[0]({ shown: true });
      await flush();
      expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
      expect(grantedIds(game)).toEqual(['power-shot']);
    });

    it('no skip while the second boost\'s ad is loading', async () => {
      const { game, requests, win } = await createWinGame();
      win();
      clickOffer(game, 'boost:power-shot');
      clickOffer(game, 'boost:extra-life');
      clock += 5000;
      expect(game._completeRoundResetClickToContinue()).toBe(false);
      expect(game._resetCombatLoop).not.toHaveBeenCalled();

      requests.rewarded[0]({ rewarded: true });
      await flush();
      expect(game._completeRoundResetClickToContinue()).toBe(true); // the note can be skipped
    });
  });

  it('while the break ad is requested, the unanswered cards are settled and the card says an ad is coming', async () => {
    const { game, requests, win } = await createWinGame();
    win();
    await vi.advanceTimersByTimeAsync(ROUND_BOOST_OFFER_SHOW_MS);
    expect(requests.midgame).toHaveLength(1);

    // Before the ad: the default boost is already given, the cards are gone.
    expect(grantedIds(game)).toEqual(['extra-life']);
    expect(game._boostOffer.state).toBe('done');
    const [title, subtitle] = game._showRoundOverlay.mock.calls.at(-1);
    expect(title).toBe('ROUND 2');
    expect(subtitle).toContain('Extra Life: on for round 2');
    expect(subtitle).toContain('Short ad break');
    expect(subtitle).not.toContain('data-role="rewarded-offer"');

    requests.midgame[0]({ shown: true });
    await flush();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(grantedIds(game)).toEqual(['extra-life']); // not granted twice
  });

  it('ignores unknown boost ids', async () => {
    const { game, platform, win } = await createWinGame();
    win();
    clickOffer(game, 'boost:nope');
    expect(platform.requestRewardedAd).not.toHaveBeenCalled();
    expect(game._boostOffer.state).toBe('free');
    expect(grantedIds(game)).toEqual([]);
  });

  describe('a captured mouse', () => {
    async function createLockedWinGame({ locked = true, ...options } = {}) {
      const setup = await createWinGame({ gameplaySec: 0, ...options });
      setup.game.input = { isPointerLocked: locked, wantsPointerLock: true, isTouchDevice: false };
      setup.game._pointerLockHeldThisRound = true;
      vi.spyOn(setup.game, '_requestPointerLockFromUserGesture').mockReturnValue(true);
      return setup;
    }

    it('stays captured while the cards are up: the next round starts without a PLAY click', async () => {
      const { game, requests, win } = await createLockedWinGame();
      win();
      expect(game._releasePointerLockForOverlayClick).not.toHaveBeenCalled(); // the game's own cursor picks
      await vi.advanceTimersByTimeAsync(ROUND_BOOST_OFFER_SHOW_MS);
      expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
      expect(game._awaitingRelockClick).toBeFalsy();
      expect(requests.rewarded).toHaveLength(0);
    });

    it('that got away while the cards were up (Esc) makes the next round wait for the PLAY click', async () => {
      const { game, win } = await createLockedWinGame();
      win();
      game.input.isPointerLocked = false;
      await vi.advanceTimersByTimeAsync(ROUND_BOOST_OFFER_SHOW_MS);
      expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
      expect(game._awaitingRelockClick).toBe(true);
      expect(game._controlWait).toEqual({ kind: 'lock', revive: false });
    });

    it('that got away is taken back by the free pick when nothing else is left to click', async () => {
      const { game, win } = await createLockedWinGame({ locked: false, platformOptions: { adsAvailable: false } });
      win();
      clickOffer(game, 'boost:power-shot');
      expect(game._requestPointerLockFromUserGesture).toHaveBeenCalledTimes(1);
    });

    it('is not asked for while the second boost is offered for an ad', async () => {
      const { game, win } = await createLockedWinGame({ locked: false });
      win();
      clickOffer(game, 'boost:power-shot');
      expect(game._requestPointerLockFromUserGesture).not.toHaveBeenCalled();
    });

    it('is not asked for by a pick of a player who never had it (cursor-follow, keyboard)', async () => {
      const { game, win } = await createLockedWinGame({ locked: false, platformOptions: { adsAvailable: false } });
      game._pointerLockHeldThisRound = false;
      win();
      clickOffer(game, 'boost:power-shot');
      expect(game._requestPointerLockFromUserGesture).not.toHaveBeenCalled();
    });
  });
});

describe('the boosts in the next round', () => {
  function createRoundGame(round = 2) {
    const game = Object.create(Game.prototype);
    Object.assign(game, {
      combat: { setPlayerPushScale: vi.fn() },
      cloud: { setEnemyMagnet: vi.fn() },
      hud: { setBoostChip: vi.fn(), showCaptureAlert: vi.fn() },
      round,
      _getRoundNumber() { return this.round; },
    });
    return game;
  }

  const ids = (boosts) => boosts.map((boost) => boost.id);

  it('are active in their round, stay for its retries and end when another round starts', () => {
    const game = createRoundGame(2);
    game._getRoundBoosts().grant('power-shot', 2);

    expect(ids(game._beginRoundBoost({ playing: true }))).toEqual(['power-shot']);
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(1.5);
    expect(game.cloud.setEnemyMagnet).toHaveBeenLastCalledWith(false);
    expect(game.hud.setBoostChip.mock.calls.at(-1)[0]).toContain('Power Shot');
    expect(ids(game._boostAnnouncement)).toEqual(['power-shot']); // said once the player flies

    expect(ids(game._beginRoundBoost({ playing: true }))).toEqual(['power-shot']); // a retry after a loss

    game.round = 3;
    expect(game._beginRoundBoost({ playing: true })).toEqual([]);
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(1);
    expect(game.hud.setBoostChip).toHaveBeenLastCalledWith('');
    expect(game._boostAnnouncement).toBe(null);
  });

  it('announces the boost once the player is flying', () => {
    const game = createRoundGame(2);
    Object.assign(game, {
      startFlow: { isGameplayActive: () => true },
      player: { isDead: false },
      _roundResetPending: false,
      _freeSpectatorState: { active: false },
      scoring: { roundTime: 0 },
      _getTeamActiveCount: () => 3,
      _getCurrentTeamSize: () => 3,
    });
    game._getRoundBoosts().grant('power-shot', 2);
    game._beginRoundBoost({ playing: true });
    expect(game.hud.showCaptureAlert).not.toHaveBeenCalled();
    game._maybeShowRoundCommentary();
    expect(game.hud.showCaptureAlert).toHaveBeenCalledWith('Power Shot: shots push 1.5x harder', '#ffd36b', 'commentary');
    game.hud.showCaptureAlert.mockClear();
    game._maybeShowRoundCommentary();
    expect(game.hud.showCaptureAlert).not.toHaveBeenCalledWith('Power Shot: shots push 1.5x harder', expect.anything(), expect.anything());
  });

  it('apply two boosts together', () => {
    const game = createRoundGame(4);
    Object.assign(game, {
      startFlow: { isGameplayActive: () => true },
      player: { isDead: false },
      _roundResetPending: false,
      _freeSpectatorState: { active: false },
    });
    game._getRoundBoosts().grant('power-shot', 4);
    game._getRoundBoosts().grant('cloud-magnet', 4);
    game._beginRoundBoost({ playing: true });
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(1.5);
    expect(game.cloud.setEnemyMagnet).toHaveBeenLastCalledWith(true);
    const chip = game.hud.setBoostChip.mock.calls.at(-1)[0];
    expect(chip).toContain('Power Shot');
    expect(chip).toContain('Cloud Magnet');
    game._maybeShowRoundCommentary();
    expect(game.hud.showCaptureAlert).toHaveBeenCalledWith('Boosts on: Power Shot + Cloud Magnet', '#ffd36b', 'commentary');
  });

  it('turns the cloud magnet on for its round', () => {
    const game = createRoundGame(2);
    game._getRoundBoosts().grant('cloud-magnet', 2);
    game._beginRoundBoost({ playing: true });
    expect(game.cloud.setEnemyMagnet).toHaveBeenLastCalledWith(true);
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(1);
  });

  it('keep waiting through the title screen', () => {
    const game = createRoundGame(2);
    game._getRoundBoosts().grant('extra-life', 2);
    expect(game._beginRoundBoost({ playing: false })).toEqual([]);
    expect(ids(game._beginRoundBoost({ playing: true }))).toEqual(['extra-life']);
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
