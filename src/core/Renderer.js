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
import { installBloomPrefilter } from './bloomPrefilter.js';
import { DEV_TOOLS } from '../buildFlags.js';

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

// Fly-in (round start, respawn): the camera flies in looking at the fairy herself, this high above
// her position. Normal follow play looks 12 m down her aim line instead (buildFollowCameraPose).
const FLY_IN_LOOK_HEIGHT = 1.3;
// From this share of the fly-in on, the look point turns from the fairy to the aim line, so the
// fly-in ends already looking where follow play looks. Switching only at the very end swung the
// view 24-45° in a single frame at every round start and respawn.
const FLY_IN_AIM_BLEND_START = 0.5;
// How tightly the look point follows: the fly-in's loose value at first, follow play's at the end.
const FLY_IN_LOOK_FOLLOW = 6;
const FOLLOW_LOOK_FOLLOW = 18;

/** 0 until FLY_IN_AIM_BLEND_START of the fly-in, then an ease-in-out up to 1 at its end. */
export function getFlyInAimBlend(progress) {
  const x = THREE.MathUtils.clamp((progress - FLY_IN_AIM_BLEND_START) / (1 - FLY_IN_AIM_BLEND_START), 0, 1);
  return x * x * (3 - 2 * x);
}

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
// Background compiles (a quality switch while the game runs) touch programs in short slices.
const BACKGROUND_TOUCH_SLICE_MS = 6;
const BACKGROUND_POLL_MS = 16;

const BLOOM_BASE_STRENGTH = 0.46;
const CHROMATIC_BASE_AMOUNT = 0.00022;
// LOW drops the warm rim light and the pink halo at the cloud; a little more ambient light
// keeps the overall brightness of the scene where it was.
const REDUCED_LIGHT_AMBIENT_BOOST = 0.07;

/**
 * Rendering setup of the default (HIGH) tier; see QUALITY_TIERS in QualityManager.js.
 * Only the fields used by the renderer matter here.
 */
const DEFAULT_RENDER_QUALITY = Object.freeze({
  id: 'high',
  postProcessing: true,
  bloomResolutionScale: 1,
  glassTransmission: true,
  lightSet: 'full',
  pixelRatioCap: null,
  pixelBudget: null,
});

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeRenderQuality(settings = {}) {
  const source = settings ?? {};
  const scale = Number(source.bloomResolutionScale);
  const cap = Number(source.pixelRatioCap);
  const budget = Number(source.pixelBudget);
  return {
    id: typeof source.id === 'string' ? source.id : DEFAULT_RENDER_QUALITY.id,
    postProcessing: source.postProcessing !== false,
    bloomResolutionScale: Number.isFinite(scale) && scale > 0 ? Math.min(1, scale) : 1,
    glassTransmission: source.glassTransmission !== false,
    lightSet: source.lightSet === 'reduced' ? 'reduced' : 'full',
    pixelRatioCap: source.pixelRatioCap != null && Number.isFinite(cap) && cap > 0 ? cap : null,
    pixelBudget: source.pixelBudget != null && Number.isFinite(budget) && budget > 0 ? budget : null,
  };
}

/**
 * Settings that change shader programs. Switching any of them makes three.js build new
 * programs, so the renderer compiles them in the background before switching.
 * - postProcessing: scene into the composer's buffer vs straight into the canvas (other
 *   output colour space / tone mapping in every program key)
 * - lightSet: number of lights is compiled into every lit program
 * - glassTransmission: trunk material (transmission vs look-alike)
 */
function getRenderPipeline(quality) {
  return {
    postProcessing: quality.postProcessing,
    lightSet: quality.lightSet,
    glassTransmission: quality.glassTransmission,
  };
}

function getRenderPipelineKey(pipeline) {
  return `${pipeline.postProcessing ? 'post' : 'direct'}|${pipeline.lightSet}|${pipeline.glassTransmission ? 'transmission' : 'lookalike'}`;
}

/**
 * Drawing-buffer pixel ratio: the device pixel ratio, capped by the viewport class and the
 * quality tier, and lowered further when the tier has a pixel budget.
 */
