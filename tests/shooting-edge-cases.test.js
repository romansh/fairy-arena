import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { MomentumWeapon } from '../src/systems/MomentumWeapon.js';
import { CombatSystem } from '../src/systems/CombatSystem.js';
import { Rocket } from '../src/entities/Rocket.js';
import { getArenaMaxRadiusAtHeight } from '../src/core/Physics.js';
import { ROCKET_MAX_BOUNCES } from '../src/constants.js';

function makeScene() {
  return { add() {}, remove() {} };
}

function makeArena({ obstacles = [] } = {}) {
  return {
    group: { children: [] },
    flowers: { getFlowers() { return []; } },
    getStaticObstacles() {
      return obstacles;
    },
  };
}

function makeObstacle({ x, y = 0, z = 0, radius = 0.8, top = 3, collisionTop, collisionNodes = [] }) {
  return {
    position: new THREE.Vector3(x, y, z),
    rotation: { y: 0 },
    userData: {
      isObstacle: true,
      radius,
      top,
      collisionTop,
      collisionNodes,
    },
  };
}

function makeCloud({ pos = [8, 1, 0], radius = 1.6, health = 100 } = {}) {
  return {
    position: new THREE.Vector3(...pos),
    radius,
    health,
    hits: [],
    takeHit(amount, point) {
      this.health -= amount;
      this.hits.push({ amount, point: point.clone?.() ?? point });
      return amount;
    },
  };
}

function makeTarget({
  id = 2,
  type = 'bot',
  state = 'active',
  dead = false,
  pos = [8, 1, 0],
  radius = 0.45,
  aimCollisionRadius,
  invulnerable = false,
} = {}) {
  return {
    id,
    type,
    isDead: dead,
    isInvulnerable: invulnerable,
    gameState: state,
    radius,
    aimCollisionRadius,
    position: new THREE.Vector3(...pos),
    previousPosition: new THREE.Vector3(...pos),
    velocity: new THREE.Vector3(),
    health: 100,
    knockbackTimer: 0,
    takeDamage(amount) {
      this.health -= amount;
      if (this.health <= 0) this.isDead = true;
      return amount;
    },
    canFire() { return false; },
  };
}

function makeShooter({
  id = 1,
  type = 'player',
  pos = [0, 1, 0],
  dir = [1, 0, 0],
  canFire = true,
} = {}) {
  const direction = new THREE.Vector3(...dir).normalize();
  return {
    id,
    type,
    isDead: false,
    intentToFire: true,
    gameState: 'active',
    position: new THREE.Vector3(...pos),
    velocity: new THREE.Vector3(),
    mesh: { userData: {} },
    color: 0xff66aa,
    targetEntity: null,
    canFire() {
      return canFire;
    },
    onFire() {},
    getAimDirection() {
      return direction.clone();
    },
  };
}

function runHitscan({ shooterType = 'player', targets = [], cloud = null, arena = makeArena(), canFire = true, dir = [1, 0, 0], pos = [0, 1, 0] } = {}) {
  const weapon = new MomentumWeapon();
  const scene = makeScene();
  const shooter = makeShooter({ type: shooterType, pos, dir, canFire });
  if (shooterType === 'bot' && targets.length > 0) {
    shooter.targetEntity = targets.find((target) => target.gameState === 'active' && !target.isDead) ?? null;
  }
  weapon.update([shooter, ...targets], 1 / 60, scene, arena, cloud, null);
  return {
    weapon,
    shooter,
    shots: weapon.collectHitscanShots(),
  };
}

function runFullLaserFlow({ shooterType = 'player', targets = [], cloud = null, arena = makeArena(), dir = [1, 0, 0], pos = [0, 1, 0] } = {}) {
  const combat = new CombatSystem();
  const { shots } = runHitscan({ shooterType, targets, cloud, arena, dir, pos });
  const results = shots.map((shot) => combat.processLaserHit(shot, targets, cloud));
  return { shots, results, combat };
}

function makePlasmaWeapon({ start = [-3, 0, 0], direction = [1, 0, 0], speed = 360 } = {}) {
  const weapon = new MomentumWeapon();
  weapon._plasmaBolts.push({
    owner: { type: 'player' },
    power: 1,
    sideSign: 1,
    direction: new THREE.Vector3(...direction).normalize(),
    position: new THREE.Vector3(...start),
    previousPosition: new THREE.Vector3(...start),
    life: 1,
    remainingRange: 40,
    speed,
    mesh: { position: new THREE.Vector3(...start), traverse() {} },
  });
  return weapon;
}

function makeRocketWeapon(rocket) {
  const weapon = new MomentumWeapon();
  weapon.rockets.push(rocket);
  return weapon;
}

