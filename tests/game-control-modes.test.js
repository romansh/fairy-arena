import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('../src/systems/FlightModel.js', () => ({
  applyBalancedFlight: vi.fn(),
}));

const { Game, parseMouseCaptureOverride } = await import('../src/core/Game.js');
const { Input } = await import('../src/core/Input.js');
const { PauseMenu, normalizePauseSettings } = await import('../src/ui/PauseMenu.js');
const { StartFlowController } = await import('../src/ui/StartFlowController.js');
const { getControlCopy } = await import('../src/ui/controlCopy.js');
const { applyBalancedFlight } = await import('../src/systems/FlightModel.js');
const { GRAVITY } = await import('../src/constants.js');
const { KEY_RAMP_START, KEY_RAMP_SEC } = await import('../src/core/steering.js');

// The three ways to play, as Game sees them through Input.
const MODES = {
  captured: { isTouchDevice: false, isPointerLocked: true, wantsPointerLock: true, controlMode: 'locked' },
  cursor: { isTouchDevice: false, isPointerLocked: false, wantsPointerLock: false, controlMode: 'cursor' },
  touch: { isTouchDevice: true, isPointerLocked: false, wantsPointerLock: false, controlMode: 'touch' },
};

/** A game in the middle of a round: every auto-pause condition is met. */
function createPlayingGame(mode = 'captured', overrides = {}) {
  const game = Object.create(Game.prototype);
  game._running = true;
  game._photoPauseActive = false;
  game.pauseMenu = { isPaused: false, close: vi.fn() };
  game.startFlow = { isGameplayActive: () => true, shouldSpectate: () => false, setOverlaySuppressed: vi.fn() };
  game.respawnFlow = { isBlockingGameplay: () => false, isDeathBeatActive: () => false };
  game._freeSpectatorState = { active: false };
  game._roundResetPending = false;
  game._roundResetClickOnly = false;
  game._finalVictoryCelebration = { active: false };
  game._roundOverlay = null;
  game.tuningPanel = { _isOpen: false };
  game.arenaEditor = { isOpen: false };
  game.input = { anyClickEver: true, resetPointerState: vi.fn(), ...MODES[mode] };
  game.hud = {
    showPointerLockHint: vi.fn(),
    hidePointerLockHint: vi.fn(),
    setPauseMode: vi.fn(),
    setIntroHintsVisible: vi.fn(),
  };
  game._pointerLockHeldThisRound = mode === 'captured';
  game._pointerLockLostPending = false;
  game._pointerUnlockGraceUntil = 0;
  game._intentionalPointerUnlockUntil = 0;
  game._openPauseMenu = vi.fn(() => {
    game.pauseMenu.isPaused = true;
  });
  game._requestPointerLockFromUserGesture = vi.fn(() => true);
  return Object.assign(game, overrides);
}

describe('auto-pause in the three control modes', () => {
  const previousDocument = globalThis.document;

  afterEach(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });

  for (const mode of Object.keys(MODES)) {
    it(`${mode}: a round in play can be paused`, () => {
      expect(createPlayingGame(mode)._isAutoPauseEligible()).toBe(true);
    });

    it(`${mode}: losing the window pauses`, () => {
      const game = createPlayingGame(mode);
      game._handleWindowBlur();
      expect(game._openPauseMenu).toHaveBeenCalledTimes(1);
    });

    it(`${mode}: a hidden tab pauses`, () => {
      globalThis.document = { hidden: true };
      const game = createPlayingGame(mode);
      game._handleVisibilityChange();
      expect(game._openPauseMenu).toHaveBeenCalledTimes(1);
    });
  }

  it('captured mouse: losing the lock pauses (unchanged)', () => {
    const game = createPlayingGame('captured');
    game.input.isPointerLocked = false;
    game._handlePointerLockChange(false);
    expect(game._openPauseMenu).toHaveBeenCalledTimes(1);
  });

  it('cursor-follow: a lock that goes away is not a pause, not a pending pause, not a hint', () => {
    // even with a stale "held this round" left over from an earlier captured round
    const game = createPlayingGame('cursor', { _pointerLockHeldThisRound: true });
    game._handlePointerLockChange(false);
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._pointerLockLostPending).toBe(false);
    expect(game.hud.showPointerLockHint).not.toHaveBeenCalled();
  });

  it('touch: a lock that goes away is not a pause', () => {
    const game = createPlayingGame('touch', { _pointerLockHeldThisRound: true });
    game._handlePointerLockChange(false);
    expect(game._openPauseMenu).not.toHaveBeenCalled();
  });

  it('cursor-follow and touch: a pending lost-lock pause is dropped, and no "click to continue" hint shows', () => {
    for (const mode of ['cursor', 'touch']) {
      const game = createPlayingGame(mode, { _pointerLockLostPending: true });
      game._setPointerUnlockGrace(1600);
      game._refreshPointerLockHint();
      expect(game._openPauseMenu).not.toHaveBeenCalled();
      expect(game._pointerLockLostPending).toBe(false);
      expect(game.hud.showPointerLockHint).not.toHaveBeenCalled();
      expect(game.hud.hidePointerLockHint).toHaveBeenCalled();
    }
  });

  it('captured mouse: the "click to continue" hint still shows while the lock is missing', () => {
    const game = createPlayingGame('captured');
    game.input.isPointerLocked = false;
    game._setPointerUnlockGrace(1600);
    expect(game.hud.showPointerLockHint).toHaveBeenCalledWith('Click to continue flying');
  });
});

