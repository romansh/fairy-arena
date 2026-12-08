import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Game } from '../src/core/Game.js';
import { LOSS_SCREEN_AUTO_CONTINUE_SEC } from '../src/constants.js';
import { REVIVE_OFFER_COUNTDOWN_SEC } from '../src/systems/AdPlacements.js';

// Game wiring of the ad placements: midgame ads at round breaks and the rewarded revive on the
// loss screen, with a fake platform whose ad requests the tests settle by hand.

function createFakePlatform({ adsAvailable = true, adblock = false } = {}) {
  const requests = { midgame: [], rewarded: [] };
  const listeners = new Set();
  const platform = {
    init: vi.fn(() => Promise.resolve({ name: 'fake' })),
    adsAvailable: vi.fn(() => adsAvailable),
    hasAdblock: vi.fn(() => Promise.resolve(adblock)),
    isAdActive: vi.fn(() => platform.active),
    active: false,
    gameplayStart: vi.fn(),
    gameplayStop: vi.fn(),
    happyTime: vi.fn(),
    reportProgress: vi.fn(),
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
  return { platform, requests };
}

async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

/**
 * A game in the middle of a round with the parts the round flow touches stubbed. The ad policy is
 * the real one (Game builds it from the fake platform); gameplaySec is what the session has played.
 */
async function createAdGame({ platformOptions, gameplaySec = 120, noPlatform = false } = {}) {
  const fake = createFakePlatform(platformOptions);
  const game = Object.create(Game.prototype);
  const slot = { innerHTML: '' };
  const countdownEl = { textContent: '' };
  Object.assign(game, {
    platform: noPlatform ? undefined : fake.platform,
    _platformReady: noPlatform ? undefined : fake.platform.init(),
    analytics: { track: vi.fn(), trackOnce: vi.fn() },
    audio: { play: vi.fn(), playAtDistance: vi.fn(), setMusicState: vi.fn() },
    particles: { emit: vi.fn() },
    juice: { addScreenShake: vi.fn() },
    weapon: { cleanup: vi.fn() },
    renderer: { startDeathBeat: vi.fn(), setCameraMode: vi.fn(), resetCameraState: vi.fn() },
    respawnFlow: { beginDeathBeat: vi.fn(), reset: vi.fn() },
    startFlow: { isGameplayActive: () => true, isHandoff: () => false, setRoundIntro: vi.fn(), beginHandoff: vi.fn(), resetToAttract: vi.fn() },
    cloud: { position: new THREE.Vector3(5, 5, 5), setFaceCalm: vi.fn(), reset: vi.fn() },
    scoring: { resetRound: vi.fn(), resetSession: vi.fn() },
    hud: {
      setLives: vi.fn(),
      pulseLives: vi.fn(),
      updateCloudCatchSummary: vi.fn(),
      updateRoundProgress: vi.fn(),
      showCaptureAlert: vi.fn(),
      showKillFeed: vi.fn(),
      showPointerLockHint: vi.fn(),
    },
    player: {
      isDead: false,
      isInvulnerable: false,
      color: 0x00ffff,
      position: new THREE.Vector3(1, 2, 3),
      mesh: { visible: true },
      onDeath: vi.fn(function onDeath() { this.isDead = true; }),
    },
    teamCloudCaptures: { 0: 0, 1: 0 },
    _currentTeamSize: 3,
    runtimeTuning: { initialTeamSize: 3 },
    arenaConfig: { roundCount: 5 },
    _roundClearCounts: [0, 0, 0, 0, 0],
    _roundDurationSec: 180,
    _roundTimeRemainingSec: 100,
    _overlayQueue: [],
    _respawnTimers: new Map(),
    _lastTime: 0,
    _roundOverlay: {
      querySelector: (selector) => (selector.includes('rewarded-offer-slot') ? slot : countdownEl),
    },
    _showRoundOverlay: vi.fn(),
    _hideRoundOverlay: vi.fn(),
    _doRespawn: vi.fn((entity) => { entity.isDead = false; }),
    _persistRoundProgress: vi.fn(),
    _stopFinalVictoryCelebration: vi.fn(),
    _clearKnockbackTrails: vi.fn(),
    _startRoundDifficulty: vi.fn(),
    _resetCloudCatchSummary: vi.fn(),
    _updateTeamObjectivesUI: vi.fn(),
    _releasePointerLockForOverlayClick: vi.fn(),
  });
  // Let the early adblock check settle, then give the session its play time.
  game._getAdBreaks();
  await game._adBreaks?.primeAdblock();
  game._adBreaks?.placements.noteRoundStarted();
  game._adBreaks?.placements.addGameplayTime(gameplaySec);
  return { game, ...fake, slot, countdownEl };
}

/** Plays through the last life: the loss screen is up (the countdown is armed). */
function loseTheRound(game) {
  game._lives = null;
  game._getLives().lives = 1;
  game._onPlayerCaughtByCloud();
}

/**
 * A loss with no revive offer on the loss screen: the team's safety-net loss (only a loss to the
 * cloud offers the revive). Between two rounds there is either the revive offer or a midgame ad.
 */
function loseTheRoundWithoutOffer(game) {
  game._lives = null;
  game._getLives().lives = 0;
  game._scheduleRoundLoss('team');
}

/** What the player's click on the revive button does. */
function clickReviveButton(game) {
  const button = { disabled: false, dataset: { offer: 'revive' }, blur: vi.fn() };
  const event = { target: { closest: vi.fn(() => button) }, preventDefault: vi.fn(), stopPropagation: vi.fn() };
  game._handleRoundOverlayClick(event);
  return { button, event };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('midgame ad at a won round', () => {
  async function winBreak(setup) {
    const ctx = await createAdGame(setup);
    const { game } = ctx;
    game._notePlatformRoundWin(1, 5, false);
    const beforeReset = vi.fn();
    game._scheduleRoundReset('ROUND 2', '', 2800, { rebuildBots: true, resetScore: false, resetTeamSize: false, autoStartRound: true }, beforeReset, {});
    return { ...ctx, beforeReset };
  }

  it('requests the ad when the round break is over and starts the next round only after the request settled', async () => {
    const { game, platform, requests, beforeReset } = await winBreak();
    game._resetCombatLoop = vi.fn();
    expect(platform.requestMidgameAd).not.toHaveBeenCalled(); // the player gets to see the win first

    await vi.advanceTimersByTimeAsync(2800);

    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledWith('ad_requested', { type: 'midgame', placement: 'round_win' });
    expect(game._resetCombatLoop).not.toHaveBeenCalled();
    expect(beforeReset).not.toHaveBeenCalled();
    expect(game._roundResetPending).toBe(true); // the round stays over, nothing runs under the ad

    platform.emitAdState(true, 'midgame');
    await vi.advanceTimersByTimeAsync(20000); // a long ad: the plain setTimeout reset must not fire under it
    expect(game._resetCombatLoop).not.toHaveBeenCalled();

    platform.emitAdState(false, 'midgame');
    requests.midgame[0]({ shown: true });
    await flush();

    expect(beforeReset).toHaveBeenCalledTimes(1);
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game._resetCombatLoop).toHaveBeenCalledWith({ rebuildBots: true, resetScore: false, resetTeamSize: false, autoStartRound: true });
    expect(game.analytics.track).toHaveBeenCalledWith('ad_result', expect.objectContaining({ type: 'midgame', placement: 'round_win', shown: true }));
  });

  it('an ad that took the captured mouse: the overlay is not frozen, the next round waits behind ROUND N / PLAY', async () => {
    const { game, platform, requests } = await winBreak();
    game._resetCombatLoop = vi.fn();
    game.input = { isTouchDevice: false, isPointerLocked: true, wantsPointerLock: true, resetPointerState: vi.fn() };
    game._pointerLockHeldThisRound = true;
    game._syncPauseButton = vi.fn();
    game._refreshPauseMenuSettings = vi.fn();
    game._attachPlatformAudioHooks(); // the game hears the ad start and end (_handleAdState)
    await vi.advanceTimersByTimeAsync(2800);

    expect(game._releasePointerLockForOverlayClick).not.toHaveBeenCalled(); // captured until the ad is on
    platform.emitAdState(true, 'midgame');
    expect(game._releasePointerLockForOverlayClick).toHaveBeenCalledTimes(1); // the ad's buttons need the real cursor
    game.input.isPointerLocked = false; // the lock is gone
    platform.emitAdState(false, 'midgame');
    expect(game._awaitingRelockClick).toBeFalsy(); // still in the break: nothing to hold yet

    requests.midgame[0]({ shown: true });
    await flush();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game._awaitingRelockClick).toBe(true);
    expect(game._controlWait).toEqual({ kind: 'lock', revive: false });
    expect(game._isGamePaused()).toBe(true);

    // the click gets the lock back: play
    game.input.isPointerLocked = true;
    game._handlePointerLockChange(true);
    game._updateControlWait();
    expect(game._isGamePaused()).toBe(false);
    expect(game._controlWait).toBeNull();
  });

  it('a captured mouse that kept its lock starts the next round straight away', async () => {
    const { game, requests } = await winBreak();
    game._resetCombatLoop = vi.fn();
    game.input = { isTouchDevice: false, isPointerLocked: true, wantsPointerLock: true };
    game._pointerLockHeldThisRound = true;
    await vi.advanceTimersByTimeAsync(2800);
    requests.midgame[0]({ shown: false, reason: 'adCooldown' });
    await flush();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game._awaitingRelockClick).toBeFalsy();
  });

  it('adds no delay when the ad is not shown: the next round starts within the same task', async () => {
    const { game, platform, requests } = await winBreak();
    game._resetCombatLoop = vi.fn();
    await vi.advanceTimersByTimeAsync(2800);
    requests.midgame[0]({ shown: false, reason: 'adCooldown' });
    await flush();

    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not request in the first break while the session has less than 45 s of play', async () => {
    const { game, platform } = await winBreak({ gameplaySec: 44 });
    game._resetCombatLoop = vi.fn();

    await vi.advanceTimersByTimeAsync(2800);

    expect(platform.requestMidgameAd).not.toHaveBeenCalled();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).not.toHaveBeenCalledWith('ad_requested', expect.anything());
  });

  it('starts the next round normally when something else resets the round while the ad is requested', async () => {
    const { game, platform, requests } = await winBreak();
    game._resetCombatLoop = vi.fn(function resetLike() { this._adBreakToken = null; });
    await vi.advanceTimersByTimeAsync(2800);
    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1);

    game._resetCombatLoop({ rebuildBots: true, resetScore: true, resetTeamSize: true }); // pause menu: Restart
    requests.midgame[0]({ shown: true });
    await flush();

    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1); // the stale handoff did not reset a second time
  });
});

