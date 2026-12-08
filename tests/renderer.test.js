import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { FOLLOW_CAMERA_OFFSET, Renderer, buildFollowCameraPose, computeRenderPixelRatio, getArenaCenterPoint, getFlyInAimBlend, getSpectatorFocusPoint } from '../src/core/Renderer.js';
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

// A follow-mode renderer without WebGL: the real follow pose and fly-in code, no arena clamp.
function makeFollowCameraRenderer() {
  const renderer = Object.create(Renderer.prototype);
  renderer.camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 200);
  renderer._aimCamera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 200);
  renderer._cameraMode = 'follow';
  renderer._deathBeat = { active: false };
  renderer._flyIn = { active: false, progress: 0, duration: 1.4, startPosition: new THREE.Vector3(), startTarget: new THREE.Vector3() };
  renderer._cameraTarget = new THREE.Vector3(0, 5, 0);
  renderer._shakeOffset = new THREE.Vector3();
  renderer._cameraOffset = new THREE.Vector3(FOLLOW_CAMERA_OFFSET.x, FOLLOW_CAMERA_OFFSET.y, FOLLOW_CAMERA_OFFSET.z);
  for (const key of ['_tmpForward', '_tmpSide', '_tmpDesired', '_tmpLookAt', '_tmpCenter']) renderer[key] = new THREE.Vector3();
  renderer._tmpUp = new THREE.Vector3(0, 1, 0);
  renderer._constrainCameraToArena = () => {};
  renderer._avoidCloudCameraClipping = () => {};
  return renderer;
}

// A fairy flying at `velocity` and aiming along `look` (it does not have to be level).
function makeFlyingFairy(look, velocity) {
  const lookDir = look.clone().normalize();
  return {
    position: new THREE.Vector3(0, 6, 0),
    velocity: velocity.clone(),
    getLookDirection: (out) => out.copy(lookDir),
  };
}

function viewDirection(camera) {
  camera.updateMatrixWorld(true);
  return camera.getWorldDirection(new THREE.Vector3());
}

describe('Renderer fly-in camera', () => {
  it('turns the look point from the fairy to the aim line over the second half of the fly-in', () => {
    expect(getFlyInAimBlend(0)).toBe(0);
    expect(getFlyInAimBlend(0.5)).toBe(0);
    expect(getFlyInAimBlend(0.75)).toBeCloseTo(0.5, 6);
    expect(getFlyInAimBlend(1)).toBe(1);
    expect(getFlyInAimBlend(1.3)).toBe(1);
    for (let p = 0.5; p < 1; p += 0.05) expect(getFlyInAimBlend(p + 0.05)).toBeGreaterThanOrEqual(getFlyInAimBlend(p));
  });

  // Before: the fly-in looked at the fairy to its last frame and the follow camera then snapped to
  // a point 12 m down the aim line, a 9-25° turn in one frame here (24-45° measured in play).
  it.each([
    ['flying forward, aiming up', new THREE.Vector3(0, 0.4, 1), new THREE.Vector3(0, 0, 8)],
    ['flying forward, aiming down', new THREE.Vector3(0, -0.4, 1), new THREE.Vector3(0, 0, 8)],
    ['drifting sideways', new THREE.Vector3(0, 0, 1), new THREE.Vector3(6, 0, 0)],
  ])('hands over to the follow camera without a jump (%s)', (_name, look, velocity) => {
    const renderer = makeFollowCameraRenderer();
    const fairy = makeFlyingFairy(look, velocity);
    renderer.camera.position.set(25, 18, -25);
    renderer.camera.lookAt(renderer._cameraTarget);
    renderer.startFlyIn(1.4);

    const dt = 1 / 60;
    let previous = viewDirection(renderer.camera);
    const turns = [];
    let handoffFrame = -1;
    for (let frame = 0; frame < 84 + 30; frame += 1) {
      fairy.position.addScaledVector(fairy.velocity, dt);
      const wasFlyingIn = renderer._flyIn.active;
      renderer.updateCamera(dt, fairy, []);
      const current = viewDirection(renderer.camera);
      turns.push(THREE.MathUtils.radToDeg(current.angleTo(previous)));
      previous = current;
      if (wasFlyingIn && !renderer._flyIn.active) {
        handoffFrame = frame;
        // The last fly-in frame already looks where follow play looks.
        const pose = renderer._getFollowPose(fairy);
        const toLook = pose.lookAt.clone().sub(renderer.camera.position).normalize();
        expect(THREE.MathUtils.radToDeg(current.angleTo(toLook))).toBeLessThan(1.5);
      }
    }

    expect(handoffFrame).toBeGreaterThan(0);
    // From the second half of the fly-in until well after the hand-over: no frame turns the view
    // more than ordinary flying does.
    expect(Math.max(...turns.slice(42))).toBeLessThan(3);
    expect(Math.max(...turns.slice(handoffFrame, handoffFrame + 4))).toBeLessThan(0.5);
  });

  it('aims shots where the camera looks during the fly-in', () => {
    const renderer = makeFollowCameraRenderer();
    const fairy = makeFlyingFairy(new THREE.Vector3(0, 0.3, 1), new THREE.Vector3(0, 0, 0));
    renderer.startFlyIn(1);
    const pose = renderer._getFollowPose(fairy);
    const followLookAt = pose.lookAt.clone();
    const desiredPos = pose.desiredPos.clone();

    renderer._flyIn.progress = 0;
    const early = viewDirection(renderer.getShotCamera(fairy, 0));
    const toFairy = fairy.position.clone().add(new THREE.Vector3(0, 1.3, 0)).sub(renderer._aimCamera.position).normalize();
    expect(THREE.MathUtils.radToDeg(early.angleTo(toFairy))).toBeLessThan(0.1);

    renderer._flyIn.progress = 1;
    const late = viewDirection(renderer.getShotCamera(fairy, 0));
    const toAim = followLookAt.sub(desiredPos).normalize();
    expect(renderer._aimCamera.position.distanceTo(desiredPos)).toBeLessThan(1e-6);
    expect(THREE.MathUtils.radToDeg(late.angleTo(toAim))).toBeLessThan(0.1);
  });
});

