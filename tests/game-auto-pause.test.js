import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/core/Game.js';
import { Input } from '../src/core/Input.js';

/** A game that is in the middle of a round: every auto-pause condition is met. */
function createPlayingGame(overrides = {}) {
  const game = Object.create(Game.prototype);
  game._running = true;
  game._photoPauseActive = false;
  game.pauseMenu = { isPaused: false };
  game.startFlow = { isGameplayActive: () => true, shouldSpectate: () => false };
  game.respawnFlow = { isBlockingGameplay: () => false, isDeathBeatActive: () => false };
  game._freeSpectatorState = { active: false };
  game._roundResetPending = false;
  game._roundResetClickOnly = false;
  game._finalVictoryCelebration = { active: false };
  game._roundOverlay = null;
  game.tuningPanel = { _isOpen: false };
  game.arenaEditor = { isOpen: false };
  game.input = { anyClickEver: true, isTouchDevice: false, isPointerLocked: false };
  game.hud = { showPointerLockHint: vi.fn(), hidePointerLockHint: vi.fn() };
  game._pointerLockHeldThisRound = true;
  game._pointerLockLostPending = false;
  game._pointerUnlockGraceUntil = 0;
  game._intentionalPointerUnlockUntil = 0;
  game._openPauseMenu = vi.fn(() => {
    game.pauseMenu.isPaused = true;
  });
  return Object.assign(game, overrides);
}

function expectAutoPaused(game) {
  expect(game._openPauseMenu).toHaveBeenCalledTimes(1);
  expect(game._openPauseMenu).toHaveBeenCalledWith(
    expect.objectContaining({ toggle: false, releasePointerLock: true, defaultView: 'main', auto: true }),
  );
}

describe('auto-pause eligibility', () => {
  it('is eligible during active play', () => {
    expect(createPlayingGame()._isAutoPauseEligible()).toBe(true);
  });

  const blockers = {
    'the game is not running': { _running: false },
    'the pause menu is already open': { pauseMenu: { isPaused: true } },
    'photo pause is active': { _photoPauseActive: true },
    'the attract screen is showing': { startFlow: { isGameplayActive: () => false, shouldSpectate: () => true } },
    'a round overlay is pending a reset': { _roundResetPending: true },
    'a click-to-continue overlay is up': { _roundResetClickOnly: true },
    'a round overlay is visible': { _roundOverlay: { style: { opacity: '1' } } },
    'the final victory celebration runs': { _finalVictoryCelebration: { active: true } },
    'the player is dead and waiting (death beat / rejoin prompt)': {
      respawnFlow: { isBlockingGameplay: () => true, isDeathBeatActive: () => true },
    },
    'free spectator mode is active': { _freeSpectatorState: { active: true } },
    'the tuning panel is open': { tuningPanel: { _isOpen: true } },
    'the arena editor is open': { arenaEditor: { isOpen: true } },
  };

  for (const [reason, patch] of Object.entries(blockers)) {
    it(`is not eligible while ${reason}`, () => {
      expect(createPlayingGame(patch)._isAutoPauseEligible()).toBe(false);
    });
  }

  it('treats a faded-out round overlay as gone', () => {
    const game = createPlayingGame({ _roundOverlay: { style: { opacity: '0' } } });
    expect(game._isAutoPauseEligible()).toBe(true);
  });
});

