import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  CombatSystem, getFairyTeamId, areTeammates, getShotPushScale, applyKnockbackTimer,
} from '../src/systems/CombatSystem.js';
import { MomentumWeapon, getPlayerShotDirection } from '../src/systems/MomentumWeapon.js';
import { Bot } from '../src/entities/Bot.js';
import { Game } from '../src/core/Game.js';
import { Rocket } from '../src/entities/Rocket.js';
import {
  PLAYER_KNOCKBACK_MAX_TIME, ALLY_BOT_PUSH_FACTOR, ALLY_BOT_FIRE_RATE_FACTOR,
  PLAYER_SCOOP_CREDIT_WINDOW_MS, PLAYER_SCOOP_BONUS, DEFAULT_TEAM_COLORS,
} from '../src/constants.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const scene = { add() {}, remove() {} };

function makeArena() {
  return {
    group: { children: [] },
    flowers: { getFlowers() { return []; } },
    getStaticObstacles() { return []; },
  };
}

function makeFairy({ id = 2, type = 'bot', teamId, pos = [8, 1, 0] } = {}) {
  return {
    id,
    type,
    ...(teamId === undefined ? {} : { teamId }),
    isDead: false,
    isInvulnerable: false,
    gameState: 'active',
    radius: 0.45,
    position: new THREE.Vector3(...pos),
    previousPosition: new THREE.Vector3(...pos),
    velocity: new THREE.Vector3(),
    knockbackTimer: 0,
    health: 100,
    takeDamage(amount) { return amount; },
    canFire() { return false; },
  };
}

function makeShooter({ id = 1, type = 'bot', teamId, pos = [0, 1, 0] } = {}) {
  return {
    ...makeFairy({ id, type, teamId, pos }),
    intentToFire: true,
    mesh: { userData: {} },
    color: 0xff66aa,
    canFire() { return true; },
    onFire() {},
    getAimDirection() { return new THREE.Vector3(1, 0, 0); },
  };
}

function makeShot(owner, hitEntity, distance = 10) {
  return {
    owner,
    power: 1,
    distance,
    endPoint: new THREE.Vector3(hitEntity.position.x - 0.3, hitEntity.position.y, hitEntity.position.z),
    direction: new THREE.Vector3(1, 0, 0),
    hitEntity,
    sideSign: 1,
  };
}

describe('team helpers', () => {
  it('treats the player as team 0 even without a teamId', () => {
    expect(getFairyTeamId({ type: 'player' })).toBe(0);
    expect(getFairyTeamId({ type: 'bot', teamId: 1 })).toBe(1);
    expect(getFairyTeamId({ type: 'bot' })).toBeNull();
    expect(getFairyTeamId(null)).toBeNull();
  });

  it('knows teammates, and never pairs fairies that have no team', () => {
    const player = { type: 'player' };
    expect(areTeammates(player, { type: 'bot', teamId: 0 })).toBe(true);
    expect(areTeammates(player, { type: 'bot', teamId: 1 })).toBe(false);
    expect(areTeammates({ type: 'bot' }, { type: 'bot' })).toBe(false);
    expect(areTeammates({ type: 'bot', teamId: 1 }, { type: 'bot', teamId: 1 })).toBe(true);
  });

  it('weakens only allied bots', () => {
    expect(getShotPushScale({ type: 'bot', teamId: 0 })).toBe(ALLY_BOT_PUSH_FACTOR);
    expect(getShotPushScale({ type: 'bot', teamId: 1 })).toBe(1);
    expect(getShotPushScale({ type: 'player' })).toBe(1);
    expect(getShotPushScale(null)).toBe(1);
  });

  it('caps knockback time for the player only and never shortens a running timer', () => {
    const player = { type: 'player', knockbackTimer: 0 };
    applyKnockbackTimer(player, 1.9);
    expect(player.knockbackTimer).toBe(PLAYER_KNOCKBACK_MAX_TIME);

    const bot = { type: 'bot', knockbackTimer: 0 };
    applyKnockbackTimer(bot, 1.9);
    expect(bot.knockbackTimer).toBe(1.9);

    const busy = { type: 'bot', knockbackTimer: 2.5 };
    applyKnockbackTimer(busy, 1.5);
    expect(busy.knockbackTimer).toBe(2.5);
  });
});

