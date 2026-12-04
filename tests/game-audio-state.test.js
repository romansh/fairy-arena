import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Game, isDevToolsEnabled } from '../src/core/Game.js';
import { createSettings } from '../src/core/Settings.js';
import { createPlatform } from '../src/platform/Platform.js';

function memoryStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); return true; },
    removeItem: (key) => { store.delete(key); return true; },
  };
}

/** A window.CrazyGames.SDK stand-in: the portal mute switch and an ad whose end the test decides. */
function createFakeSdk({ muted = false } = {}) {
  const listeners = new Set();
  const sdk = {
    environment: 'local',
    init: vi.fn(async () => {}),
    game: {
      settings: { muteAudio: muted },
      loadingStart: vi.fn(),
      loadingStop: vi.fn(),
      gameplayStart: vi.fn(),
      gameplayStop: vi.fn(),
      happytime: vi.fn(),
      reportGameCompletedPercentage: vi.fn(),
      addSettingsChangeListener: vi.fn((fn) => listeners.add(fn)),
      removeSettingsChangeListener: vi.fn((fn) => listeners.delete(fn)),
    },
    ad: {
      last: null,
      requestAd: vi.fn((type, callbacks) => { sdk.ad.last = callbacks; }),
      hasAdblock: vi.fn(async () => false),
    },
  };
  return {
    sdk,
    setMuted(value) {
      sdk.game.settings = { ...sdk.game.settings, muteAudio: value };
      for (const listener of [...listeners]) listener(sdk.game.settings);
    },
  };
}

function audioStub() {
  return {
    setMasterVolume: vi.fn(),
    setMuted: vi.fn(),
    setMusicEnabled: vi.fn(),
    setGameplayPaused: vi.fn(),
    resume: vi.fn(),
    suspend: vi.fn(),
    play: vi.fn(),
  };
}

const lastCall = (fn) => fn.mock.calls.at(-1)?.[0];

/** A game in the middle of a round with the audio hooks attached to `platform`. */
function createGame({ platform = null, mode = 'captured', overrides = {} } = {}) {
  const modes = {
    captured: { isTouchDevice: false, isPointerLocked: true, wantsPointerLock: true, controlMode: 'locked' },
    cursor: { isTouchDevice: false, isPointerLocked: false, wantsPointerLock: false, controlMode: 'cursor' },
    touch: { isTouchDevice: true, isPointerLocked: false, wantsPointerLock: false, controlMode: 'touch' },
  };
  const game = Object.create(Game.prototype);
  game.settings = createSettings({ getStorage: () => memoryStorage() });
  game.audio = audioStub();
  game._masterVolume = 1;
  game.platform = platform ?? { isMuted: () => false, onMuteChange: () => () => {}, onAdStateChange: () => () => {}, gameplayStart: vi.fn(), gameplayStop: vi.fn() };
  game.analytics = { track: vi.fn(), trackOnce: vi.fn() };
  game.hud = {
    showCaptureAlert: vi.fn(),
    showPointerLockHint: vi.fn(),
    hidePointerLockHint: vi.fn(),
    setPauseMode: vi.fn(),
    setIntroHintsVisible: vi.fn(),
  };
  game.pauseMenu = { isPaused: false, close: vi.fn(), pause: vi.fn(), refreshSettings: vi.fn() };
  game.startFlow = { isGameplayActive: () => true, shouldSpectate: () => false, setOverlaySuppressed: vi.fn() };
  game.respawnFlow = { isBlockingGameplay: () => false };
  game._running = true;
  game._photoPauseActive = false;
  game._freeSpectatorState = { active: false };
  game._roundResetPending = false;
  game._roundResetClickOnly = false;
  game._finalVictoryCelebration = { active: false };
  game._roundOverlay = null;
  game.tuningPanel = { _isOpen: false };
  game.arenaEditor = { isOpen: false };
  game.input = { anyClickEver: true, resetPointerState: vi.fn(), ...modes[mode] };
  game._pointerLockHeldThisRound = mode === 'captured';
  game._pointerLockLostPending = false;
  game._pointerUnlockGraceUntil = 0;
  game._intentionalPointerUnlockUntil = 0;
  game._lastTime = 0;
  game._getRoundNumber = () => 2;
  game._issuePointerLockRequest = vi.fn(() => true);
  game._requestPointerLockSafely = vi.fn(() => true);
  game._requestPointerLockFromUserGesture = vi.fn(() => true);
  Object.assign(game, overrides);
  // what the constructor does
  game.settings.subscribe((next, changed) => game._handleSettingsChanged(next, changed));
  game._attachPlatformAudioHooks();
  game._syncAudioOutput();
  return game;
}

async function createPortalGame(options = {}) {
  const fake = createFakeSdk(options.sdk);
  const platform = createPlatform({ sdk: fake.sdk, fallbackStorage: memoryStorage() });
  await platform.init();
  const game = createGame({ platform, mode: options.mode, overrides: options.overrides });
  return { game, platform, ...fake };
}

