import * as THREE from 'three';
import { createFlowerMesh } from '../utils/ProceduralModels.js';
import { NECTAR_MAX_RESERVE, NECTAR_RECHARGE_TIME, NECTAR_HEAL_RADIUS,
         NECTAR_HEAL_RATE, NECTAR_HEAL_BONUS, NECTAR_HEAL_PENALTY,
         LANDING_SPEED_THRESHOLD, ARENA_RADIUS, COLOR_NECTAR, FAIRY_CLOUD_CAPTURE_RADIUS } from '../constants.js';
import { randRange, pointInCircle } from '../utils/math.js';

const FLOWER_TYPES = ['daisy', 'lavender', 'poppy'];
const FLOWER_BASE_HEIGHTS = { daisy: 10, lavender: 9, poppy: 10.5 };
const FLOWER_PASSAGE_CLEARANCE = FAIRY_CLOUD_CAPTURE_RADIUS * 3.2;
const FLOWER_WALL_CLEARANCE = FAIRY_CLOUD_CAPTURE_RADIUS * 3.8;

function buildFlowerCollisionNodes(type, scale, height) {
  const nodes = [];

  const addRing = (count, distance, radius, top, angleOffset = 0) => {
    for (let i = 0; i < count; i++) {
      const angle = angleOffset + (i / count) * Math.PI * 2;
      nodes.push({
        offsetX: Math.cos(angle) * distance * scale,
        offsetZ: Math.sin(angle) * distance * scale,
        radius: radius * scale,
        top,
      });
    }
  };

  addRing(3, 0.85, 0.5, height * 0.72, 0.45);

  if (type === 'daisy') {
    addRing(4, 1.2, 0.82, height + 0.42, Math.PI * 0.25);
  } else if (type === 'lavender') {
    addRing(3, 0.28, 0.34, height + 1.05, Math.PI / 6);
  } else {
    addRing(4, 0.68, 0.7, height + 0.78, Math.PI * 0.25);
  }

  return nodes;
}

function getFlowerOccupancyRadius(collisionRadius, collisionNodes = []) {
  let maxRadius = collisionRadius;
  for (const node of collisionNodes) {
    const nodeReach = Math.hypot(node.offsetX ?? 0, node.offsetZ ?? 0) + (node.radius ?? 0);
    if (nodeReach > maxRadius) maxRadius = nodeReach;
  }
  return maxRadius;
}

export class Flowers {
  constructor(parent) {
    this._parent = parent;
    this._flowers = [];
  }

  clear() {
    for (const flower of this._flowers) {
      flower.mesh?.removeFromParent?.();
    }
    this._flowers.length = 0;
  }

  create(count, options = {}) {
    this.clear();
    const canPlace = options.canPlace ?? (() => true);
    const getMaxRadius = options.getMaxRadius ?? ((occupancyRadius) => Math.max(4, ARENA_RADIUS - occupancyRadius - FLOWER_WALL_CLEARANCE));
    for (let i = 0; i < count; i++) {
      const type = FLOWER_TYPES[i % FLOWER_TYPES.length];
      const height = randRange(8.8, 13.4);
      const mesh = createFlowerMesh(type, height);
      const baseHeight = FLOWER_BASE_HEIGHTS[type] || height;
      const scale = height / baseHeight;
      mesh.scale.setScalar(scale);
      const collisionBaseRadius = 0.45 * scale;
      const collisionRadius = (type === 'daisy' ? 1.35 : type === 'poppy' ? 1.2 : 0.9) * scale;
      const collisionTop = height * scale + (type === 'lavender' ? 0.9 : 0.5);
      const collisionNodes = buildFlowerCollisionNodes(type, scale, height);
      const occupancyRadius = getFlowerOccupancyRadius(collisionRadius, collisionNodes);

      const placement = this._samplePlacement(occupancyRadius, canPlace, getMaxRadius, count, i);
      mesh.position.set(placement.x, 0, placement.z);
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
        collisionBaseRadius,
        collisionRadius,
        collisionTop,
        collisionNodes,
        occupancyRadius,
        shakeAmount: 0,
      };

      this._parent.add(mesh);
      this._flowers.push(flower);
    }
  }

  _samplePlacement(occupancyRadius, canPlace, getMaxRadius, count, index, maxAttempts = 64) {
    const maxRadius = Math.max(4, getMaxRadius(occupancyRadius, FLOWER_WALL_CLEARANCE));
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const angle = (index / count) * Math.PI * 2 + randRange(-0.32, 0.32);
      const radialBias = attempt < 24 ? 0.6 + (attempt / 24) * 0.3 : Math.random();
      const r = THREE.MathUtils.lerp(5, maxRadius, radialBias);
      const candidate = { x: Math.cos(angle) * r, z: Math.sin(angle) * r };
      if (!canPlace(candidate.x, candidate.z, occupancyRadius)) continue;

      let overlapsExisting = false;
      for (const flower of this._flowers) {
        const dx = candidate.x - flower.mesh.position.x;
        const dz = candidate.z - flower.mesh.position.z;
        const minDist = occupancyRadius + (flower.occupancyRadius ?? flower.collisionRadius ?? 0) + FLOWER_PASSAGE_CLEARANCE;
        if (dx * dx + dz * dz < minDist * minDist) {
          overlapsExisting = true;
          break;
        }
      }
      if (!overlapsExisting) return candidate;
    }

    for (let ring = 0; ring < 12; ring++) {
      const radiusT = 0.18 + (ring / 11) * 0.78;
      const r = THREE.MathUtils.lerp(5, maxRadius, radiusT);
      const angleOffset = (index / Math.max(1, count)) * Math.PI * 2 + ring * 0.07;
      for (let step = 0; step < 48; step++) {
        const angle = angleOffset + (step / 48) * Math.PI * 2;
        const candidate = { x: Math.cos(angle) * r, z: Math.sin(angle) * r };
        if (!canPlace(candidate.x, candidate.z, occupancyRadius)) continue;

        let overlapsExisting = false;
        for (const flower of this._flowers) {
          const dx = candidate.x - flower.mesh.position.x;
          const dz = candidate.z - flower.mesh.position.z;
          const minDist = occupancyRadius + (flower.occupancyRadius ?? flower.collisionRadius ?? 0) + FLOWER_PASSAGE_CLEARANCE;
          if (dx * dx + dz * dz < minDist * minDist) {
            overlapsExisting = true;
            break;
          }
        }
        if (!overlapsExisting) return candidate;
      }
    }

    return { x: 0, z: 0 };
  }

  update(dt) {
    const now = performance.now();
    // The shake decay rates are per 60 Hz frame.
    const frames = Number.isFinite(dt) && dt > 0 ? Math.min(dt * 60, 6) : 1;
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
        f.shakeAmount *= Math.pow(0.92, frames);
      } else {
        const settle = Math.pow(0.95, frames);
        f.mesh.rotation.z *= settle;
        f.mesh.rotation.x *= settle;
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
