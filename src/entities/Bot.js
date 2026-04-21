import * as THREE from 'three';
import { Fairy } from './Fairy.js';
import {
  BOT_EASY_REACTION, BOT_MEDIUM_REACTION, BOT_HARD_REACTION,
  BOT_DIFFICULTY_KILLS_MEDIUM, BOT_DIFFICULTY_KILLS_HARD,
  THRUST_FORCE, STALL_SPEED
} from '../constants.js';
import { randRange, dist } from '../utils/math.js';

const _tmpDir = new THREE.Vector3();
const _separationDir = new THREE.Vector3();
const _desiredAttackPoint = new THREE.Vector3();
const _defaultAimDirection = new THREE.Vector3(0, -0.2, -1).normalize();
const _botAimDirection = new THREE.Vector3();
const _botTargetVelocity = new THREE.Vector3();
const _botAimPoint = new THREE.Vector3();
const ALTITUDE_LANES = [-4.2, -2.1, 0, 2.4, 4.6];

function isAttackableTarget(bot, entity) {
  return !!entity
    && entity !== bot
    && !entity.isDead
    && entity.type !== 'rocket'
    && entity.gameState === 'active';
}

const BOT_NAMES = [
  'Luna', 'Zephyr', 'Petal', 'Ivy', 'Bramble', 'Fern', 'Clover', 'Thistle',
  'Moth', 'Dusk', 'Briar', 'Sorrel', 'Aster', 'Maple', 'Willow', 'Sage',
  'Foxglove', 'Wren', 'Juniper', 'Ember', 'Alder', 'Rue', 'Tansy', 'Lark',
  'Dewdrop', 'Hazel', 'Marigold', 'Snapdragon', 'Bluebell', 'Thorn',
];
const _usedNames = new Set();

function pickBotName() {
  const available = BOT_NAMES.filter(n => !_usedNames.has(n));
  const name = available.length > 0
    ? available[Math.floor(Math.random() * available.length)]
    : BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];
  _usedNames.add(name);
  return name;
}

export class Bot extends Fairy {
  constructor(color, difficulty = 'easy') {
    super(color);
    this.type = 'bot';
    this.name = pickBotName();
    this.difficulty = difficulty;
    this.aiState = 'roam';
    this.targetEntity = null;
    this.reactionTimer = 0;
    this.nextDecisionTime = 0;
    this._roamTarget = new THREE.Vector3(randRange(-18, 18), randRange(2, 16), randRange(-18, 18));
    this._thrustCooldown = 0;
    this._mistakeChance = difficulty === 'easy' ? 0.2 : difficulty === 'medium' ? 0.11 : 0.06;
    this._botFireCooldown = difficulty === 'hard' ? 2000 : difficulty === 'medium' ? 2800 : 3500;
    this._engageRange = difficulty === 'hard' ? 13.5 : difficulty === 'medium' ? 12 : 10.5;
    this._speedMultiplier = 1;
    this._altitudeBias = ALTITUDE_LANES[this.id % ALTITUDE_LANES.length] + randRange(-0.45, 0.45);
    this._preferredAltitude = THREE.MathUtils.clamp(8.4 + this._altitudeBias, 2.4, 16.4);
    this._aimError = new THREE.Vector3();
    this._aimProfileTimer = 0;
    this._aimTargetId = null;
    this._strafeSign = Math.random() < 0.5 ? -1 : 1;
    this._refreshAimProfile(true);
  }

  setSpeedMultiplier(multiplier = 1) {
    this._speedMultiplier = Number.isFinite(multiplier) ? multiplier : 1;
  }

  _scaledThrust(scale = 1) {
    return THRUST_FORCE * this._speedMultiplier * scale;
  }

  get reactionTime() {
    switch (this.difficulty) {
      case 'hard': return BOT_HARD_REACTION;
      case 'medium': return BOT_MEDIUM_REACTION;
      default: return BOT_EASY_REACTION;
    }
  }