describe('Selection 01-20', () => {
  const cases = [
    { name: 'player hits the front active target on-axis', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [8, 1, 0] })], expected: 2 },
    { name: 'player prefers the nearer active target', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [5, 1, 0] }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 2 },
    { name: 'player ignores a dead blocker', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [5, 1, 0], dead: true }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 3 },
    { name: 'player ignores a cloud-tail blocker', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [5, 1, 0], state: 'cloud-tail' }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 3 },
    { name: 'player ignores a respawning blocker', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [5, 1, 0], state: 'respawning' }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 3 },
    { name: 'player ignores an inactive blocker', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [5, 1, 0], state: 'inactive' }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 3 },
    { name: 'player allows an active blocker to body-block', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [5, 1, 0] }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 2 },
    { name: 'player uses wing-graze aim radius', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [8, 1, 0.68], aimCollisionRadius: 0.82 })], expected: 2 },
    { name: 'player misses outside wing-graze aim radius', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [8, 1, 0.94], aimCollisionRadius: 0.78 })], expected: null },
    { name: 'player does not hit self when alone', shooterType: 'player', targets: [], expected: null },
    { name: 'bot hits the front active target on-axis', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [8, 1, 0] })], expected: 2 },
    { name: 'bot prefers the nearer active target', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [5, 1, 0] }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 2 },
    { name: 'bot ignores a dead blocker', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [5, 1, 0], dead: true }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 3 },
    { name: 'bot ignores a cloud-tail blocker', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [5, 1, 0], state: 'cloud-tail' }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 3 },
    { name: 'bot ignores a respawning blocker', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [5, 1, 0], state: 'respawning' }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 3 },
    { name: 'bot ignores an inactive blocker', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [5, 1, 0], state: 'inactive' }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 3 },
    { name: 'bot allows an active blocker to body-block', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [5, 1, 0] }), makeTarget({ id: 3, pos: [8, 1, 0] })], expected: 2 },
    { name: 'bot uses wing-graze aim radius', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [8, 1, 0.68], aimCollisionRadius: 0.82 })], expected: 2 },
    { name: 'bot misses outside wing-graze aim radius', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [8, 1, 0.94], aimCollisionRadius: 0.78 })], expected: null },
    { name: 'bot emits no shot when it cannot fire', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [8, 1, 0] })], expected: null, canFire: false },
  ];

  cases.forEach((testCase, index) => {
    it(`Selection ${String(index + 1).padStart(2, '0')}: ${testCase.name}`, () => {
      const { shots } = runHitscan({
        shooterType: testCase.shooterType,
        targets: testCase.targets,
        canFire: testCase.canFire ?? true,
      });

      if (testCase.expected === null) {
        expect(shots).toHaveLength(0);
        return;
      }

      expect(shots).toHaveLength(1);
      expect(shots[0].hitEntity?.id).toBe(testCase.expected);
    });
  });
});

describe('Cover 21-40', () => {
  const lowObstacle = makeObstacle({ x: 4.2, y: 1, z: 0, radius: 0.8, top: 3 });
  const raisedObstacle = makeObstacle({
    x: 4.2,
    y: 0,
    z: 0,
    radius: 0.32,
    collisionTop: 2.2,
    collisionNodes: [{ offsetX: 0.15, offsetZ: 0, radius: 0.95, top: 5.2 }],
  });

  const cases = [
    { name: 'player cloud-only shot records cloud hit', shooterType: 'player', cloud: makeCloud({ pos: [8, 1, 0] }), expected: 'cloud' },
    { name: 'player prefers a nearer cloud over a farther target', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [10, 1, 0] })], cloud: makeCloud({ pos: [6, 1, 0] }), expected: 'cloud' },
    { name: 'player prefers a nearer target over a farther cloud', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [6, 1, 0] })], cloud: makeCloud({ pos: [10, 1, 0] }), expected: 2 },
    { name: 'player ignores a depleted cloud', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [8, 1, 0] })], cloud: makeCloud({ pos: [6, 1, 0], health: 0 }), expected: 2 },
    { name: 'player simple obstacle blocks target', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [8, 1, 0] })], arena: makeArena({ obstacles: [lowObstacle] }), expected: null },
    { name: 'player simple obstacle blocks cloud', shooterType: 'player', cloud: makeCloud({ pos: [8, 1, 0] }), arena: makeArena({ obstacles: [lowObstacle] }), expected: null },
    { name: 'player raised lobe blocks target', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [8, 4.2, 0] })], arena: makeArena({ obstacles: [raisedObstacle] }), pos: [0, 4.2, 0], expected: null },
    { name: 'player raised lobe blocks cloud', shooterType: 'player', cloud: makeCloud({ pos: [8, 4.2, 0] }), arena: makeArena({ obstacles: [raisedObstacle] }), pos: [0, 4.2, 0], expected: null },
    { name: 'player clean miss produces no result', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [8, 1, 3] })], expected: null },
    { name: 'player cloud hit survives off-axis enemies', shooterType: 'player', targets: [makeTarget({ id: 2, pos: [8, 1, 3] })], cloud: makeCloud({ pos: [7, 1, 0] }), expected: 'cloud' },
    { name: 'bot cloud-only shot records cloud hit', shooterType: 'bot', cloud: makeCloud({ pos: [8, 1, 0] }), expected: 'cloud' },
    { name: 'bot prefers a nearer cloud over a farther target', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [10, 1, 0] })], cloud: makeCloud({ pos: [6, 1, 0] }), expected: 'cloud' },
    { name: 'bot prefers a nearer target over a farther cloud', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [6, 1, 0] })], cloud: makeCloud({ pos: [10, 1, 0] }), expected: 2 },
    { name: 'bot ignores a depleted cloud', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [8, 1, 0] })], cloud: makeCloud({ pos: [6, 1, 0], health: 0 }), expected: 2 },
    { name: 'bot simple obstacle blocks target', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [8, 1, 0] })], arena: makeArena({ obstacles: [lowObstacle] }), expected: null },
    { name: 'bot simple obstacle blocks cloud', shooterType: 'bot', cloud: makeCloud({ pos: [8, 1, 0] }), arena: makeArena({ obstacles: [lowObstacle] }), expected: null },
    { name: 'bot raised lobe blocks target', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [8, 4.2, 0] })], arena: makeArena({ obstacles: [raisedObstacle] }), pos: [0, 4.2, 0], expected: null },
    { name: 'bot raised lobe blocks cloud', shooterType: 'bot', cloud: makeCloud({ pos: [8, 4.2, 0] }), arena: makeArena({ obstacles: [raisedObstacle] }), pos: [0, 4.2, 0], expected: null },
    { name: 'bot clean miss produces no result', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [8, 1, 3] })], expected: null },
    { name: 'bot cloud hit survives off-axis enemies', shooterType: 'bot', targets: [makeTarget({ id: 2, pos: [8, 1, 3] })], cloud: makeCloud({ pos: [7, 1, 0] }), expected: 'cloud' },
  ];

  cases.forEach((testCase, index) => {
    it(`Cover ${String(index + 21).padStart(2, '0')}: ${testCase.name}`, () => {
      const { shots } = runHitscan({
        shooterType: testCase.shooterType,
        targets: testCase.targets ?? [],
        cloud: testCase.cloud ?? null,
        arena: testCase.arena ?? makeArena(),
        pos: testCase.pos ?? [0, 1, 0],
      });

      if (testCase.expected === null) {
        expect(shots).toHaveLength(0);
        return;
      }

      expect(shots).toHaveLength(1);
      if (testCase.expected === 'cloud') {
        expect(shots[0].hitCloud).toBe(true);
        expect(shots[0].hitEntity).toBe(null);
      } else {
        expect(shots[0].hitEntity?.id).toBe(testCase.expected);
      }
    });
  });
});

