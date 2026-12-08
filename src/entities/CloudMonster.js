import * as THREE from 'three';
import { ARENA_HEIGHT, FORWARD_SPEED } from '../constants.js';
import { DEFAULT_ARENA_CONFIG, normalizeArenaConfig } from '../core/ArenaConfig.js';
import { getArenaHalfExtentsAtHeight } from '../core/Physics.js';
import { createCloudMesh, recolorFairyMesh } from '../utils/ProceduralModels.js';
import { CLOUD_MAGNET } from '../meta/RoundBoosts.js';
import { getFairyVisualSpheres } from '../core/VisualClearance.js';
import {
  CLOUD_HEAD_SHAPE,
  CLOUD_SEGMENT_SHAPE,
  FAIRY_BODY_SPHERE_INDICES,
  getPuffClusterDistance,
} from './CloudCatchShape.js';

// The catch (CloudCatchShape.js): the cloud catches a fairy when its body comes within this reach
// of the drawn puffs (negative: may sink that far into them first). It follows the tuned catch
// diameter like the round zones' radius did (half of it): with game-tuning.json 2.4 in round one
// (reach -0.5: the body may sink half a metre into the cloud), 3.2 in round three (-0.1: it touches
// the cloud), 4.0 in the last round (caught 0.3 m short of it, where the cloud's pull takes it
// anyway). The -0.1 at 3.2 lets a graze go (the body has to dip 10 cm into a puff, too little to
// see) and keeps the game as hard as with the round zones: over the same 16 scouted flights of the
// video pilot (scripts/video, round three) the heroine was caught 1.59 times a minute either way
// and the bots 14.3 vs 14.4 times. Reach 0 was within the noise too (1.32 and 13.8; 8 flights
// vary by a third), -0.3 clearly easier (0.79 and 12.0).
const CATCH_REACH_AT_REFERENCE_DIAMETER = -0.1;
const CATCH_REFERENCE_DIAMETER = 3.2;
// Drawn scale of a tail segment when it has no mesh (captureBot sets the mesh to this).
const SEGMENT_DRAW_SCALE = 1.06;
// Points along a fairy's last step (relative to the moving part) the catch is also tested at,
// so a fast pass cannot step through a thin puff between two frames.
const SWEEP_SAMPLES = Object.freeze([0, 0.25, 0.5, 0.75]);
const PROJECTED_SAMPLES = Object.freeze([0.5, 1]);

/** Catch reach (m) for a tuned catch diameter: see CATCH_REACH_AT_REFERENCE_DIAMETER. */
export function getCloudCatchReach(captureDiameter) {
  return CATCH_REACH_AT_REFERENCE_DIAMETER + (captureDiameter - CATCH_REFERENCE_DIAMETER) * 0.5;
}

const _toTarget = new THREE.Vector3();
const _segmentDrift = new THREE.Vector3();
const _swirl = new THREE.Vector3();
const _waypointDir = new THREE.Vector3();
const _waveOffset = new THREE.Vector3();
const _obstaclePush = new THREE.Vector3();
const _dangerPull = new THREE.Vector3();
const _capturePoint = new THREE.Vector3();
const _capturePrevious = new THREE.Vector3();
const _bodyCenter = new THREE.Vector3();
const _bodyPrevious = new THREE.Vector3();
const _bodyProjected = new THREE.Vector3();
const _dangerVelocity = new THREE.Vector3();
const _projectedDangerPosition = new THREE.Vector3();
const _faceLookTarget = new THREE.Vector3();
const _faceCluster = new THREE.Vector3();
const _faceDirectionWorld = new THREE.Vector3();
const _faceDirectionLocal = new THREE.Vector3();
const _faceMeshInverse = new THREE.Quaternion();

// The cloud drags nearby fairies toward itself; the player only feels half of that pull.
export const PLAYER_CLOUD_PULL_SCALE = 0.5;

function createSegmentMesh(radius) {
  return createCloudMesh(radius, false);
}

export class CloudMonster {
  constructor(scene) {
    this.type = 'cloud';
    this.scene = scene;
    this._arenaConfig = normalizeArenaConfig(DEFAULT_ARENA_CONFIG);
    this._arenaCenter = new THREE.Vector3();
    this.position = new THREE.Vector3(0, 10, 0);
    this.velocity = new THREE.Vector3(4.6, 0.2, 3.2);
    this.radius = 1.8;
    this.segmentRadius = 1.2;
    this.tailSpacing = 1.78;
    this.baseSpeed = 8.9;
    this.speed = this.baseSpeed;
    this.health = 320;
    this.maxHealth = 320;
    this._aggressionMin = 0.62;
    this._aggressionMax = 0.82;
    this._steerBase = 2.4;
    this._steerScale = 2.1;
    this._playerBias = -0.2;
    this._botBias = 0.2;
    // < 1: the player's distance counts as distance / ratio when picking a target,
    // so the cloud prefers bots unless the player is much closer. 1 = no preference.
    this._playerTargetRatio = 1;
    this._lowTargetHeight = Math.max(4.8, ARENA_HEIGHT * 0.24);
    this._lowTargetBias = 2.9;
    this._topTargetPenalty = 0.75;
    this._captureDiameter = 3.2;
    this._headCaptureRadius = 3.0;
    this._tailCaptureRadius = 2.0;
    this._captureEdgeGrace = 0.28;
    this._headVerticalWeight = 0.78;
    this._tailVerticalWeight = 0.84;
    this.spawnTime = performance.now();
    this._targetId = null;
    this._switchCooldown = 0;
    this._previousPosition = this.position.clone();
    this._faceRelaxUntil = 0;
    this._celebrationMode = false;
    this._enemyMagnet = false; // the Cloud Magnet boost (setEnemyMagnet)
    this._celebrationCenter = new THREE.Vector3();
    this._smoothedFaceDirection = new THREE.Vector3(0, 0, 1);
    this._tailVisualTick = 0;
    this._maxVisibleTailSegments = 8;
    this._dangerNodes = [{ position: this.position, radius: this.radius }];
    this._dangerNodesFrame = -1;
    this._nearestInfoResult = { position: null, gap: 0, isHead: false };
    this._puffVisualTick = 0;

    // Snake patrol waypoints - cloud moves in a circuit when not chasing
    this._patrolAngle = 0;
    this._patrolRadius = 14;
    this._minAltitude = 2.3;
    this._maxAltitude = Math.max(15.5, ARENA_HEIGHT - 4.2);
    this._patrolAltitude = Math.max(8.4, ARENA_HEIGHT * 0.48);
    this._patrolVerticalAmplitude = Math.max(4.4, (this._maxAltitude - this._minAltitude) * 0.32);
    this._patrolVerticalPhase = 0;
    this._cruiseAltitude = (this._minAltitude + this._maxAltitude) * 0.5;
    this._nextCruiseRetargetAt = 0;

    this.mesh = createCloudMesh(this.radius, true);
    this.setArenaConfig(this._arenaConfig);
    this.mesh.position.copy(this.position);
    this.scene.add(this.mesh);
    this._lightningMesh = this.mesh.getObjectByName('lightning'); // cache for perf
    this._facePivot = this.mesh.userData?.facePivot ?? this.mesh.getObjectByName('cloudFacePivot');
    this._facePupils = this.mesh.userData?.pupils ?? [];
    this._faceEyes = [
      this.mesh.getObjectByName('cloudEyeL'),
      this.mesh.getObjectByName('cloudEyeR'),
    ].filter(Boolean);
    this._faceSmile = this.mesh.getObjectByName('cloudSmile');
    this._facePivotBasePosition = this._facePivot?.position?.clone?.() ?? new THREE.Vector3(0, 0.2, 1.2);
    this._faceSmileBasePosition = this._faceSmile?.position?.clone?.() ?? new THREE.Vector3(0, -0.2, 0.05);
    this._blinkTimer = 0.45 + Math.random() * 1.8;
    this._blinkPhase = 0;
    this._blinkDuration = 0.12;
    for (const eye of this._faceEyes) {
      if (!eye) continue;
      eye.userData ??= {};
      eye.userData.baseScaleY = eye.scale.y;
    }
    for (const pupil of this._facePupils) {
      if (!pupil?.userData) continue;
      pupil.userData.basePosition = pupil.position.clone();
      pupil.userData.targetOffsetX = 0;
      pupil.userData.targetOffsetY = 0;
    }
    for (const node of [...this._faceEyes, ...this._facePupils, this._faceSmile]) {
      if (!node?.material) continue;
      node.material.depthWrite = false;
      node.material.depthTest = false;
      node.renderOrder = Math.max(node.renderOrder ?? 0, 14);
    }

    this.tail = [];
    this._applyCaptureDiameter(this._captureDiameter);
  }