describe('auto-pause on window blur and hidden tab', () => {
  const previousDocument = globalThis.document;

  afterEach(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });

  it('pauses when the window loses focus during play', () => {
    const game = createPlayingGame();
    game._handleWindowBlur();
    expectAutoPaused(game);
  });

  it('pauses on blur even when the pointer lock was never held (keyboard-only play)', () => {
    const game = createPlayingGame({ _pointerLockHeldThisRound: false });
    game._handleWindowBlur();
    expectAutoPaused(game);
  });

  it('pauses on blur even inside the pointer-lock grace window', () => {
    const game = createPlayingGame({ _pointerUnlockGraceUntil: performance.now() + 5000 });
    game._handleWindowBlur();
    expectAutoPaused(game);
  });

  it('pauses on touch devices too', () => {
    const game = createPlayingGame();
    game.input.isTouchDevice = true;
    game._handleWindowBlur();
    expectAutoPaused(game);
  });

  it('pauses when the tab becomes hidden', () => {
    globalThis.document = { hidden: true };
    const game = createPlayingGame();
    game._handleVisibilityChange();
    expectAutoPaused(game);
  });

  it('does not pause when the tab comes back, and resets the frame timer', () => {
    globalThis.document = { hidden: false };
    const game = createPlayingGame();
    game.renderer = { refreshAfterVisibilityReturn: vi.fn() };
    game._lastTime = 0;
    game._handleVisibilityChange();
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._lastTime).toBeGreaterThan(0);
    expect(game.renderer.refreshAfterVisibilityReturn).toHaveBeenCalledTimes(1);
  });

  it('never pauses on blur or hidden tab on the attract screen', () => {
    globalThis.document = { hidden: true };
    const game = createPlayingGame({ startFlow: { isGameplayActive: () => false, shouldSpectate: () => true } });
    game._handleWindowBlur();
    game._handleVisibilityChange();
    expect(game._openPauseMenu).not.toHaveBeenCalled();
  });

  it('never pauses on blur during round overlays', () => {
    for (const patch of [
      { _roundResetPending: true },
      { _roundResetClickOnly: true },
      { _roundOverlay: { style: { opacity: '1' } } },
    ]) {
      const game = createPlayingGame(patch);
      game._handleWindowBlur();
      expect(game._openPauseMenu).not.toHaveBeenCalled();
    }
  });

  it('does not open the menu twice when blur and hidden both fire', () => {
    globalThis.document = { hidden: true };
    const game = createPlayingGame();
    game._handleWindowBlur();
    game._handleVisibilityChange();
    expect(game._openPauseMenu).toHaveBeenCalledTimes(1);
  });
});

describe('auto-pause on lost pointer lock', () => {
  it('pauses when the lock is lost during play and the game did not release it', () => {
    const game = createPlayingGame();
    game._handlePointerLockChange(false);
    expectAutoPaused(game);
    expect(game._pointerLockLostPending).toBe(false);
  });

  it('does not pause when the lock was never held this round', () => {
    const game = createPlayingGame({ _pointerLockHeldThisRound: false });
    game._handlePointerLockChange(false);
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game.hud.showPointerLockHint).toHaveBeenCalled();
  });

  it('does not pause on touch devices or before the first click', () => {
    const touch = createPlayingGame();
    touch.input.isTouchDevice = true;
    touch._handlePointerLockChange(false);
    expect(touch._openPauseMenu).not.toHaveBeenCalled();

    const fresh = createPlayingGame();
    fresh.input.anyClickEver = false;
    fresh._handlePointerLockChange(false);
    expect(fresh._openPauseMenu).not.toHaveBeenCalled();
  });

  it('respects the unlock grace window and defers the pause', () => {
    const game = createPlayingGame({ _pointerUnlockGraceUntil: performance.now() + 1000 });
    game._handlePointerLockChange(false);
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game.hud.showPointerLockHint).toHaveBeenCalled();
    expect(game._pointerLockLostPending).toBe(true);
  });

  it('does not pause, nor defer, when the game released the lock on purpose (overlay click, pause menu)', () => {
    const game = createPlayingGame({ _intentionalPointerUnlockUntil: performance.now() + 800 });
    game._handlePointerLockChange(false);
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._pointerLockLostPending).toBe(false);
  });

  it('does not pause while an overlay is up, but remembers the lost lock', () => {
    const game = createPlayingGame({ _roundResetPending: true });
    game._handlePointerLockChange(false);
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._pointerLockLostPending).toBe(true);
  });

  it('does not pause on the attract screen, but remembers the lost lock', () => {
    const game = createPlayingGame({ startFlow: { isGameplayActive: () => false, shouldSpectate: () => true } });
    game._handlePointerLockChange(false);
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._pointerLockLostPending).toBe(true);
  });

  it('does not pause while a resume is in flight or the menu is open', () => {
    const resuming = createPlayingGame({ _pauseResumePending: true });
    resuming._handlePointerLockChange(false);
    expect(resuming._openPauseMenu).not.toHaveBeenCalled();

    const paused = createPlayingGame({ pauseMenu: { isPaused: true } });
    paused._handlePointerLockChange(false);
    expect(paused._openPauseMenu).not.toHaveBeenCalled();
  });

  it('records that the lock was held when it is gained, and cancels a pending pause', () => {
    const game = createPlayingGame({ _pointerLockHeldThisRound: false, _pointerLockLostPending: true });
    game._keyboardRound = true;
    game._handlePointerLockChange(true);
    expect(game._pointerLockHeldThisRound).toBe(true);
    expect(game._pointerLockLostPending).toBe(false);
    expect(game._keyboardRound).toBe(false);
  });
});