describe('CombatSystem: knockback and push', () => {
  it('caps the knockback of the player at 0.6 s, close or far', () => {
    const combat = new CombatSystem();
    const enemy = { type: 'bot', teamId: 1 };
    for (const distance of [1, 10, 30]) {
      const player = makeFairy({ id: 1, type: 'player', pos: [0.3, 0, 0] });
      combat.processLaserHit(makeShot(enemy, player, distance), [player]);
      expect(player.knockbackTimer).toBeGreaterThan(0);
      expect(player.knockbackTimer).toBeLessThanOrEqual(PLAYER_KNOCKBACK_MAX_TIME);
    }
  });

  it('keeps the long knockback for bots', () => {
    const combat = new CombatSystem();
    const owner = { type: 'player' };
    const far = makeFairy({ id: 2, teamId: 1, pos: [0.3, 0, 0] });
    const close = makeFairy({ id: 3, teamId: 1, pos: [0.3, 0, 0] });
    combat.processLaserHit(makeShot(owner, far, 30), [far]);
    combat.processLaserHit(makeShot(owner, close, 0), [close]);
    expect(far.knockbackTimer).toBeCloseTo(1.45, 5);
    expect(close.knockbackTimer).toBeCloseTo(1.9, 5);
  });

  it('caps the player knockback after a rocket blast too', () => {
    const combat = new CombatSystem();
    const player = makeFairy({ id: 1, type: 'player', pos: [0.2, 0, 0] });
    const rocket = { owner: { type: 'bot', teamId: 1 }, power: 1, radius: 0.12, position: new THREE.Vector3(), getSplashDamage: () => 35 };
    combat.processRocketHit(rocket, [player]);
    expect(player.knockbackTimer).toBeGreaterThan(0);
    expect(player.knockbackTimer).toBeLessThanOrEqual(PLAYER_KNOCKBACK_MAX_TIME);
  });

  it('pushes enemies at half strength when an allied bot shoots', () => {
    const combat = new CombatSystem();
    const allyBot = { type: 'bot', teamId: 0 };
    const enemyBot = { type: 'bot', teamId: 1 };
    const fromAlly = makeFairy({ id: 2, teamId: 1, pos: [0.3, 0, 0] });
    const fromEnemy = makeFairy({ id: 3, teamId: 0, pos: [0.3, 0, 0] });
    const fromPlayer = makeFairy({ id: 4, teamId: 1, pos: [0.3, 0, 0] });

    combat.processLaserHit(makeShot(allyBot, fromAlly), [fromAlly]);
    combat.processLaserHit(makeShot(enemyBot, fromEnemy), [fromEnemy]);
    combat.processLaserHit(makeShot({ type: 'player' }, fromPlayer), [fromPlayer]);

    expect(fromAlly.velocity.length()).toBeCloseTo(fromEnemy.velocity.length() * ALLY_BOT_PUSH_FACTOR, 5);
    expect(fromPlayer.velocity.length()).toBeCloseTo(fromEnemy.velocity.length(), 5);
  });

  it('ignores a shot that somehow resolves onto a teammate', () => {
    const combat = new CombatSystem();
    const ally = makeFairy({ id: 2, teamId: 0, pos: [0.3, 0, 0] });
    const results = combat.processLaserHit(makeShot({ type: 'player' }, ally), [ally]);
    expect(results.hits).toHaveLength(0);
    expect(ally.velocity.length()).toBe(0);
    expect(ally.knockbackTimer).toBe(0);
  });

  it('leaves teammates out of a rocket blast but still hurts the owner', () => {
    const combat = new CombatSystem();
    const owner = makeFairy({ id: 1, type: 'player', pos: [0.4, 0, 0] });
    const ally = makeFairy({ id: 2, teamId: 0, pos: [0.2, 0, 0] });
    const enemy = makeFairy({ id: 3, teamId: 1, pos: [0, 0.2, 0] });
    const rocket = { owner, power: 1, radius: 0.12, position: new THREE.Vector3(), getSplashDamage: () => 35 };

    combat.processRocketHit(rocket, [owner, ally, enemy]);

    expect(ally.velocity.length()).toBe(0);
    expect(enemy.velocity.length()).toBeGreaterThan(10);
    expect(owner.velocity.length()).toBeGreaterThan(0);
  });
});