describe('midgame ad at the retry of a lost round', () => {
  it('requests the ad when the countdown runs out and retries after it', async () => {
    const { game, platform, requests } = await createAdGame({ platformOptions: { adblock: false } });
    game._resetCombatLoop = vi.fn();

    loseTheRoundWithoutOffer(game);
    expect(game._roundResetClickOnly).toBe(true);
    expect(platform.requestMidgameAd).not.toHaveBeenCalled(); // the loss screen itself shows no ad

    game._tickRoundResetAutoContinue(LOSS_SCREEN_AUTO_CONTINUE_SEC + 0.1);
    await flush();

    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledWith('ad_requested', { type: 'midgame', placement: 'round_retry' });
    expect(game._resetCombatLoop).not.toHaveBeenCalled();
    expect(game._roundResetPending).toBe(true);
    expect(game._roundResetClickOnly).toBe(false); // no second skip while the request is open

    requests.midgame[0]({ shown: true });
    await flush();

    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game._resetCombatLoop).toHaveBeenCalledWith({ rebuildBots: true, resetScore: false, autoStartRound: true });
  });

  it('also holds a click-to-retry for the request', async () => {
    const { game, platform, requests } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    loseTheRoundWithoutOffer(game);
    game._tickRoundResetAutoContinue(1); // past the minimum display time

    expect(game._completeRoundResetClickToContinue()).toBe(true);
    await flush();
    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1);
    expect(game._resetCombatLoop).not.toHaveBeenCalled();
    // The click hid the loss screen: the wait for the ad is not a blank, frozen arena.
    const [title, subtitle, , options] = game._showRoundOverlay.mock.calls.at(-1);
    expect(title).toBe('ROUND 1');
    expect(subtitle).toContain('Short ad break');
    expect(options).toMatchObject({ tone: 'neutral', showClickHint: false, allowClickSkip: false });

    requests.midgame[0]({ shown: false, reason: 'unfilled' });
    await flush();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
  });

  it('is not requested in the first break (a quick first loss), but the retry still starts at once', async () => {
    const { game, platform } = await createAdGame({ gameplaySec: 20 });
    game._resetCombatLoop = vi.fn();
    loseTheRoundWithoutOffer(game);

    game._tickRoundResetAutoContinue(LOSS_SCREEN_AUTO_CONTINUE_SEC + 0.1);

    expect(platform.requestMidgameAd).not.toHaveBeenCalled();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
  });
});

