import * as THREE from 'three';
import { Rocket } from '../entities/Rocket.js';
import { MOMENTUM_FIRE_THRESHOLD, MOMENTUM_COOLDOWN, ROCKET_BOUNCE_RESTITUTION, ROCKET_MAX_BOUNCES, ROCKET_SURFACE_FRICTION, ROCKET_BOUNCE_GRACE, LASER_RANGE, LASER_PROJECTILE_SPEED, LASER_PROJECTILE_LIFE, LASER_BEAM_TIME } from '../constants.js';
import { getArenaFloorY, getArenaMaxRadiusAtHeight } from '../core/Physics.js';

const _spawnPos = new THREE.Vector3();
const _tmpTargets = [];
const _bounceNormal = new THREE.Vector3();
const _bounceTangent = new THREE.Vector3();
const _spawnWorld = new THREE.Vector3();
const _targetOffset = new THREE.Vector3();
const _segmentDir = new THREE.Vector3();
const _segmentToCenter = new THREE.Vector3();
const _cameraAimDir = new THREE.Vector3();
const _cameraAimTarget = new THREE.Vector3();
const _playerAimDir = new THREE.Vector3();

export function getRocketSpawnPosition(fairy, direction, target = new THREE.Vector3()) {
  const launcherBarrel = fairy.mesh?.userData?.launcherBarrel;
  if (launcherBarrel && typeof launcherBarrel.getWorldPosition === 'function') {
    launcherBarrel.getWorldPosition(target);
    return target.addScaledVector(direction, 0.28);
  }

  // For the player, fire from center + forward offset along aim direction for crosshair accuracy
  if (fairy.type === 'player') {
    return target.copy(fairy.position).addScaledVector(direction, 1.0);
  }

  return target.copy(fairy.position).addScaledVector(direction, 1.15);
}

export function getPlayerShotDirection(origin, camera, fallbackDirection, targets = [], owner = null, cloud = null, maxRange = LASER_RANGE, target = new THREE.Vector3()) {
  if (!camera || typeof camera.getWorldDirection !== 'function') {
    return target.copy(fallbackDirection).normalize();
  }

  camera.getWorldDirection(_cameraAimDir).normalize();
  let hitDistance = maxRange;
  let hitFound = false;

  for (const entity of targets) {
    if (!entity || entity === owner || entity.isDead || entity.type === 'rocket' || entity.gameState !== 'active') continue;
    const t = intersectRaySphere(camera.position, _cameraAimDir, entity.position, entity.radius * 1.6, hitDistance);
    if (t !== null && t < hitDistance) {
      hitDistance = t;
      hitFound = true;
    }
  }

  if (cloud && cloud.health > 0) {
    const t = intersectRaySphere(camera.position, _cameraAimDir, cloud.position, cloud.radius, hitDistance);
    if (t !== null && t < hitDistance) {
      hitDistance = t;
      hitFound = true;
    }
  }

  _cameraAimTarget.copy(camera.position).addScaledVector(_cameraAimDir, hitFound ? hitDistance : maxRange);
  return target.subVectors(_cameraAimTarget, origin).normalize();
}

