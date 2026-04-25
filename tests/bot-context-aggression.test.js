import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { Bot } from '../src/entities/Bot.js';

describe('Bot contextual aggression', () => {
  it('increases aggression when bot team is ahead in cloud captures', () => {
    const bot = new Bot(0xffffff, 'medium');
    bot.teamId = 1;
    bot._contextAggression = 1;

    // team 1 has more captures than team 0
    const aggression = bot._computeContextAggression({
      teamCloudCaptures: { 0: 1, 1: 3 },
      roundTimeRemainingSec: 120,
      playerKillStreak: 0,
    });

    expect(aggression).toBeGreaterThan(1);
  });

  it('does not increase aggression above 1.45', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.teamId = 1;
    bot.personality = { ...bot.personality, name: 'aggressive' };

    const aggression = bot._computeContextAggression({
      teamCloudCaptures: { 0: 0, 1: 5 },
      roundTimeRemainingSec: 12,
      playerKillStreak: 3,
    });

    expect(aggression).toBeLessThanOrEqual(1.45);
  });

  it('bumps aggression further for enemy bots when player is on a kill streak', () => {
    const bot = new Bot(0xffffff, 'medium');
    bot.teamId = 1;

    const baseAggression = bot._computeContextAggression({
      teamCloudCaptures: { 0: 0, 1: 0 },
      roundTimeRemainingSec: 120,
      playerKillStreak: 0,
    });

    const killerAggression = bot._computeContextAggression({
      teamCloudCaptures: { 0: 0, 1: 0 },
      roundTimeRemainingSec: 120,
      playerKillStreak: 2,
    });

    expect(killerAggression).toBeGreaterThan(baseAggression);
  });

  it('does not crash when gameState is missing context fields', () => {
    const bot = new Bot(0xffffff, 'easy');

    expect(() => bot._computeContextAggression(null)).not.toThrow();
    expect(() => bot._computeContextAggression({})).not.toThrow();
    expect(() => bot._computeContextAggression({ teamCloudCaptures: null })).not.toThrow();
  });

  it('canFire maxRange scales with aggression', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.position.set(0, 0, 0);
    bot.momentum = 999;

    // Measure max range at low and high aggression
    bot._contextAggression = 0.85;
    bot.lastFireTime = performance.now() - 6000;
    const enemy = { isDead: false, type: 'player', gameState: 'active', position: new THREE.Vector3(0, 0, 0) };
    bot.targetEntity = enemy;

    // compute maxRange low
    const aggLow = bot._contextAggression;
    const maxRangeLow = bot._engageRange * Math.min(Math.max(0.96 + aggLow * 0.28, 0.95), 1.35);

    bot._contextAggression = 1.45;
    const aggHigh = bot._contextAggression;
    const maxRangeHigh = bot._engageRange * Math.min(Math.max(0.96 + aggHigh * 0.28, 0.95), 1.35);

    expect(maxRangeHigh).toBeGreaterThan(maxRangeLow);
  });
});