describe('no midgame ad after a revive offer (CrazyGames: no midgame + rewarded-to-continue)', () => {
  it.each([
    ['the countdown runs out', (game) => game._tickRoundResetAutoContinue(30)],
    ['a click retries', (game) => { game._tickRoundResetAutoContinue(1); game._completeRoundResetClickToContinue(); }],
  ])('a declined revive retries at once when %s', async (_label, retry) => {
    const { game, platform } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    loseTheRound(game);
    expect(game._reviveOffer?.state).toBe('ready'); // the offer was on the loss screen

    retry(game);
    await flush();

    expect(platform.requestMidgameAd).not.toHaveBeenCalled();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game._showRoundOverlay.mock.calls.some(([, subtitle]) => String(subtitle).includes('Short ad break'))).toBe(false);
  });

  it('the next won round has its break ad again', async () => {
    const { game, platform } = await createAdGame();
    game._resetCombatLoop = vi.fn(() => game._adBreaks.placements.noteRoundStarted());
    loseTheRound(game);
    game._tickRoundResetAutoContinue(30);
    await flush();
    expect(platform.requestMidgameAd).not.toHaveBeenCalled();

    game._adBreaks.placements.noteRoundEnded('win');
    expect(game._adBreaks.placements.canRequestMidgame({ adsAvailable: true }).allowed).toBe(true);
  });
});