describe('Response 41-60', () => {
  function makeVictim(pos = [0, 0, 0]) {
    return makeTarget({ type: 'fairy', pos, radius: 0.42, id: 99 });
  }

  it('Response 41: close laser hit pushes harder than a far laser hit', () => {
    const combat = new CombatSystem();
    const near = makeVictim();
    const far = makeVictim();
    combat.processLaserHit({ power: 1, distance: 2, endPoint: new THREE.Vector3(-0.3, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: near, sideSign: 1 }, [near]);
    combat.processLaserHit({ power: 1, distance: 18, endPoint: new THREE.Vector3(-0.3, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: far, sideSign: 1 }, [far]);
    expect(near.velocity.length()).toBeGreaterThan(far.velocity.length());
  });

  it('Response 42: left-side impact pushes across centerline', () => {
    const combat = new CombatSystem();
    const victim = makeVictim();
    combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(-0.42, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: victim, sideSign: 1 }, [victim]);
    expect(victim.velocity.x).toBeGreaterThan(0);
  });

  it('Response 43: right-side impact pushes across centerline the other way', () => {
    const combat = new CombatSystem();
    const victim = makeVictim();
    combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(0.42, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: victim, sideSign: 1 }, [victim]);
    expect(victim.velocity.x).toBeLessThan(0);
  });

  it('Response 44: center impact preserves forward push', () => {
    const combat = new CombatSystem();
    const victim = makeVictim();
    combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(0, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: victim, sideSign: 1 }, [victim]);
    expect(victim.velocity.y).toBeGreaterThan(0);
  });

  it('Response 45: invulnerable targets ignore laser reaction', () => {
    const combat = new CombatSystem();
    const victim = makeVictim();
    victim.isInvulnerable = true;
    combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(0, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: victim, sideSign: 1 }, [victim]);
    expect(victim.velocity.length()).toBe(0);
  });

  it('Response 46: dead targets ignore laser reaction', () => {
    const combat = new CombatSystem();
    const victim = makeVictim();
    victim.isDead = true;
    const result = combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(0, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: victim, sideSign: 1 }, [victim]);
    expect(result.hits).toHaveLength(0);
  });

  it('Response 47: laser hits refresh knockback control lock', () => {
    const combat = new CombatSystem();
    const victim = makeVictim();
    combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(0, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: victim, sideSign: 1 }, [victim]);
    expect(victim.knockbackTimer).toBeGreaterThan(1);
  });

  it('Response 48: higher-power laser hits move more than low-power hits', () => {
    const combat = new CombatSystem();
    const low = makeVictim();
    const high = makeVictim();
    combat.processLaserHit({ power: 0.6, distance: 4, endPoint: new THREE.Vector3(0, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: low, sideSign: 1 }, [low]);
    combat.processLaserHit({ power: 1.4, distance: 4, endPoint: new THREE.Vector3(0, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: high, sideSign: 1 }, [high]);
    expect(high.velocity.length()).toBeGreaterThan(low.velocity.length());
  });

  it('Response 49: positive side sign biases lateral push', () => {
    const combat = new CombatSystem();
    const victim = makeVictim();
    combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(0, 0, 0), direction: new THREE.Vector3(0, 0, 1), hitEntity: victim, sideSign: 1 }, [victim]);
    expect(victim.velocity.x).toBeLessThan(0);
  });

  it('Response 50: negative side sign biases lateral push the opposite way', () => {
    const combat = new CombatSystem();
    const victim = makeVictim();
    combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(0, 0, 0), direction: new THREE.Vector3(0, 0, 1), hitEntity: victim, sideSign: -1 }, [victim]);
    expect(victim.velocity.x).toBeGreaterThan(0);
  });

  it('Response 51: laser cloud hit applies cloud damage', () => {
    const combat = new CombatSystem();
    const cloud = makeCloud({ pos: [2, 0, 0] });
    const result = combat.processLaserHit({ power: 1, distance: 2, endPoint: new THREE.Vector3(2, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: null, hitCloud: true, sideSign: 1 }, [], cloud);
    expect(result.hitCloud).toBe(true);
    expect(cloud.health).toBeLessThan(100);
  });

  it('Response 52: direct rocket hit deals more than a splash hit', () => {
    const combat = new CombatSystem();
    const direct = makeVictim([0.1, 0, 0]);
    const splash = makeVictim([2.2, 0, 0]);
    const rocket = { owner: { onKill() {} }, power: 1, radius: 0.12, position: new THREE.Vector3(), getSplashDamage(distance) { return distance < 0.5 ? 35 : 10; } };
    const result = combat.processRocketHit(rocket, [direct, splash]);
    expect(result.directHits[0].damage).toBeGreaterThan(result.splashHits[0].damage);
  });

  it('Response 53: rocket self-damage stays reduced', () => {
    const combat = new CombatSystem();
    const owner = makeVictim([0.1, 0, 0]);
    const rocket = { owner, power: 1, radius: 0.12, position: new THREE.Vector3(), getSplashDamage() { return 35; } };
    const result = combat.processRocketHit(rocket, [owner]);
    expect(result.selfDamage).toBeLessThan(35);
  });

  it('Response 54: rocket kill credits the owner', () => {
    const combat = new CombatSystem();
    const owner = { onKillCalled: 0, onKill() { this.onKillCalled += 1; } };
    const victim = makeVictim([0.1, 0, 0]);
    victim.health = 5;
    const rocket = { owner, power: 1, radius: 0.12, position: new THREE.Vector3(), getSplashDamage() { return 35; } };
    const result = combat.processRocketHit(rocket, [victim]);
    expect(result.kills[0].killer).toBe(owner);
  });

  it('Response 55: rocket self-kill does not credit the owner', () => {
    const combat = new CombatSystem();
    const owner = makeVictim([0.1, 0, 0]);
    owner.health = 3;
    const rocket = { owner, power: 1, radius: 0.12, position: new THREE.Vector3(), getSplashDamage() { return 35; } };
    const result = combat.processRocketHit(rocket, [owner]);
    expect(result.kills[0].killer).toBe(null);
  });

  it('Response 56: rocket direct hits lift the target upward', () => {
    const combat = new CombatSystem();
    const victim = makeVictim([0.1, 0, 0]);
    const rocket = { owner: null, power: 1, radius: 0.12, position: new THREE.Vector3(), getSplashDamage() { return 35; } };
    combat.processRocketHit(rocket, [victim]);
    expect(victim.velocity.y).toBeGreaterThan(0);
  });

  it('Response 57: rocket splash still moves a surviving target', () => {
    const combat = new CombatSystem();
    const victim = makeVictim([1.2, 0, 0]);
    const rocket = { owner: null, power: 1, radius: 0.12, position: new THREE.Vector3(), getSplashDamage() { return 12; } };
    combat.processRocketHit(rocket, [victim]);
    expect(victim.velocity.length()).toBeGreaterThan(0);
  });

  it('Response 58: rocket blast outside splash radius deals zero damage', () => {
    const combat = new CombatSystem();
    const victim = makeVictim([100, 0, 0]);
    const rocket = { owner: null, power: 1, radius: 0.12, position: new THREE.Vector3(), getSplashDamage() { return 0; } };
    const result = combat.processRocketHit(rocket, [victim]);
    expect(result.directHits).toHaveLength(0);
    expect(result.splashHits).toHaveLength(0);
  });

  it('Response 59: rocket explosion flags cloud contact inside the effect radius', () => {
    const combat = new CombatSystem();
    const cloud = makeCloud({ pos: [0.3, 0, 0], radius: 1.5 });
    const rocket = { owner: null, power: 1, radius: 0.12, position: new THREE.Vector3(), getSplashDamage() { return 0; } };
    const result = combat.processRocketHit(rocket, [], cloud);
    expect(result.hitCloud).toBe(true);
  });

  it('Response 60: runtime shot-power scaling increases laser knockback', () => {
    const combat = new CombatSystem();
    const base = makeVictim();
    const scaled = makeVictim();
    combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(0, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: base, sideSign: 1 }, [base]);
    combat.setShotPower(1.4);
    combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(0, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: scaled, sideSign: 1 }, [scaled]);
    expect(scaled.velocity.length()).toBeGreaterThan(base.velocity.length());
  });
});

