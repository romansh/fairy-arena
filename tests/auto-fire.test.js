import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MomentumWeapon } from '../src/systems/MomentumWeapon.js';
import { AUTO_FIRE_BURST_COOLDOWN } from '../src/constants.js';

const scene = { add() {}, remove() {} };

function createArena(obstacles = []) {
  return {
    group: { children: [] },
    flowers: { getFlowers() { return []; } },
    getStaticObstacles() { return obstacles; },
  };
}

// Camera 6 units behind the player, both looking down -Z.
function createCamera() {
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.08, 200);
  camera.position.set(0, 5, 6);
  camera.lookAt(0, 5, -10);
  camera.updateMatrixWorld(true);
  return camera;
}

function createPlayer(overrides = {}) {
  return {
    id: 1,
    type: 'player',
    teamId: 0,
    isDead: false,
    intentToFire: false,
    autoFire: true,
    gameState: 'active',
    lastFireTime: 0,
    position: new THREE.Vector3(0, 5, 0),
    mesh: { userData: {} },
    color: 0xff5f9f,
    canFire() { return true; },
    onFire() { this.lastFireTime = performance.now(); },
    getAimDirection() { return new THREE.Vector3(0, 0, -1); },
    ...overrides,
  };
}

function createBot(id, position, overrides = {}) {
  return {
    id,
    type: 'bot',
    teamId: 1,
    isDead: false,
    gameState: 'active',
    radius: 0.5,
    position: position.clone(),
    previousPosition: position.clone(),
    canFire() { return false; },
    ...overrides,
  };
}

