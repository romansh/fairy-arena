import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { Game } from '../src/core/Game.js';
import { DEFAULT_TEAM_COLORS } from '../src/constants.js';

function createGameWarningHarness() {
  const game = Object.create(Game.prototype);
  game._cloudBeepCooldown = 0;
  game.audio = { play: vi.fn() };
  game.hud = { updateCloudDanger: vi.fn(), hideCloudDanger: vi.fn() };
  game.cloud = {
    isActive() { return true; },
    getDangerNodes() {
      return [{ position: new THREE.Vector3(0, 0, 0), radius: 2 }];
    },
  };
  game.player = {
    isDead: false,
    gameState: 'active',
    radius: 0.5,
    position: new THREE.Vector3(0, 0, 0),
  };
  return game;
}

function createGameWarningHarnessWithNodes(nodes) {
  const game = createGameWarningHarness();
  game.cloud.getDangerNodes = () => nodes;
  return game;
}

describe('Game cloud warning', () => {
  it('starts warning before the cloud is already overlapping the player', () => {
    const game = createGameWarningHarness();
    game.player.position.set(6.2, 0, 0);

    game._updateCloudWarning(1 / 60);

    expect(game.audio.play).toHaveBeenCalledWith('cloudBeep', expect.any(Number));
    expect(game._cloudBeepCooldown).toBeGreaterThan(0);
  });

  it('warns more aggressively when the cloud is close', () => {
    const game = createGameWarningHarness();
    game.player.position.set(5.25, 0, 0);

    game._updateCloudWarning(1 / 60);

    expect(game.audio.play).toHaveBeenCalledTimes(1);
    const [, volume] = game.audio.play.mock.calls[0];
    expect(volume).toBeGreaterThan(0.2);
    // quicker than at the edge of the range (1.6 s), but never faster than every 0.7 s
    expect(game._cloudBeepCooldown).toBeLessThan(1400);
    expect(game._cloudBeepCooldown).toBeGreaterThanOrEqual(700);
  });

  it('stays quiet when the cloud is still far away', () => {
    const game = createGameWarningHarness();
    game.player.position.set(25, 0, 0);

    game._updateCloudWarning(1 / 60);

    expect(game.audio.play).not.toHaveBeenCalled();
  });

  it('shows a caution warning when the head enters long-range danger radius', () => {
    const game = createGameWarningHarness();
    game.player.position.set(7.5, 0, 0);

    game._updateCloudWarning(1 / 60);

    expect(game.audio.play).toHaveBeenCalledTimes(1);
    expect(game.hud.updateCloudDanger).toHaveBeenCalledWith('CAUTION', expect.any(Number), expect.any(Number));
  });

  it('flags critical danger when the cloud almost overlaps the player', () => {
    const game = createGameWarningHarness();
    game.player.position.set(3.2, 0, 0);

    game._updateCloudWarning(1 / 60);

    expect(game.audio.play).toHaveBeenCalledTimes(1);
    const [, volume] = game.audio.play.mock.calls[0];
    expect(volume).toBeGreaterThan(0.3);
    expect(game.hud.updateCloudDanger).toHaveBeenCalledWith('CRITICAL', expect.any(Number), expect.any(Number));
  });

  it('plays the dedicated capture sound when the cloud catches the player', () => {
    const game = Object.create(Game.prototype);
    game.audio = { play: vi.fn() };
    game.particles = { emit: vi.fn() };
    game.juice = { addScreenShake: vi.fn() };
    game.player = {
      color: 0xff88aa,
      position: new THREE.Vector3(1, 2, 3),
      mesh: { visible: true },
      onDeath: vi.fn(),
    };
    game.teamCloudCaptures = { 0: 0, 1: 0 };
    game._getCurrentTeamSize = () => 3;
    game._updateTeamObjectivesUI = vi.fn();
    game._scheduleRoundReset = vi.fn();

    game._onPlayerCaughtByCloud();

    expect(game.audio.play).toHaveBeenCalledWith('capture', 0.9);
    expect(game.audio.play).toHaveBeenCalledWith('explosion', 0.28);
    // With lives left the touch costs a life; the round goes on.
    expect(game._scheduleRoundReset).not.toHaveBeenCalled();
    expect(game._lives.lives).toBe(2);
  });

  it('plays the cloud capture sound when a bot fairy is captured too', () => {
    const game = Object.create(Game.prototype);
    game.audio = { playAtDistance: vi.fn(), play: vi.fn() };
    game.hud = { showCaptureAlert: vi.fn(), showKillFeed: vi.fn() };
    game.player = {
      isDead: false,
      position: new THREE.Vector3(0, 0, 0),
    };
    game.bots = [{ id: 7, teamId: 1, position: new THREE.Vector3(3, 4, 0) }];
    game.teamCloudCaptures = { 0: 0, 1: 0 };
    game._getCurrentTeamSize = () => 3;
    game.scoring = { onBotCapturedByCloud: vi.fn() };
    game._updateTeamObjectivesUI = vi.fn();

    game._registerCloudCapture(7);

    expect(game.audio.playAtDistance).toHaveBeenCalledWith('capture', 0.72, 5, 34);
    expect(game.hud.showCaptureAlert).toHaveBeenCalledWith(
      'Enemy got scooped. 2 enemies still flying.',
      `#${DEFAULT_TEAM_COLORS[1].toString(16).padStart(6, '0')}`,
      'capture',
    );
    expect(game.scoring.onBotCapturedByCloud).toHaveBeenCalledWith(7);
  });

  it('counts a bot cloud capture only once when duplicate events report the same id', () => {
    const game = Object.create(Game.prototype);
    game.audio = { playAtDistance: vi.fn(), play: vi.fn() };
    game.hud = { showCaptureAlert: vi.fn(), showKillFeed: vi.fn() };
    game.player = {
      isDead: false,
      position: new THREE.Vector3(0, 0, 0),
    };
    game.bots = [{ id: 7, teamId: 1, position: new THREE.Vector3(3, 4, 0) }];
    game.teamCloudCaptures = { 0: 0, 1: 0 };
    game._getCurrentTeamSize = () => 4;
    game.scoring = { onBotCapturedByCloud: vi.fn() };
    game._updateTeamObjectivesUI = vi.fn();

    game._registerCloudCapture(7);
    game._registerCloudCapture(7);

    expect(game.teamCloudCaptures[1]).toBe(1);
    expect(game.scoring.onBotCapturedByCloud).toHaveBeenCalledTimes(1);
    expect(game.hud.showCaptureAlert).toHaveBeenCalledTimes(1);
  });

  it('uses the teammate color and wording when the cloud catches an ally bot', () => {
    const game = Object.create(Game.prototype);
    game.audio = { playAtDistance: vi.fn(), play: vi.fn() };
    game.hud = { showCaptureAlert: vi.fn(), showKillFeed: vi.fn() };
    game.player = {
      isDead: false,
      position: new THREE.Vector3(0, 0, 0),
    };
    game.bots = [{ id: 3, teamId: 0, name: 'Pip', position: new THREE.Vector3(1, 0, 0), color: DEFAULT_TEAM_COLORS[0] }];
    game.teamCloudCaptures = { 0: 0, 1: 0 };
    game._getCurrentTeamSize = () => 3;
    game.scoring = { onBotCapturedByCloud: vi.fn() };
    game._updateTeamObjectivesUI = vi.fn();

    game._registerCloudCapture(3);

    expect(game.hud.showCaptureAlert).toHaveBeenCalledWith(
      'Pip got scooped. 2 allies still in.',
      `#${DEFAULT_TEAM_COLORS[0].toString(16).padStart(6, '0')}`,
      'capture',
    );
  });

  it('resets the arena when an entire team ends up on the cloud', () => {
    const game = Object.create(Game.prototype);
    game.audio = { playAtDistance: vi.fn(), play: vi.fn() };
    game.hud = { showCaptureAlert: vi.fn(), showKillFeed: vi.fn() };
    game.player = {
      isDead: false,
      position: new THREE.Vector3(0, 0, 0),
    };
    game.bots = [{ id: 9, teamId: 1, name: 'Mote', position: new THREE.Vector3(1, 0, 0) }];
    game.teamCloudCaptures = { 0: 0, 1: 2 };
    game._getCurrentTeamSize = () => 3;
    game._getInitialTeamSize = () => 3;
    game._getRoundIndex = () => 0;
    game._getCompletedRoundCount = () => 0;
    game._getRoundNumber = () => 1;
    game.scoring = { onBotCapturedByCloud: vi.fn() };
    game._updateTeamObjectivesUI = vi.fn();
    game._scheduleRoundReset = vi.fn();

    game._registerCloudCapture(9);

    expect(game._scheduleRoundReset).toHaveBeenCalledWith(
      'ROUND 2',
      expect.stringContaining('+1 Fairy per team'),
      expect.any(Number),
      { rebuildBots: true, resetScore: false, resetTeamSize: false, autoStartRound: true },
      expect.any(Function),
      { overlayOptions: { tone: 'win', kicker: 'ROUND CLEAR!', showClickHint: false, allowClickSkip: false } },
    );
    // Round 2 brings the Star Fairy: its chip leads instead of the speed line.
    expect(game._scheduleRoundReset.mock.calls[0][1]).toContain('New: Star Fairy');
  });

  it('records an attempt for the cleared round before advancing', () => {
    const game = Object.create(Game.prototype);
    game.hud = { showCaptureAlert: vi.fn(), showKillFeed: vi.fn(), playCoinAward: vi.fn() };
    game._roundClearCounts = Array.from({ length: 10 }, () => 0);
    game._getTeamColorHex = () => '#ffeeaa';
    game._getRoundIndex = () => 2;
    game._getCompletedRoundCount = () => 2;
    game._getRoundNumber = () => 3;
    game._persistRoundProgress = Game.prototype._persistRoundProgress;
    game._recordRoundClear = Game.prototype._recordRoundClear;
    game._getCurrentTeamSize = () => 5;
    game._scheduleRoundReset = vi.fn();

    game._handleFullTeamCapture(1);

    expect(game._roundClearCounts[2]).toBe(1);
    expect(game.hud.playCoinAward).toHaveBeenCalledWith(2, 10, false, expect.arrayContaining([0, 0, 1]));
  });

  it('uses scripted round copy for round progression overlays', () => {
    const game = Object.create(Game.prototype);

    const roundThree = game._buildRoundAdvanceSubtitle(3);
    const roundSix = game._buildRoundAdvanceSubtitle(6);
    const roundTen = game._buildRoundAdvanceSubtitle(10);

    // Round 3 brings combo scoops: that chip leads, then the team size.
    expect(roundThree).toContain('New: Combo Scoops');
    expect(roundThree).toContain('+1 Fairy per team');
    expect(roundThree).not.toContain('Match intensity rising');
    expect(roundSix).toContain('+1 Fairy per team');
    expect(roundSix).toContain('Speed increased');
    expect(roundSix).toContain('Fairies becoming harder to control');
    expect(roundTen).toContain('Maximum speed');
    expect(roundTen).toContain('Final chaos state');
  });

  it('schedules the mastery celebration, then continues with the first endless round', () => {
    const game = Object.create(Game.prototype);
    game.hud = { showCaptureAlert: vi.fn(), showKillFeed: vi.fn(), playCoinAward: vi.fn() };
    game._roundClearCounts = Array.from({ length: 10 }, () => 0);
    game._getTeamColorHex = () => '#ffeeaa';
    game._getRoundIndex = () => 9;
    game._getCompletedRoundCount = () => 9;
    game._getRoundNumber = () => 10;
    game._getRoundLimit = () => 10;
    game._persistRoundProgress = Game.prototype._persistRoundProgress;
    game._recordRoundClear = Game.prototype._recordRoundClear;
    game._getCurrentTeamSize = () => 12;
    game._startFinalVictoryCelebration = vi.fn();
    game._scheduleRoundReset = vi.fn();

    const prevSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = vi.fn(() => 123);

    game._handleFullTeamCapture(1);

    expect(game._startFinalVictoryCelebration).toHaveBeenCalledWith(expect.any(Number));
    // Round 11 follows (endless), with the team size kept; the overlay also shows the round's Fairy Dust.
    expect(game._scheduleRoundReset).toHaveBeenCalledWith(
      'All rounds completed!',
      expect.stringMatching(/^Your team wins!.*Fairy Dust/),
      expect.any(Number),
      { rebuildBots: true, resetScore: false, resetTeamSize: false, autoStartRound: true },
      expect.any(Function),
      { overlayOptions: { tone: 'final', transparentBackdrop: true, disableBlur: true, showClickHint: false, allowClickSkip: false } },
    );

    // The second stage asks for a click to start round 11 (no "New Cycle" back to round 1).
    game._roundResetPending = true;
    game._showRoundOverlay = vi.fn();
    const swap = globalThis.setTimeout.mock.calls.find(([, ms]) => ms === 3600)[0];
    swap();
    expect(game._roundResetClickOnly).toBe(true);
    expect(game._showRoundOverlay).toHaveBeenCalledWith(
      'ROUND 11',
      expect.stringContaining('Endless rounds'),
      null,
      expect.objectContaining({ showClickHint: true, allowClickSkip: true }),
    );

    globalThis.setTimeout = prevSetTimeout;
  });

  it('records an attempt for the current round when the player team loses', () => {
    const game = Object.create(Game.prototype);
    game.hud = { showCaptureAlert: vi.fn(), showKillFeed: vi.fn() };
    game._roundClearCounts = Array.from({ length: 10 }, () => 0);
    game._getTeamColorHex = () => '#ff88aa';
    game._getRoundIndex = () => 4;
    game._persistRoundProgress = Game.prototype._persistRoundProgress;
    game._recordRoundClear = Game.prototype._recordRoundClear;
    game._scheduleRoundReset = vi.fn();

    game._handleFullTeamCapture(0);

    expect(game._roundClearCounts[4]).toBe(1);
    // Same loss screen as the player's last life: no score reset, no click needed.
    expect(game._scheduleRoundReset).toHaveBeenCalledWith(
      'Your team got scooped',
      expect.stringContaining('Next try in 3'),
      0,
      { rebuildBots: true, resetScore: false, autoStartRound: true },
      null,
      expect.objectContaining({ autoContinueSec: expect.any(Number) }),
    );
    const options = game._scheduleRoundReset.mock.calls[0][5];
    expect(options.requireClickToContinue).toBeUndefined();
    expect(options.releasePointerLockForClick).toBeUndefined();
  });

  it('does not schedule duplicate round-loss overlay when reset is already pending', () => {
    const game = Object.create(Game.prototype);
    game._roundResetPending = true;
    game.player = {
      onDeath: vi.fn(),
      position: { x: 1, y: 2, z: 3 },
      mesh: { visible: true },
      color: 0xff88aa,
    };
    game.cloud = {
      position: { x: 0, y: 0, z: 0 },
      setFaceCalm: vi.fn(),
    };
    game.weapon = { cleanup: vi.fn() };
    game.audio = { play: vi.fn() };
    game.juice = { addScreenShake: vi.fn() };
    game.particles = { emit: vi.fn() };
    game.renderer = { startDeathBeat: vi.fn() };
    game.respawnFlow = { beginDeathBeat: vi.fn() };
    game.hud = { showCaptureAlert: vi.fn() };
    game._registerTeamCloudCapture = vi.fn();
    game._updateTeamObjectivesUI = vi.fn();
    game._recordRoundClear = vi.fn();
    game._persistRoundProgress = vi.fn();
    game._scheduleRoundReset = vi.fn();

    game._onPlayerCaughtByCloud();

    expect(game._scheduleRoundReset).not.toHaveBeenCalled();
    expect(game.hud.showCaptureAlert).not.toHaveBeenCalled();
    expect(game.renderer.startDeathBeat).toHaveBeenCalledTimes(1);
    expect(game.respawnFlow.beginDeathBeat).toHaveBeenCalledTimes(1);
  });

  it('clears all per-round attempt counters on restart progression reset', () => {
    const game = Object.create(Game.prototype);
    game._roundClearCounts = [1, 2, 3, 4, 5, 1, 0, 2, 0, 1];
    game._currentTeamSize = 8;
    game._getInitialTeamSize = () => 3;
    game._persistRoundProgress = vi.fn();

    game._resetRoundProgress();

    expect(game._currentTeamSize).toBe(3);
    expect(game._roundClearCounts).toEqual(Array.from({ length: 10 }, () => 0));
    expect(game._persistRoundProgress).toHaveBeenCalledTimes(1);
  });

  it('uses the captured bot visual color for the cloud alert when it differs from the default team palette', () => {
    const game = Object.create(Game.prototype);
    game.hud = { showCaptureAlert: vi.fn() };
    game._getTeamActiveCount = () => 2;
    game._getTeamColorHex = Game.prototype._getTeamColorHex;

    Game.prototype._showCloudCaptureAlert.call(game, {
      teamId: 1,
      name: 'Enemy Ace',
      color: 0x8b5a2b,
    });

    expect(game.hud.showCaptureAlert).toHaveBeenCalledWith(
      'Enemy Ace got scooped. 2 enemies still flying.',
      '#8b5a2b',
      'capture',
    );
  });

  it('shows red push trajectory when knockback projection intersects cloud danger', () => {
    const game = Object.create(Game.prototype);
    game.hud = { showPushTrajectory: vi.fn(), hidePushTrajectory: vi.fn() };
    game.renderer = { camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500) };
    game.player = {
      isDead: false,
      gameState: 'active',
      radius: 0.5,
      position: new THREE.Vector3(0, 3, 0),
      velocity: new THREE.Vector3(12, 1.5, 0),
      knockbackTimer: 1.1,
      getCloudCaptureRadius: () => 0.5,
    };
    game.cloud = {
      isActive: () => true,
      getDangerNodes: () => [{ position: new THREE.Vector3(2.4, 3, 0), radius: 2.1 }],
    };
    game._distancePointToSegment = Game.prototype._distancePointToSegment;
    game._isProjectedPathDangerous = Game.prototype._isProjectedPathDangerous;

    game._updatePushTrajectoryPreview();

    expect(game.hud.showPushTrajectory).toHaveBeenCalledTimes(1);
    const [, , , options] = game.hud.showPushTrajectory.mock.calls[0];
    expect(options).toEqual(expect.objectContaining({ danger: true }));
  });

  it('hides push trajectory when knockback has ended', () => {
    const game = Object.create(Game.prototype);
    game.hud = { showPushTrajectory: vi.fn(), hidePushTrajectory: vi.fn() };
    game.renderer = { camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500) };
    game.player = {
      isDead: false,
      gameState: 'active',
      radius: 0.5,
      position: new THREE.Vector3(0, 3, 0),
      velocity: new THREE.Vector3(0.6, 0.2, 0),
      knockbackTimer: 0,
      getCloudCaptureRadius: () => 0.5,
    };
    game.cloud = {
      isActive: () => true,
      getDangerNodes: () => [{ position: new THREE.Vector3(4, 3, 0), radius: 2.1 }],
    };

    game._updatePushTrajectoryPreview();

    expect(game.hud.showPushTrajectory).not.toHaveBeenCalled();
    expect(game.hud.hidePushTrajectory).toHaveBeenCalledTimes(1);
  });

  it('does not warn for distant tail segments across the arena', () => {
    const game = createGameWarningHarnessWithNodes([
      { position: new THREE.Vector3(-20, 0, 0), radius: 2 },
      { position: new THREE.Vector3(10, 0, 0), radius: 1.2 },
    ]);
    game.player.position.set(14.2, 0, 0);

    game._updateCloudWarning(1 / 60);

    expect(game.audio.play).not.toHaveBeenCalled();
  });
});