describe('resuming in the three control modes', () => {
  function pausedGame(mode, overrides = {}) {
    const game = createPlayingGame(mode, overrides);
    game.pauseMenu.isPaused = true;
    game._finalizePauseResume = vi.fn(() => {
      game.pauseMenu.isPaused = false;
    });
    game._setPointerUnlockGrace = vi.fn();
    return game;
  }

  it('cursor-follow resumes straight away, without asking for a lock', () => {
    const game = pausedGame('cursor', { _pointerLockHeldThisRound: true });
    game._requestPauseResume();
    expect(game._finalizePauseResume).toHaveBeenCalledTimes(1);
    expect(game._requestPointerLockFromUserGesture).not.toHaveBeenCalled();
  });

  it('cursor-follow: Escape resumes too, it does not freeze waiting for a re-lock click', () => {
    const game = createPlayingGame('cursor', { _pointerLockHeldThisRound: true });
    game.pauseMenu.isPaused = true;
    game._requestPauseResume({ userGesture: false });
    expect(game.pauseMenu.close).toHaveBeenCalled();
    expect(game._awaitingRelockClick).toBeFalsy();
    game.pauseMenu.isPaused = false;
    expect(game._isGamePaused()).toBeFalsy();
  });

  it('touch resumes straight away', () => {
    const game = pausedGame('touch');
    game._requestPauseResume();
    expect(game._finalizePauseResume).toHaveBeenCalledTimes(1);
  });

  it('captured mouse still takes the lock back first (unchanged)', () => {
    const game = pausedGame('captured');
    game.input.isPointerLocked = false;
    game._requestPauseResume();
    expect(game._requestPointerLockFromUserGesture).toHaveBeenCalledTimes(1);
    expect(game._pauseResumePending).toBe(true);
    expect(game._finalizePauseResume).not.toHaveBeenCalled();
  });
});

describe('a refused pointer lock falls back to cursor-follow', () => {
  it('a resume that waited for the lock goes ahead', () => {
    const game = createPlayingGame('captured', { _pauseResumePending: true });
    game.pauseMenu.isPaused = true;
    game._finalizePauseResume = vi.fn();
    game._handlePointerLockRefused();
    expect(game._finalizePauseResume).toHaveBeenCalledTimes(1);
    expect(game._pointerLockHeldThisRound).toBe(false);
  });

  it('a game frozen until a re-lock click carries on', () => {
    const game = createPlayingGame('captured', { _awaitingRelockClick: true });
    game._syncPauseButton = vi.fn();
    game._handlePointerLockRefused();
    expect(game._awaitingRelockClick).toBe(false);
    expect(game._isGamePaused()).toBeFalsy();
    expect(game.hud.hidePointerLockHint).toHaveBeenCalled();
    expect(game._pointerLockLostPending).toBe(false);
  });

  describe('end to end with the real Input', () => {
    let canvas = null;
    let input = null;

    beforeEach(() => {
      globalThis.document = { addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
      globalThis.window = { addEventListener() {}, removeEventListener() {} };
      canvas = {
        addEventListener() {},
        removeEventListener() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 240 }),
        requestPointerLock: vi.fn(() => new Promise(() => {})),
      };
      input = new Input(canvas);
    });

    afterEach(() => {
      input.destroy();
      delete globalThis.document;
      delete globalThis.window;
    });

    function wire(game) {
      game.input = input;
      game.canvas = canvas;
      input.onPointerLockChange((locked) => game._handlePointerLockChange(locked));
      input.onPointerLockRefused(() => game._handlePointerLockRefused());
      delete game._requestPointerLockFromUserGesture; // the real one, through Input
      return game;
    }

    it('an embed that refuses the lock: the start click falls back, nothing pauses or waits', () => {
      const game = wire(createPlayingGame('captured', { _pointerLockHeldThisRound: false }));
      input._onDown({ button: 0, preventDefault() {} }); // start click asks for the lock
      expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);
      input._onPointerLockError();

      expect(input.controlMode).toBe('cursor');
      expect(game._expectsPointerLock()).toBe(false);
      game._handlePointerLockChange(false);
      game._setPointerUnlockGrace(1600);
      expect(game._openPauseMenu).not.toHaveBeenCalled();
      expect(game.hud.showPointerLockHint).not.toHaveBeenCalled();

      input._onMove({ clientX: 100, clientY: 120 });
      input._onMove({ clientX: 380, clientY: 120 });
      expect(input.getAnalogSteer().x).toBe(1); // the fairy follows the mouse
    });

    it('the Resume button cannot get the lock back: the game resumes in cursor-follow', () => {
      const game = wire(createPlayingGame('captured'));
      // the lock was held this round and was lost (pause menu open)
      globalThis.document.pointerLockElement = canvas;
      input._onPointerLockChange();
      globalThis.document.pointerLockElement = null;
      input._onPointerLockChange();
      game.pauseMenu.isPaused = true;
      game._finalizePauseResume = vi.fn(() => {
        game.pauseMenu.isPaused = false;
      });
      game._setPointerUnlockGrace = vi.fn();

      game._requestPauseResume();
      expect(game._pauseResumePending).toBe(true);
      input._onPointerLockError(); // e.g. Chrome refuses a re-lock right after Esc

      expect(game._finalizePauseResume).toHaveBeenCalledTimes(1);
      expect(input.wantsPointerLock).toBe(true); // it worked before: the next click may retry
    });
  });
});