function intersectRaySphere(origin, direction, center, radius, maxDist) {
  _targetOffset.subVectors(center, origin);
  const tca = _targetOffset.dot(direction);
  if (tca < 0 || tca > maxDist) return null;
  const d2 = _targetOffset.lengthSq() - tca * tca;
  const r2 = radius * radius;
  if (d2 > r2) return null;
  const thc = Math.sqrt(r2 - d2);
  const t = tca - thc;
  if (t < 0 || t > maxDist) return null;
  return t;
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
    this._plasmaBolts = [];
    this._resolvedShots = [];
    this._beamLines = []; // hitscan beam visuals
  }

  update(fairies, dt, scene, arena, cloud = null, camera = null) {
    const newShots = [];

    this._updatePlasmaBolts(dt, fairies, cloud, scene);
    this._updateBeamLines(dt, scene);

    for (const fairy of fairies) {
      if (fairy.isDead) continue;

      if (fairy.canFire()) {
        if (fairy.type !== 'bot' && !fairy.intentToFire) continue;
        
        _tmpTargets.length = 0;
        for (let i = 0; i < fairies.length; i++) {
          if (fairies[i] !== fairy && !fairies[i].isDead) _tmpTargets.push(fairies[i]);
        }
        const fallbackDir = fairy.getAimDirection(_tmpTargets);
        const power = Math.min(fairy.momentum / MOMENTUM_FIRE_THRESHOLD, 1.15);

        const dir = fairy.type === 'player'
          ? getPlayerShotDirection(
            getRocketSpawnPosition(fairy, fallbackDir, _spawnPos),
            camera,
            fallbackDir,
            fairies,
            fairy,
            cloud,
            LASER_RANGE,
            _playerAimDir,
          )
          : fallbackDir;

        if (fairy.type !== 'player') {
          getRocketSpawnPosition(fairy, dir, _spawnPos);
        }

        // Everyone fires plasma bolts
        const shot = this._firePlasma(fairy, _spawnPos, dir, power, scene);
        fairy.activeRocket = null;
        fairy.onFire();
        newShots.push(shot);
      }
    }

    // update active rockets — mark expired ones but don't remove yet
    for (const r of this._rockets) {
      if (r.hasExploded) continue;
      r.update(dt);
      r.bounceGrace = Math.max(0, (r.bounceGrace ?? 0) - dt);

      this._handleRocketBounce(r, arena);
    }

    return newShots;
  }

  _firePlasma(fairy, origin, direction, power, scene) {
    const sideVector = new THREE.Vector3(-direction.z, 0, direction.x).normalize();
    const sideSign = Math.sign(sideVector.x + sideVector.z) || 1;

    const mesh = this._createPlasmaMesh(power, fairy.color || 0x00ffff);
    mesh.position.copy(origin);
    scene.add(mesh);
    this._plasmaBolts.push({
      owner: fairy,
      position: origin.clone(),
      previousPosition: origin.clone(),
      direction: direction.clone(),
      power,
      sideSign,
      life: LASER_PROJECTILE_LIFE,
      remainingRange: LASER_RANGE,
      speed: LASER_PROJECTILE_SPEED * (0.92 + power * 0.18),
      mesh,
    });

    return {
      type: 'plasma',
      owner: fairy,
      origin: origin.clone(),
      direction: direction.clone(),
      power,
      sideSign,
    };
  }

  _createPlasmaMesh(power, ownerColor = 0x00ffff) {
    const group = new THREE.Group();
    // Lighten the owner color for the bright core
    const tmpColor = new THREE.Color(ownerColor);
    const hsl = { h: 0, s: 0, l: 0 };
    tmpColor.getHSL(hsl);
    const coreColor = new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 0.6), Math.min(1, hsl.l * 0.5 + 0.5));
    const glowColor = new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 0.8), Math.min(1, hsl.l * 0.3 + 0.35));
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.11 + power * 0.04, 10, 10),
      new THREE.MeshBasicMaterial({
        color: coreColor,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.24 + power * 0.05, 10, 10),
      new THREE.MeshBasicMaterial({
        color: glowColor,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    group.add(glow);
    group.add(core);
    return group;
  }

  /**
   * Hitscan — instant raycast from origin along direction.
   * Returns a resolved shot immediately (no projectile travel).
   */
  _fireHitscan(fairy, origin, direction, power, fairies, cloud, scene) {
    const sideSign = Math.sign(new THREE.Vector3(-direction.z, 0, direction.x).normalize().x + new THREE.Vector3(-direction.z, 0, direction.x).normalize().z) || 1;
    const maxRange = LASER_RANGE;
    let hitEntity = null;
    let hitCloud = false;
    let hitDistance = maxRange;

    // Raycast against entities
    for (const entity of fairies) {
      if (entity === fairy || entity.isDead || entity.type === 'rocket' || entity.gameState !== 'active') continue;
      const t = this._intersectSphere(origin, direction, entity.position, entity.radius, hitDistance);
      if (t !== null && t < hitDistance) {
        hitDistance = t;
        hitEntity = entity;
        hitCloud = false;
      }
    }

    // Raycast against cloud
    if (cloud && cloud.health > 0) {
      const t = this._intersectSphere(origin, direction, cloud.position, cloud.radius, hitDistance);
      if (t !== null && t < hitDistance) {
        hitDistance = t;
        hitEntity = null;
        hitCloud = true;
      }
    }

    const endPoint = origin.clone().addScaledVector(direction, hitDistance);

    // Create beam visual
    this._createBeamVisual(origin, endPoint, power, scene);

    // Immediately push to resolved shots
    this._resolvedShots.push({
      type: 'plasma',
      owner: fairy,
      direction: direction.clone(),
      power,
      position: endPoint.clone(),
      endPoint: endPoint.clone(),
      hitEntity,
      hitCloud,
      sideSign,
    });

    return {
      type: 'plasma',
      owner: fairy,
      origin: origin.clone(),
      direction: direction.clone(),
      power,
      sideSign,
      hitscan: true,
    };
  }

  _createBeamVisual(from, to, power, scene) {
    const points = [from.clone(), to.clone()];
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
      color: 0x88eeff,
      transparent: true,
      opacity: 0.9,
      linewidth: 1,
      depthWrite: false,
    });
    const line = new THREE.Line(geometry, material);
    scene.add(line);

    // Also add a thicker glow beam using a tube-like cylinder
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    const mid = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
    const beamGeo = new THREE.CylinderGeometry(0.03 + power * 0.02, 0.03 + power * 0.02, len, 4, 1);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x44ddff,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.copy(mid);
    // Orient cylinder from `from` to `to`
    dir.normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const quat = new THREE.Quaternion().setFromUnitVectors(up, dir);
    beam.setRotationFromQuaternion(quat);
    scene.add(beam);

    this._beamLines.push({ line, beam, life: LASER_BEAM_TIME, maxLife: LASER_BEAM_TIME, scene });
  }

  _updateBeamLines(dt, scene) {
    let write = 0;
    for (let i = 0; i < this._beamLines.length; i++) {
      const b = this._beamLines[i];
      b.life -= dt;
      if (b.life <= 0) {
        b.scene.remove(b.line);
        b.scene.remove(b.beam);
        b.line.geometry.dispose();
        b.line.material.dispose();
        b.beam.geometry.dispose();
        b.beam.material.dispose();
        continue;
      }
      const alpha = b.life / b.maxLife;
      b.line.material.opacity = alpha * 0.9;
      b.beam.material.opacity = alpha * 0.65;
      this._beamLines[write++] = b;
    }
    this._beamLines.length = write;
  }

  _intersectSphere(origin, direction, center, radius, maxDist) {
    return intersectRaySphere(origin, direction, center, radius, maxDist);
  }

  _updatePlasmaBolts(dt, fairies, cloud, scene) {
    let write = 0;
    for (let i = 0; i < this._plasmaBolts.length; i++) {
      const bolt = this._plasmaBolts[i];
      bolt.life -= dt;
      if (bolt.life <= 0 || bolt.remainingRange <= 0) {
        scene.remove(bolt.mesh);
        bolt.mesh.traverse((child) => child.material?.dispose?.());
        continue;
      }

      bolt.previousPosition.copy(bolt.position);
      const step = Math.min(bolt.remainingRange, bolt.speed * dt);
      bolt.position.addScaledVector(bolt.direction, step);
      bolt.remainingRange -= step;
      bolt.mesh.position.copy(bolt.position);

      let hitEntity = null;
      let hitCloud = false;
      let hitDistance = step + 1;
      for (const entity of fairies) {
        if (entity === bolt.owner || entity.isDead || entity.type === 'rocket' || entity.gameState !== 'active') continue;
        const distance = this._intersectSegmentSphere(bolt.previousPosition, bolt.position, entity.position, entity.radius * 1.6);
        if (distance !== null && distance < hitDistance) {
          hitDistance = distance;
          hitEntity = entity;
          hitCloud = false;
        }
      }

      if (cloud && cloud.health > 0) {
        const distance = this._intersectSegmentSphere(bolt.previousPosition, bolt.position, cloud.position, cloud.radius);
        if (distance !== null && distance < hitDistance) {
          hitDistance = distance;
          hitEntity = null;
          hitCloud = true;
        }
      }

      if (hitEntity || hitCloud) {
        const hitPoint = bolt.previousPosition.clone().addScaledVector(bolt.direction, Math.min(step, hitDistance));
        this._resolvedShots.push({
          type: 'plasma',
          owner: bolt.owner,
          direction: bolt.direction.clone(),
          power: bolt.power,
          position: hitPoint.clone(),
          endPoint: hitPoint.clone(),
          hitEntity,
          hitCloud,
          sideSign: bolt.sideSign,
          distance: hitDistance,
        });
        scene.remove(bolt.mesh);
        bolt.mesh.traverse((child) => child.material?.dispose?.());
        continue;
      }

      this._plasmaBolts[write++] = bolt;
    }
    this._plasmaBolts.length = write;
  }

  _intersectSegmentSphere(start, end, center, radius) {
    _segmentDir.subVectors(end, start);
    const len = _segmentDir.length();
    if (len <= 0.0001) return null;
    _segmentDir.multiplyScalar(1 / len);
    _segmentToCenter.subVectors(center, start);
    const tca = _segmentToCenter.dot(_segmentDir);
    if (tca < 0 || tca > len) return null;
    const d2 = _segmentToCenter.lengthSq() - tca * tca;
    if (d2 > radius * radius) return null;
    const thc = Math.sqrt(radius * radius - d2);
    const hitT = tca - thc;
    if (hitT < 0 || hitT > len) return null;
    return hitT;
  }

  collectResolvedShots() {
    const resolved = this._resolvedShots;
    this._resolvedShots = [];
    return resolved;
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

  checkHits(entities, cloud = null) {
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
      
      // Cloud check
      if (cloud && r.position.distanceTo(cloud.position) <= cloud.radius) {
        proximityHit = true;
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
    for (const bolt of this._plasmaBolts) {
      scene.remove(bolt.mesh);
    }
    this._plasmaBolts = [];
    this._resolvedShots = [];
    for (const r of this._rockets) {
      scene.remove(r.mesh);
    }
    this._rockets = [];
    for (const b of this._beamLines) {
      scene.remove(b.line);
      scene.remove(b.beam);
    }
    this._beamLines = [];
  }
}
