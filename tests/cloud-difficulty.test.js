import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { CloudMonster, PLAYER_CLOUD_PULL_SCALE } from '../src/entities/CloudMonster.js';
import { Fairy } from '../src/entities/Fairy.js';
import { Game } from '../src/core/Game.js';
import { normalizeRuntimeTuning } from '../src/core/RuntimeTuning.js';

const scene = { add() {}, remove() {} };

// public/game-tuning.json (cloud values = final round).
const FILE_TUNING = normalizeRuntimeTuning({
  cloudAggression: 0.95,
  cloudCaptureDiameter: 4,
  cloudSpeedPercent: 90,
  playerFlightSpeed: 1.45,
  botFlightSpeed: 1.65,
  initialTeamSize: 4,
});

function makeFairy(type, position) {
  const fairy = new Fairy(0xffffff);
  fairy.type = type;
  fairy.isDead = false;
  fairy.isInvulnerable = false;
  fairy.gameState = 'active';
  fairy.position.copy(position);
  return fairy;
}

function pickTarget(ratio, playerDistance, botDistance) {
  const cloud = new CloudMonster(scene);
  cloud.setRuntimeTuning({ cloudAggression: 0.4, cloudSpeedPercent: 55, cloudCaptureDiameter: 2.4, cloudPlayerTargetRatio: ratio });
  cloud.position.set(0, 10, 0);
  cloud.velocity.set(0, 0, 0);
  const player = makeFairy('player', new THREE.Vector3(playerDistance, 10, 0));
  const bot = makeFairy('bot', new THREE.Vector3(-botDistance, 10, 0));
  cloud.update(1 / 60, player, [bot]);
  return cloud._targetId === player.id ? 'player' : 'bot';
}

describe('Cloud target preference', () => {
  it('prefers bots in round 1 unless the player is much closer', () => {
    expect(pickTarget(0.55, 7, 10)).toBe('bot'); // 70% of the bot distance
    expect(pickTarget(0.55, 5, 10)).toBe('player'); // 50% of the bot distance
  });

  it('has no special preference in the final round', () => {
    expect(pickTarget(1, 7, 10)).toBe('player');
    expect(pickTarget(1, 11, 10)).toBe('bot');
  });

  it('defaults to no preference when the tuning has no ratio', () => {
    const cloud = new CloudMonster(scene);
    cloud.setRuntimeTuning({ cloudAggression: 0.95, cloudSpeedPercent: 90, cloudCaptureDiameter: 4 });
    expect(cloud.getRuntimeStats().playerTargetRatio).toBe(1);
  });
});

describe('Cloud pull on the player', () => {
  it('drags the player half as hard as a bot at the same spot', () => {
    expect(PLAYER_CLOUD_PULL_SCALE).toBe(0.5);
    const cloud = new CloudMonster(scene);
    cloud.setRuntimeTuning({ cloudAggression: 0.68, cloudSpeedPercent: 37, cloudCaptureDiameter: 3.2 });
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);
    // Beside the head's side puffs (they reach 3.4 m out): just outside the catch, inside the pull.
    const player = makeFairy('player', new THREE.Vector3(4.6, 10, 0));
    const bot = makeFairy('bot', new THREE.Vector3(-4.6, 10, 0));

    const result = cloud.update(0.002, player, [bot]);

    expect(result.consumedPlayer).toBe(false);
    expect(result.capturedBots).toBe(0);
    const playerPull = player.velocity.length();
    const botPull = bot.velocity.length();
    expect(botPull).toBeGreaterThan(0);
    expect(playerPull / botPull).toBeCloseTo(0.5, 1);
    expect(player.velocity.x).toBeLessThan(0); // still toward the cloud
  });
});

function createDifficultyGame({ roundIndex = 0, roundLimit = 5 } = {}) {
  const game = Object.create(Game.prototype);
  game.runtimeTuning = { ...FILE_TUNING };
  game.arenaConfig = { roundCount: roundLimit };
  game._currentTeamSize = FILE_TUNING.initialTeamSize + roundIndex;
  game.cloud = new CloudMonster(scene);
  vi.spyOn(game.cloud, 'setRuntimeTuning');
  game.arena = { setRuntimeTuning: vi.fn() };
  game.combat = { setLaserPushProfile: vi.fn(), setShotPower: vi.fn() };
  game.tuningPanel = { setValue: vi.fn() };
  game.player = { setSpeedMultiplier: vi.fn() };
  game.bots = [];
  game._persistRoundProgress = vi.fn();
  game._running = false;
  return game;
}

