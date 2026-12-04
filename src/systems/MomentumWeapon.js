import * as THREE from 'three';
import { Rocket } from '../entities/Rocket.js';
import {
  MOMENTUM_FIRE_THRESHOLD, MOMENTUM_COOLDOWN, ROCKET_BOUNCE_RESTITUTION, ROCKET_MAX_BOUNCES, ROCKET_SURFACE_FRICTION, ROCKET_BOUNCE_GRACE,
  LASER_RANGE, LASER_PROJECTILE_SPEED, LASER_PROJECTILE_LIFE, LASER_BEAM_TIME,
  AUTO_FIRE_RANGE, AUTO_FIRE_LOCK_RADIUS, AUTO_FIRE_RELEASE_RADIUS, AUTO_FIRE_LOCK_DELAY, AUTO_FIRE_BURST_COOLDOWN, AUTO_FIRE_SCAN_INTERVAL,
} from '../constants.js';
import { getArenaFloorY, getArenaMaxRadiusAtHeight, isArenaPointInsideBounds } from '../core/Physics.js';
import { getFairyTeamId } from './CombatSystem.js';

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
const _cameraSide = new THREE.Vector3();
const _cameraUp = new THREE.Vector3();
const _movingAStart = new THREE.Vector3();
const _movingAEnd = new THREE.Vector3();
const _movingBStart = new THREE.Vector3();
const _movingBEnd = new THREE.Vector3();
const _movingDirA = new THREE.Vector3();
const _movingDirB = new THREE.Vector3();
const _movingBetween = new THREE.Vector3();
const _movingClosestA = new THREE.Vector3();
const _movingClosestB = new THREE.Vector3();
const _staticHitPoint = new THREE.Vector3();
const _beamHitPoint = new THREE.Vector3();
const _beamVisStart = new THREE.Vector3();
const _beamVisEnd = new THREE.Vector3();
const _beamVisDir = new THREE.Vector3();
const _beamSlugPos = new THREE.Vector3();
const _beamUp = new THREE.Vector3(0, 1, 0);
const _beamQuat = new THREE.Quaternion();
// Shared beam/bolt geometry caches. Keyed by shape (type, radius, rounded length), so the set of
// entries stays small and bounded. Geometries are shared by every pooled beam and are never
// disposed while the game runs: re-creating them on every shot re-uploads their GPU buffers.
const _beamGeoCache = new Map();
const _plasmaGeoCache = new Map();
const _rayCandidates = []; // reusable buffer for spatial-grid ray queries
const _autoViewPos = new THREE.Vector3();
const _autoOrigin = new THREE.Vector3();
const _autoDir = new THREE.Vector3();
const _autoCandidates = []; // reusable { entity, score } list for the auto-fire scan
const _noTargets = [];
const _trace = { hit: null, hitCloud: false, hitDistance: 0, staticHit: null };
const BURST_SHOT_COUNT = 4;
const BURST_INTERVAL_MS = 52;
const AUTO_FIRE_MAX_SIGHT_CHECKS = 3; // line-of-sight traces per scan, best candidates first

// Pooled beam visuals. Live beams are capped so a burst of fire cannot grow the pool (and the
// scene) without bound; when the cap is reached the oldest beam is recycled for the new shot.
const BEAM_POOL_MAX = 48;
// A beam is a wide dim glow plus a thin bright streak, both fading with the beam's remaining life.
// (A third "core" capsule used to be built too, but its opacity was always written as 0 by the old
// fade code, so it never showed; it is not created at all now. The look is unchanged.)
const BEAM_GLOW_OPACITY = 0.36;
const BEAM_TRAIL_OPACITY = 0.95;

function _getBeamGeo(typeKey, r, len, segH, segV) {
  const roundedLen = Math.round(len * 10) / 10;
  const key = `${typeKey}-${r.toFixed(3)}-${roundedLen}`;
  let geo = _beamGeoCache.get(key);
  if (!geo) {
    geo = new THREE.CapsuleGeometry(r, roundedLen, segH, segV);
    _beamGeoCache.set(key, geo);
  }
  return geo;
}

function _getPlasmaGeo(radius) {
  const key = radius.toFixed(3);
  let geo = _plasmaGeoCache.get(key);
  if (!geo) {
    geo = new THREE.SphereGeometry(radius, 10, 10);
    _plasmaGeoCache.set(key, geo);
  }
  return geo;
}

function _disposeSharedGeometryCaches() {
  for (const geo of _beamGeoCache.values()) geo.dispose();
  _beamGeoCache.clear();
  for (const geo of _plasmaGeoCache.values()) geo.dispose();
  _plasmaGeoCache.clear();
}