describe('Sweep 61-80', () => {
  it('Sweep 61: plasma catches a vertical crossing target', () => {
    const weapon = makePlasmaWeapon();
    const scene = makeScene();
    const target = makeTarget({ id: 2, type: 'fairy', pos: [0, 3, 0] });
    target.previousPosition.set(0, -3, 0);
    weapon._updatePlasmaBolts(1 / 60, [target], null, scene);
    expect(weapon.collectResolvedShots()[0].hitEntity).toBe(target);
  });

  it('Sweep 62: plasma catches a diagonal crossing target', () => {
    const weapon = makePlasmaWeapon();
    const scene = makeScene();
    const target = makeTarget({ id: 2, type: 'fairy', pos: [0, 2, 2] });
    target.previousPosition.set(0, -2, -2);
    weapon._updatePlasmaBolts(1 / 60, [target], null, scene);
    expect(weapon.collectResolvedShots()[0].hitEntity).toBe(target);
  });

  it('Sweep 63: plasma ignores a dead crossing target', () => {
    const weapon = makePlasmaWeapon();
    const scene = makeScene();
    const target = makeTarget({ id: 2, type: 'fairy', pos: [0, 3, 0], dead: true });
    target.previousPosition.set(0, -3, 0);
    weapon._updatePlasmaBolts(1 / 60, [target], null, scene);
    expect(weapon.collectResolvedShots()).toHaveLength(0);
  });

  it('Sweep 64: plasma ignores a non-active crossing target', () => {
    const weapon = makePlasmaWeapon();
    const scene = makeScene();
    const target = makeTarget({ id: 2, type: 'fairy', pos: [0, 3, 0], state: 'cloud-tail' });
    target.previousPosition.set(0, -3, 0);
    weapon._updatePlasmaBolts(1 / 60, [target], null, scene);
    expect(weapon.collectResolvedShots()).toHaveLength(0);
  });

  it('Sweep 65: plasma uses the larger aim envelope', () => {
    const weapon = makePlasmaWeapon();
    const scene = makeScene();
    const target = makeTarget({ id: 2, type: 'fairy', pos: [0, 0.68, 0], aimCollisionRadius: 0.82 });
    target.previousPosition.set(0, 0.68, 0);
    weapon._updatePlasmaBolts(1 / 60, [target], null, scene);
    expect(weapon.collectResolvedShots()[0].hitEntity).toBe(target);
  });

  it('Sweep 66: plasma misses outside the aim envelope', () => {
    const weapon = makePlasmaWeapon();
    const scene = makeScene();
    const target = makeTarget({ id: 2, type: 'fairy', pos: [0, 0.95, 0], aimCollisionRadius: 0.78 });
    target.previousPosition.set(0, 0.95, 0);
    weapon._updatePlasmaBolts(1 / 60, [target], null, scene);
    expect(weapon.collectResolvedShots()).toHaveLength(0);
  });

  it('Sweep 67: plasma stops on a simple obstacle before the target', () => {
    const weapon = makePlasmaWeapon();
    const scene = makeScene();
    weapon._arena = makeArena({ obstacles: [makeObstacle({ x: 0, y: 0, z: 0, radius: 0.8, top: 3 })] });
    const target = makeTarget({ id: 2, type: 'fairy', pos: [2, 0, 0] });
    weapon._updatePlasmaBolts(1 / 60, [target], null, scene);
    expect(weapon.collectResolvedShots()).toHaveLength(0);
  });

  it('Sweep 68: plasma stops on a raised lobe before the target', () => {
    const weapon = makePlasmaWeapon({ start: [-3, 4.2, 0] });
    const scene = makeScene();
    weapon._arena = makeArena({ obstacles: [makeObstacle({ x: 0, y: 0, z: 0, radius: 0.32, collisionTop: 2.2, collisionNodes: [{ offsetX: 0.15, offsetZ: 0, radius: 0.95, top: 5.2 }] })] });
    const target = makeTarget({ id: 2, type: 'fairy', pos: [2, 4.2, 0] });
    weapon._updatePlasmaBolts(1 / 60, [target], null, scene);
    expect(weapon.collectResolvedShots()).toHaveLength(0);
  });

  it('Sweep 69: plasma resolves against the cloud between frames', () => {
    const weapon = makePlasmaWeapon();
    const scene = makeScene();
    const cloud = makeCloud({ pos: [0, 0, 0], radius: 1.2 });
    weapon._updatePlasmaBolts(1 / 60, [], cloud, scene);
    expect(weapon.collectResolvedShots()[0].hitCloud).toBe(true);
  });

  it('Sweep 70: plasma does not damage the cloud when an obstacle is first', () => {
    const weapon = makePlasmaWeapon();
    const scene = makeScene();
    weapon._arena = makeArena({ obstacles: [makeObstacle({ x: 0, y: 0, z: 0, radius: 0.8, top: 3 })] });
    const cloud = makeCloud({ pos: [2, 0, 0], radius: 1.2 });
    weapon._updatePlasmaBolts(1 / 60, [], cloud, scene);
    expect(weapon.collectResolvedShots()).toHaveLength(0);
  });

  it('Sweep 71: rocket catches a vertical crossing target', () => {
    const rocket = new Rocket(null, new THREE.Vector3(-3, 0, 0), new THREE.Vector3(1, 0, 0), 1);
    rocket.previousPosition = new THREE.Vector3(-3, 0, 0);
    rocket.position.set(3, 0, 0);
    const weapon = makeRocketWeapon(rocket);
    const target = makeTarget({ id: 2, type: 'fairy', pos: [0, 3, 0] });
    target.previousPosition.set(0, -3, 0);
    expect(weapon.checkHits([target])).toContain(rocket);
  });

  it('Sweep 72: rocket catches a diagonal crossing target', () => {
    const rocket = new Rocket(null, new THREE.Vector3(-3, 0, 0), new THREE.Vector3(1, 0, 0), 1);
    rocket.previousPosition = new THREE.Vector3(-3, 0, 0);
    rocket.position.set(3, 0, 0);
    const weapon = makeRocketWeapon(rocket);
    const target = makeTarget({ id: 2, type: 'fairy', pos: [0, 2, 2] });
    target.previousPosition.set(0, -2, -2);
    expect(weapon.checkHits([target])).toContain(rocket);
  });

  it('Sweep 73: rocket ignores its owner', () => {
    const owner = makeTarget({ id: 1, type: 'fairy', pos: [0, 0, 0] });
    const rocket = new Rocket(owner, new THREE.Vector3(-3, 0, 0), new THREE.Vector3(1, 0, 0), 1);
    rocket.previousPosition = new THREE.Vector3(-3, 0, 0);
    rocket.position.set(0.1, 0, 0);
    const weapon = makeRocketWeapon(rocket);
    expect(weapon.checkHits([owner])).toHaveLength(0);
  });

  it('Sweep 74: rocket ignores other rocket entities', () => {
    const rocket = new Rocket(null, new THREE.Vector3(-3, 0, 0), new THREE.Vector3(1, 0, 0), 1);
    rocket.previousPosition = new THREE.Vector3(-3, 0, 0);
    rocket.position.set(0.1, 0, 0);
    const weapon = makeRocketWeapon(rocket);
    expect(weapon.checkHits([{ type: 'rocket', isDead: false, position: new THREE.Vector3(), previousPosition: new THREE.Vector3(), radius: 0.2 }])).toHaveLength(0);
  });

  it('Sweep 75: rocket gently homes when a target is within the pull window', () => {
    const rocket = new Rocket(null, new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), 1);
    rocket.position.set(0, 0, 0);
    const weapon = makeRocketWeapon(rocket);
    const target = makeTarget({ id: 2, type: 'fairy', pos: [0.82, 0, 0.12] });
    weapon.checkHits([target]);
    expect(rocket.direction.z).toBeGreaterThan(0);
  });

  it('Sweep 76: rocket wall ricochet arms the fuse', () => {
    const wallX = getArenaMaxRadiusAtHeight(5, 0.12) - 0.05;
    const rocket = new Rocket(null, new THREE.Vector3(wallX, 5, 0), new THREE.Vector3(1, 0, 0), 1);
    const weapon = makeRocketWeapon(rocket);
    weapon.update([], 1 / 60, makeScene(), makeArena());
    expect(rocket.fuseTimeRemaining).not.toBeNull();
  });

  it('Sweep 77: rocket floor ricochet arms the fuse', () => {
    const rocket = new Rocket(null, new THREE.Vector3(0, 0.05, 0), new THREE.Vector3(1, -1, 0), 1);
    rocket.position.y = -0.02;
    const weapon = makeRocketWeapon(rocket);
    weapon.update([], 1 / 60, makeScene(), makeArena());
    expect(rocket.fuseTimeRemaining).not.toBeNull();
  });

  it('Sweep 78: rocket flower collision produces a bounce', () => {
    const rocket = new Rocket(null, new THREE.Vector3(0.1, 1, 0), new THREE.Vector3(-1, 0, 0), 1);
    rocket.position.set(0.4, 1, 0);
    const weapon = makeRocketWeapon(rocket);
    const arena = {
      group: { children: [] },
      flowers: {
        getFlowers() {
          return [{ mesh: { position: new THREE.Vector3(0, 1, 0) }, collisionRadius: 0.8, collisionTop: 2.5 }];
        },
      },
      getStaticObstacles() { return []; },
    };
    weapon.update([], 0, makeScene(), arena);
    expect(rocket.bounceCount).toBeGreaterThan(0);
  });

  it('Sweep 79: rocket raised obstacle node produces a bounce', () => {
    const rocket = new Rocket(null, new THREE.Vector3(0.4, 4.2, 0), new THREE.Vector3(-1, 0, 0), 1);
    rocket.position.set(0.35, 4.2, 0);
    const weapon = makeRocketWeapon(rocket);
    const arena = makeArena({ obstacles: [makeObstacle({ x: 0, y: 0, z: 0, radius: 0.32, collisionTop: 2.2, collisionNodes: [{ offsetX: 0.2, offsetZ: 0, radius: 0.95, top: 5.2 }] })] });
    weapon.update([], 0, makeScene(), arena);
    expect(rocket.bounceCount).toBeGreaterThan(0);
  });

  it('Sweep 80: rocket on the final allowed ricochet explodes', () => {
    const wallX = getArenaMaxRadiusAtHeight(5, 0.12) - 0.05;
    const rocket = new Rocket(null, new THREE.Vector3(wallX, 5, 0), new THREE.Vector3(1, 0, 0), 1);
    rocket.bounceCount = ROCKET_MAX_BOUNCES - 1;
    const weapon = makeRocketWeapon(rocket);
    weapon.update([], 1 / 60, makeScene(), makeArena());
    expect(rocket.hasExploded).toBe(true);
  });
});