describe('MomentumWeapon: no friendly fire', () => {
  function fireHitscan(shooter, others) {
    const weapon = new MomentumWeapon();
    weapon.update([shooter, ...others], 1 / 60, scene, makeArena(), null, null);
    return weapon.collectHitscanShots();
  }

  it('lets a bot shot fly through a teammate and hit the enemy behind', () => {
    const shooter = makeShooter({ teamId: 1 });
    const mate = makeFairy({ id: 2, teamId: 1, pos: [5, 1, 0] });
    const enemy = makeFairy({ id: 3, teamId: 0, pos: [8, 1, 0] });

    const shots = fireHitscan(shooter, [mate, enemy]);

    expect(shots).toHaveLength(1);
    expect(shots[0].hitEntity).toBe(enemy);
  });

  it('lets an allied bot shoot through the player', () => {
    const shooter = makeShooter({ teamId: 0 });
    const player = makeFairy({ id: 2, type: 'player', pos: [5, 1, 0] }); // no teamId, as in the game
    const enemy = makeFairy({ id: 3, teamId: 1, pos: [8, 1, 0] });

    const shots = fireHitscan(shooter, [player, enemy]);

    expect(shots).toHaveLength(1);
    expect(shots[0].hitEntity).toBe(enemy);
  });

  it('lets the player shoot through an allied bot', () => {
    const shooter = makeShooter({ type: 'player' }); // no teamId, as in the game
    const mate = makeFairy({ id: 2, teamId: 0, pos: [5, 1, 0] });
    const enemy = makeFairy({ id: 3, teamId: 1, pos: [8, 1, 0] });

    const shots = fireHitscan(shooter, [mate, enemy]);

    expect(shots[0].hitEntity).toBe(enemy);
  });

  it('still body-blocks on enemies and on fairies without a team', () => {
    const shooter = makeShooter({ type: 'player' });
    const blocker = makeFairy({ id: 2, teamId: 1, pos: [5, 1, 0] });
    const enemy = makeFairy({ id: 3, teamId: 1, pos: [8, 1, 0] });
    expect(fireHitscan(shooter, [blocker, enemy])[0].hitEntity).toBe(blocker);

    const loneShooter = makeShooter({ type: 'bot' });
    const teamless = makeFairy({ id: 4, pos: [5, 1, 0] });
    expect(fireHitscan(loneShooter, [teamless])[0].hitEntity).toBe(teamless);
  });

  it('makes a bolt in flight pass through a teammate', () => {
    const weapon = new MomentumWeapon();
    const owner = { type: 'bot', teamId: 1 };
    const mate = makeFairy({ id: 2, teamId: 1, pos: [0, 0, 0] });
    const enemy = makeFairy({ id: 3, teamId: 0, pos: [2, 0, 0] });
    weapon._plasmaBolts.push({
      owner,
      power: 1,
      sideSign: 1,
      direction: new THREE.Vector3(1, 0, 0),
      position: new THREE.Vector3(-3, 0, 0),
      previousPosition: new THREE.Vector3(-3, 0, 0),
      life: 1,
      remainingRange: 20,
      speed: 360,
      mesh: { position: new THREE.Vector3(), traverse() {} },
    });

    weapon._updatePlasmaBolts(1 / 60, [mate, enemy], null, scene);

    const resolved = weapon.collectResolvedShots();
    expect(resolved).toHaveLength(1);
    expect(resolved[0].hitEntity).toBe(enemy);
  });

  it('keeps a rocket from exploding on a teammate, while it still hits an enemy', () => {
    const owner = makeFairy({ id: 1, type: 'player', pos: [-6, 0, 0] });
    const mate = makeFairy({ id: 2, teamId: 0, pos: [0, 0, 0] });
    const enemy = makeFairy({ id: 3, teamId: 1, pos: [0, 0, 0] });
    const makeRocket = () => {
      const rocket = new Rocket(owner, new THREE.Vector3(-3, 0, 0), new THREE.Vector3(1, 0, 0), 1);
      rocket.previousPosition = new THREE.Vector3(-3, 0, 0);
      rocket.position.set(0.1, 0, 0);
      return rocket;
    };

    const passing = new MomentumWeapon();
    passing.rockets.push(makeRocket());
    expect(passing.checkHits([owner, mate])).toHaveLength(0);

    const striking = new MomentumWeapon();
    const rocket = makeRocket();
    striking.rockets.push(rocket);
    expect(striking.checkHits([owner, mate, enemy])).toContain(rocket);
  });

  it('does not converge the player aim point on a teammate in the crosshair', () => {
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
    // The camera sits off to the side, so aiming at the teammate would bend the shot away from the enemy.
    camera.position.set(2, 1, 6);
    camera.lookAt(0, 1, -20);
    camera.updateMatrixWorld(true);
    const player = makeFairy({ id: 1, type: 'player', pos: [0, 1, 0] });
    const mate = makeFairy({ id: 2, teamId: 0, pos: [1.23, 1, -4] }); // on the camera ray
    const enemy = makeFairy({ id: 3, teamId: 1, pos: [0, 1, -20] });
    const origin = new THREE.Vector3(0, 1, 0);
    const fallback = new THREE.Vector3(0, 0, -1);

    const throughMate = getPlayerShotDirection(origin, camera, fallback, [player, mate, enemy], player, null, 48, new THREE.Vector3());
    const atEnemy = getPlayerShotDirection(origin, camera, fallback, [player, enemy], player, null, 48, new THREE.Vector3());

    expect(throughMate.distanceTo(atEnemy)).toBeLessThan(1e-6);

    // Sanity: an enemy standing in the same spot does bend the aim.
    const blocker = { ...mate, teamId: 1 };
    const atBlocker = getPlayerShotDirection(origin, camera, fallback, [player, blocker, enemy], player, null, 48, new THREE.Vector3());
    expect(atBlocker.distanceTo(atEnemy)).toBeGreaterThan(0.05);
  });
});

