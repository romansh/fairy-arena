import * as THREE from 'three';
import { Rocket } from '../entities/Rocket.js';
import { MOMENTUM_FIRE_THRESHOLD, MOMENTUM_COOLDOWN } from '../constants.js';

const _spawnPos = new THREE.Vector3();
const _tmpTargets = [];

export class MomentumWeapon {
  constructor() {
    this._rockets = [];
  }

  update(fairies, dt, scene) {
    const newRockets = [];

    for (const fairy of fairies) {
      if (fairy.isDead) continue;

      if (fairy.canFire()) {
        _tmpTargets.length = 0;
        for (let i = 0; i < fairies.length; i++) {
          if (fairies[i] !== fairy && !fairies[i].isDead) _tmpTargets.push(fairies[i]);
        }
        const dir = fairy.getAimDirection(_tmpTargets);
        const power = Math.min(fairy.momentum / MOMENTUM_FIRE_THRESHOLD, 1.15);

        // offset spawn slightly ahead
        _spawnPos.copy(fairy.position).addScaledVector(dir, 1.15);
        const rocket = new Rocket(fairy, _spawnPos, dir, power);

        fairy.onFire();
        scene.add(rocket.mesh);
        this._rockets.push(rocket);
        newRockets.push(rocket);
      }
    }

    // update active rockets — mark expired ones but don't remove yet
    for (const r of this._rockets) {
      if (r.hasExploded) continue;
      r.update(dt);

      // check ground collision
      if (!r.hasExploded && r.position.y < 0.1) {
        r.explode();
      }

      // check out of bounds
      if (!r.hasExploded) {
        const dist2d = Math.sqrt(r.position.x ** 2 + r.position.z ** 2);
        if (dist2d > 28 || r.position.y > 22) {
          r.explode();
        }
      }
    }

    return newRockets;
  }

  checkHits(entities) {
    const exploded = [];

    for (const r of this._rockets) {
      if (r.hasExploded) continue;

      for (const e of entities) {
        if (e.isDead || e === r.owner || e.type === 'rocket') continue;

        const dist = r.position.distanceTo(e.position);
        if (dist < e.radius + r.radius + 0.18) {
          r.explode();
          exploded.push(r);
          break;
        }
      }
    }

    return exploded;
  }

  // Collect all rockets that exploded this frame (from expiry, ground, bounds, or hits)
  collectExploded() {
    const exploded = [];
    for (const r of this._rockets) {
      if (r.hasExploded) exploded.push(r);
    }
    return exploded;
  }

  // Remove exploded rockets from array and scene — call after processing explosions
  removeExploded(scene) {
    let writeIdx = 0;
    for (let i = 0; i < this._rockets.length; i++) {
      if (this._rockets[i].hasExploded) {
        scene.remove(this._rockets[i].mesh);
      } else {
        this._rockets[writeIdx++] = this._rockets[i];
      }
    }
    this._rockets.length = writeIdx;
  }

  get rockets() {
    return this._rockets;
  }

  cleanup(scene) {
    for (const r of this._rockets) {
      scene.remove(r.mesh);
    }
    this._rockets = [];
  }
}
