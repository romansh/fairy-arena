import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { Bot } from '../src/entities/Bot.js';

describe('Bot aggression tuning', () => {
  it('does not fire when the target is outside the engagement window', () => {
    const bot = new Bot(0xffffff, 'easy');
    const target = { isDead: false, gameState: 'active', position: new THREE.Vector3(25, 0, 0) };
    bot.targetEntity = target;
    bot.position.set(0, 0, 0);
    bot.momentum = 999;
    bot.lastFireTime = performance.now() - 5000;

    expect(bot.canFire()).toBe(false);
  });

  it('can fire once charged and the target is in range', () => {
    const bot = new Bot(0xffffff, 'hard');
    const target = { isDead: false, gameState: 'active', position: new THREE.Vector3(8, 0, 0) };
    bot.targetEntity = target;
    bot.position.set(0, 0, 0);
    bot.momentum = 999;
    bot.lastFireTime = performance.now() - 5000;

    expect(bot.canFire()).toBe(true);
  });

  it('does not keep attacking a fairy already captured by the cloud', () => {
    const bot = new Bot(0xffffff, 'medium');
    bot.aiState = 'attack';
    bot.targetEntity = {
      isDead: false,
      type: 'bot',
      gameState: 'cloud-tail',
      position: new THREE.Vector3(4, 4, 0),
    };

    bot._doAttack(1 / 60, {
      cloud: { isActive() { return true; }, position: new THREE.Vector3(), tail: [] },
    });

    expect(bot.aiState).toBe('roam');
    expect(bot.targetEntity).toBe(null);
  });

  it('ignores cloud-tail fairies when selecting a target', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.position.set(0, 0, 0);
    bot.health = 100;

    const capturedFairy = {
      isDead: false,
      type: 'bot',
      gameState: 'cloud-tail',
      position: new THREE.Vector3(1, 0, 0),
    };
    const activeFairy = {
      isDead: false,
      type: 'player',
      gameState: 'active',
      position: new THREE.Vector3(6, 0, 0),
    };

    bot._decide({
      hazards: [],
      flowers: [],
      entities: [bot, capturedFairy, activeFairy],
      cloud: { position: new THREE.Vector3(20, 10, 20), tail: [], isActive() { return true; } },
    });

    expect(bot.aiState).toBe('attack');
    expect(bot.targetEntity).toBe(activeFairy);
  });

  it('uses runtime speed multiplier for its own thrust movement', () => {
    const slowBot = new Bot(0xffffff, 'medium');
    const fastBot = new Bot(0xffffff, 'medium');
    slowBot.setSpeedMultiplier(0.7);
    fastBot.setSpeedMultiplier(1.8);

    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);

    slowBot._thrustCooldown = 0;
    fastBot._thrustCooldown = 0;

    slowBot._doThrust(1 / 60);
    fastBot._doThrust(1 / 60);

    randomSpy.mockRestore();

    expect(fastBot.velocity.y).toBeGreaterThan(slowBot.velocity.y * 1.6);
  });
});