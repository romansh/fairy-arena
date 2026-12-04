import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Game } from '../src/core/Game.js';
import { Fairy } from '../src/entities/Fairy.js';
import { CloudMonster } from '../src/entities/CloudMonster.js';
import { SpawnSystem } from '../src/arena/SpawnSystem.js';
import { RespawnController } from '../src/ui/RespawnController.js';
import { LivesSystem } from '../src/systems/LivesSystem.js';
import {
  LOSS_SCREEN_AUTO_CONTINUE_SEC,
  PLAYER_SAFE_SPAWN_DISTANCE,
  PLAYER_SPAWN_PROTECTION_DURATION,
} from '../src/constants.js';

afterEach(() => {
  vi.restoreAllMocks();
});

/** A game in the middle of a round, with everything a cloud catch touches stubbed. */
function createCatchGame(patch = {}) {
  const game = Object.create(Game.prototype);
  game.audio = { play: vi.fn(), playAtDistance: vi.fn() };
  game.particles = { emit: vi.fn() };
  game.juice = { addScreenShake: vi.fn() };
  game.weapon = { cleanup: vi.fn() };
  game.renderer = { startDeathBeat: vi.fn() };
  game.respawnFlow = { beginDeathBeat: vi.fn(), reset: vi.fn() };
  game.cloud = { position: new THREE.Vector3(5, 5, 5), setFaceCalm: vi.fn() };
  game.hud = {
    setLives: vi.fn(),
    pulseLives: vi.fn(),
    updateCloudCatchSummary: vi.fn(),
    updateRoundProgress: vi.fn(),
    showCaptureAlert: vi.fn(),
    showKillFeed: vi.fn(),
    showScorePopup: vi.fn(),
  };
  game.player = {
    isDead: false,
    isInvulnerable: false,
    color: 0x00ffff,
    position: new THREE.Vector3(1, 2, 3),
    mesh: { visible: true },
    onDeath: vi.fn(function onDeath() { this.isDead = true; }),
  };
  game.teamCloudCaptures = { 0: 0, 1: 0 };
  game._currentTeamSize = 3;
  game.runtimeTuning = { initialTeamSize: 3 };
  game.arenaConfig = { roundCount: 5 };
  game._roundClearCounts = [0, 0, 0, 0, 0];
  game._scheduleRoundReset = vi.fn();
  return Object.assign(game, patch);
}

function revive(game) {
  game.player.isDead = false;
}

describe('a cloud touch with lives left', () => {
  it('costs one life and nothing else: no round reset, no team capture, no mercy bookkeeping', () => {
    const game = createCatchGame();

    game._onPlayerCaughtByCloud();

    expect(game._lives.lives).toBe(2);
    expect(game._scheduleRoundReset).not.toHaveBeenCalled();
    expect(game.teamCloudCaptures[0]).toBe(0);
    expect(game._consecutiveRoundLosses).toBeUndefined();
    expect(game._roundOutcomeNoted).toBeFalsy();
    expect(game._roundClearCounts).toEqual([0, 0, 0, 0, 0]); // no attempt recorded
    expect(game.player.onDeath).toHaveBeenCalledTimes(1);
    expect(game.audio.play).toHaveBeenCalledWith('capture', 0.9);
  });

  it('shows the loss on the lives widget and in the death beat, and schedules the respawn', () => {
    const game = createCatchGame();

    game._onPlayerCaughtByCloud();

    expect(game.hud.setLives).toHaveBeenLastCalledWith(2, 3);
    expect(game.hud.pulseLives).toHaveBeenCalledTimes(1);
    expect(game.renderer.startDeathBeat).toHaveBeenCalledWith(game.player.position, game.cloud.position, 0.5);
    expect(game.respawnFlow.beginDeathBeat).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'caught',
      duration: 0.5,
      message: { title: 'Life lost', sub: '2 lives left' },
    }));
    expect(game._lives.isRespawnPending()).toBe(true);
  });

  it('ignores touches while the player is out or shielded', () => {
    const dead = createCatchGame();
    dead.player.isDead = true;
    dead._onPlayerCaughtByCloud();
    expect(dead.player.onDeath).not.toHaveBeenCalled();
    expect(dead._lives).toBeUndefined();

    const shielded = createCatchGame();
    shielded.player.isInvulnerable = true;
    shielded._onPlayerCaughtByCloud();
    expect(shielded.player.onDeath).not.toHaveBeenCalled();
  });

  it('costs no life when the round is already decided', () => {
    const game = createCatchGame({ _roundResetPending: true });
    game._onPlayerCaughtByCloud();
    expect(game._lives).toBeUndefined();
    expect(game.respawnFlow.beginDeathBeat).toHaveBeenCalledWith(expect.objectContaining({ message: null }));
  });
});

