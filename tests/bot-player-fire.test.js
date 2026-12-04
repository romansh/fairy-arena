import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Bot, resetPlayerPressure } from '../src/entities/Bot.js';
import {
  MOMENTUM_FIRE_THRESHOLD,
  PLAYER_AIM_MAX_CROSSING_RATE,
  PLAYER_AIM_SETTLE_SEC,
  PLAYER_INCOMING_BURST_GAP_MS,
} from '../src/constants.js';

const FRAME = 1 / 60;

function createPlayer(position, velocity) {
  return {
    id: 9001,
    type: 'player',
    teamId: 0,
    isDead: false,
    gameState: 'active',
    position: position.clone(),
    velocity: velocity.clone(),
  };
}

function createEnemy(difficulty, target, position = new THREE.Vector3(0, 6, 0)) {
  const bot = new Bot(0xff8844, difficulty);
  bot.teamId = 1;
  bot.gameState = 'active';
  bot.position.copy(position);
  bot.aiState = 'attack';
  bot.targetEntity = target;
  bot.momentum = MOMENTUM_FIRE_THRESHOLD * 2;
  bot._contextAggression = 1;
  return bot;
}

/** The bot watches its target for `sec` seconds without doing anything else. */
function watch(bot, sec) {
  for (let t = 0; t < sec - 1e-9; t += FRAME) bot._updatePlayerAim(FRAME);
}

describe('enemy fire at the player', () => {
  let perfNow;

  beforeEach(() => {
    perfNow = vi.spyOn(performance, 'now').mockReturnValue(100000);
    resetPlayerPressure();
  });

  afterEach(() => {
    perfNow.mockRestore();
    resetPlayerPressure();
  });

  it('needs a steady line on the player before the first burst', () => {
    // 10 m away, flying straight at the bot.
    const player = createPlayer(new THREE.Vector3(0, 6, -10), new THREE.Vector3(0, 0, 12));
    const bot = createEnemy('medium', player);

    expect(bot.canFire()).toBe(false);
    watch(bot, PLAYER_AIM_SETTLE_SEC.medium - 0.1);
    expect(bot.canFire()).toBe(false);
    watch(bot, 0.15);
    expect(bot.canFire()).toBe(true);
  });

  it('never settles on a player who cuts across the line of sight', () => {
    const player = createPlayer(new THREE.Vector3(0, 6, -10), new THREE.Vector3(12, 0, 0));
    const bot = createEnemy('hard', player);

    watch(bot, 3);

    expect(bot._playerAimSettle).toBe(0);
    expect(bot.canFire()).toBe(false);
  });

  it('loses a settled aim when the player turns sideways, faster than it was built', () => {
    const player = createPlayer(new THREE.Vector3(0, 6, -10), new THREE.Vector3(0, 0, -12));
    const bot = createEnemy('easy', player);
    watch(bot, 1);
    expect(bot.canFire()).toBe(true);

    player.velocity.set(12, 0, 0);
    watch(bot, 0.3);

    expect(bot.canFire()).toBe(false);
    expect(bot._playerAimSettle).toBe(0);
  });

  it('judges the crossing by the angle seen from the bot: the same sidestep counts less from far away', () => {
    const sideSpeed = PLAYER_AIM_MAX_CROSSING_RATE * 8; // m/s across the line
    const near = createPlayer(new THREE.Vector3(0, 6, -6), new THREE.Vector3(sideSpeed, 0, 0));
    const far = createPlayer(new THREE.Vector3(0, 6, -12), new THREE.Vector3(sideSpeed, 0, 0));
    const nearBot = createEnemy('hard', near);
    const farBot = createEnemy('hard', far);

    watch(nearBot, 1);
    watch(farBot, 1);

    expect(nearBot._playerAimSettle).toBe(0);
    expect(farBot._playerAimSettle).toBeGreaterThan(0.9);
  });

  it('starts over when the bot switches to the player from another target', () => {
    const player = createPlayer(new THREE.Vector3(0, 6, -10), new THREE.Vector3(0, 0, 12));
    const otherBot = { id: 77, type: 'bot', teamId: 0, isDead: false, gameState: 'active', position: new THREE.Vector3(3, 6, -8), velocity: new THREE.Vector3() };
    const bot = createEnemy('medium', player);
    watch(bot, 1);
    expect(bot._playerAimSettle).toBeGreaterThan(0.9);

    bot.targetEntity = otherBot;
    watch(bot, FRAME);
    expect(bot._playerAimSettle).toBe(0);
    // Bots are shot at as before: no settle time for them.
    expect(bot.canFire()).toBe(true);
  });

  it('lets only one enemy at a time start a burst at the player, with a pause before the next', () => {
    const player = createPlayer(new THREE.Vector3(0, 6, -10), new THREE.Vector3(0, 0, 12));
    const first = createEnemy('medium', player);
    const second = createEnemy('medium', player, new THREE.Vector3(1, 6, 0));
    watch(first, 1);
    watch(second, 1);
    expect(first.canFire()).toBe(true);
    expect(second.canFire()).toBe(true);

    first.onFire();
    second.momentum = MOMENTUM_FIRE_THRESHOLD * 2;
    expect(second.canFire()).toBe(false);

    perfNow.mockReturnValue(100000 + PLAYER_INCOMING_BURST_GAP_MS.medium - 50);
    expect(second.canFire()).toBe(false);
    perfNow.mockReturnValue(100000 + PLAYER_INCOMING_BURST_GAP_MS.medium + 1);
    expect(second.canFire()).toBe(true);
  });

  it('does not hold back enemies that are shooting at somebody else', () => {
    const player = createPlayer(new THREE.Vector3(0, 6, -10), new THREE.Vector3(0, 0, 12));
    const ally = { id: 78, type: 'bot', teamId: 0, isDead: false, gameState: 'active', position: new THREE.Vector3(0, 6, 8), velocity: new THREE.Vector3(9, 0, 0) };
    const atPlayer = createEnemy('medium', player);
    const atAlly = createEnemy('medium', ally);
    watch(atPlayer, 1);

    atPlayer.onFire();

    expect(atAlly.canFire()).toBe(true);
    atAlly.onFire(); // a burst at a bot does not start the pause for the player
    perfNow.mockReturnValue(100000 + PLAYER_INCOMING_BURST_GAP_MS.medium + 1);
    const third = createEnemy('medium', player);
    watch(third, 1);
    expect(third.canFire()).toBe(true);
  });
});