export function computeRenderPixelRatio({ devicePixelRatio = 1, viewportCap = 1.25, width = 1, height = 1, quality = DEFAULT_RENDER_QUALITY } = {}) {
  let ratio = Math.min(devicePixelRatio || 1, viewportCap);
  if (quality?.pixelRatioCap != null) ratio = Math.min(ratio, quality.pixelRatioCap);
  if (quality?.pixelBudget != null) {
    const cssPixels = Math.max(1, width) * Math.max(1, height);
    ratio = Math.min(ratio, Math.max(0.5, Math.sqrt(quality.pixelBudget / cssPixels)));
  }
  return ratio;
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
    // The composer keeps the pixel ratio the renderer had when it was created; the HIGH tier
    // keeps it that way (its look is the reference), lower tiers cap it.
    this._composerBasePixelRatio = this._composer._pixelRatio ?? this.renderer.getPixelRatio();
    this._composer.setSize(canvas.clientWidth, canvas.clientHeight);
    this._renderPass = new RenderPass(this.scene, this.camera);
    this._bloomPass = new UnrealBloomPass(
      new THREE.Vector2(canvas.clientWidth, canvas.clientHeight),
      BLOOM_BASE_STRENGTH,
      0.4,
      0.9,
    );
    // Reads every scene pixel into the bloom also when the bloom runs coarser than half size
    // (MEDIUM, high-DPI HIGH); see bloomPrefilter.js. Sized in _syncComposerSize().
    this._bloomPrefilter = installBloomPrefilter(this._bloomPass);
    this._chromaticPass = new ShaderPass(RGBShiftShader);
    this._chromaticPass.uniforms.amount.value = CHROMATIC_BASE_AMOUNT;
    this._chromaticPulse = 0;
    this._composer.addPass(this._renderPass);
    this._composer.addPass(this._bloomPass);
    this._composer.addPass(this._chromaticPass);

    this._bloomBaseStrength = BLOOM_BASE_STRENGTH;

    // Quality tier (see QualityManager.js). _quality holds the settings applied right away
    // (pixel ratio, bloom resolution); _pipeline the program-changing part currently in use.
    this._quality = normalizeRenderQuality(DEFAULT_RENDER_QUALITY);
    this._pipeline = getRenderPipeline(this._quality);
    this._pendingPipeline = null;
    this._qualityToken = 0;
    this._compiledPipelineKeys = new Set();
    this._pipelineCompiles = new Map();
    this._sceneQualityListeners = new Set();
    this._ambientBoost = 0;

    // lights
    // (Three more point lights - a top glow and two weak accents - used to sit here. With the
    // physically based falloff their light hardly reached a surface: removing them changes no
    // pixel by more than 2/255, and each one cost a lighting loop iteration per fragment.)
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

    // Dropped on the LOW tier (lightSet 'reduced').
    const warmRim = new THREE.DirectionalLight(0xffb1d7, 0.24);
    warmRim.position.set(9, 12, -2);
    this.scene.add(warmRim);
    this.warmRim = warmRim;

    this.threatLight = new THREE.PointLight(0xc8f3ff, 0.24, 50, 1.55);
    this.threatLight.position.set(0, 10, 0);
    this.scene.add(this.threatLight);

    // Dropped on the LOW tier (lightSet 'reduced').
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
    this._tmpFlyInLook = new THREE.Vector3();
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
    this._syncComposerSize(w, h);
  }

  _syncComposerSize(w, h) {
    const composer = this._composer;
    if (!composer) return;
    const quality = this._quality;
    const ratio = quality.pixelRatioCap == null && quality.pixelBudget == null
      ? this._composerBasePixelRatio
      : Math.min(this._composerBasePixelRatio, this.renderer.getPixelRatio());
    if (composer._pixelRatio !== ratio) composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    const scale = quality.bloomResolutionScale;
    this._bloomPass?.setSize(scale === 1 ? w : Math.max(1, Math.round(w * scale)), scale === 1 ? h : Math.max(1, Math.round(h * scale)));
    const sceneTarget = composer.renderTarget1;
    if (sceneTarget) this._bloomPrefilter?.update(sceneTarget.width, sceneTarget.height);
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
   * renderer.compile() issues all compiles at once; with KHR_parallel_shader_compile
   * the driver compiles in the background while the page stays responsive and
   * the readiness of every program is polled. Scene materials are compiled for
   * the render target the active quality tier draws into (the composer's buffer,
   * or the canvas when post-processing is off), the post-processing passes for
   * their targets - the same variants the first frame asks for. Afterwards each
   * program is touched once, a few per task, so its first use does not stall the
   * first frame either (this is also what spreads the work when the extension is
   * missing).
   *
   * `extraQualities`: further tier settings whose programs are compiled as well,
   * so a later switch to them costs no compile (e.g. MEDIUM's trunk look-alike).
   *
   * @param {{ onProgress?: (fraction: number) => void, yieldToBrowser?: () => Promise<void>, extraQualities?: object[] }} [options]
   * @returns {Promise<boolean>} false when the context was lost meanwhile
   */
  async warmUpShaders({ onProgress = null, yieldToBrowser = () => waitMs(0), extraQualities = [] } = {}) {
    const renderer = this.renderer;
    if (typeof renderer?.compile !== 'function' || this.isContextLost()) return !this.isContextLost();

    const pipelines = [this._pipeline, ...extraQualities.map((quality) => getRenderPipeline(normalizeRenderQuality(quality)))];
    const compiledKeys = [];
    for (const pipeline of pipelines) {
      const key = getRenderPipelineKey(pipeline);
      if (compiledKeys.includes(key)) continue;
      compiledKeys.push(key);
      this._compilePipelinePrograms(pipeline);
    }

    while (this._getProgramReadiness() < 1) {
      if (this.isContextLost()) return false;
      onProgress?.(this._getProgramReadiness() * 0.9);
      await waitMs(SHADER_WARMUP_POLL_MS);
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
    for (const key of compiledKeys) this._compiledPipelineKeys.add(key);
    onProgress?.(1);
    return !this.isContextLost();
  }

  /**
   * Starts compiling (without waiting) the post-processing programs of the current tier. They
   * need neither the scene nor the models, so the loader calls this right after the renderer is
   * made and they compile while the models still download; warmUpShaders() then finds them done.
   * Nothing new is created here: each material compiles on its pass's own full-screen quad, with
   * the scene camera (the camera plays no part in a program). three.js gives every new object an
   * id from Math.random(), and the cover and video tools seed it to get the same arena every
   * time, so nothing may be created before the arena is laid out (see Game.createActors).
   */
  precompilePostProcessing() {
    const renderer = this.renderer;
    if (!this._pipeline.postProcessing || typeof renderer?.compile !== 'function' || this.isContextLost()) return;
    const previousTarget = renderer.getRenderTarget();
    try {
      for (const { material, quad, toScreen } of this._collectPostProcessingMaterials({ fallbackGeometry: false })) {
        if (!quad) continue;
        const shown = quad.material;
        quad.material = material;
        try {
          renderer.setRenderTarget(toScreen ? null : this._composer.writeBuffer);
          renderer.compile(quad, this.camera);
        } finally {
          quad.material = shown;
        }
      }
    } finally {
      renderer.setRenderTarget(previousTarget);
    }
  }

  // Scene materials render into the composer's buffer, or into the canvas without post-processing.
  _getSceneRenderTarget(pipeline = this._pipeline) {
    return pipeline.postProcessing && this._composer ? this._composer.readBuffer : null;
  }

  /**
   * Compiles (without waiting) the programs `pipeline` needs: switches the scene to it for the
   * duration of renderer.compile() and back, nothing is drawn. Returns the programs it created.
   */
  _compilePipelinePrograms(pipeline) {
    const renderer = this.renderer;
    if (pipeline.lightSet !== this._pipeline.lightSet) {
      return this._compileUnits(pipeline, this._collectCompileUnits(pipeline), 0).programs;
    }
    const before = new Set(renderer.info?.programs ?? []);
    const current = this._pipeline;
    const switching = getRenderPipelineKey(pipeline) !== getRenderPipelineKey(current);
    const previousTarget = renderer.getRenderTarget();
    try {
      if (switching) this._setPipelineState(pipeline, { lights: false });
      renderer.setRenderTarget(this._getSceneRenderTarget(pipeline));
      renderer.compile(this.scene, this.camera);
      if (pipeline.postProcessing) {
        for (const { material, geometry, toScreen } of this._collectPostProcessingMaterials()) {
          renderer.setRenderTarget(toScreen ? null : this._composer.writeBuffer);
          renderer.compile(new THREE.Mesh(geometry, material), this._getWarmUpQuadCamera());
        }
      }
    } finally {
      renderer.setRenderTarget(previousTarget);
      if (switching) this._setPipelineState(current, { lights: false });
    }
    return (renderer.info?.programs ?? []).filter((program) => !before.has(program));
  }

  /**
   * Stand-in scene to compile `pipeline`'s programs against: copies of the scene's lights in the
   * tier's light set (three.js keys lit programs by the number of lights of each kind) and the
   * scene's fog and environment. The scene's own lights - and the light state its frames are
   * drawn with - stay untouched, so frames between compile slices do not re-check every lit
   * material.
   */
  _getCompileScene(pipeline) {
    const scene = (this._compileScene ??= new THREE.Scene());
    const copies = (this._compileLightCopies ??= new Map());
    const dropped = [this.warmRim, this.threatHalo];
    const reduced = pipeline.lightSet === 'reduced';
    scene.fog = this.scene.fog;
    scene.environment = this.scene.environment;
    scene.clear();
    this.scene.traverse((object) => {
      if (!object.isLight) return;
      if (dropped.includes(object) ? reduced : !object.visible) return;
      let copy = copies.get(object);
      if (!copy) {
        copy = object.clone(false);
        copies.set(object, copy);
      }
      copy.visible = true;
      scene.add(copy);
    });
    return scene;
  }

  // Everything renderer.compile() is called for when compiling a pipeline: each drawable object
  // of the scene and, with post-processing, the passes' full-screen materials.
  _collectCompileUnits(pipeline) {
    const units = [];
    const sceneTarget = () => this._getSceneRenderTarget(pipeline);
    this.scene.traverse((object) => {
      if (object.isMesh || object.isPoints || object.isLine || object.isSprite) {
        units.push({ object, camera: this.camera, scene: null, target: sceneTarget });
      }
    });
    if (pipeline.postProcessing) {
      for (const { material, geometry, toScreen } of this._collectPostProcessingMaterials()) {
        const quad = new THREE.Mesh(geometry, material);
        units.push({ object: quad, camera: this._getWarmUpQuadCamera(), scene: quad, target: () => (toScreen ? null : this._composer.writeBuffer) });
      }
    }
    return units;
  }

  /**
   * Compiles units from `start` on in `pipeline`'s state, nothing is drawn. Stops after
   * `sliceMs` or, with `oneProgram`, right after a unit created a new program.
   * @returns {{ next: number, programs: object[] }} the next unit and the programs created
   */
  _compileUnits(pipeline, units, start, { sliceMs = Infinity, oneProgram = false } = {}) {
    const renderer = this.renderer;
    const programs = renderer.info?.programs ?? [];
    const before = new Set(programs);
    const sliceStart = performance.now();
    const current = this._pipeline;
    const switching = getRenderPipelineKey(pipeline) !== getRenderPipelineKey(current);
    const previousTarget = renderer.getRenderTarget();
    const compileScene = this._getCompileScene(pipeline);
    let index = start;
    try {
      if (switching) this._setPipelineState(pipeline, { lights: false });
      while (index < units.length) {
        const unit = units[index++];
        // left the scene since the units were collected (e.g. a finished effect): skip
        if (unit.scene === null && !unit.object.parent) continue;
        const countBefore = programs.length;
        renderer.setRenderTarget(unit.target());
        renderer.compile(unit.object, unit.camera, unit.scene ?? compileScene);
        if (oneProgram && programs.length > countBefore) break;
        if (performance.now() - sliceStart >= sliceMs) break;
      }
    } finally {
      renderer.setRenderTarget(previousTarget);
      if (switching) this._setPipelineState(current, { lights: false });
    }
    return { next: index, programs: programs.filter((program) => !before.has(program)) };
  }

  // Waits until the given programs are compiled (polling KHR_parallel_shader_compile), then
  // touches them in short slices so their first draw does not block on link / uniform lookup.
  async _waitForPrograms(programs, sliceMs = BACKGROUND_TOUCH_SLICE_MS, pollMs = SHADER_WARMUP_POLL_MS) {
    const alive = (program) => program && program.program !== undefined && program.usedTimes !== 0;
    const isReady = (program) => {
      try {
        return !alive(program) || program.isReady?.() !== false;
      } catch {
        return true;
      }
    };
    while (!programs.every(isReady)) {
      if (this.isContextLost()) return false;
      await waitMs(pollMs);
    }
    let sliceStart = performance.now();
    for (const program of programs) {
      if (this.isContextLost()) return false;
      if (!alive(program)) continue;
      try {
        program.getUniforms?.();
        program.getAttributes?.();
      } catch (error) {
        console.error(error);
      }
      if (performance.now() - sliceStart > sliceMs) {
        await waitMs(0);
        sliceStart = performance.now();
      }
    }
    return !this.isContextLost();
  }

  /**
   * Background version of _compilePipelinePrograms() for a running game: compiles the scene
   * object by object in slices of at most `sliceMs`, yielding to the browser in between, and
   * keeps one new program in flight at a time - the next compile starts once the driver
   * finished the previous one and it was touched. A program the game itself needs meanwhile
   * (a new effect) therefore never queues behind a batch of ~25 compiles. Frames rendered in
   * between still use the current tier.
   * @returns {Promise<object[]|null>} the programs it created, null when the context was lost
   */
  async _compilePipelineProgramsInSlices(pipeline, sliceMs = BACKGROUND_TOUCH_SLICE_MS) {
    const units = this._collectCompileUnits(pipeline);
    const created = [];
    let index = 0;
    while (index < units.length) {
      if (this.isContextLost()) return null;
      const { next, programs } = this._compileUnits(pipeline, units, index, { sliceMs, oneProgram: true });
      index = next;
      if (programs.length > 0) {
        created.push(...programs);
        if (!(await this._waitForPrograms(programs, sliceMs, BACKGROUND_POLL_MS))) return null;
      } else if (index < units.length) {
        await waitMs(0);
      }
    }
    return created;
  }

  _preparePipeline(pipeline) {
    const key = getRenderPipelineKey(pipeline);
    if (this._compiledPipelineKeys.has(key)) return Promise.resolve(true);
    const inFlight = this._pipelineCompiles.get(key);
    if (inFlight) return inFlight;
    const promise = this._compilePipelineProgramsInSlices(pipeline)
      .then((programs) => programs !== null && !this.isContextLost())
      .catch((error) => {
        console.error(error);
        return false;
      })
      .then((ok) => {
        this._pipelineCompiles.delete(key);
        if (ok) this._compiledPipelineKeys.add(key);
        return ok;
      });
    this._pipelineCompiles.set(key, promise);
    return promise;
  }

  // Puts output settings, scene materials (via listeners) and, with `lights`, the light set into
  // `pipeline`'s state. Compiles leave the scene's lights alone (see _getCompileScene()).
  _setPipelineState(pipeline, { lights = true } = {}) {
    if (lights) {
      const fullLights = pipeline.lightSet !== 'reduced';
      if (this.warmRim) this.warmRim.visible = fullLights;
      if (this.threatHalo) this.threatHalo.visible = fullLights;
    }
    // Without post-processing the scene is drawn straight into the canvas. The composer chain
    // writes linear values to the screen (its last pass neither tone maps nor encodes), so the
    // direct path does the same to keep every colour where it was.
    const toneMapping = pipeline.postProcessing ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    const colorSpace = pipeline.postProcessing ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;
    if (this.renderer.toneMapping !== toneMapping) this.renderer.toneMapping = toneMapping;
    if (this.renderer.outputColorSpace !== colorSpace) {
      // The public setter also re-assigns gl.drawingBufferColorSpace, which is 'srgb' for both
      // values; the private field avoids touching the context during temporary switches.
      if ('_outputColorSpace' in this.renderer) this.renderer._outputColorSpace = colorSpace;
      else this.renderer.outputColorSpace = colorSpace;
    }
    this._notifySceneQuality({ glassTransmission: pipeline.glassTransmission });
  }

  _applyPipeline(pipeline) {
    this._setPipelineState(pipeline);
    this._pipeline = pipeline;
    this._ambientBoost = pipeline.lightSet === 'reduced' ? REDUCED_LIGHT_AMBIENT_BOOST : 0;
    this._compiledPipelineKeys.add(getRenderPipelineKey(pipeline));
    if (!pipeline.postProcessing) this._releasePostProcessingTargets();
  }

  // Frees the GPU memory of the composer and bloom buffers while post-processing is off
  // (three.js allocates them again on their next use).
  _releasePostProcessingTargets() {
    const targets = [
      this._composer?.renderTarget1,
      this._composer?.renderTarget2,
      this._bloomPass?.renderTargetBright,
      ...(this._bloomPass?.renderTargetsHorizontal ?? []),
      ...(this._bloomPass?.renderTargetsVertical ?? []),
    ];
    for (const target of targets) target?.dispose?.();
  }

  _notifySceneQuality(state) {
    for (const listener of [...this._sceneQualityListeners]) {
      try {
        listener(state);
      } catch (error) {
        console.error(error);
      }
    }
  }

  /**
   * listener({ glassTransmission }) applies scene-side quality settings (materials owned by
   * other modules). It is also called for a moment while programs of another tier compile.
   * Returns an unsubscribe function.
   */
  onSceneQualityChange(listener) {
    if (typeof listener !== 'function') return () => {};
    this._sceneQualityListeners.add(listener);
    return () => this._sceneQualityListeners.delete(listener);
  }

  /** Re-sends the current scene-side settings (after the objects they apply to were built). */
  syncSceneQuality() {
    this._notifySceneQuality({ glassTransmission: this._pipeline.glassTransmission });
  }

  /**
   * Applies a quality tier (see QUALITY_TIERS in QualityManager.js). Pixel ratio and bloom
   * resolution change at once. Settings that change shader programs (post-processing on/off,
   * light set, trunk material) switch only after their programs were compiled in the
   * background, unless they were compiled before or `deferPrograms` is false (start-up, before
   * the shader warm-up).
   * @returns {Promise<boolean>} true once the tier is fully in effect, false when superseded
   *   by a later call or when the context was lost
   */
  setQuality(settings, { deferPrograms = true } = {}) {
    this._quality = normalizeRenderQuality(settings);
    const token = ++this._qualityToken;
    if (this._lastViewportWidth > 0) this._syncViewportFromCanvas();
    else this._applyViewportTuning(this.canvas?.clientWidth || window.innerWidth, this.canvas?.clientHeight || window.innerHeight);

    const pipeline = getRenderPipeline(this._quality);
    const key = getRenderPipelineKey(pipeline);
    if (key === getRenderPipelineKey(this._pipeline)) {
      this._pendingPipeline = null;
      return Promise.resolve(true);
    }
    if (!deferPrograms || this._compiledPipelineKeys.has(key) || this.isContextLost()) {
      this._pendingPipeline = null;
      this._applyPipeline(pipeline);
      return Promise.resolve(!this.isContextLost());
    }
    this._pendingPipeline = pipeline;
    return this._preparePipeline(pipeline).then((ok) => {
      if (token !== this._qualityToken) return false;
      this._pendingPipeline = null;
      if (!ok || this.isContextLost()) return false;
      this._applyPipeline(pipeline);
      return true;
    });
  }

  /** Compiles the programs of a tier in the background without switching to it. */
  prepareQuality(settings) {
    if (this.isContextLost()) return Promise.resolve(false);
    return this._preparePipeline(getRenderPipeline(normalizeRenderQuality(settings)));
  }

  /** True while a tier switch waits for its programs or programs compile in the background. */
  isQualityTransitionPending() {
    return this._pendingPipeline !== null || this._pipelineCompiles.size > 0;
  }

  /** The tier settings last passed to setQuality() (pipeline part possibly still pending). */
  getQuality() {
    return { ...this._quality };
  }

  isPostProcessingEnabled() {
    return this._pipeline.postProcessing === true;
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
  // they are drawn with, the pass's own quad mesh and whether they draw to the screen.
  // `fallbackGeometry: false` creates no stand-in quad geometry (precompilePostProcessing).
  _collectPostProcessingMaterials({ fallbackGeometry = true } = {}) {
    const composer = this._composer;
    if (!composer?.passes) return [];
    const entries = [];
    composer.passes.forEach((pass, index) => {
      if (!pass?.enabled || pass === this._renderPass) return;
      const toScreen = composer.renderToScreen === true && composer.isLastEnabledPass?.(index) === true;
      const fsQuad = pass._fsQuad ?? pass.fsQuad;
      if (fallbackGeometry) this._warmUpQuadGeometry ??= new THREE.PlaneGeometry(2, 2);
      const quad = fsQuad?._mesh ?? null;
      const geometry = quad?.geometry ?? this._warmUpQuadGeometry;
      const offscreen = [
        pass.materialHighPassFilter,
        ...(Array.isArray(pass.separableBlurMaterials) ? pass.separableBlurMaterials : []),
        pass.compositeMaterial,
        pass.blendMaterial,
      ];
      for (const material of offscreen) {
        if (material?.isMaterial) entries.push({ material, geometry, quad, toScreen: false });
      }
      if (pass.material?.isMaterial) entries.push({ material: pass.material, geometry, quad, toScreen });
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
    this.renderer.setPixelRatio(computeRenderPixelRatio({
      devicePixelRatio: window.devicePixelRatio || 1,
      viewportCap: pixelRatioCap,
      width: w,
      height: h,
      quality: this._quality,
    }));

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
    if (!DEV_TOOLS) return; // the free-fly camera is a developer tool
    this._freeSpectator.position.copy(this.camera.position);
    this.camera.getWorldDirection(this._tmpForward);
    this._freeSpectator.yaw = Math.atan2(this._tmpForward.x, this._tmpForward.z);
    this._freeSpectator.pitch = Math.asin(THREE.MathUtils.clamp(this._tmpForward.y, -0.98, 0.98));
  }

  prepareFreeSpectatorStart() {
    if (!DEV_TOOLS) return; // the free-fly camera is a developer tool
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
    if (!DEV_TOOLS) return; // the free-fly camera is a developer tool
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
    if (!DEV_TOOLS) return; // the free-fly camera is a developer tool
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

  _updateChromaticPulse(dt) {
    this._chromaticPulse = Math.max(0, this._chromaticPulse - dt * 10);
    if (!this._chromaticPass?.uniforms?.amount) return;
    this._chromaticPass.uniforms.amount.value = CHROMATIC_BASE_AMOUNT + this._chromaticPulse * 0.0018;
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
    this.ambientLight.intensity += ((0.42 - targetIntensity * 0.06 + this._ambientBoost) - this.ambientLight.intensity) * dt * 1.4;
    this.fillLight.intensity += ((0.28 - targetIntensity * 0.04) - this.fillLight.intensity) * dt * 1.5;
    // The bloom strength starts from its base value every frame and leans a little towards the
    // threat level (what the former per-frame FX budget call plus this line did at full budget).
    this._bloomPass.strength = this._bloomBaseStrength;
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

  /**
   * Where the camera looks at `progress` (0..1) of the fly-in: the fairy herself, turning over the
   * last part of the flight to the follow pose's look point (`followLookAt`). Returns a reused vector.
   */
  _getFlyInLookTarget(target, followLookAt, progress) {
    this._tmpFlyInLook ??= new THREE.Vector3();
    this._tmpFlyInLook.copy(target.position);
    this._tmpFlyInLook.y += FLY_IN_LOOK_HEIGHT;
    return this._tmpFlyInLook.lerp(followLookAt, getFlyInAimBlend(progress));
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
        this._aimCamera.lookAt(this._getFlyInLookTarget(target, pose.lookAt, nextProgress));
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
        const lookFollow = THREE.MathUtils.lerp(FLY_IN_LOOK_FOLLOW, FOLLOW_LOOK_FOLLOW, getFlyInAimBlend(this._flyIn.progress));
        this._cameraTarget.lerp(this._getFlyInLookTarget(target, pose.lookAt, this._flyIn.progress), dt * lookFollow);
        if (this._flyIn.progress >= 1) {
          this._flyIn.active = false;
        }
      } else {
        this.camera.position.lerp(pose.desiredPos, dt * 7.5);
        this._cameraTarget.lerp(pose.lookAt, dt * FOLLOW_LOOK_FOLLOW);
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
    if (this._composer && this._pipeline.postProcessing) {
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
