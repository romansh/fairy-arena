import * as THREE from 'three';
import { createFlowerMesh } from '../utils/ProceduralModels.js';
import { NECTAR_MAX_RESERVE, NECTAR_RECHARGE_TIME, NECTAR_HEAL_RADIUS,
         NECTAR_HEAL_RATE, NECTAR_HEAL_BONUS, NECTAR_HEAL_PENALTY,
         LANDING_SPEED_THRESHOLD, ARENA_RADIUS, COLOR_NECTAR } from '../constants.js';
import { randRange, pointInCircle } from '../utils/math.js';

const FLOWER_TYPES = ['daisy', 'lavender', 'poppy'];
const FLOWER_BASE_HEIGHTS = { daisy: 10, lavender: 9, poppy: 10.5 };

export class Flowers {
  constructor(parent) {
    this._parent = parent;
    this._flowers = [];
  }

  create(count) {
    for (let i = 0; i < count; i++) {
      const type = FLOWER_TYPES[i % FLOWER_TYPES.length];
      const height = randRange(8.8, 13.4);
      const mesh = createFlowerMesh(type, height);
      const baseHeight = FLOWER_BASE_HEIGHTS[type] || height;
      const scale = height / baseHeight;
      mesh.scale.setScalar(scale);

      // place in ring pattern with some randomness
      const angle = (i / count) * Math.PI * 2 + randRange(-0.3, 0.3);
      const r = randRange(5, ARENA_RADIUS - 4);
      mesh.position.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
      mesh.rotation.y = randRange(0, Math.PI * 2);

      const flower = {
        mesh,
        type,
        position: new THREE.Vector3(mesh.position.x, height + 0.5, mesh.position.z),
        nectarReserve: NECTAR_MAX_RESERVE,
        maxReserve: NECTAR_MAX_RESERVE,
        isRecharging: false,
        rechargeTimer: 0,
        healRadius: NECTAR_HEAL_RADIUS,
        height,
        collisionBaseRadius: 0.45 * scale,
        collisionRadius: (type === 'daisy' ? 1.35 : type === 'poppy' ? 1.2 : 0.9) * scale,
        collisionTop: height * scale + (type === 'lavender' ? 0.9 : 0.5),
        shakeAmount: 0,
      };

      this._parent.add(mesh);
      this._flowers.push(flower);
    }
  }

  update(dt) {
    const now = performance.now();
    for (const f of this._flowers) {
      // recharge
      if (f.nectarReserve < f.maxReserve) {
        f.rechargeTimer += dt * 1000;
        if (f.rechargeTimer >= NECTAR_RECHARGE_TIME) {
          f.nectarReserve = f.maxReserve;
          f.rechargeTimer = 0;
        }
      }

      // nectar light — only update when ratio changed
      const ratio = f.nectarReserve / f.maxReserve;
      if (f._lastRatio !== ratio) {
        f._lastRatio = ratio;
        const nectarCore = f.mesh.userData.nectarCore;
        if (nectarCore?.material) {
          nectarCore.material.emissiveIntensity = 0.2 + ratio * 0.8;
          nectarCore.scale.setScalar(0.8 + ratio * 0.35);
        }
      }

      // shake animation — use cached now
      if (f.shakeAmount > 0.01) {
        f.mesh.rotation.z = Math.sin(now * 0.02) * f.shakeAmount * 0.1;
        f.mesh.rotation.x = Math.cos(now * 0.015) * f.shakeAmount * 0.08;
        f.shakeAmount *= 0.92;
      } else {
        f.mesh.rotation.z *= 0.95;
        f.mesh.rotation.x *= 0.95;
      }
    }
  }

  getFlowers() {
    return this._flowers;
  }

  consumeNectar(flower, amount) {
    const actual = Math.min(flower.nectarReserve, amount);
    flower.nectarReserve -= actual;
    if (flower.nectarReserve <= 0) {
      flower.isRecharging = true;
    }
    return actual;
  }

  getHealRate(entity, flower) {
    const speed = entity.velocity ? entity.velocity.length() : 0;
    if (speed < LANDING_SPEED_THRESHOLD) return NECTAR_HEAL_BONUS;
    if (speed > LANDING_SPEED_THRESHOLD * 2) return NECTAR_HEAL_PENALTY;
    return NECTAR_HEAL_RATE;
  }

  shakeNearby(position, radius, intensity) {
    for (const f of this._flowers) {
      const d = position.distanceTo(f.mesh.position);
      if (d < radius) {
        f.shakeAmount = Math.max(f.shakeAmount, intensity * (1 - d / radius));
      }
    }
  }
}
