import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { RGBShiftShader } from 'three/examples/jsm/shaders/RGBShiftShader.js';
import { ARENA_RADIUS, ARENA_HEIGHT } from '../constants.js';
import { DEFAULT_ARENA_CONFIG, normalizeArenaConfig } from './ArenaConfig.js';
import { getArenaHalfExtentsAtHeight } from './Physics.js';
import { buildKeepOutCapsules, isInsideCapsule, pushOutOfCapsule, resolveSpectatorClearance } from './spectatorCamera.js';

export function getArenaCenterPoint(arenaConfig = DEFAULT_ARENA_CONFIG, target = new THREE.Vector3()) {
  const normalized = normalizeArenaConfig(arenaConfig);
  target.set(
    normalized.visualOffset.x,
    normalized.visualOffset.y + Math.max(3, normalized.height * 0.35),
    normalized.visualOffset.z,
  );
  return target;
}

export function getSpectatorFocusPoint(allEntities = [], arenaConfig = DEFAULT_ARENA_CONFIG, target = new THREE.Vector3()) {
  let count = 0;
  target.set(0, 0, 0);

  for (const entity of allEntities) {
    if (!entity || entity.isDead || entity.gameState === 'inactive') continue;
    target.add(entity.position);
    count += 1;
  }

  if (count === 0) {
    return getArenaCenterPoint(arenaConfig, target);
  }

  target.divideScalar(count);
  const normalized = normalizeArenaConfig(arenaConfig);
  const minY = normalized.visualOffset.y + Math.max(3, normalized.height * 0.35);
  target.y = Math.max(target.y, minY);
  return target;
}

// Spectator camera: radians per second of the slow orbit around the fairies, and how often
// (seconds) the keep-out capsules around the arena's trees are rebuilt.
const SPECTATOR_ORBIT_SPEED = 0.18;
const SPECTATOR_KEEPOUT_REFRESH_SEC = 0.5;

// Over-the-shoulder follow camera offset: x = sideways, y = up, z = behind the fairy.
// Pulled back and up by about 18% from the original (0.88, 1.88, 3.2) so the player's own
// fairy covers clearly less of the screen centre.
export const FOLLOW_CAMERA_OFFSET = Object.freeze({ x: 1.04, y: 2.22, z: 3.78 });

export function buildFollowCameraPose(target, cameraOffset, reusable = {}) {
  const forward = reusable.forward ?? new THREE.Vector3();
  const side = reusable.side ?? new THREE.Vector3();
  const desiredPos = reusable.desiredPos ?? new THREE.Vector3();
  const lookAt = reusable.lookAt ?? new THREE.Vector3();
  const lookDir = reusable.lookDir ?? new THREE.Vector3();
  const up = reusable.up ?? new THREE.Vector3(0, 1, 0);

  if (typeof target.getLookDirection === 'function') {
    target.getLookDirection(forward).setY(0);
    if (forward.lengthSq() < 0.001) forward.set(0, 0, 1);
    forward.normalize();
  } else if (target.velocity.lengthSq() > 0.4) {
    forward.copy(target.velocity).setY(0).normalize();
  } else {
    forward.set(0, 0, 1);
  }

  side.crossVectors(up, forward).normalize();
  desiredPos.copy(target.position)
    .addScaledVector(forward, -cameraOffset.z)
    .addScaledVector(side, cameraOffset.x);
  desiredPos.y += cameraOffset.y;

  lookAt.copy(target.position);
  if (typeof target.getLookDirection === 'function') {
    // Aim farther down the fairy's look line so the screen-center ray stays aligned
    // with shots even with an over-the-shoulder camera offset.
    target.getLookDirection(lookDir);
    lookDir.y = THREE.MathUtils.clamp(lookDir.y, -0.55, 0.46);
    if (lookDir.lengthSq() > 0.0001) lookDir.normalize();
    lookAt.addScaledVector(lookDir, 12);
  }
  lookAt.y += 1.02;

  return { desiredPos, lookAt };
}

/**
 * Thrown when the browser cannot create the WebGL 2 context the game needs
 * (no GPU access, hardware acceleration off, blocklisted driver, old browser).
 */
export class WebGLUnavailableError extends Error {
  constructor(cause) {
    super('WebGL 2 is not available');
    this.name = 'WebGLUnavailableError';
    this.cause = cause;
  }
}

export function isWebGLUnavailableError(error) {
  return error?.name === 'WebGLUnavailableError';
}

// The attributes THREE.WebGLRenderer requests for the options used below.
const WEBGL_CONTEXT_ATTRIBUTES = Object.freeze({
  alpha: true,
  depth: true,
  stencil: false,
  antialias: true,
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
  failIfMajorPerformanceCaveat: false,
});

/**
 * Asks the browser for the game's WebGL 2 context ahead of the renderer.
 * getContext() returns quickly while the GPU process finishes creating the
 * context in the background; requesting it early lets that overlap with
 * model loading instead of blocking the first GL call for ~200 ms.
 * @throws {WebGLUnavailableError} when WebGL 2 cannot be created
 */
export function requestWebGLContext(canvas) {
  let context = null;
  try {
    context = canvas?.getContext?.('webgl2', WEBGL_CONTEXT_ATTRIBUTES) ?? null;
  } catch (error) {
    throw new WebGLUnavailableError(error);
  }
  if (!context) throw new WebGLUnavailableError(new Error('Error creating WebGL context.'));
  return context;
}

