import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { MomentumWeapon, getRocketSpawnPosition, getPlayerShotDirection, getPlayerVisualOrigin } from '../src/systems/MomentumWeapon.js';
import { buildFollowCameraPose, FOLLOW_CAMERA_OFFSET } from '../src/core/Renderer.js';
import { Rocket } from '../src/entities/Rocket.js';
import { FAIRY_AIM_COLLISION_RADIUS } from '../src/constants.js';
import { getArenaMaxRadiusAtHeight } from '../src/core/Physics.js';

describe('MomentumWeapon ricochets', () => {
  it('fires four plasma shots across a single burst', () => {
    const weapon = new MomentumWeapon();
    const scene = { add() {}, remove() {} };
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() { return []; },
    };
    const shooter = {
      id: 1,
      type: 'player',
      isDead: false,
      intentToFire: true,
      gameState: 'active',
      position: new THREE.Vector3(0, 1.2, 0),
      mesh: { userData: {} },
      color: 0xff5f9f,
      canFire: vi.fn()
        .mockReturnValueOnce(true)
        .mockReturnValue(false),
      onFire: vi.fn(),
      getAimDirection() { return new THREE.Vector3(0, 0, -1); },
    };
    const perfNow = vi.spyOn(performance, 'now');

    perfNow.mockReturnValueOnce(1000);
    const shotsA = weapon.update([shooter], 1 / 60, scene, arena, null, null);
    perfNow.mockReturnValueOnce(1055);
    const shotsB = weapon.update([shooter], 1 / 60, scene, arena, null, null);
    perfNow.mockReturnValueOnce(1110);
    const shotsC = weapon.update([shooter], 1 / 60, scene, arena, null, null);
    perfNow.mockReturnValueOnce(1165);
    const shotsD = weapon.update([shooter], 1 / 60, scene, arena, null, null);

    expect(shotsA).toHaveLength(1);
    expect(shotsB).toHaveLength(1);
    expect(shotsC).toHaveLength(1);
    expect(shotsD).toHaveLength(1);
    expect(shotsA[0].burstIndex).toBe(0);
    expect(shotsD[0].burstIndex).toBe(3);
    expect(shooter.onFire).toHaveBeenCalledTimes(1);

    perfNow.mockRestore();
  });

  it('bounces a rocket off the arena wall and arms the fuse instead of exploding immediately', () => {
    const weapon = new MomentumWeapon();
    const wallX = getArenaMaxRadiusAtHeight(5, 0.12) - 0.05;
    const rocket = new Rocket(null, new THREE.Vector3(wallX, 5, 0), new THREE.Vector3(1, 0, 0), 1);
    const scene = { add() {}, remove() {} };
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
    };

    weapon.rockets.push(rocket);
    weapon.update([], 1 / 60, scene, arena);

    expect(rocket.hasExploded).toBe(false);
    expect(rocket.bounceCount).toBeGreaterThan(0);
    expect(rocket.fuseTimeRemaining).not.toBeNull();
    expect(rocket.velocity.x).toBeLessThan(0);
  });

  it('damps tangential speed after a wall ricochet to avoid water-skip sliding', () => {
    const weapon = new MomentumWeapon();
    const wallX = getArenaMaxRadiusAtHeight(5, 0.12) - 0.05;
    const rocket = new Rocket(null, new THREE.Vector3(wallX, 5, 0), new THREE.Vector3(1, 0, 0.7), 1);
    const scene = { add() {}, remove() {} };
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
    };

    weapon.rockets.push(rocket);
    weapon.update([], 1 / 60, scene, arena);

    expect(Math.abs(rocket.velocity.z)).toBeLessThan(rocket.velocity.length() * 0.8);
    expect(rocket.bounceGrace).toBeGreaterThan(0);
  });

  it('spawns rockets from the launcher barrel when available', () => {
    const barrel = new THREE.Object3D();
    barrel.position.set(2, 3, 4);
    barrel.updateMatrixWorld(true);
    const fairy = {
      position: new THREE.Vector3(0, 0, 0),
      mesh: { userData: { launcherBarrel: barrel } },
    };

    const spawn = getRocketSpawnPosition(fairy, new THREE.Vector3(0, 0, 1));

    expect(spawn.x).toBeCloseTo(2, 5);
    expect(spawn.y).toBeCloseTo(3, 5);
    expect(spawn.z).toBeGreaterThan(4);
  });

  it('aims player shots at the bot under the camera crosshair to avoid third-person parallax misses', () => {
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
    const targetPoint = new THREE.Vector3(0, 1.2, 0);
    camera.position.set(2.2, 2.6, 6.5);
    camera.lookAt(targetPoint);
    camera.updateMatrixWorld(true);

    const origin = new THREE.Vector3(1.7, 1.1, 1.2);
    const fallbackDirection = new THREE.Vector3();
    camera.getWorldDirection(fallbackDirection);
    const targetBot = {
      isDead: false,
      type: 'bot',
      gameState: 'active',
      position: targetPoint.clone(),
      radius: 0.6,
    };
    const dir = getPlayerShotDirection(origin, camera, fallbackDirection, [targetBot], null, null, 20);
    const fallbackClosestPoint = origin.clone().addScaledVector(
      fallbackDirection,
      targetPoint.clone().sub(origin).dot(fallbackDirection),
    );
    const fallbackDistance = fallbackClosestPoint.distanceTo(targetPoint);

    const closestPoint = origin.clone().addScaledVector(dir, targetPoint.clone().sub(origin).dot(dir));
    expect(fallbackDistance).toBeGreaterThan(targetBot.radius * 1.6);
    expect(closestPoint.distanceTo(targetPoint)).toBeLessThan(targetBot.radius * 1.6);
  });

  it('keeps the default follow camera aligned with a target straight ahead of the fairy', () => {
    const fairy = {
      position: new THREE.Vector3(0, 1.2, 0),
      velocity: new THREE.Vector3(),
      getLookDirection(out) {
        return out.set(0, 0, 1);
      },
    };
    const pose = buildFollowCameraPose(fairy, new THREE.Vector3(FOLLOW_CAMERA_OFFSET.x, FOLLOW_CAMERA_OFFSET.y, FOLLOW_CAMERA_OFFSET.z));
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
    camera.position.copy(pose.desiredPos);
    camera.lookAt(pose.lookAt);
    camera.updateMatrixWorld(true);

    const origin = new THREE.Vector3(0, 1.2, 1.0);
    const targetBot = {
      isDead: false,
      type: 'bot',
      gameState: 'active',
      position: new THREE.Vector3(0, 2.3, 14),
      radius: 0.6,
    };

    const dir = getPlayerShotDirection(origin, camera, new THREE.Vector3(0, 0, 1), [targetBot], null, null, 50);
    const closestPoint = origin.clone().addScaledVector(dir, targetBot.position.clone().sub(origin).dot(dir));

    expect(closestPoint.distanceTo(targetBot.position)).toBeLessThan(targetBot.radius * 0.3);
  });

  it('prefers the first actual ray hit over a nearer off-axis target center for player shots', () => {
    const weapon = new MomentumWeapon();
    const scene = { add() {}, remove() {} };
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
    camera.position.set(0, 1.5, 6);
    camera.lookAt(new THREE.Vector3(0, 1.5, -10));
    camera.updateMatrixWorld(true);

    const shooter = {
      id: 1,
      type: 'player',
      isDead: false,
      intentToFire: true,
      gameState: 'active',
      position: new THREE.Vector3(0, 1.2, 0),
      mesh: { userData: {} },
      canFire() { return true; },
      onFire() {},
      getAimDirection() { return new THREE.Vector3(0, 0, -1); },
      color: 0xff5f9f,
    };
    const offAxisNearTarget = {
      id: 2,
      type: 'bot',
      isDead: false,
      gameState: 'active',
      radius: 0.45,
      position: new THREE.Vector3(1.25, 1.5, -4.2),
      previousPosition: new THREE.Vector3(1.25, 1.5, -4.2),
      canFire() { return false; },
    };
    const onAxisFarTarget = {
      id: 3,
      type: 'bot',
      isDead: false,
      gameState: 'active',
      radius: 0.45,
      position: new THREE.Vector3(0, 1.5, -9),
      previousPosition: new THREE.Vector3(0, 1.5, -9),
      canFire() { return false; },
    };
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() { return []; },
    };

    weapon.update([shooter, offAxisNearTarget, onAxisFarTarget], 1 / 60, scene, arena, null, camera);

    const hits = weapon.collectHitscanShots();
    expect(hits).toHaveLength(1);
    expect(hits[0].hitEntity).toBe(onAxisFarTarget);
    expect(hits[0].endPoint.distanceTo(onAxisFarTarget.position)).toBeLessThan(onAxisFarTarget.radius * 1.6);
  });

  it('uses the fairy aim collision radius instead of the smaller physics radius for player hitscan', () => {
    const weapon = new MomentumWeapon();
    const scene = { add() {}, remove() {} };
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
    camera.position.set(0, 1.5, 6);
    camera.lookAt(new THREE.Vector3(0, 1.5, -10));
    camera.updateMatrixWorld(true);

    const shooter = {
      id: 1,
      type: 'player',
      isDead: false,
      intentToFire: true,
      gameState: 'active',
      position: new THREE.Vector3(0, 1.2, 0),
      mesh: { userData: {} },
      canFire() { return true; },
      onFire() {},
      getAimDirection() { return new THREE.Vector3(0, 0, -1); },
      color: 0xff5f9f,
    };
    const target = {
      id: 2,
      type: 'bot',
      isDead: false,
      gameState: 'active',
      radius: 0.42,
      aimCollisionRadius: 0.78,
      position: new THREE.Vector3(0.73, 1.5, -10),
      previousPosition: new THREE.Vector3(0.73, 1.5, -10),
      canFire() { return false; },
    };
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() { return []; },
    };

    weapon.update([shooter, target], 1 / 60, scene, arena, null, camera);

    const hits = weapon.collectHitscanShots();
    expect(hits).toHaveLength(1);
    expect(hits[0].hitEntity).toBe(target);
  });

  it('counts a wing-graze hit for default fairy aim radius instead of requiring a center-body shot', () => {
    const weapon = new MomentumWeapon();
    const scene = { add() {}, remove() {} };
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
    camera.position.set(0, 1.5, 6);
    camera.lookAt(new THREE.Vector3(0, 1.5, -10));
    camera.updateMatrixWorld(true);

    const shooter = {
      id: 1,
      type: 'player',
      isDead: false,
      intentToFire: true,
      gameState: 'active',
      position: new THREE.Vector3(0, 1.2, 0),
      mesh: { userData: {} },
      canFire() { return true; },
      onFire() {},
      getAimDirection() { return new THREE.Vector3(0, 0, -1); },
      color: 0xff5f9f,
    };
    const target = {
      id: 2,
      type: 'bot',
      isDead: false,
      gameState: 'active',
      radius: 0.42,
      aimCollisionRadius: FAIRY_AIM_COLLISION_RADIUS,
      position: new THREE.Vector3(0.87, 1.5, -10),
      previousPosition: new THREE.Vector3(0.87, 1.5, -10),
      canFire() { return false; },
    };
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() { return []; },
    };

    weapon.update([shooter, target], 1 / 60, scene, arena, null, camera);

    const hits = weapon.collectHitscanShots();
    expect(hits).toHaveLength(1);
    expect(hits[0].hitEntity).toBe(target);
  });

  it('keeps player hitscan on a target that crosses the sightline laterally within the frame', () => {
    const weapon = new MomentumWeapon();
    const scene = { add() {}, remove() {} };
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
    camera.position.set(0, 1.5, 6);
    camera.lookAt(new THREE.Vector3(0, 1.5, -10));
    camera.updateMatrixWorld(true);

    const shooter = {
      id: 1,
      type: 'player',
      isDead: false,
      intentToFire: true,
      gameState: 'active',
      position: new THREE.Vector3(0, 1.2, 0),
      mesh: { userData: {} },
      canFire() { return true; },
      onFire() {},
      getAimDirection() { return new THREE.Vector3(0, 0, -1); },
      color: 0xff5f9f,
    };
    const target = {
      id: 2,
      type: 'bot',
      isDead: false,
      gameState: 'active',
      radius: 0.45,
      position: new THREE.Vector3(0.95, 1.5, -9),
      previousPosition: new THREE.Vector3(-0.95, 1.5, -9),
      canFire() { return false; },
    };
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() { return []; },
    };

    weapon.update([shooter, target], 1 / 60, scene, arena, null, camera);

    const hits = weapon.collectHitscanShots();
    expect(hits).toHaveLength(1);
    expect(hits[0].hitEntity).toBe(target);
  });

  it('registers a point-blank hitscan hit when the shot starts inside the target aim volume', () => {
    const weapon = new MomentumWeapon();
    const scene = { add() {}, remove() {} };
    const shooter = {
      id: 1,
      type: 'bot',
      isDead: false,
      intentToFire: true,
      gameState: 'active',
      position: new THREE.Vector3(0, 1, 0),
      mesh: { userData: {} },
      targetEntity: null,
      canFire() { return true; },
      onFire() {},
      getAimDirection() { return new THREE.Vector3(1, 0, 0); },
      color: 0xff5f9f,
    };
    const target = {
      id: 2,
      type: 'player',
      isDead: false,
      gameState: 'active',
      radius: 0.42,
      aimCollisionRadius: 0.7,
      position: new THREE.Vector3(1.2, 1, 0),
      previousPosition: new THREE.Vector3(1.2, 1, 0),
      canFire() { return false; },
    };
    shooter.targetEntity = target;
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() { return []; },
    };

    weapon.update([shooter, target], 1 / 60, scene, arena, null, null);

    const hits = weapon.collectHitscanShots();
    expect(hits).toHaveLength(1);
    expect(hits[0].hitEntity).toBe(target);
    expect(hits[0].distance).toBe(0);
  });

  it('adds a small close-range forgiveness bonus so air shove shots still connect', () => {
    const weapon = new MomentumWeapon();
    const scene = { add() {}, remove() {} };
    const shooter = {
      id: 1,
      type: 'bot',
      isDead: false,
      intentToFire: true,
      gameState: 'active',
      position: new THREE.Vector3(0, 1, 0),
      mesh: { userData: {} },
      targetEntity: null,
      canFire() { return true; },
      onFire() {},
      getAimDirection() { return new THREE.Vector3(1, 0, 0); },
      color: 0xff5f9f,
    };
    const target = {
      id: 2,
      type: 'player',
      isDead: false,
      gameState: 'active',
      radius: 0.42,
      aimCollisionRadius: 0.78,
      position: new THREE.Vector3(1.95, 1, 0.86),
      previousPosition: new THREE.Vector3(1.95, 1, 0.86),
      canFire() { return false; },
    };
    shooter.targetEntity = target;
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() { return []; },
    };

    weapon.update([shooter, target], 1 / 60, scene, arena, null, null);

    const hits = weapon.collectHitscanShots();
    expect(hits).toHaveLength(1);
    expect(hits[0].hitEntity).toBe(target);
  });

  it('uses the refreshed follow pose after a sharp turn instead of the previous camera heading', () => {
    const fairy = {
      position: new THREE.Vector3(0, 1.2, 0),
      velocity: new THREE.Vector3(5.5, 0.1, 0.2),
      getLookDirection(out) {
        return out.set(1, 0.02, 0).normalize();
      },
    };
    const origin = new THREE.Vector3(1.0, 1.22, 0);
    const fallbackDirection = fairy.getLookDirection(new THREE.Vector3());

    const staleCamera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
    staleCamera.position.set(0.88, 3.08, -3.2);
    staleCamera.lookAt(new THREE.Vector3(0, 2.22, 12));
    staleCamera.updateMatrixWorld(true);

    const freshPose = buildFollowCameraPose(fairy, new THREE.Vector3(FOLLOW_CAMERA_OFFSET.x, FOLLOW_CAMERA_OFFSET.y, FOLLOW_CAMERA_OFFSET.z));
    const freshCamera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
    freshCamera.position.copy(freshPose.desiredPos);
    freshCamera.lookAt(freshPose.lookAt);
    freshCamera.updateMatrixWorld(true);

    const freshForward = new THREE.Vector3();
    freshCamera.getWorldDirection(freshForward);
    const targetBot = {
      isDead: false,
      type: 'bot',
      gameState: 'active',
      position: freshCamera.position.clone().addScaledVector(freshForward, 16),
      radius: 0.6,
    };

    const staleDir = getPlayerShotDirection(origin, staleCamera, fallbackDirection, [targetBot], null, null, 50);
    const freshDir = getPlayerShotDirection(origin, freshCamera, fallbackDirection, [targetBot], null, null, 50);
    const staleClosestPoint = origin.clone().addScaledVector(staleDir, targetBot.position.clone().sub(origin).dot(staleDir));
    const freshClosestPoint = origin.clone().addScaledVector(freshDir, targetBot.position.clone().sub(origin).dot(freshDir));

    expect(staleClosestPoint.distanceTo(targetBot.position)).toBeGreaterThan(targetBot.radius * 1.2);
    expect(freshClosestPoint.distanceTo(targetBot.position)).toBeLessThan(targetBot.radius * 0.35);
  });

  it('starts the visible player plasma slug near the fairy shoulder instead of camera space', () => {
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
    camera.position.set(1.2, 2.0, 5.8);
    camera.lookAt(new THREE.Vector3(0, 1.6, 0));
    camera.updateMatrixWorld(true);

    const fairy = {
      type: 'player',
      position: new THREE.Vector3(0, 1.2, 1.4),
      mesh: { userData: {} },
    };
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    const visualOrigin = getPlayerVisualOrigin(fairy, camera, direction);

    expect(visualOrigin.distanceTo(fairy.position)).toBeGreaterThan(0.6);
    expect(visualOrigin.distanceTo(fairy.position)).toBeLessThan(1.8);
    expect(visualOrigin.z).toBeLessThan(fairy.position.z);
  });

  it('detects a fast target crossing a plasma bolt between frames', () => {
    const weapon = new MomentumWeapon();
    const scene = { add() {}, remove() {} };
    const owner = { type: 'player' };
    const boltMesh = { position: new THREE.Vector3(), traverse() {} };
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
      mesh: boltMesh,
    });

    const target = {
      isDead: false,
      type: 'fairy',
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(0, 3, 0),
      previousPosition: new THREE.Vector3(0, -3, 0),
    };

    weapon._updatePlasmaBolts(1 / 60, [target], null, scene);

    const resolved = weapon.collectResolvedShots();
    expect(resolved).toHaveLength(1);
    expect(resolved[0].hitEntity).toBe(target);
  });

  it('detects a fast target crossing a rocket between frames', () => {
    const weapon = new MomentumWeapon();
    const rocket = new Rocket(null, new THREE.Vector3(-3, 0, 0), new THREE.Vector3(1, 0, 0), 1);
    rocket.previousPosition = new THREE.Vector3(-3, 0, 0);
    rocket.position.set(3, 0, 0);
    weapon.rockets.push(rocket);

    const target = {
      isDead: false,
      type: 'fairy',
      radius: 0.42,
      position: new THREE.Vector3(0, 3, 0),
      previousPosition: new THREE.Vector3(0, -3, 0),
    };

    const exploded = weapon.checkHits([target]);

    expect(exploded).toContain(rocket);
    expect(rocket.hasExploded).toBe(true);
  });

  it('stops a plasma shot on static decor before it reaches a target behind it', () => {
    const weapon = new MomentumWeapon();
    const scene = { add() {}, remove() {} };
    const shooter = {
      id: 1,
      type: 'player',
      isDead: false,
      intentToFire: true,
      position: new THREE.Vector3(0, 1, 0),
      mesh: { userData: {} },
      canFire() { return true; },
      onFire() {},
      getAimDirection() { return new THREE.Vector3(1, 0, 0); },
    };
    const target = {
      id: 2,
      type: 'bot',
      isDead: false,
      intentToFire: false,
      gameState: 'active',
      radius: 0.5,
      position: new THREE.Vector3(8, 1, 0),
      previousPosition: new THREE.Vector3(8, 1, 0),
      canFire() { return false; },
    };
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() {
        return [{
          position: new THREE.Vector3(3.2, 1, 0),
          userData: { isObstacle: true, radius: 0.8, top: 3 },
        }];
      },
    };

    weapon.update([shooter, target], 1 / 60, scene, arena, null, null);

    const shots = weapon.collectHitscanShots();
    expect(shots).toHaveLength(0);
  });

  it('stops a plasma shot on a raised cluster lobe above the obstacle trunk', () => {
    const weapon = new MomentumWeapon();
    const scene = { add() {}, remove() {} };
    const shooter = {
      id: 1,
      type: 'player',
      isDead: false,
      intentToFire: true,
      position: new THREE.Vector3(0, 4.2, 0),
      mesh: { userData: {} },
      canFire() { return true; },
      onFire() {},
      getAimDirection() { return new THREE.Vector3(1, 0, 0); },
    };
    const target = {
      id: 2,
      type: 'bot',
      isDead: false,
      intentToFire: false,
      gameState: 'active',
      radius: 0.5,
      position: new THREE.Vector3(8, 4.2, 0),
      previousPosition: new THREE.Vector3(8, 4.2, 0),
      canFire() { return false; },
    };
    const arena = {
      group: { children: [] },
      flowers: { getFlowers() { return []; } },
      getStaticObstacles() {
        return [{
          position: new THREE.Vector3(3.2, 0, 0),
          rotation: { y: 0 },
          userData: {
            isObstacle: true,
            radius: 0.32,
            collisionTop: 2.2,
            collisionNodes: [{ offsetX: 0.15, offsetZ: 0, radius: 0.95, top: 5.0 }],
          },
        }];
      },
    };

    weapon.update([shooter, target], 1 / 60, scene, arena, null, null);

    const shots = weapon.collectHitscanShots();
    expect(shots).toHaveLength(0);
  });
});