describe('deferred pause after a lost pointer lock', () => {
  it('pauses once the grace window is over and play is possible again', () => {
    const game = createPlayingGame({ _pointerLockLostPending: true });
    game._refreshPointerLockHint();
    expectAutoPaused(game);
    expect(game._pointerLockLostPending).toBe(false);
  });

  it('waits while the grace window is still running', () => {
    const game = createPlayingGame({ _pointerLockLostPending: true, _pointerUnlockGraceUntil: performance.now() + 1000 });
    game._refreshPointerLockHint();
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._pointerLockLostPending).toBe(true);
  });

  it('waits while a round overlay is still up', () => {
    const game = createPlayingGame({ _pointerLockLostPending: true, _roundResetPending: true });
    game._refreshPointerLockHint();
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._pointerLockLostPending).toBe(true);
  });

  it('drops the pending pause when the lock is back', () => {
    const game = createPlayingGame({ _pointerLockLostPending: true });
    game.input.isPointerLocked = true;
    game._refreshPointerLockHint();
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._pointerLockLostPending).toBe(false);
  });
});

describe('opening the menu automatically', () => {
  function createMenuGame() {
    const game = Object.create(Game.prototype);
    game._freeSpectatorState = { active: false };
    game.pauseMenu = { pause: vi.fn(), isPaused: false };
    game.hud = { setPauseMode: vi.fn() };
    game._getRoundNumber = () => 1;
    game._getCurrentTeamSize = () => 3;
    game._lastPauseToggleAt = performance.now();
    return game;
  }

  it('a manual open right after the last toggle is debounced', () => {
    const game = createMenuGame();
    game._openPauseMenu({ toggle: false });
    expect(game.pauseMenu.pause).not.toHaveBeenCalled();
  });

  it('an automatic open is never swallowed by the debounce', () => {
    const game = createMenuGame();
    game._openPauseMenu({ toggle: false, auto: true });
    expect(game.pauseMenu.pause).toHaveBeenCalledTimes(1);
  });
});