describe('rewarded revive', () => {
  it('shows one button above the countdown and a longer countdown when the policy allows', async () => {
    const { game } = await createAdGame();
    game._resetCombatLoop = vi.fn();

    loseTheRound(game);

    const [showTitle, subtitle] = game._showRoundOverlay.mock.calls[0];
    expect(showTitle).toBe('The cloud caught you');
    expect(subtitle).toContain('data-role="rewarded-offer"');
    expect(subtitle).toContain('Watch an ad: +1 life');
    expect(subtitle.indexOf('rewarded-offer')).toBeLessThan(subtitle.indexOf('loss-countdown'));
    expect(subtitle).toContain(`Next try in ${Math.ceil(REVIVE_OFFER_COUNTDOWN_SEC)}`);
    expect(game._roundResetAutoContinue.remainingSec).toBe(REVIVE_OFFER_COUNTDOWN_SEC);
    expect(game.analytics.track).toHaveBeenCalledWith('revive_offered', { round: 1 });
  });

  it('keeps the countdown running while the offer is visible', async () => {
    const { game } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    loseTheRound(game);

    game._tickRoundResetAutoContinue(1);

    expect(game._roundResetAutoContinue.remainingSec).toBeCloseTo(REVIVE_OFFER_COUNTDOWN_SEC - 1, 5);
  });

  it('offers it once per round: the retry is a new round and gets its own offer', async () => {
    const { game, platform, requests } = await createAdGame();
    game._resetCombatLoop = vi.fn(function resetLike() { this._adBreakToken = null; this._reviveOffer = null; });
    loseTheRound(game);
    clickReviveButton(game);
    requests.rewarded[0]({ rewarded: false, reason: 'other' });
    await flush();
    game._showRoundOverlay.mockClear();
    game._adBreaks.placements.noteRoundEnded('loss'); // (still the same break)

    // a second final loss in the same round gets no second offer
    game._roundResetPending = false;
    game._roundResetClickOnly = false;
    game._lives = null;
    game._getLives().lives = 1;
    game.player.isDead = false;
    game._onPlayerCaughtByCloud();
    expect(game._showRoundOverlay.mock.calls.at(-1)[1]).not.toContain('rewarded-offer');

    // the retry starts a new round: the offer is back
    game._adBreaks.placements.noteRoundStarted();
    game._roundResetPending = false;
    game._roundResetClickOnly = false;
    game._lives = null;
    game._getLives().lives = 1;
    game.player.isDead = false;
    game._onPlayerCaughtByCloud();
    expect(game._showRoundOverlay.mock.calls.at(-1)[1]).toContain('rewarded-offer');
    expect(platform.requestRewardedAd).toHaveBeenCalledTimes(1);
  });

  it('a click on the button stops the countdown and requests the rewarded ad, and is not a retry', async () => {
    const { game, platform, slot } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    loseTheRound(game);
    game._tickRoundResetAutoContinue(1);
    const remaining = game._roundResetAutoContinue.remainingSec;

    const { event, button } = clickReviveButton(game);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(button.blur).toHaveBeenCalled(); // Space on a focused button must not click it again
    expect(platform.requestRewardedAd).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledWith('ad_requested', { type: 'rewarded', placement: 'revive' });
    expect(slot.innerHTML).toContain('Loading ad');
    expect(slot.innerHTML).toContain('disabled');

    // no retry through Space / Enter / click while the ad is requested, and the countdown waits
    expect(game._completeRoundResetClickToContinue()).toBe(false);
    expect(game._tickRoundResetAutoContinue(10)).toBe(false);
    expect(game._roundResetAutoContinue.remainingSec).toBe(remaining);
    expect(game._resetCombatLoop).not.toHaveBeenCalled();

    // a second click on the (now disabled) button does nothing
    clickReviveButton(game);
    expect(platform.requestRewardedAd).toHaveBeenCalledTimes(1);
  });

  it('a watched ad continues the SAME round in place with 1 life and gameplayStart again', async () => {
    const { game, platform, requests } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    const bots = [{ id: 7 }, { id: 8 }];
    game.bots = bots;
    game.scoring.score = 420;
    game._getRoundStats().addSurvivalTime(33);
    game._registerTeamCloudCapture(1); // one enemy already scooped
    loseTheRound(game);
    expect(game.teamCloudCaptures[0]).toBe(1); // the player left the ALLIES count with the loss
    expect(game._roundClearCounts[0]).toBe(1); // attempt recorded
    expect(game._consecutiveRoundLosses).toBe(1);
    platform.gameplayStart.mockClear();
    platform.gameplayStop.mockClear();

    clickReviveButton(game);
    platform.emitAdState(true, 'rewarded');
    platform.emitAdState(false, 'rewarded');
    requests.rewarded[0]({ rewarded: true });
    await flush();

    // the player is back with one life
    expect(game._doRespawn).toHaveBeenCalledWith(game.player);
    expect(game.respawnFlow.reset).toHaveBeenCalled();
    expect(game.player.isDead).toBe(false);
    expect(game._lives.lives).toBe(1);
    expect(game.hud.setLives).toHaveBeenLastCalledWith(1, 3);
    // the round was never reset: bots, score, clock and kills stay
    expect(game._resetCombatLoop).not.toHaveBeenCalled();
    expect(game.bots).toBe(bots);
    expect(game.scoring.score).toBe(420);
    expect(game._roundTimeRemainingSec).toBe(100);
    expect(game._getRoundStats().survivedSec).toBe(33);
    expect(game.teamCloudCaptures).toEqual({ 0: 0, 1: 1 });
    // and the loss is taken back
    expect(game._roundClearCounts[0]).toBe(0);
    expect(game._consecutiveRoundLosses).toBe(0);
    expect(game._roundOutcomeNoted).toBe(false);
    expect(game._roundResetPending).toBe(false);
    expect(game._roundResetClickOnly).toBe(false);
    expect(game._roundResetAutoContinue).toBeNull();
    expect(game._pendingResetCallback).toBeNull();
    expect(game._hideRoundOverlay).toHaveBeenCalled();
    // portal and funnel
    expect(platform.gameplayStart).toHaveBeenCalledTimes(1);
    expect(game._platformLive).toBe(true);
    expect(game.analytics.track).toHaveBeenCalledWith('revive_used', { round: 1 });
    expect(game.analytics.track).toHaveBeenCalledWith('ad_result', { type: 'rewarded', placement: 'revive', rewarded: true, reason: undefined });
    // the countdown is gone: nothing retries the round any more
    expect(game._tickRoundResetAutoContinue(30)).toBe(false);
    expect(game._resetCombatLoop).not.toHaveBeenCalled();
  });

  it('waits for the relock click instead of reporting gameplay when the game is frozen for it', async () => {
    const { game, platform, requests } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    loseTheRound(game);
    clickReviveButton(game);
    platform.gameplayStart.mockClear();
    game._awaitingRelockClick = true; // the lock was lost to the ad (see _handleAdState)

    requests.rewarded[0]({ rewarded: true });
    await flush();

    expect(game._platformLive).toBe(false); // _notePlatformPause reports the start with the click
    expect(platform.gameplayStart).not.toHaveBeenCalled();
    expect(game._lives.lives).toBe(1);
  });

  it('a failed ad gives nothing: the button goes, a neutral note appears, the countdown resumes', async () => {
    const { game, platform, requests, slot } = await createAdGame({ gameplaySec: 0 }); // (no midgame at the retry)
    game._resetCombatLoop = vi.fn();
    loseTheRound(game);
    game._tickRoundResetAutoContinue(1);
    const remaining = game._roundResetAutoContinue.remainingSec;
    clickReviveButton(game);

    requests.rewarded[0]({ rewarded: false, reason: 'other' });
    await flush();

    expect(game._lives.lives).toBe(0);
    expect(game._doRespawn).not.toHaveBeenCalled();
    expect(game.player.isDead).toBe(true);
    expect(game._roundResetPending).toBe(true);
    expect(slot.innerHTML).not.toContain('<button');
    expect(slot.innerHTML).toContain('No ad available right now');
    expect(game.analytics.track).not.toHaveBeenCalledWith('revive_used', expect.anything());
    expect(game.analytics.track).toHaveBeenCalledWith('ad_result', { type: 'rewarded', placement: 'revive', rewarded: false, reason: 'other' });
    expect(platform.gameplayStart).not.toHaveBeenCalled();

    // the countdown continues from where it was, then the normal retry
    expect(game._roundResetAutoContinue.remainingSec).toBe(remaining);
    game._tickRoundResetAutoContinue(remaining - 0.1);
    expect(game._resetCombatLoop).not.toHaveBeenCalled();
    game._tickRoundResetAutoContinue(0.2);
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game._resetCombatLoop).toHaveBeenCalledWith({ rebuildBots: true, resetScore: false, autoStartRound: true });
  });

  it('keeps the declined note readable for a moment even when the countdown was nearly out', async () => {
    const { game, requests } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    loseTheRound(game);
    game._tickRoundResetAutoContinue(REVIVE_OFFER_COUNTDOWN_SEC - 0.2);
    clickReviveButton(game);

    requests.rewarded[0]({ rewarded: false, reason: 'unfilled' });
    await flush();

    expect(game._roundResetAutoContinue.remainingSec).toBeGreaterThanOrEqual(1.5);
    game._tickRoundResetAutoContinue(1);
    expect(game._resetCombatLoop).not.toHaveBeenCalled();
  });

  it('space / enter / a click elsewhere still retry at once while the offer is visible', async () => {
    const { game } = await createAdGame({ gameplaySec: 0 }); // (no midgame at the retry: only the retry matters)
    game._resetCombatLoop = vi.fn();
    loseTheRound(game);
    game._tickRoundResetAutoContinue(1); // past the minimum display time

    expect(game._completeRoundResetClickToContinue()).toBe(true);
    await flush();

    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game._roundResetPending).toBe(false);
  });

  it('the break that ends a revived round has no midgame; the break after the next round has one', async () => {
    const { game, platform, requests } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    loseTheRound(game);
    clickReviveButton(game);
    platform.emitAdState(true, 'rewarded');
    platform.emitAdState(false, 'rewarded');
    requests.rewarded[0]({ rewarded: true });
    await flush();

    game._notePlatformRoundWin(1, 5, false); // the revived round is won later
    game._scheduleRoundReset('ROUND 2', '', 2800, { autoStartRound: true }, null, {});
    await vi.advanceTimersByTimeAsync(2800);

    // No second ad between the same two rounds, and none seconds after the revive ad.
    expect(platform.requestMidgameAd).not.toHaveBeenCalled();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);

    game._adBreaks.placements.noteRoundStarted(); // round 2 is played (the reset is mocked here)
    game._notePlatformRoundWin(2, 5, false);
    game._scheduleRoundReset('ROUND 3', '', 2800, { autoStartRound: true }, null, {});
    await vi.advanceTimersByTimeAsync(2800);

    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1);
  });

  it('no midgame in a break where a rewarded ad was shown, even though the offer failed', async () => {
    const { game, platform, requests } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    loseTheRound(game);
    clickReviveButton(game);
    platform.emitAdState(true, 'rewarded'); // the ad started ...
    platform.emitAdState(false, 'rewarded');
    requests.rewarded[0]({ rewarded: false, reason: 'other' }); // ... and ended without a reward
    await flush();

    game._tickRoundResetAutoContinue(10); // the retry

    expect(platform.requestMidgameAd).not.toHaveBeenCalled();
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
  });

  it('is only offered for a cloud loss', async () => {
    const { game } = await createAdGame();

    expect(game._createReviveOffer('team')).toBeNull();
    expect(game._createReviveOffer('cloud')).not.toBeNull();
  });

  it('a revive after the round was reset meanwhile does nothing', async () => {
    const { game, requests } = await createAdGame();
    game._resetCombatLoop = vi.fn(function resetLike() { this._reviveOffer = null; this._roundResetPending = false; });
    loseTheRound(game);
    clickReviveButton(game);
    game._resetCombatLoop({ rebuildBots: true, resetScore: true, resetTeamSize: true }); // menu: Restart

    requests.rewarded[0]({ rewarded: true });
    await flush();

    expect(game._doRespawn).not.toHaveBeenCalled();
    expect(game.analytics.track).not.toHaveBeenCalledWith('revive_used', expect.anything());
  });

  it('keeps the captured mouse for the button: a retry that comes by itself starts at once', async () => {
    const { game } = await createAdGame({ gameplaySec: 0 });
    game._resetCombatLoop = vi.fn();
    game.input = { isPointerLocked: true, wantsPointerLock: true, isTouchDevice: false };
    game._pointerLockHeldThisRound = true;

    loseTheRound(game);
    expect(game._reviveOffer.state).toBe('ready');
    expect(game._releasePointerLockForOverlayClick).not.toHaveBeenCalled(); // the game's own cursor clicks it

    game._tickRoundResetAutoContinue(10); // no click
    await flush();

    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game._awaitingRelockClick).toBeFalsy(); // the mouse is still captured: nothing to wait for
  });

  it('a watched revive ad takes the captured mouse and the round waits behind "+1 LIFE / PLAY"', async () => {
    const { game, platform, requests } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    game.input = { isPointerLocked: true, wantsPointerLock: true, isTouchDevice: false, resetPointerState: vi.fn() };
    game._pointerLockHeldThisRound = true;
    game._syncPauseButton = vi.fn();
    game._refreshPauseMenuSettings = vi.fn();
    game._attachPlatformAudioHooks(); // the game hears the ad start and end (_handleAdState)

    loseTheRound(game);
    clickReviveButton(game);
    expect(game._releasePointerLockForOverlayClick).not.toHaveBeenCalled(); // not before the ad is on screen

    platform.emitAdState(true, 'rewarded');
    expect(game._releasePointerLockForOverlayClick).toHaveBeenCalledTimes(1);
    game.input.isPointerLocked = false; // the lock is gone
    platform.emitAdState(false, 'rewarded');
    requests.rewarded[0]({ rewarded: true });
    await flush();

    expect(game._doRespawn).toHaveBeenCalled();
    expect(game._awaitingRelockClick).toBe(true);
    expect(game._controlWait).toEqual({ kind: 'lock', revive: true });
    expect(game._platformLive).toBe(false); // the click reports the start
  });

  it('does not touch the pointer lock for touch or cursor-follow players (nothing was captured)', async () => {
    const { game } = await createAdGame({ gameplaySec: 0 });
    game._resetCombatLoop = vi.fn();
    game.input = { isPointerLocked: false, wantsPointerLock: false };

    loseTheRound(game);
    game._tickRoundResetAutoContinue(10);
    await flush();

    expect(game._releasePointerLockForOverlayClick).not.toHaveBeenCalled();
    expect(game._awaitingRelockClick).toBeFalsy();
  });
});