  updateAI(dt, gameState) {
    if (this.isDead || this.gameState !== 'active') return;
    this.reactionTimer -= dt * 1000;
    this._thrustCooldown -= dt * 1000;
    this._aimProfileTimer -= dt * 1000;

    const now = performance.now();
    if (now < this.nextDecisionTime) {
      this._executeCurrentState(dt, gameState);
      return;
    }

    this.nextDecisionTime = now + this.reactionTime + randRange(-50, 50);
    this._decide(gameState);
    this._executeCurrentState(dt, gameState);
  }

  respawn(pos) {
    super.respawn(pos);
    this.aiState = 'roam';
    this.targetEntity = null;
    this.nextDecisionTime = 0;
    this._thrustCooldown = 0;
    this._altitudeBias = ALTITUDE_LANES[(this.id + Math.floor(performance.now() * 0.001)) % ALTITUDE_LANES.length] + randRange(-0.5, 0.5);
    this._preferredAltitude = THREE.MathUtils.clamp(pos.y + this._altitudeBias, 2.4, 16.4);
    this._refreshAimProfile(true);
  }

  _refreshAimProfile(force = false) {
    if (!force && this._aimProfileTimer > 0) return;
    const spread = this.difficulty === 'easy' ? 0.2 : this.difficulty === 'medium' ? 0.12 : 0.065;
    this._aimError.set(
      randRange(-spread, spread),
      randRange(-spread * 0.7, spread * 0.7),
      randRange(-spread, spread),
    );
    this._aimProfileTimer = this.reactionTime * (0.85 + Math.random() * 0.35);
    this._strafeSign = Math.random() < 0.5 ? -1 : 1;
    this._aimTargetId = this.targetEntity?.id ?? null;
  }

  _decide(gameState) {
    const { hazards, flowers, entities, cloud } = gameState;

    if (cloud) {
      const cloudDist = dist(this.position, cloud.position);
      const panicRadius = 5.8 + cloud.tail.length * 0.28;
      if (cloudDist < panicRadius) {
        this.aiState = 'evade';
        return;
      }
    }

    // Priority 1: In water → evade
    if (hazards && this._isInHazard(hazards)) {
      this.aiState = 'evade';
      return;
    }

    // Priority 2: Low health → heal
    if (this.health < 40 && flowers && flowers.length > 0) {
      this.aiState = 'heal';
      return;
    }

    // Priority 3: Attack nearest enemy
    if (entities && this.health > 30) {
      let nearest = null, nearestScore = Infinity;
      for (const e of entities) {
        if (!isAttackableTarget(this, e)) continue;
        const d = dist(this.position, e.position);
        const cloudDistance = cloud ? dist(cloud.position, e.position) : 999;
        const pushScore = d * 0.45 + cloudDistance * 0.95;
        if (pushScore < nearestScore) { nearestScore = pushScore; nearest = e; }
      }
      if (nearest) {
        this.targetEntity = nearest;
        this.aiState = 'attack';
        this._refreshAimProfile(this._aimTargetId !== (nearest.id ?? null));
        return;
      }
    }

    // Default: roam
    this.aiState = 'roam';
  }

  _executeCurrentState(dt, gameState) {
    // random mistake: do nothing
    if (Math.random() < this._mistakeChance * dt) return;

    switch (this.aiState) {
      case 'evade': this._doEvade(dt, gameState); break;
      case 'heal': this._doHeal(dt, gameState); break;
      case 'attack': this._doAttack(dt, gameState); break;
      default: this._doRoam(dt); break;
    }

    this._applySeparation(dt, gameState?.entities);

    // always thrust to stay airborne
    if (this.position.y < 2 || this.speed < STALL_SPEED) {
      this._doThrust(dt);
    }
  }

  reassignName() {
    _usedNames.delete(this.name);
    this.name = pickBotName();
  }