  setFaceCalm(durationSeconds = 0.9) {
    const ms = Math.max(0.1, durationSeconds) * 1000;
    this._faceRelaxUntil = Math.max(this._faceRelaxUntil, performance.now() + ms);
  }

  setCelebrationMode(active, center = null) {
    this._celebrationMode = !!active;
    if (center) this._celebrationCenter.copy(center);
    if (this._celebrationMode) {
      this.reset();
      this.setFaceCalm(9999);
    } else {
      this._faceRelaxUntil = 0;
    }
  }

  setArenaConfig(nextConfig = DEFAULT_ARENA_CONFIG) {
    this._arenaConfig = normalizeArenaConfig(nextConfig);
    this._arenaCenter.set(
      this._arenaConfig.collisionOffset.x,
      this._arenaConfig.collisionOffset.y,
      this._arenaConfig.collisionOffset.z,
    );
    this._minAltitude = this._arenaConfig.collisionOffset.y + 2.3;
    this._maxAltitude = this._arenaConfig.collisionOffset.y + Math.max(15.5, this._arenaConfig.height - 4.2);
    this._patrolRadius = Math.max(9, Math.min(this._arenaConfig.width, this._arenaConfig.depth) * 0.22);
    this._patrolAltitude = this._arenaConfig.collisionOffset.y + Math.max(8.4, this._arenaConfig.height * 0.48);
    this._patrolVerticalAmplitude = Math.max(4.0, (this._maxAltitude - this._minAltitude) * 0.32);
    this._lowTargetHeight = this._arenaConfig.collisionOffset.y + Math.max(4.8, this._arenaConfig.height * 0.24);
    this._cruiseAltitude = THREE.MathUtils.clamp(this._cruiseAltitude, this._minAltitude + 0.6, this._maxAltitude - 0.6);

    if (!Number.isFinite(this.position.x) || !Number.isFinite(this.position.y) || !Number.isFinite(this.position.z)) {
      this.position.set(this._arenaCenter.x, this._arenaConfig.collisionOffset.y + 10, this._arenaCenter.z);
    }
  }

  _retargetCruiseAltitude(now = performance.now(), force = false) {
    if (!force && now < this._nextCruiseRetargetAt) return;
    const span = Math.max(1.5, this._maxAltitude - this._minAltitude);
    const laneCount = 12;
    const laneHeight = span / laneCount;
    const laneIndex = ((Math.floor(now * 0.00023) + this.tail.length) % laneCount + laneCount) % laneCount;
    const laneCenter = this._minAltitude + (laneIndex + 0.5) * laneHeight;
    this._cruiseAltitude = THREE.MathUtils.clamp(
      laneCenter + (Math.random() - 0.5) * laneHeight * 0.8,
      this._minAltitude + 0.45,
      this._maxAltitude - 0.45,
    );
    this._nextCruiseRetargetAt = now + 1000 + Math.random() * 1300;
  }

  _applyCaptureDiameter(captureDiameter) {
    this._captureDiameter = captureDiameter;
    // Round zones: only the nearest-part lookup (getNearestBodyPoint) still uses them. The catch,
    // the pull, the bots and the warnings go by the drawn puffs (CloudCatchShape.js).
    this._headCaptureRadius = Math.max(captureDiameter * 0.5, this.radius * 0.62);
    this._tailCaptureRadius = Math.max(this._headCaptureRadius * 0.72, this.segmentRadius * 0.75);
    this._catchReach = getCloudCatchReach(captureDiameter);
  }

  setRuntimeTuning(tuning = {}) {
    const aggression = Number.isFinite(tuning.cloudAggression) ? tuning.cloudAggression : 0.68;
    const captureDiameter = Number.isFinite(tuning.cloudCaptureDiameter) ? tuning.cloudCaptureDiameter : 3.2;
    const cloudSpeedPercent = Number.isFinite(tuning.cloudSpeedPercent) ? tuning.cloudSpeedPercent : 50;
    const playerFlightSpeed = Number.isFinite(tuning.playerFlightSpeed) ? tuning.playerFlightSpeed : 1.0;
    const cloudSpeed = FORWARD_SPEED * playerFlightSpeed * cloudSpeedPercent / 100;

    this.baseSpeed = cloudSpeed + aggression * 2.1;
    this._aggressionMin = THREE.MathUtils.clamp(0.48 + aggression * 0.18, 0.48, 0.82);
    this._aggressionMax = THREE.MathUtils.clamp(0.62 + aggression * 0.22, 0.64, 0.95);
    this._steerBase = 1.8 + aggression * 0.7;
    this._steerScale = 1.6 + aggression * 1.25;
    this._playerBias = THREE.MathUtils.lerp(0.35, -0.8, aggression);
    this._botBias = THREE.MathUtils.lerp(-0.15, 0.45, aggression);
    this._captureEdgeGrace = THREE.MathUtils.lerp(0.2, 0.34, aggression);
    this._playerTargetRatio = Number.isFinite(tuning.cloudPlayerTargetRatio)
      ? THREE.MathUtils.clamp(tuning.cloudPlayerTargetRatio, 0.2, 1)
      : 1;
    this._applyCaptureDiameter(captureDiameter);
    this.speed = this.baseSpeed;
  }

  getRuntimeStats() {
    return {
      aggressionMin: this._aggressionMin,
      aggressionMax: this._aggressionMax,
      speed: this.baseSpeed,
      captureDiameter: this._captureDiameter,
      playerTargetRatio: this._playerTargetRatio,
    };}

  isActive() {
    return this.health > 0;
  }

  getDangerNodes(frame = -1) {
    if (frame >= 0 && frame === this._dangerNodesFrame) return this._dangerNodes;
    this._dangerNodesFrame = frame;
    this._dangerNodes[0].position = this.position;
    this._dangerNodes[0].radius = this.radius;
    let writeIndex = 1;
    for (const node of this.tail) {
      if (!this._dangerNodes[writeIndex]) {
        this._dangerNodes[writeIndex] = { position: node.segmentPosition, radius: this.segmentRadius };
      } else {
        this._dangerNodes[writeIndex].position = node.segmentPosition;
        this._dangerNodes[writeIndex].radius = this.segmentRadius;
      }
      writeIndex++;
    }
    this._dangerNodes.length = writeIndex;
    return this._dangerNodes;
  }