describe('Bot fire rate', () => {
  function makeEngagedBot(teamId) {
    const bot = new Bot(0xffffff, 'medium');
    bot.teamId = teamId;
    bot.aiState = 'attack';
    bot.position.set(0, 4, 0);
    bot._contextAggression = 1;
    bot.momentum = 999;
    bot.targetEntity = {
      id: 500,
      type: 'bot',
      teamId: teamId === 0 ? 1 : 0,
      isDead: false,
      gameState: 'active',
      position: new THREE.Vector3(8, 4, 0),
    };
    return bot;
  }

  it('makes allied bots wait longer between bursts than enemy bots', () => {
    const now = 100000;
    vi.spyOn(performance, 'now').mockReturnValue(now);
    const ally = makeEngagedBot(0);
    const enemy = makeEngagedBot(1);
    const base = enemy._botFireCooldown;
    const gap = base * 1.2; // longer than the enemy cooldown, shorter than the ally one
    expect(gap).toBeLessThan(base / ALLY_BOT_FIRE_RATE_FACTOR);

    ally._botFireCooldown = enemy._botFireCooldown = base;
    ally.lastFireTime = enemy.lastFireTime = now - gap;

    expect(enemy.canFire()).toBe(true);
    expect(ally.canFire()).toBe(false);

    ally.lastFireTime = now - base / ALLY_BOT_FIRE_RATE_FACTOR - 1;
    expect(ally.canFire()).toBe(true);
  });

  it('fires about 40% less often with the default factor', () => {
    expect(ALLY_BOT_FIRE_RATE_FACTOR).toBeCloseTo(0.6, 5);
  });

  it('holds fire in support mode: a rescue shot through a teammate would push nobody', () => {
    vi.spyOn(performance, 'now').mockReturnValue(100000);
    const bot = makeEngagedBot(1);
    bot.aiState = 'support';
    bot.targetEntity = {
      id: 400,
      type: 'bot',
      teamId: 1,
      isDead: false,
      gameState: 'active',
      health: 90,
      position: new THREE.Vector3(6, 4, 0),
    };
    bot._supportThreatGap = 2.2;
    bot.lastFireTime = 0;

    expect(bot.canFire()).toBe(false);
  });
});

