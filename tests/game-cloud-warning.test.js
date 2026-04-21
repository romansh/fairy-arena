import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { Game } from '../src/core/Game.js';
import { DEFAULT_TEAM_COLORS } from '../src/constants.js';

function createGameWarningHarness() {
  const game = Object.create(Game.prototype);
  game._cloudBeepCooldown = 0;
  game.audio = { play: vi.fn() };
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
    expect(volume).toBeGreaterThan(0.24);
    expect(game._cloudBeepCooldown).toBeLessThan(520);
  });

  it('stays quiet when the cloud is still far away', () => {
    const game = createGameWarningHarness();
    game.player.position.set(25, 0, 0);

    game._updateCloudWarning(1 / 60);

    expect(game.audio.play).not.toHaveBeenCalled();
  });

  it('does not warn from half the arena away when only the head is nearby-ish', () => {
    const game = createGameWarningHarness();
    game.player.position.set(7.5, 0, 0);

    game._updateCloudWarning(1 / 60);

    expect(game.audio.play).not.toHaveBeenCalled();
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
      'NO ENEMIES LEFT!',
      'Round 2 incoming. +1 teammate each side, speed +15%.',
      expect.any(Number),
      { rebuildBots: true, resetScore: false, resetTeamSize: false },
      expect.any(Function),
    );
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