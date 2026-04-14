import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Bot } from '../src/entities/Bot.js';

describe('Bot aggression tuning', () => {
  it('does not fire when the target is outside the engagement window', () => {
    const bot = new Bot(0xffffff, 'easy');
    const target = { isDead: false, position: new THREE.Vector3(25, 0, 0) };
    bot.targetEntity = target;
    bot.position.set(0, 0, 0);
    bot.momentum = 999;
    bot.lastFireTime = performance.now() - 5000;

    expect(bot.canFire()).toBe(false);
  });

  it('can fire once charged and the target is in range', () => {
    const bot = new Bot(0xffffff, 'hard');
    const target = { isDead: false, position: new THREE.Vector3(8, 0, 0) };
    bot.targetEntity = target;
    bot.position.set(0, 0, 0);
    bot.momentum = 999;
    bot.lastFireTime = performance.now() - 5000;

    expect(bot.canFire()).toBe(true);
  });
});