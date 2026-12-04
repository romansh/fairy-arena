import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { FOLLOW_CAMERA_OFFSET, Renderer, buildFollowCameraPose, computeRenderPixelRatio, getArenaCenterPoint, getSpectatorFocusPoint } from '../src/core/Renderer.js';
import { QUALITY_TIERS } from '../src/core/QualityManager.js';

describe('Renderer follow camera', () => {
  it('uses an over-the-shoulder follow pose instead of a centered chase pose', () => {
    const target = {
      position: new THREE.Vector3(0, 2, 0),
      velocity: new THREE.Vector3(),
      getLookDirection(out) {
        return out.set(0, 0, 1);
      },
    };

    const pose = buildFollowCameraPose(target, new THREE.Vector3(1.02, 1.92, 3.35));

    expect(pose.desiredPos.x).toBeGreaterThan(0.8);
    expect(pose.desiredPos.z).toBeLessThan(-3);
    expect(pose.lookAt.y).toBeGreaterThan(3);
  });

  it('pulls the default follow camera back and up by roughly 15-20% from the old pose', () => {
    const previous = new THREE.Vector3(0.88, 1.88, 3.2);
    const current = new THREE.Vector3(FOLLOW_CAMERA_OFFSET.x, FOLLOW_CAMERA_OFFSET.y, FOLLOW_CAMERA_OFFSET.z);
    const ratio = current.length() / previous.length();
    expect(ratio).toBeGreaterThan(1.15);
    expect(ratio).toBeLessThan(1.2);
    expect(current.z).toBeGreaterThan(previous.z * 1.15);
    expect(current.y).toBeGreaterThan(previous.y * 1.15);
  });

  it('places the default camera behind and above a fairy that looks along +Z', () => {
    const target = {
      position: new THREE.Vector3(0, 2, 0),
      velocity: new THREE.Vector3(),
      getLookDirection(out) {
        return out.set(0, 0, 1);
      },
    };
    const pose = buildFollowCameraPose(
      target,
      new THREE.Vector3(FOLLOW_CAMERA_OFFSET.x, FOLLOW_CAMERA_OFFSET.y, FOLLOW_CAMERA_OFFSET.z),
    );
    expect(pose.desiredPos.z).toBeCloseTo(-FOLLOW_CAMERA_OFFSET.z, 5);
    expect(pose.desiredPos.y).toBeCloseTo(2 + FOLLOW_CAMERA_OFFSET.y, 5);
    expect(pose.desiredPos.x).toBeGreaterThan(0.9);
    expect(pose.lookAt.z).toBeGreaterThan(10);
  });

  it('keeps a normalized forward direction for free spectator-style yaw and pitch', () => {
    const yaw = Math.PI * 0.5;
    const pitch = 0.35;
    const direction = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    );

    expect(direction.length()).toBeCloseTo(1, 5);
    expect(direction.x).toBeGreaterThan(0.9);
    expect(direction.y).toBeGreaterThan(0.3);
  });

  it('falls back to the arena center when there are no active spectator targets', () => {
    const focus = getSpectatorFocusPoint([], {
      width: 60,
      depth: 60,
      height: 24,
      visualOffset: { x: 14, y: 2, z: -9 },
      collisionOffset: { x: 14, y: 2, z: -9 },
    });

    const arenaCenter = getArenaCenterPoint({
      width: 60,
      depth: 60,
      height: 24,
      visualOffset: { x: 14, y: 2, z: -9 },
      collisionOffset: { x: 14, y: 2, z: -9 },
    });

    expect(focus.x).toBeCloseTo(arenaCenter.x);
    expect(focus.y).toBeCloseTo(arenaCenter.y);
    expect(focus.z).toBeCloseTo(arenaCenter.z);
  });

  it('ignores dead or inactive entities when computing spectator focus', () => {
    const focus = getSpectatorFocusPoint([
      { position: new THREE.Vector3(20, 6, 10), isDead: false, gameState: 'active' },
      { position: new THREE.Vector3(999, -100, 999), isDead: true, gameState: 'active' },
      { position: new THREE.Vector3(-999, 50, -999), isDead: false, gameState: 'inactive' },
    ], {
      width: 60,
      depth: 60,
      height: 24,
      visualOffset: { x: 0, y: 0, z: 0 },
      collisionOffset: { x: 0, y: 0, z: 0 },
    });

    expect(focus.x).toBeCloseTo(20);
    expect(focus.z).toBeCloseTo(10);
    expect(focus.y).toBeGreaterThanOrEqual(6);
  });

  it('keeps fly-in camera aim aligned with the follow pose look target', () => {
    const renderer = Object.create(Renderer.prototype);
    renderer.camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
    renderer.camera.position.set(0, 0, 0);
    renderer._cameraMode = 'follow';
    renderer._deathBeat = { active: false };
    renderer._flyIn = {
      active: true,
      progress: 0,
      duration: 1,
      startPosition: new THREE.Vector3(0, 0, 0),
    };
    renderer._cameraTarget = new THREE.Vector3();
    renderer._shakeOffset = new THREE.Vector3();
    renderer._constrainCameraToArena = () => {};
    renderer._getFollowPose = () => ({
      desiredPos: new THREE.Vector3(8, 3, -4),
      lookAt: new THREE.Vector3(5, 4, 18),
    });

    const target = {
      position: new THREE.Vector3(0, 1, 0),
      velocity: new THREE.Vector3(2, 0, 0),
    };

    renderer.updateCamera(0.05, target, []);

    expect(renderer._cameraTarget.distanceTo(new THREE.Vector3(0, 0.69, 0))).toBeLessThan(0.001);
    expect(renderer._cameraTarget.x).toBeCloseTo(0, 6);
    expect(renderer._cameraTarget.z).toBeCloseTo(0, 6);
  });

  it('applies and decays chromatic pulse intensity for hit feedback', () => {
    const renderer = Object.create(Renderer.prototype);
    renderer._chromaticPulse = 0;
    renderer._chromaticPass = {
      uniforms: {
        amount: { value: 0 },
      },
    };

    renderer.triggerChromaticPulse(0.9);
    renderer._updateChromaticPulse(1 / 60);
    const boostedAmount = renderer._chromaticPass.uniforms.amount.value;

    expect(renderer._chromaticPulse).toBeGreaterThan(0.6);
    expect(boostedAmount).toBeGreaterThan(0.001);

    renderer._updateChromaticPulse(0.5);
    expect(renderer._chromaticPulse).toBe(0);
    expect(renderer._chromaticPass.uniforms.amount.value).toBeCloseTo(0.00022, 6);
  });

  it('keeps the HIGH pixel ratio and caps it on lower quality tiers', () => {
    const base = { devicePixelRatio: 2, viewportCap: 1.25, width: 1920, height: 1080 };
    expect(computeRenderPixelRatio({ ...base, quality: QUALITY_TIERS.high })).toBe(1.25);
    expect(computeRenderPixelRatio({ ...base, quality: QUALITY_TIERS.medium })).toBe(1);
    const low = computeRenderPixelRatio({ ...base, quality: QUALITY_TIERS.low });
    expect(1920 * 1080 * low * low).toBeLessThanOrEqual(QUALITY_TIERS.low.pixelBudget + 1);
    expect(computeRenderPixelRatio({ ...base, width: 854, height: 480, quality: QUALITY_TIERS.low })).toBe(1);
    expect(computeRenderPixelRatio({ ...base, width: 8000, height: 8000, quality: QUALITY_TIERS.low })).toBe(0.5);
  });
});