describe('the last life', () => {
  function loseAllLives(game) {
    game._onPlayerCaughtByCloud();
    revive(game);
    game._onPlayerCaughtByCloud();
    revive(game);
    game._onPlayerCaughtByCloud();
  }

  it('loses the round once, with the loss screen: score kept, no click, no pointer-lock release', () => {
    const game = createCatchGame();
    game._getRoundStats().addSurvivalTime(42.3);
    for (let i = 0; i < 17; i++) game._getRoundStats().notePush();
    game._getRoundStats().noteScoop();

    loseAllLives(game);

    expect(game._scheduleRoundReset).toHaveBeenCalledTimes(1);
    const [title, subtitle, delay, resetOptions, beforeReset, options] = game._scheduleRoundReset.mock.calls[0];
    expect(title).toBe('The cloud caught you');
    expect(subtitle).toContain('Survived 0:42 · Pushed 17 · Scooped 1');
    expect(subtitle).toContain('Tip: ');
    expect(subtitle).toContain('Next try in 3');
    expect(delay).toBe(0);
    expect(resetOptions).toEqual({ rebuildBots: true, resetScore: false, autoStartRound: true });
    expect(beforeReset).toBeNull();
    expect(options.autoContinueSec).toBe(LOSS_SCREEN_AUTO_CONTINUE_SEC);
    expect(options.requireClickToContinue).toBeUndefined();
    expect(options.releasePointerLockForClick).toBeUndefined();
    expect(options.overlayOptions.showClickHint).toBe(false);
  });

  it('counts as a lost round and takes the player out of the ALLIES count', () => {
    const game = createCatchGame({ _consecutiveRoundLosses: 0 });
    loseAllLives(game);
    expect(game._consecutiveRoundLosses).toBe(1);
    expect(game.teamCloudCaptures[0]).toBe(1);
    expect(game._getTeamActiveCount(0)).toBe(2);
    expect(game._roundClearCounts[0]).toBe(1); // one attempt recorded, not three
    expect(game.respawnFlow.beginDeathBeat).toHaveBeenLastCalledWith(expect.objectContaining({ message: null }));
    expect(game._lives.isRespawnPending()).toBe(false);
  });

  it('does not repeat the previous tip on the next loss screen', () => {
    const game = createCatchGame();
    loseAllLives(game);
    const firstTip = game._lastLossTip;
    game._roundResetPending = false;
    game._getLives().reset();
    revive(game);
    loseAllLives(game);
    expect(game._lastLossTip).not.toBe(firstTip);
  });
});

describe('ALLIES counter under the lives rule', () => {
  function createTeamGame() {
    const game = createCatchGame();
    game.scoring = { onBotCapturedByCloud: vi.fn(), score: 0 };
    game._updateTeamObjectivesUI = vi.fn();
    game._handleFullTeamCapture = vi.fn();
    game.bots = [
      { id: 11, teamId: 0, name: 'Pip', position: new THREE.Vector3(1, 0, 0) },
      { id: 12, teamId: 0, name: 'Moss', position: new THREE.Vector3(2, 0, 0) },
    ];
    return game;
  }

  it('keeps the round going when every ally bot is scooped while the player has lives', () => {
    const game = createTeamGame();
    game._registerCloudCapture(11);
    game._registerCloudCapture(12);

    expect(game._getTeamActiveCount(0)).toBe(1); // the player is still in
    expect(game._handleFullTeamCapture).not.toHaveBeenCalled();

    game._onPlayerCaughtByCloud(); // a lost life does not change the count
    expect(game._getTeamActiveCount(0)).toBe(1);
    expect(game._scheduleRoundReset).not.toHaveBeenCalled();
  });

  it('drops to zero with the last life', () => {
    const game = createTeamGame();
    game._registerCloudCapture(11);
    game._registerCloudCapture(12);
    for (let i = 0; i < 3; i++) {
      revive(game);
      game._onPlayerCaughtByCloud();
    }
    expect(game._getTeamActiveCount(0)).toBe(0);
    expect(game._scheduleRoundReset).toHaveBeenCalledTimes(1);
  });

  it('comments on the last ally and on the player being alone, counting the player in', () => {
    const game = createCatchGame({
      startFlow: { isGameplayActive: () => true },
      _freeSpectatorState: { active: false },
      scoring: { roundTime: 0 },
      _currentTeamSize: 4,
    });
    game.player.killStreak = 0;
    game._showRoundCommentary = vi.fn();
    game.teamCloudCaptures = { 0: 2, 1: 0 }; // two of three ally bots scooped
    game._maybeShowRoundCommentary();
    expect(game._showRoundCommentary).toHaveBeenCalledWith('ally-one', expect.stringContaining('Last ally'), expect.any(String));
    game.teamCloudCaptures = { 0: 3, 1: 0 };
    game._maybeShowRoundCommentary();
    expect(game._showRoundCommentary).toHaveBeenCalledWith('ally-none', expect.stringContaining('up to you'), expect.any(String));
  });
});