describe('effective mute: the in-game switch, the portal and ads', () => {
  it('sound is on by default and follows the Sound setting', () => {
    const game = createGame();
    expect(game._isAudioMuted()).toBe(false);
    expect(lastCall(game.audio.setMuted)).toBe(false);

    game.settings.set({ soundOn: false });
    expect(game._isAudioMuted()).toBe(true);
    expect(lastCall(game.audio.setMuted)).toBe(true);

    game.settings.set({ soundOn: true });
    expect(lastCall(game.audio.setMuted)).toBe(false);
  });

  it('music and volume reach the audio output, volume scaling the tuning master level', () => {
    const game = createGame({ overrides: { _masterVolume: 0.5 } });
    game.settings.set({ musicOn: false });
    expect(lastCall(game.audio.setMusicEnabled)).toBe(false);
    game.settings.set({ volume: 0.4 });
    expect(lastCall(game.audio.setMasterVolume)).toBeCloseTo(0.2, 10);
    // sound off does not touch the volume or the music setting
    game.settings.set({ soundOn: false });
    expect(lastCall(game.audio.setMasterVolume)).toBeCloseTo(0.2, 10);
    expect(lastCall(game.audio.setMusicEnabled)).toBe(false);
  });

  it('the portal mute switch wins over the in-game switch, in both directions', async () => {
    const { game, setMuted } = await createPortalGame();
    expect(game._isAudioMuted()).toBe(false);

    setMuted(true);
    expect(game._isAudioMuted()).toBe(true);
    expect(lastCall(game.audio.setMuted)).toBe(true);

    // The player flips the in-game setting back and forth while the portal holds the mute:
    // every state stays silent, nothing is resumed.
    game.audio.resume.mockClear();
    game.audio.setMuted.mockClear();
    game.settings.set({ soundOn: false });
    game.settings.set({ soundOn: true });
    expect(game.audio.setMuted).toHaveBeenCalled();
    expect(game.audio.setMuted.mock.calls.every(([muted]) => muted === true)).toBe(true);
    expect(game._isAudioMuted()).toBe(true);
    expect(game.audio.resume).not.toHaveBeenCalled();

    // The portal lets go: the in-game setting (on) decides again, and the context wakes up.
    setMuted(false);
    expect(game._isAudioMuted()).toBe(false);
    expect(lastCall(game.audio.setMuted)).toBe(false);
    expect(game.audio.resume).toHaveBeenCalled();
  });

  it('a portal mute that is on when the game boots is honoured, and so is one that was turned off', async () => {
    const { game, setMuted } = await createPortalGame({ sdk: { muted: true } });
    expect(game._portalMuted).toBe(true);
    expect(game._isAudioMuted()).toBe(true);
    // with the in-game setting off as well, lifting the portal mute keeps the game silent
    game.settings.set({ soundOn: false });
    setMuted(false);
    expect(game._isAudioMuted()).toBe(true);
    expect(lastCall(game.audio.setMuted)).toBe(true);
  });

  it('the speaker button shows the effective state', async () => {
    const { game, setMuted } = await createPortalGame();
    const classes = new Set();
    const attrs = {};
    game._soundButton = {
      classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
      setAttribute: (key, value) => { attrs[key] = value; },
    };
    game._syncSoundButton();
    expect(classes.has('muted')).toBe(false);
    expect(attrs['aria-label']).toBe('Turn sound off (M)');

    setMuted(true);
    expect(classes.has('muted')).toBe(true);
    expect(attrs['aria-label']).toMatch(/muted by the site/i);

    // toggling the in-game switch under the portal mute leaves the button muted
    game.settings.set({ soundOn: false });
    game.settings.set({ soundOn: true });
    expect(classes.has('muted')).toBe(true);
    setMuted(false);
    expect(classes.has('muted')).toBe(false);
  });

  it('wakes the audio context when sound is switched on, not while it stays muted', () => {
    const game = createGame();
    game.settings.set({ soundOn: false });
    game.audio.resume.mockClear();
    game.settings.set({ musicOn: false }); // unrelated change while muted
    expect(game.audio.resume).not.toHaveBeenCalled();
    game.settings.set({ soundOn: true });
    expect(game.audio.resume).toHaveBeenCalledTimes(1);
  });

  it('the first click creates the audio context before anything else and keeps a muted game asleep', () => {
    const game = createGame();
    const order = [];
    game.audio.init = vi.fn(() => order.push('init'));
    game.audio.resume = vi.fn(() => order.push('resume'));
    game.settings.set({ soundOn: false });
    order.length = 0;

    // what _setupCore registers with Input.onFirstInteraction
    const onFirstInteraction = () => {
      game.audio.init();
      game._syncAudioOutput({ resume: true });
    };
    onFirstInteraction();
    expect(order).toEqual(['init']); // muted: the context is created but not woken

    game.settings.set({ soundOn: true });
    expect(order).toEqual(['init', 'resume']);
  });
});

