import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { CloudMonster } from '../src/entities/CloudMonster.js';
import { Fairy } from '../src/entities/Fairy.js';
import { CombatSystem } from '../src/systems/CombatSystem.js';
import { ARENA_HEIGHT } from '../src/constants.js';
import { createCloudMesh } from '../src/utils/ProceduralModels.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CloudMonster targeting', () => {
  it('builds head and segment cloud meshes with runtime animation handles', () => {
    const head = createCloudMesh(1.8, true);
    const segment = createCloudMesh(1.2, false);

    expect(head.getObjectByName('lightning')).toBeTruthy();
    expect(head.getObjectByName('cloudFacePivot')).toBeTruthy();
    expect(head.userData.pupils?.length).toBe(2);
    expect(head.userData.puffs?.length).toBeGreaterThan(6);
    expect(head.userData.puffs?.[0]?.userData?.baseScaleX).toBeGreaterThan(0);
    expect(segment.getObjectByName('lightning')).toBeFalsy();
    expect(segment.userData.puffs?.length).toBeGreaterThan(3);
  });

  it('keeps the cloud face anchored while pupils track the nearest target', () => {
    // The cloud's swirl/wave steering reads performance.now(); with a free-running clock
    // this test failed for most clock values late in a long run. Pin it (and the blink RNG).
    vi.spyOn(performance, 'now').mockReturnValue(800);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);

    const nearPlayer = {
      id: 1,
      type: 'player',
      isDead: false,
      isInvulnerable: false,
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(6.2, 10.2, 1.3),
    };
    const farBot = {
      id: 2,
      type: 'bot',
      isDead: false,
      isInvulnerable: false,
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(-12, 10.2, 5),
    };

    const pupilL = cloud.mesh.getObjectByName('cloudPupilL');
    const baseX = pupilL.position.x;

    cloud.update(0.25, nearPlayer, [farBot]);

    expect(Math.abs(cloud._facePivot.rotation.y)).toBeLessThan(0.01);
    expect(Math.abs(cloud._facePivot.rotation.x)).toBeLessThan(0.01);
    expect(Math.abs(pupilL.position.x - baseX)).toBeGreaterThan(0.01);
  });

  it('ignores invulnerable freshly spawned fairies as capture candidates', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);

    const player = {
      id: 1,
      type: 'player',
      isDead: false,
      isInvulnerable: true,
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(0, 10, 0),
    };

    const result = cloud.update(1 / 60, player, []);

    expect(result.consumedPlayer).toBe(false);
  });

  it('does not drift into tree obstacles while chasing a target', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);

    const player = {
      id: 1,
      type: 'player',
      isDead: false,
      isInvulnerable: false,
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(6, 10, 0),
    };

    const greenhouse = {
      group: {
        children: [
          {
            position: new THREE.Vector3(2.2, 0, 0),
            userData: { isObstacle: true, radius: 1.25 },
          },
        ],
      },
    };

    cloud.update(0.5, player, [], greenhouse);

    expect(Math.hypot(cloud.position.x - 2.2, cloud.position.z)).toBeGreaterThanOrEqual(2.9);
  });

  it('avoids fan collision volumes while moving through the arena', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0.4, 10, 0);
    cloud.velocity.set(-2, 0, 0);

    const player = {
      id: 1,
      type: 'player',
      isDead: false,
      isInvulnerable: false,
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(-6, 10, 0),
    };

    const greenhouse = {
      getStaticObstacles() { return []; },
      wind: {
        fans: [
          {
            position: new THREE.Vector3(0, 9.4, 0),
            collisionRadius: 2.6,
            collisionHeight: 1.45,
            directionY: 1,
          },
        ],
      },
    };

    cloud.update(0.5, player, [], greenhouse);

    expect(Math.hypot(cloud.position.x, cloud.position.z)).toBeGreaterThanOrEqual(4.2 - 0.25);
  });

  it('prefers low targets so bottom camping stays dangerous', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);

    const highPlayer = {
      id: 1,
      type: 'player',
      isDead: false,
      isInvulnerable: false,
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(-8, 13.5, 0),
    };

    const lowBot = {
      id: 2,
      type: 'bot',
      name: 'Low',
      isDead: false,
      isInvulnerable: false,
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(8, 2.2, 0),
    };

    cloud.update(0.25, highPlayer, [lowBot]);

    expect(cloud.velocity.x).toBeGreaterThan(0);
  });

  it('commits upward when the target is well above the cloud', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 5.5, 0);
    cloud.velocity.set(0, 0, 0);

    const highPlayer = {
      id: 1,
      type: 'player',
      isDead: false,
      isInvulnerable: false,
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(0.4, 13.5, 0),
    };

    cloud.update(0.25, highPlayer, []);

    expect(cloud.velocity.y).toBeGreaterThan(2.5);
  });

  it('keeps patrol movement below the top lane of the arena', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, ARENA_HEIGHT - 1.5, 0);
    cloud.velocity.set(0, 0, 0);

    cloud.update(0.5, null, []);

    expect(cloud.position.y).toBeLessThanOrEqual(Math.max(15.5, ARENA_HEIGHT - 4.2));
  });

  it('scales patrol altitude upward with taller arenas so the cloud contests upper lanes', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);

    expect(cloud._patrolAltitude).toBeGreaterThanOrEqual(ARENA_HEIGHT * 0.48);
    expect(cloud._maxAltitude).toBeGreaterThanOrEqual(ARENA_HEIGHT - 4.2);
  });

  it('recenters cloud patrol and reset positions to the arena offset', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);

    cloud.setArenaConfig({
      shape: 'cylindrical',
      width: 60,
      depth: 60,
      height: 28,
      visualOffset: { x: 12, y: 3, z: -8 },
      collisionOffset: { x: 12, y: 3, z: -8 },
    });
    cloud.reset([]);

    expect(cloud.position.x).toBeCloseTo(12);
    expect(cloud.position.y).toBeCloseTo(13);
    expect(cloud.position.z).toBeCloseTo(-8);
    expect(cloud._patrolAltitude).toBeGreaterThanOrEqual(3 + 28 * 0.48);
  });

  it('shrinks capture reach when tuning lowers the cloud capture diameter', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    // Half a metre clear of the head's right puff (it reaches 3.38 m out) with its 0.42 radius.
    const target = new THREE.Vector3(4.3, 10, 0);

    cloud.setRuntimeTuning({ cloudCaptureDiameter: 0.8, cloudAggression: 0.1, cloudSpeedPercent: 3 });
    const catchesWithSmallDiameter = cloud._touchesDanger(target, 0.42, 1);

    cloud.setRuntimeTuning({ cloudCaptureDiameter: 6.4, cloudAggression: 0.1, cloudSpeedPercent: 3 });
    const catchesWithLargeDiameter = cloud._touchesDanger(target, 0.42, 1);

    expect(catchesWithSmallDiameter).toBe(false);
    expect(catchesWithLargeDiameter).toBe(true);
  });

  it('catches a fairy by its body, not by the tips of its wings', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    cloud._previousPosition.copy(cloud.position);
    cloud.velocity.set(0, 0, 0);
    cloud.setRuntimeTuning({ cloudCaptureDiameter: 3.2, cloudAggression: 0.68, cloudSpeedPercent: 37 });

    const fairy = new Fairy();
    fairy.isDead = false;
    fairy.isInvulnerable = false;
    fairy.gameState = 'active';
    fairy.facingYaw = 0; // facing +z: the left wing (fairy-space -x) points at the cloud
    const at = (x) => {
      fairy.position.set(x, 10, 0);
      fairy.previousPosition = fairy.position.clone();
    };

    // The near wing (0.39 + 0.5 to the side of the body) already overlaps the right puff
    // (3.38 m out), the body (the skirt, 0.72 across) does not: free.
    at(4.25);
    expect(cloud.touchesEntity(fairy)).toBe(false);
    // The skirt reaches into the puff: caught.
    at(3.95);
    expect(cloud.touchesEntity(fairy)).toBe(true);
  });

  it('is less forgiving on close passes above or below the cloud', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);
    cloud.setRuntimeTuning({ cloudCaptureDiameter: 3.2, cloudAggression: 0.68, cloudSpeedPercent: 37 });

    const fairy = new Fairy();
    fairy.position.set(1.35, 11.95, 0);

    expect(cloud._touchesDanger(fairy.position, fairy.getCloudCaptureRadius(), 1)).toBe(true);
  });

  it('pulls nearby fairies inward instead of letting sharp-angle skims slip away', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);
    cloud.setRuntimeTuning({ cloudCaptureDiameter: 3.2, cloudAggression: 0.68, cloudSpeedPercent: 37 });

    const fairy = new Fairy();
    fairy.position.set(4.6, 10.05, 0);
    fairy.velocity.set(3.2, 0, 0);
    fairy.isDead = false;
    fairy.gameState = 'active';
    const gap = cloud.getCatchGap(fairy);
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(1.38);

    cloud._pullEntityTowardDanger(fairy, 0.2, 1);

    expect(fairy.velocity.x).toBeLessThan(3.2);
    expect(fairy.position.x).toBeLessThan(4.6);
  });

  it('captures very fast fly-bys that cross the cloud between frames', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);
    cloud._previousPosition.copy(cloud.position);
    cloud.setRuntimeTuning({ cloudCaptureDiameter: 3.2, cloudAggression: 0.68, cloudSpeedPercent: 37 });

    const fairy = new Fairy();
    fairy.previousPosition = new THREE.Vector3(-3, 10, 0);
    fairy.position.set(3, 10, 0);

    expect(cloud._touchesDanger(fairy.position, fairy.getCloudCaptureRadius(), 1, fairy.previousPosition)).toBe(true);
  });

  it('captures a fairy that is knocked quickly past the cloud after being shot', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    const combat = new CombatSystem();
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);
    cloud._previousPosition.copy(cloud.position);
    cloud.setRuntimeTuning({ cloudCaptureDiameter: 3.2, cloudAggression: 0.68, cloudSpeedPercent: 37 });

    const fairy = new Fairy();
    fairy.position.set(-2.6, 10, 0);
    fairy.previousPosition = fairy.position.clone();
    fairy.isDead = false;
    fairy.isInvulnerable = false;
    fairy.gameState = 'active';

    combat.processLaserHit({
      owner: null,
      power: 1,
      distance: 1.2,
      endPoint: new THREE.Vector3(-3.1, 10, 0),
      direction: new THREE.Vector3(1, 0, 0),
      hitEntity: fairy,
      sideSign: 0,
    }, [fairy]);

    fairy.velocity.y = 0;
    fairy.previousPosition.copy(fairy.position);
    fairy.position.addScaledVector(fairy.velocity, 0.16);

    expect(cloud._touchesDanger(fairy.position, fairy.getCloudCaptureRadius(), 1, fairy.previousPosition)).toBe(true);
  });

  it('captures a fairy that will cross the cloud sideways on the knockback trajectory this frame', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);
    cloud._previousPosition.copy(cloud.position);
    cloud.setRuntimeTuning({ cloudCaptureDiameter: 3.2, cloudAggression: 0.68, cloudSpeedPercent: 37 });

    const fairy = new Fairy();
    fairy.position.set(-2.55, 10, 0);
    fairy.previousPosition = fairy.position.clone();
    fairy.velocity.set(18, 0, 0);

    const projectedPosition = fairy.position.clone().addScaledVector(fairy.velocity, 0.16);

    expect(
      cloud._touchesDanger(fairy.position, fairy.getCloudCaptureRadius(), 1, fairy.previousPosition, projectedPosition),
    ).toBe(true);
  });
});