describe('reusable rewarded offer', () => {
  it('runs onRewarded for a watched ad and nothing else', async () => {
    const { game, requests } = await createAdGame();
    const onRewarded = vi.fn();
    const onDeclined = vi.fn();

    const pending = game._requestRewardedOffer('double_reward', onRewarded, onDeclined);
    expect(game.analytics.track).toHaveBeenCalledWith('ad_requested', { type: 'rewarded', placement: 'double_reward' });
    requests.rewarded[0]({ rewarded: true });

    await expect(pending).resolves.toEqual({ rewarded: true });
    expect(onRewarded).toHaveBeenCalledTimes(1);
    expect(onDeclined).not.toHaveBeenCalled();
  });

  it('runs onDeclined with the reason for everything else', async () => {
    const { game, requests } = await createAdGame();
    const onRewarded = vi.fn();
    const onDeclined = vi.fn();

    const pending = game._requestRewardedOffer('double_reward', onRewarded, onDeclined);
    requests.rewarded[0]({ rewarded: false, reason: 'adblock' });

    await expect(pending).resolves.toEqual({ rewarded: false, reason: 'adblock' });
    expect(onRewarded).not.toHaveBeenCalled();
    expect(onDeclined).toHaveBeenCalledWith('adblock');
  });

  it('declines at once without a platform', async () => {
    const { game } = await createAdGame({ noPlatform: true });
    const onRewarded = vi.fn();
    const onDeclined = vi.fn();

    await game._requestRewardedOffer('double_reward', onRewarded, onDeclined);

    expect(onRewarded).not.toHaveBeenCalled();
    expect(onDeclined).toHaveBeenCalledWith('unavailable');
  });

  it('does not let a throwing callback break the game', async () => {
    const { game, requests } = await createAdGame();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const pending = game._requestRewardedOffer('x', () => { throw new Error('boom'); }, vi.fn());
    requests.rewarded[0]({ rewarded: true });

    await expect(pending).resolves.toEqual({ rewarded: true });
    expect(error).toHaveBeenCalled();
  });
});