/** Each pooled beam owns its materials, so its fade never affects any other beam. */
function _createBeamMaterial(opacity) {
  return new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

const CLOSE_RANGE_AIM_FALLOFF = 2.9;
const CLOSE_RANGE_AIM_BONUS = 0.2;

function isFairyLikeTarget(entity) {
  return entity?.type === 'fairy' || entity?.type === 'player' || entity?.type === 'bot';
}

function getEntityAimRadius(entity, rayOrigin = null) {
  const baseRadius = entity?.getAimCollisionRadius?.() ?? entity?.aimCollisionRadius ?? entity?.radius ?? 0;
  if (!rayOrigin || !entity?.position || !isFairyLikeTarget(entity)) return baseRadius;

  const separation = rayOrigin.distanceTo(entity.position);
  const fadeDistance = baseRadius + CLOSE_RANGE_AIM_FALLOFF;
  if (separation >= fadeDistance) return baseRadius;

  const bonusRatio = 1 - THREE.MathUtils.clamp((separation - baseRadius) / CLOSE_RANGE_AIM_FALLOFF, 0, 1);
  return baseRadius + CLOSE_RANGE_AIM_BONUS * bonusRatio;
}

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
  // Shots fly through teammates, so the aim point must not converge on one either.
  const ownerTeam = getFairyTeamId(owner);

  for (const entity of targets) {
    if (!entity || entity === owner || entity.isDead || entity.type === 'rocket' || entity.gameState !== 'active') continue;
    if (ownerTeam !== null && getFairyTeamId(entity) === ownerTeam) continue;
    const aimRadius = Math.max(
      getEntityAimRadius(entity, camera.position),
      getEntityAimRadius(entity, origin),
    );
    const t = intersectRayMovingSphere(
      camera.position,
      _cameraAimDir,
      entity.previousPosition ?? entity.position,
      entity.position,
      aimRadius,
      hitDistance,
    );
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

export function getPlayerVisualOrigin(fairy, camera, direction, target = new THREE.Vector3()) {
  if (!fairy) {
    return target.set(0, 0, 0);
  }

  const baseOrigin = getRocketSpawnPosition(fairy, direction, target);

  if (!camera || typeof camera.getWorldDirection !== 'function') {
    return baseOrigin;
  }

  camera.getWorldDirection(_cameraAimDir).normalize();
  _cameraSide.crossVectors(camera.up, _cameraAimDir).normalize();
  _cameraUp.copy(camera.up).normalize();

  return baseOrigin
    .addScaledVector(_cameraSide, 0.26)
    .addScaledVector(_cameraUp, 0.16)
    .addScaledVector(direction, 0.18);
}

function intersectRaySphere(origin, direction, center, radius, maxDist) {
  _targetOffset.subVectors(center, origin);
  const r2 = radius * radius;
  const offsetLenSq = _targetOffset.lengthSq();
  if (offsetLenSq <= r2) return 0;

  const tca = _targetOffset.dot(direction);
  if (tca < 0 || tca > maxDist) return null;
  const d2 = offsetLenSq - tca * tca;
  if (d2 > r2) return null;
  const thc = Math.sqrt(r2 - d2);
  const entry = tca - thc;
  if (entry >= 0 && entry <= maxDist) return entry;
  const exit = tca + thc;
  if (exit >= 0 && exit <= maxDist) return 0;
  return null;
}

function intersectRayMovingSphere(origin, direction, centerStart, centerEnd, radius, maxDist) {
  const currentHit = intersectRaySphere(origin, direction, centerEnd, radius, maxDist);
  if (currentHit !== null) return currentHit;

  const previousHit = intersectRaySphere(origin, direction, centerStart, radius, maxDist);
  if (previousHit !== null) return previousHit;

  _movingAStart.copy(origin);
  _movingAEnd.copy(origin).addScaledVector(direction, maxDist);
  _movingBStart.copy(centerStart);
  _movingBEnd.copy(centerEnd);
  _movingDirA.subVectors(_movingAEnd, _movingAStart);
  _movingDirB.subVectors(_movingBEnd, _movingBStart);
  _movingBetween.subVectors(_movingAStart, _movingBStart);

  const a = _movingDirA.dot(_movingDirA);
  const e = _movingDirB.dot(_movingDirB);
  const f = _movingDirB.dot(_movingBetween);

  let s = 0;
  let t = 0;

  if (a <= 1e-6 && e <= 1e-6) {
    return _movingAStart.distanceTo(_movingBStart) <= radius ? 0 : null;
  }

  if (a <= 1e-6) {
    t = THREE.MathUtils.clamp(f / e, 0, 1);
  } else {
    const c = _movingDirA.dot(_movingBetween);
    if (e <= 1e-6) {
      s = THREE.MathUtils.clamp(-c / a, 0, 1);
    } else {
      const b = _movingDirA.dot(_movingDirB);
      const denom = a * e - b * b;
      if (denom !== 0) {
        s = THREE.MathUtils.clamp((b * f - c * e) / denom, 0, 1);
      }
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = THREE.MathUtils.clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
      }
    }
  }

  _movingClosestA.copy(_movingDirA).multiplyScalar(s).add(_movingAStart);
  _movingClosestB.copy(_movingDirB).multiplyScalar(t).add(_movingBStart);
  if (_movingClosestA.distanceTo(_movingClosestB) > radius) return null;
  return s * maxDist;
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
    this._beamLines = []; // live pooled beams, oldest first
    this._beamPool = []; // idle pooled beams ready for reuse
    this._hitscanHits = []; // hitscan beam visuals
    this._arena = null;
    this._burstStates = new WeakMap();
    this._autoFire = { isEnemy: null, target: null, nextScanAt: 0, lockedAt: 0 };
  }

  _getBurstState(fairy) {
    let state = this._burstStates.get(fairy);
    if (!state) {
      state = { remaining: 0, nextShotAt: 0, burstId: 0, aimTarget: null, clicked: false };
      this._burstStates.set(fairy, state);
    }
    return state;
  }

  /**
   * Auto-fire applies to a non-bot fairy with `autoFire === true`: while an enemy
   * is inside the lock zone around the screen centre, in range and not hidden behind
   * something, bursts start by themselves and are aimed at that enemy.
   * `isEnemy(entity, owner)` decides who counts as an enemy; without it, anyone on
   * another team does.
   */
  setAutoFireFilter(isEnemy) {
    this._autoFire.isEnemy = typeof isEnemy === 'function' ? isEnemy : null;
  }

  /** The enemy auto-fire is currently locked on, or null. */
  getAutoFireTarget() {
    return this._autoFire.target;
  }

  _isAutoFireEnemy(owner, entity) {
    if (!entity || entity === owner || entity.isDead || entity.isInvulnerable) return false;
    if (entity.type === 'rocket' || entity.gameState !== 'active') return false;
    const isEnemy = this._autoFire.isEnemy;
    if (isEnemy) return isEnemy(entity, owner) === true;
    return owner.teamId == null || entity.teamId !== owner.teamId;
  }

  /**
   * How far from the screen centre the entity is drawn, squared, in shares of the shorter
   * half-side of the screen (lower is better, range breaks ties), or -1 when it is outside
   * `maxRadius`, behind the shooter or out of range.
   */
  _scoreAutoFireCandidate(owner, entity, camera, minDepth, maxRadius = AUTO_FIRE_LOCK_RADIUS) {
    const range = owner.position.distanceTo(entity.position);
    if (range > AUTO_FIRE_RANGE) return -1;
    _autoViewPos.copy(entity.position).applyMatrix4(camera.matrixWorldInverse);
    if (-_autoViewPos.z <= minDepth) return -1;
    _autoViewPos.applyMatrix4(camera.projectionMatrix);
    // NDC measures each axis against its own half-side: rescale to the shorter one, so the
    // zone is a circle on screen whatever the aspect ratio.
    const projection = camera.projectionMatrix.elements;
    const aspect = projection[0] > 0 && projection[5] > 0 ? projection[5] / projection[0] : 1;
    const x = aspect >= 1 ? _autoViewPos.x * aspect : _autoViewPos.x;
    const y = aspect >= 1 ? _autoViewPos.y : _autoViewPos.y / aspect;
    const offCentreSq = x * x + y * y;
    if (offCentreSq > maxRadius * maxRadius) return -1;
    return offCentreSq + (range / AUTO_FIRE_RANGE) * 0.1;
  }

  _updateAutoFireTarget(owner, fairies, cloud, camera, spatialGrid, now) {
    const state = this._autoFire;
    if (!camera?.matrixWorldInverse || !camera.projectionMatrix) {
      state.target = null;
      return null;
    }
    camera.updateMatrixWorld?.();
    // Enemies between the camera and the shooter are on screen but behind its back.
    _autoViewPos.copy(owner.position).applyMatrix4(camera.matrixWorldInverse);
    const minDepth = Math.max(camera.near ?? 0, -_autoViewPos.z);

    // A lock is kept out to the release radius and dropped the moment the enemy is past it.
    if (state.target && (!this._isAutoFireEnemy(owner, state.target)
      || this._scoreAutoFireCandidate(owner, state.target, camera, minDepth, AUTO_FIRE_RELEASE_RADIUS) < 0)) {
      state.target = null;
    }
    if (now < state.nextScanAt) return state.target;
    state.nextScanAt = now + AUTO_FIRE_SCAN_INTERVAL;

    const previous = state.target;
    _autoCandidates.length = 0;
    for (let i = 0; i < fairies.length; i++) {
      const entity = fairies[i];
      if (!this._isAutoFireEnemy(owner, entity)) continue;
      // New enemies have to be inside the lock radius; the current one may sit in the outer band.
      const maxRadius = entity === previous ? AUTO_FIRE_RELEASE_RADIUS : AUTO_FIRE_LOCK_RADIUS;
      const score = this._scoreAutoFireCandidate(owner, entity, camera, minDepth, maxRadius);
      if (score >= 0) _autoCandidates.push({ entity, score });
    }
    _autoCandidates.sort((a, b) => a.score - b.score);

    state.target = null;
    const checks = Math.min(_autoCandidates.length, AUTO_FIRE_MAX_SIGHT_CHECKS);
    const origin = checks > 0 ? getRocketSpawnPosition(owner, owner.getAimDirection(_noTargets), _autoOrigin) : null;
    for (let i = 0; i < checks; i++) {
      const candidate = _autoCandidates[i].entity;
      _autoDir.subVectors(candidate.position, origin);
      if (_autoDir.lengthSq() < 1e-6) continue;
      _autoDir.normalize();
      // Only lock on when the shot would really land: no tree, wall or cloud in between (allies are shot through).
      if (this._traceShot(owner, origin, _autoDir, fairies, cloud, spatialGrid).hit === candidate) {
        state.target = candidate;
        break;
      }
    }
    _autoCandidates.length = 0;
    if (state.target && state.target !== previous) state.lockedAt = now;
    return state.target;
  }

  /** A fresh lock fires only after the enemy stayed in the zone for a moment. */
  _isAutoFireLockReady(now) {
    return this._autoFire.target !== null && now - this._autoFire.lockedAt >= AUTO_FIRE_LOCK_DELAY;
  }

  update(fairies, dt, scene, arena, cloud = null, camera = null, spatialGrid = null) {
    const newShots = [];
    this._arena = arena ?? null;
    this._lastStepDt = dt;
    const now = performance.now();

    this._updatePlasmaBolts(dt, fairies, cloud, scene);
    this._updateBeamLines(dt, scene);

    let autoFireSeen = false;
    for (const fairy of fairies) {
      if (fairy.isDead) continue;

      const autoFire = fairy.autoFire === true && fairy.type !== 'bot';
      const autoTarget = autoFire
        ? this._updateAutoFireTarget(fairy, fairies, cloud, camera, spatialGrid, now)
        : null;
      if (autoFire) autoFireSeen = true;

      const burstState = this._getBurstState(fairy);
      if (burstState.remaining > 0) {
        if (now >= burstState.nextShotAt) {
          if (autoFire) {
            // The burst stays on the enemy it started on only while that enemy is still the
            // lock. Once it slipped out of the zone (or was thrown out of reach by a hit) an
            // automatic burst stops instead of chasing it; a clicked one goes on along the crosshair.
            if (burstState.aimTarget !== autoTarget) burstState.aimTarget = null;
            if (!burstState.aimTarget && !burstState.clicked) {
              burstState.remaining = 0;
              continue;
            }
          }
          const shot = this._emitBurstShot(fairy, fairies, cloud, camera, spatialGrid, scene, {
            burstIndex: BURST_SHOT_COUNT - burstState.remaining,
            burstSize: BURST_SHOT_COUNT,
            burstId: burstState.burstId,
            aimTarget: autoFire ? burstState.aimTarget : null,
          });
          if (shot) newShots.push(shot);
          burstState.remaining -= 1;
          burstState.nextShotAt = now + BURST_INTERVAL_MS;
        }
        continue;
      }

      if (fairy.canFire()) {
        // An automatic burst needs a lock that has settled; a click fires at once.
        const lockReady = autoTarget !== null && this._isAutoFireLockReady(now);
        if (fairy.type !== 'bot' && !fairy.intentToFire && !lockReady) continue;
        // One cadence for automatic and clicked bursts, so clicking never out-shoots auto-fire.
        if (autoFire && now - (fairy.lastFireTime ?? 0) < AUTO_FIRE_BURST_COOLDOWN) continue;
        fairy.onFire();
        burstState.burstId += 1;
        burstState.remaining = BURST_SHOT_COUNT - 1;
        burstState.nextShotAt = now + BURST_INTERVAL_MS;
        burstState.aimTarget = autoTarget;
        burstState.clicked = fairy.intentToFire === true;
        const shot = this._emitBurstShot(fairy, fairies, cloud, camera, spatialGrid, scene, {
          burstIndex: 0,
          burstSize: BURST_SHOT_COUNT,
          burstId: burstState.burstId,
          aimTarget: autoTarget,
        });
        if (shot) newShots.push(shot);
      }
    }
    if (!autoFireSeen) this._autoFire.target = null;

    // update active rockets — mark expired ones but don't remove yet
    for (const r of this._rockets) {
      if (r.hasExploded) continue;
      r.update(dt);
      r.bounceGrace = Math.max(0, (r.bounceGrace ?? 0) - dt);

      this._handleRocketBounce(r, arena);
    }

    return newShots;
  }

  /**
   * What a shot from `origin` along `dir` runs into first: a fairy, the cloud or
   * arena decor. The returned object is reused, so read it before the next trace.
   */
  _traceShot(fairy, origin, dir, fairies, cloud, spatialGrid) {
    let hit = null;
    let hitCloud = false;
    let hitDistance = LASER_RANGE;

    const hitCandidates = spatialGrid
      ? (spatialGrid.queryRayInto(origin, dir, LASER_RANGE, _rayCandidates), _rayCandidates)
      : fairies;

    // No friendly fire: shots fly through teammates.
    const shooterTeam = getFairyTeamId(fairy);

    for (let i = 0; i < hitCandidates.length; i++) {
      const target = hitCandidates[i];
      if (target === fairy || target.isDead || target.type === 'rocket' || target.gameState !== 'active') continue;
      if (shooterTeam !== null && getFairyTeamId(target) === shooterTeam) continue;

      const distance = intersectRayMovingSphere(
        origin,
        dir,
        target.previousPosition ?? target.position,
        target.position,
        getEntityAimRadius(target, origin),
        hitDistance,
      );
      if (distance !== null && distance < hitDistance) {
        hitDistance = distance;
        hit = target;
        hitCloud = false;
      }
    }

    if (cloud && cloud.health > 0) {
      const cloudDistance = this._intersectSphere(origin, dir, cloud.position, cloud.radius, hitDistance);
      if (cloudDistance !== null && cloudDistance < hitDistance) {
        hitDistance = cloudDistance;
        hit = null;
        hitCloud = true;
      }
    }

    const staticHit = this._intersectArenaDecor(origin, dir, this._arena, hitDistance);
    if (staticHit && staticHit.distance < hitDistance) {
      hitDistance = staticHit.distance;
      hit = null;
      hitCloud = false;
    }

    _trace.hit = hit;
    _trace.hitCloud = hitCloud;
    _trace.hitDistance = hitDistance;
    _trace.staticHit = staticHit;
    return _trace;
  }

  _emitBurstShot(fairy, fairies, cloud, camera, spatialGrid, scene, { burstIndex = 0, burstSize = 1, burstId = 0, aimTarget = null } = {}) {
    _tmpTargets.length = 0;
    for (let i = 0; i < fairies.length; i++) {
      if (fairies[i] !== fairy && !fairies[i].isDead) _tmpTargets.push(fairies[i]);
    }
    const fallbackDir = fairy.getAimDirection(_tmpTargets);
    const origin = getRocketSpawnPosition(fairy, fallbackDir, _spawnPos);
    const power = 1.0;
    let dir = null;
    if (aimTarget) {
      // Auto-fire: straight at the locked enemy instead of along the camera centre.
      _playerAimDir.subVectors(aimTarget.position, origin);
      if (_playerAimDir.lengthSq() > 1e-6) dir = _playerAimDir.normalize();
    }
    if (!dir) {
      dir = fairy.type === 'player'
        ? getPlayerShotDirection(origin, camera, fallbackDir, fairies, fairy, cloud, LASER_RANGE, _playerAimDir)
        : fallbackDir;
    }

    const { hit, hitCloud, hitDistance, staticHit } = this._traceShot(fairy, origin, dir, fairies, cloud, spatialGrid);

    if (hit || hitCloud) {
      _beamHitPoint.copy(origin).addScaledVector(dir, hitDistance);
      const hitPointStored = _beamHitPoint.clone();
      this._hitscanHits.push({
        type: 'plasma',
        owner: fairy,
        direction: dir.clone(),
        power,
        position: hitPointStored,
        endPoint: hitPointStored,
        hitEntity: hit,
        hitCloud,
        sideSign: Math.sign((-dir.z) + dir.x) || 1,
        distance: hitDistance,
        burstIndex,
        burstSize,
        burstId,
      });
    }

    const visualStart = fairy.type === 'player'
      ? getPlayerVisualOrigin(fairy, camera, dir, _spawnWorld)
      : origin;
    _beamVisStart.copy(visualStart);
    _beamVisEnd.copy(visualStart).addScaledVector(dir, hitDistance);
    this._createBeamVisual(_beamVisStart, _beamVisEnd, power, scene, fairy.shotColor ?? fairy.color);

    return {
      owner: fairy,
      direction: dir.clone(),
      position: _beamVisStart.clone(),
      endPoint: _beamVisEnd.clone(),
      hitEntity: hit,
      hitCloud,
      hitObstacle: staticHit?.obstacle ?? null,
      velocity: new THREE.Vector3(dir.x * LASER_PROJECTILE_SPEED, dir.y * LASER_PROJECTILE_SPEED, dir.z * LASER_PROJECTILE_SPEED),
      shooterId: fairy.id,
      power,
      color: fairy.shotColor ?? fairy.color,
      isPlayer: fairy.type === 'player',
      distance: hitDistance,
      burstIndex,
      burstSize,
      burstId,
    };
  }

  _firePlasma(fairy, origin, direction, power, scene) {
    const sideVector = new THREE.Vector3(-direction.z, 0, direction.x).normalize();
    const sideSign = Math.sign(sideVector.x + sideVector.z) || 1;

    const mesh = this._createPlasmaMesh(power, fairy.shotColor ?? (fairy.color || 0x00ffff));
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
    // Geometry is shared through _getPlasmaGeo; only the (colour-specific) materials belong to the bolt.
    const core = new THREE.Mesh(
      _getPlasmaGeo(0.11 + power * 0.04),
      new THREE.MeshBasicMaterial({
        color: coreColor,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const glow = new THREE.Mesh(
      _getPlasmaGeo(0.24 + power * 0.05),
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
      const t = intersectRayMovingSphere(
        origin,
        direction,
        entity.previousPosition ?? entity.position,
        entity.position,
        getEntityAimRadius(entity, origin),
        hitDistance,
      );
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

    const staticHit = this._intersectArenaDecor(origin, direction, this._arena, hitDistance);
    if (staticHit && staticHit.distance < hitDistance) {
      hitDistance = staticHit.distance;
      hitEntity = null;
      hitCloud = false;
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

  _createBeamVisual(from, to, power, scene, colorHex) {
    _beamVisDir.subVectors(to, from);
    const len = _beamVisDir.length();
    _beamVisDir.normalize();
    const slugLen = Math.min(1.8, Math.max(0.95, len * 0.22));
    _beamSlugPos.copy(from).addScaledVector(_beamVisDir, Math.min(len * 0.28, 1.2));

    _beamQuat.setFromUnitVectors(_beamUp, _beamVisDir);

    const glowGeo = _getBeamGeo('g', 0.22 + power * 0.04, slugLen * 1.05, 5, 10);
    const trailGeo = _getBeamGeo('t', 0.06 + power * 0.02, slugLen * 1.4, 4, 8);
    const b = this._acquireBeam(glowGeo, trailGeo);

    b.beam.position.copy(_beamSlugPos);
    b.beam.setRotationFromQuaternion(_beamQuat);
    b.trail.position.z = slugLen * 0.18;
    b.glowMat.color.setHex(colorHex || 0x44ddff);
    b.trailMat.color.setHex(colorHex || 0x88eeff);
    b.glowMat.opacity = BEAM_GLOW_OPACITY;
    b.trailMat.opacity = BEAM_TRAIL_OPACITY;
    b.life = LASER_BEAM_TIME;
    b.maxLife = LASER_BEAM_TIME;
    b.scene = scene;
    // A recycled beam is still in the scene; an idle pooled one was removed when it expired.
    if (b.beam.parent !== scene) scene.add(b.beam);
    this._beamLines.push(b);
  }

  /**
   * Hands out a beam object: an idle pooled one if there is one, a freshly built one while the pool
   * is below its cap, otherwise the oldest live beam (taken over mid-fade, it is the closest to gone).
   * Nothing is allocated once the pool has grown to the number of beams alive at the same time.
   */
  _acquireBeam(glowGeo, trailGeo) {
    let b = this._beamPool.pop();
    if (!b && this._beamLines.length >= BEAM_POOL_MAX) {
      b = this._beamLines.shift();
    }
    if (!b) {
      const beam = new THREE.Group();
      const glowMat = _createBeamMaterial(BEAM_GLOW_OPACITY);
      const trailMat = _createBeamMaterial(BEAM_TRAIL_OPACITY);
      const glow = new THREE.Mesh(glowGeo, glowMat);
      const trail = new THREE.Mesh(trailGeo, trailMat);
      beam.add(glow);
      beam.add(trail);
      return { beam, glow, trail, glowMat, trailMat, life: 0, maxLife: LASER_BEAM_TIME, scene: null };
    }
    // The shared geometry depends on the shot length, so a reused beam swaps it. That costs no GPU
    // work: cached geometries are uploaded once, on their first draw, and then stay alive.
    if (b.glow.geometry !== glowGeo) b.glow.geometry = glowGeo;
    if (b.trail.geometry !== trailGeo) b.trail.geometry = trailGeo;
    return b;
  }

  /** Takes a beam out of its scene and back into the idle pool. Geometry and materials stay alive. */
  _releaseBeam(b) {
    b.scene?.remove(b.beam);
    b.scene = null;
    this._beamPool.push(b);
  }

  _updateBeamLines(dt) {
    let write = 0;
    for (let i = 0; i < this._beamLines.length; i++) {
      const b = this._beamLines[i];
      b.life -= dt;
      if (b.life <= 0) {
        this._releaseBeam(b);
        continue;
      }
      // Each beam fades through its own materials, so beams fade independently of one another.
      const alpha = b.life / b.maxLife;
      b.glowMat.opacity = alpha * BEAM_GLOW_OPACITY;
      b.trailMat.opacity = alpha * BEAM_TRAIL_OPACITY;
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
      const boltTeam = getFairyTeamId(bolt.owner);
      for (const entity of fairies) {
        if (entity === bolt.owner || entity.isDead || entity.type === 'rocket' || entity.gameState !== 'active') continue;
        if (boltTeam !== null && getFairyTeamId(entity) === boltTeam) continue;
        const distance = this._intersectSegmentMovingSphere(
          bolt.previousPosition,
          bolt.position,
          entity.previousPosition ?? entity.position,
          entity.position,
          getEntityAimRadius(entity, bolt.previousPosition),
        );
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

      const staticHit = this._intersectArenaDecorSegment(bolt.previousPosition, bolt.position, this._arena, hitDistance);
      if (staticHit && staticHit.distance < hitDistance) {
        hitDistance = staticHit.distance;
        hitEntity = null;
        hitCloud = false;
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

  _intersectSegmentMovingSphere(start, end, centerStart, centerEnd, radius) {
    const staticHit = this._intersectSegmentSphere(start, end, centerEnd, radius);
    if (staticHit !== null) return staticHit;

    const movingDistance = this._distanceBetweenSegments(start, end, centerStart, centerEnd);
    if (movingDistance > radius) return null;

    return 0;
  }

  _distanceBetweenSegments(aStart, aEnd, bStart, bEnd) {
    _movingAStart.copy(aStart);
    _movingAEnd.copy(aEnd);
    _movingBStart.copy(bStart);
    _movingBEnd.copy(bEnd);
    _movingDirA.subVectors(_movingAEnd, _movingAStart);
    _movingDirB.subVectors(_movingBEnd, _movingBStart);
    _movingBetween.subVectors(_movingAStart, _movingBStart);

    const a = _movingDirA.dot(_movingDirA);
    const e = _movingDirB.dot(_movingDirB);
    const f = _movingDirB.dot(_movingBetween);

    let s = 0;
    let t = 0;

    if (a <= 1e-6 && e <= 1e-6) return _movingAStart.distanceTo(_movingBStart);
    if (a <= 1e-6) {
      t = THREE.MathUtils.clamp(f / e, 0, 1);
    } else {
      const c = _movingDirA.dot(_movingBetween);
      if (e <= 1e-6) {
        s = THREE.MathUtils.clamp(-c / a, 0, 1);
      } else {
        const b = _movingDirA.dot(_movingDirB);
        const denom = a * e - b * b;
        if (denom !== 0) {
          s = THREE.MathUtils.clamp((b * f - c * e) / denom, 0, 1);
        }
        t = (b * s + f) / e;
        if (t < 0) {
          t = 0;
          s = THREE.MathUtils.clamp(-c / a, 0, 1);
        } else if (t > 1) {
          t = 1;
          s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
        }
      }
    }

    _movingClosestA.copy(_movingDirA).multiplyScalar(s).add(_movingAStart);
    _movingClosestB.copy(_movingDirB).multiplyScalar(t).add(_movingBStart);
    return _movingClosestA.distanceTo(_movingClosestB);
  }

  _intersectArenaDecor(origin, direction, arena, maxDist) {
    if (!arena?.getStaticObstacles) return null;

    let bestHit = null;
    let bestDistance = maxDist;
    for (const obstacle of arena.getStaticObstacles()) {
      for (const candidate of this._getArenaDecorCollisionCandidates(obstacle, origin.y)) {
        if (origin.y > candidate.top) continue;
        const center = _staticHitPoint.set(candidate.x, origin.y, candidate.z);
        const distance = this._intersectSphere(origin, direction, center, candidate.radius, bestDistance);
        if (distance !== null && distance < bestDistance) {
          bestDistance = distance;
          bestHit = { distance, obstacle };
        }
      }
    }

    const shellHitDistance = this._intersectArenaShellRay(origin, direction, arena, bestDistance);
    if (shellHitDistance !== null && shellHitDistance < bestDistance) {
      bestDistance = shellHitDistance;
      bestHit = {
        distance: shellHitDistance,
        obstacle: {
          name: 'arena-shell-wall',
          userData: {
            isArenaShell: true,
            isGlass: arena?.getArenaConfig?.()?.wallTexture === 'glass-grid',
          },
        },
      };
    }

    return bestHit;
  }

  _intersectArenaDecorSegment(start, end, arena, maxDist) {
    if (!arena?.getStaticObstacles) return null;

    let bestHit = null;
    let bestDistance = maxDist;
    for (const obstacle of arena.getStaticObstacles()) {
      for (const candidate of this._getArenaDecorCollisionCandidates(obstacle, (start.y + end.y) * 0.5)) {
        if (Math.min(start.y, end.y) > candidate.top) continue;
        const center = _staticHitPoint.set(candidate.x, (start.y + end.y) * 0.5, candidate.z);
        const distance = this._intersectSegmentSphere(start, end, center, candidate.radius);
        if (distance !== null && distance < bestDistance) {
          bestDistance = distance;
          bestHit = { distance, obstacle };
        }
      }
    }

    const shellHitDistance = this._intersectArenaShellSegment(start, end, arena, bestDistance);
    if (shellHitDistance !== null && shellHitDistance < bestDistance) {
      bestDistance = shellHitDistance;
      bestHit = {
        distance: shellHitDistance,
        obstacle: {
          name: 'arena-shell-wall',
          userData: {
            isArenaShell: true,
            isGlass: arena?.getArenaConfig?.()?.wallTexture === 'glass-grid',
          },
        },
      };
    }

    return bestHit;
  }

  _intersectArenaShellRay(origin, direction, arena, maxDist) {
    const arenaConfig = arena?.getArenaConfig?.();
    if (!arenaConfig || maxDist <= 0) return null;
    if (!isArenaPointInsideBounds(origin.x, origin.y, origin.z, 0, arenaConfig)) return null;

    const endX = origin.x + direction.x * maxDist;
    const endY = origin.y + direction.y * maxDist;
    const endZ = origin.z + direction.z * maxDist;
    if (isArenaPointInsideBounds(endX, endY, endZ, 0, arenaConfig)) return null;

    let lo = 0;
    let hi = maxDist;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) * 0.5;
      const x = origin.x + direction.x * mid;
      const y = origin.y + direction.y * mid;
      const z = origin.z + direction.z * mid;
      if (isArenaPointInsideBounds(x, y, z, 0, arenaConfig)) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return hi;
  }

  _intersectArenaShellSegment(start, end, arena, maxDist) {
    const arenaConfig = arena?.getArenaConfig?.();
    if (!arenaConfig || maxDist <= 0) return null;
    if (!isArenaPointInsideBounds(start.x, start.y, start.z, 0, arenaConfig)) return null;
    if (isArenaPointInsideBounds(end.x, end.y, end.z, 0, arenaConfig)) return null;

    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dz = end.z - start.z;
    const segmentLength = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (segmentLength <= 0.0001) return null;

    let lo = 0;
    let hi = Math.min(maxDist, segmentLength);
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) * 0.5;
      const t = mid / segmentLength;
      const x = start.x + dx * t;
      const y = start.y + dy * t;
      const z = start.z + dz * t;
      if (isArenaPointInsideBounds(x, y, z, 0, arenaConfig)) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return hi;
  }

  _getArenaDecorCollisionCandidates(obstacle, sampleY) {
    const candidates = [];
    const radius = obstacle?.userData?.radius;
    if (!Number.isFinite(radius) || radius <= 0 || !obstacle?.position) return candidates;

    const obstacleBaseY = obstacle.position.y ?? 0;
    const baseTop = obstacleBaseY + (obstacle.userData?.collisionTop ?? obstacle.userData?.top ?? Infinity);
    candidates.push({ x: obstacle.position.x, z: obstacle.position.z, radius, top: baseTop });

    const rotationY = obstacle.rotation?.y ?? 0;
    const cosY = Math.cos(rotationY);
    const sinY = Math.sin(rotationY);
    for (const node of obstacle.userData?.collisionNodes ?? []) {
      const offsetX = node.offsetX ?? 0;
      const offsetZ = node.offsetZ ?? 0;
      candidates.push({
        x: obstacle.position.x + offsetX * cosY - offsetZ * sinY,
        z: obstacle.position.z + offsetX * sinY + offsetZ * cosY,
        radius: node.radius ?? radius,
        top: obstacleBaseY + (node.top ?? (obstacle.userData?.collisionTop ?? obstacle.userData?.top ?? Infinity)),
      });
    }

    return candidates;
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

    const obstacles = arena.getStaticObstacles?.() ?? arena.group.children.filter(c => c.userData.isObstacle);
    for (const obstacle of obstacles) {
      if (rocket.hasExploded) return;
      let bestCollision = null;
      for (const candidate of this._getArenaDecorCollisionCandidates(obstacle, rocket.position.y)) {
        const dx = rocket.position.x - candidate.x;
        const dz = rocket.position.z - candidate.z;
        const minDist = rocket.radius + candidate.radius;
        const distSq = dx * dx + dz * dz;
        if (rocket.position.y > candidate.top || distSq >= minDist * minDist) continue;
        if (!bestCollision || distSq < bestCollision.distSq) {
          bestCollision = { dx, dz, minDist, distSq, x: candidate.x, z: candidate.z };
        }
      }
      if (bestCollision) {
        const dist = Math.max(0.0001, Math.sqrt(bestCollision.distSq));
        _bounceNormal.set(bestCollision.dx / dist, 0, bestCollision.dz / dist);
        rocket.position.x = bestCollision.x + _bounceNormal.x * bestCollision.minDist;
        rocket.position.z = bestCollision.z + _bounceNormal.z * bestCollision.minDist;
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
      const rocketTeam = getFairyTeamId(r.owner);
      for (const e of entities) {
        if (e.isDead || e === r.owner || e.type === 'rocket') continue;
        if (rocketTeam !== null && getFairyTeamId(e) === rocketTeam) continue;
        const aimRadius = getEntityAimRadius(e, r.position);

        const sweptHit = this._intersectSegmentMovingSphere(
          r.previousPosition ?? r.position,
          r.position,
          e.previousPosition ?? e.position,
          e.position,
          aimRadius,
        );
        const dist = r.position.distanceTo(e.position);
        if (sweptHit !== null || dist <= aimRadius) {
          proximityHit = true;
          break;
        } else if (dist <= aimRadius * 2.0) {
          // Slight homing / attraction within 2 radii
          const currentSpeed = r.velocity.length();
          _spawnPos.subVectors(e.position, r.position).normalize().multiplyScalar(currentSpeed);
          // 0.4 per 60 Hz frame makes it noticeably turn towards the target; scaled by the
          // frame time so the pull is the same at 30 fps and at 144 Hz.
          const stepDt = Number.isFinite(this._lastStepDt) && this._lastStepDt > 0 ? this._lastStepDt : 1 / 60;
          r.velocity.lerp(_spawnPos, 1 - Math.pow(0.6, Math.min(stepDt * 60, 6)));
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
    // Live beams go back to the idle pool (out of the scene) so a following round reuses them.
    for (const b of this._beamLines) {
      scene.remove(b.beam);
      b.scene = null;
      this._beamPool.push(b);
    }
    this._beamLines = [];
  }

  /**
   * Final teardown: takes every beam and bolt out of the scene and frees everything this weapon
   * created for them. Beam materials are owned by their pooled beam and are disposed here; the
   * cached beam/bolt geometries are shared module-wide and are disposed here too (only teardown
   * does this, never a shot expiring). Safe to keep using the weapon afterwards: the pool and the
   * geometry cache simply refill on the next shot.
   */
  dispose(scene = null) {
    for (const b of this._beamLines) {
      (b.scene ?? scene)?.remove(b.beam);
    }
    for (const bolt of this._plasmaBolts) {
      scene?.remove(bolt.mesh);
      bolt.mesh.traverse?.((child) => child.material?.dispose?.());
    }
    this._plasmaBolts = [];
    for (const b of this._beamLines) {
      b.glowMat.dispose();
      b.trailMat.dispose();
    }
    for (const b of this._beamPool) {
      b.glowMat.dispose();
      b.trailMat.dispose();
    }
    this._beamLines = [];
    this._beamPool = [];
    _disposeSharedGeometryCaches();
  }
}

MomentumWeapon.prototype.collectHitscanShots = function() {
  const r = this._hitscanHits;
  this._hitscanHits = [];
  return r;
};