  /** The head or tail segment centre nearest to `position` (a live reference: read, don't keep). */
  getNearestBodyPoint(position) {
    return this._getNearestDangerInfo(position, 0, 1)?.position ?? this.position;
  }

  _getEntityCaptureRadius(entity) {
    return entity?.getCloudCaptureRadius?.() ?? entity?.cloudCaptureRadius ?? entity?.radius ?? 0;
  }

  /** Where the cloud measures the entity from: a fairy's drawn centre (Fairy.getCloudCapturePoint), else its position. */
  _getEntityCapturePoint(entity) {
    return entity?.getCloudCapturePoint?.(_capturePoint) ?? entity.position;
  }

  /** The capture point one frame ago: the previous position, offset like the current point. */
  _getEntityPreviousCapturePoint(entity, point) {
    if (!entity?.previousPosition) return null;
    return _capturePrevious.copy(entity.previousPosition).add(point).sub(entity.position);
  }

  _getNearestDangerInfo(position, radius, captureScale = 1) {
    const headRadius = this._headCaptureRadius * captureScale + radius;
    const headDist = this._getWeightedDistance(this.position, position, this._headVerticalWeight);
    let bestGap = headDist - headRadius;
    let bestPos = this.position;
    let bestIsHead = true;

    for (const node of this.tail) {
      const tailRadius = Math.max(this._tailCaptureRadius * captureScale, this.segmentRadius * 0.72) + radius;
      const tailDist = this._getWeightedDistance(node.segmentPosition, position, this._tailVerticalWeight);
      const gap = tailDist - tailRadius;
      if (gap < bestGap) {
        bestGap = gap;
        bestPos = node.segmentPosition;
        bestIsHead = false;
      }
    }

    this._nearestInfoResult.position = bestPos;
    this._nearestInfoResult.gap = bestGap;
    this._nearestInfoResult.isHead = bestIsHead;
    return this._nearestInfoResult;
  }

  _getProjectedDangerPosition(entity, dt, from = entity?.position) {
    if (!entity?.velocity) return null;
    const projectedDistanceSq = entity.velocity.lengthSq() * dt * dt;
    if (projectedDistanceSq < 0.0036) return null;
    return _projectedDangerPosition.copy(from).addScaledVector(entity.velocity, dt);
  }

  /** Cloud Magnet boost: the cloud reaches for the player's enemies from farther and harder. */
  setEnemyMagnet(active = false) {
    this._enemyMagnet = active === true;
  }

  _pullEntityTowardDanger(entity, dt, captureScale = 1, pullScale = 1, shellScale = 1) {
    if (!entity?.velocity || entity.isDead || entity.gameState !== 'active') return;

    const point = this._getEntityCapturePoint(entity);
    // How far the fairy's body is from the catch, measured to the drawn puffs like the catch
    // itself (the pull starts a shell outside it); the pull goes towards that part's centre.
    const nearest = this._getNearestCatchPart(entity, captureScale, 2.2 * shellScale);

    const speedTowardDanger = entity.velocity.dot(_dangerPull.subVectors(nearest.position, point).normalize());
    const speedShellBonus = THREE.MathUtils.clamp(speedTowardDanger * dt * 0.22, 0, 0.7);
    const pullShell = ((nearest.isHead ? 1.38 : 0.88) + speedShellBonus) * shellScale;
    if (nearest.gap > pullShell) return;

    if (nearest.gap <= 0) {
      // Entity is inside capture zone — damp any escape velocity so high-speed
      // knockback fairies don't tunnel through the cloud in a single frame.
      if (_dangerPull.lengthSq() < 0.0001) return;
      const escapeSpeed = -entity.velocity.dot(_dangerPull); // positive = moving away
      if (escapeSpeed > 0.5) {
        entity.velocity.addScaledVector(_dangerPull, escapeSpeed * Math.min(1, dt * 40));
      }
      return;
    }

    if (_dangerPull.lengthSq() < 0.0001) return;

    const urgency = THREE.MathUtils.clamp(1 - nearest.gap / pullShell, 0, 1);
    const speedUrgency = THREE.MathUtils.clamp(speedTowardDanger / 10, 0, 1);
    const verticalUrgency = THREE.MathUtils.clamp(Math.abs(nearest.position.y - point.y) / 4.5, 0, 1);
    const pullStrength = (nearest.isHead ? 6.4 : 4.9) + urgency * 6.4 + verticalUrgency * 2.2 + speedUrgency * 2.2;
    entity.velocity.addScaledVector(_dangerPull, pullStrength * pullScale * dt);
    entity.position.addScaledVector(_dangerPull, dt * (0.2 + urgency * 0.28 + verticalUrgency * 0.08) * pullScale);

    if (nearest.gap <= this._captureEdgeGrace && speedTowardDanger > 2.4) {
      _dangerVelocity.copy(entity.velocity);
      const along = _dangerVelocity.dot(_dangerPull);
      _dangerVelocity.addScaledVector(_dangerPull, -along);
      // Damp lateral slip near cloud surface so fast skims get captured instead of ricocheting out.
      entity.velocity.addScaledVector(_dangerVelocity, -Math.min(0.26, dt * 3.8) * pullScale);
      entity.position.addScaledVector(_dangerPull, dt * (0.24 + speedUrgency * 0.18) * pullScale);
    }
  }

  takeHit(amount, explosionPosition = null) {
    if (!this.isActive()) return false;
    this.health = Math.max(0, this.health - amount);
    if (explosionPosition) {
      _segmentDrift.subVectors(this.position, explosionPosition);
      if (_segmentDrift.lengthSq() > 0.0001) {
        _segmentDrift.normalize();
        this.velocity.addScaledVector(_segmentDrift, 4.2);
      }
    }
    return true;
  }