describe('without ads', () => {
  async function plainLoss(options) {
    const ctx = await createAdGame(options);
    ctx.game._resetCombatLoop = vi.fn();
    return ctx;
  }

  it.each([
    ['ads unavailable (no SDK / disabled environment)', { platformOptions: { adsAvailable: false } }],
    ['an adblock', { platformOptions: { adblock: true } }],
  ])('shows no button, no longer countdown and no delay with %s', async (_label, options) => {
    const { game, platform } = await plainLoss(options);

    loseTheRound(game);

    const subtitle = game._showRoundOverlay.mock.calls[0][1];
    expect(subtitle).not.toContain('rewarded-offer');
    expect(subtitle).toContain(`Next try in ${Math.ceil(LOSS_SCREEN_AUTO_CONTINUE_SEC)}`);
    expect(game._roundResetAutoContinue.remainingSec).toBe(LOSS_SCREEN_AUTO_CONTINUE_SEC);
    expect(game._releasePointerLockForOverlayClick).not.toHaveBeenCalled();

    // the retry runs synchronously inside the tick: no request, no deferred start
    game._tickRoundResetAutoContinue(LOSS_SCREEN_AUTO_CONTINUE_SEC + 0.1);
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(platform.requestMidgameAd).not.toHaveBeenCalled();
    expect(platform.requestRewardedAd).not.toHaveBeenCalled();
    expect(game.analytics.track).not.toHaveBeenCalledWith('revive_offered', expect.anything());
    expect(game.analytics.track).not.toHaveBeenCalledWith('ad_requested', expect.anything());
  });

  it('a won round resets on its timer exactly as before, without a request', async () => {
    const { game, platform } = await plainLoss({ platformOptions: { adsAvailable: false } });
    game._notePlatformRoundWin(1, 5, false);
    const beforeReset = vi.fn();
    game._scheduleRoundReset('ROUND 2', '', 2800, { autoStartRound: true }, beforeReset, {});

    vi.advanceTimersByTime(2799);
    expect(game._resetCombatLoop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(beforeReset).toHaveBeenCalledTimes(1);
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(platform.requestMidgameAd).not.toHaveBeenCalled();
  });

  it('works without a platform object at all', async () => {
    const { game } = await plainLoss({ noPlatform: true });

    expect(() => {
      loseTheRound(game);
      game._tickRoundResetAutoContinue(LOSS_SCREEN_AUTO_CONTINUE_SEC + 0.1);
    }).not.toThrow();

    expect(game._showRoundOverlay.mock.calls[0][1]).not.toContain('rewarded-offer');
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game._getAdBreaks()).toBeNull();
  });
});