describe('round stats for the loss screen', () => {
  it('counts the player\'s hits on enemies as pushes, not on allies', () => {
    const game = createCatchGame();
    game.scoring = { onPlayerHitBot: vi.fn(() => 3), score: 0, getBestScore: () => 0 };
    game.hud.updateObjectiveScore = vi.fn();
    game._applyPlayerHitScore({ type: 'bot', teamId: 1, position: new THREE.Vector3() });
    game._applyPlayerHitScore({ type: 'bot', teamId: 1, position: new THREE.Vector3() });
    game._applyPlayerHitScore({ type: 'bot', teamId: 0, position: new THREE.Vector3() });
    expect(game._getRoundStats().pushes).toBe(2);
  });

  it('counts scoops credited to the player', () => {
    const game = createCatchGame();
    game.scoring = { onBotCapturedByCloud: vi.fn(), score: 0, getBestScore: () => 0 };
    game.hud.updateObjectiveScore = vi.fn();
    game._updateTeamObjectivesUI = vi.fn();
    game.bots = [
      { id: 21, teamId: 1, position: new THREE.Vector3(), lastPlayerHitAt: performance.now() },
      { id: 22, teamId: 1, position: new THREE.Vector3(), lastPlayerHitAt: null },
    ];
    game._registerCloudCapture(21);
    game._registerCloudCapture(22);
    expect(game._getRoundStats().scoops).toBe(1);
  });
});