  update(dt, player, bots, greenhouse = null) {
    if (!this.isActive()) {
      this.mesh.visible = false;
      return { consumedPlayer: false, capturedBots: 0, tailCount: this.tail.length };
    }

    if (this._celebrationMode) {
      this.mesh.visible = true;
      // Zero velocity immediately so cloud doesn't drift, then ease to center
      // using frame-rate-independent lerp (lambda=4 → ~75% closure per second).
      this.velocity.set(0, 0, 0);
      const lerpT = 1 - Math.exp(-4 * dt);
      this.position.lerp(this._celebrationCenter, Math.min(1, lerpT));
      this._updateVisuals(dt);
      this._updateFaceGaze([], dt);
      return { consumedPlayer: false, capturedBots: 0, tailCount: this.tail.length };
    }

    this.mesh.visible = true;
    const age = (performance.now() - this.spawnTime) / 1000;
    const now = performance.now();
    this.speed = this.baseSpeed;

    const aggression = THREE.MathUtils.clamp(0.72 + Math.sin(age * 0.18) * 0.08, this._aggressionMin, this._aggressionMax);
    this._currentAggression = aggression;
    this._retargetCruiseAltitude(now);
    const captureScale = THREE.MathUtils.clamp((age - 0.5) / 4, 0.6, 1.0);
    this._switchCooldown = Math.max(0, this._switchCooldown - dt);

    const candidates = [];
    if (player && !player.isDead && player.gameState === 'active' && !player.isInvulnerable) candidates.push(player);
    for (const bot of bots) {
      if (!bot.isDead && bot.gameState === 'active' && !bot.isInvulnerable) candidates.push(bot);
    }

    let desiredVelocity;

    if (candidates.length > 0) {
      // Target selection with sticky targeting
      let target = candidates[0];
      let bestScore = Infinity;
      for (const entity of candidates) {
        const isBot = entity.type === 'bot';
        // Early rounds: the player only wins the comparison when much closer than any bot.
        const playerRatio = entity === player ? this._playerTargetRatio : 1;
        const entityDist = this.position.distanceTo(entity.position) / playerRatio;
        const keepBias = entity.id === this._targetId && this._switchCooldown > 0 ? -4.0 : 0;
        const botBias = isBot ? this._botBias : this._playerBias;
        const lowAltitudeBias = Math.max(0, this._lowTargetHeight - entity.position.y) * this._lowTargetBias * playerRatio;
        const topPenalty = Math.max(0, entity.position.y - (this._maxAltitude - 2.3)) * (this._topTargetPenalty + 0.62);
        const selfTopPenalty = Math.max(0, this.position.y - (this._maxAltitude - 1.8)) * 0.28;
        const score = entityDist + botBias + keepBias - lowAltitudeBias + topPenalty;
        const finalScore = score + selfTopPenalty;
        if (finalScore < bestScore) {
          bestScore = finalScore;
          target = entity;
        }
      }
      if (target.id !== this._targetId) {
        this._targetId = target.id;
        this._switchCooldown = 3.0; // sticky for 3s
      }

      // Chase target directly - full 3D pursuit
      _toTarget.subVectors(target.position, this.position);
      const bottomPressure = THREE.MathUtils.clamp((this._lowTargetHeight - target.position.y) / this._lowTargetHeight, 0, 1);
      const chaseAltitude = THREE.MathUtils.clamp(
        target.position.y
          + Math.sin(now * 0.0017 + target.id * 0.37) * (1.9 + aggression * 1.6)
          - bottomPressure * 1.8
          + (this._cruiseAltitude - this.position.y) * 0.52,
        this._minAltitude + 0.4,
        this._maxAltitude - 0.4,
      );
      const verticalGap = chaseAltitude - this.position.y;
      _toTarget.y = verticalGap * (verticalGap >= 0 ? 1.42 : 1.18);

      if (_toTarget.lengthSq() > 0.01) {
        _toTarget.normalize();
        // Serpentine swerve while chasing
        const swirlStrength = 0.25 + aggression * 0.15;
        const swirlPhase = now * 0.003 + this.position.x * 0.1;
        _swirl.set(
          -_toTarget.z * Math.sin(swirlPhase) * swirlStrength,
          Math.sin(swirlPhase * 1.7) * 2.5 * aggression,
          _toTarget.x * Math.sin(swirlPhase) * swirlStrength,
        );

        const verticalCommit = THREE.MathUtils.clamp(Math.abs(verticalGap) / 6.5, 0, 1);
        const chaseSpeed = this.speed * (1.08 + aggression * 0.14 + verticalCommit * 0.18);
        desiredVelocity = _toTarget.multiplyScalar(chaseSpeed).add(_swirl);
      }
    }

    if (!desiredVelocity) {
      // Patrol mode: figure-8 sweeping the arena - never stationary
      this._patrolAngle += dt * (0.6 + aggression * 0.3);
      this._patrolVerticalPhase += dt * 0.8;
      const px = this._arenaCenter.x + Math.cos(this._patrolAngle) * this._patrolRadius;
      const pz = this._arenaCenter.z + Math.sin(this._patrolAngle * 2) * this._patrolRadius * 0.6; // figure-8
      const py = this._patrolAltitude
        + Math.sin(this._patrolVerticalPhase) * this._patrolVerticalAmplitude
        + Math.sin(this._patrolVerticalPhase * 0.53) * 1.1;
      _waypointDir.set(px - this.position.x, py - this.position.y, pz - this.position.z);
      if (_waypointDir.lengthSq() > 0.01) {
        _waypointDir.normalize().multiplyScalar(this.speed * 0.7);
      }
      desiredVelocity = _waypointDir;
    }

    const waveTime = now * 0.0012;
    _waveOffset.set(
      Math.sin(waveTime * 1.4 + this.position.z * 0.08),
      Math.sin(waveTime * 1.9 + this.position.x * 0.06) * 0.55,
      Math.cos(waveTime * 1.15 + this.position.x * 0.08),
    ).multiplyScalar(0.95 + aggression * 0.9);
    desiredVelocity.add(_waveOffset);

    this._previousPosition.copy(this.position);

    // Smooth steering — aggressive
    const steerRate = Math.min(1, dt * (this._steerBase + aggression * this._steerScale));
    this.velocity.lerp(desiredVelocity, steerRate);

    const topPressure = THREE.MathUtils.clamp((this.position.y - (this._maxAltitude - 2.2)) / 2.2, 0, 1);
    const floorPressure = THREE.MathUtils.clamp((this._minAltitude + 1.3 - this.position.y) / 1.3, 0, 1);
    if (topPressure > 0) this.velocity.y -= (2.2 + aggression * 1.4) * topPressure;
    if (floorPressure > 0) this.velocity.y += (1.8 + aggression * 1.2) * floorPressure;

    // Apply velocity
    this.position.addScaledVector(this.velocity, dt);
    this._avoidStaticObstacles(greenhouse);

    // Clamp to arena - full 3D range
    this.position.y = THREE.MathUtils.clamp(this.position.y, this._minAltitude, this._maxAltitude);
    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(this.position.y, this.radius, this._arenaConfig);
    const localX = this.position.x - this._arenaCenter.x;
    const localZ = this.position.z - this._arenaCenter.z;
    if (this._arenaConfig.shape === 'rectangular') {
      const clampedX = THREE.MathUtils.clamp(localX, -halfWidth, halfWidth);
      const clampedZ = THREE.MathUtils.clamp(localZ, -halfDepth, halfDepth);
      if (clampedX !== localX) this.velocity.x *= -0.35;
      if (clampedZ !== localZ) this.velocity.z *= -0.35;
      this.position.x = this._arenaCenter.x + clampedX;
      this.position.z = this._arenaCenter.z + clampedZ;
    } else {
      const normalizedDistance = Math.sqrt(
        (localX * localX) / Math.max(0.001, halfWidth * halfWidth)
        + (localZ * localZ) / Math.max(0.001, halfDepth * halfDepth)
      );
      if (normalizedDistance > 1) {
        const pushBack = 1 / normalizedDistance;
        this.position.x = this._arenaCenter.x + localX * pushBack;
        this.position.z = this._arenaCenter.z + localZ * pushBack;
        const nx = localX / Math.max(0.001, Math.hypot(localX, localZ));
        const nz = localZ / Math.max(0.001, Math.hypot(localX, localZ));
        const dot = this.velocity.x * nx + this.velocity.z * nz;
        if (dot > 0) {
          this.velocity.x -= 2 * dot * nx;
          this.velocity.z -= 2 * dot * nz;
        }
      }
    }
    this._avoidStaticObstacles(greenhouse);
    this._updateTail(dt);
    this._updateVisuals(dt);
    this._updateFaceGaze(candidates, dt);

    for (const entity of candidates) {
      if (entity === player) this._pullEntityTowardDanger(entity, dt, captureScale, PLAYER_CLOUD_PULL_SCALE);
      else if (this._enemyMagnet && entity.teamId != null && entity.teamId !== 0) {
        this._pullEntityTowardDanger(entity, dt, captureScale, CLOUD_MAGNET.pullScale, CLOUD_MAGNET.shellScale);
      } else this._pullEntityTowardDanger(entity, dt, captureScale, 1);
    }

    // Capture detection after tail motion so all segments participate.
    let consumedPlayer = false;
    let capturedBots = 0;
    const capturedBotNames = [];
    const capturedBotIds = [];
    for (const entity of candidates) {
      const touches = this._touchesEntityNow(entity, captureScale, dt);
      if (entity === player) {
        if (touches) consumedPlayer = true;
        continue;
      }
      if (touches) {
        capturedBotNames.push(entity.name || `Bot ${entity.id}`);
        capturedBotIds.push(entity.id);
        this.captureBot(entity);
        capturedBots++;
      }
    }

    return { consumedPlayer, capturedBots, capturedBotNames, capturedBotIds, tailCount: this.tail.length };
  }