const SHADER_WARMUP_POLL_MS = 32;
const SHADER_TOUCH_SLICE_MS = 24;

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class Renderer {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ context?: WebGL2RenderingContext|null }} [options] a context from requestWebGLContext(canvas)
   */
  constructor(canvas, { context = null } = {}) {
    this.canvas = canvas;
    this._contextLostListeners = new Set();
    this._contextRestoredListeners = new Set();
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xf6eaff, 0.0074);
    this.scene.background = new THREE.Color(0xf6eaff);

    this.camera = new THREE.PerspectiveCamera(75, canvas.clientWidth / canvas.clientHeight, 0.08, 200);
    this.camera.position.set(0, 12, 20);
    this.camera.lookAt(0, 5, 0);
    this._aimCamera = new THREE.PerspectiveCamera(75, canvas.clientWidth / canvas.clientHeight, 0.08, 200);
    this._initialCameraPositioned = false;

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        context,
        antialias: true,
        powerPreference: 'high-performance',
        stencil: false,
        depth: true,
        preserveDrawingBuffer: false,
        logarithmicDepthBuffer: false,
      });
    } catch (error) {
      throw new WebGLUnavailableError(error);
    }
    // With a supplied context three.js derives its default clear alpha from the
    // context (alpha: true -> 0); restore the value it uses when it creates the
    // context itself, so rendering stays identical.
    if (context) this.renderer.setClearAlpha(1);
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight);
    this._isMobileUserAgent = /Mobi|Android/i.test(globalThis.navigator?.userAgent ?? '');
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this._isMobileUserAgent ? 1.0 : 1.25));
    
    // Optimize for driver compatibility and reduce synchronous GPU stalls
    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    
    // Reduce CPU/GPU sync overhead on some drivers
    if (this.renderer.getPixelRatio && this.renderer.getPixelRatio() > 1) {
      // Keep a bright anime-style presentation while preserving stable performance.
    }

    this._composer = new EffectComposer(this.renderer);
    this._composer.setSize(canvas.clientWidth, canvas.clientHeight);
    this._renderPass = new RenderPass(this.scene, this.camera);
    this._bloomPass = new UnrealBloomPass(
      new THREE.Vector2(canvas.clientWidth, canvas.clientHeight),
      0.46,
      0.4,
      0.9,
    );
    this._chromaticPass = new ShaderPass(RGBShiftShader);
    this._chromaticPass.uniforms.amount.value = 0.00022;
    this._chromaticPulse = 0;
    this._composer.addPass(this._renderPass);
    this._composer.addPass(this._bloomPass);
    this._composer.addPass(this._chromaticPass);

    this._bloomBaseStrength = 0.46;
    this._fxBudgetScale = 1;

    // lights
    this.ambientLight = new THREE.AmbientLight(0xffecfb, 0.62);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.02);
    this.sunLight.position.set(8, 24, 12);
    this.sunLight.castShadow = false;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 60;
    this.sunLight.shadow.camera.left = -ARENA_RADIUS;
    this.sunLight.shadow.camera.right = ARENA_RADIUS;
    this.sunLight.shadow.camera.top = ARENA_HEIGHT;
    this.sunLight.shadow.camera.bottom = -2;
    this.sunLight.shadow.bias = -0.001;
    this.scene.add(this.sunLight);

    const fillLight = new THREE.HemisphereLight(0xf7dfff, 0x7a93c9, 0.38);
    this.scene.add(fillLight);
    this.fillLight = fillLight;

    const rimLight = new THREE.DirectionalLight(0x86d9ff, 0.86);
    rimLight.position.set(-10, 16, -8);
    this.scene.add(rimLight);
    this.rimLight = rimLight;

    const warmRim = new THREE.DirectionalLight(0xffb1d7, 0.24);
    warmRim.position.set(9, 12, -2);
    this.scene.add(warmRim);
    this.warmRim = warmRim;

    const topGlow = new THREE.PointLight(0xffc7f6, 0.24, 78, 2.2);
    topGlow.position.set(0, 16, 0);
    this.scene.add(topGlow);
    this.topGlow = topGlow;

    const sideAccent = new THREE.PointLight(0x78dcff, 0.2, 38, 1.9);
    sideAccent.position.set(-12, 8, 10);
    this.scene.add(sideAccent);
    this.sideAccent = sideAccent;

    const magentaAccent = new THREE.PointLight(0xff89c8, 0.12, 30, 2.0);
    magentaAccent.position.set(9, 6, -8);
    this.scene.add(magentaAccent);
    this.magentaAccent = magentaAccent;

    this.threatLight = new THREE.PointLight(0xc8f3ff, 0.24, 50, 1.55);
    this.threatLight.position.set(0, 10, 0);
    this.scene.add(this.threatLight);

    this.threatHalo = new THREE.PointLight(0xffb0eb, 0.15, 28, 1.85);
    this.threatHalo.position.set(0, 5.5, 0);
    this.scene.add(this.threatHalo);

    // camera state
    this._cameraMode = 'spectator';
    this._cameraTarget = new THREE.Vector3(0, 5, 0);
    this._cameraOffset = new THREE.Vector3(FOLLOW_CAMERA_OFFSET.x, FOLLOW_CAMERA_OFFSET.y, FOLLOW_CAMERA_OFFSET.z);
    this._baseFollowOffset = new THREE.Vector3(FOLLOW_CAMERA_OFFSET.x, FOLLOW_CAMERA_OFFSET.y, FOLLOW_CAMERA_OFFSET.z);
    this._baseCameraFov = 75;

    // reusable vectors to avoid per-frame allocations
    this._tmpForward = new THREE.Vector3();
    this._tmpSide = new THREE.Vector3();
    this._tmpDesired = new THREE.Vector3();
    this._tmpLookAt = new THREE.Vector3();
    this._tmpCenter = new THREE.Vector3();
    this._tmpThreatLightPos = new THREE.Vector3();
    this._tmpThreatHaloPos = new THREE.Vector3();
    this._tmpCloudToCamera = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3(0, 1, 0);
    this._spectatorAngle = 0;
    // Spectator camera keep-outs (see spectatorCamera.js): tree-like obstacles, refreshed from
    // the source Game hands over (setSpectatorObstacleSource) at most every SPECTATOR_KEEPOUT_REFRESH_SEC.
    this._spectatorObstacleSource = null;
    this._spectatorCapsules = [];
    this._spectatorCapsuleAge = Infinity;
    this._freeSpectator = {
      position: new THREE.Vector3(0, 12, 20),
      yaw: Math.PI,
      pitch: -0.18,
    };
    this._shakeOffset = new THREE.Vector3();
    this._flyIn = {
      active: false,
      progress: 0,
      duration: 1.2,
      startPosition: new THREE.Vector3(),
      startTarget: new THREE.Vector3(),
    };
    this._deathBeat = {
      active: false,
      timer: 0,
      duration: 0,
      focus: new THREE.Vector3(),
      source: new THREE.Vector3(),
      side: new THREE.Vector3(1, 0, 0),
    };
    this._arenaConfig = normalizeArenaConfig(DEFAULT_ARENA_CONFIG);
    this._contextLost = false;
    this._resizeSyncRaf = 0;
    this._lastViewportWidth = 0;
    this._lastViewportHeight = 0;

    this._onResize = this._onResize.bind(this);
    this._onVisibilityChange = this._onVisibilityChange.bind(this);
    this._onFocus = this._onFocus.bind(this);
    this._onPageShow = this._onPageShow.bind(this);
    this._onFullscreenChange = this._onFullscreenChange.bind(this);
    this._onVisualViewportResize = this._onVisualViewportResize.bind(this);
    this._onContextLost = this._onContextLost.bind(this);
    this._onContextRestored = this._onContextRestored.bind(this);
    window.addEventListener('resize', this._onResize);
    window.addEventListener('focus', this._onFocus);
    window.addEventListener('pageshow', this._onPageShow);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    document.addEventListener('fullscreenchange', this._onFullscreenChange);
    window.visualViewport?.addEventListener?.('resize', this._onVisualViewportResize, { passive: true });
    window.visualViewport?.addEventListener?.('scroll', this._onVisualViewportResize, { passive: true });
    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);
    this._applyViewportTuning(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
  }

  _getViewportSize() {
    const w = this.canvas?.clientWidth || window.innerWidth || 1;
    const h = this.canvas?.clientHeight || window.innerHeight || 1;
    return { w: Math.max(1, w), h: Math.max(1, h) };
  }

  _syncViewportFromCanvas() {
    const { w, h } = this._getViewportSize();
    this._lastViewportWidth = w;
    this._lastViewportHeight = h;
    this._applyViewportTuning(w, h);
    this.renderer.setSize(w, h, false);
    this._composer?.setSize(w, h);
    this._bloomPass?.setSize(w, h);
  }

  _ensureViewportSync() {
    const { w, h } = this._getViewportSize();
    if (w === this._lastViewportWidth && h === this._lastViewportHeight) return;
    this._syncViewportFromCanvas();
  }

  _scheduleResizeSync(frames = 1) {
    if (this._resizeSyncRaf) {
      cancelAnimationFrame(this._resizeSyncRaf);
      this._resizeSyncRaf = 0;
    }
    let remaining = Math.max(1, frames | 0);
    const step = () => {
      this._syncViewportFromCanvas();
      remaining -= 1;
      if (remaining > 0) {
        this._resizeSyncRaf = requestAnimationFrame(step);
      } else {
        this._resizeSyncRaf = 0;
      }
    };
    this._resizeSyncRaf = requestAnimationFrame(step);
  }

  _onResize() {
    this._scheduleResizeSync(2);
  }

  _onVisibilityChange() {
    if (!document.hidden) {
      // Delay to the next frames because some browsers update fullscreen/tab
      // geometry asynchronously after visibility returns.
      this._scheduleResizeSync(3);
    }
  }

  _onFocus() {
    this._scheduleResizeSync(3);
  }

  _onPageShow() {
    this._scheduleResizeSync(3);
  }

  _onFullscreenChange() {
    this._scheduleResizeSync(4);
  }

  _onVisualViewportResize() {
    this._scheduleResizeSync(2);
  }

  _onContextLost(event) {
    // preventDefault tells the browser we want the context back (webglcontextrestored).
    event.preventDefault();
    this._contextLost = true;
    this._notifyContextListeners(this._contextLostListeners, event);
  }

  _onContextRestored(event) {
    this._contextLost = false;
    this._scheduleResizeSync(2);
    this._notifyContextListeners(this._contextRestoredListeners, event);
  }

  _notifyContextListeners(listeners, event) {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch (error) {
        console.error(error);
      }
    }
  }

  /** Calls listener when the WebGL context is lost. Returns an unsubscribe function. */
  onContextLost(listener) {
    if (typeof listener !== 'function') return () => {};
    this._contextLostListeners.add(listener);
    return () => this._contextLostListeners.delete(listener);
  }

  /** Calls listener when a lost WebGL context comes back. Returns an unsubscribe function. */
  onContextRestored(listener) {
    if (typeof listener !== 'function') return () => {};
    this._contextRestoredListeners.add(listener);
    return () => this._contextRestoredListeners.delete(listener);
  }

  isContextLost() {
    return this._contextLost || this.renderer?.getContext?.()?.isContextLost?.() === true;
  }

  /**
   * Compiles every shader the current scene and the post-processing chain need
   * before the first frame, without blocking the main thread.
   *
   * renderer.compileAsync() issues all compiles at once and polls
   * KHR_parallel_shader_compile, so the driver compiles in the background
   * while the page stays responsive. Scene materials are compiled for the
   * composer's render target (tone mapping and sRGB output happen in the final
   * pass), the final pass for the screen - the same variants the first
   * composer.render() asks for. Afterwards each program is touched once, a few
   * per task, so its first use does not stall the first frame either (this is
   * also what spreads the work when the extension is missing).
   *
   * @param {{ onProgress?: (fraction: number) => void, yieldToBrowser?: () => Promise<void> }} [options]
   * @returns {Promise<boolean>} false when the context was lost meanwhile
   */
  async warmUpShaders({ onProgress = null, yieldToBrowser = () => waitMs(0) } = {}) {
    const renderer = this.renderer;
    if (typeof renderer?.compileAsync !== 'function' || this.isContextLost()) return !this.isContextLost();

    const previousTarget = renderer.getRenderTarget();
    const pending = [];
    try {
      renderer.setRenderTarget(this._getSceneRenderTarget());
      pending.push(renderer.compileAsync(this.scene, this.camera));
      for (const { material, geometry, toScreen } of this._collectPostProcessingMaterials()) {
        renderer.setRenderTarget(toScreen ? null : this._composer.writeBuffer);
        pending.push(renderer.compileAsync(new THREE.Mesh(geometry, material), this._getWarmUpQuadCamera()));
      }
    } finally {
      renderer.setRenderTarget(previousTarget);
    }

    let compiled = false;
    const allCompiled = Promise.all(pending).then(() => {
      compiled = true;
    });
    while (!compiled) {
      if (this.isContextLost()) return false;
      onProgress?.(this._getProgramReadiness() * 0.9);
      await Promise.race([allCompiled, waitMs(SHADER_WARMUP_POLL_MS)]);
    }

    const programs = [...(renderer.info?.programs ?? [])];
    let sliceStart = performance.now();
    for (let i = 0; i < programs.length; i++) {
      if (this.isContextLost()) return false;
      programs[i].getUniforms?.();
      if (performance.now() - sliceStart > SHADER_TOUCH_SLICE_MS) {
        onProgress?.(0.9 + 0.1 * ((i + 1) / programs.length));
        await yieldToBrowser();
        sliceStart = performance.now();
      }
    }
    onProgress?.(1);
    return !this.isContextLost();
  }

  // Scene materials render into the composer's buffer, not to the screen.
  _getSceneRenderTarget() {
    return this._composer ? this._composer.readBuffer : null;
  }

  _getProgramReadiness() {
    const programs = this.renderer.info?.programs ?? [];
    if (programs.length === 0) return 1;
    let ready = 0;
    for (const program of programs) {
      if (program.isReady?.() !== false) ready++;
    }
    return ready / programs.length;
  }

  _getWarmUpQuadCamera() {
    this._warmUpQuadCamera ??= new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    return this._warmUpQuadCamera;
  }

  // Full-screen materials of the post-processing passes, with the quad geometry
  // they are drawn with and whether they draw to the screen.
  _collectPostProcessingMaterials() {
    const composer = this._composer;
    if (!composer?.passes) return [];
    const entries = [];
    composer.passes.forEach((pass, index) => {
      if (!pass?.enabled || pass === this._renderPass) return;
      const toScreen = composer.renderToScreen === true && composer.isLastEnabledPass?.(index) === true;
      const fsQuad = pass._fsQuad ?? pass.fsQuad;
      this._warmUpQuadGeometry ??= new THREE.PlaneGeometry(2, 2);
      const geometry = fsQuad?._mesh?.geometry ?? this._warmUpQuadGeometry;
      const offscreen = [
        pass.materialHighPassFilter,
        ...(Array.isArray(pass.separableBlurMaterials) ? pass.separableBlurMaterials : []),
        pass.compositeMaterial,
        pass.blendMaterial,
      ];
      for (const material of offscreen) {
        if (material?.isMaterial) entries.push({ material, geometry, toScreen: false });
      }
      if (pass.material?.isMaterial) entries.push({ material: pass.material, geometry, toScreen });
    });
    return entries;
  }

  refreshAfterVisibilityReturn() {
    this._scheduleResizeSync(2);
  }

  _applyViewportTuning(width, height) {
    const w = Math.max(1, width || 1);
    const h = Math.max(1, height || 1);
    const compact = w <= 1200 || h <= 760;
    const mobile = w <= 760 || h <= 520 || this._isMobileUserAgent;

    const pixelRatioCap = mobile ? 1.0 : compact ? 1.15 : 1.25;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));

    const fov = mobile ? 84 : compact ? 80 : this._baseCameraFov;
    this.camera.fov = fov;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    this._aimCamera.fov = fov;
    this._aimCamera.aspect = w / h;
    this._aimCamera.updateProjectionMatrix();

    const distanceScale = mobile ? 1.28 : compact ? 1.14 : 1;
    this._cameraOffset.set(
      this._baseFollowOffset.x,
      this._baseFollowOffset.y + (distanceScale - 1) * 0.25,
      this._baseFollowOffset.z * distanceScale,
    );
  }

  setCameraMode(mode) {
    if (mode === 'spectator-free' && this._cameraMode !== 'spectator-free') {
      this._syncFreeSpectatorFromCamera();
    }
    this._cameraMode = mode;
  }

  setArenaConfig(nextConfig) {
    this._arenaConfig = normalizeArenaConfig(nextConfig);
    const halfWidth = this._arenaConfig.width * 0.5;
    const halfDepth = this._arenaConfig.depth * 0.5;
    const offsetX = this._arenaConfig.visualOffset.x;
    const offsetY = this._arenaConfig.visualOffset.y;
    const offsetZ = this._arenaConfig.visualOffset.z;
    const shadowPad = Math.max(10, Math.abs(this._arenaConfig.visualOffset.x) + Math.abs(this._arenaConfig.collisionOffset.x));
    this.sunLight.shadow.camera.left = -halfWidth - shadowPad;
    this.sunLight.shadow.camera.right = halfWidth + shadowPad;
    this.sunLight.shadow.camera.top = this._arenaConfig.height + 6 + Math.abs(this._arenaConfig.visualOffset.z) + Math.abs(this._arenaConfig.collisionOffset.z);
    this.sunLight.shadow.camera.bottom = -4;
    this.sunLight.shadow.camera.updateProjectionMatrix();
    this.sunLight.position.set(offsetX + halfDepth * 0.28, offsetY + this._arenaConfig.height + 14, offsetZ + halfWidth * 0.22);
    getArenaCenterPoint(this._arenaConfig, this._cameraTarget);
    this.topGlow.position.set(offsetX, offsetY + this._arenaConfig.height - 2, offsetZ);

    if (!this._initialCameraPositioned) {
      this._initialCameraPositioned = true;
      const center = this._cameraTarget;
      const maxR = Math.min(this._arenaConfig.width * 0.5, this._arenaConfig.depth * 0.5) - 3;
      const initR = Math.min(20, Math.max(4, maxR));
      const oY = this._arenaConfig.visualOffset?.y ?? 0;
      const initY = Math.min(center.y + 4, oY + this._arenaConfig.height - 3);
      this.camera.position.set(center.x, initY, center.z + initR);
      this.camera.lookAt(center);
    }
  }

  _syncFreeSpectatorFromCamera() {
    this._freeSpectator.position.copy(this.camera.position);
    this.camera.getWorldDirection(this._tmpForward);
    this._freeSpectator.yaw = Math.atan2(this._tmpForward.x, this._tmpForward.z);
    this._freeSpectator.pitch = Math.asin(THREE.MathUtils.clamp(this._tmpForward.y, -0.98, 0.98));
  }

  prepareFreeSpectatorStart() {
    getArenaCenterPoint(this._arenaConfig, this._tmpCenter);
    const halfWidth = Math.max(2, this._arenaConfig.width * 0.5);
    const halfDepth = Math.max(2, this._arenaConfig.depth * 0.5);
    const openRadius = Math.min(8, halfWidth * 0.3, halfDepth * 0.3);
    const safeY = THREE.MathUtils.clamp(
      (this._arenaConfig.visualOffset.y ?? 0) + this._arenaConfig.height * 0.62,
      (this._arenaConfig.visualOffset.y ?? 0) + 4,
      (this._arenaConfig.visualOffset.y ?? 0) + this._arenaConfig.height - 2.2,
    );

    this._freeSpectator.position.set(
      this._tmpCenter.x,
      safeY,
      this._tmpCenter.z + openRadius,
    );
    this._freeSpectator.yaw = Math.PI;
    this._freeSpectator.pitch = -0.16;
    if (this._cameraMode === 'spectator-free') {
      this._applyFreeSpectatorPose();
    }
  }

  updateFreeSpectator(dt, controls = {}) {
    if (this._cameraMode !== 'spectator-free') return;

    const {
      yawDelta = 0,
      pitchDelta = 0,
      forward = 0,
      strafe = 0,
      rise = 0,
      boost = false,
    } = controls;

    this._freeSpectator.yaw -= yawDelta;
    this._freeSpectator.pitch = THREE.MathUtils.clamp(this._freeSpectator.pitch - pitchDelta, -1.3, 1.3);

    const cosPitch = Math.cos(this._freeSpectator.pitch);
    this._tmpForward.set(
      Math.sin(this._freeSpectator.yaw) * cosPitch,
      Math.sin(this._freeSpectator.pitch),
      Math.cos(this._freeSpectator.yaw) * cosPitch,
    ).normalize();
    this._tmpSide.crossVectors(this._tmpUp, this._tmpForward).normalize();
    this._tmpDesired.set(0, 0, 0)
      .addScaledVector(this._tmpForward, forward)
      .addScaledVector(this._tmpSide, strafe)
      .addScaledVector(this._tmpUp, rise);

    if (this._tmpDesired.lengthSq() > 1) {
      this._tmpDesired.normalize();
    }

    const moveSpeed = boost ? 24 : 14;
    this._freeSpectator.position.addScaledVector(this._tmpDesired, dt * moveSpeed);
  }

  _applyFreeSpectatorPose() {
    const cosPitch = Math.cos(this._freeSpectator.pitch);
    this._tmpForward.set(
      Math.sin(this._freeSpectator.yaw) * cosPitch,
      Math.sin(this._freeSpectator.pitch),
      Math.cos(this._freeSpectator.yaw) * cosPitch,
    ).normalize();
    this.camera.position.copy(this._freeSpectator.position);
    this._cameraTarget.copy(this._freeSpectator.position).addScaledVector(this._tmpForward, 8);
    this.camera.lookAt(this._cameraTarget);
  }

  setShake(offset) {
    this._shakeOffset.copy(offset);
  }

  setFOV(fov) {
    if (Math.abs(this.camera.fov - fov) > 0.5) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  triggerChromaticPulse(intensity = 1) {
    this._chromaticPulse = Math.max(this._chromaticPulse, THREE.MathUtils.clamp(intensity, 0, 1));
  }

  /**
   * Called from Game._updateRuntimePerformanceBudget to throttle GPU-heavy effects
   * when frame-time EMA indicates the device is under load (e.g. screen recording).
   * scale 1.0 = full quality; scale 0.58 = reduced bloom + chromatic.
   */
  setFxBudgetScale(scale) {
    this._fxBudgetScale = THREE.MathUtils.clamp(scale, 0.35, 1);
    if (!this._bloomPass) return;
    // Bloom: full strength at scale 1, 55 % at scale 0.35
    this._bloomPass.strength = this._bloomBaseStrength * THREE.MathUtils.lerp(0.55, 1.0, (this._fxBudgetScale - 0.35) / 0.65);
    // Chromatic aberration: disable below 0.72 to save the extra shader pass overhead
    if (this._chromaticPass?.uniforms?.amount) {
      const chromaticBase = 0.00022;
      this._chromaticPass.uniforms.amount.value = this._fxBudgetScale >= 0.72
        ? chromaticBase + this._chromaticPulse * 0.0018
        : 0;
    }
  }

  _updateChromaticPulse(dt) {
    this._chromaticPulse = Math.max(0, this._chromaticPulse - dt * 10);
    if (!this._chromaticPass?.uniforms?.amount) return;
    // Skip when the budget scale has disabled chromatic aberration
    if ((this._fxBudgetScale ?? 1) < 0.72) return;
    this._chromaticPass.uniforms.amount.value = 0.00022 + this._chromaticPulse * 0.0018;
  }

  updateThreatLighting(dt, cloud) {
    this._updateChromaticPulse(dt);
    const targetIntensity = cloud && cloud.health > 0 ? 1 : 0;
    const cloudPosition = cloud?.position ?? this._cameraTarget;
    this._tmpThreatLightPos.set(cloudPosition.x, cloudPosition.y + 3.8, cloudPosition.z);
    this._tmpThreatHaloPos.set(cloudPosition.x, cloudPosition.y + 1.4, cloudPosition.z);
    this.threatLight.position.lerp(this._tmpThreatLightPos, dt * 2.4);
    this.threatHalo.position.lerp(this._tmpThreatHaloPos, dt * 3.1);
    this.threatLight.intensity += ((0.92 * targetIntensity) - this.threatLight.intensity) * dt * 2.6;
    this.threatHalo.intensity += ((0.44 * targetIntensity) - this.threatHalo.intensity) * dt * 2.8;
    this.ambientLight.intensity += ((0.42 - targetIntensity * 0.06) - this.ambientLight.intensity) * dt * 1.4;
    this.fillLight.intensity += ((0.28 - targetIntensity * 0.04) - this.fillLight.intensity) * dt * 1.5;
    this.sideAccent.intensity += ((0.14 - targetIntensity * 0.03) - this.sideAccent.intensity) * dt * 1.6;
    this.magentaAccent.intensity += ((0.06 - targetIntensity * 0.02) - this.magentaAccent.intensity) * dt * 1.6;
    this._bloomPass.strength += ((0.28 + targetIntensity * 0.12) - this._bloomPass.strength) * dt * 1.8;
  }

  startFlyIn(duration = 1.2) {
    this._flyIn.active = true;
    this._flyIn.progress = 0;
    this._flyIn.duration = duration;
    this._flyIn.startPosition.copy(this.camera.position);
    this._flyIn.startTarget.copy(this._cameraTarget);
  }

  startDeathBeat(position, sourcePosition, duration = 0.46) {
    this._deathBeat.active = true;
    this._deathBeat.timer = duration;
    this._deathBeat.duration = duration;
    this._deathBeat.focus.copy(position ?? this._cameraTarget);
    this._deathBeat.source.copy(sourcePosition ?? position ?? this._cameraTarget);
    this._tmpForward.subVectors(this._deathBeat.focus, this._deathBeat.source);
    if (this._tmpForward.lengthSq() < 0.0001) this._tmpForward.set(0, 0, 1);
    this._tmpForward.normalize();
    this._deathBeat.side.crossVectors(this._tmpUp, this._tmpForward);
    if (this._deathBeat.side.lengthSq() < 0.0001) this._deathBeat.side.set(1, 0, 0);
    this._deathBeat.side.normalize();
  }

  _getFollowPose(target) {
    return buildFollowCameraPose(target, this._cameraOffset, {
      forward: this._tmpForward,
      side: this._tmpSide,
      desiredPos: this._tmpDesired,
      lookAt: this._tmpLookAt,
      lookDir: this._tmpCenter,
      up: this._tmpUp,
    });
  }

  /**
   * Where the spectator camera finds the trees to keep clear of (a function returning the arena's
   * static obstacles). Without a source the camera only keeps clear of the cloud and the fairies.
   */
  setSpectatorObstacleSource(source) {
    this._spectatorObstacleSource = typeof source === 'function' ? source : null;
    this._spectatorCapsuleAge = Infinity;
  }

  _refreshSpectatorCapsules(dt = 0) {
    this._spectatorCapsuleAge += dt;
    if (this._spectatorCapsuleAge < SPECTATOR_KEEPOUT_REFRESH_SEC) return this._spectatorCapsules;
    this._spectatorCapsuleAge = 0;
    buildKeepOutCapsules(this._spectatorObstacleSource?.() ?? [], this._spectatorCapsules);
    return this._spectatorCapsules;
  }

  _getSpectatorCeilingY() {
    return (this._arenaConfig.visualOffset?.y ?? 0) + this._arenaConfig.height - 0.6;
  }

  /** Pushes `position` out of the tree crowns, the cloud and the fairies (see spectatorCamera.js). */
  _clearSpectatorPosition(position, allEntities, cloud) {
    resolveSpectatorClearance(position, {
      capsules: this._spectatorCapsules,
      cloud,
      entities: allEntities,
      maxY: this._getSpectatorCeilingY(),
    });
  }

  /**
   * Wall and ceiling clamp for the spectator camera. If it drags the camera back into a crown
   * (a tree next to the wall), the camera goes over that crown instead of through it.
   */
  _settleSpectatorCamera() {
    this._constrainCameraToArena();
    const position = this.camera.position;
    let raised = false;
    for (const cap of this._spectatorCapsules) {
      if (isInsideCapsule(position, cap)) raised = pushOutOfCapsule(position, cap) || raised;
    }
    if (raised) position.y = Math.min(position.y, this._getSpectatorCeilingY());
  }

  _getSpectatorPose(allEntities, angle = this._spectatorAngle) {
    getSpectatorFocusPoint(allEntities, this._arenaConfig, this._tmpCenter);
    const maxOrbitR = Math.min(this._arenaConfig.width * 0.5, this._arenaConfig.depth * 0.5) - 4;
    const baseRadius = Math.min(21.5, Math.max(7.5, maxOrbitR * 0.66));
    const radius = THREE.MathUtils.clamp(baseRadius + Math.sin(angle * 1.4) * 2.8, 6.5, Math.max(6.5, maxOrbitR));
    const oY = this._arenaConfig.visualOffset?.y ?? 0;
    const orbitY = Math.min(this._tmpCenter.y + 9.5 + Math.sin(angle * 0.8) * 1.7, oY + this._arenaConfig.height - 2.4);
    this._tmpDesired.set(
      this._tmpCenter.x + Math.cos(angle) * radius,
      orbitY,
      this._tmpCenter.z + Math.sin(angle * 0.86) * (radius * 0.82),
    );
    // The orbit itself stays clear of the crowns, so the camera has no reason to cut through one.
    resolveSpectatorClearance(this._tmpDesired, { capsules: this._spectatorCapsules, maxY: this._getSpectatorCeilingY() });
    this._tmpLookAt.copy(this._tmpCenter).addScaledVector(this._tmpUp, 0.55 + Math.sin(angle * 1.2) * 0.35);
    return { desiredPos: this._tmpDesired, lookAt: this._tmpLookAt };
  }

  _constrainCameraToArena(camera = this.camera) {
    const visualOffset = this._arenaConfig.visualOffset;
    const localConfig = {
      ...this._arenaConfig,
      collisionOffset: visualOffset,
    };
    const ceilingY = visualOffset.y + this._arenaConfig.height - 0.6;
    camera.position.y = Math.min(camera.position.y, ceilingY);

    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(camera.position.y, 0.48, localConfig);
    const localX = camera.position.x - visualOffset.x;
    const localZ = camera.position.z - visualOffset.z;

    if (this._arenaConfig.shape === 'rectangular') {
      camera.position.x = visualOffset.x + THREE.MathUtils.clamp(localX, -halfWidth, halfWidth);
      camera.position.z = visualOffset.z + THREE.MathUtils.clamp(localZ, -halfDepth, halfDepth);
      return;
    }

    const radial = Math.sqrt(
      (localX * localX) / Math.max(0.001, halfWidth * halfWidth)
      + (localZ * localZ) / Math.max(0.001, halfDepth * halfDepth)
    );
    if (radial <= 0.985) return;
    const scale = 0.985 / radial;
    camera.position.x = visualOffset.x + localX * scale;
    camera.position.z = visualOffset.z + localZ * scale;
  }

  getShotCamera(target, dt = 1 / 60) {
    this._aimCamera.position.copy(this.camera.position);
    this._aimCamera.quaternion.copy(this.camera.quaternion);
    this._aimCamera.up.copy(this.camera.up);

    if (this._cameraMode === 'follow' && target && !this._deathBeat.active) {
      const pose = this._getFollowPose(target);
      if (this._flyIn.active) {
        const duration = Math.max(0.001, this._flyIn.duration);
        const nextProgress = Math.min(1, this._flyIn.progress + (dt / duration));
        const t = 1 - ((1 - nextProgress) ** 3);
        this._aimCamera.position.lerpVectors(this._flyIn.startPosition, pose.desiredPos, t);
        this._tmpLookAt ??= new THREE.Vector3();
        this._tmpLookAt.copy(target.position);
        this._tmpLookAt.y += 1.3;
        this._aimCamera.lookAt(this._tmpLookAt);
      } else {
        this._aimCamera.position.copy(pose.desiredPos);
        this._aimCamera.lookAt(pose.lookAt);
      }
      this._constrainCameraToArena(this._aimCamera);
    }

    this._aimCamera.fov = this.camera.fov;
    this._aimCamera.aspect = this.camera.aspect;
    this._aimCamera.near = this.camera.near;
    this._aimCamera.far = this.camera.far;
    this._aimCamera.updateProjectionMatrix();
    this._aimCamera.updateMatrixWorld(true);
    return this._aimCamera;
  }

  resetCameraState({ mode = this._cameraMode, allEntities = [] } = {}) {
    this._flyIn.active = false;
    this._flyIn.progress = 0;
    this._deathBeat.active = false;
    this._deathBeat.timer = 0;
    this._deathBeat.duration = 0;
    this._shakeOffset.set(0, 0, 0);
    this._spectatorAngle = 0;
    this._cameraMode = mode;

    if (Math.abs(this.camera.fov - 75) > 0.05) {
      this.camera.fov = 75;
      this.camera.updateProjectionMatrix();
    }

    if (mode === 'spectator') {
      this._spectatorCapsuleAge = Infinity;
      this._refreshSpectatorCapsules(0);
      const pose = this._getSpectatorPose(allEntities, 0);
      this.camera.position.copy(pose.desiredPos);
      this._clearSpectatorPosition(this.camera.position, allEntities, null);
      this._cameraTarget.copy(pose.lookAt);
      this.camera.lookAt(this._cameraTarget);
      this._settleSpectatorCamera();
    }

    this.camera.updateMatrixWorld(true);
    this._aimCamera.position.copy(this.camera.position);
    this._aimCamera.quaternion.copy(this.camera.quaternion);
    this._aimCamera.up.copy(this.camera.up);
    this._aimCamera.fov = this.camera.fov;
    this._aimCamera.aspect = this.camera.aspect;
    this._aimCamera.near = this.camera.near;
    this._aimCamera.far = this.camera.far;
    this._aimCamera.updateProjectionMatrix();
    this._aimCamera.updateMatrixWorld(true);
  }

  _avoidCloudCameraClipping(cloud) {
    if (!cloud?.position || !this.camera?.position) return;

    const cloudRadius = Math.max(1.4, Number(cloud.radius) || 1.8);
    const safeDistance = cloudRadius + 1.45;
    this._tmpCloudToCamera.subVectors(this.camera.position, cloud.position);
    const distSq = this._tmpCloudToCamera.lengthSq();
    if (distSq >= safeDistance * safeDistance) return;

    if (distSq < 0.0001) {
      this._tmpCloudToCamera.set(0, 0.18, 1);
    }
    this._tmpCloudToCamera.normalize();
    this.camera.position.copy(cloud.position).addScaledVector(this._tmpCloudToCamera, safeDistance);
    this.camera.position.y += 0.16;
  }

  updateCamera(dt, target, allEntities, cloud = null) {
    if (this._deathBeat.active) {
      this._deathBeat.timer = Math.max(0, this._deathBeat.timer - dt);
      const progress = 1 - (this._deathBeat.timer / Math.max(0.0001, this._deathBeat.duration));
      const arc = Math.sin(progress * Math.PI);
      this._tmpForward.subVectors(this._deathBeat.focus, this._deathBeat.source);
      if (this._tmpForward.lengthSq() < 0.0001) this._tmpForward.set(0, 0, 1);
      this._tmpForward.normalize();
      this._tmpDesired.copy(this._deathBeat.focus)
        .addScaledVector(this._tmpForward, THREE.MathUtils.lerp(-7.4, -2.6, progress))
        .addScaledVector(this._deathBeat.side, arc * 2.35)
        .addScaledVector(this._tmpUp, THREE.MathUtils.lerp(2.4, 1.0, progress));
      this.camera.position.lerp(this._tmpDesired, dt * 10.5);
      this._tmpLookAt.copy(this._deathBeat.focus)
        .addScaledVector(this._tmpForward, 0.8)
        .addScaledVector(this._tmpUp, 0.45 + arc * 0.3);
      this._cameraTarget.lerp(this._tmpLookAt, dt * 13);
      this.camera.lookAt(this._cameraTarget);
      const deathFov = THREE.MathUtils.lerp(84, 72, progress);
      if (Math.abs(this.camera.fov - deathFov) > 0.05) {
        this.camera.fov += (deathFov - this.camera.fov) * dt * 10;
        this.camera.updateProjectionMatrix();
      }
      if (this._deathBeat.timer <= 0) {
        this._deathBeat.active = false;
      }
      this.camera.position.add(this._shakeOffset);
      this._constrainCameraToArena();
      return;
    }
    if (this._cameraMode === 'spectator') {
      this._spectatorAngle += dt * SPECTATOR_ORBIT_SPEED;
      this._refreshSpectatorCapsules(dt);
      const pose = this._getSpectatorPose(allEntities, this._spectatorAngle);
      this.camera.position.lerp(this._tmpDesired, dt * 2.9);
      this._clearSpectatorPosition(this.camera.position, allEntities, cloud);

      this._cameraTarget.lerp(pose.lookAt, dt * 3.8);
      this.camera.lookAt(this._cameraTarget);
      const spectatorFov = 73 + Math.sin(this._spectatorAngle * 0.9) * 4.5;
      if (Math.abs(this.camera.fov - spectatorFov) > 0.05) {
        this.camera.fov += (spectatorFov - this.camera.fov) * dt * 3.2;
        this.camera.updateProjectionMatrix();
      }
    } else if (this._cameraMode === 'spectator-free') {
      this._applyFreeSpectatorPose();
    } else if (this._cameraMode === 'follow' && target) {
      // Dynamic FOV based on speed for extreme game feel
      const speed = target.velocity.length();
      const currentFOV = this.camera.fov;
      const targetFOV = Math.min(92, 75 + (speed / 15) * 15);
      if (Math.abs(currentFOV - targetFOV) > 0.1) {
        this.camera.fov += (targetFOV - currentFOV) * dt * 6.0;
        this.camera.updateProjectionMatrix();
      }

      const pose = this._getFollowPose(target);
      if (this._flyIn.active) {
        this._flyIn.progress = Math.min(1, this._flyIn.progress + dt / this._flyIn.duration);
        const t = 1 - ((1 - this._flyIn.progress) ** 3);
        this.camera.position.lerpVectors(this._flyIn.startPosition, pose.desiredPos, t);
        this._tmpLookAt ??= new THREE.Vector3();
        this._tmpLookAt.copy(target.position);
        this._tmpLookAt.y += 1.3;
        this._cameraTarget.lerp(this._tmpLookAt, dt * 6);
        if (this._flyIn.progress >= 1) {
          this._flyIn.active = false;
        }
      } else {
        this.camera.position.lerp(pose.desiredPos, dt * 7.5);
        this._cameraTarget.lerp(pose.lookAt, dt * 18);
      }
      this.camera.lookAt(this._cameraTarget);
    }

    // apply shake
    this.camera.position.add(this._shakeOffset);
    this._avoidCloudCameraClipping(cloud);
    if (this._cameraMode === 'spectator') {
      this._settleSpectatorCamera();
    } else if (this._cameraMode !== 'spectator-free') {
      this._constrainCameraToArena();
    }
  }

  render() {
    if (this._contextLost || this.renderer.getContext()?.isContextLost?.()) return;
    this._ensureViewportSync();
    if (this._composer) {
      this._composer.render();
      return;
    }
    this.renderer.render(this.scene, this.camera);
  }

  add(obj) { this.scene.add(obj); }
  remove(obj) { this.scene.remove(obj); }

  destroy() {
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('focus', this._onFocus);
    window.removeEventListener('pageshow', this._onPageShow);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    document.removeEventListener('fullscreenchange', this._onFullscreenChange);
    window.visualViewport?.removeEventListener?.('resize', this._onVisualViewportResize);
    window.visualViewport?.removeEventListener?.('scroll', this._onVisualViewportResize);
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored, false);
    if (this._resizeSyncRaf) {
      cancelAnimationFrame(this._resizeSyncRaf);
      this._resizeSyncRaf = 0;
    }
    this.renderer.dispose();
  }
}