describe('mouse capture preference', () => {
  let store = null;
  const previousStorage = globalThis.localStorage;
  const previousLocation = globalThis.location;

  beforeEach(() => {
    store = new Map();
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    };
  });

  afterEach(() => {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
    if (previousLocation === undefined) delete globalThis.location;
    else globalThis.location = previousLocation;
  });

  it('parses the ?capture= override', () => {
    expect(parseMouseCaptureOverride('?capture=0')).toBe(false);
    expect(parseMouseCaptureOverride('?x=1&capture=off')).toBe(false);
    expect(parseMouseCaptureOverride('?capture=1')).toBe(true);
    expect(parseMouseCaptureOverride('?capture=maybe')).toBe(null);
    expect(parseMouseCaptureOverride('?other=0')).toBe(null);
    expect(parseMouseCaptureOverride('')).toBe(null);
    expect(parseMouseCaptureOverride(undefined)).toBe(null);
  });

  it('is on by default, follows the stored choice, and the URL wins over it', () => {
    const game = Object.create(Game.prototype);
    globalThis.location = { search: '' };
    expect(game._loadMouseCapturePreference()).toBe(true);
    store.set('fairy-arena-mouse-capture', '0');
    expect(game._loadMouseCapturePreference()).toBe(false);
    globalThis.location = { search: '?capture=1' };
    expect(game._loadMouseCapturePreference()).toBe(true);
    store.set('fairy-arena-mouse-capture', '1');
    globalThis.location = { search: '?capture=0' };
    expect(game._loadMouseCapturePreference()).toBe(false);
  });

  it('survives storage that throws', () => {
    globalThis.localStorage = {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
    };
    globalThis.location = { search: '' };
    const game = createPlayingGame('captured');
    game.input.setCaptureEnabled = vi.fn();
    expect(game._loadMouseCapturePreference()).toBe(true);
    expect(() => game.setMouseCaptureEnabled(false)).not.toThrow();
  });

  it('switching it off: stored, passed to Input, the lock released on purpose, nothing waits for it', () => {
    const exitPointerLock = vi.fn();
    globalThis.document = { pointerLockElement: {}, exitPointerLock };
    const game = createPlayingGame('captured', { _pointerLockLostPending: true, _awaitingRelockClick: true });
    game.input.setCaptureEnabled = vi.fn();
    try {
      game.setMouseCaptureEnabled(false);
    } finally {
      delete globalThis.document;
    }
    expect(store.get('fairy-arena-mouse-capture')).toBe('0');
    expect(game.input.setCaptureEnabled).toHaveBeenCalledWith(false);
    expect(game.isMouseCaptureEnabled()).toBe(false);
    expect(game.mouseCaptureEnabled).toBe(false);
    expect(exitPointerLock).toHaveBeenCalledTimes(1);
    expect(game._intentionalPointerUnlockUntil).toBeGreaterThan(performance.now());
    expect(game._pointerLockHeldThisRound).toBe(false);
    expect(game._pointerLockLostPending).toBe(false);
    expect(game._awaitingRelockClick).toBe(false);
  });

  it('switching it on in the pause menu mid-round: Resume takes the mouse', () => {
    const game = createPlayingGame('cursor', { _pointerLockHeldThisRound: false });
    game.pauseMenu.isPaused = true;
    game.input.setCaptureEnabled = vi.fn(() => {
      game.input.wantsPointerLock = true;
    });
    game.setMouseCaptureEnabled(true);
    expect(store.get('fairy-arena-mouse-capture')).toBe('1');

    game._setPointerUnlockGrace = vi.fn();
    game._requestPauseResume();
    expect(game._requestPointerLockFromUserGesture).toHaveBeenCalledTimes(1);
  });

  it('comes and goes through the pause-menu settings', () => {
    const game = createPlayingGame('captured');
    game._mouseCaptureEnabled = true;
    game._masterVolume = 1;
    game.runtimeTuning = { initialTeamSize: 3 };
    game.arenaConfig = { shape: 'spherical', width: 48, depth: 48, height: 25, roundCount: 10 };
    expect(game._buildPauseSettingsState()).toMatchObject({ mouseCapture: true, showMouseCapture: true });

    game.setMouseCaptureEnabled = vi.fn();
    game._applyPauseSettings({ ...game._buildPauseSettingsState(), mouseCapture: false });
    expect(game.setMouseCaptureEnabled).toHaveBeenCalledWith(false);

    game.setMouseCaptureEnabled.mockClear();
    game._applyPauseSettings(game._buildPauseSettingsState()); // unchanged: nothing to do
    expect(game.setMouseCaptureEnabled).not.toHaveBeenCalled();

    game.input.isTouchDevice = true;
    expect(game._buildPauseSettingsState().showMouseCapture).toBe(false);
  });

  it('keeps the mouse rows hidden for a touch player whose pause-button tap flipped the input to mouse', () => {
    const game = createPlayingGame('captured');
    game.runtimeTuning = { initialTeamSize: 3 };
    game.arenaConfig = { shape: 'spherical', width: 48, depth: 48, height: 25, roundCount: 10 };
    game.input.isTouchDevice = false; // the emulated mouse events of the tap
    game._controlCopyMode = 'touch'; // the hints are still the touch ones
    expect(game._buildPauseSettingsState().showMouseCapture).toBe(false);
    game._controlCopyMode = 'mouse';
    expect(game._buildPauseSettingsState().showMouseCapture).toBe(true);
  });
});

