import * as THREE from 'three';
import { ARENA_RADIUS, ARENA_HEIGHT } from '../constants.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x223322, 0.012);
    this.scene.background = new THREE.Color(0x112211);

    this.camera = new THREE.PerspectiveCamera(65, canvas.clientWidth / canvas.clientHeight, 0.1, 200);
    this.camera.position.set(0, 12, 20);
    this.camera.lookAt(0, 5, 0);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // lights
    this.ambientLight = new THREE.AmbientLight(0x445544, 0.8);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight(0xffeedd, 1.4);
    this.sunLight.position.set(10, 25, 8);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 60;
    this.sunLight.shadow.camera.left = -ARENA_RADIUS;
    this.sunLight.shadow.camera.right = ARENA_RADIUS;
    this.sunLight.shadow.camera.top = ARENA_HEIGHT;
    this.sunLight.shadow.camera.bottom = -2;
    this.scene.add(this.sunLight);

    // warm fill from below
    const fillLight = new THREE.HemisphereLight(0xffeebb, 0x445533, 0.4);
    this.scene.add(fillLight);

    // camera state
    this._cameraMode = 'spectator';
    this._cameraTarget = new THREE.Vector3(0, 5, 0);
    this._cameraOffset = new THREE.Vector3(0, 6, 14);
    this._spectatorAngle = 0;
    this._shakeOffset = new THREE.Vector3();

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

  updateCamera(dt, target, allEntities) {
    if (this._cameraMode === 'spectator') {
      this._spectatorAngle += dt * 0.3;
      const radius = 18;
      const cx = Math.cos(this._spectatorAngle) * radius;
      const cz = Math.sin(this._spectatorAngle) * radius;
      const desiredPos = new THREE.Vector3(cx, 12, cz);
      this.camera.position.lerp(desiredPos, dt * 2);

      // look at most action
      if (allEntities && allEntities.length > 0) {
        const center = new THREE.Vector3();
        allEntities.forEach(e => center.add(e.position));
        center.divideScalar(allEntities.length);
        center.y = Math.max(center.y, 3);
        this._cameraTarget.lerp(center, dt * 3);
      }
      this.camera.lookAt(this._cameraTarget);
    } else if (this._cameraMode === 'follow' && target) {
      const behind = new THREE.Vector3(0, this._cameraOffset.y, this._cameraOffset.z);
      const desiredPos = target.position.clone().add(behind);
      this.camera.position.lerp(desiredPos, dt * 5);
      const lookAt = target.position.clone();
      lookAt.y += 1;
      this._cameraTarget.lerp(lookAt, dt * 8);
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