describe('player auto-fire', () => {
  let perfNow = null;

  afterEach(() => {
    perfNow?.mockRestore();
    perfNow = null;
  });

  function at(ms) {
    perfNow ??= vi.spyOn(performance, 'now');
    perfNow.mockReturnValue(ms);
  }

  it('shoots an enemy that is in frame without a click, aiming at it rather than at the screen centre', () => {
    const weapon = new MomentumWeapon();
    const player = createPlayer();
    const enemy = createBot(2, new THREE.Vector3(6, 7, -14));

    at(1000);
    const shots = weapon.update([player, enemy], 1 / 60, scene, createArena(), null, createCamera());

    expect(shots).toHaveLength(1);
    expect(shots[0].hitEntity).toBe(enemy);
    expect(shots[0].direction.x).toBeGreaterThan(0.3);
    expect(weapon.getAutoFireTarget()).toBe(enemy);
    expect(weapon.collectHitscanShots()).toHaveLength(1);
  });

  it('holds fire while every enemy is outside the frame', () => {
    const weapon = new MomentumWeapon();
    const player = createPlayer();
    const behindCamera = createBot(2, new THREE.Vector3(0, 5, 20));
    const farToTheSide = createBot(3, new THREE.Vector3(40, 5, -6));

    at(1000);
    const shots = weapon.update([player, behindCamera, farToTheSide], 1 / 60, scene, createArena(), null, createCamera());

    expect(shots).toHaveLength(0);
    expect(weapon.getAutoFireTarget()).toBeNull();
  });

  it('ignores teammates, protected enemies and enemies that are out of play', () => {
    const weapon = new MomentumWeapon();
    const player = createPlayer();
    const ally = createBot(2, new THREE.Vector3(-3, 5, -12), { teamId: 0 });
    const protectedEnemy = createBot(3, new THREE.Vector3(3, 5, -12), { isInvulnerable: true });
    const captured = createBot(4, new THREE.Vector3(0, 8, -12), { gameState: 'captured' });

    at(1000);
    const shots = weapon.update([player, ally, protectedEnemy, captured], 1 / 60, scene, createArena(), null, createCamera());

    expect(shots).toHaveLength(0);
    expect(weapon.getAutoFireTarget()).toBeNull();
  });

  it('uses the enemy filter it was given', () => {
    const weapon = new MomentumWeapon();
    weapon.setAutoFireFilter((entity) => entity.id === 3);
    const player = createPlayer();
    const centred = createBot(2, new THREE.Vector3(0, 5, -12));
    const offCentre = createBot(3, new THREE.Vector3(5, 5, -12));

    at(1000);
    const shots = weapon.update([player, centred, offCentre], 1 / 60, scene, createArena(), null, createCamera());

    expect(shots).toHaveLength(1);
    expect(weapon.getAutoFireTarget()).toBe(offCentre);
  });

  it('prefers the enemy nearest the screen centre', () => {
    const weapon = new MomentumWeapon();
    const player = createPlayer();
    const edge = createBot(2, new THREE.Vector3(9, 5, -12));
    const centre = createBot(3, new THREE.Vector3(1, 5.5, -20));

    at(1000);
    weapon.update([player, edge, centre], 1 / 60, scene, createArena(), null, createCamera());

    expect(weapon.getAutoFireTarget()).toBe(centre);
  });

  it('does not lock on an enemy hidden behind decor and takes a visible one instead', () => {
    const weapon = new MomentumWeapon();
    const player = createPlayer();
    const hidden = createBot(2, new THREE.Vector3(0, 5, -12));
    const visible = createBot(3, new THREE.Vector3(7, 5, -12));
    const arena = createArena([{
      position: new THREE.Vector3(0, 5, -6),
      userData: { isObstacle: true, radius: 1.2, top: 12 },
    }]);

    at(1000);
    const shots = weapon.update([player, hidden, visible], 1 / 60, scene, arena, null, createCamera());

    expect(weapon.getAutoFireTarget()).toBe(visible);
    expect(shots[0].hitEntity).toBe(visible);
  });

  it('shoots through a teammate and hits the enemy behind', () => {
    const weapon = new MomentumWeapon();
    const player = createPlayer();
    const ally = createBot(2, new THREE.Vector3(0, 5, -6), { teamId: 0 });
    const enemy = createBot(3, new THREE.Vector3(0, 5, -12));

    at(1000);
    const shots = weapon.update([player, ally, enemy], 1 / 60, scene, createArena(), null, createCamera());

    expect(weapon.getAutoFireTarget()).toBe(enemy);
    expect(shots).toHaveLength(1);
    expect(shots[0].hitEntity).toBe(enemy);
  });

  it('paces bursts with the auto-fire cooldown, and a click cannot shorten it', () => {
    const weapon = new MomentumWeapon();
    const player = createPlayer();
    const enemy = createBot(2, new THREE.Vector3(2, 5, -12));
    const fairies = [player, enemy];
    const arena = createArena();
    const camera = createCamera();
    let fired = 0;

    for (let ms = 1000; ms < 1000 + AUTO_FIRE_BURST_COOLDOWN; ms += 16) {
      at(ms);
      player.intentToFire = true; // clicking on every frame
      fired += weapon.update(fairies, 1 / 60, scene, arena, null, camera).length;
    }
    expect(fired).toBe(4); // exactly one four-shot burst inside the cooldown

    at(1000 + AUTO_FIRE_BURST_COOLDOWN + 1);
    player.intentToFire = false;
    expect(weapon.update(fairies, 1 / 60, scene, arena, null, camera)).toHaveLength(1);
  });

  it('a click still fires along the crosshair when nobody is in frame', () => {
    const weapon = new MomentumWeapon();
    const player = createPlayer({ intentToFire: true });

    at(1000);
    const shots = weapon.update([player], 1 / 60, scene, createArena(), null, createCamera());

    expect(shots).toHaveLength(1);
    expect(shots[0].hitEntity).toBeNull();
    expect(shots[0].direction.z).toBeLessThan(-0.9);
  });

  it('stays off for a fairy that has not opted in', () => {
    const weapon = new MomentumWeapon();
    const player = createPlayer({ autoFire: false });
    const enemy = createBot(2, new THREE.Vector3(0, 5, -12));

    at(1000);
    const shots = weapon.update([player, enemy], 1 / 60, scene, createArena(), null, createCamera());

    expect(shots).toHaveLength(0);
    expect(weapon.getAutoFireTarget()).toBeNull();
  });
});

describe('player auto-fire bursts', () => {
  function runBurst({ clicked }) {
    const perfNow = vi.spyOn(performance, 'now');
    const weapon = new MomentumWeapon();
    const player = createPlayer({ intentToFire: clicked });
    const enemy = createBot(2, new THREE.Vector3(0, 5, -40));
    const fairies = [player, enemy];
    const camera = createCamera();
    const arena = createArena();

    perfNow.mockReturnValue(1000);
    const first = weapon.update(fairies, 1 / 60, scene, arena, null, camera);
    // The hit throws the enemy out of weapon range before the next shot of the burst.
    enemy.previousPosition.copy(enemy.position);
    enemy.position.set(0, 5, -70);
    player.intentToFire = false;
    let later = 0;
    for (let ms = 1060; ms <= 1240; ms += 60) {
      perfNow.mockReturnValue(ms);
      later += weapon.update(fairies, 1 / 60, scene, arena, null, camera).length;
    }
    perfNow.mockRestore();
    return { first, later };
  }

  it('stops an automatic burst once the enemy is knocked out of reach', () => {
    const { first, later } = runBurst({ clicked: false });
    expect(first).toHaveLength(1);
    expect(first[0].hitEntity).not.toBeNull();
    expect(later).toBe(0);
  });

  it('still fires all four shots of a clicked burst', () => {
    const { first, later } = runBurst({ clicked: true });
    expect(first).toHaveLength(1);
    expect(later).toBe(3);
  });
});