describe('pause menu row "Mouse Capture"', () => {
  function createMenu() {
    const menu = Object.create(PauseMenu.prototype);
    const attrs = {};
    menu._settings = normalizePauseSettings({}, {
      soundOn: true, musicOn: true, volume: 1, sensitivity: 1, mouseCapture: true, showMouseCapture: true,
      soundMutedByPortal: false, graphics: { available: false, preference: 'auto', activeTier: null },
      shape: 'spherical', arenaRadius: 24, arenaHeight: 25, roundCount: 10, initialTeamSize: 3,
    });
    menu._toggles = { mouseCapture: { textContent: 'ON', setAttribute: (k, v) => { attrs[k] = v; }, attrs } };
    menu._mouseCaptureToggle = menu._toggles.mouseCapture;
    menu._settingsRows = { mouseCapture: { style: { display: '' } }, sensitivity: { style: { display: '' } } };
    menu._suspendSettingsEvents = false;
    menu._onSettingsChange = vi.fn();
    return menu;
  }

  it('flips between ON and OFF and reports the change', () => {
    const menu = createMenu();
    menu.toggleMouseCapture();
    expect(menu._mouseCaptureToggle.textContent).toBe('OFF');
    expect(menu._mouseCaptureToggle.attrs['aria-checked']).toBe('false');
    expect(menu._onSettingsChange).toHaveBeenLastCalledWith(expect.objectContaining({ mouseCapture: false }));
    menu.toggleMouseCapture();
    expect(menu._mouseCaptureToggle.textContent).toBe('ON');
    expect(menu._onSettingsChange).toHaveBeenLastCalledWith(expect.objectContaining({ mouseCapture: true }));
  });

  it('is hidden in touch mode, together with the mouse sensitivity row', () => {
    const menu = createMenu();
    menu.setMouseCaptureVisible(false);
    expect(menu._settingsRows.mouseCapture.style.display).toBe('none');
    expect(menu._settingsRows.sensitivity.style.display).toBe('none');
    menu.setMouseCaptureVisible(true);
    expect(menu._settingsRows.mouseCapture.style.display).toBe('');
    expect(menu._settingsRows.sensitivity.style.display).toBe('');
  });

  it('keeps the other settings when normalising', () => {
    const menu = createMenu();
    const next = menu._normalizeSettings({ ...menu._settings, volume: 0.5 });
    expect(next).toMatchObject({ volume: 0.5, mouseCapture: true, showMouseCapture: true });
  });
});