describe('M key and the speaker button', () => {
  const keyEvent = (extra = {}) => ({ code: 'KeyM', repeat: false, ctrlKey: false, metaKey: false, altKey: false, target: { tagName: 'BODY' }, preventDefault: vi.fn(), ...extra });

  it('M toggles sound during play, with a short HUD confirmation', () => {
    const game = createGame();
    const first = keyEvent();
    game._handlePauseToggleKeyDown(first);
    expect(game.settings.get('soundOn')).toBe(false);
    expect(first.preventDefault).toHaveBeenCalled();
    expect(game.hud.showCaptureAlert).toHaveBeenLastCalledWith('Sound off', expect.any(String), 'commentary');

    game._handlePauseToggleKeyDown(keyEvent());
    expect(game.settings.get('soundOn')).toBe(true);
    expect(game.hud.showCaptureAlert).toHaveBeenLastCalledWith('Sound on', expect.any(String), 'commentary');
  });

  it('M also works with the pause menu open, and the menu is told', () => {
    const game = createGame();
    game.pauseMenu.isPaused = true;
    game._handlePauseToggleKeyDown(keyEvent());
    expect(game.settings.get('soundOn')).toBe(false);
    expect(game.pauseMenu.refreshSettings).toHaveBeenCalledWith(expect.objectContaining({ soundOn: false }));
  });

  it('M is not a toggle while typing, with a modifier, or on key repeat', () => {
    const game = createGame();
    game._handlePauseToggleKeyDown(keyEvent({ target: { tagName: 'TEXTAREA' } }));
    game._handlePauseToggleKeyDown(keyEvent({ target: { tagName: 'INPUT', type: 'text' } }));
    game._handlePauseToggleKeyDown(keyEvent({ ctrlKey: true }));
    game._handlePauseToggleKeyDown(keyEvent({ metaKey: true }));
    game._handlePauseToggleKeyDown(keyEvent({ altKey: true }));
    game._handlePauseToggleKeyDown(keyEvent({ repeat: true }));
    expect(game.settings.get('soundOn')).toBe(true);
    // a slider in the menu is not text entry: M works there
    game._handlePauseToggleKeyDown(keyEvent({ target: { tagName: 'INPUT', type: 'range' } }));
    expect(game.settings.get('soundOn')).toBe(false);
  });

  it('says so when the portal still holds the game muted', async () => {
    const { game, setMuted } = await createPortalGame();
    setMuted(true);
    game._toggleSound(); // off
    game._toggleSound(); // on again, but the portal's mute is still on
    expect(game.hud.showCaptureAlert).toHaveBeenLastCalledWith('Muted by the site', expect.any(String), 'commentary');
  });

  it('the speaker button click flips the setting and takes the focus off the button', () => {
    const game = createGame();
    game._soundButton = { blur: vi.fn(), classList: { toggle: vi.fn() }, setAttribute: vi.fn() };
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    game._handleSoundButtonClick(event);
    expect(game.settings.get('soundOn')).toBe(false);
    expect(game._soundButton.blur).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
  });
});