describe('resuming after a pause', () => {
  it('re-requests the pointer lock from the user gesture when the player had it', () => {
    const game = Object.create(Game.prototype);
    game.pauseMenu = { isPaused: true };
    game.input = { isTouchDevice: false, isPointerLocked: false };
    game.hud = { showPointerLockHint: vi.fn() };
    game._pointerLockHeldThisRound = true;
    game._setPointerUnlockGrace = vi.fn();
    game._requestPointerLockFromUserGesture = vi.fn(() => true);
    game._finalizePauseResume = vi.fn();

    game._requestPauseResume();

    expect(game._requestPointerLockFromUserGesture).toHaveBeenCalledTimes(1);
    expect(game._pauseResumePending).toBe(true);
    expect(game._finalizePauseResume).not.toHaveBeenCalled();
  });

  it('resumes straight away when the pointer lock was never held (keyboard-only play)', () => {
    const game = Object.create(Game.prototype);
    game.pauseMenu = { isPaused: true };
    game.input = { isTouchDevice: false, isPointerLocked: false };
    game._pointerLockHeldThisRound = false;
    game._requestPointerLockFromUserGesture = vi.fn(() => true);
    game._finalizePauseResume = vi.fn();

    game._requestPauseResume();

    expect(game._requestPointerLockFromUserGesture).not.toHaveBeenCalled();
    expect(game._finalizePauseResume).toHaveBeenCalledTimes(1);
  });

  describe('with Escape (not a user activation: the browser would refuse a lock request)', () => {
    function createEscapeResumeGame(patch = {}) {
      const game = createPlayingGame({ pauseMenu: { isPaused: true, close: vi.fn() } });
      game.hud = { showPointerLockHint: vi.fn(), hidePointerLockHint: vi.fn(), setPauseMode: vi.fn() };
      game.input = { isTouchDevice: false, isPointerLocked: false, anyClickEver: true, resetPointerState: vi.fn() };
      game._requestPointerLockFromUserGesture = vi.fn(() => true);
      return Object.assign(game, patch);
    }

    it('closes the menu but keeps the game frozen until a click takes the lock back', () => {
      const game = createEscapeResumeGame();

      game._requestPauseResume({ userGesture: false });

      expect(game._requestPointerLockFromUserGesture).not.toHaveBeenCalled();
      expect(game.pauseMenu.close).toHaveBeenCalledWith({ invokeResume: false });
      expect(game._awaitingRelockClick).toBe(true);
      expect(game._pauseResumePending).toBe(false);
      expect(game.hud.showPointerLockHint).toHaveBeenCalledWith('Click to continue flying');

      game.pauseMenu.isPaused = false; // the menu is closed now
      expect(game._isGamePaused()).toBe(true); // ...but the game still waits
      expect(game._isAutoPauseEligible()).toBe(false);
    });

    it('resumes the game when the lock is gained', () => {
      const game = createEscapeResumeGame();
      game._requestPauseResume({ userGesture: false });
      game.pauseMenu.isPaused = false;

      game._handlePointerLockChange(true);

      expect(game._awaitingRelockClick).toBe(false);
      expect(game._isGamePaused()).toBeFalsy();
      expect(game.hud.hidePointerLockHint).toHaveBeenCalled();
    });

    it('P or the Resume button (user gestures) still request the lock instead', () => {
      const game = createEscapeResumeGame();
      game._setPointerUnlockGrace = vi.fn();

      game._requestPauseResume();

      expect(game._requestPointerLockFromUserGesture).toHaveBeenCalledTimes(1);
      expect(game._pauseResumePending).toBe(true);
      expect(game._awaitingRelockClick).toBeFalsy();
    });

    it('resumes straight away when no lock is needed (keyboard-only round, attract screen)', () => {
      const keyboard = createEscapeResumeGame({ _pointerLockHeldThisRound: false });
      keyboard._requestPauseResume({ userGesture: false });
      expect(keyboard.pauseMenu.close).toHaveBeenCalled();
      expect(keyboard._awaitingRelockClick).toBe(false);

      const attract = createEscapeResumeGame({ startFlow: { isGameplayActive: () => false, shouldSpectate: () => true } });
      attract._requestPauseResume({ userGesture: false });
      expect(attract.pauseMenu.close).toHaveBeenCalled();
      expect(attract._awaitingRelockClick).toBeFalsy();
    });

    it('the pause menu can be reopened and resumed while waiting for the click', () => {
      const game = createEscapeResumeGame();
      game._requestPauseResume({ userGesture: false });
      game.pauseMenu.isPaused = true; // opened again with P
      game._setPointerUnlockGrace = vi.fn();
      game._requestPauseResume();
      game._handlePointerLockChange(true);
      expect(game._awaitingRelockClick).toBe(false);
    });
  });

  it('resumes when the lock is already back', () => {
    const game = Object.create(Game.prototype);
    game.pauseMenu = { isPaused: true };
    game.input = { isTouchDevice: false, isPointerLocked: true };
    game._pointerLockHeldThisRound = true;
    game._finalizePauseResume = vi.fn();

    game._requestPauseResume();

    expect(game._finalizePauseResume).toHaveBeenCalledTimes(1);
  });
});