describe('steering in the analog modes (cursor-follow, touch stick)', () => {
  const DT = 1 / 60;

  function createPilot({ analog = null, keys = { x: 0, y: 0 }, lastSteerDevice = 'pointer', look = { x: 0, y: 0 }, lookDir = null } = {}) {
    const game = Object.create(Game.prototype);
    game.input = {
      isBrakeHeld: () => false,
      consumeLookDelta: () => ({ ...look }),
      getSteerAxes: () => keys,
      getAnalogSteer: analog ? () => analog : undefined,
      lastSteerDevice,
      isPointerLocked: !analog,
      anyClickEver: true,
      isTouchDevice: false,
      wasClicked: false,
    };
    game.player = {
      velocity: new THREE.Vector3(),
      position: new THREE.Vector3(0, 10, 0),
      radius: 0.5,
      momentum: 0,
      facingYaw: 0,
      lookPitch: 0,
      getLookDirection(target) {
        return lookDir ? target.copy(lookDir) : target.set(0, 0, -1);
      },
    };
    game.startFlow = { isHandoff: () => false };
    game.runtimeTuning = { playerFlightSpeed: 1 };
    game._getEffectiveFlightSpeed = (value) => value;
    game._holdThrustCooldown = 0;
    game._lookSensitivity = 0.0032;
    game._lookSmoothingFactor = 0.22;
    game._targetFacingYaw = 0;
    game._targetLookPitch = 0;
    game._keySteering = false;
    return game;
  }

  function lastFlightOptions() {
    const calls = applyBalancedFlight.mock.calls;
    return calls[calls.length - 1][3];
  }

  beforeEach(() => applyBalancedFlight.mockClear());

  it('full right turns at the analog rate, left the other way', () => {
    const cursorRight = createPilot({ analog: { active: true, x: 1, y: 0 } });
    cursorRight._handlePlayerInput(DT);
    expect(cursorRight._targetFacingYaw).toBeCloseTo(-2.3 * DT, 12);

    const cursorLeft = createPilot({ analog: { active: true, x: -1, y: 0 } });
    cursorLeft._handlePlayerInput(DT);
    expect(cursorLeft._targetFacingYaw).toBeCloseTo(-cursorRight._targetFacingYaw, 12);
  });

  it('a half command turns at half the rate', () => {
    const half = createPilot({ analog: { active: true, x: 0.5, y: 0 } });
    half._handlePlayerInput(DT);
    const full = createPilot({ analog: { active: true, x: 1, y: 0 } });
    full._handlePlayerInput(DT);
    expect(half._targetFacingYaw).toBeCloseTo(full._targetFacingYaw * 0.5, 12);
  });

  it('up climbs and down dives towards the key angles, scaled by the command', () => {
    const up = createPilot({ analog: { active: true, x: 0, y: 1 } });
    for (let i = 0; i < 60; i++) up._handlePlayerInput(DT);
    expect(up._targetLookPitch).toBeCloseTo(0.36, 6);

    const down = createPilot({ analog: { active: true, x: 0, y: -0.5 } });
    for (let i = 0; i < 60; i++) down._handlePlayerInput(DT);
    expect(down._targetLookPitch).toBeCloseTo(-0.25, 6);
  });

  it('centred (or cursor gone) flies level and straight: lift cancels gravity, no turn', () => {
    const game = createPilot({ analog: { active: true, x: 0, y: 0 } });
    game._targetLookPitch = 0.3; // left over from a climb
    for (let i = 0; i < 30; i++) game._handlePlayerInput(DT);
    expect(game._targetFacingYaw).toBe(0);
    expect(game._targetLookPitch).toBeCloseTo(0, 9);
    const options = lastFlightOptions();
    expect(options.climbAssist * options.thrust).toBeCloseTo(-GRAVITY, 9);
  });

  it('the level hold fades out with the command instead of switching off', () => {
    const small = createPilot({ analog: { active: true, x: 0, y: 0.1 } });
    small._handlePlayerInput(DT);
    const smallLift = lastFlightOptions().climbAssist;
    const big = createPilot({ analog: { active: true, x: 0, y: 1 } });
    big._handlePlayerInput(DT);
    const fullLift = lastFlightOptions().climbAssist;
    const level = -GRAVITY / lastFlightOptions().thrust;
    expect(fullLift).toBeCloseTo(0.42, 9); // like the up key
    expect(smallLift).toBeGreaterThan(level);
    expect(smallLift).toBeLessThan(level + (0.42 - level) * 0.2);
  });

  it('nose down near the centre sinks gently: gravity is cancelled by the level share', () => {
    const lookDir = new THREE.Vector3(0, -0.1, -1).normalize();
    const gentle = createPilot({ analog: { active: true, x: 0, y: -0.2 }, lookDir });
    gentle._handlePlayerInput(DT);
    const fullDive = createPilot({ analog: { active: true, x: 0, y: -1 }, lookDir });
    fullDive._handlePlayerInput(DT);
    // Same nose-down direction; only the gravity compensation differs (80 % vs none).
    expect(gentle.player.velocity.y - fullDive.player.velocity.y).toBeCloseTo(-GRAVITY * DT * 0.8, 9);
  });

  it('last device wins: after a fresh key press the keys steer and the cursor is ignored', () => {
    const game = createPilot({ analog: { active: true, x: 1, y: 1 }, keys: { x: 0, y: 0 }, lastSteerDevice: 'keys' });
    game._handlePlayerInput(DT);
    expect(game._keySteering).toBe(true);
    expect(game._targetFacingYaw).toBe(0); // keys released: straight...
    const options = lastFlightOptions();
    expect(options.climbAssist * options.thrust).toBeCloseTo(-GRAVITY, 9); // ...and level

    game.input.lastSteerDevice = 'pointer'; // the cursor moved
    game._handlePlayerInput(DT);
    expect(game._keySteering).toBe(false);
    expect(game._targetFacingYaw).toBeLessThan(0);
  });

  describe('keyboard', () => {
    const frames = (game, count) => { for (let i = 0; i < count; i++) game._handlePlayerInput(DT); };
    const rampFrames = Math.ceil(KEY_RAMP_SEC / DT) + 2;

    it('a tap is a small correction, a held key ends up turning faster than a full cursor command', () => {
      const game = createPilot({ keys: { x: 1, y: 0 } });
      game._handlePlayerInput(DT);
      expect(game._targetFacingYaw).toBeCloseTo(-KEY_RAMP_START * 3.3 * DT, 12);

      frames(game, rampFrames);
      const before = game._targetFacingYaw;
      game._handlePlayerInput(DT);
      expect(game._targetFacingYaw - before).toBeCloseTo(-3.3 * DT, 12);
      expect(3.3).toBeGreaterThan(2.3); // the analog full rate
    });

    it('turns the fairy itself, so the turn stops on the frame the key is released', () => {
      const keys = { x: -1, y: 0 };
      const game = createPilot({ keys });
      frames(game, 30);
      expect(game.player.facingYaw).toBeGreaterThan(0.5);
      expect(game.player.facingYaw).toBeCloseTo(game._targetFacingYaw, 12);

      keys.x = 0;
      const released = game.player.facingYaw;
      frames(game, 20);
      expect(game.player.facingYaw).toBe(released);
    });

    it('switching to the opposite key starts gently again', () => {
      const keys = { x: 1, y: 0 };
      const game = createPilot({ keys });
      frames(game, rampFrames);
      keys.x = -1;
      const before = game._targetFacingYaw;
      game._handlePlayerInput(DT);
      expect(game._targetFacingYaw - before).toBeCloseTo(KEY_RAMP_START * 3.3 * DT, 12);
    });

    it('up and down: the length of the press sets the angle, up to the key limits', () => {
      const tap = createPilot({ keys: { x: 0, y: 1 } });
      frames(tap, 6); // a 0.1 s tap
      expect(tap._targetLookPitch).toBeGreaterThan(0.07);
      expect(tap._targetLookPitch).toBeLessThan(0.13);
      expect(tap.player.lookPitch).toBeCloseTo(tap._targetLookPitch, 12);

      const up = createPilot({ keys: { x: 0, y: 1 } });
      frames(up, 60);
      expect(up._targetLookPitch).toBeCloseTo(0.5, 9);

      const down = createPilot({ keys: { x: 0, y: -1 } });
      frames(down, 60);
      expect(down._targetLookPitch).toBeCloseTo(-0.62, 9);
    });

    it('up + right flies up and to the right', () => {
      const game = createPilot({ keys: { x: 1, y: 1 } });
      frames(game, 20);
      expect(game._targetFacingYaw).toBeLessThan(0);
      expect(game._targetLookPitch).toBeGreaterThan(0);
    });

    it('released, the keys fly level at once, the nose stays for a moment and then levels', () => {
      const keys = { x: 0, y: 1 };
      const game = createPilot({ keys });
      frames(game, 60);
      // Up held: no free-flight lift either, the key climb is the whole climb (forward, not pulled up).
      let options = lastFlightOptions();
      expect(options.climbAssist * options.thrust).toBeCloseTo(-GRAVITY, 9);
      expect(applyBalancedFlight.mock.calls.at(-1)[1].y).toBe(0);

      keys.y = 0;
      game._handlePlayerInput(DT);
      options = lastFlightOptions();
      expect(options.climbAssist * options.thrust).toBeCloseTo(-GRAVITY, 9); // level from the release on
      expect(applyBalancedFlight.mock.calls.at(-1)[1].y).toBe(0);
      frames(game, 5); // 0.1 s: the nose is still inside the hold (taps add up)
      expect(game._targetLookPitch).toBeCloseTo(0.5, 9);

      frames(game, 60);
      expect(game._targetLookPitch).toBeCloseTo(0, 9);
      expect(game.player.lookPitch).toBeCloseTo(0, 9);
      options = lastFlightOptions();
      expect(options.climbAssist * options.thrust).toBeCloseTo(-GRAVITY, 9);
    });

    it('the climb follows up / down while held and stops where they are released', () => {
      const keys = { x: 0, y: 1 };
      const game = createPilot({ keys });
      frames(game, 60); // nose at the climb limit: the vertical speed goes to the key climb speed
      expect(game.player.velocity.y).toBeGreaterThan(5.5);
      expect(game.player.velocity.y).toBeLessThanOrEqual(6);

      keys.y = 0;
      const atRelease = game.player.velocity.y;
      frames(game, 36); // 0.6 s
      expect(game.player.velocity.y).toBeLessThan(atRelease * 0.01);

      // After that the stop is over: whatever moves the fairy later (a fan, a bump) is left alone.
      game.player.velocity.y = 3;
      frames(game, 10);
      expect(game.player.velocity.y).toBe(3);

      keys.y = -1;
      frames(game, 60);
      expect(game.player.velocity.y).toBeLessThan(-10);
      expect(game.player.velocity.y).toBeGreaterThanOrEqual(-11);
    });

    it('never holds back a faster climb, and a hit keeps its push', () => {
      const keys = { x: 0, y: 1 };
      const game = createPilot({ keys });
      game.player.velocity.y = 15; // e.g. a fan
      frames(game, 10);
      expect(game.player.velocity.y).toBe(15);

      keys.y = 0;
      game.player.knockbackTimer = 0.3;
      game.player.velocity.y = -7;
      frames(game, 10);
      expect(game.player.velocity.y).toBe(-7);
    });

    it('a stray count from a hand resting on the captured mouse leaves the steering with the keys', () => {
      const look = { x: 0, y: 0 };
      const keys = { x: 1, y: 0 };
      const game = createPilot({ keys });
      game.input.consumeLookDelta = () => { const out = { ...look }; look.x = 0; look.y = 0; return out; };
      frames(game, 10);
      expect(game._keySteering).toBe(true);
      keys.x = 0;
      for (let i = 0; i < 120; i++) {
        if (i % 30 === 0) look.x = 1; // one count every half second
        game._handlePlayerInput(DT);
        expect(game._keySteering).toBe(true);
      }
      const options = lastFlightOptions();
      expect(options.climbAssist * options.thrust).toBeCloseTo(-GRAVITY, 9); // still flying level

      look.x = 25; // a real move
      game._handlePlayerInput(DT);
      expect(game._keySteering).toBe(false);
    });

    it('does not snap back a pitch the mouse left beyond the key limits', () => {
      const keys = { x: 0, y: -1 };
      const game = createPilot({ keys });
      game._targetLookPitch = -0.8;
      game.player.lookPitch = -0.8;
      frames(game, 10);
      expect(game._targetLookPitch).toBeCloseTo(-0.8, 9);

      keys.y = 1;
      frames(game, 10);
      expect(game._targetLookPitch).toBeGreaterThan(-0.8);
    });
  });

  it('under pointer lock nothing changes: mouse deltas plus keys, the mouse keeps its pitch', () => {
    const game = createPilot({ look: { x: 10, y: -20 }, keys: { x: 1, y: 0 } });
    game._handlePlayerInput(DT);
    expect(game._keySteering).toBe(false);
    expect(game._targetFacingYaw).toBeCloseTo(-10 * 0.0032 - KEY_RAMP_START * 3.3 * DT, 12);
    expect(game._targetLookPitch).toBeCloseTo(20 * 0.0032 * 1.52, 12);
    expect(lastFlightOptions().climbAssist).toBeCloseTo(0.42, 12);
  });
});

