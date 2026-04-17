import * as THREE from 'three';
import { ARENA_RADIUS, ARENA_HEIGHT } from '../constants.js';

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
    this.scene.fog = new THREE.FogExp2(0x060211, 0.015);
    this.scene.background = new THREE.Color(0x04020a);

    this.camera = new THREE.PerspectiveCamera(75, canvas.clientWidth / canvas.clientHeight, 0.1, 200);
    this.camera.position.set(0, 12, 20);
    this.camera.lookAt(0, 5, 0);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight);
    const isMobile = /Mobi|Android/i.test(navigator.userAgent);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.0 : 1.25));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Overexpose highlights for fake neon glow
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.6; // High contrast
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // lights
    this.ambientLight = new THREE.AmbientLight(0x222233, 1.2);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight(0xaaddff, 1.6);
    this.sunLight.position.set(10, 25, 8);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 60;
    this.sunLight.shadow.camera.left = -ARENA_RADIUS;
    this.sunLight.shadow.camera.right = ARENA_RADIUS;
    this.sunLight.shadow.camera.top = ARENA_HEIGHT;
    this.sunLight.shadow.camera.bottom = -2;
    this.sunLight.shadow.bias = -0.001;
    this.scene.add(this.sunLight);

    // warm fill from below
    const fillLight = new THREE.HemisphereLight(0xffeebb, 0x445533, 0.5);
    this.scene.add(fillLight);

    // rim light for 3D definition (no shadows, cheap)
    const rimLight = new THREE.DirectionalLight(0xaaccff, 0.4);
    rimLight.position.set(-8, 15, -10);
    this.scene.add(rimLight);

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
    this._flyIn = { active: false, progress: 0, duration: 1.2, startOffset: new THREE.Vector3(8, 5, 12) };

    this._onResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onResize);
  }

  _onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  setCameraMode(mode) {
    if (mode === 'spectator-free' && this._cameraMode !== 'spectator-free') {
      this._syncFreeSpectatorFromCamera();
    }
    this._cameraMode = mode;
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

  startFlyIn(duration = 1.2) {
    this._flyIn.active = true;
    this._flyIn.progress = 0;
    this._flyIn.duration = duration;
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

  updateCamera(dt, target, allEntities) {
    if (this._cameraMode === 'spectator') {
      this._spectatorAngle += dt * 0.3;
      const radius = 18;
      this._tmpDesired.set(Math.cos(this._spectatorAngle) * radius, 12, Math.sin(this._spectatorAngle) * radius);
      this.camera.position.lerp(this._tmpDesired, dt * 2);

      // look at most action
      if (allEntities && allEntities.length > 0) {
        this._tmpCenter.set(0, 0, 0);
        for (let i = 0; i < allEntities.length; i++) this._tmpCenter.add(allEntities[i].position);
        this._tmpCenter.divideScalar(allEntities.length);
        this._tmpCenter.y = Math.max(this._tmpCenter.y, 3);
        this._cameraTarget.lerp(this._tmpCenter, dt * 3);
      }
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
        this._tmpCenter.copy(target.position).add(this._flyIn.startOffset);
        this.camera.position.lerpVectors(this._tmpCenter, pose.desiredPos, t);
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
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  add(obj) { this.scene.add(obj); }
  remove(obj) { this.scene.remove(obj); }

  destroy() {
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}
