import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('../src/systems/FlightModel.js', () => ({
  applyBalancedFlight: vi.fn(),
}));

const { Game } = await import('../src/core/Game.js');
const { applyBalancedFlight } = await import('../src/systems/FlightModel.js');
const { THRUST_FORCE, FORWARD_SPEED } = await import('../src/constants.js');

const FULL_THRUST = THRUST_FORCE * 1.9;
const FULL_CRUISE = FORWARD_SPEED + 3.8;

function createFlyingGame({ brakeHeld = false } = {}) {
  const game = Object.create(Game.prototype);
  game.input = {
    isBrakeHeld: vi.fn(() => brakeHeld),
    consumeLookDelta: () => ({ x: 0, y: 0 }),
    getSteerAxes: () => ({ x: 0, y: 0 }),
    isPointerLocked: true,
    anyClickEver: true,
    isTouchDevice: false,
    wasClicked: false,
  };
  game.player = {
    velocity: new THREE.Vector3(),
    position: new THREE.Vector3(0, 10, 0),
    radius: 0.5,
    momentum: 0,
    facingYaw: 0,
    lookPitch: 0,
    getLookDirection(target) {
      return target.set(0, 0, -1);
    },
  };
  game.startFlow = { isHandoff: () => false };
  game.runtimeTuning = { playerFlightSpeed: 1 };
  game._getEffectiveFlightSpeed = (value) => value;
  game._holdThrustCooldown = 0;
  game._lookSensitivity = 0.0032;
  game._lookSmoothingFactor = 0.22;
  game._targetFacingYaw = 0;
  game._targetLookPitch = 0;
  game._keySteering = false;
  return game;
}

describe('brake factor', () => {
  const DT = 1 / 60;

  it('stays at full speed while no brake is held', () => {
    const game = createFlyingGame();
    expect(game._updateBrakeFactor(DT)).toBe(1);
    expect(game._updateBrakeFactor(DT)).toBe(1);
  });

  it('eases down to 45% over about 0.15 s while the brake is held', () => {
    const game = createFlyingGame({ brakeHeld: true });
    const first = game._updateBrakeFactor(DT);
    expect(first).toBeLessThan(1);
    expect(first).toBeGreaterThan(0.45);

    let elapsed = DT;
    let factor = first;
    while (factor > 0.45 + 1e-9 && elapsed < 1) {
      factor = game._updateBrakeFactor(DT);
      elapsed += DT;
    }
    expect(factor).toBeCloseTo(0.45, 9);
    expect(elapsed).toBeGreaterThan(0.12);
    expect(elapsed).toBeLessThan(0.2);
    expect(game._updateBrakeFactor(DT)).toBeCloseTo(0.45, 9);
  });

  it('eases back to full speed over about 0.15 s after release', () => {
    const game = createFlyingGame({ brakeHeld: true });
    for (let i = 0; i < 30; i++) game._updateBrakeFactor(DT);
    expect(game._brakeFactor).toBeCloseTo(0.45, 9);

    game.input.isBrakeHeld = () => false;
    const first = game._updateBrakeFactor(DT);
    expect(first).toBeGreaterThan(0.45);
    expect(first).toBeLessThan(1);

    let elapsed = DT;
    let factor = first;
    while (factor < 1 - 1e-9 && elapsed < 1) {
      factor = game._updateBrakeFactor(DT);
      elapsed += DT;
    }
    expect(factor).toBe(1);
    expect(elapsed).toBeGreaterThan(0.12);
    expect(elapsed).toBeLessThan(0.2);
  });

  it('never leaves the 0.45..1 range, even after a long frame', () => {
    const game = createFlyingGame({ brakeHeld: true });
    expect(game._updateBrakeFactor(5)).toBeCloseTo(0.45, 9);
    game.input.isBrakeHeld = () => false;
    expect(game._updateBrakeFactor(5)).toBe(1);
  });

  it('copes with a game that has no input yet', () => {
    const game = Object.create(Game.prototype);
    expect(game._updateBrakeFactor(DT)).toBe(1);
  });
});

describe('brake in the player flight', () => {
  const DT = 1 / 60;

  it('flies at full thrust and cruise speed without the brake', () => {
    applyBalancedFlight.mockClear();
    const game = createFlyingGame();
    game._handlePlayerInput(DT);

    expect(applyBalancedFlight).toHaveBeenCalledTimes(1);
    const options = applyBalancedFlight.mock.calls[0][3];
    expect(options.thrust).toBeCloseTo(FULL_THRUST, 9);
    expect(options.cruiseSpeed).toBeCloseTo(FULL_CRUISE, 9);
  });

  it('scales both thrust and cruise speed to 45% once the brake has fully eased in', () => {
    applyBalancedFlight.mockClear();
    const game = createFlyingGame({ brakeHeld: true });
    game._brakeFactor = 0.45;
    game._handlePlayerInput(DT);

    const options = applyBalancedFlight.mock.calls[0][3];
    expect(options.thrust).toBeCloseTo(FULL_THRUST * 0.45, 9);
    expect(options.cruiseSpeed).toBeCloseTo(FULL_CRUISE * 0.45, 9);
  });

  it('eases in over several frames instead of jumping', () => {
    applyBalancedFlight.mockClear();
    const game = createFlyingGame({ brakeHeld: true });
    for (let i = 0; i < 12; i++) game._handlePlayerInput(DT);

    const cruise = applyBalancedFlight.mock.calls.map((call) => call[3].cruiseSpeed);
    expect(cruise[0]).toBeLessThan(FULL_CRUISE);
    expect(cruise[0]).toBeGreaterThan(FULL_CRUISE * 0.9);
    for (let i = 1; i < cruise.length; i++) expect(cruise[i]).toBeLessThanOrEqual(cruise[i - 1] + 1e-12);
    expect(cruise[cruise.length - 1]).toBeCloseTo(FULL_CRUISE * 0.45, 9);
  });

  it('keeps level key flight level while braking (lift still cancels gravity)', () => {
    applyBalancedFlight.mockClear();
    const game = createFlyingGame({ brakeHeld: true });
    game._keySteering = true; // keyboard pilot, no up/down held: level flight
    game._brakeFactor = 0.45;
    game._handlePlayerInput(DT);

    const options = applyBalancedFlight.mock.calls[0][3];
    // lift = climbAssist * thrust must stay at |GRAVITY| = 4, whatever the brake does to thrust
    expect(options.climbAssist * options.thrust).toBeCloseTo(4, 9);
  });
});
