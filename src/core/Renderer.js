import * as THREE from 'three';
import { ARENA_RADIUS, ARENA_HEIGHT } from '../constants.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x1a2e1a, 0.01);
    this.scene.background = new THREE.Color(0x0e1f0e);

    this.camera = new THREE.PerspectiveCamera(67, canvas.clientWidth / canvas.clientHeight, 0.1, 200);
    this.camera.position.set(0, 12, 20);
    this.camera.lookAt(0, 5, 0);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // lights
    this.ambientLight = new THREE.AmbientLight(0x556655, 0.9);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight(0xffeedd, 1.3);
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
    this._cameraOffset = new THREE.Vector3(1.2, 2.2, 4.5);

    // reusable vectors to avoid per-frame allocations
    this._tmpForward = new THREE.Vector3();
    this._tmpSide = new THREE.Vector3();
    this._tmpDesired = new THREE.Vector3();
    this._tmpLookAt = new THREE.Vector3();
    this._tmpCenter = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3(0, 1, 0);
    this._spectatorAngle = 0;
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
    this._cameraMode = mode;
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
    const forward = this._tmpForward;
    if (typeof target.getLookDirection === 'function') {
      target.getLookDirection(forward).setY(0);
      if (forward.lengthSq() < 0.001) forward.set(0, 0, 1);
      forward.normalize();
    } else if (target.velocity.lengthSq() > 0.4) {
      forward.copy(target.velocity).setY(0).normalize();
    } else {
      forward.set(0, 0, 1);
    }
    const side = this._tmpSide.crossVectors(this._tmpUp, forward).normalize();
    const desiredPos = this._tmpDesired.copy(target.position)
      .addScaledVector(forward, -this._cameraOffset.z)
      .addScaledVector(side, this._cameraOffset.x * 0.2);
    desiredPos.y += this._cameraOffset.y;
    const lookAt = this._tmpLookAt.copy(target.position);
    if (typeof target.getLookDirection === 'function') {
      lookAt.addScaledVector(target.getLookDirection(this._tmpCenter), 3.2);
    }
    lookAt.y += 1.1;
    return { desiredPos, lookAt };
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
    } else if (this._cameraMode === 'follow' && target) {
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
        this.camera.position.lerp(pose.desiredPos, dt * 6);
        this._cameraTarget.lerp(pose.lookAt, dt * 10);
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