function lastCloudTuning(game) {
  const calls = game.cloud.setRuntimeTuning.mock.calls;
  return calls[calls.length - 1][0];
}

describe('Game round difficulty', () => {
  it('applies the round-1 cloud at round start without touching the file values', () => {
    const game = createDifficultyGame({ roundIndex: 0 });
    const storage = { setItem: vi.fn(), getItem: vi.fn(() => null), removeItem: vi.fn() };
    const previousStorage = globalThis.localStorage;
    globalThis.localStorage = storage;
    try {
      game._startRoundDifficulty();
    } finally {
      globalThis.localStorage = previousStorage;
    }

    const applied = lastCloudTuning(game);
    expect(applied.cloudAggression).toBeCloseTo(0.4, 10);
    expect(applied.cloudSpeedPercent).toBeCloseTo(55, 10);
    expect(applied.cloudCaptureDiameter).toBeCloseTo(2.4, 10);
    expect(applied.cloudPlayerTargetRatio).toBeCloseTo(0.55, 10);
    expect(game.cloud.getRuntimeStats().captureDiameter).toBeCloseTo(2.4, 10);
    expect(game.runtimeTuning.cloudAggression).toBe(0.95);
    expect(game.runtimeTuning.cloudSpeedPercent).toBe(90);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('uses the file values in the final round', () => {
    const game = createDifficultyGame({ roundIndex: 4 });
    game._startRoundDifficulty();
    const applied = lastCloudTuning(game);
    expect(applied.cloudAggression).toBeCloseTo(0.95, 10);
    expect(applied.cloudSpeedPercent).toBeCloseTo(90, 10);
    expect(applied.cloudCaptureDiameter).toBeCloseTo(4, 10);
  });

  it('keeps the tuning panel on the file values when tuning is applied', () => {
    const game = createDifficultyGame({ roundIndex: 0 });
    game.applyRuntimeTuning({ ...FILE_TUNING, cloudSpeedPercent: 80 });
    expect(game.tuningPanel.setValue).toHaveBeenCalledWith(expect.objectContaining({ cloudSpeedPercent: 80, cloudAggression: 0.95 }));
    expect(game.runtimeTuning.cloudSpeedPercent).toBe(80);
    // Round 1 still starts at 55 regardless of the (final-round) file value.
    expect(lastCloudTuning(game).cloudSpeedPercent).toBeCloseTo(55, 10);
  });

  it('starts the mercy rule after two lost rounds and stops it after a win', () => {
    const game = createDifficultyGame({ roundIndex: 2 });
    const normal = game._startRoundDifficulty();
    game._noteRoundOutcome(false);
    game._startRoundDifficulty();
    game._noteRoundOutcome(false);
    const mercy = game._startRoundDifficulty();
    expect(mercy.mercy).toBe(true);
    expect(mercy.roundIndex).toBe(1);
    expect(mercy.cloudSpeedPercent).toBeLessThan(normal.cloudSpeedPercent);
    expect(lastCloudTuning(game).cloudSpeedPercent).toBeCloseTo(mercy.cloudSpeedPercent, 10);

    game._noteRoundOutcome(true);
    const afterWin = game._startRoundDifficulty();
    expect(afterWin.mercy).toBe(false);
    expect(afterWin.cloudSpeedPercent).toBeCloseTo(normal.cloudSpeedPercent, 10);
  });

  it('counts only the first outcome of a round', () => {
    const game = createDifficultyGame();
    game._startRoundDifficulty();
    game._noteRoundOutcome(true); // enemy team cleared
    game._noteRoundOutcome(false); // caught during the celebration
    expect(game._consecutiveRoundLosses).toBe(0);
  });

  it('records a loss when the player is caught and a win when the enemy team is cleared', () => {
    const game = Object.create(Game.prototype);
    game.audio = { play: vi.fn() };
    game.particles = { emit: vi.fn() };
    game.juice = { addScreenShake: vi.fn() };
    game.player = { color: 0xffffff, position: new THREE.Vector3(), mesh: { visible: true }, onDeath: vi.fn() };
    game.teamCloudCaptures = { 0: 0, 1: 0 };
    game._getCurrentTeamSize = () => 3;
    game._updateTeamObjectivesUI = vi.fn();
    game._scheduleRoundReset = vi.fn();
    game._consecutiveRoundLosses = 1;

    // The first two touches cost a life each: not a lost round, no mercy bookkeeping.
    game._onPlayerCaughtByCloud();
    game._onPlayerCaughtByCloud();
    expect(game._consecutiveRoundLosses).toBe(1);
    expect(game._scheduleRoundReset).not.toHaveBeenCalled();

    // The last life loses the round.
    game._onPlayerCaughtByCloud();
    expect(game._consecutiveRoundLosses).toBe(2);

    game._roundOutcomeNoted = false; // next round
    game.hud = { showCaptureAlert: vi.fn(), showKillFeed: vi.fn(), playCoinAward: vi.fn() };
    game._roundClearCounts = Array.from({ length: 5 }, () => 0);
    game._getTeamColorHex = () => '#ffeeaa';
    game._getRoundIndex = () => 0;
    game._getRoundLimit = () => 5;
    game._getCompletedRoundCount = () => 0;
    game._getRoundNumber = () => 1;
    game._persistRoundProgress = vi.fn();
    game._handleFullTeamCapture(1);
    expect(game._consecutiveRoundLosses).toBe(0);
  });

  it('keeps the overtime aggression bump on top of the round values', () => {
    const game = createDifficultyGame({ roundIndex: 0 });
    game._startRoundDifficulty();
    const fileAggression = game.runtimeTuning.cloudAggression;
    game._triggerOvertime();
    expect(game._overtimeTriggered).toBe(true);
    expect(lastCloudTuning(game).cloudAggression).toBeCloseTo(0.48, 10);
    // The bump lives in the round values only: the tuning (the final round's values) is untouched.
    expect(game.runtimeTuning.cloudAggression).toBe(fileAggression);

    // The next round starts calm again, and a second overtime does not stack on the first.
    game._overtimeTriggered = false;
    game._startRoundDifficulty();
    expect(lastCloudTuning(game).cloudAggression).toBeCloseTo(0.4, 10);
    game._triggerOvertime();
    expect(lastCloudTuning(game).cloudAggression).toBeCloseTo(0.48, 10);
    expect(game.runtimeTuning.cloudAggression).toBe(fileAggression);
  });

  it('applies the difficulty on every round reset', () => {
    const game = createDifficultyGame();
    const spy = vi.spyOn(game, '_startRoundDifficulty');
    Object.assign(game, {
      weapon: { cleanup: vi.fn() },
      renderer: { scene: {}, setCameraMode: vi.fn(), resetCameraState: vi.fn() },
      combat: { recentExplosions: [] },
      _respawnTimers: new Map(),
      scoring: { resetSession: vi.fn(), resetRound: vi.fn() },
      _resetCloudCatchSummary: vi.fn(),
      startFlow: { setRoundIntro: vi.fn(), resetToAttract: vi.fn() },
      respawnFlow: { reset: vi.fn() },
      _stopFinalVictoryCelebration: vi.fn(),
      _hideRoundOverlay: vi.fn(),
      _clearKnockbackTrails: vi.fn(),
      _setPointerUnlockGrace: vi.fn(),
      bots: undefined, // takes the early "no roster yet" exit after the difficulty is applied
      player: null,
    });
    game._resetCombatLoop();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(lastCloudTuning(game).cloudSpeedPercent).toBeCloseTo(55, 10);
  });
});

describe('Flight speed by round', () => {
  it('keeps the player speed flat while bots still speed up per round', () => {
    const game = Object.create(Game.prototype);
    game.runtimeTuning = { playerFlightSpeed: 1.45, botFlightSpeed: 1.65, initialTeamSize: 4 };
    game._currentTeamSize = 4;
    expect(game._getEffectiveFlightSpeed(1.45)).toBeCloseTo(1.45, 10);
    expect(game._getBotFlightSpeed()).toBeCloseTo(1.65, 10);

    game._currentTeamSize = 8; // round 5
    expect(game._getEffectiveFlightSpeed(1.45)).toBeCloseTo(1.45, 10);
    expect(game._getBotFlightSpeed()).toBeCloseTo(1.65 * 1.4, 10);
  });

  it('ships a slower base player speed', async () => {
    const { readFile } = await import('node:fs/promises');
    const file = JSON.parse(await readFile(new URL('../public/game-tuning.json', import.meta.url), 'utf8'));
    expect(file.playerFlightSpeed).toBe(1.45);
    expect(file.botFlightSpeed).toBe(1.65);
  });
});