describe('Renderer post-processing precompile', () => {
  function makeRenderer({ postProcessing = true } = {}) {
    const calls = [];
    let target = 'scene-target';
    const quadMaterial = new THREE.MeshBasicMaterial();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMaterial);
    const bloom = {
      enabled: true,
      _fsQuad: { _mesh: quad },
      materialHighPassFilter: new THREE.ShaderMaterial(),
      separableBlurMaterials: [new THREE.ShaderMaterial(), new THREE.ShaderMaterial()],
      compositeMaterial: new THREE.ShaderMaterial(),
      blendMaterial: new THREE.ShaderMaterial(),
    };
    const copy = { enabled: true, fsQuad: { _mesh: quad }, material: new THREE.ShaderMaterial() };
    const renderPass = { enabled: true };
    const renderer = Object.create(Renderer.prototype);
    renderer._pipeline = { postProcessing };
    renderer._renderPass = renderPass;
    renderer.camera = new THREE.PerspectiveCamera();
    renderer._composer = {
      passes: [renderPass, bloom, copy],
      renderToScreen: true,
      writeBuffer: 'write-buffer',
      isLastEnabledPass: (index) => index === 2,
    };
    renderer.renderer = {
      getContext: () => ({ isContextLost: () => false }),
      getRenderTarget: () => target,
      setRenderTarget: (next) => { target = next; },
      compile: (object, camera) => calls.push({ object, camera, material: object.material, target }),
    };
    return { renderer, calls, quad, quadMaterial, bloom, copy, getTarget: () => target };
  }

  it('compiles every pass material on the pass quad with the scene camera and puts everything back', () => {
    const { renderer, calls, quad, quadMaterial, bloom, copy, getTarget } = makeRenderer();
    renderer.precompilePostProcessing();

    expect(calls.map((call) => call.material)).toEqual([
      bloom.materialHighPassFilter,
      ...bloom.separableBlurMaterials,
      bloom.compositeMaterial,
      bloom.blendMaterial,
      copy.material,
    ]);
    expect(calls.every((call) => call.object === quad && call.camera === renderer.camera)).toBe(true);
    expect(calls.slice(0, -1).every((call) => call.target === 'write-buffer')).toBe(true);
    expect(calls.at(-1).target).toBe(null); // the last pass draws to the screen
    expect(quad.material).toBe(quadMaterial);
    expect(getTarget()).toBe('scene-target');
  });

  it('creates nothing, so a seeded Math.random lays out the same arena afterwards', () => {
    const { renderer } = makeRenderer();
    const random = Math.random;
    let draws = 0;
    Math.random = () => { draws += 1; return random(); };
    try {
      renderer.precompilePostProcessing();
    } finally {
      Math.random = random;
    }
    expect(draws).toBe(0);
    expect(renderer._warmUpQuadGeometry).toBeUndefined();
  });

  it('does nothing without post-processing or with a lost context', () => {
    const plain = makeRenderer({ postProcessing: false });
    plain.renderer.precompilePostProcessing();
    expect(plain.calls).toHaveLength(0);

    const lost = makeRenderer();
    lost.renderer._contextLost = true;
    lost.renderer.precompilePostProcessing();
    expect(lost.calls).toHaveLength(0);
  });
});
