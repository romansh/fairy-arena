import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ARENA_RADIUS, ARENA_HEIGHT } from '../constants.js';
import { DEFAULT_ARENA_CONFIG, normalizeArenaConfig } from './ArenaConfig.js';
import { getArenaHalfExtentsAtHeight } from './Physics.js';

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
  const minY = getArenaCenterPoint(arenaConfig, new THREE.Vector3()).y;
  target.y = Math.max(target.y, minY);
  return target;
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
    lookAt.addScaledVector(target.getLookDirection(lookDir), 4.2);
  }
  lookAt.y += 1.02;

  return { desiredPos, lookAt };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xa7bccd, 0.0082);
    this.scene.background = new THREE.Color(0xaebfd1);

    this.camera = new THREE.PerspectiveCamera(75, canvas.clientWidth / canvas.clientHeight, 0.1, 200);
    this.camera.position.set(0, 12, 20);
    this.camera.lookAt(0, 5, 0);
    this._initialCameraPositioned = false;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight);
    const isMobile = /Mobi|Android/i.test(navigator.userAgent);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.0 : 1.25));
    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Keep a bright arena, but preserve local contrast for neon accents and characters.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this._composer = new EffectComposer(this.renderer);
    this._composer.setSize(canvas.clientWidth, canvas.clientHeight);
    this._renderPass = new RenderPass(this.scene, this.camera);
    this._bloomPass = new UnrealBloomPass(
      new THREE.Vector2(canvas.clientWidth, canvas.clientHeight),
      0.34,
      0.48,
      0.98,
    );
    this._composer.addPass(this._renderPass);
    this._composer.addPass(this._bloomPass);

    // lights
    this.ambientLight = new THREE.AmbientLight(0xe2edf8, 0.48);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight(0xf2f7ff, 0.84);
    this.sunLight.position.set(10, 25, 8);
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

    const fillLight = new THREE.HemisphereLight(0xe4f5ff, 0x5d7184, 0.32);
    this.scene.add(fillLight);
    this.fillLight = fillLight;

    const rimLight = new THREE.DirectionalLight(0x48d6ff, 0.72);
    rimLight.position.set(-8, 15, -10);
    this.scene.add(rimLight);
    this.rimLight = rimLight;

    const warmRim = new THREE.DirectionalLight(0xffd6a6, 0.16);
    warmRim.position.set(7, 11, -4);
    this.scene.add(warmRim);
    this.warmRim = warmRim;

    const topGlow = new THREE.PointLight(0x9ee7ff, 0.18, 82, 2.4);
    topGlow.position.set(0, 16, 0);
    this.scene.add(topGlow);
    this.topGlow = topGlow;

    const sideAccent = new THREE.PointLight(0x00d2ff, 0.18, 42, 1.8);
    sideAccent.position.set(-12, 8, 10);
    this.scene.add(sideAccent);
    this.sideAccent = sideAccent;

    const magentaAccent = new THREE.PointLight(0xff77cc, 0.08, 32, 2.1);
    magentaAccent.position.set(9, 6, -8);
    this.scene.add(magentaAccent);
    this.magentaAccent = magentaAccent;

    this.threatLight = new THREE.PointLight(0xb8f7ff, 0.22, 52, 1.6);
    this.threatLight.position.set(0, 10, 0);
    this.scene.add(this.threatLight);

    this.threatHalo = new THREE.PointLight(0x63d9ff, 0.14, 30, 1.9);
    this.threatHalo.position.set(0, 5.5, 0);
    this.scene.add(this.threatHalo);

    // camera state
    this._cameraMode = 'spectator';
    this._cameraTarget = new THREE.Vector3(0, 5, 0);
    this._cameraOffset = new THREE.Vector3(0.88, 1.88, 3.2);

    // reusable vectors to avoid per-frame allocations
    this._tmpForward = new THREE.Vector3();
    this._tmpSide = new THREE.Vector3();
    this._tmpDesired = new THREE.Vector3();
    this._tmpLookAt = new THREE.Vector3();
    this._tmpCenter = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3(0, 1, 0);
    this._spectatorAngle = 0;
    this._freeSpectator = {
      position: new THREE.Vector3(0, 12, 20),
      yaw: Math.PI,
      pitch: -0.18,
    };
    this._shakeOffset = new THREE.Vector3();
    this._flyIn = { active: false, progress: 0, duration: 1.2, startPosition: new THREE.Vector3() };
    this._arenaConfig = normalizeArenaConfig(DEFAULT_ARENA_CONFIG);

    this._onResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onResize);
  }

  _onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this._composer?.setSize(w, h);
    this._bloomPass?.setSize(w, h);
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

  updateThreatLighting(dt, cloud) {
    const targetIntensity = cloud && cloud.health > 0 ? 1 : 0;
    const cloudPosition = cloud?.position ?? this._cameraTarget;
    this.threatLight.position.lerp(new THREE.Vector3(cloudPosition.x, cloudPosition.y + 3.8, cloudPosition.z), dt * 2.4);
    this.threatHalo.position.lerp(new THREE.Vector3(cloudPosition.x, cloudPosition.y + 1.4, cloudPosition.z), dt * 3.1);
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

  _constrainCameraToArena() {
    const visualOffset = this._arenaConfig.visualOffset;
    const localConfig = {
      ...this._arenaConfig,
      collisionOffset: visualOffset,
    };
    const ceilingY = visualOffset.y + this._arenaConfig.height - 0.6;
    this.camera.position.y = Math.min(this.camera.position.y, ceilingY);

    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(this.camera.position.y, 0.48, localConfig);
    const localX = this.camera.position.x - visualOffset.x;
    const localZ = this.camera.position.z - visualOffset.z;

    if (this._arenaConfig.shape === 'rectangular') {
      this.camera.position.x = visualOffset.x + THREE.MathUtils.clamp(localX, -halfWidth, halfWidth);
      this.camera.position.z = visualOffset.z + THREE.MathUtils.clamp(localZ, -halfDepth, halfDepth);
      return;
    }

    const radial = Math.sqrt(
      (localX * localX) / Math.max(0.001, halfWidth * halfWidth)
      + (localZ * localZ) / Math.max(0.001, halfDepth * halfDepth)
    );
    if (radial <= 0.985) return;
    const scale = 0.985 / radial;
    this.camera.position.x = visualOffset.x + localX * scale;
    this.camera.position.z = visualOffset.z + localZ * scale;
  }

  updateCamera(dt, target, allEntities) {
    if (this._cameraMode === 'spectator') {
      this._spectatorAngle += dt * 0.3;
      getSpectatorFocusPoint(allEntities, this._arenaConfig, this._tmpCenter);
      const maxOrbitR = Math.min(this._arenaConfig.width * 0.5, this._arenaConfig.depth * 0.5) - 4;
      const radius = Math.min(18, Math.max(4, maxOrbitR));
      const oY = this._arenaConfig.visualOffset?.y ?? 0;
      const orbitY = Math.min(this._tmpCenter.y + 8, oY + this._arenaConfig.height - 3);
      this._tmpDesired.set(
        this._tmpCenter.x + Math.cos(this._spectatorAngle) * radius,
        orbitY,
        this._tmpCenter.z + Math.sin(this._spectatorAngle) * radius,
      );
      this.camera.position.lerp(this._tmpDesired, dt * 2);

      this._cameraTarget.lerp(this._tmpCenter, dt * 3);
      this.camera.lookAt(this._cameraTarget);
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
        this._tmpLookAt.copy(target.position); this._tmpLookAt.y += 1.3;
        this._cameraTarget.lerp(this._tmpLookAt, dt * 6);
        if (this._flyIn.progress >= 1) {
          this._flyIn.active = false;
        }
      } else {
        this.camera.position.lerp(pose.desiredPos, dt * 7.5);
        this._cameraTarget.lerp(pose.lookAt, dt * 18);
      }
      this.camera.lookAt(this._cameraTarget);
    } else if (this._cameraMode === 'replay' && target) {
      // handled by ReplayCamera
    }

    // apply shake
    this.camera.position.add(this._shakeOffset);
    this._constrainCameraToArena();
  }

  render() {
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
    this.renderer.dispose();
  }
}
