import { describe, it, expect, vi } from 'vitest';
import { Game } from '../src/core/Game.js';
import * as THREE from 'three';
import { PauseMenu } from '../src/ui/PauseMenu.js';
import { TEAM_COLORS, DEFAULT_TEAM_COLORS } from '../src/constants.js';

function createFakeFairyMesh() {
  const nodes = new Map();
  const makeNode = (name, color = 0xff5f9f) => {
    const material = {
      color: new THREE.Color(color),
      emissive: new THREE.Color(color),
    };
    const node = { name, material, isMesh: true };
    nodes.set(name, node);
    return node;
  };

  const torso = makeNode('fairyTorso');
  const skirt = makeNode('fairySkirt');
  makeNode('fairyHair');
  makeNode('fairyWingLMesh', 0xffffff);
  makeNode('fairyWingRMesh', 0xffffff);
  makeNode('fairyGlow');
  makeNode('fairyStar', 0xffcc55);

  return {
    userData: {},
    getObjectByName(name) {
      return nodes.get(name) ?? null;
    },
    traverse(callback) {
      callback(torso);
      callback(skirt);
    },
  };
}

describe('Game pause on pointer unlock', () => {
  it('clears transient input state while paused so restart cannot reuse stale look input', () => {
    const game = Object.create(Game.prototype);
    game._running = true;
    game._update = Game.prototype._update.bind(game);
    game.pauseMenu = { isPaused: true };
    game.input = {
      consumeLookDelta: vi.fn(() => ({ x: 12, y: -4 })),
      endFrame: vi.fn(),
    };

    const prevRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = vi.fn(() => 0);

    game._update();

    expect(game.input.consumeLookDelta).toHaveBeenCalledTimes(1);
    expect(game.input.endFrame).toHaveBeenCalledTimes(1);
    globalThis.requestAnimationFrame = prevRaf;
  });

  it('clears transient input state while photo pause is active', () => {
    const game = Object.create(Game.prototype);
    game._running = true;
    game._photoPauseActive = true;
    game._update = Game.prototype._update.bind(game);
    game.pauseMenu = { isPaused: false };
    game.input = {
      consumeLookDelta: vi.fn(() => ({ x: 6, y: -3 })),
      endFrame: vi.fn(),
    };

    const prevRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = vi.fn(() => 0);

    game._update();

    expect(game.input.consumeLookDelta).toHaveBeenCalledTimes(1);
    expect(game.input.endFrame).toHaveBeenCalledTimes(1);
    globalThis.requestAnimationFrame = prevRaf;
  });

  it('toggles photo pause and suspends/resumes audio', () => {
    const game = Object.create(Game.prototype);
    game._photoPauseActive = false;
    game.audio = { suspend: vi.fn(), resume: vi.fn() };

    Game.prototype._togglePhotoPause.call(game);

    expect(game._photoPauseActive).toBe(true);
    expect(game.audio.suspend).toHaveBeenCalledTimes(1);

    Game.prototype._togglePhotoPause.call(game);

    expect(game._photoPauseActive).toBe(false);
    expect(game.audio.resume).toHaveBeenCalledTimes(1);
  });

  it('handles F4 as photo pause toggle key', () => {
    const game = Object.create(Game.prototype);
    game._togglePhotoPause = vi.fn();

    const downEvent = { key: 'F4', code: 'F4', repeat: false, preventDefault: vi.fn() };
    Game.prototype._handlePauseToggleKeyDown.call(game, downEvent);

    expect(downEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(game._togglePhotoPause).toHaveBeenCalledTimes(1);
  });

  it('does not open pause menu while photo pause is active', () => {
    const game = Object.create(Game.prototype);
    game._photoPauseActive = true;
    game.pauseMenu = { isPaused: false };
    game._openPauseMenu = vi.fn();
    game._requestPauseResume = vi.fn();

    const downEvent = { key: 'Escape', code: 'Escape', repeat: false, preventDefault: vi.fn() };
    Game.prototype._handlePauseToggleKeyDown.call(game, downEvent);

    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._requestPauseResume).not.toHaveBeenCalled();
  });

  it('shows relock hint instead of pausing when the pointer lock was never held this round', () => {
    const game = Object.create(Game.prototype);
    game.input = { anyClickEver: true, isTouchDevice: false };
    game.pauseMenu = { isPaused: false, pause: vi.fn() };
    game.tuningPanel = { _isOpen: false };
    game._pointerLockHeldThisRound = false;
    game.scoring = { clearRecords: vi.fn(), score: 0, getBestScore: () => 0 };
    game.hud = { updateObjectiveScore: vi.fn(), showKillFeed: vi.fn(), showPointerLockHint: vi.fn() };
    game._running = true;
    game._roundResetPending = false;
    game._resetRound = vi.fn();

    game._handlePointerLockChange(false);

    expect(game.pauseMenu.pause).not.toHaveBeenCalled();
    expect(game.hud.showPointerLockHint).toHaveBeenCalled();
  });

  it('does not auto-pause when unlock was caused by opening the tuning panel', () => {
    const game = Object.create(Game.prototype);
    game.input = { anyClickEver: true, isTouchDevice: false };
    game.pauseMenu = { isPaused: false, pause: vi.fn() };
    game.tuningPanel = { _isOpen: true };
    game._running = true;
    game._roundResetPending = false;

    game._handlePointerLockChange(false);

    expect(game.pauseMenu.pause).not.toHaveBeenCalled();
  });

  it('shows a relock hint instead of pausing during post-respawn unlock grace', () => {
    const game = Object.create(Game.prototype);
    game.input = { anyClickEver: true, isTouchDevice: false };
    game.pauseMenu = { isPaused: false, pause: vi.fn() };
    game.tuningPanel = { _isOpen: false };
    game.arenaEditor = { isOpen: false };
    game.hud = { showPointerLockHint: vi.fn(), hidePointerLockHint: vi.fn() };
    game._running = true;
    game._roundResetPending = false;
    game._pointerLockHeldThisRound = true;
    game._pointerUnlockGraceUntil = performance.now() + 1000;

    game._handlePointerLockChange(false);

    expect(game.pauseMenu.pause).not.toHaveBeenCalled();
    expect(game.hud.showPointerLockHint).toHaveBeenCalled();
  });

  it('enters free spectator mode without resetting the run state', () => {
    const game = Object.create(Game.prototype);
    game.player = {
      position: new THREE.Vector3(1, 2, 3),
      velocity: new THREE.Vector3(4, 5, 6),
      facingYaw: 0.8,
      lookPitch: -0.2,
      isDead: false,
      gameState: 'active',
      mesh: { visible: true },
    };
    game.renderer = { setCameraMode: vi.fn() };
    game._freeSpectatorState = { active: false, savedPlayerState: null };

    game._enterFreeSpectatorMode();

    expect(game._freeSpectatorState.active).toBe(true);
    expect(game._freeSpectatorState.savedPlayerState.position.equals(new THREE.Vector3(1, 2, 3))).toBe(true);
    expect(game.player.gameState).toBe('inactive');
    expect(game.player.mesh.visible).toBe(false);
    expect(game.renderer.setCameraMode).toHaveBeenCalledWith('spectator-free');
  });

  it('restores the saved player state when leaving free spectator mode', () => {
    const game = Object.create(Game.prototype);
    game.player = {
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      facingYaw: 0,
      lookPitch: 0,
      isDead: false,
      gameState: 'inactive',
      mesh: { visible: false },
    };
    game.renderer = { setCameraMode: vi.fn() };
    game._freeSpectatorState = {
      active: true,
      savedPlayerState: {
        position: new THREE.Vector3(7, 8, 9),
        velocity: new THREE.Vector3(1, 2, 3),
        facingYaw: 1.3,
        lookPitch: -0.35,
        isDead: false,
        gameState: 'active',
        meshVisible: true,
      },
    };

    game._restorePlayerFromFreeSpectator();

    expect(game.player.position.equals(new THREE.Vector3(7, 8, 9))).toBe(true);
    expect(game.player.velocity.equals(new THREE.Vector3(1, 2, 3))).toBe(true);
    expect(game.player.gameState).toBe('active');
    expect(game.player.mesh.visible).toBe(true);
    expect(game._freeSpectatorState.active).toBe(false);
    expect(game.renderer.setCameraMode).toHaveBeenCalledWith('follow');
  });

  it('does not invoke resume when free-fly spectator is chosen from the pause menu', () => {
    const pauseMenu = Object.create(PauseMenu.prototype);
    const onResume = vi.fn();
    const onExit = vi.fn();
    pauseMenu._paused = true;
    pauseMenu._overlay = { style: { display: 'flex' } };
    pauseMenu._onResume = onResume;

    onExit();
    pauseMenu.close({ invokeResume: false });

    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onResume).not.toHaveBeenCalled();
    expect(pauseMenu._overlay.style.display).toBe('none');
  });

  it('dismiss callback closes pause without forcing spectator restore when pause opened from spectator', () => {
    const game = Object.create(Game.prototype);
    game._freeSpectatorState = { active: true };
    game.pauseMenu = { pause: vi.fn(), close: vi.fn() };
    game.hud = { setPauseMode: vi.fn() };
    game._restorePlayerFromFreeSpectator = vi.fn();
    game._resetRound = vi.fn();
    game._enterFreeSpectatorMode = vi.fn();
    game._getRoundNumber = () => 2;
    game._getCurrentTeamSize = () => 5;

    game._openPauseMenu();

    const pauseOptions = game.pauseMenu.pause.mock.calls[0][3];
    pauseOptions.onDismiss();

    expect(game.pauseMenu.close).toHaveBeenCalledWith({ invokeResume: false });
    expect(game.hud.setPauseMode).toHaveBeenCalledWith(false);
    expect(game._restorePlayerFromFreeSpectator).not.toHaveBeenCalled();
  });

  it('passes current round info into the pause menu without reset-current-round action', () => {
    const game = Object.create(Game.prototype);
    game._freeSpectatorState = { active: false };
    game.pauseMenu = { pause: vi.fn() };
    game.scoring = { clearRecords: vi.fn(), score: 0, getBestScore: () => 0 };
    game.hud = { updateObjectiveScore: vi.fn(), showKillFeed: vi.fn() };
    game._resetRound = vi.fn();
    game._getRoundNumber = () => 4;
    game._getCurrentTeamSize = () => 6;
    game._enterFreeSpectatorMode = vi.fn();

    game._openPauseMenu();

    expect(game.pauseMenu.pause).toHaveBeenCalledTimes(1);
    const options = game.pauseMenu.pause.mock.calls[0][3];
    expect(options.roundLabel).toContain('ROUND 4');
    expect(options.roundLabel).toContain('6 PER TEAM');
    expect(options.onResetCurrentRound).toBeUndefined();
  });

  it('does not force intro hints on pause open outside spectate mode', () => {
    const game = Object.create(Game.prototype);
    game._freeSpectatorState = { active: false };
    game.startFlow = { shouldSpectate: () => false };
    game.pauseMenu = { pause: vi.fn() };
    game.hud = { show: vi.fn(), setIntroHintsVisible: vi.fn(), setPauseMode: vi.fn() };
    game._resetRound = vi.fn();
    game._getRoundNumber = () => 4;
    game._getCurrentTeamSize = () => 6;
    game._enterFreeSpectatorMode = vi.fn();

    game._openPauseMenu();

    expect(game.hud.show).toHaveBeenCalledTimes(1);
    expect(game.hud.setIntroHintsVisible).toHaveBeenCalledWith(false);
  });

  it('suppresses intro prompt while pause menu is open and restores it on dismiss', () => {
    const game = Object.create(Game.prototype);
    game._freeSpectatorState = { active: false };
    game.startFlow = { shouldSpectate: () => true, setOverlaySuppressed: vi.fn() };
    game.pauseMenu = { pause: vi.fn(), close: vi.fn() };
    game.hud = { show: vi.fn(), setIntroHintsVisible: vi.fn(), setPauseMode: vi.fn() };
    game._resetRound = vi.fn();
    game._getRoundNumber = () => 1;
    game._getCurrentTeamSize = () => 3;
    game._enterFreeSpectatorMode = vi.fn();

    game._openPauseMenu();

    expect(game.startFlow.setOverlaySuppressed).toHaveBeenCalledWith(true);

    const pauseOptions = game.pauseMenu.pause.mock.calls[0][3];
    pauseOptions.onDismiss();

    expect(game.startFlow.setOverlaySuppressed).toHaveBeenLastCalledWith(false);
  });

  it('resets pointer state when pause resume is finalized', () => {
    const game = Object.create(Game.prototype);
    game._pauseResumePending = true;
    game.input = { resetPointerState: vi.fn() };
    game.pauseMenu = { close: vi.fn() };
    game.hud = { setPauseMode: vi.fn() };
    game._freeSpectatorState = { active: false };
    game._setPointerUnlockGrace = vi.fn();

    game._finalizePauseResume();

    expect(game.input.resetPointerState).toHaveBeenCalledWith({ recenter: true, clearClicks: true });
    expect(game.pauseMenu.close).toHaveBeenCalledWith({ invokeResume: false });
    expect(game.hud.setPauseMode).toHaveBeenCalledWith(false);
    expect(game._setPointerUnlockGrace).toHaveBeenCalledWith(1200);
  });

  it('resumes on P and on Escape when pause menu is open', () => {
    for (const code of ['KeyP', 'Escape']) {
      const game = Object.create(Game.prototype);
      game.pauseMenu = { isPaused: true };
      game._requestPauseResume = vi.fn();

      const downEvent = { key: code, code, repeat: false, preventDefault: vi.fn() };
      Game.prototype._handlePauseToggleKeyDown.call(game, downEvent);

      // Esc is not a user activation, so it must not be used to request the pointer lock.
      if (code === 'Escape') expect(game._requestPauseResume).toHaveBeenCalledWith({ userGesture: false });
      else expect(game._requestPauseResume).toHaveBeenCalledWith();
    }
  });

  it('ignores an Escape that arrives right after the menu opened (the unlock that opened it)', () => {
    const game = Object.create(Game.prototype);
    game.pauseMenu = { isPaused: true };
    game._requestPauseResume = vi.fn();
    game._lastPauseToggleAt = performance.now();

    const downEvent = { key: 'Escape', code: 'Escape', repeat: false, preventDefault: vi.fn() };
    Game.prototype._handlePauseToggleKeyDown.call(game, downEvent);

    expect(game._requestPauseResume).not.toHaveBeenCalled();
  });

  it('opens the pause menu on P and on Escape', () => {
    for (const code of ['KeyP', 'Escape']) {
      const game = Object.create(Game.prototype);
      game.pauseMenu = { isPaused: false };
      game._requestPauseResume = vi.fn();
      game._openPauseMenu = vi.fn();

      const downEvent = { key: code, code, repeat: false, preventDefault: vi.fn() };
      Game.prototype._handlePauseToggleKeyDown.call(game, downEvent);

      expect(game._openPauseMenu).toHaveBeenCalledWith({ toggle: false, releasePointerLock: true, defaultView: 'main' });
      expect(game._requestPauseResume).not.toHaveBeenCalled();
    }
  });

  it('does not treat P typed into a text field, or Ctrl+P, as a pause key', () => {
    const game = Object.create(Game.prototype);
    game.pauseMenu = { isPaused: false };
    game._openPauseMenu = vi.fn();

    Game.prototype._handlePauseToggleKeyDown.call(game, {
      key: 'p', code: 'KeyP', repeat: false, target: { tagName: 'INPUT', type: 'number' }, preventDefault: vi.fn(),
    });
    Game.prototype._handlePauseToggleKeyDown.call(game, {
      key: 'p', code: 'KeyP', repeat: false, ctrlKey: true, preventDefault: vi.fn(),
    });

    expect(game._openPauseMenu).not.toHaveBeenCalled();
  });

  it('no longer opens the pause menu on Tab or Space, but keeps them from scrolling or moving focus', () => {
    for (const code of ['Tab', 'Space']) {
      const game = Object.create(Game.prototype);
      game.pauseMenu = { isPaused: false };
      game._requestPauseResume = vi.fn();
      game._openPauseMenu = vi.fn();

      const downEvent = { key: code, code, repeat: false, preventDefault: vi.fn() };
      Game.prototype._handlePauseToggleKeyDown.call(game, downEvent);

      expect(downEvent.preventDefault).toHaveBeenCalledTimes(1);
      expect(game._openPauseMenu).not.toHaveBeenCalled();
      expect(game._requestPauseResume).not.toHaveBeenCalled();
    }
  });

  it('keeps Tab and Space away from the page on auto-repeat too, so a held brake never scrolls', () => {
    const game = Object.create(Game.prototype);
    game.pauseMenu = { isPaused: false };
    game._openPauseMenu = vi.fn();

    const repeatEvent = { key: ' ', code: 'Space', repeat: true, preventDefault: vi.fn() };
    Game.prototype._handlePauseToggleKeyDown.call(game, repeatEvent);

    expect(repeatEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(game._openPauseMenu).not.toHaveBeenCalled();
  });

  it('leaves Tab and Space to the open menu (focus navigation, buttons) and to text fields', () => {
    const paused = Object.create(Game.prototype);
    paused.pauseMenu = { isPaused: true };
    paused._requestPauseResume = vi.fn();
    const tab = { key: 'Tab', code: 'Tab', repeat: false, preventDefault: vi.fn() };
    const space = { key: ' ', code: 'Space', repeat: false, preventDefault: vi.fn() };
    Game.prototype._handlePauseToggleKeyDown.call(paused, tab);
    Game.prototype._handlePauseToggleKeyDown.call(paused, space);
    expect(tab.preventDefault).not.toHaveBeenCalled();
    expect(space.preventDefault).not.toHaveBeenCalled();
    expect(paused._requestPauseResume).not.toHaveBeenCalled();

    const typing = Object.create(Game.prototype);
    typing.pauseMenu = { isPaused: false };
    const typedSpace = { key: ' ', code: 'Space', repeat: false, target: { tagName: 'TEXTAREA' }, preventDefault: vi.fn() };
    Game.prototype._handlePauseToggleKeyDown.call(typing, typedSpace);
    expect(typedSpace.preventDefault).not.toHaveBeenCalled();
  });

  it('has no right-mouse pause handler any more', () => {
    expect(Game.prototype._handlePauseToggleMouseDown).toBeUndefined();
  });

  it('shows a generic click hint and skips auto-relock on fallback resume', () => {
    const game = Object.create(Game.prototype);
    game.pauseMenu = { isPaused: true, close: vi.fn() };
    game.input = {
      isTouchDevice: false,
      isPointerLocked: false,
      resetPointerState: vi.fn(),
      anyClickEver: true,
    };
    game.hud = { setPauseMode: vi.fn(), showPointerLockHint: vi.fn() };
    game._freeSpectatorState = { active: false };
    game._setPointerUnlockGrace = vi.fn();
    game._reacquirePointerLockAfterPause = vi.fn();

    Game.prototype._requestPauseResume.call(game, { allowPointerLockFallback: true });

    expect(game.pauseMenu.close).toHaveBeenCalledWith({ invokeResume: false });
    expect(game.hud.setPauseMode).toHaveBeenCalledWith(false);
    expect(game._setPointerUnlockGrace).toHaveBeenCalledWith(1200);
    expect(game.hud.showPointerLockHint).toHaveBeenCalledWith('Pointer unlocked. Click to continue');
    expect(game._reacquirePointerLockAfterPause).not.toHaveBeenCalled();
  });

  it('keeps pointer lock before scheduling a click-only round overlay by default', () => {
    const game = Object.create(Game.prototype);
    game._roundResetTimer = null;
    game._cycleMessageTimer = null;
    game._showRoundOverlay = vi.fn();
    game._hideRoundOverlay = vi.fn();
    game._resetCombatLoop = vi.fn();

    const previousDocument = globalThis.document;
    const fakeDocument = {
      pointerLockElement: {},
      exitPointerLock: vi.fn(),
    };

    try {
      globalThis.document = fakeDocument;
      game._scheduleRoundReset(
        'Caught by the Cloud!',
        'Round continues...',
        2200,
        { rebuildBots: true, resetScore: true },
        null,
        { requireClickToContinue: true, overlayOptions: { minShowMs: 140, clickHintFirst: true } },
      );

      expect(fakeDocument.exitPointerLock).not.toHaveBeenCalled();
      expect(game._roundResetClickOnly).toBe(true);
      expect(game._showRoundOverlay).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.document = previousDocument;
    }
  });

  it('can explicitly release pointer lock for click overlays when requested', () => {
    const game = Object.create(Game.prototype);
    game._roundResetTimer = null;
    game._cycleMessageTimer = null;
    game._showRoundOverlay = vi.fn();
    game._hideRoundOverlay = vi.fn();
    game._resetCombatLoop = vi.fn();

    const previousDocument = globalThis.document;
    const fakeDocument = {
      pointerLockElement: {},
      exitPointerLock: vi.fn(),
    };

    try {
      globalThis.document = fakeDocument;
      game._scheduleRoundReset(
        'Caught by the Cloud!',
        'Round continues...',
        2200,
        { rebuildBots: true, resetScore: true },
        null,
        {
          requireClickToContinue: true,
          releasePointerLockForClick: true,
          overlayOptions: { minShowMs: 140, clickHintFirst: true },
        },
      );

      expect(fakeDocument.exitPointerLock).toHaveBeenCalledTimes(1);
      expect(game._roundResetClickOnly).toBe(true);
      expect(game._showRoundOverlay).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.document = previousDocument;
    }
  });

  it('consumes Space as continue key while click-only reset overlay is active', () => {
    const game = Object.create(Game.prototype);
    game._photoPauseActive = false;
    game.pauseMenu = { isPaused: false };
    game._roundResetClickOnly = true;
    game._roundResetTimer = null;
    game._roundResetPending = true;
    game._overlayQueue = [];
    game._hideRoundOverlay = vi.fn();
    const onReset = vi.fn();
    game._pendingResetCallback = onReset;

    const downEvent = { key: ' ', code: 'Space', repeat: false, preventDefault: vi.fn() };

    Game.prototype._handlePauseToggleKeyDown.call(game, downEvent);

    expect(downEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(game._roundResetClickOnly).toBe(false);
    expect(game._roundResetPending).toBe(false);
  });

  it('accepts an early click for click-to-continue overlays after minimum display time', () => {
    vi.useFakeTimers();

    const game = Object.create(Game.prototype);
    game._roundOverlay = {
      style: { pointerEvents: 'none' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    game._overlayClickHandlerBound = null;
    game._overlayGlobalPointerDownHandlerBound = null;
    game._overlayCurrentMinShowMs = 140;
    game._overlayShownAt = 1000;
    game._roundResetTimer = null;
    game._roundResetClickOnly = true;
    game._roundResetPending = true;
    const onReset = vi.fn();
    game._pendingResetCallback = onReset;
    game._drainOverlayQueue = vi.fn();

    const originalNow = performance.now;
    let now = 1000;
    performance.now = () => now;

    try {
      Game.prototype._installOverlayClickSkip.call(game);
      const clickHandler = game._overlayClickHandlerBound;
      expect(typeof clickHandler).toBe('function');

      // User clicks before minShowMs has elapsed.
      now = 1060;
      clickHandler();
      expect(onReset).toHaveBeenCalledTimes(0);

      // After remaining delay + cushion, the same click should complete the reset.
      now = 1210;
      vi.advanceTimersByTime(120);

      expect(onReset).toHaveBeenCalledTimes(1);
      expect(game._roundResetClickOnly).toBe(false);
      expect(game._roundResetPending).toBe(false);
    } finally {
      performance.now = originalNow;
      vi.useRealTimers();
    }
  });

  it('resets the arena state before handing the player back in on rejoin', () => {
    const game = Object.create(Game.prototype);
    game._resetCombatLoop = vi.fn();
    game.startFlow = { beginHandoff: vi.fn() };

    game._handleRejoinRequest();

    expect(game._resetCombatLoop).toHaveBeenCalledWith();
    expect(game.startFlow.beginHandoff).toHaveBeenCalledWith({ duration: 0.52, queueShot: true });
  });

  it('starts death beat and respawn flow when the player dies', () => {
    const game = Object.create(Game.prototype);
    const player = {
      id: 1,
      position: new THREE.Vector3(2, 3, 4),
      color: 0xffffff,
      mesh: { visible: true },
      onDeath: vi.fn(),
    };
    const killer = { position: new THREE.Vector3(5, 6, 7) };
    game.player = player;
    game.particles = { emit: vi.fn() };
    game.audio = { play: vi.fn() };
    game.juice = { addScreenShake: vi.fn() };
    game.renderer = { startDeathBeat: vi.fn() };
    game.respawnFlow = { beginDeathBeat: vi.fn() };

    game._onFairyDeath(player, killer);

    expect(game.renderer.startDeathBeat).toHaveBeenCalledTimes(1);
    expect(game.respawnFlow.beginDeathBeat).toHaveBeenCalledTimes(1);
  });

  it('keeps the current round team size when resetting only the current round', () => {
    const game = Object.create(Game.prototype);
    game.weapon = { cleanup: vi.fn() };
    game.renderer = { scene: {}, setCameraMode: vi.fn() };
    game.combat = { recentExplosions: [] };
    game._respawnTimers = new Map();
    game.cloud = { reset: vi.fn() };
    game.scoring = { resetSession: vi.fn(), resetRound: vi.fn() };
    game._resetCloudCatchSummary = vi.fn();
    game._rebuildBotRoster = vi.fn();
    game._applyTeamColors = vi.fn();
    game._spawnPlayer = vi.fn();
    game.introFlow = { resetToSpectator: vi.fn() };
    game.player = {
      isDead: false,
      gameState: 'active',
      velocity: new THREE.Vector3(),
      position: new THREE.Vector3(),
      mesh: { visible: true },
    };
    game.bots = [{}];
    game._persistRoundProgress = vi.fn();
    game._getInitialTeamSize = () => 3;
    game._getDesiredBotCount = () => 1;
    game._currentTeamSize = 6;

    game._resetRound({ rebuildBots: true });

    expect(game._currentTeamSize).toBe(6);
    expect(game._persistRoundProgress).toHaveBeenCalled();
  });

  it('clears free spectator state and resets renderer camera state on restart', () => {
    const game = Object.create(Game.prototype);
    game.weapon = { cleanup: vi.fn() };
    game.renderer = { scene: {}, setCameraMode: vi.fn(), resetCameraState: vi.fn() };
    game.combat = { recentExplosions: [] };
    game._respawnTimers = new Map();
    game.cloud = { reset: vi.fn() };
    game.scoring = { resetSession: vi.fn(), resetRound: vi.fn() };
    game._resetCloudCatchSummary = vi.fn();
    game.startFlow = { resetToAttract: vi.fn() };
    game.respawnFlow = { reset: vi.fn() };
    game._rebuildBotRoster = vi.fn();
    game._applyTeamColors = vi.fn();
    game._persistRoundProgress = vi.fn();
    game._setPointerUnlockGrace = vi.fn();
    game._getDesiredBotCount = () => 1;
    game._getCurrentTeamSize = () => 4;
    game._getInitialTeamSize = () => 3;
    game.bots = [{}];
    game.allFairies = [{ gameState: 'active' }];
    game._freeSpectatorState = { active: true, savedPlayerState: { position: new THREE.Vector3(1, 2, 3) } };
    game._currentTeamSize = 6;
    game.player = {
      isDead: false,
      gameState: 'active',
      velocity: new THREE.Vector3(1, 2, 3),
      position: new THREE.Vector3(4, 5, 6),
      mesh: { visible: true },
    };

    game._resetRound({ rebuildBots: true, resetTeamSize: true });

    expect(game._freeSpectatorState.active).toBe(false);
    expect(game._freeSpectatorState.savedPlayerState).toBe(null);
    expect(game._currentTeamSize).toBe(3);
    expect(game.renderer.setCameraMode).toHaveBeenCalledWith('spectator');
    expect(game.renderer.resetCameraState).toHaveBeenCalledWith({ mode: 'spectator', allEntities: game.allFairies });
  });

  it('loads the current saved team size from storage', () => {
    const game = Object.create(Game.prototype);
    game.runtimeTuning = { initialTeamSize: 3 };
    const originalStorage = globalThis.localStorage;
    const storage = {
      getItem() { return JSON.stringify({ highestTeamSize: 7, currentTeamSize: 4 }); },
      setItem() {},
    };

    try {
      globalThis.localStorage = storage;
      expect(game._loadPersistedCurrentTeamSize()).toBe(4);
    } finally {
      globalThis.localStorage = originalStorage;
    }
  });

  it('applies the fixed default team colors to actors', () => {
    const originalColors = [...TEAM_COLORS];
    const playerMesh = createFakeFairyMesh();
    const allyMesh = createFakeFairyMesh();
    const enemyMesh = createFakeFairyMesh();
    const game = Object.create(Game.prototype);
    game.player = { teamId: 0, color: originalColors[0], mesh: playerMesh };
    game.bots = [
      { teamId: 0, color: originalColors[0], mesh: allyMesh },
      { teamId: 1, color: originalColors[1], mesh: enemyMesh },
    ];
    game.teamCloudCaptures = { 0: 0, 1: 0 };
    game._getCurrentTeamSize = () => 3;
    game.hud = { updateCloudCatchSummary: vi.fn() };

    try {
      TEAM_COLORS[0] = DEFAULT_TEAM_COLORS[0];
      TEAM_COLORS[1] = DEFAULT_TEAM_COLORS[1];
      game._applyTeamColors();

      const playerTorsoEmissive = playerMesh.getObjectByName('fairyTorso').material.emissive.getHex();
      const allyTorsoEmissive = allyMesh.getObjectByName('fairyTorso').material.emissive.getHex();
      const enemyTorsoEmissive = enemyMesh.getObjectByName('fairyTorso').material.emissive.getHex();

      expect(TEAM_COLORS.slice(0, 2)).toEqual(DEFAULT_TEAM_COLORS);
      expect(game.player.color).toBe(DEFAULT_TEAM_COLORS[0]);
      expect(game.bots[0].color).toBe(DEFAULT_TEAM_COLORS[0]);
      expect(game.bots[1].color).toBe(DEFAULT_TEAM_COLORS[1]);
      expect(playerTorsoEmissive).toBe(allyTorsoEmissive);
      expect(enemyTorsoEmissive).not.toBe(playerTorsoEmissive);
      expect(game.hud.updateCloudCatchSummary).toHaveBeenCalled();
    } finally {
      TEAM_COLORS[0] = originalColors[0];
      TEAM_COLORS[1] = originalColors[1];
    }
  });

  it('reapplies team colors when rebuildBots only reseats surviving bots', () => {
    const game = Object.create(Game.prototype);
    game.weapon = { cleanup: vi.fn() };
    game.renderer = { scene: {}, remove: vi.fn(), setCameraMode: vi.fn(), resetCameraState: vi.fn() };
    game.combat = { recentExplosions: [] };
    game._respawnTimers = new Map();
    game.cloud = { reset: vi.fn() };
    game.scoring = { resetSession: vi.fn(), resetRound: vi.fn() };
    game._resetCloudCatchSummary = vi.fn();
    game.startFlow = { setRoundIntro: vi.fn(), resetToAttract: vi.fn() };
    game.respawnFlow = { reset: vi.fn() };
    game._freeSpectatorState = { active: false, savedPlayerState: null };
    game._stopFinalVictoryCelebration = vi.fn();
    game._hideRoundOverlay = vi.fn();
    game._clearKnockbackTrails = vi.fn();
    game._applyTeamColors = vi.fn();
    game._persistRoundProgress = vi.fn();
    game._getCurrentTeamSize = () => 3;
    game._getDesiredBotCount = () => 5;
    game._getBotTeam = Game.prototype._getBotTeam;
    game._getEffectiveFlightSpeed = vi.fn(() => 1);
    game.runtimeTuning = { botFlightSpeed: 1, initialTeamSize: 3 };
    game.arena = { spawnSystem: { selectSpawn: vi.fn(() => new THREE.Vector3(1, 2, 3)) } };
    game.player = { isDead: false, gameState: 'active', velocity: new THREE.Vector3(), position: new THREE.Vector3(), mesh: { visible: true } };
    game.bots = Array.from({ length: 5 }, (_, index) => ({
      id: index + 1,
      teamId: 0,
      mesh: {},
      setSpeedMultiplier: vi.fn(),
      respawn: vi.fn(),
      reassignName: vi.fn(),
    }));
    game.allFairies = [game.player, ...game.bots];

    game._resetCombatLoop({ rebuildBots: true, resetTeamSize: false });

    expect(game.bots.map((bot) => bot.teamId)).toEqual([0, 0, 1, 1, 1]);
    expect(game._applyTeamColors).toHaveBeenCalledTimes(1);
  });
});