describe('Game: credit for the player', () => {
  function makeGame({ bots } = {}) {
    const game = Object.create(Game.prototype);
    game.audio = { playAtDistance: vi.fn(), play: vi.fn() };
    game.hud = { showCaptureAlert: vi.fn(), showKillFeed: vi.fn(), updateObjectiveScore: vi.fn() };
    game.particles = { emit: vi.fn() };
    game.player = { isDead: false, type: 'player', position: new THREE.Vector3(0, 0, 0) };
    game.bots = bots;
    game.teamCloudCaptures = { 0: 0, 1: 0 };
    game._getCurrentTeamSize = () => 3;
    game.scoring = { score: 0, getBestScore: () => 0, onBotCapturedByCloud: vi.fn(), onPlayerHitBot: vi.fn(() => 3) };
    game._updateTeamObjectivesUI = vi.fn();
    return game;
  }

  const enemyColor = `#${DEFAULT_TEAM_COLORS[1].toString(16).padStart(6, '0')}`;

  it('says "You scooped" and pays a bonus when the player hit the enemy just before the capture', () => {
    vi.spyOn(performance, 'now').mockReturnValue(50000);
    const enemy = { id: 7, teamId: 1, name: 'Mote', position: new THREE.Vector3(3, 4, 0), lastPlayerHitAt: 50000 - 2000 };
    const game = makeGame({ bots: [enemy] });

    game._registerCloudCapture(7);

    expect(game.hud.showCaptureAlert).toHaveBeenCalledWith('You scooped Mote! 2 enemies left.', enemyColor, 'capture');
    expect(game.scoring.score).toBe(PLAYER_SCOOP_BONUS);
    expect(enemy.lastPlayerHitAt).toBeNull();
  });

  it('uses the singular for the last enemy', () => {
    vi.spyOn(performance, 'now').mockReturnValue(50000);
    const enemy = { id: 7, teamId: 1, name: 'Mote', position: new THREE.Vector3(3, 4, 0), lastPlayerHitAt: 49000 };
    const game = makeGame({ bots: [enemy] });
    game._getCurrentTeamSize = () => 2;

    game._registerCloudCapture(7);

    expect(game.hud.showCaptureAlert).toHaveBeenCalledWith('You scooped Mote! 1 enemy left.', enemyColor, 'capture');
  });

  it('falls back to "Enemy" when the fairy has no name', () => {
    vi.spyOn(performance, 'now').mockReturnValue(50000);
    const enemy = { id: 7, teamId: 1, position: new THREE.Vector3(3, 4, 0), lastPlayerHitAt: 49000 };
    const game = makeGame({ bots: [enemy] });

    game._registerCloudCapture(7);

    expect(game.hud.showCaptureAlert.mock.calls[0][0]).toBe('You scooped Enemy! 2 enemies left.');
  });

  it('keeps the plain text and pays nothing once the stamp is older than the credit window', () => {
    vi.spyOn(performance, 'now').mockReturnValue(50000);
    const stale = 50000 - PLAYER_SCOOP_CREDIT_WINDOW_MS - 1;
    const enemy = { id: 7, teamId: 1, name: 'Mote', position: new THREE.Vector3(3, 4, 0), lastPlayerHitAt: stale };
    const game = makeGame({ bots: [enemy] });

    game._registerCloudCapture(7);

    expect(game.hud.showCaptureAlert.mock.calls[0][0]).toBe('Mote got scooped. 2 enemies still flying.');
    expect(game.scoring.score).toBe(0);
  });

  it('still credits a hit at the very edge of the window', () => {
    vi.spyOn(performance, 'now').mockReturnValue(50000);
    const enemy = { id: 7, teamId: 1, name: 'Mote', position: new THREE.Vector3(3, 4, 0), lastPlayerHitAt: 50000 - PLAYER_SCOOP_CREDIT_WINDOW_MS };
    const game = makeGame({ bots: [enemy] });

    game._registerCloudCapture(7);

    expect(game.hud.showCaptureAlert.mock.calls[0][0]).toBe('You scooped Mote! 2 enemies left.');
  });

  it('keeps the plain text for captures the player had no part in', () => {
    const enemy = { id: 7, teamId: 1, name: 'Mote', position: new THREE.Vector3(3, 4, 0) };
    const game = makeGame({ bots: [enemy] });

    game._registerCloudCapture(7);

    expect(game.hud.showCaptureAlert.mock.calls[0][0]).toBe('Mote got scooped. 2 enemies still flying.');
    expect(game.scoring.score).toBe(0);
  });

  it('never credits the player for a teammate the cloud takes', () => {
    vi.spyOn(performance, 'now').mockReturnValue(50000);
    const ally = { id: 3, teamId: 0, name: 'Pip', position: new THREE.Vector3(1, 0, 0), lastPlayerHitAt: 49500 };
    const game = makeGame({ bots: [ally] });

    game._registerCloudCapture(3);

    expect(game.hud.showCaptureAlert.mock.calls[0][0]).toBe('Pip got scooped. 2 allies still in.');
    expect(game.scoring.score).toBe(0);
  });

  it('spends the stamp: a respawned fairy needs a fresh hit for the next credit', () => {
    vi.spyOn(performance, 'now').mockReturnValue(50000);
    const enemy = { id: 7, teamId: 1, name: 'Mote', position: new THREE.Vector3(3, 4, 0), lastPlayerHitAt: 49000 };
    const game = makeGame({ bots: [enemy] });

    expect(game._consumePlayerScoopCredit(enemy)).toBe(true);
    expect(game._consumePlayerScoopCredit(enemy)).toBe(false);
  });

  it('stamps an enemy the player hits, but not a teammate or a hit by someone else', () => {
    vi.spyOn(performance, 'now').mockReturnValue(61000);
    const enemy = makeFairy({ id: 7, teamId: 1 });
    const ally = makeFairy({ id: 8, teamId: 0 });
    const game = Object.create(Game.prototype);
    game.player = makeFairy({ id: 1, type: 'player' });
    game.allFairies = [];
    game.cloud = null;
    game.particles = { emit: vi.fn() };
    game.audio = { play: vi.fn(), playAtDistance: vi.fn() };
    game.juice = { addScreenShake: vi.fn(), onPlayerHit: vi.fn() };
    game.hud = {};
    game.renderer = { camera: new THREE.PerspectiveCamera(75, 1, 0.1, 200) };
    game.screenEffects = { triggerDamage: vi.fn() };
    game._applyPlayerHitScore = vi.fn();
    game._awardObjectiveHitBonus = vi.fn();
    game._playLowHealthPain = vi.fn();
    game._registerKnockbackTrail = vi.fn();
    game._forceCloudCaptureAfterHit = vi.fn();

    const impact = (owner, target) => {
      game.combat = {
        processLaserHit: vi.fn(() => ({ hitCloud: false, cloudDamage: 0, hits: [{ entity: target, damage: 0 }], kills: [] })),
      };
      game._onPlasmaImpact({
        owner,
        direction: new THREE.Vector3(1, 0, 0),
        endPoint: new THREE.Vector3(0, 0, 0),
        hitEntity: target,
        hitCloud: false,
        power: 1,
      });
    };

    impact(makeFairy({ id: 9, teamId: 0 }), enemy); // an allied bot hits the enemy
    expect(enemy.lastPlayerHitAt).toBeUndefined();

    impact(game.player, enemy);
    expect(enemy.lastPlayerHitAt).toBe(61000);

    impact(game.player, ally);
    expect(ally.lastPlayerHitAt).toBeUndefined();
  });

  it('charges no friendly-fire penalty for teammates any more', () => {
    const game = makeGame({ bots: [] });
    const ally = { id: 3, type: 'bot', teamId: 0 };
    const enemy = { id: 4, type: 'bot', teamId: 1 };

    expect(game._applyPlayerHitScore(ally)).toBe(0);
    expect(game.scoring.onPlayerHitBot).not.toHaveBeenCalled();

    expect(game._applyPlayerHitScore(enemy)).toBe(3);
    expect(game.scoring.onPlayerHitBot).toHaveBeenCalledWith(enemy, 0);
  });
});