describe('Integration 81-100', () => {
  const lowArena = makeArena({ obstacles: [makeObstacle({ x: 4.2, y: 1, z: 0, radius: 0.8, top: 3 })] });
  const raisedArena = makeArena({ obstacles: [makeObstacle({ x: 4.2, y: 0, z: 0, radius: 0.32, collisionTop: 2.2, collisionNodes: [{ offsetX: 0.15, offsetZ: 0, radius: 0.95, top: 5.2 }] })] });

  const cases = [
    { name: 'player hit gives readable velocity feedback', shooterType: 'player', targets: [makeTarget({ id: 2, type: 'fairy', pos: [8, 1, 0] })], assert(shots, results, targets) { expect(shots).toHaveLength(1); expect(results[0].hits[0].entity).toBe(targets[0]); expect(targets[0].velocity.length()).toBeGreaterThan(0); } },
    { name: 'player ignores dead blocker in full flow', shooterType: 'player', targets: [makeTarget({ id: 2, type: 'fairy', pos: [5, 1, 0], dead: true }), makeTarget({ id: 3, type: 'fairy', pos: [8, 1, 0] })], assert(shots, results, targets) { expect(shots[0].hitEntity).toBe(targets[1]); expect(results[0].hits[0].entity).toBe(targets[1]); } },
    { name: 'player ignores cloud-tail blocker in full flow', shooterType: 'player', targets: [makeTarget({ id: 2, type: 'fairy', pos: [5, 1, 0], state: 'cloud-tail' }), makeTarget({ id: 3, type: 'fairy', pos: [8, 1, 0] })], assert(shots, results, targets) { expect(shots[0].hitEntity).toBe(targets[1]); expect(results[0].hits[0].entity).toBe(targets[1]); } },
    { name: 'player ignores respawning blocker in full flow', shooterType: 'player', targets: [makeTarget({ id: 2, type: 'fairy', pos: [5, 1, 0], state: 'respawning' }), makeTarget({ id: 3, type: 'fairy', pos: [8, 1, 0] })], assert(shots, results, targets) { expect(shots[0].hitEntity).toBe(targets[1]); } },
    { name: 'player ignores inactive blocker in full flow', shooterType: 'player', targets: [makeTarget({ id: 2, type: 'fairy', pos: [5, 1, 0], state: 'inactive' }), makeTarget({ id: 3, type: 'fairy', pos: [8, 1, 0] })], assert(shots, results, targets) { expect(shots[0].hitEntity).toBe(targets[1]); } },
    { name: 'player obstacle block yields no combat hit', shooterType: 'player', targets: [makeTarget({ id: 2, type: 'fairy', pos: [8, 1, 0] })], arena: lowArena, assert(shots) { expect(shots).toHaveLength(0); } },
    { name: 'player raised-lobe block yields no combat hit', shooterType: 'player', pos: [0, 4.2, 0], targets: [makeTarget({ id: 2, type: 'fairy', pos: [8, 4.2, 0] })], arena: raisedArena, assert(shots) { expect(shots).toHaveLength(0); } },
    { name: 'player cloud-only shot damages the cloud', shooterType: 'player', cloud: makeCloud({ pos: [8, 1, 0] }), assert(shots, results, targets, cloud) { expect(shots[0].hitCloud).toBe(true); expect(results[0].hitCloud).toBe(true); expect(cloud.health).toBeLessThan(100); } },
    { name: 'two simultaneous player shots can resolve in one batch', simultaneous: true, shooterType: 'player', assert() {
      const weapon = new MomentumWeapon();
      const scene = makeScene();
      const a = makeShooter({ id: 1, type: 'player', pos: [0, 1, 0], dir: [1, 0, 0] });
      const b = makeShooter({ id: 2, type: 'player', pos: [0, 1, 2], dir: [1, 0, 0] });
      const target = makeTarget({ id: 3, type: 'fairy', pos: [8, 1, 0] });
      const target2 = makeTarget({ id: 4, type: 'fairy', pos: [8, 1, 2] });
      weapon.update([a, b, target, target2], 1 / 60, scene, makeArena(), null, null);
      expect(weapon.collectHitscanShots()).toHaveLength(2);
    } },
    { name: 'player left-vs-right body hits create opposite reactions', custom() {
      const combat = new CombatSystem();
      const left = makeTarget({ id: 2, type: 'fairy', pos: [0, 0, 0] });
      const right = makeTarget({ id: 3, type: 'fairy', pos: [0, 0, 0] });
      combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(-0.42, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: left, sideSign: 1 }, [left]);
      combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(0.42, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: right, sideSign: 1 }, [right]);
      expect(left.velocity.x).toBeGreaterThan(0);
      expect(right.velocity.x).toBeLessThan(0);
    } },
    { name: 'bot hit gives readable velocity feedback', shooterType: 'bot', targets: [makeTarget({ id: 2, type: 'fairy', pos: [8, 1, 0] })], assert(shots, results, targets) { expect(shots).toHaveLength(1); expect(results[0].hits[0].entity).toBe(targets[0]); expect(targets[0].velocity.length()).toBeGreaterThan(0); } },
    { name: 'bot ignores dead blocker in full flow', shooterType: 'bot', targets: [makeTarget({ id: 2, type: 'fairy', pos: [5, 1, 0], dead: true }), makeTarget({ id: 3, type: 'fairy', pos: [8, 1, 0] })], assert(shots, results, targets) { expect(shots[0].hitEntity).toBe(targets[1]); expect(results[0].hits[0].entity).toBe(targets[1]); } },
    { name: 'bot ignores cloud-tail blocker in full flow', shooterType: 'bot', targets: [makeTarget({ id: 2, type: 'fairy', pos: [5, 1, 0], state: 'cloud-tail' }), makeTarget({ id: 3, type: 'fairy', pos: [8, 1, 0] })], assert(shots, results, targets) { expect(shots[0].hitEntity).toBe(targets[1]); expect(results[0].hits[0].entity).toBe(targets[1]); } },
    { name: 'bot ignores respawning blocker in full flow', shooterType: 'bot', targets: [makeTarget({ id: 2, type: 'fairy', pos: [5, 1, 0], state: 'respawning' }), makeTarget({ id: 3, type: 'fairy', pos: [8, 1, 0] })], assert(shots) { expect(shots[0].hitEntity?.id).toBe(3); } },
    { name: 'bot ignores inactive blocker in full flow', shooterType: 'bot', targets: [makeTarget({ id: 2, type: 'fairy', pos: [5, 1, 0], state: 'inactive' }), makeTarget({ id: 3, type: 'fairy', pos: [8, 1, 0] })], assert(shots) { expect(shots[0].hitEntity?.id).toBe(3); } },
    { name: 'bot obstacle block yields no combat hit', shooterType: 'bot', targets: [makeTarget({ id: 2, type: 'fairy', pos: [8, 1, 0] })], arena: lowArena, assert(shots) { expect(shots).toHaveLength(0); } },
    { name: 'bot raised-lobe block yields no combat hit', shooterType: 'bot', pos: [0, 4.2, 0], targets: [makeTarget({ id: 2, type: 'fairy', pos: [8, 4.2, 0] })], arena: raisedArena, assert(shots) { expect(shots).toHaveLength(0); } },
    { name: 'bot cloud-only shot damages the cloud', shooterType: 'bot', cloud: makeCloud({ pos: [8, 1, 0] }), assert(shots, results, targets, cloud) { expect(shots[0].hitCloud).toBe(true); expect(results[0].hitCloud).toBe(true); expect(cloud.health).toBeLessThan(100); } },
    { name: 'two simultaneous bot shots can resolve in one batch', simultaneous: true, shooterType: 'bot', assert() {
      const weapon = new MomentumWeapon();
      const scene = makeScene();
      const a = makeShooter({ id: 1, type: 'bot', pos: [0, 1, 0], dir: [1, 0, 0] });
      const b = makeShooter({ id: 2, type: 'bot', pos: [0, 1, 2], dir: [1, 0, 0] });
      const target = makeTarget({ id: 3, type: 'fairy', pos: [8, 1, 0] });
      const target2 = makeTarget({ id: 4, type: 'fairy', pos: [8, 1, 2] });
      a.targetEntity = target;
      b.targetEntity = target2;
      weapon.update([a, b, target, target2], 1 / 60, scene, makeArena(), null, null);
      expect(weapon.collectHitscanShots()).toHaveLength(2);
    } },
    { name: 'bot left-vs-right body hits create opposite reactions', custom() {
      const combat = new CombatSystem();
      const left = makeTarget({ id: 2, type: 'fairy', pos: [0, 0, 0] });
      const right = makeTarget({ id: 3, type: 'fairy', pos: [0, 0, 0] });
      combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(-0.42, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: left, sideSign: 1 }, [left]);
      combat.processLaserHit({ power: 1, distance: 4, endPoint: new THREE.Vector3(0.42, 0, 0), direction: new THREE.Vector3(1, 0, 0), hitEntity: right, sideSign: 1 }, [right]);
      expect(left.velocity.x).toBeGreaterThan(0);
      expect(right.velocity.x).toBeLessThan(0);
    } },
  ];

  cases.forEach((testCase, index) => {
    it(`Integration ${String(index + 81).padStart(2, '0')}: ${testCase.name}`, () => {
      if (typeof testCase.custom === 'function') {
        testCase.custom();
        return;
      }
      if (testCase.simultaneous) {
        testCase.assert();
        return;
      }

      const targets = testCase.targets ?? [];
      const cloud = testCase.cloud ?? null;
      const { shots, results } = runFullLaserFlow({
        shooterType: testCase.shooterType,
        targets,
        cloud,
        arena: testCase.arena ?? makeArena(),
        pos: testCase.pos ?? [0, 1, 0],
      });
      testCase.assert(shots, results, targets, cloud);
    });
  });
});