  _applySeparation(dt, entities) {
    if (!entities) return;
    _separationDir.set(0, 0, 0);
    for (const entity of entities) {
      if (entity === this || entity.type !== 'bot' || entity.isDead || entity.gameState !== 'active') continue;
      const dx = this.position.x - entity.position.x;
      const dy = this.position.y - entity.position.y;
      const dz = this.position.z - entity.position.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq <= 0.0001 || distSq > 20) continue;
      const scale = (1 - distSq / 20) * 1.8;
      _separationDir.x += dx * scale;
      _separationDir.y += dy * scale * 0.8 + Math.sin(this.id + performance.now() * 0.002) * 0.1;
      _separationDir.z += dz * scale;
    }
    if (_separationDir.lengthSq() > 0.0001) {
      _separationDir.normalize();
      this.velocity.addScaledVector(_separationDir, this._scaledThrust(0.55) * dt);
    }
  }

  _doEvade(dt, gameState) {
    const cloud = gameState?.cloud ?? null;
    if (cloud) {
      _tmpDir.subVectors(this.position, cloud.position);
      const panicDist = Math.max(0.5, _tmpDir.length());
      // Full 3D evasion — flee in all axes
      _tmpDir.normalize();
      this.velocity.addScaledVector(_tmpDir, this._scaledThrust(0.8 + Math.max(0, 1.2 - panicDist * 0.14)) * dt);

      // add lateral + vertical panic drift so bots scatter in all directions
      const sideX = -_tmpDir.z;
      const sideZ = _tmpDir.x;
      const sideLen = Math.hypot(sideX, sideZ) || 1;
      const phaseH = Math.sin(performance.now() * 0.0016 + this.id) > 0 ? 1 : -1;
      const phaseV = Math.cos(performance.now() * 0.0021 + this.id * 1.3) > 0 ? 1 : -1;
      const sideMul = this._scaledThrust(0.6) * dt * phaseH;
      this.velocity.x += (sideX / sideLen) * sideMul;
      this.velocity.z += (sideZ / sideLen) * sideMul;
      // vertical scatter — prevents bots clumping at same altitude
      this.velocity.y += this._scaledThrust(0.45) * dt * phaseV;
    } else {
      _tmpDir.set(-this.position.x, 5, -this.position.z).normalize();
      this.velocity.addScaledVector(_tmpDir, this._scaledThrust(0.5) * dt);
    }
    this._doThrust(dt);
  }

  _doHeal(dt, gameState) {
    const { flowers } = gameState;
    if (!flowers || flowers.length === 0) { this.aiState = 'roam'; return; }
    let nearest = null, nearestDist = Infinity;
    for (const f of flowers) {
      if (f.nectarReserve <= 0) continue;
      const d = dist(this.position, f.position);
      if (d < nearestDist) { nearestDist = d; nearest = f; }
    }
    if (!nearest) { this.aiState = 'roam'; return; }
    _tmpDir.subVectors(nearest.position, this.position);
    _tmpDir.y = Math.max(_tmpDir.y, 0);
    _tmpDir.normalize();
    this.velocity.addScaledVector(_tmpDir, this._scaledThrust(0.4) * dt);
  }

  _doAttack(dt, gameState) {
    if (!isAttackableTarget(this, this.targetEntity)) {
      this.targetEntity = null;
      this.aiState = 'roam';
      return;
    }
    const cloud = gameState?.cloud ?? null;
    
    // Position to push the target TOWARD the cloud
    if (cloud && cloud.isActive()) {
      // Get between target and away-from-cloud direction
      _desiredAttackPoint.subVectors(this.targetEntity.position, cloud.position);
      if (_desiredAttackPoint.lengthSq() > 0.0001) {
        _desiredAttackPoint.normalize().multiplyScalar(8).add(this.targetEntity.position);
      } else {
        _desiredAttackPoint.copy(this.targetEntity.position);
      }
    } else {
      _desiredAttackPoint.copy(this.targetEntity.position);
    }

    const toTarget = _tmpDir.subVectors(_desiredAttackPoint, this.position);
    const distance = toTarget.length();
    
    let kbFactor = this.knockbackTimer > 0 ? 0.1 : 1.0;

    if (distance > 7.5) {
      toTarget.normalize();
      this.velocity.addScaledVector(toTarget, this._scaledThrust(0.95 * kbFactor) * dt);
    } else if (distance < 4.8) {
      toTarget.normalize().negate();
      this.velocity.addScaledVector(toTarget, this._scaledThrust(0.85 * kbFactor) * dt);
    } else {
      toTarget.normalize();
      this.velocity.addScaledVector(toTarget, this._scaledThrust(0.3 * kbFactor) * dt);
    }

    // strafe sideways for orbiting
    const sx = -toTarget.z, sz = toTarget.x;
    const sl = Math.sqrt(sx * sx + sz * sz) || 1;
    const strafeMul = this._scaledThrust(0.85 * kbFactor) * dt * this._strafeSign;
    this.velocity.x += (sx / sl) * strafeMul;
    this.velocity.z += (sz / sl) * strafeMul;

    // Wide altitude variation - bots should fight at many different heights
    const verticalWave = Math.sin(performance.now() * 0.0015 + this.id * 1.3) * 2.8;
    const baseAlt = this.targetEntity.position.y * 0.42 + this._preferredAltitude * 0.58 + verticalWave;
    const desiredAltitude = THREE.MathUtils.clamp(baseAlt, 2, 16.8);
    const altitudeError = desiredAltitude - this.position.y;
    this.velocity.y += THREE.MathUtils.clamp(altitudeError * dt * 4.0, -this._scaledThrust(0.6) * dt, this._scaledThrust(0.8) * dt);

    this.momentum += 12.0 * dt;

    this._doThrust(dt);
  }

  _doRoam(dt) {
    const toTarget = _tmpDir.subVectors(this._roamTarget, this.position);
    if (toTarget.length() < 3) {
      // Spread roam targets across the entire arena volume
      this._roamTarget.set(randRange(-20, 20), THREE.MathUtils.clamp(this._preferredAltitude + randRange(-2.8, 2.8), 2, 16.8), randRange(-20, 20));
      // Clamp to arena radius
      const r = Math.hypot(this._roamTarget.x, this._roamTarget.z);
      if (r > 20) {
        this._roamTarget.x *= 20 / r;
        this._roamTarget.z *= 20 / r;
      }
      return;
    }
    
    let kbFactor = this.knockbackTimer > 0 ? 0.1 : 1.0;
    toTarget.normalize();
    this.velocity.addScaledVector(toTarget, this._scaledThrust(0.8 * kbFactor) * dt);
    const roamAltitude = this._roamTarget.y + Math.sin(performance.now() * 0.0016 + this.id) * 1.8;
    const roamAltitudeError = roamAltitude - this.position.y;
    this.velocity.y += THREE.MathUtils.clamp(roamAltitudeError * dt * 3.5, -this._scaledThrust(0.55) * dt, this._scaledThrust(0.7) * dt);
    this.momentum += 8.0 * dt;
    
    this._doThrust(dt);
  }

  _doThrust(dt) {
    if (this._thrustCooldown > 0) return;
    this.velocity.y += this._scaledThrust(randRange(0.2, 0.42));
    this._thrustCooldown = 90 + randRange(20, 110);

    // momentum builds from movement → enables auto-shoot
    this.momentum += 2.0;
  }

  canFire() {
    if (!isAttackableTarget(this, this.targetEntity)) return false;
    const distance = dist(this.position, this.targetEntity.position);
    if (distance < 4.5 || distance > this._engageRange) return false;
    if (performance.now() - this.lastFireTime < this._botFireCooldown) return false;
    return super.canFire();
  }

  _isInHazard(hazards) {
    for (const h of hazards) {
      const d = dist(this.position, h.position);
      if (d < h.radius + this.radius) return true;
    }
    return false;
  }

  getAimDirection(targets) {
    if (!isAttackableTarget(this, this.targetEntity)) {
      return _defaultAimDirection;
    }
    if (this._aimProfileTimer <= 0 || this._aimTargetId !== (this.targetEntity.id ?? null)) {
      this._refreshAimProfile(true);
    }

    _botAimPoint.copy(this.targetEntity.position);
    if (this.targetEntity.velocity) {
      const distance = this.position.distanceTo(this.targetEntity.position);
      const leadTime = THREE.MathUtils.clamp(distance / 36, 0, 0.28);
      _botTargetVelocity.copy(this.targetEntity.velocity);
      _botAimPoint.addScaledVector(_botTargetVelocity, leadTime);
    }

    const dir = _botAimDirection.subVectors(_botAimPoint, this.position).normalize();
    dir.add(this._aimError);
    return dir.normalize();
  }
}
