import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Game } from '../src/core/Game.js';

function createFakes() {
  return {
    platform: {
      gameplayStart: vi.fn(),
      gameplayStop: vi.fn(),
      happyTime: vi.fn(),
      reportProgress: vi.fn(),
    },
    analytics: {
      track: vi.fn(),
      trackOnce: vi.fn(),
    },
  };
}

function createGame(extra = {}) {
  const game = Object.create(Game.prototype);
  Object.assign(game, createFakes(), {
    _getRoundNumber: () => 3,
    ...extra,
  });
  return game;
}

describe('round start hook', () => {
  it('fires when the start flow enters its handoff, once per entry', () => {
    let handoff = false;
    const game = createGame({ startFlow: { isHandoff: () => handoff } });

    game._notePlatformRoundStart();
    expect(game.platform.gameplayStart).not.toHaveBeenCalled();

    handoff = true;
    game._notePlatformRoundStart();
    game._notePlatformRoundStart(); // still in the handoff: no second start
    expect(game.platform.gameplayStart).toHaveBeenCalledTimes(1);
    expect(game.analytics.trackOnce).toHaveBeenCalledWith('play_clicked');
    expect(game.analytics.track).toHaveBeenCalledWith('round_start', { round: 3 });

    handoff = false; // the handoff ended, the round is 'playing'
    game._notePlatformRoundStart();
    handoff = true; // next round / rejoin
    game._notePlatformRoundStart();
    expect(game.platform.gameplayStart).toHaveBeenCalledTimes(2);
    expect(game.analytics.track).toHaveBeenCalledTimes(2);
  });

  it('does nothing on the attract screen or without a start flow', () => {
    const game = createGame({ startFlow: { isHandoff: () => false } });
    game._notePlatformRoundStart();

    const bare = createGame();
    bare._notePlatformRoundStart();

    expect(game.platform.gameplayStart).not.toHaveBeenCalled();
    expect(bare.platform.gameplayStart).not.toHaveBeenCalled();
  });
});

describe('pause hook', () => {
  it('stops gameplay once when a live round is paused and restarts it on resume', () => {
    const game = createGame({ _isAutoPauseEligible: vi.fn(() => true) });

    game._notePlatformPause(false); // running frame: round is live
    game._notePlatformPause(true);
    game._notePlatformPause(true);
    game._notePlatformPause(true);

    expect(game.platform.gameplayStop).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledWith('pause_opened', { round: 3 });
    expect(game.platform.gameplayStart).not.toHaveBeenCalled();

    game._notePlatformPause(false);
    game._notePlatformPause(false);

    expect(game.platform.gameplayStart).toHaveBeenCalledTimes(1);
  });

  it('counts every separate pause', () => {
    const game = createGame({ _isAutoPauseEligible: vi.fn(() => true) });

    for (let n = 0; n < 3; n++) {
      game._notePlatformPause(false);
      game._notePlatformPause(true);
    }

    expect(game.analytics.track).toHaveBeenCalledTimes(3);
    expect(game.platform.gameplayStop).toHaveBeenCalledTimes(3);
  });

  it('ignores a pause over the attract screen or a round overlay (the round was not live)', () => {
    const game = createGame({ _isAutoPauseEligible: vi.fn(() => false) });

    game._notePlatformPause(false);
    game._notePlatformPause(true);
    game._notePlatformPause(false);

    expect(game.platform.gameplayStop).not.toHaveBeenCalled();
    expect(game.platform.gameplayStart).not.toHaveBeenCalled();
    expect(game.analytics.track).not.toHaveBeenCalled();
  });

  it('does not restart gameplay on resume when the round is no longer live (restart / exit from the menu)', () => {
    let live = true;
    const game = createGame({ _isAutoPauseEligible: vi.fn(() => live) });

    game._notePlatformPause(false);
    game._notePlatformPause(true);
    live = false; // the player chose Restart: back to the attract screen
    game._notePlatformPause(false);

    expect(game.platform.gameplayStart).not.toHaveBeenCalled();
  });

  it('is a no-op without platform and analytics', () => {
    const game = Object.create(Game.prototype);
    game._getRoundNumber = () => 1;
    game._isAutoPauseEligible = () => true;

    expect(() => {
      game._notePlatformPause(false);
      game._notePlatformPause(true);
      game._notePlatformPause(false);
    }).not.toThrow();
  });
});

describe('round win hook', () => {
  it('stops gameplay, tracks the win and reports progress', () => {
    const game = createGame({ _roundDurationSec: 180, _roundTimeRemainingSec: 100.4, _overtimeTriggered: false });

    game._notePlatformRoundWin(3, 8, false);

    expect(game.platform.gameplayStop).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledWith('round_win', { round: 3, seconds: 80, overtime: false });
    expect(game.platform.reportProgress).toHaveBeenCalledWith(37.5);
    expect(game.platform.happyTime).not.toHaveBeenCalled();
    expect(game.analytics.track).not.toHaveBeenCalledWith('game_complete');
  });

  it('celebrates and tracks game_complete when all rounds are completed', () => {
    const game = createGame({ _roundDurationSec: 180, _roundTimeRemainingSec: 0, _overtimeTriggered: true });

    game._notePlatformRoundWin(8, 8, true);

    expect(game.platform.reportProgress).toHaveBeenCalledWith(100);
    expect(game.platform.happyTime).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledWith('round_win', { round: 3, seconds: 180, overtime: true });
    expect(game.analytics.track).toHaveBeenCalledWith('game_complete');
  });

  it('is a no-op without platform and analytics', () => {
    const game = Object.create(Game.prototype);
    game._getRoundNumber = () => 1;

    expect(() => game._notePlatformRoundWin(1, 8, true)).not.toThrow();
  });
});

