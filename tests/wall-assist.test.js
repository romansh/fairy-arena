import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Game } from '../src/core/Game.js';
import { Fairy } from '../src/entities/Fairy.js';
import {
  Physics,
  applyWallSteerAssist,
  getArenaWallProximity,
  setArenaConfig,
  WALL_ASSIST_RANGE,
} from '../src/core/Physics.js';
import { FORWARD_SPEED } from '../src/constants.js';
import { DEFAULT_ARENA_CONFIG } from '../src/core/ArenaConfig.js';

// The arena the game ships with (public/arena-config.json): cylinder, 75 wide, 30 high.
const SHIPPED_ARENA = {
  ...DEFAULT_ARENA_CONFIG,
  shape: 'cylindrical',
  width: 75,
  depth: 75,
  height: 30,
  roundingStartHeight: 30,
  collisionOffset: { x: 0, y: 0, z: 0 },
};

const PLAYER_FLIGHT_SPEED = 1.45;
const CRUISE_SPEED = (FORWARD_SPEED + 3.8) * PLAYER_FLIGHT_SPEED;
const DT = 1 / 60;

function createPilotGame(player, { lookDelta = () => ({ x: 0, y: 0 }), steer = () => ({ x: 0, y: 0 }) } = {}) {
  const game = Object.create(Game.prototype);
  game.player = player;
  game.runtimeTuning = { playerFlightSpeed: PLAYER_FLIGHT_SPEED };
  game.input = {
    isPointerLocked: true,
    anyClickEver: true,
    isTouchDevice: false,
    wasClicked: false,
    consumeLookDelta: lookDelta,
    getSteerAxes: steer,
  };
  game.startFlow = { isHandoff: () => false };
  game._holdThrustCooldown = 0;
  game._keySteering = false;
  game._lookSensitivity = 0.0032;
  game._lookSmoothingFactor = 0.22;
  game._targetFacingYaw = player.facingYaw;
  game._targetLookPitch = player.lookPitch;
  return game;
}

function createPlayer(position, yaw, pitch = 0) {
  const player = new Fairy(0xffffff);
  player.type = 'player';
  player.useVelocityFacing = false;
  player.respawn(position);
  player.facingYaw = yaw;
  player.lookPitch = pitch;
  return player;
}

// Farthest the player's centre can get from the arena axis (where enforceBounds stops it).
function measureWallLimit(physics, y) {
  const probe = createPlayer(new THREE.Vector3(60, y, 0), 0);
  physics.enforceBounds(probe);
  return Math.hypot(probe.position.x, probe.position.z);
}

// Runs the real player input + flight + physics loop with no input for `seconds`.
function simulate(player, game, physics, seconds) {
  const frames = Math.round(seconds / DT);
  let planarSpeedSum = 0;
  let stuckTime = 0;
  let longestStuck = 0;
  let wallTime = 0;
  for (let i = 0; i < frames; i++) {
    game._handlePlayerInput(DT);
    physics.update([player], DT);
    physics.enforceBounds(player);
    player.update(DT);

    const planarSpeed = Math.hypot(player.velocity.x, player.velocity.z);
    planarSpeedSum += planarSpeed;
    const wallLimit = measureWallLimit(physics, player.position.y);
    const nearWall = wallLimit - Math.hypot(player.position.x, player.position.z) < 1;
    if (nearWall) wallTime += DT;
    if (nearWall && planarSpeed < 3) {
      stuckTime += DT;
      longestStuck = Math.max(longestStuck, stuckTime);
    } else {
      stuckTime = 0;
    }
  }
  return {
    averagePlanarSpeed: planarSpeedSum / frames,
    longestStuck,
    wallTime,
  };
}

