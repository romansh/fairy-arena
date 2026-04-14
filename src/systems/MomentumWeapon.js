import * as THREE from 'three';
import { Rocket } from '../entities/Rocket.js';
import { MOMENTUM_FIRE_THRESHOLD, MOMENTUM_COOLDOWN, ROCKET_BOUNCE_RESTITUTION, ROCKET_MAX_BOUNCES, ROCKET_SURFACE_FRICTION, ROCKET_BOUNCE_GRACE } from '../constants.js';
import { getArenaFloorY, getArenaMaxRadiusAtHeight } from '../core/Physics.js';

const _spawnPos = new THREE.Vector3();
const _tmpTargets = [];
const _bounceNormal = new THREE.Vector3();
const _bounceTangent = new THREE.Vector3();
const _spawnWorld = new THREE.Vector3();

export function getRocketSpawnPosition(fairy, direction, target = new THREE.Vector3()) {
  const launcherBarrel = fairy.mesh?.userData?.launcherBarrel;
  if (launcherBarrel && typeof launcherBarrel.getWorldPosition === 'function') {
    launcherBarrel.getWorldPosition(target);
    return target.addScaledVector(direction, 0.28);
  }

  return target.copy(fairy.position).addScaledVector(direction, 1.15);
}

function reflectRocket(rocket, normal) {
  const dot = rocket.velocity.dot(normal);
  if (dot >= 0) return false;
  _bounceTangent.copy(rocket.velocity).addScaledVector(normal, -dot);
  rocket.velocity.copy(_bounceTangent.multiplyScalar(ROCKET_SURFACE_FRICTION)).addScaledVector(normal, -dot * ROCKET_BOUNCE_RESTITUTION);
  rocket.direction.copy(rocket.velocity).normalize();
  rocket.bounceCount = (rocket.bounceCount ?? 0) + 1;
  rocket.bounceGrace = ROCKET_BOUNCE_GRACE;
  rocket.armFuse();
  if (rocket.bounceCount >= ROCKET_MAX_BOUNCES) {
    rocket.explode();
  }
  return true;
}

export class MomentumWeapon {
  constructor() {
    this._rockets = [];
  }

  update(fairies, dt, scene, arena) {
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

        getRocketSpawnPosition(fairy, dir, _spawnPos);
        const rocket = new Rocket(fairy, _spawnPos, dir, power);
        fairy.activeRocket = rocket;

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
      r.bounceGrace = Math.max(0, (r.bounceGrace ?? 0) - dt);

      this._handleRocketBounce(r, arena);
    }

    return newRockets;
  }

  _handleRocketBounce(rocket, arena) {
    if (rocket.hasExploded) return;

    const floorY = getArenaFloorY(rocket.radius);
    if (rocket.position.y < floorY) {
      rocket.position.y = floorY;
      if (rocket.bounceGrace <= 0) reflectRocket(rocket, _bounceNormal.set(0, 1, 0));
    } else if (rocket.position.y > 21.7) {
      rocket.position.y = 21.7;
      if (rocket.bounceGrace <= 0) reflectRocket(rocket, _bounceNormal.set(0, -1, 0));
    }

    const dist2d = Math.hypot(rocket.position.x, rocket.position.z);
    const maxRadius = getArenaMaxRadiusAtHeight(rocket.position.y, rocket.radius);
    if (!rocket.hasExploded && dist2d > maxRadius && dist2d > 0.0001) {
      _bounceNormal.set(rocket.position.x / dist2d, 0, rocket.position.z / dist2d);
      rocket.position.x = _bounceNormal.x * maxRadius;
      rocket.position.z = _bounceNormal.z * maxRadius;
      _bounceNormal.negate();
      rocket.position.addScaledVector(_bounceNormal, 0.04);
      if (rocket.bounceGrace <= 0) reflectRocket(rocket, _bounceNormal);
    }

    if (!arena?.group) return;

    const obstacles = arena.group.children.filter(c => c.userData.isObstacle);
    for (const obstacle of obstacles) {
      if (rocket.hasExploded) return;
      const dx = rocket.position.x - obstacle.position.x;
      const dz = rocket.position.z - obstacle.position.z;
      const minDist = rocket.radius + (obstacle.userData.radius || 1);
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        const dist = Math.max(0.0001, Math.sqrt(distSq));
        _bounceNormal.set(dx / dist, 0, dz / dist);
        rocket.position.x = obstacle.position.x + _bounceNormal.x * minDist;
        rocket.position.z = obstacle.position.z + _bounceNormal.z * minDist;
        rocket.position.addScaledVector(_bounceNormal, 0.04);
        if (rocket.bounceGrace <= 0) reflectRocket(rocket, _bounceNormal);
      }
    }

    const flowers = arena.flowers ? arena.flowers.getFlowers() : [];
    for (const flower of flowers) {
      if (rocket.hasExploded || !flower.mesh) return;
      const dx = rocket.position.x - flower.mesh.position.x;
      const dz = rocket.position.z - flower.mesh.position.z;
      const minDist = rocket.radius + (flower.collisionRadius ?? flower.collisionBaseRadius ?? 0.6);
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && rocket.position.y < (flower.collisionTop ?? flower.height + 0.5) + rocket.radius) {
        const dist = Math.max(0.0001, Math.sqrt(distSq));
        _bounceNormal.set(dx / dist, 0, dz / dist);
        rocket.position.x = flower.mesh.position.x + _bounceNormal.x * minDist;
        rocket.position.z = flower.mesh.position.z + _bounceNormal.z * minDist;
        rocket.position.addScaledVector(_bounceNormal, 0.04);
        if (rocket.bounceGrace <= 0) reflectRocket(rocket, _bounceNormal);
      }
    }
  }

  checkHits(entities) {
    const exploded = [];

    for (const r of this._rockets) {
      if (r.hasExploded) continue;

      let proximityHit = false;
      for (const e of entities) {
        if (e.isDead || e === r.owner || e.type === 'rocket') continue;

        const dist = r.position.distanceTo(e.position);
        if (dist <= e.radius * 1.0) {
          proximityHit = true;
          break;
        } else if (dist <= e.radius * 2.0) {
          // Slight homing / attraction within 2 radii
          const currentSpeed = r.velocity.length();
          _spawnPos.subVectors(e.position, r.position).normalize().multiplyScalar(currentSpeed);
          r.velocity.lerp(_spawnPos, 0.40); // 0.4 lerp makes it noticeably turn and pull towards target
          r.direction.copy(r.velocity).normalize();
        }
      }

      if (proximityHit) {
        r.explode();
        exploded.push(r);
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