describe('control copy by input mode', () => {
  it('touch: drag / tap copy, second-finger brake hint, no mouse-capture row', () => {
    const game = Object.create(Game.prototype);
    game.input = { isTouchDevice: true };
    game.startFlow = { setControlCopy: vi.fn() };
    game.hud = { setMenuHintText: vi.fn() };
    game.pauseMenu = { setMouseCaptureVisible: vi.fn() };
    game._syncControlModeUi();
    expect(game.startFlow.setControlCopy).toHaveBeenCalledWith(getControlCopy('touch', { lives: 3 }));
    expect(game.startFlow.setControlCopy.mock.calls[0][0]).toMatchObject({ steerText: 'Drag to fly', steerIcon: 'touch', startAlt: '' });
    expect(game.hud.setMenuHintText).toHaveBeenCalledWith('Second finger: brake');
    expect(game.pauseMenu.setMouseCaptureVisible).toHaveBeenCalledWith(false);

    game._syncControlModeUi(); // unchanged mode: nothing rewritten
    expect(game.startFlow.setControlCopy).toHaveBeenCalledTimes(1);

    game.input.isTouchDevice = false;
    game._syncControlModeUi();
    expect(game.startFlow.setControlCopy).toHaveBeenLastCalledWith(getControlCopy('mouse', { lives: 3 }));
    expect(game.startFlow.setControlCopy.mock.lastCall[0]).toMatchObject({
      steerText: 'Move the mouse or use arrow keys / WASD',
      steerIcon: 'mouse',
      startAlt: 'or press Enter',
    });
    expect(game.hud.setMenuHintText).toHaveBeenLastCalledWith('Pause: P / Esc\nBrake: Space / Right Click');
    expect(game.pauseMenu.setMouseCaptureVisible).toHaveBeenLastCalledWith(true);
  });

  it('game.setInputMode forces the mode (portal device info) and updates the copy at once', () => {
    const game = Object.create(Game.prototype);
    let mode = 'mouse';
    game.input = {
      get isTouchDevice() { return mode === 'touch'; },
      setInputMode: vi.fn((next) => { const changed = next !== mode; mode = next; return changed; }),
    };
    game.startFlow = { setControlCopy: vi.fn() };
    game.hud = { setMenuHintText: vi.fn() };
    expect(game.setInputMode('touch')).toBe(true);
    expect(game.input.setInputMode).toHaveBeenCalledWith('touch');
    expect(game.hud.setMenuHintText).toHaveBeenLastCalledWith(getControlCopy('touch').menuHint);
  });

  it('the portal device type picks touch on phones and tablets once the SDK is ready, nothing else', async () => {
    for (const [type, expected] of [['mobile', 'touch'], ['tablet', 'touch'], ['desktop', 'mouse'], [null, 'mouse']]) {
      const game = Object.create(Game.prototype);
      let resolveInit = null;
      game._platformReady = new Promise((resolve) => { resolveInit = resolve; });
      game.platform = { getDeviceType: vi.fn(() => type) };
      game.setInputMode = vi.fn();
      game._applyPlatformDeviceType();
      expect(game.platform.getDeviceType).not.toHaveBeenCalled(); // not before init settles
      resolveInit({ name: 'crazygames' });
      await game._platformReady;
      await Promise.resolve();
      expect(game.platform.getDeviceType).toHaveBeenCalledTimes(1);
      if (expected === 'touch') expect(game.setInputMode).toHaveBeenCalledWith('touch');
      else expect(game.setInputMode).not.toHaveBeenCalled();
    }
  });

  it('the portal device type: a failed init or a throwing SDK changes nothing', async () => {
    const failed = Object.create(Game.prototype);
    failed._platformReady = Promise.reject(new Error('sdk'));
    failed.platform = { getDeviceType: vi.fn(() => 'mobile') };
    failed.setInputMode = vi.fn();
    failed._applyPlatformDeviceType();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(failed.setInputMode).not.toHaveBeenCalled();

    const throwing = Object.create(Game.prototype);
    throwing._platformReady = undefined; // no platform promise: checked at once
    throwing.platform = { getDeviceType: () => { throw new Error('sdk'); } };
    throwing.setInputMode = vi.fn();
    expect(() => throwing._applyPlatformDeviceType()).not.toThrow();
    expect(throwing.setInputMode).not.toHaveBeenCalled();
  });

  it('the title screen shows the copy it is given, also after a new round intro', () => {
    const roles = ['play', 'alt', 'steer-icon', 'steer-text', 'aim-icon', 'aim-text', 'cloud-icon', 'cloud-text'];
    const els = Object.fromEntries(roles.map((role) => [role, { textContent: '', innerHTML: '', classList: { toggle() {} }, addEventListener() {} }]));
    const prompt = {
      classList: { toggle() {} },
      setAttribute() {},
      querySelector: (sel) => els[sel.match(/data-role="([\w-]+)"/)[1]],
    };
    globalThis.document = { getElementById: (id) => (id === 'click-prompt' ? prompt : null), body: { classList: { toggle() {} } } };
    try {
      const flow = new StartFlowController();
      expect(els['aim-icon'].innerHTML).toContain('<svg');
      flow.setControlCopy(getControlCopy('touch'));
      expect(els['steer-text'].textContent).toBe('Drag to fly');
      expect(els['steer-icon'].innerHTML).toContain('<svg');
      expect(els.alt.textContent).toBe('');
      flow.setRoundIntro(3);
      expect(els['steer-text'].textContent).toBe('Drag to fly');
      flow.setControlCopy(getControlCopy('mouse'));
      expect(els['steer-text'].textContent).toBe('Move the mouse or use arrow keys / WASD');
      expect(els.alt.textContent).toBe('or press Enter');
      expect(els['aim-text'].textContent).toBe('Shooting is automatic. Keep an enemy in front of you.');
      expect(els['cloud-text'].textContent).toBe("Push enemies into the cloud. Don't touch it: you have 3 lives.");
    } finally {
      delete globalThis.document;
    }
  });
});