describe('automatic respawn after a lost life', () => {
  function ringPoints(radius = 21.5) {
    const heights = [4.8, 7.2, 9.8, 12.6, 15.2];
    return Array.from({ length: 8 }, (_, i) => {
      const angle = (i / 8) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(angle) * radius, heights[i % 5], Math.sin(angle) * radius);
    });
  }

  function createRespawnGame() {
    const game = createCatchGame();
    game.player = new Fairy(0x00ffff);
    game.player.type = 'player';
    game.player.useVelocityFacing = false;
    game.allFairies = [game.player];
    game.runtimeTuning = { playerFlightSpeed: 1.45, botFlightSpeed: 1.65, initialTeamSize: 3 };
    game.arena = { spawnSystem: new SpawnSystem() };
    game.arena.spawnSystem.init(ringPoints());
    game.combat = { recentExplosions: [] };
    game.cloud = new CloudMonster({ add() {}, remove() {} });
    game.cloud.position.set(21.5, 8, 0); // on top of ring point 0
    game.cloud.velocity.set(0, 0, 0);
    game.player.position.copy(game.cloud.position);
    game.renderer = { startDeathBeat: vi.fn(), setCameraMode: vi.fn(), startFlyIn: vi.fn() };
    game.startFlow = { isGameplayActive: () => true };
    game._freeSpectatorState = { active: false };
    game._setPointerUnlockGrace = vi.fn();
    return game;
  }

  it('brings the player back after the delay, away from the cloud, with the long spawn shield', () => {
    for (let run = 0; run < 10; run++) {
      const game = createRespawnGame();
      game._onPlayerCaughtByCloud();
      expect(game.player.isDead).toBe(true);

      expect(game._updateLifeLossRespawn(0.5)).toBe(false);
      expect(game.player.isDead).toBe(true);
      expect(game._updateLifeLossRespawn(0.55)).toBe(true);

      const { player } = game;
      expect(player.isDead).toBe(false);
      expect(player.gameState).toBe('active');
      expect(player.isInvulnerable).toBe(true);
      expect(player.invulnerableUntil - performance.now()).toBeGreaterThan(PLAYER_SPAWN_PROTECTION_DURATION - 200);
      expect(player.position.distanceTo(game.cloud.position)).toBeGreaterThanOrEqual(PLAYER_SAFE_SPAWN_DISTANCE);
      expect(game.respawnFlow.reset).toHaveBeenCalledTimes(1);
      expect(game.renderer.setCameraMode).toHaveBeenCalledWith('follow');
      expect(game._lives.lives).toBe(2);
      expect(game._scheduleRoundReset).not.toHaveBeenCalled();
    }
  });

  it('waits while the player is in free spectator mode or the round is not running', () => {
    const game = createRespawnGame();
    game._onPlayerCaughtByCloud();
    game._freeSpectatorState.active = true;
    expect(game._updateLifeLossRespawn(5)).toBe(false);
    game._freeSpectatorState.active = false;
    game.startFlow = { isGameplayActive: () => false };
    expect(game._updateLifeLossRespawn(5)).toBe(false);
    expect(game.player.isDead).toBe(true);
    expect(game._lives.isRespawnPending()).toBe(true);
    game.startFlow = { isGameplayActive: () => true };
    expect(game._updateLifeLossRespawn(1.01)).toBe(true);
  });

  it('drops the respawn when the round ends meanwhile (the next round start brings the player back)', () => {
    const game = createRespawnGame();
    game._onPlayerCaughtByCloud();
    game._roundResetPending = true;
    expect(game._updateLifeLossRespawn(2)).toBe(false);
    expect(game._lives.isRespawnPending()).toBe(false);
    expect(game.player.isDead).toBe(true);
  });
});

describe('timers while paused', () => {
  const previousRaf = globalThis.requestAnimationFrame;
  afterEach(() => {
    globalThis.requestAnimationFrame = previousRaf;
  });

  it('a paused frame advances neither the respawn delay nor the loss countdown', () => {
    globalThis.requestAnimationFrame = vi.fn();
    const game = Object.create(Game.prototype);
    game._running = true;
    game.pauseMenu = { isPaused: true };
    game.hud = { show: vi.fn(), updateRoundProgress: vi.fn(), setCrosshairVisible: vi.fn() };
    game.input = { consumeLookDelta: vi.fn(), endFrame: vi.fn() };
    game._updateTeamObjectivesUI = vi.fn();
    game._getCompletedRoundCount = () => 0;
    game._getRoundLimit = () => 5;
    game._lives = new LivesSystem({ respawnDelaySec: 0.01 });
    game._lives.loseLife();
    game._roundResetClickOnly = true;
    game._pendingResetCallback = vi.fn();
    game._roundResetAutoContinue = { remainingSec: 0.01, elapsedSec: 2, minShowSec: 0.7, label: null };
    const respawnSpy = vi.spyOn(game, '_updateLifeLossRespawn');
    const countdownSpy = vi.spyOn(game, '_tickRoundResetAutoContinue');

    for (let i = 0; i < 5; i++) game._update();

    expect(respawnSpy).not.toHaveBeenCalled();
    expect(countdownSpy).not.toHaveBeenCalled();
    expect(game._lives.isRespawnPending()).toBe(true);
    expect(game._pendingResetCallback).not.toHaveBeenCalled();
    expect(game._roundResetAutoContinue.remainingSec).toBe(0.01);
  });
});

