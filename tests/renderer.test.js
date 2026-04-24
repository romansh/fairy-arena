import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { Renderer, buildFollowCameraPose, getArenaCenterPoint, getSpectatorFocusPoint, getViewportFromPanelRect } from '../src/core/Renderer.js';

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

  it('matches the inset replay viewport to the killcam panel rect', () => {
    const viewport = getViewportFromPanelRect(
      { left: 994, top: 260, width: 420, height: 344, bottom: 604 },
      { left: 0, top: 0, width: 1440, height: 900, bottom: 900 },
      1800,
      1125,
    );

    expect(viewport.x).toBe(1243);
    expect(viewport.y).toBe(370);
    expect(viewport.width).toBe(525);
    expect(viewport.height).toBe(430);
  });

  it('restores the previous renderer viewport and scissor after inset replay', () => {
    const renderer = Object.create(Renderer.prototype);
    renderer._killcamPanel = {
      isConnected: true,
      getBoundingClientRect() {
        return { left: 994, top: 260, width: 420, height: 344, bottom: 604 };
      },
    };
    renderer.canvas = {
      clientWidth: 1440,
      clientHeight: 900,
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 1440, height: 900, bottom: 900 };
      },
    };
    renderer._drawingBufferSize = new THREE.Vector2();
    renderer._savedViewport = new THREE.Vector4();
    renderer._savedScissor = new THREE.Vector4();
    renderer._insetReplay = {
      active: true,
      focus: new THREE.Vector3(0, 2, 0),
      source: new THREE.Vector3(0, 2, -3),
      side: new THREE.Vector3(1, 0, 0),
      angle: 0,
      time: 0,
    };
    renderer._insetCamera = new THREE.PerspectiveCamera(62, 1, 0.1, 200);
    renderer._tmpDesired = new THREE.Vector3();
    renderer._tmpForward = new THREE.Vector3(0, 0, 1);
    renderer._tmpLookAt = new THREE.Vector3();
    renderer._tmpUp = new THREE.Vector3(0, 1, 0);
    renderer.scene = {};
    renderer.renderer = {
      getDrawingBufferSize(target) {
        target.set(1800, 1125);
      },
      getScissorTest: vi.fn(() => false),
      getViewport: vi.fn((target) => target.set(7, 8, 900, 500)),
      getScissor: vi.fn((target) => target.set(9, 10, 700, 300)),
      clearDepth: vi.fn(),
      setScissorTest: vi.fn(),
      setViewport: vi.fn(),
      setScissor: vi.fn(),
      render: vi.fn(),
    };

    renderer._renderInsetReplay();

    expect(renderer.renderer.setViewport).toHaveBeenLastCalledWith(7, 8, 900, 500);
    expect(renderer.renderer.setScissor).toHaveBeenLastCalledWith(9, 10, 700, 300);
    expect(renderer.renderer.setScissorTest).toHaveBeenLastCalledWith(false);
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
});