describe('lives without a pointer lock (cursor-follow, touch)', () => {
  /** A round in play where the cloud can catch the player, the death beat runs and the respawn happens. */
  function createLifeLossGame(mode) {
    const game = createPlayingGame(mode, { _keyboardRound: false });
    let blocking = false;
    game.respawnFlow = {
      beginDeathBeat: vi.fn(() => { blocking = true; }),
      reset: vi.fn(() => { blocking = false; }),
      isBlockingGameplay: () => blocking,
      isDeathBeatActive: () => blocking,
    };
    game.audio = { play: vi.fn(), playAtDistance: vi.fn() };
    game.particles = { emit: vi.fn() };
    game.juice = { addScreenShake: vi.fn() };
    game.weapon = { cleanup: vi.fn() };
    game.renderer = { startDeathBeat: vi.fn(), setCameraMode: vi.fn(), startFlyIn: vi.fn() };
    game.cloud = { position: new THREE.Vector3(5, 5, 5), setFaceCalm: vi.fn() };
    Object.assign(game.hud, {
      setLives: vi.fn(),
      pulseLives: vi.fn(),
      updateCloudCatchSummary: vi.fn(),
      updateRoundProgress: vi.fn(),
      showCaptureAlert: vi.fn(),
      showKillFeed: vi.fn(),
      showScorePopup: vi.fn(),
    });
    game.player = {
      id: 'p',
      isDead: false,
      isInvulnerable: false,
      color: 0x00ffff,
      position: new THREE.Vector3(1, 2, 3),
      mesh: { visible: true },
      onDeath() { this.isDead = true; },
      respawn() { this.isDead = false; },
    };
    game.allFairies = [game.player];
    game.arena = { spawnSystem: { selectSpawn: () => new THREE.Vector3(0, 8, 0) } };
    game.combat = { recentExplosions: [] };
    game.runtimeTuning = { initialTeamSize: 3, playerFlightSpeed: 1.45 };
    game._getPlayerSpawnOptions = () => ({});
    game._applyPlayerSpawnState = vi.fn();
    game.teamCloudCaptures = { 0: 0, 1: 0 };
    game._currentTeamSize = 3;
    game.arenaConfig = { roundCount: 5 };
    game._roundClearCounts = [0, 0, 0, 0, 0];
    game._scheduleRoundReset = vi.fn();
    return game;
  }

  for (const mode of ['cursor', 'touch']) {
    it(`${mode}: a lost life, the death beat and the automatic respawn never wait for a lock`, () => {
      const game = createLifeLossGame(mode);
      game._onPlayerCaughtByCloud();
      expect(game.player.isDead).toBe(true);
      expect(game._lives.lives).toBe(2);

      // a lock that the browser drops meanwhile is not remembered as a pause for later
      game._pointerLockHeldThisRound = true;
      game._handlePointerLockChange(false);
      expect(game._pointerLockLostPending).toBe(false);

      expect(game._updateLifeLossRespawn(1.05)).toBe(true);
      expect(game.player.isDead).toBe(false);
      game._refreshPointerLockHint();
      expect(game.hud.showPointerLockHint).not.toHaveBeenCalled();
      expect(game._openPauseMenu).not.toHaveBeenCalled();
      expect(game._requestPointerLockFromUserGesture).not.toHaveBeenCalled();
    });
  }

  it('captured mouse for comparison: the lock lost in the death beat becomes a pause once play is back', () => {
    const game = createLifeLossGame('captured');
    game._onPlayerCaughtByCloud();
    game.input.isPointerLocked = false;
    game._handlePointerLockChange(false);
    expect(game._pointerLockLostPending).toBe(true);
    expect(game._openPauseMenu).not.toHaveBeenCalled();
  });

  describe('the loss screen', () => {
    let canvas = null;
    let input = null;

    beforeEach(() => {
      globalThis.document = { addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
      globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 854, innerHeight: 480 };
      canvas = {
        addEventListener() {},
        removeEventListener() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 854, height: 480 }),
        requestPointerLock: vi.fn(() => new Promise(() => {})),
      };
      input = new Input(canvas);
    });

    afterEach(() => {
      input.destroy();
      delete globalThis.document;
      delete globalThis.window;
    });

    function createLossGame(mode) {
      const game = createPlayingGame(mode);
      game.input = input;
      game.canvas = canvas;
      if (mode === 'touch') input.setInputMode('touch');
      else input.setCaptureEnabled(false);
      game._roundResetTimer = null;
      game._cycleMessageTimer = null;
      game._overlayQueue = [];
      game._showRoundOverlay = vi.fn();
      game._hideRoundOverlay = vi.fn();
      game._resetCombatLoop = vi.fn();
      const countdownEl = { textContent: '' };
      game._roundOverlay = { querySelector: () => countdownEl };
      game._countdownEl = countdownEl;
      game._scheduleRoundLoss('cloud');
      return game;
    }

    function tap(x = 400, y = 240) {
      const event = () => ({ preventDefault() {}, cancelable: true, changedTouches: [{ identifier: 7, clientX: x, clientY: y }] });
      input._onTouchStart(event());
      input._onTouchEnd(event());
    }

    it('touch: says "Tap to play now", and a tap continues it (not in its first moment)', () => {
      const game = createLossGame('touch');
      expect(game._showRoundOverlay.mock.calls[0][1]).toContain('Tap to play now');

      tap();
      expect(game._consumeRoundResetClickToContinue()).toBe(false); // too early: unread
      input.endFrame();

      game._tickRoundResetAutoContinue(0.8);
      tap();
      expect(game._consumeRoundResetClickToContinue()).toBe(true);
      expect(game._resetCombatLoop).toHaveBeenCalledWith({ rebuildBots: true, resetScore: false, autoStartRound: true });
      expect(canvas.requestPointerLock).not.toHaveBeenCalled();
    });

    it('touch and cursor-follow: it retries by itself, and Enter skips it without asking for a lock', () => {
      for (const mode of ['touch', 'cursor']) {
        const waited = createLossGame(mode);
        let done = false;
        for (let i = 0; i < 60 && !done; i++) done = waited._tickRoundResetAutoContinue(0.05);
        expect(done).toBe(true);
        expect(waited._resetCombatLoop).toHaveBeenCalledTimes(1);

        const keyed = createLossGame(mode);
        keyed._pointerLockHeldThisRound = true; // stale, from an earlier captured round
        keyed._tickRoundResetAutoContinue(0.8);
        keyed._handlePauseToggleKeyDown({ code: 'Enter', key: 'Enter', repeat: false, preventDefault() {}, target: null });
        expect(keyed._resetCombatLoop).toHaveBeenCalledTimes(1);
      }
      expect(canvas.requestPointerLock).not.toHaveBeenCalled();
    });
  });
});