describe('loss screen countdown', () => {
  function createLossGame() {
    const game = Object.create(Game.prototype);
    game._roundResetTimer = null;
    game._cycleMessageTimer = null;
    game._overlayQueue = [];
    game.pauseMenu = { isPaused: false };
    game._photoPauseActive = false;
    game.input = { isTouchDevice: false, swallowBrakeKey: vi.fn() };
    game._showRoundOverlay = vi.fn();
    game._hideRoundOverlay = vi.fn();
    game._resetCombatLoop = vi.fn();
    game._openPauseMenu = vi.fn(() => { game.pauseMenu.isPaused = true; });
    const countdownEl = { textContent: '' };
    game._roundOverlay = { querySelector: vi.fn((selector) => (selector.includes('loss-countdown') ? countdownEl : null)) };
    game._countdownEl = countdownEl;
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    game._scheduleRoundLoss('cloud');
    game._setTimeoutSpy = setTimeoutSpy;
    return game;
  }

  function key(code) {
    return { code, key: code, repeat: false, preventDefault: vi.fn(), target: null };
  }

  it('shows the screen without a wall-clock timer and blocks double scheduling', () => {
    const game = createLossGame();
    expect(game._showRoundOverlay).toHaveBeenCalledWith(
      'The cloud caught you',
      expect.stringContaining('Next try in 3'),
      null,
      expect.objectContaining({ showClickHint: false }),
    );
    expect(game._roundResetPending).toBe(true);
    expect(game._roundResetClickOnly).toBe(true);
    expect(game._roundResetTimer).toBeNull();
    expect(game._setTimeoutSpy).not.toHaveBeenCalled();

    game._scheduleRoundLoss('team'); // guarded by _roundResetPending
    expect(game._showRoundOverlay).toHaveBeenCalledTimes(1);
  });

  it('counts down on game time, updates the line, and retries the same round with the score kept', () => {
    const game = createLossGame();
    let elapsed = 0;
    while (elapsed < LOSS_SCREEN_AUTO_CONTINUE_SEC - 0.06) {
      expect(game._tickRoundResetAutoContinue(0.05)).toBe(false);
      elapsed += 0.05;
      if (Math.abs(elapsed - 1.0) < 0.001) expect(game._countdownEl.textContent).toBe('Next try in 2 · Click or press Space');
    }
    expect(game._countdownEl.textContent).toBe('Next try in 1 · Click or press Space');
    expect(game._resetCombatLoop).not.toHaveBeenCalled();
    let done = false;
    for (let i = 0; i < 4 && !done; i++) done = game._tickRoundResetAutoContinue(0.05);
    expect(done).toBe(true);
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game._resetCombatLoop).toHaveBeenCalledWith({ rebuildBots: true, resetScore: false, autoStartRound: true });
    expect(game._roundResetPending).toBe(false);
    expect(game._roundResetClickOnly).toBe(false);
    expect(game._roundResetAutoContinue).toBeNull();
  });

  it('Space or Enter continue at once, but not in the first moment the screen is up', () => {
    const game = createLossGame();
    const early = key('Space');
    game._handlePauseToggleKeyDown(early);
    expect(early.preventDefault).toHaveBeenCalled();
    expect(game._resetCombatLoop).not.toHaveBeenCalled();

    game._tickRoundResetAutoContinue(0.8);
    game._handlePauseToggleKeyDown(key('Enter'));
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
    expect(game.input.swallowBrakeKey).toHaveBeenCalled();
  });

  it('a click continues too (after the minimum display time)', () => {
    const game = createLossGame();
    game.input.wasClicked = true;
    expect(game._consumeRoundResetClickToContinue()).toBe(false);
    game._tickRoundResetAutoContinue(0.8);
    expect(game._consumeRoundResetClickToContinue()).toBe(true);
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
  });

  it('P / Esc pause the countdown; keys under the menu do not continue; it resumes where it was', () => {
    const game = createLossGame();
    game._tickRoundResetAutoContinue(1);
    game._handlePauseToggleKeyDown(key('KeyP'));
    expect(game._openPauseMenu).toHaveBeenCalledTimes(1);
    expect(game.pauseMenu.isPaused).toBe(true);

    const enter = key('Enter');
    game._handlePauseToggleKeyDown(enter);
    expect(enter.preventDefault).not.toHaveBeenCalled(); // the menu keeps Enter for its buttons
    expect(game._resetCombatLoop).not.toHaveBeenCalled();
    expect(game._completeRoundResetClickToContinue()).toBe(false);
    expect(game._roundResetAutoContinue.remainingSec).toBeCloseTo(LOSS_SCREEN_AUTO_CONTINUE_SEC - 1, 9);

    game.pauseMenu.isPaused = false; // resumed
    expect(game._tickRoundResetAutoContinue(LOSS_SCREEN_AUTO_CONTINUE_SEC)).toBe(true);
    expect(game._resetCombatLoop).toHaveBeenCalledTimes(1);
  });

  it('click-only overlays without a countdown still swallow P / Esc', () => {
    const game = createLossGame();
    game._roundResetAutoContinue = null; // e.g. "New Cycle Begins"
    game._handlePauseToggleKeyDown(key('KeyP'));
    expect(game._openPauseMenu).not.toHaveBeenCalled();
  });
});