describe('win branch of _handleFullTeamCapture', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function createCaptureGame({ completed, roundLimit }) {
    return createGame({
      _roundResetPending: false,
      _roundDurationSec: 180,
      _roundTimeRemainingSec: 90,
      startFlow: { isGameplayActive: () => true, setRoundIntro: vi.fn() },
      hud: { showKillFeed: vi.fn(), showCaptureAlert: vi.fn(), clearAlerts: vi.fn(), playCoinAward: vi.fn() },
      _getRoundLimit: () => roundLimit,
      _getCompletedRoundCount: () => completed - 1,
      _roundClearCounts: [],
      _recordRoundClear: vi.fn(() => 0),
      _persistRoundProgress: vi.fn(),
      _noteRoundOutcome: vi.fn(),
      _getTeamColorHex: () => '#ffffff',
      _spawnTreeFireworks: vi.fn(),
      _scheduleRoundReset: vi.fn(),
      _startFinalVictoryCelebration: vi.fn(),
      _buildRoundAdvanceSubtitle: () => '',
    });
  }

  it('reports a normal round win when the enemy team is fully captured', () => {
    const game = createCaptureGame({ completed: 3, roundLimit: 8 });

    game._handleFullTeamCapture(1);

    // The round overlay carries "round clear" itself; no separate alert stacks on top of it.
    expect(game.hud.showCaptureAlert).not.toHaveBeenCalled();
    expect(game.hud.clearAlerts).toHaveBeenCalledTimes(1);
    expect(game.platform.gameplayStop).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledWith('round_win', { round: 3, seconds: 90, overtime: false });
    expect(game.platform.reportProgress).toHaveBeenCalledWith(37.5);
    expect(game.platform.happyTime).not.toHaveBeenCalled();
  });

  it('reports game completion on the last round', () => {
    const game = createCaptureGame({ completed: 8, roundLimit: 8 });

    game._handleFullTeamCapture(1);

    expect(game.platform.reportProgress).toHaveBeenCalledWith(100);
    expect(game.platform.happyTime).toHaveBeenCalledTimes(1);
    expect(game.analytics.track).toHaveBeenCalledWith('game_complete');
  });

  it('reports a lost round, not a win, when the player team is the one that was captured', () => {
    const game = createCaptureGame({ completed: 3, roundLimit: 8 });

    game._handleFullTeamCapture(0);

    expect(game.analytics.track).toHaveBeenCalledWith('round_lost', expect.objectContaining({ cause: 'team' }));
    expect(game.analytics.track).not.toHaveBeenCalledWith('round_win', expect.anything());
    expect(game.analytics.track).toHaveBeenCalledWith('round_reward', expect.objectContaining({ won: false }));
    expect(game.platform.gameplayStop).toHaveBeenCalledTimes(1);
    expect(game.platform.reportProgress).not.toHaveBeenCalled();
    expect(game.platform.happyTime).not.toHaveBeenCalled();
  });

  it('still works without platform and analytics', () => {
    const game = createCaptureGame({ completed: 3, roundLimit: 8 });
    delete game.platform;
    delete game.analytics;

    expect(() => game._handleFullTeamCapture(1)).not.toThrow();
  });
});

describe('first shot / first hit hooks', () => {
  function createShotGame() {
    const game = createGame({
      combat: { applyRecoil: vi.fn() },
      particles: { emit: vi.fn() },
      juice: { addScreenShake: vi.fn() },
      hud: { pulseCrosshairFire: vi.fn(), updateObjectiveScore: vi.fn(), showScorePopup: vi.fn() },
      scoring: { onPlayerHitBot: vi.fn(() => 10), score: 0, getBestScore: () => 0 },
      player: { id: 1, type: 'player', teamId: 0, color: 0x66ccff, mesh: null },
    });
    return game;
  }

  const shotFor = (owner) => ({
    owner,
    direction: new THREE.Vector3(1, 0, 0),
    position: new THREE.Vector3(0, 0, 0),
    power: 1,
  });

  it('tracks first_shot only for the player shots', () => {
    const game = createShotGame();
    const bot = { id: 2, type: 'bot', teamId: 1, color: 0xff6677, mesh: null };

    game._onPlasmaFired(shotFor(bot));
    expect(game.analytics.trackOnce).not.toHaveBeenCalled();

    game._onPlasmaFired(shotFor(game.player));
    expect(game.analytics.trackOnce).toHaveBeenCalledWith('first_shot');
  });

  it('tracks first_hit when the player hits an enemy, not for teammates or non-bots', () => {
    const game = createShotGame();
    const teammate = { id: 3, type: 'bot', teamId: 0, position: new THREE.Vector3() };
    const enemy = { id: 4, type: 'bot', teamId: 1, position: new THREE.Vector3() };

    game._applyPlayerHitScore(teammate);
    game._applyPlayerHitScore({ type: 'rocket' });
    game._applyPlayerHitScore(null);
    expect(game.analytics.trackOnce).not.toHaveBeenCalled();

    game._applyPlayerHitScore(enemy);
    expect(game.analytics.trackOnce).toHaveBeenCalledWith('first_hit');
    expect(game.scoring.onPlayerHitBot).toHaveBeenCalledTimes(1);
  });

  it('keeps shooting and scoring working without analytics', () => {
    const game = createShotGame();
    delete game.analytics;
    const enemy = { id: 4, type: 'bot', teamId: 1, position: new THREE.Vector3() };

    expect(() => game._onPlasmaFired(shotFor(game.player))).not.toThrow();
    expect(game._applyPlayerHitScore(enemy)).toBe(10);
  });
});