describe('pause key handling and the attract screen', () => {
  function keyEvent(code, extra = {}) {
    return { code, key: code, repeat: false, preventDefault: vi.fn(), ...extra };
  }

  it('opens the pause menu with P or Escape on the attract screen, as before', () => {
    const game = createPlayingGame({ startFlow: { isGameplayActive: () => false, shouldSpectate: () => true } });
    Game.prototype._handlePauseToggleKeyDown.call(game, keyEvent('KeyP'));
    expect(game._openPauseMenu).toHaveBeenCalledWith({ toggle: false, releasePointerLock: true, defaultView: 'main' });
  });

  it('suppresses the browser default of Tab and Space only once per event', () => {
    for (const code of ['Tab', 'Space']) {
      const game = createPlayingGame();
      const event = keyEvent(code);
      Game.prototype._handlePauseToggleKeyDown.call(game, event);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    }
  });

  describe('keyboard start', () => {
    function createAttractGame() {
      const game = createPlayingGame({
        startFlow: { isGameplayActive: () => false, shouldSpectate: () => true },
      });
      game.input = { anyClickEver: false, isTouchDevice: false, isPointerLocked: false, registerKeyboardClick: vi.fn() };
      return game;
    }

    for (const code of ['Enter', 'NumpadEnter', 'Space']) {
      it(`starts the round on ${code} like a click, without opening the pause menu`, () => {
        const game = createAttractGame();
        const event = keyEvent(code);
        Game.prototype._handlePauseToggleKeyDown.call(game, event);

        expect(game.input.registerKeyboardClick).toHaveBeenCalledTimes(1);
        expect(game.input.registerKeyboardClick).toHaveBeenCalledWith(code);
        expect(game._openPauseMenu).not.toHaveBeenCalled();
        expect(event.preventDefault).toHaveBeenCalledTimes(1);
      });
    }

    it('ignores key auto-repeat', () => {
      const game = createAttractGame();
      Game.prototype._handlePauseToggleKeyDown.call(game, keyEvent('Enter', { repeat: true }));
      expect(game.input.registerKeyboardClick).not.toHaveBeenCalled();
    });

    it('does not start from other keys', () => {
      const game = createAttractGame();
      Game.prototype._handlePauseToggleKeyDown.call(game, keyEvent('KeyW'));
      Game.prototype._handlePauseToggleKeyDown.call(game, keyEvent('Tab'));
      expect(game.input.registerKeyboardClick).not.toHaveBeenCalled();
    });

    it('does not start while playing, paused, in free spectator mode, or typing in a field', () => {
      const patches = [
        { startFlow: { isGameplayActive: () => true, shouldSpectate: () => false } },
        { pauseMenu: { isPaused: true } },
        { _photoPauseActive: true },
        { _freeSpectatorState: { active: true } },
        { _running: false },
      ];
      for (const patch of patches) {
        const game = Object.assign(createAttractGame(), patch);
        Game.prototype._handlePauseToggleKeyDown.call(game, keyEvent('Enter'));
        expect(game.input.registerKeyboardClick).not.toHaveBeenCalled();
      }

      const typing = createAttractGame();
      Game.prototype._handlePauseToggleKeyDown.call(typing, keyEvent('Enter', { target: { tagName: 'INPUT', type: 'text' } }));
      expect(typing.input.registerKeyboardClick).not.toHaveBeenCalled();
    });

    it('starts a keyboard round with no pointer lock: no lock-lost pause, no relock hint', () => {
      const game = createAttractGame();
      game._pointerLockHeldThisRound = true; // left over from an earlier mouse round
      Game.prototype._handlePauseToggleKeyDown.call(game, keyEvent('Enter'));

      expect(game._pointerLockHeldThisRound).toBe(false);
      expect(game._keyboardRound).toBe(true);

      game.input.anyClickEver = true;
      game._pointerUnlockGraceUntil = 0;
      game.hud = { showPointerLockHint: vi.fn(), hidePointerLockHint: vi.fn() };
      game._setPointerUnlockGrace(1600);
      game._refreshPointerLockHint();
      expect(game.hud.showPointerLockHint).not.toHaveBeenCalled();
    });

    it('keeps a lock that is already held', () => {
      const game = createAttractGame();
      game.input.isPointerLocked = true;
      Game.prototype._handlePauseToggleKeyDown.call(game, keyEvent('Enter'));
      expect(game._pointerLockHeldThisRound).toBe(true);
      expect(game._keyboardRound).toBe(false);
    });

    it('a Space start does not brake: works end to end with the real Input', () => {
      globalThis.document = { addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
      globalThis.window = { addEventListener() {}, removeEventListener() {} };
      const canvas = {
        addEventListener() {},
        removeEventListener() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 240 }),
      };
      const input = new Input(canvas);
      try {
        const game = createAttractGame();
        game.input = input;
        const interaction = vi.fn();
        input.onFirstInteraction(interaction);

        const event = { code: 'Space', key: ' ', repeat: false, target: { tagName: 'BODY' }, preventDefault: vi.fn() };
        input._onKeyDown(event); // Input listens first, as it does on the real window
        Game.prototype._handlePauseToggleKeyDown.call(game, event);

        expect(input.wasClicked).toBe(true);
        expect(interaction).toHaveBeenCalledTimes(1);
        expect(input.isBrakeHeld()).toBe(false);
        expect(game._openPauseMenu).not.toHaveBeenCalled();
        expect(event.preventDefault).toHaveBeenCalledTimes(1);
      } finally {
        input.destroy();
        delete globalThis.document;
        delete globalThis.window;
      }
    });
  });

  describe('click-to-continue overlay', () => {
    function createOverlayGame() {
      const game = createPlayingGame({ _roundResetClickOnly: true });
      game.input = { swallowBrakeKey: vi.fn(), isPointerLocked: false, isTouchDevice: false };
      game._completeRoundResetClickToContinue = vi.fn(() => true);
      game._requestPointerLockSafely = vi.fn();
      return game;
    }

    it('still continues on Space, Enter, NumpadEnter and Tab', () => {
      for (const code of ['Space', 'Enter', 'NumpadEnter', 'Tab']) {
        const game = createOverlayGame();
        const event = keyEvent(code);
        Game.prototype._handlePauseToggleKeyDown.call(game, event);
        expect(game._completeRoundResetClickToContinue).toHaveBeenCalledTimes(1);
        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(game._openPauseMenu).not.toHaveBeenCalled();
      }
    });

    it('the continuing Space does not brake the next round', () => {
      const game = createOverlayGame();
      Game.prototype._handlePauseToggleKeyDown.call(game, keyEvent('Space'));
      expect(game.input.swallowBrakeKey).toHaveBeenCalledTimes(1);
    });

    it('takes the pointer lock back for a player who had it, since a key press is a user gesture', () => {
      const game = createOverlayGame();
      Game.prototype._handlePauseToggleKeyDown.call(game, keyEvent('Enter'));
      expect(game._requestPointerLockSafely).toHaveBeenCalledWith({ force: true });

      const keyboardGame = createOverlayGame();
      keyboardGame._pointerLockHeldThisRound = false;
      Game.prototype._handlePauseToggleKeyDown.call(keyboardGame, keyEvent('Enter'));
      expect(keyboardGame._requestPointerLockSafely).not.toHaveBeenCalled();
    });

    it('does not open the pause menu with P or Escape while the overlay is up', () => {
      const game = createOverlayGame();
      Game.prototype._handlePauseToggleKeyDown.call(game, keyEvent('KeyP'));
      Game.prototype._handlePauseToggleKeyDown.call(game, keyEvent('Escape'));
      expect(game._openPauseMenu).not.toHaveBeenCalled();
    });
  });
});