describe('policy hooks', () => {
  it('feeds the policy: gameplay time only while the player is in control, a break per decided round', async () => {
    const { game } = await createAdGame({ gameplaySec: 0 });
    const placements = game._adBreaks.placements;

    expect(placements.inBreak).toBe(false);
    game._notePlatformRoundWin(1, 5, false);
    expect(placements.breakKind).toBe('win');

    game.startFlow.isHandoff = () => true; // the next round's handoff begins
    game._notePlatformRoundStart();
    expect(placements.inBreak).toBe(false);

    game._scheduleRoundLoss('cloud');
    expect(placements.breakKind).toBe('loss');
    expect(placements.roundsFinished).toBe(2);
  });
});

describe('round overlay and the offer button', () => {
  it('empties the offer slot when the overlay is hidden: a faded-out button must not catch clicks', () => {
    const slot = { innerHTML: '<button>x</button>' };
    const game = Object.create(Game.prototype);
    game._overlayQueue = [];
    game._roundOverlay = {
      style: { opacity: '1', visibility: 'visible', pointerEvents: 'none' },
      querySelector: (selector) => (selector.includes('rewarded-offer-slot') ? slot : null),
    };

    game._hideRoundOverlay();

    expect(game._roundOverlay.style.opacity).toBe('0');
    expect(slot.innerHTML).toBe('');
  });

  it('ignores clicks that are not on an offer button', async () => {
    const { game, platform } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    loseTheRound(game);
    const event = { target: { closest: vi.fn(() => null) }, preventDefault: vi.fn(), stopPropagation: vi.fn() };

    game._handleRoundOverlayClick(event);
    game._handleRoundOverlayClick({ target: {} });
    game._handleRoundOverlayClick(null);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(platform.requestRewardedAd).not.toHaveBeenCalled();
  });

  it('ignores an offer id it does not know', async () => {
    const { game, platform } = await createAdGame();
    game._resetCombatLoop = vi.fn();
    loseTheRound(game);
    const button = { disabled: false, dataset: { offer: 'something-else' }, blur: vi.fn() };

    game._handleRoundOverlayClick({ target: { closest: () => button }, preventDefault: vi.fn(), stopPropagation: vi.fn() });

    expect(platform.requestRewardedAd).not.toHaveBeenCalled();
  });
});