describe('round start refills the lives', () => {
  it('resets lives, stats and any countdown, and keeps the score', () => {
    const game = Object.create(Game.prototype);
    Object.assign(game, {
      weapon: { cleanup: vi.fn() },
      renderer: { scene: {}, setCameraMode: vi.fn(), resetCameraState: vi.fn() },
      combat: { recentExplosions: [] },
      _respawnTimers: new Map(),
      scoring: { resetSession: vi.fn(), resetRound: vi.fn() },
      _resetCloudCatchSummary: vi.fn(),
      startFlow: { setRoundIntro: vi.fn(), resetToAttract: vi.fn(), beginHandoff: vi.fn() },
      respawnFlow: { reset: vi.fn() },
      _stopFinalVictoryCelebration: vi.fn(),
      _hideRoundOverlay: vi.fn(),
      _clearKnockbackTrails: vi.fn(),
      _setPointerUnlockGrace: vi.fn(),
      _startRoundDifficulty: vi.fn(),
      _persistRoundProgress: vi.fn(),
      hud: { setLives: vi.fn() },
      bots: undefined,
      player: null,
    });
    game._getLives().loseLife();
    game._getLives().loseLife();
    game._getRoundStats().notePush();
    game._roundResetAutoContinue = { remainingSec: 1 };

    game._resetCombatLoop({ rebuildBots: true, resetScore: false, autoStartRound: true });

    expect(game._lives.lives).toBe(3);
    expect(game._lives.isRespawnPending()).toBe(false);
    expect(game.hud.setLives).toHaveBeenLastCalledWith(3, 3);
    expect(game._roundStats.pushes).toBe(0);
    expect(game._roundResetAutoContinue).toBeNull();
    expect(game.scoring.resetRound).toHaveBeenCalledWith(true);
    expect(game.scoring.resetSession).not.toHaveBeenCalled();
  });
});

describe('focus loss during the death beat, respawn delay or loss screen', () => {
  const previousDocument = globalThis.document;
  afterEach(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });

  function createBlockedGame(overrides = {}) {
    const game = Object.create(Game.prototype);
    game._running = true;
    game._photoPauseActive = false;
    game.pauseMenu = { isPaused: false };
    game.startFlow = { isGameplayActive: () => true, shouldSpectate: () => false };
    game.respawnFlow = { isBlockingGameplay: () => true, isDeathBeatActive: () => true };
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
    game._pointerUnlockGraceUntil = 0;
    game._intentionalPointerUnlockUntil = 0;
    game._openPauseMenu = vi.fn(() => { game.pauseMenu.isPaused = true; });
    return Object.assign(game, overrides);
  }

  it('a blur that cannot pause yet pauses as soon as play is back, if focus is still gone', () => {
    globalThis.document = { hidden: false, hasFocus: () => false };
    const game = createBlockedGame();
    game._handleWindowBlur();
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._autoPausePending).toBe(true);

    expect(game._consumeDeferredAutoPause()).toBe(false); // still in the death beat
    game.respawnFlow = { isBlockingGameplay: () => false, isDeathBeatActive: () => false }; // respawned
    expect(game._consumeDeferredAutoPause()).toBe(true);
    expect(game._openPauseMenu).toHaveBeenCalledWith(expect.objectContaining({ auto: true }));
    expect(game._autoPausePending).toBe(false);
  });

  it('does not pause when the player came back meanwhile', () => {
    globalThis.document = { hidden: false, hasFocus: () => true };
    const game = createBlockedGame({ _roundResetPending: true, respawnFlow: { isBlockingGameplay: () => false } });
    game._handleWindowBlur();
    expect(game._autoPausePending).toBe(true);
    game._roundResetPending = false;
    expect(game._consumeDeferredAutoPause()).toBe(false);
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._autoPausePending).toBe(false);
  });

  it('a hidden tab during the loss screen is remembered the same way', () => {
    globalThis.document = { hidden: true };
    const game = createBlockedGame({ _roundResetPending: true, _roundResetClickOnly: true });
    game._handleVisibilityChange();
    expect(game._openPauseMenu).not.toHaveBeenCalled();
    expect(game._autoPausePending).toBe(true);
  });

  it('is not remembered on the attract screen', () => {
    globalThis.document = { hidden: false, hasFocus: () => false };
    const game = createBlockedGame({ startFlow: { isGameplayActive: () => false, shouldSpectate: () => true } });
    game._handleWindowBlur();
    expect(game._autoPausePending).toBeFalsy();
  });

  it('a pointer lock lost during the death beat is no longer ignored', () => {
    const game = createBlockedGame();
    game._handlePointerLockChange(false);
    expect(game._openPauseMenu).not.toHaveBeenCalled(); // not possible during the beat
    expect(game._pointerLockLostPending).toBe(true); // ...but it pauses once the player is back
  });
});