  _avoidStaticObstacles(greenhouse) {
    if (!greenhouse) return;

    const obstacles = greenhouse.getStaticObstacles?.()
      ?? greenhouse._staticObstacles
      ?? greenhouse.group?.children?.filter?.((child) => child.userData?.isObstacle)
      ?? [];
    const fanObstacles = greenhouse.wind?.fans ?? [];
    const cloudTop = this.position.y + this.radius * 0.35;
    for (const obstacle of obstacles) {
      const radius = obstacle.userData?.radius ?? 1.0;
      const obstacleBaseY = obstacle.position?.y ?? 0;
      const obstacleTop = obstacleBaseY + (obstacle.userData?.collisionTop ?? Infinity);
      if (cloudTop > obstacleTop) continue;
      const minDist = radius + this.radius * 0.92;
      const dx = this.position.x - obstacle.position.x;
      const dz = this.position.z - obstacle.position.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) continue;

      const dist = Math.sqrt(Math.max(0.0001, distSq));
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = minDist - dist;
      this.position.x += nx * (overlap + 0.04);
      this.position.z += nz * (overlap + 0.04);
      _obstaclePush.set(nx, 0, nz).multiplyScalar(2.6 + overlap * 1.8);
      this.velocity.add(_obstaclePush);
    }

    for (const fan of fanObstacles) {
      const fanVerticalRange = Math.max(fan.collisionHeight ?? 1.45, this.radius * 2.25);
      const fanTop = fan.directionY > 0
        ? fan.position.y + fanVerticalRange
        : fan.position.y;
      const fanBottom = fan.directionY > 0
        ? fan.position.y
        : fan.position.y - fanVerticalRange;
      if (this.position.y + this.radius * 0.2 < fanBottom || this.position.y - this.radius * 0.2 > fanTop) continue;
      const minDist = (fan.collisionRadius ?? fan.radius ?? 2.6) + this.radius * 1.12;
      const dx = this.position.x - fan.position.x;
      const dz = this.position.z - fan.position.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) continue;
      const dist = Math.sqrt(Math.max(0.0001, distSq));
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = minDist - dist;
      this.position.x = fan.position.x + nx * (minDist + 0.06);
      this.position.z = fan.position.z + nz * (minDist + 0.06);
      this.velocity.addScaledVector(_obstaclePush.set(nx, 0, nz), 3.8 + overlap * 2.2);
    }
  }

  captureBot(bot) {
    if (!bot || bot.isDead || bot.gameState !== 'active') return;

    bot.gameState = 'cloud-tail';
    bot.velocity.set(0, 0, 0);
    bot.momentum = 0;
    bot.targetEntity = null;
    bot.activeRocket = null;
    bot._cloudOrbitPhase = Math.random() * Math.PI * 2;

    if (bot.mesh) recolorFairyMesh(bot.mesh, bot.color);
    if (bot.mesh?.userData?.bodyMat) {
      bot.mesh.userData.bodyMat.emissiveIntensity = 0.28;
    }
    if (bot.mesh) bot.mesh.visible = true;

    const segmentMesh = createSegmentMesh(this.segmentRadius);
    segmentMesh.scale.setScalar(1.06);
    this.scene.add(segmentMesh);
    this.tail.push({
      bot,
      segmentMesh,
      segmentPosition: bot.position.clone(),
    });

    this.radius = Math.min(4.2, this.radius + 0.06);
  }

  _selectFaceLookTarget(candidates = []) {
    if (!Array.isArray(candidates) || candidates.length === 0) {
      if (this.velocity.lengthSq() > 0.01) {
        return _faceLookTarget.copy(this.position).addScaledVector(this.velocity, 0.45);
      }
      return _faceLookTarget.copy(this.position).set(this.position.x, this.position.y, this.position.z + 2);
    }

    let nearest = candidates[0];
    let nearestDistSq = Infinity;
    _faceCluster.set(0, 0, 0);
    for (const entity of candidates) {
      _faceCluster.add(entity.position);
      const distSq = this.position.distanceToSquared(entity.position);
      if (distSq < nearestDistSq) {
        nearestDistSq = distSq;
        nearest = entity;
      }
    }
    _faceCluster.multiplyScalar(1 / Math.max(1, candidates.length));
    return _faceLookTarget
      .copy(nearest.position)
      .multiplyScalar(0.68)
      .addScaledVector(_faceCluster, 0.32);
  }

  _updateFaceGaze(candidates, dt) {
    if (!this._facePivot) return;

    // Soft blink: eyes never fully disappear.
    if (!Number.isFinite(this._blinkTimer) || !Number.isFinite(this._blinkPhase) || !Number.isFinite(this._blinkDuration)) {
      this._blinkTimer = 0.5 + Math.random() * 1.3;
      this._blinkPhase = 1;
      this._blinkDuration = 0.14;
    }
    this._blinkTimer -= dt;
    if (this._blinkTimer <= 0) {
      this._blinkPhase = 0;
      this._blinkDuration = 0.12 + Math.random() * 0.12;
      this._blinkTimer = 1.1 + Math.random() * 1.9;
    }
    this._blinkPhase = Math.min(1, this._blinkPhase + dt / Math.max(0.0001, this._blinkDuration));
    const blinkCurve = this._blinkPhase < 1
      ? Math.sin(this._blinkPhase * Math.PI)
      : 0;
    const eyeOpenScaleY = THREE.MathUtils.lerp(1, 0.22, blinkCurve);
    for (const eye of this._faceEyes) {
      if (!eye) continue;
      eye.scale.y = (eye.userData?.baseScaleY ?? 1) * eyeOpenScaleY;
    }

    const isRelaxed = performance.now() < this._faceRelaxUntil;
    let pupilOffsetX = 0;
    let pupilOffsetY = 0;
    let headYawTarget = 0;
    let headPitchTarget = 0;

    if (!isRelaxed) {
      const target = this._selectFaceLookTarget(candidates);
      _faceDirectionWorld.subVectors(target, this.position);
      if (_faceDirectionWorld.lengthSq() >= 1e-6) {
        const gazeDamping = Math.min(1, dt * 3.8);
        this._smoothedFaceDirection.lerp(_faceDirectionWorld.normalize(), gazeDamping).normalize();
        _faceMeshInverse.copy(this.mesh.quaternion).invert();
        _faceDirectionLocal.copy(this._smoothedFaceDirection).applyQuaternion(_faceMeshInverse);
        const forwardFactor = THREE.MathUtils.clamp((_faceDirectionLocal.z + 0.18) / 1.18, 0, 1);
        const xRange = 0.012 + forwardFactor * 0.012;
        const yRange = 0.008 + forwardFactor * 0.009;
        const localX = THREE.MathUtils.clamp(_faceDirectionLocal.x, -1, 1);
        const localY = THREE.MathUtils.clamp(_faceDirectionLocal.y, -1, 1);

        // Eyes track first; when target moves too far, rotate head smoothly.
        const eyeOnlyLimit = 0.8;
        pupilOffsetX = THREE.MathUtils.clamp(localX, -eyeOnlyLimit, eyeOnlyLimit) * xRange;
        pupilOffsetY = THREE.MathUtils.clamp(localY, -eyeOnlyLimit, eyeOnlyLimit) * yRange;

        const yawOverflow = THREE.MathUtils.clamp(Math.abs(localX) - eyeOnlyLimit, 0, 1);
        const pitchOverflow = THREE.MathUtils.clamp(Math.abs(localY) - eyeOnlyLimit, 0, 1);
        const yawTurn = THREE.MathUtils.clamp((yawOverflow - 0.03) / 0.97, 0, 1);
        const pitchTurn = THREE.MathUtils.clamp((pitchOverflow - 0.03) / 0.97, 0, 1);
        headYawTarget = Math.sign(localX) * yawTurn * 0.18;
        headPitchTarget = -Math.sign(localY) * pitchTurn * 0.1;
      }
    } else {
      this._smoothedFaceDirection.lerp(_faceLookTarget.set(0, 0, 1), Math.min(1, dt * 2.8)).normalize();
    }

    this._facePivot.rotation.y += (headYawTarget - this._facePivot.rotation.y) * Math.min(1, dt * 6.2);
    this._facePivot.rotation.x += (headPitchTarget - this._facePivot.rotation.x) * Math.min(1, dt * 6.2);

    if (this._faceSmile?.rotation) {
      const smilePitch = this._facePivot.rotation.x * 0.36;
      this._faceSmile.rotation.x += (smilePitch - this._faceSmile.rotation.x) * Math.min(1, dt * 5.6);
    }

    const smooth = Math.min(1, dt * (isRelaxed ? 11 : 5.4));
    for (const pupil of this._facePupils) {
      const basePosition = pupil?.userData?.basePosition;
      if (!basePosition) continue;
      pupil.userData.targetOffsetX = (pupil.userData.targetOffsetX ?? 0) + (pupilOffsetX - (pupil.userData.targetOffsetX ?? 0)) * smooth;
      pupil.userData.targetOffsetY = (pupil.userData.targetOffsetY ?? 0) + (pupilOffsetY - (pupil.userData.targetOffsetY ?? 0)) * smooth;
      pupil.position.x = basePosition.x + pupil.userData.targetOffsetX;
      pupil.position.y = basePosition.y + pupil.userData.targetOffsetY;
    }
  }

  _ensureFaceAnchored() {
    if (!this._facePivot) return;

    if (this._facePivot.parent !== this.mesh) {
      this.mesh.add(this._facePivot);
    }

    this._facePivot.position.copy(this._facePivotBasePosition);

    for (const eye of this._faceEyes) {
      if (!eye) continue;
      if (eye.parent !== this._facePivot) this._facePivot.add(eye);
    }
    for (const pupil of this._facePupils) {
      if (!pupil) continue;
      if (pupil.parent !== this._facePivot) this._facePivot.add(pupil);
    }
    if (this._faceSmile) {
      if (this._faceSmile.parent !== this._facePivot) this._facePivot.add(this._faceSmile);
      this._faceSmile.position.copy(this._faceSmileBasePosition);
    }
  }

  reset(bots = []) {
    for (const node of this.tail) {
      this.scene.remove(node.segmentMesh);
      node.segmentMesh?.traverse?.((child) => {
        child.geometry?.dispose?.();
        child.material?.dispose?.();
      });
      if (node.bot?.mesh) recolorFairyMesh(node.bot.mesh, node.bot.color);
      if (node.bot?.mesh?.userData?.bodyMat) {
        node.bot.mesh.userData.bodyMat.emissiveIntensity = 0.14;
      }
    }

    for (const bot of bots) {
      if (bot.mesh) recolorFairyMesh(bot.mesh, bot.color);
      if (bot.mesh?.userData?.bodyMat) {
        bot.mesh.userData.bodyMat.emissiveIntensity = 0.14;
      }
      if (bot.gameState === 'cloud-tail') bot.gameState = 'active';
    }

    this.tail.length = 0;
    this.health = this.maxHealth;
    this.position.set(this._arenaCenter.x, this._arenaConfig.collisionOffset.y + 10, this._arenaCenter.z);
    this.velocity.set(4.6, 0.2, 3.2);
    this.radius = 1.8;
    this.speed = this.baseSpeed;
    this.spawnTime = performance.now();
    this._targetId = null;
    this._switchCooldown = 0;
    this._patrolAngle = 0;
    this._patrolVerticalPhase = 0;
    this._retargetCruiseAltitude(performance.now(), true);
    this._blinkTimer = 0.35 + Math.random() * 0.95;
    this._blinkPhase = 1;
    this._blinkDuration = 0.14;
    this._previousPosition.copy(this.position);
    this.mesh.visible = true;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(0, 0, 0);
  }

  /**
   * Whether a sphere (`position`, `radius`) is caught: it comes within the catch reach of the drawn
   * cloud this frame, on its way here from `previousPosition` or on its way on to `projectedPosition`.
   */
  _touchesDanger(position, radius, captureScale = 1, previousPosition = null, projectedPosition = null) {
    const reach = this._getCatchReach(captureScale, position, previousPosition, projectedPosition);
    return this._catchGapForSphere(position, radius, previousPosition, projectedPosition, reach, reach) <= reach;
  }

  /**
   * The catch reach for this frame (see CATCH_REACH_AT_REFERENCE_DIAMETER). A young cloud
   * (captureScale < 1, its first seconds) reaches less, by as much as its round zones shrank; a
   * fast flier is taken a little farther out, so a quick skim of the edge still counts.
   */
  _getCatchReach(captureScale, position, previousPosition = null, projectedPosition = null) {
    const previousTravel = previousPosition ? previousPosition.distanceTo(position) : 0;
    const projectedTravel = projectedPosition ? projectedPosition.distanceTo(position) : 0;
    const speedPad = Math.min(1.4, Math.max(previousTravel, projectedTravel) * 0.55);
    const diameter = this._captureDiameter ?? CATCH_REFERENCE_DIAMETER;
    const reach = this._catchReach ?? getCloudCatchReach(diameter);
    return reach - (1 - captureScale) * diameter * 0.5 + speedPad;
  }

  /**
   * Smallest gap (m) between a sphere and the drawn cloud, head and every tail segment: at the
   * sphere's position now, along its last step (relative to each part, as both move) and along
   * the projected next one. Negative: the sphere sinks that deep into a puff. Returns as soon as a
   * gap at or below `stopAt` is found; a part whose whole sweep stays farther than `rejectBeyond`
   * is not measured (its gap is then only a lower bound, above `rejectBeyond`).
   */
  _catchGapForSphere(center, radius, previousCenter = null, projectedCenter = null, stopAt = -Infinity, rejectBeyond = Infinity) {
    let best = this._catchGapToPart(this._getPartShape(null), center, radius, previousCenter, projectedCenter, rejectBeyond);
    if (best <= stopAt) return best;
    for (const node of this.tail) {
      const gap = this._catchGapToPart(this._getPartShape(node), center, radius, previousCenter, projectedCenter, rejectBeyond);
      if (gap < best) best = gap;
      if (best <= stopAt) return best;
    }
    return best;
  }

  /**
   * The drawn shape of the head (`node` null) or of a tail segment: its puffs (compilePuffCluster),
   * where the part is now and a frame ago, its yaw and scale. Returns a reused object.
   */
  _getPartShape(node) {
    const shape = this._partShape ??= { puffs: null, position: null, previous: null, yaw: 0, scale: 1 };
    const mesh = node ? node.segmentMesh : this.mesh;
    shape.puffs = node ? CLOUD_SEGMENT_SHAPE : CLOUD_HEAD_SHAPE;
    shape.position = node ? node.segmentPosition : this.position;
    shape.previous = (node ? node.previousSegmentPosition : this._previousPosition) ?? null;
    shape.yaw = mesh?.rotation?.y ?? 0;
    shape.scale = mesh?.scale?.x ?? (node ? SEGMENT_DRAW_SCALE : this.radius);
    return shape;
  }

  /**
   * Gap from a sphere to one part (see _getPartShape): where both are now, and unless `stillOnly`,
   * also along the last step (the sphere's from `previousCenter`, relative to the part, which
   * moved too) and along the sphere's next one (to `projectedCenter`).
   */
  _catchGapToPart(shape, center, radius, previousCenter, projectedCenter, rejectBeyond, stillOnly = false) {
    const { puffs, position, yaw, scale } = shape;
    const partPrevious = stillOnly ? null : shape.previous;
    // Quick reject: every puff lies within bound * scale of the part's centre, so this is a lower
    // bound of the gap; if even the whole sweep cannot bring it to `rejectBeyond`, no puff needs a look.
    const centerGap = center.distanceTo(position) - (puffs.bound * scale + radius);
    const step = (previousCenter ? previousCenter.distanceTo(center) : 0) + (partPrevious ? partPrevious.distanceTo(position) : 0);
    const ahead = projectedCenter ? projectedCenter.distanceTo(center) : 0;
    if (centerGap - Math.max(step, ahead) > rejectBeyond) return centerGap;

    let best = getPuffClusterDistance(puffs, position, yaw, scale, center.x, center.y, center.z);
    if (previousCenter || partPrevious) {
      const from = previousCenter ?? center;
      const partFrom = partPrevious ?? position;
      for (const t of SWEEP_SAMPLES) {
        // Where the sphere was against the part at `t` of the last step, put on the part as it is now.
        const x = position.x + (from.x + (center.x - from.x) * t) - (partFrom.x + (position.x - partFrom.x) * t);
        const y = position.y + (from.y + (center.y - from.y) * t) - (partFrom.y + (position.y - partFrom.y) * t);
        const z = position.z + (from.z + (center.z - from.z) * t) - (partFrom.z + (position.z - partFrom.z) * t);
        const d = getPuffClusterDistance(puffs, position, yaw, scale, x, y, z);
        if (d < best) best = d;
      }
    }
    if (projectedCenter) {
      for (const t of PROJECTED_SAMPLES) {
        const d = getPuffClusterDistance(
          puffs, position, yaw, scale,
          center.x + (projectedCenter.x - center.x) * t,
          center.y + (projectedCenter.y - center.y) * t,
          center.z + (projectedCenter.z - center.z) * t,
        );
        if (d < best) best = d;
      }
    }
    return best - radius;
  }

  touchesEntity(entity, captureScale = 1, dt = 1 / 60) {
    if (!this.isActive() || !entity || entity.isDead || entity.gameState !== 'active') return false;
    return this._touchesEntityNow(entity, captureScale, dt);
  }

  /**
   * Whether the entity is caught this frame (or between the last frame and the next). A fairy is
   * measured by its body, the skirt and head spheres of its drawn shape (CloudCatchShape.js);
   * anything else by its capture point and radius.
   */
  _touchesEntityNow(entity, captureScale, dt) {
    if (typeof entity.getCloudCapturePoint !== 'function') {
      const point = this._getEntityCapturePoint(entity);
      const previous = this._getEntityPreviousCapturePoint(entity, point);
      const projected = this._getProjectedDangerPosition(entity, dt, point);
      return this._touchesDanger(point, this._getEntityCaptureRadius(entity), captureScale, previous, projected);
    }

    const { spheres, first, count } = this._getCatchBody(entity);
    const position = entity.position;
    const previous = entity.previousPosition ?? null;
    const projected = this._getProjectedDangerPosition(entity, dt, position);
    const reach = this._getCatchReach(captureScale, position, previous, projected);
    for (let i = first; i < first + count; i++) {
      const sphere = spheres[i];
      _bodyCenter.set(sphere.x, sphere.y, sphere.z);
      // The same body sphere where the fairy was a frame ago and where it is heading (same pose).
      const previousCenter = previous ? _bodyPrevious.copy(previous).sub(position).add(_bodyCenter) : null;
      const projectedCenter = projected ? _bodyProjected.copy(projected).sub(position).add(_bodyCenter) : null;
      if (this._catchGapForSphere(_bodyCenter, sphere.r, previousCenter, projectedCenter, reach, reach) <= reach) return true;
    }
    return false;
  }

  /**
   * The spheres the catch measures an entity by: a fairy's body (spheres[first .. first + count - 1]
   * of its drawn shape: skirt and head), anything else its capture point and radius. Returns a
   * reused object.
   */
  _getCatchBody(entity) {
    const body = this._catchBody ??= { spheres: null, first: 0, count: 0 };
    if (typeof entity.getCloudCapturePoint === 'function') {
      body.spheres = getFairyVisualSpheres(entity, this._bodySpheres ??= []);
      body.first = FAIRY_BODY_SPHERE_INDICES[0];
      body.count = FAIRY_BODY_SPHERE_INDICES.length;
    } else {
      const point = this._getEntityCapturePoint(entity);
      body.spheres = this._pointSphere ??= [{ x: 0, y: 0, z: 0, r: 0 }];
      const sphere = body.spheres[0];
      sphere.x = point.x;
      sphere.y = point.y;
      sphere.z = point.z;
      sphere.r = this._getEntityCaptureRadius(entity);
      body.first = 0;
      body.count = 1;
    }
    return body;
  }

  /**
   * How far (m) the entity is from being caught: its body's gap to the drawn cloud minus the
   * catch reach (no speed allowance). Zero or less: the cloud has it.
   */
  getCatchGap(entity) {
    if (!entity?.position || !this.isActive()) return Infinity;
    return this._getNearestCatchPart(entity, 1).gap;
  }

  /**
   * The part of the cloud (head or a tail segment) closest to catching the entity, and how far
   * the entity's body is from its catch reach (no speed allowance; zero or less: caught). Parts
   * whose gap is surely above `rejectBeyond` are not measured exactly. Returns a reused object.
   */
  _getNearestCatchPart(entity, captureScale = 1, rejectBeyond = Infinity) {
    const result = this._nearestCatchPart ??= { gap: Infinity, position: this.position, isHead: true };
    const reach = this._getCatchReach(captureScale, entity.position);
    const body = this._getCatchBody(entity);
    result.gap = this._bodyGapToPart(body, null, rejectBeyond + reach);
    result.position = this.position;
    result.isHead = true;
    for (const node of this.tail) {
      const gap = this._bodyGapToPart(body, node, rejectBeyond + reach);
      if (gap < result.gap) {
        result.gap = gap;
        result.position = node.segmentPosition;
        result.isHead = false;
      }
    }
    result.gap -= reach;
    return result;
  }

  /**
   * The entity's catch gap (see getCatchGap) to the head and to the nearest tail segment
   * (Infinity without a tail), for the danger warning. Returns a reused object.
   */
  getCatchGapsByPart(entity) {
    const result = this._catchGapsByPart ??= { head: Infinity, tail: Infinity };
    result.head = Infinity;
    result.tail = Infinity;
    if (!entity?.position || !this.isActive()) return result;
    const reach = this._getCatchReach(1, entity.position);
    const body = this._getCatchBody(entity);
    result.head = this._bodyGapToPart(body, null, Infinity) - reach;
    for (const node of this.tail) {
      // Tail warnings only matter close up (Game: 2.35 m): farther parts are counted roughly.
      const gap = this._bodyGapToPart(body, node, 4) - reach;
      if (gap < result.tail) result.tail = gap;
    }
    return result;
  }

  /** Smallest gap from the body (see _getCatchBody) to the head (`node` null) or a tail segment, where they are now. */
  _bodyGapToPart(body, node, rejectBeyond) {
    const shape = this._getPartShape(node);
    let best = Infinity;
    for (let i = body.first; i < body.first + body.count; i++) {
      const sphere = body.spheres[i];
      _bodyCenter.set(sphere.x, sphere.y, sphere.z);
      const gap = this._catchGapToPart(shape, _bodyCenter, sphere.r, null, null, rejectBeyond, true);
      if (gap < best) best = gap;
    }
    return best;
  }

  /**
   * The cloud as the bots see it: the distance from `position` to the drawn surface (negative
   * inside a puff) and the danger node (getDangerNodes) of the part it belongs to. Parts farther
   * than `within` count by their outermost puff only. Returns a reused object.
   */
  getNearestSurface(position, frame = -1, within = 14) {
    const nodes = this.getDangerNodes(frame);
    const result = this._nearestSurface ??= { gap: Infinity, node: null };
    result.gap = this._catchGapToPart(this._getPartShape(null), position, 0, null, null, within, true);
    result.node = nodes[0];
    for (let i = 0; i < this.tail.length; i++) {
      const gap = this._catchGapToPart(this._getPartShape(this.tail[i]), position, 0, null, null, within, true);
      if (gap < result.gap) {
        result.gap = gap;
        result.node = nodes[i + 1];
      }
    }
    return result;
  }

  _getWeightedDistance(a, b, verticalWeight = 1) {
    const dx = a.x - b.x;
    const dy = (a.y - b.y) * verticalWeight;
    const dz = a.z - b.z;
    return Math.hypot(dx, dy, dz);
  }

  _updateTail(dt) {
    const now = performance.now();
    this._tailVisualTick = (this._tailVisualTick + 1) % 2;
    const visibleBudget = Math.max(1, Math.round(this._maxVisibleTailSegments));
    const tailLength = this.tail.length;
    const visibilityStep = tailLength > visibleBudget
      ? Math.ceil(tailLength / visibleBudget)
      : 1;
    let anchor = this.position;
    for (let i = 0; i < this.tail.length; i++) {
      const node = this.tail[i];
      if (!node.previousSegmentPosition) {
        node.previousSegmentPosition = node.segmentPosition.clone();
      } else {
        node.previousSegmentPosition.copy(node.segmentPosition);
      }
      _segmentDrift.subVectors(anchor, node.segmentPosition);
      const distance = _segmentDrift.length();
      if (distance > 0.0001) {
        const desiredDistance = i === 0 ? this.radius + this.segmentRadius + 0.08 : this.tailSpacing;
        const pull = Math.max(0, distance - desiredDistance);
        _segmentDrift.normalize();
        // Fast follow - snake-like
        node.segmentPosition.addScaledVector(_segmentDrift, pull * Math.min(1, dt * 12));
        if (distance > desiredDistance * 1.5) {
          // Snap if too far behind
          node.segmentPosition.addScaledVector(_segmentDrift, dt * 8);
        }
      }

      const tailWave = now * 0.0021 + i * 0.92;
      node.segmentPosition.x += Math.sin(tailWave) * dt * (0.7 + i * 0.05);
      node.segmentPosition.y += Math.sin(tailWave * 1.37) * dt * 0.4;
      node.segmentPosition.z += Math.cos(tailWave) * dt * (0.65 + i * 0.05);

      // Bot rides ON TOP of the cloud segment like a passenger
      node.bot.position.set(
        node.segmentPosition.x,
        node.segmentPosition.y + this.segmentRadius * 0.85,
        node.segmentPosition.z,
      );
      node.bot.velocity.set(0, 0, 0);
      // Slowly spin and bob on the cloud puff
      node.bot.facingYaw += dt * 0.8;
      node.bot.lookPitch = Math.sin(now * 0.002 + node.bot._cloudOrbitPhase) * 0.15;
      if (node.bot.mesh) {
        // Cloud-tail bots do not need full per-frame rig updates; transform sync is enough.
        node.bot.mesh.position.copy(node.bot.position);
        node.bot.mesh.rotation.x = node.bot.lookPitch;
        node.bot.mesh.rotation.y = node.bot.facingYaw;
      }

      // Distribute visible segments along the whole tail so growth stays visible
      // even when the tail is much longer than the rendering budget.
      const segmentVisible = tailLength <= visibleBudget
        ? true
        : (i % visibilityStep === 0 || i === tailLength - 1);
      node.segmentMesh.visible = segmentVisible;
      if (segmentVisible) {
        node.segmentMesh.position.copy(node.segmentPosition);
        node.segmentMesh.rotation.y += dt * (0.8 + i * 0.05);
        if (((i + this._tailVisualTick) & 1) === 0) {
          for (const child of node.segmentMesh.userData.puffs ?? []) {
            child.position.y = child.userData.baseY + Math.sin(now * 0.0022 + child.userData.phase + i * 0.4) * 0.055;
            const breath = 1 + Math.sin(now * 0.0034 + child.userData.phase + i * 0.5) * 0.04;
            child.scale.x = child.userData.baseScaleX * breath;
            child.scale.z = child.userData.baseScaleZ * breath;
          }
        }
      }
      anchor = node.segmentPosition;
    }
  }

  _updateVisuals(dt) {
    const now = performance.now();
    // Animate puff breathing — throttled to every other frame
    this._puffVisualTick = (this._puffVisualTick + 1) & 1;
    if (this._puffVisualTick === 0) {
      for (const child of this.mesh.userData.puffs ?? this.mesh.children) {
        if (child.userData.phase !== undefined) {
          child.position.y = child.userData.baseY + Math.sin(now * 0.002 + child.userData.phase) * 0.09;
          const breath = 1 + Math.sin(now * 0.003 + child.userData.phase) * 0.06;
          child.scale.x = child.userData.baseScaleX * breath;
          child.scale.z = child.userData.baseScaleZ * breath;
        }
      }
    }
    // Lightning flash — use cached reference
    const lightning = this._lightningMesh;
    if (lightning) {
      const flash = Math.sin(now * 0.015) > 0.97 ? 0.22 : 0.04 + Math.sin(now * 0.004) * 0.02;
      lightning.material.opacity = flash;
      lightning.scale.set(this.radius * 0.72, this.radius * (0.42 + flash * 0.25), this.radius * 0.72);
    }

    this._ensureFaceAnchored();
    this.mesh.position.copy(this.position);
    // Orient mesh in movement direction
    if (this.velocity.lengthSq() > 1) {
      const yaw = Math.atan2(this.velocity.x, this.velocity.z);
      this.mesh.rotation.y += (yaw - this.mesh.rotation.y) * Math.min(1, dt * 3);
    }
  }
}