describe('on-screen pause button', () => {
  function createButton() {
    const classes = new Set();
    return {
      classes,
      classList: {
        toggle: (name, force) => (force ? classes.add(name) : classes.delete(name)),
      },
      blur: vi.fn(),
    };
  }

  it('is shown during active play and hidden on the attract screen, in overlays and while paused', () => {
    const game = createPlayingGame();
    game._pauseButton = createButton();
    game._pauseButtonShown = false;

    game._syncPauseButton();
    expect(game._pauseButton.classes.has('visible')).toBe(true);

    game.startFlow = { isGameplayActive: () => false, shouldSpectate: () => true };
    game._syncPauseButton();
    expect(game._pauseButton.classes.has('visible')).toBe(false);

    game.startFlow = { isGameplayActive: () => true, shouldSpectate: () => false };
    game._roundResetClickOnly = true;
    game._syncPauseButton();
    expect(game._pauseButton.classes.has('visible')).toBe(false);

    game._roundResetClickOnly = false;
    game._syncPauseButton();
    expect(game._pauseButton.classes.has('visible')).toBe(true);

    game.pauseMenu.isPaused = true;
    game._syncPauseButton();
    expect(game._pauseButton.classes.has('visible')).toBe(false);
  });

  it('does nothing when the page has no pause button', () => {
    const game = createPlayingGame();
    game._pauseButton = null;
    expect(() => game._syncPauseButton()).not.toThrow();
  });

  it('opens the pause menu on click, and gives focus back so Space cannot click it again', () => {
    const game = createPlayingGame();
    game._pauseButton = createButton();
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() };

    game._handlePauseButtonClick(event);

    expect(game._pauseButton.blur).toHaveBeenCalledTimes(1);
    expect(game._openPauseMenu).toHaveBeenCalledWith({ toggle: false, releasePointerLock: true, defaultView: 'main' });
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  it('ignores a click that arrives while a pause is not possible', () => {
    const game = createPlayingGame({ _roundResetPending: true });
    game._pauseButton = createButton();
    game._handlePauseButtonClick({ preventDefault: vi.fn(), stopPropagation: vi.fn() });
    expect(game._openPauseMenu).not.toHaveBeenCalled();
  });
});