describe('legacy "Click to rejoin" prompt', () => {
  function createFlow() {
    const flow = Object.create(RespawnController.prototype);
    flow._overlay = { style: {} };
    flow._titleEl = { textContent: '' };
    flow._subEl = { textContent: '' };
    flow.reset();
    return flow;
  }

  it('shows a life-lost message for the whole beat and hold, until the respawn resets it', () => {
    const flow = createFlow();
    flow.beginDeathBeat({ kind: 'caught', duration: 0.5, message: { title: 'Life lost', sub: '2 lives left' } });
    expect(flow._overlay.style.opacity).toBe('1');
    expect(flow._titleEl.textContent).toBe('Life lost');
    expect(flow._subEl.textContent).toBe('2 lives left');
    flow.update(0.6, { wasClicked: false });
    expect(flow.state).toBe('hold');
    expect(flow._overlay.style.opacity).toBe('1');
    expect(flow.isBlockingGameplay()).toBe(true);
    flow.reset();
    expect(flow._overlay.style.opacity).toBe('0');
    expect(flow.isBlockingGameplay()).toBe(false);
  });

  it('keeps a plain cloud catch silent (the loss screen speaks instead)', () => {
    const flow = createFlow();
    flow.beginDeathBeat({ kind: 'caught', duration: 0.5 });
    expect(flow._overlay.style.opacity).toBe('0');
    flow.update(0.6, { wasClicked: false });
    expect(flow.state).toBe('hold');
    expect(flow._overlay.style.opacity).toBe('0');
  });

  it('rejoins on Enter / Space through Game, on a click, or by itself after a few seconds', () => {
    const viaKey = createFlow();
    viaKey.beginDeathBeat({ kind: 'pushed', duration: 0.45 });
    viaKey.update(0.5, { wasClicked: false });
    expect(viaKey.isAwaitingRejoin()).toBe(true);
    expect(viaKey._subEl.textContent).toBe('Click or press Enter to rejoin');

    const game = Object.create(Game.prototype);
    game.pauseMenu = { isPaused: false };
    game._photoPauseActive = false;
    game.startFlow = { shouldSpectate: () => false };
    game.respawnFlow = viaKey;
    game.input = { swallowBrakeKey: vi.fn() };
    const enter = { code: 'Enter', key: 'Enter', repeat: false, preventDefault: vi.fn(), target: null };
    game._handlePauseToggleKeyDown(enter);
    expect(enter.preventDefault).toHaveBeenCalled();
    viaKey.update(0.016, { wasClicked: false });
    expect(viaKey.consumePendingRejoin()).toBe(true);

    const viaClick = createFlow();
    viaClick.beginDeathBeat({ kind: 'pushed', duration: 0.45 });
    viaClick.update(0.5, { wasClicked: false });
    viaClick.update(0.016, { wasClicked: true });
    expect(viaClick.consumePendingRejoin()).toBe(true);

    const byItself = createFlow();
    byItself.beginDeathBeat({ kind: 'pushed', duration: 0.45 });
    byItself.update(0.5, { wasClicked: false });
    for (let i = 0; i < 50; i++) byItself.update(0.05, { wasClicked: false });
    expect(byItself.consumePendingRejoin()).toBe(false);
    for (let i = 0; i < 15; i++) byItself.update(0.05, { wasClicked: false });
    expect(byItself.consumePendingRejoin()).toBe(true);
  });
});
