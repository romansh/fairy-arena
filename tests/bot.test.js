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

  it('switches to evade when any cloud tail segment is too close even if the head is farther away', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.position.set(0, 5, 0);
    bot.health = 100;

    bot._decide({
      hazards: [],
      flowers: [],
      entities: [],
      cloud: {
        position: new THREE.Vector3(12, 5, 0),
        radius: 1.8,
        tail: [{ segmentPosition: new THREE.Vector3(2.8, 5, 0), radius: 1.2 }],
        getDangerNodes() {
          return [
            { position: this.position, radius: this.radius },
            { position: this.tail[0].segmentPosition, radius: this.tail[0].radius },
          ];
        },
        isActive() { return true; },
      },
    });

    expect(bot.aiState).toBe('evade');
  });

  it('dives and accelerates away toward the arena edge while evading a nearby cloud above it', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.position.set(1, 7, 0);
    bot.velocity.set(0, 0, 0);
    bot._thrustCooldown = 9999;

    bot._doEvade(0.5, {
      cloud: {
        position: new THREE.Vector3(0, 10, 0),
        radius: 1.8,
        tail: [],
        getDangerNodes() {
          return [{ position: this.position, radius: this.radius }];
        },
      },
    });

    expect(bot.velocity.x).toBeGreaterThan(0.5);
    expect(bot.velocity.y).toBeLessThan(0);
  });

  it('prioritizes the enemy already vulnerable to a cloud push', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.position.set(0, 5, 0);
    bot.health = 100;

    const riskyTarget = {
      id: 1,
      isDead: false,
      type: 'player',
      gameState: 'active',
      position: new THREE.Vector3(3, 5, 0),
    };
    const saferTarget = {
      id: 2,
      isDead: false,
      type: 'player',
      gameState: 'active',
      position: new THREE.Vector3(8, 5, 8),
    };

    bot._decide({
      hazards: [],
      flowers: [],
      entities: [bot, riskyTarget, saferTarget],
      cloud: {
        position: new THREE.Vector3(9, 5, 0),
        tail: [],
        isActive() { return true; },
      },
    });

    expect(bot.aiState).toBe('attack');
    expect(bot.targetEntity).toBe(riskyTarget);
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

  it('keeps bot aim stable between shots until its reaction window refreshes', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.position.set(0, 0, 0);
    bot.targetEntity = {
      id: 99,
      isDead: false,
      type: 'player',
      gameState: 'active',
      position: new THREE.Vector3(10, 0, 0),
      velocity: new THREE.Vector3(),
    };

    bot._aimError.set(0.04, -0.02, 0.01);
    bot._aimProfileTimer = 500;
    bot._aimTargetId = 99;

    const first = bot.getAimDirection().clone();
    const second = bot.getAimDirection().clone();

    expect(first.distanceTo(second)).toBeLessThan(0.00001);
  });

  it('leads moving targets instead of aiming only at their current position', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.position.set(0, 0, 0);
    bot._aimError.set(0, 0, 0);
    bot._aimProfileTimer = 500;
    bot.targetEntity = {
      id: 77,
      isDead: false,
      type: 'player',
      gameState: 'active',
      position: new THREE.Vector3(9, 0, 0),
      velocity: new THREE.Vector3(0, 0, 8),
    };
    bot._aimTargetId = 77;

    const direction = bot.getAimDirection().clone();

    expect(direction.x).toBeGreaterThan(0.9);
    expect(direction.z).toBeGreaterThan(0.05);
  });

  it('switches to support mode when an ally is in immediate cloud danger', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.teamId = 1;
    bot.position.set(10, 5, 0);
    bot.health = 100;

    const ally = {
      id: 200,
      type: 'bot',
      teamId: 1,
      isDead: false,
      gameState: 'active',
      health: 80,
      position: new THREE.Vector3(2.2, 5, 0),
    };
    const enemy = {
      id: 201,
      type: 'player',
      teamId: 0,
      isDead: false,
      gameState: 'active',
      position: new THREE.Vector3(13, 5, 1),
    };

    const cloud = {
      position: new THREE.Vector3(0, 5, 0),
      radius: 1.8,
      tail: [],
      isActive() { return true; },
      getDangerNodes() {
        return [{ position: this.position, radius: this.radius }];
      },
    };

    bot._decide({
      hazards: [],
      flowers: [],
      entities: [bot, ally, enemy],
      cloud,
    });

    expect(bot.aiState).toBe('support');
    expect(bot.targetEntity).toBe(ally);
  });

  it('uses support movement to take a cloud-side position behind an ally', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.teamId = 1;
    bot.aiState = 'support';
    bot.position.set(9, 5, 0);
    bot.velocity.set(0, 0, 0);
    bot._thrustCooldown = 9999;

    bot.targetEntity = {
      id: 300,
      type: 'bot',
      teamId: 1,
      isDead: false,
      gameState: 'active',
      health: 90,
      position: new THREE.Vector3(4, 5, 0),
    };

    bot._doSupport(0.5, {
      cloud: {
        position: new THREE.Vector3(0, 5, 0),
        radius: 1.8,
        tail: [],
        getDangerNodes() {
          return [{ position: this.position, radius: this.radius }];
        },
      },
    });

    expect(bot.velocity.x).toBeLessThan(0);
    expect(bot.aiState).toBe('support');
  });

  it('prevents support firing when ally health is too low', () => {
    const bot = new Bot(0xffffff, 'medium');
    bot.teamId = 1;
    bot.aiState = 'support';
    bot.position.set(0, 4, 0);
    bot.targetEntity = {
      id: 400,
      type: 'bot',
      teamId: 1,
      isDead: false,
      gameState: 'active',
      health: 28,
      position: new THREE.Vector3(6, 4, 0),
    };
    bot._supportThreatGap = 2.2;
    bot.momentum = 999;
    bot.lastFireTime = performance.now() - 5000;

    expect(bot.canFire()).toBe(false);
  });

  it('spreads roam altitude targets across a tall arena volume', () => {
    const bot = new Bot(0xffffff, 'medium');
    bot.position.set(0, 8, 0);

    const altitudes = [];
    for (let i = 0; i < 24; i++) {
      bot._roamTarget.copy(bot.position);
      bot._doRoam(0.016, { arenaBounds: { height: 40, radius: 22 } });
      altitudes.push(bot._roamTarget.y);
    }

    expect(Math.min(...altitudes)).toBeGreaterThanOrEqual(1.9);
    expect(Math.max(...altitudes)).toBeLessThanOrEqual(38.8);
    expect(Math.max(...altitudes) - Math.min(...altitudes)).toBeGreaterThan(6);
  });

  it('prioritizes escaping the cloud over attacking a nearby enemy', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.personality.safeCloudDistance = 5.5;
    bot.position.set(2, 5, 0);
    bot.health = 100;

    const enemy = {
      id: 301,
      type: 'player',
      teamId: 1,
      isDead: false,
      gameState: 'active',
      position: new THREE.Vector3(4.5, 5, 0),
    };

    bot._decide({
      hazards: [],
      flowers: [],
      entities: [bot, enemy],
      cloud: {
        position: new THREE.Vector3(0, 5, 0),
        radius: 1.8,
        tail: [],
        getDangerNodes() {
          return [{ position: this.position, radius: this.radius }];
        },
        isActive() { return true; },
      },
    });

    expect(bot.aiState).toBe('evade');
    expect(bot.targetEntity).toBe(null);
  });

  it('returns an aim position near the target future position after 0.2 seconds', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.position.set(0, 0, 0);
    bot.accuracyTier = 'hard';
    bot._aimError.set(0, 0, 0);
    bot._aimProfileTimer = 500;
    bot.targetEntity = {
      id: 777,
      isDead: false,
      type: 'player',
      gameState: 'active',
      position: new THREE.Vector3(10, 0, 0),
      velocity: new THREE.Vector3(5, 0, 0),
    };
    bot._aimTargetId = 777;

    const aimPoint = bot.getAimPosition().clone();
    const futurePos = new THREE.Vector3(11, 0, 0);

    expect(aimPoint.distanceTo(futurePos)).toBeLessThan(1.0);
  });

  it('assigns personalities that drive accuracy and cloud safety distance', () => {
    const bot = new Bot(0xffffff, 'medium');

    expect(['aggressive', 'defensive', 'reckless', 'support']).toContain(bot.personality.name);
    expect(['easy', 'medium', 'hard']).toContain(bot.accuracyTier);
    expect(bot.personality.safeCloudDistance).toBeGreaterThan(4);
  });

  it('nudges bots down when they cluster too high', () => {
    const bot = new Bot(0xffffff, 'hard');
    bot.position.set(0, 37, 0);
    bot.velocity.set(0, 0, 0);

    bot._applyVerticalDistribution(0.5, { arenaBounds: { height: 40, radius: 22 } }, 1);

    expect(bot.velocity.y).toBeLessThan(0);
  });
});