describe('Wall steering assist', () => {
  it('turns a heading that points into the wall toward the tangent', () => {
    setArenaConfig(SHIPPED_ARENA);
    const player = createPlayer(new THREE.Vector3(33, 8, 0), Math.PI / 2 - 0.3);
    let yaw = player.facingYaw;
    for (let i = 0; i < 30; i++) yaw = applyWallSteerAssist(player, yaw, DT);
    // Heading +x is straight into the wall at +x; the tangent is +z (yaw 0).
    expect(yaw).toBeLessThan(Math.PI / 2 - 0.3);
    expect(yaw).toBeGreaterThan(-0.01);
  });

  it('leaves headings alone far from the wall, along it, or away from it', () => {
    setArenaConfig(SHIPPED_ARENA);
    const farPlayer = createPlayer(new THREE.Vector3(10, 8, 0), Math.PI / 2);
    expect(applyWallSteerAssist(farPlayer, Math.PI / 2, DT)).toBe(Math.PI / 2);

    const nearPlayer = createPlayer(new THREE.Vector3(33, 8, 0), 0);
    expect(applyWallSteerAssist(nearPlayer, 0, DT)).toBe(0); // along the wall
    expect(applyWallSteerAssist(nearPlayer, -Math.PI / 2, DT)).toBe(-Math.PI / 2); // away from it
  });

  it('starts a few units before the wall and grows as the fairy gets closer', () => {
    setArenaConfig(SHIPPED_ARENA);
    const wallX = 37.5 - 1 - 0.68;
    const yaw = Math.PI / 2 - 0.4;
    const turnAt = (x) => {
      const player = createPlayer(new THREE.Vector3(x, 8, 0), yaw);
      return Math.abs(applyWallSteerAssist(player, yaw, DT) - yaw);
    };
    expect(turnAt(wallX - WALL_ASSIST_RANGE - 0.5)).toBe(0);
    expect(turnAt(wallX - WALL_ASSIST_RANGE + 1)).toBeGreaterThan(0);
    expect(turnAt(wallX - 0.5)).toBeGreaterThan(turnAt(wallX - 3));
  });

  it('turns harder the more directly the fairy heads into the wall', () => {
    setArenaConfig(SHIPPED_ARENA);
    const player = createPlayer(new THREE.Vector3(33, 8, 0), 0);
    const shallow = Math.abs(applyWallSteerAssist(player, 0.2, DT) - 0.2);
    const steep = Math.abs(applyWallSteerAssist(player, 1.2, DT) - 1.2);
    expect(steep).toBeGreaterThan(shallow * 2);
  });

  it('is much weaker while the pilot is actively steering', () => {
    setArenaConfig(SHIPPED_ARENA);
    const player = createPlayer(new THREE.Vector3(34, 8, 0), 0.8);
    const free = Math.abs(applyWallSteerAssist(player, 0.8, DT, false) - 0.8);
    const steering = Math.abs(applyWallSteerAssist(player, 0.8, DT, true) - 0.8);
    expect(steering).toBeLessThan(free * 0.5);
  });

  it('does not noticeably fight a pilot flying along the wall', () => {
    setArenaConfig(SHIPPED_ARENA);
    // A pilot hugging the wall counter-clockwise at radius 35 (0.8 units from the
    // collision limit), turning with the wall and holding a 2 degree error into it.
    const radius = 35;
    const pilotTurnRate = CRUISE_SPEED / radius;
    const player = createPlayer(new THREE.Vector3(radius, 8, 0), 0);
    let theta = 0;
    let assistTurn = 0;
    const frames = 120;
    for (let i = 0; i < frames; i++) {
      player.position.set(Math.cos(theta) * radius, 8, Math.sin(theta) * radius);
      const pilotYaw = -theta + THREE.MathUtils.degToRad(2);
      assistTurn += Math.abs(applyWallSteerAssist(player, pilotYaw, DT, true) - pilotYaw);
      theta += pilotTurnRate * DT;
    }
    const assistRate = assistTurn / (frames * DT);
    // The correction is a small fraction of the pilot's own turning.
    expect(assistRate).toBeLessThan(pilotTurnRate * 0.15);
    expect(applyWallSteerAssist(player, -theta, DT, true)).toBeCloseTo(-theta, 10); // exactly along it
  });

  it('keeps an unsteered fairy moving along the wall for 20 s (acceptance)', () => {
    setArenaConfig(SHIPPED_ARENA);
    const starts = [
      { name: 'head-on into the wall', position: new THREE.Vector3(20, 8, 0), yaw: Math.PI / 2 },
      { name: '30 deg into the wall', position: new THREE.Vector3(20, 8, -6), yaw: Math.PI / 2 - Math.PI / 6 },
      { name: 'tangent from a spawn point', position: new THREE.Vector3(21.5, 9.8, 0), yaw: 0 },
      { name: 'toward the centre', position: new THREE.Vector3(21.5, 6, 0), yaw: -Math.PI / 2 },
      { name: 'diving into the wall', position: new THREE.Vector3(25, 12, 5), yaw: Math.PI / 2 + 0.2, pitch: -0.35 },
    ];
    const results = [];
    for (const start of starts) {
      const physics = new Physics(SHIPPED_ARENA);
      const player = createPlayer(start.position, start.yaw, start.pitch ?? 0);
      const game = createPilotGame(player);
      const result = simulate(player, game, physics, 20);
      results.push({ name: start.name, ...result });
      expect(result.averagePlanarSpeed, start.name).toBeGreaterThanOrEqual(0.6 * CRUISE_SPEED);
      expect(result.longestStuck, start.name).toBeLessThanOrEqual(1);
    }
    if (process.env.WALL_ASSIST_REPORT) {
      console.log(`cruise ${CRUISE_SPEED.toFixed(2)}`);
      for (const r of results) {
        console.log(`${r.name}: avg planar ${r.averagePlanarSpeed.toFixed(2)} (${(100 * r.averagePlanarSpeed / CRUISE_SPEED).toFixed(0)}%), longest slow-at-wall ${r.longestStuck.toFixed(2)} s, near wall ${r.wallTime.toFixed(1)} s`);
      }
    }
  });
});