describe('the real round reset', () => {
  it('ends the break, drops the offer and an open midgame request, so a title-screen reset never asks for an ad', async () => {
    const { game, platform, requests } = await createAdGame();
    game._notePlatformRoundWin(1, 5, true); // the final win: the next reset goes to the title screen
    game._scheduleRoundReset('All rounds completed!', '', 2800, { rebuildBots: true, resetScore: false, resetTeamSize: false, autoStartRound: false }, null, {});
    await vi.advanceTimersByTimeAsync(2800);
    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1); // a game-complete break is a break
    expect(game._adBreakToken).toBeTruthy();

    // Restart from the pause menu while the request is open
    game._resetCombatLoop({ rebuildBots: true, resetScore: true, resetTeamSize: true });
    expect(game._adBreakToken).toBeNull();
    expect(game._adBreaks.placements.inBreak).toBe(false);
    expect(game._reviveOffer).toBeNull();
    const resetsBefore = game.startFlow.resetToAttract.mock.calls.length;

    requests.midgame[0]({ shown: true }); // the stale request ends: nothing resets a second time
    await flush();
    expect(game.startFlow.resetToAttract.mock.calls.length).toBe(resetsBefore);

    // the title screen's demo battle ends and resets itself: no ad over the demo
    game._scheduleRoundReset('', '', 900, { rebuildBots: true }, null, { showOverlay: false });
    await vi.advanceTimersByTimeAsync(900);
    expect(platform.requestMidgameAd).toHaveBeenCalledTimes(1);
  });
});
