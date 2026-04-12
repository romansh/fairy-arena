import * as THREE from 'three';
import { REPLAY_SLOWMO_FACTOR } from '../constants.js';

export class ReplayCamera {
  constructor(renderer) {
    this._renderer = renderer;
    this._active = false;
    this._timer = 0;
    this._duration = 0;
    this._focusPoint = new THREE.Vector3();
    this._savedCameraPos = new THREE.Vector3();
    this._savedCameraTarget = new THREE.Vector3();
    this._angle = 0;
    this._phase = 'zoom-in'; // zoom-in → hold → zoom-out
  }

  start(focusPoint, duration) {
    this._active = true;
    this._timer = 0;
    this._duration = duration / 1000; // convert ms to seconds
    this._focusPoint.copy(focusPoint);
    this._savedCameraPos.copy(this._renderer.camera.position);
    this._savedCameraTarget.copy(this._renderer._cameraTarget);
    this._angle = Math.atan2(this._renderer.camera.position.x - focusPoint.x, this._renderer.camera.position.z - focusPoint.z);
    this._renderer.setCameraMode('replay');
  }

  update(dt) {
    if (!this._active) return 1; // normal time scale

    this._timer += dt;
    const progress = Math.min(this._timer / this._duration, 1);

    // cinematic orbit around focus point
    this._angle += dt * 0.5;
    const radius = 6 + Math.sin(progress * Math.PI) * 3;
    const height = this._focusPoint.y + 2 + Math.sin(progress * Math.PI) * 2;

    const camPos = new THREE.Vector3(
      this._focusPoint.x + Math.sin(this._angle) * radius,
      height,
      this._focusPoint.z + Math.cos(this._angle) * radius,
    );

    this._renderer.camera.position.lerp(camPos, dt * 4);
    this._renderer.camera.lookAt(this._focusPoint);

    // time scale: slow -> normal -> slow
    let timeScale;
    if (progress < 0.3) {
      timeScale = REPLAY_SLOWMO_FACTOR;
    } else if (progress < 0.7) {
      timeScale = REPLAY_SLOWMO_FACTOR + (1 - REPLAY_SLOWMO_FACTOR) * ((progress - 0.3) / 0.4);
    } else {
      timeScale = 1;
    }

    // done?
    if (progress >= 1) {
      this.stop();
    }

    return timeScale;
  }

  stop() {
    this._active = false;
    this._renderer.setCameraMode('follow');
  }

  get isActive() {
    return this._active;
  }
}