describe('ads: frozen and silent, then back', () => {
  it('freezes and mutes the game while the ad shows, without opening the pause menu', async () => {
    const { game, platform, sdk } = await createPortalGame();
    expect(game._isGamePaused()).toBeFalsy();

    const ad = platform.requestMidgameAd();
    sdk.ad.last.adStarted();

    expect(game._isGamePaused()).toBe(true);
    expect(game.pauseMenu.isPaused).toBe(false);
    expect(game._isAudioMuted()).toBe(true);
    expect(lastCall(game.audio.setMuted)).toBe(true);
    expect(game._isAutoPauseEligible()).toBe(false);

    sdk.ad.last.adFinished();
    await expect(ad).resolves.toEqual({ shown: true });
    expect(game._isGamePaused()).toBeFalsy();
    expect(game._isAudioMuted()).toBe(false);
    expect(lastCall(game.audio.setMuted)).toBe(false);
    expect(game.audio.resume).toHaveBeenCalled();
  });

  it('no pause menu opens during an ad, whatever asks for it', async () => {
    const { game, platform, sdk } = await createPortalGame();
    platform.requestMidgameAd();
    sdk.ad.last.adStarted();

    game._openPauseMenu({ toggle: false, releasePointerLock: true, defaultView: 'main' });
    game._handleWindowBlur(); // the ad takes the focus
    game._pointerLockLostPending = true;
    expect(game._autoPause()).toBe(false);
    expect(game.pauseMenu.pause).not.toHaveBeenCalled();
    expect(game._autoPausePending).not.toBe(true);
    sdk.ad.last.adFinished();
  });

  it('an ad freeze is not reported as pause_opened or gameplayStop by the pause hook', async () => {
    const { game, platform, sdk } = await createPortalGame();
    game._platformLive = true; // a round is live
    game._notePlatformPause(false);
    game.platform.gameplayStart();
    sdk.game.gameplayStart.mockClear();

    platform.requestMidgameAd();
    sdk.ad.last.adStarted();
    // the facade stopped gameplay for the ad, once
    expect(sdk.game.gameplayStop).toHaveBeenCalledTimes(1);

    for (let frame = 0; frame < 5; frame++) game._notePlatformPause(game._isGamePaused());
    expect(sdk.game.gameplayStop).toHaveBeenCalledTimes(1); // nothing more from the game
    expect(game.analytics.track).not.toHaveBeenCalledWith('pause_opened', expect.anything());

    sdk.ad.last.adFinished();
    game._notePlatformPause(game._isGamePaused());
    // the facade restarts gameplay after the ad; the game adds neither a stop nor a second start
    expect(sdk.game.gameplayStart).toHaveBeenCalledTimes(1);
    expect(sdk.game.gameplayStop).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).not.toHaveBeenCalledWith('pause_opened', expect.anything());
  });

  it('a pause menu that was open before the ad stays open after it', async () => {
    const { game, platform, sdk } = await createPortalGame();
    game.pauseMenu.isPaused = true;

    platform.requestMidgameAd();
    sdk.ad.last.adStarted();
    expect(game._isGamePaused()).toBe(true);
    expect(game._isAudioMuted()).toBe(true);

    sdk.ad.last.adFinished();
    expect(game._isGamePaused()).toBe(true); // the menu holds the game
    expect(game.pauseMenu.isPaused).toBe(true);
    expect(game._awaitingRelockClick).not.toBe(true);
    expect(game._isAudioMuted()).toBe(false); // but sound is back for the menu
  });

  it('a pause that opens during the ad lead-in (the blur beats adStarted) is a real pause and stays', async () => {
    const { game, platform, sdk } = await createPortalGame();
    game.pauseMenu.isPaused = true; // the focus loss paused the game first
    game._platformPaused = true;
    game._platformLive = true;

    platform.requestMidgameAd();
    sdk.ad.last.adStarted();
    sdk.ad.last.adFinished();
    game._notePlatformPause(game._isGamePaused());
    expect(game.pauseMenu.isPaused).toBe(true);
    expect(game._platformPaused).toBe(true);
  });

  it('a lock lost during the ad is not re-requested; the game waits for a click (captured mouse)', async () => {
    const { game, platform, sdk } = await createPortalGame({ mode: 'captured' });
    platform.requestMidgameAd();
    sdk.ad.last.adStarted();
    game.input.isPointerLocked = false; // the ad took the lock

    sdk.ad.last.adFinished();

    expect(game._awaitingRelockClick).toBe(true);
    expect(game._isGamePaused()).toBe(true);
    // the big "ROUND N / PLAY" prompt, not the small pill
    expect(game._controlWait).toEqual({ kind: 'lock', revive: false });
    expect(game.hud.showPointerLockHint).not.toHaveBeenCalled();
    expect(game._issuePointerLockRequest).not.toHaveBeenCalled();
    expect(game._requestPointerLockSafely).not.toHaveBeenCalled();
    expect(game._requestPointerLockFromUserGesture).not.toHaveBeenCalled();
    expect(game.pauseMenu.pause).not.toHaveBeenCalled();

    // the click that gets the lock back resumes the game
    game.input.isPointerLocked = true;
    game._handlePointerLockChange(true);
    expect(game._awaitingRelockClick).toBe(false);
    expect(game._isGamePaused()).toBe(false);
    // and the next frame drops the prompt
    game._updateControlWait();
    expect(game._controlWait).toBeNull();
  });

  it('an ad in a break does not freeze the round overlay: the wait comes with the next round', async () => {
    const { game, platform, sdk } = await createPortalGame({ mode: 'captured' });
    game._roundResetPending = true; // round-clear overlay / loss screen up
    platform.requestMidgameAd();
    sdk.ad.last.adStarted();
    game.input.isPointerLocked = false; // the ad took the lock

    sdk.ad.last.adFinished();
    expect(game._awaitingRelockClick).not.toBe(true);
    expect(game._isGamePaused()).toBe(false);

    // the next round is set up: now the game waits for the click behind the PLAY prompt
    game._roundResetPending = false;
    expect(game._holdForControl()).toBe(true);
    expect(game._controlWait).toEqual({ kind: 'lock', revive: false });
    expect(game._isGamePaused()).toBe(true);
  });

  it('a click while the prompt is up asks for the lock again (also inside Input\'s re-request window)', async () => {
    const { game, platform, sdk } = await createPortalGame({ mode: 'captured' });
    platform.requestMidgameAd();
    sdk.ad.last.adStarted();
    game.input.isPointerLocked = false;
    sdk.ad.last.adFinished();
    expect(game._requestPointerLockSafely).not.toHaveBeenCalled();

    game.input.wasClicked = true;
    game._updateControlWait();
    expect(game._requestPointerLockSafely).toHaveBeenCalledWith({ force: true });
    expect(game._awaitingRelockClick).toBe(true); // until the lock is really there
  });

  it('Enter / Space answer the prompt: they ask for the lock and the Space does not brake', async () => {
    const { game, platform, sdk } = await createPortalGame({ mode: 'captured' });
    game.input.swallowBrakeKey = vi.fn();
    platform.requestMidgameAd();
    sdk.ad.last.adStarted();
    game.input.isPointerLocked = false;
    sdk.ad.last.adFinished();

    for (const code of ['Space', 'Enter']) {
      const e = { code, repeat: false, preventDefault: vi.fn(), target: null };
      game._handlePauseToggleKeyDown(e);
      expect(e.preventDefault).toHaveBeenCalled();
    }
    expect(game._requestPointerLockSafely).toHaveBeenCalledTimes(2);
    expect(game._requestPointerLockSafely).toHaveBeenCalledWith({ force: true });
    expect(game.input.swallowBrakeKey).toHaveBeenCalled();
  });

  it('no wait while the lock request of the dismissing click is still in flight', async () => {
    const { game, platform, sdk } = await createPortalGame({ mode: 'captured' });
    platform.requestMidgameAd();
    sdk.ad.last.adStarted();
    game.input.isPointerLocked = false;
    game.input.isLockRequestPending = true;
    sdk.ad.last.adFinished();
    expect(game._awaitingRelockClick).not.toBe(true);
    expect(game._controlWait).toBeFalsy();
  });

  it('keyboard play that lost the focus to the ad waits for the click in, then plays on by itself', async () => {
    const { game, platform, sdk } = await createPortalGame({ mode: 'captured', overrides: { _pointerLockHeldThisRound: false, _keyboardRound: true } });
    game.input.isPointerLocked = false;
    let focused = false;
    vi.stubGlobal('document', { hasFocus: () => focused });
    try {
      platform.requestMidgameAd();
      sdk.ad.last.adStarted();
      sdk.ad.last.adFinished();
      expect(game._controlWait).toEqual({ kind: 'focus', revive: false });
      expect(game._isGamePaused()).toBe(true);

      game._updateControlWait(); // still no focus: still waiting
      expect(game._isGamePaused()).toBe(true);

      focused = true; // the click into the frame
      game._updateControlWait();
      expect(game._awaitingRelockClick).toBe(false);
      expect(game._controlWait).toBeNull();
      expect(game._isGamePaused()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keyboard play that kept the focus plays on after the ad', async () => {
    const { game, platform, sdk } = await createPortalGame({ mode: 'captured', overrides: { _pointerLockHeldThisRound: false, _keyboardRound: true } });
    game.input.isPointerLocked = false;
    vi.stubGlobal('document', { hasFocus: () => true });
    try {
      platform.requestMidgameAd();
      sdk.ad.last.adStarted();
      sdk.ad.last.adFinished();
      expect(game._controlWait).toBeFalsy();
      expect(game._isGamePaused()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('captured mouse with the lock still held: the game simply plays on', async () => {
    const { game, platform, sdk } = await createPortalGame({ mode: 'captured' });
    platform.requestMidgameAd();
    sdk.ad.last.adStarted();
    sdk.ad.last.adFinished();
    expect(game._awaitingRelockClick).not.toBe(true);
    expect(game._isGamePaused()).toBe(false);
    expect(game.input.resetPointerState).toHaveBeenCalledWith({ recenter: true, clearClicks: true });
  });

  it('cursor-follow and touch have no lock to wait for: they play on after the ad', async () => {
    for (const mode of ['cursor', 'touch']) {
      const { game, platform, sdk } = await createPortalGame({ mode, overrides: { _pointerLockHeldThisRound: true } });
      platform.requestMidgameAd();
      sdk.ad.last.adStarted();
      expect(game._isGamePaused()).toBe(true);
      sdk.ad.last.adFinished();
      expect(game._awaitingRelockClick).not.toBe(true);
      expect(game._isGamePaused()).toBe(false);
      expect(game._requestPointerLockSafely).not.toHaveBeenCalled();
      expect(game.hud.showPointerLockHint).not.toHaveBeenCalled();
    }
  });

  it('keyboard-only play (no lock ever held) plays on after the ad', async () => {
    const { game, platform, sdk } = await createPortalGame({ mode: 'captured', overrides: { _pointerLockHeldThisRound: false } });
    game.input.isPointerLocked = false;
    platform.requestMidgameAd();
    sdk.ad.last.adStarted();
    sdk.ad.last.adFinished();
    expect(game._awaitingRelockClick).not.toBe(true);
    expect(game._isGamePaused()).toBe(false);
  });

  it('on the attract screen the game does not wait for a click after an ad', async () => {
    const { game, platform, sdk } = await createPortalGame({ mode: 'captured' });
    game.startFlow.isGameplayActive = () => false;
    platform.requestMidgameAd();
    sdk.ad.last.adStarted();
    game.input.isPointerLocked = false;
    sdk.ad.last.adFinished();
    expect(game._awaitingRelockClick).not.toBe(true);
  });

  it('subscribes to ad state once and survives an ad that fails to start', async () => {
    const { game, platform, sdk } = await createPortalGame();
    const ad = platform.requestMidgameAd();
    sdk.ad.last.adError({ code: 'unfilled' }); // never started
    await ad;
    expect(game._isGamePaused()).toBeFalsy();
    expect(game._isAudioMuted()).toBe(false);

    // attaching again replaces the old subscription instead of stacking a second one
    const off = vi.fn();
    game._adStateOff = off;
    game._attachPlatformAudioHooks();
    expect(off).toHaveBeenCalledTimes(1);
  });

  it('an ad already running when the hooks attach freezes the game at once', () => {
    const platform = { isMuted: () => false, isAdActive: () => true, onMuteChange: () => () => {}, onAdStateChange: () => () => {} };
    const game = createGame({ platform });
    expect(game._isGamePaused()).toBe(true);
    expect(game._isAudioMuted()).toBe(true);
  });

  it('a platform without the mute / ad API (outside the portal) changes nothing', () => {
    const game = createGame({ platform: {} });
    expect(game._isGamePaused()).toBeFalsy();
    expect(game._isAudioMuted()).toBe(false);
  });
});

describe('tab visibility and pause audio', () => {
  const previousDocument = globalThis.document;
  afterEach(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });

  it('suspends the audio context when the tab is hidden and wakes it when the tab returns', () => {
    const game = createGame();
    globalThis.document = { hidden: true };
    game._handleVisibilityChange();
    expect(game.audio.suspend).toHaveBeenCalledTimes(1);

    game.audio.resume.mockClear();
    globalThis.document = { hidden: false };
    game._handleVisibilityChange();
    expect(game.audio.resume).toHaveBeenCalledTimes(1);
  });

  it('does not wake the audio when the game is muted', () => {
    const game = createGame();
    game.settings.set({ soundOn: false });
    game.audio.resume.mockClear();
    globalThis.document = { hidden: false };
    game._handleVisibilityChange();
    expect(game.audio.resume).not.toHaveBeenCalled();
  });

  it('never wakes the audio while the tab is still hidden', () => {
    const game = createGame();
    game.audio.resume.mockClear();
    globalThis.document = { hidden: true };
    game._syncAudioOutput({ resume: true });
    expect(game.audio.resume).not.toHaveBeenCalled();
  });

  it('ducks the music and stops the drone once per freeze, and restores on resume', () => {
    const game = createGame();
    game._syncPauseAudio(false);
    game._syncPauseAudio(true);
    game._syncPauseAudio(true);
    game._syncPauseAudio(true);
    game._syncPauseAudio(false);
    expect(game.audio.setGameplayPaused.mock.calls.map(([paused]) => paused)).toEqual([false, true, false]);
  });

  it('every kind of freeze counts: menu, click-to-continue wait, ad', async () => {
    const game = createGame();
    expect(game._isGamePaused()).toBeFalsy();
    game.pauseMenu.isPaused = true;
    expect(game._isGamePaused()).toBe(true);
    game.pauseMenu.isPaused = false;
    game._awaitingRelockClick = true;
    expect(game._isGamePaused()).toBe(true);
    game._awaitingRelockClick = false;
    game._adPaused = true;
    expect(game._isGamePaused()).toBe(true);
  });
});

describe('cloud beep', () => {
  function beepHarness(distance) {
    const game = Object.create(Game.prototype);
    game._cloudBeepCooldown = 0;
    game.audio = { play: vi.fn() };
    game.hud = { updateCloudDanger: vi.fn(), hideCloudDanger: vi.fn() };
    game.cloud = {
      isActive: () => true,
      getDangerNodes: () => [{ position: new THREE.Vector3(0, 0, 0), radius: 2 }],
    };
    game.player = { isDead: false, gameState: 'active', radius: 0.5, position: new THREE.Vector3(distance, 0, 0) };
    return game;
  }

  /** Beeps in `seconds` of 60 fps frames with the player `distance` from the cloud's head. */
  function beepsIn(seconds, distance) {
    const game = beepHarness(distance);
    for (let frame = 0; frame < seconds * 60; frame++) game._updateCloudWarning(1 / 60);
    return game.audio.play.mock.calls.filter(([id]) => id === 'cloudBeep');
  }

  it('at the edge of the warning range the beat is 1.6 s, when the cloud touches it is 0.7 s', () => {
    // head: node radius 2 + player 0.5, warning range 8 -> the edge is at distance 10.5, touching at 2.5
    const edge = beepHarness(10.4);
    edge._updateCloudWarning(1 / 60);
    expect(edge._cloudBeepCooldown).toBeGreaterThan(1500);
    expect(edge._cloudBeepCooldown).toBeLessThanOrEqual(1600);

    const touching = beepHarness(2.5);
    touching._updateCloudWarning(1 / 60);
    expect(touching._cloudBeepCooldown).toBeGreaterThanOrEqual(700);
    expect(touching._cloudBeepCooldown).toBeLessThan(720);
  });

  it('never beeps faster than every 0.7 s, at any distance in the warning range', () => {
    for (let distance = 2.5; distance <= 10.4; distance += 0.3) {
      const game = beepHarness(distance);
      game._updateCloudWarning(1 / 60);
      expect(game._cloudBeepCooldown).toBeGreaterThanOrEqual(700 - 1e-6);
      expect(game._cloudBeepCooldown).toBeLessThanOrEqual(1600 + 1e-6);
    }
  });

  it('plays at most 15 beeps in 10 s right next to the cloud and 7 at the edge of the range', () => {
    expect(beepsIn(10, 2.5).length).toBeLessThanOrEqual(15);
    expect(beepsIn(10, 2.5).length).toBeGreaterThanOrEqual(10);
    expect(beepsIn(10, 10.4).length).toBeLessThanOrEqual(7);
    expect(beepsIn(10, 10.4).length).toBeGreaterThanOrEqual(5);
  });

  it('is slightly quieter than before (the loudest beat was 0.48) and still louder when closer', () => {
    const [[, nearVolume]] = beepsIn(1, 2.5);
    const [[, farVolume]] = beepsIn(1, 10.4);
    expect(nearVolume).toBeLessThan(0.48);
    expect(nearVolume).toBeGreaterThan(0.3);
    expect(nearVolume).toBeGreaterThan(farVolume);
    expect(farVolume).toBeGreaterThan(0.1);
  });

  it('stays quiet when the cloud is far away', () => {
    expect(beepsIn(5, 25)).toHaveLength(0);
  });
});

describe('developer controls', () => {
  it('exist in a dev build and with ?dev=1, nowhere else', () => {
    expect(isDevToolsEnabled('', true)).toBe(true);
    expect(isDevToolsEnabled('?dev=1', false)).toBe(true);
    expect(isDevToolsEnabled('?x=2&dev=true', false)).toBe(true);
    expect(isDevToolsEnabled('?dev=0', false)).toBe(false);
    expect(isDevToolsEnabled('?dev', false)).toBe(false);
    expect(isDevToolsEnabled('?developer=1', false)).toBe(false);
    expect(isDevToolsEnabled('', false)).toBe(false);
    expect(isDevToolsEnabled(undefined, false)).toBe(false);
  });

  it('the F8 shoot-sound switch is a developer control', () => {
    const f8 = () => ({ code: 'F8', repeat: false, target: { tagName: 'BODY' }, preventDefault: vi.fn() });
    const player = createGame({ overrides: { _devTools: false } });
    player._toggleShootAudioStyle = vi.fn();
    player._handlePauseToggleKeyDown(f8());
    expect(player._toggleShootAudioStyle).not.toHaveBeenCalled();

    const dev = createGame({ overrides: { _devTools: true } });
    dev._toggleShootAudioStyle = vi.fn();
    dev._handlePauseToggleKeyDown(f8());
    expect(dev._toggleShootAudioStyle).toHaveBeenCalledTimes(1);
  });

  it('the pause menu is opened with the developer block only for developers', () => {
    for (const devTools of [false, true]) {
      const game = createGame({ overrides: { _devTools: devTools } });
      game.arenaConfig = { shape: 'spherical', width: 48, depth: 48, height: 25, roundCount: 10 };
      game.runtimeTuning = { initialTeamSize: 3 };
      game._getCurrentTeamSize = () => 3;
      game._updateTeamObjectivesUI = vi.fn();
      game._getCompletedRoundCount = () => 0;
      game._getRoundLimit = () => 10;
      game._roundClearCounts = [];
      game._setPointerLockHintMessage = vi.fn();
      game._setRoundOverlaySuppressedForPause = vi.fn();
      game._syncPauseButton = vi.fn();
      game._openPauseMenu({ toggle: false, releasePointerLock: false, defaultView: 'main' });
      const options = game.pauseMenu.pause.mock.calls[0][3];
      expect(options.devTools).toBe(devTools);
      expect(typeof options.onMainMenu).toBe('function');
    }
  });

  it('RESTART and MAIN MENU undo the pause state themselves, so the title screen is shown again', () => {
    // The menu closes itself after these two, and a closed menu no longer runs the resume path.
    for (const action of ['onMainMenu', 'restart']) {
      const game = createGame();
      game.arenaConfig = { shape: 'spherical', width: 48, depth: 48, height: 25, roundCount: 10 };
      game.runtimeTuning = { initialTeamSize: 3 };
      game._getCurrentTeamSize = () => 3;
      game._updateTeamObjectivesUI = vi.fn();
      game._getCompletedRoundCount = () => 0;
      game._getRoundLimit = () => 10;
      game._roundClearCounts = [];
      game._setPointerLockHintMessage = vi.fn();
      game._setRoundOverlaySuppressedForPause = vi.fn();
      game._syncPauseButton = vi.fn();
      const order = [];
      game._finalizePauseResume = vi.fn(() => order.push('finalize'));
      game._resetRound = vi.fn(() => order.push('reset'));
      game._openPauseMenu({ toggle: false, releasePointerLock: false, defaultView: 'main' });
      const [, onRestart, , options] = game.pauseMenu.pause.mock.calls[0];
      if (action === 'restart') onRestart();
      else options.onMainMenu();
      expect(order).toEqual(['finalize', 'reset']);
      expect(game._resetRound.mock.calls[0][0]).toMatchObject(
        action === 'restart' ? { resetScore: true, resetTeamSize: true } : { rebuildBots: true },
      );
    }
  });

  it('developer sliders from a (hand-made) message are ignored for players', () => {
    const game = createGame({ overrides: { _devTools: false } });
    game.runtimeTuning = { initialTeamSize: 3 };
    game.arenaConfig = { shape: 'spherical', width: 48, depth: 48, height: 25, roundCount: 10 };
    game.applyArenaConfig = vi.fn();
    game.applyRuntimeTuning = vi.fn();
    game._applyPauseSettings({ initialTeamSize: 8, arenaHeight: 60, roundCount: 3, arenaRadius: 50, volume: 0.5 });
    expect(game.applyArenaConfig).not.toHaveBeenCalled();
    expect(game.applyRuntimeTuning).not.toHaveBeenCalled();
    expect(game.settings.get('volume')).toBe(0.5); // player settings still apply
  });
});

describe('pause menu state and the settings rows', () => {
  it('shows the player settings, and the Graphics row only when the quality API exists', () => {
    const game = createGame();
    game.arenaConfig = { shape: 'spherical', width: 48, depth: 48, height: 25, roundCount: 10 };
    game.runtimeTuning = { initialTeamSize: 3 };
    game.settings.set({ musicOn: false, volume: 0.6, sensitivity: 1.5 });
    const state = game._buildPauseSettingsState();
    expect(state).toMatchObject({ soundOn: true, musicOn: false, volume: 0.6, sensitivity: 1.5, mouseCapture: true, showMouseCapture: true, soundMutedByPortal: false });
    // Game's own quality API (no quality manager set up in this stub: auto on HIGH)
    expect(state.graphics).toEqual({ available: true, preference: 'auto', activeTier: 'high' });

    game.setQualityPreference = undefined;
    expect(game._buildPauseSettingsState().graphics).toEqual({ available: false, preference: 'auto', activeTier: null });
  });

  it('shows the Graphics row with the active tier when the quality API exists (stub)', () => {
    const game = createGame();
    game.arenaConfig = { shape: 'spherical', width: 48, depth: 48, height: 25, roundCount: 10 };
    game.runtimeTuning = { initialTeamSize: 3 };
    game.setQualityPreference = vi.fn();
    game.getQualityPreference = vi.fn(() => 'auto');
    game.getActiveQualityTier = vi.fn(() => 'medium');
    expect(game._buildPauseSettingsState().graphics).toEqual({ available: true, preference: 'auto', activeTier: 'medium' });

    game.getQualityPreference = () => 'low';
    game.getActiveQualityTier = () => 'low';
    expect(game._buildPauseSettingsState().graphics).toEqual({ available: true, preference: 'low', activeTier: 'low' });
  });

  it('applies a Graphics choice through the quality API, once, and shows the tier it gives', () => {
    const game = createGame();
    let preference = 'auto';
    game.setQualityPreference = vi.fn((value) => { preference = value; });
    game.getQualityPreference = vi.fn(() => preference);
    game.getActiveQualityTier = vi.fn(() => (preference === 'auto' ? 'medium' : preference));
    game.pauseMenu.refreshSettings = vi.fn();

    game._applyPauseSettings({ graphics: { available: true, preference: 'high', activeTier: 'medium' } });
    expect(game.setQualityPreference).toHaveBeenCalledWith('high');
    expect(game.pauseMenu.refreshSettings).toHaveBeenCalledWith({ graphics: { available: true, preference: 'high', activeTier: 'high' } });

    game.setQualityPreference.mockClear();
    game._applyPauseSettings({ graphics: { available: true, preference: 'high', activeTier: 'high' } }); // unchanged
    expect(game.setQualityPreference).not.toHaveBeenCalled();
  });

  it('a Graphics choice without the quality API does nothing and does not throw', () => {
    const game = createGame();
    expect(() => game._applyPauseSettings({ graphics: { available: true, preference: 'low' } })).not.toThrow();
  });

  it('settings applied from the menu are not pushed back into the menu', () => {
    const game = createGame();
    game.pauseMenu.isPaused = true;
    game._applyPauseSettings({ volume: 0.3 });
    expect(game.settings.get('volume')).toBe(0.3);
    expect(game.pauseMenu.refreshSettings).not.toHaveBeenCalled();
    // while the M key (outside the menu) is
    game._toggleSound();
    expect(game.pauseMenu.refreshSettings).toHaveBeenCalledTimes(1);
  });

  it('the portal mute is shown in an open menu', async () => {
    const { game, setMuted } = await createPortalGame();
    game.pauseMenu.isPaused = true;
    game.arenaConfig = { shape: 'spherical', width: 48, depth: 48, height: 25, roundCount: 10 };
    game.runtimeTuning = { initialTeamSize: 3 };
    setMuted(true);
    expect(game.pauseMenu.refreshSettings).toHaveBeenLastCalledWith(expect.objectContaining({ soundMutedByPortal: true }));
  });
});

describe('mouse sensitivity', () => {
  it('scales the captured-mouse look only', () => {
    const game = createGame();
    game._lookSensitivity = 0.0032;
    game.settings.set({ sensitivity: 2 });
    expect(game._lookSensitivity).toBeCloseTo(0.0064, 10);
    game.settings.set({ sensitivity: 0.5 });
    expect(game._lookSensitivity).toBeCloseTo(0.0016, 10);
    game.settings.set({ sensitivity: 1 });
    expect(game._lookSensitivity).toBeCloseTo(0.0032, 10);
  });

  it('the keyboard, cursor-follow and touch rates do not read it', () => {
    // The steering constants are file-level, the analog / key paths multiply by them and by dt
    // only: with a very different sensitivity the same command turns the same amount, while the
    // mouse delta (the control run) turns in proportion to it.
    const turn = (sensitivity, look = { x: 0, y: 0 }) => {
      const game = Object.create(Game.prototype);
      game.input = {
        isBrakeHeld: () => false,
        consumeLookDelta: () => ({ ...look }),
        getSteerAxes: () => ({ x: 0, y: 0 }),
        getAnalogSteer: () => ({ active: true, x: 1, y: 0 }),
        lastSteerDevice: 'pointer',
        isPointerLocked: false,
        anyClickEver: true,
        isTouchDevice: false,
        wasClicked: false,
      };
      game.player = {
        velocity: new THREE.Vector3(), position: new THREE.Vector3(0, 10, 0), radius: 0.5, momentum: 0, facingYaw: 0, lookPitch: 0,
        getLookDirection: (target) => target.set(0, 0, -1),
      };
      game.startFlow = { isHandoff: () => false };
      game.runtimeTuning = { playerFlightSpeed: 1 };
      game._getEffectiveFlightSpeed = (value) => value;
      game._holdThrustCooldown = 0;
      game._lookSensitivity = sensitivity;
      game._lookSmoothingFactor = 0.22;
      game._targetFacingYaw = 0;
      game._targetLookPitch = 0;
      game._keySteering = false;
      try {
        game._handlePlayerInput(1 / 60);
      } catch {
        // flight physics are not under test
      }
      return game._targetFacingYaw;
    };
    expect(turn(0.0008)).toBeCloseTo(turn(0.008), 12);
    expect(turn(0.0032)).not.toBe(0);
    // control run: the same pixels of mouse movement turn twice as far at twice the sensitivity
    const base = turn(0.0032);
    const mouseTurn = (sensitivity) => turn(sensitivity, { x: 40, y: 0 }) - base;
    expect(mouseTurn(0.0064)).toBeCloseTo(2 * mouseTurn(0.0032), 10);
  });
});

describe('RESTART asks first (confirmation plumbing)', () => {
  it('Esc and P close the restart question, not the menu', () => {
    const game = createGame();
    game.pauseMenu.isPaused = true;
    game.pauseMenu.dismissConfirm = vi.fn(() => true);
    game._requestPauseResume = vi.fn();
    game._lastPauseToggleAt = -1e9;
    game._handlePauseToggleKeyDown({ code: 'Escape', repeat: false, target: { tagName: 'BODY' }, preventDefault: vi.fn() });
    game._handlePauseToggleKeyDown({ code: 'KeyP', repeat: false, target: { tagName: 'BODY' }, preventDefault: vi.fn() });
    expect(game.pauseMenu.dismissConfirm).toHaveBeenCalledTimes(2);
    expect(game._requestPauseResume).not.toHaveBeenCalled();
  });

  it('with no question open, Esc and P resume as before', () => {
    const game = createGame();
    game.pauseMenu.isPaused = true;
    game.pauseMenu.dismissConfirm = vi.fn(() => false);
    game._requestPauseResume = vi.fn();
    game._lastPauseToggleAt = -1e9;
    game._handlePauseToggleKeyDown({ code: 'KeyP', repeat: false, target: { tagName: 'BODY' }, preventDefault: vi.fn() });
    expect(game._requestPauseResume).toHaveBeenCalledTimes(1);
  });
});
