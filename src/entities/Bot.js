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

export class Bot extends Fairy {
  constructor(color, difficulty = 'easy') {
    super(color);
    this.type = 'bot';
    this.difficulty = difficulty;
    this.aiState = 'roam';
    this.targetEntity = null;
    this.reactionTimer = 0;
    this.nextDecisionTime = 0;
    this._roamTarget = new THREE.Vector3(randRange(-10, 10), randRange(3, 12), randRange(-10, 10));
    this._thrustCooldown = 0;
    this._mistakeChance = difficulty === 'easy' ? 0.2 : difficulty === 'medium' ? 0.11 : 0.06;
    // Lower cooldowns slightly since they are limited by active rocket anyway
    this._botFireCooldown = difficulty === 'hard' ? 2000 : difficulty === 'medium' ? 2800 : 3500;
    this._engageRange = difficulty === 'hard' ? 13.5 : difficulty === 'medium' ? 12 : 10.5;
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

    const now = performance.now();
    if (now < this.nextDecisionTime) {
      this._executeCurrentState(dt, gameState);
      return;
    }

    this.nextDecisionTime = now + this.reactionTime + randRange(-50, 50);
    this._decide(gameState);
    this._executeCurrentState(dt, gameState);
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
        if (e === this || e.isDead || e.type === 'rocket') continue;
        const d = dist(this.position, e.position);
        const cloudDistance = cloud ? dist(cloud.position, e.position) : 999;
        const pushScore = d * 0.45 + cloudDistance * 0.95;
        if (pushScore < nearestScore) { nearestScore = pushScore; nearest = e; }
      }
      if (nearest) {
        this.targetEntity = nearest;
        this.aiState = 'attack';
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
      this.velocity.addScaledVector(_separationDir, THRUST_FORCE * dt * 0.55);
    }
  }

  _doEvade(dt, gameState) {
    const cloud = gameState?.cloud ?? null;
    if (cloud) {
      _tmpDir.subVectors(this.position, cloud.position);
      const panicDist = Math.max(0.5, _tmpDir.length());
      _tmpDir.y = THREE.MathUtils.clamp((cloud.position.y - this.position.y) * 0.45, -0.8, 0.8);
      _tmpDir.normalize();
      this.velocity.addScaledVector(_tmpDir, THRUST_FORCE * dt * (0.8 + Math.max(0, 1.2 - panicDist * 0.14)));

      // add lateral panic drift so bots don't stack above the cloud
      const sideX = -_tmpDir.z;
      const sideZ = _tmpDir.x;
      const sideLen = Math.hypot(sideX, sideZ) || 1;
      const sideMul = THRUST_FORCE * dt * 0.55 * (Math.sin(performance.now() * 0.0016 + this.id) > 0 ? 1 : -1);
      this.velocity.x += (sideX / sideLen) * sideMul;
      this.velocity.z += (sideZ / sideLen) * sideMul;
    } else {
      _tmpDir.set(-this.position.x, 5, -this.position.z).normalize();
      this.velocity.addScaledVector(_tmpDir, THRUST_FORCE * dt * 0.5);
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
    this.velocity.addScaledVector(_tmpDir, THRUST_FORCE * dt * 0.4);
  }

  _doAttack(dt, gameState) {
    if (!this.targetEntity || this.targetEntity.isDead) {
      this.aiState = 'roam';
      return;
    }
    const cloud = gameState?.cloud ?? null;
    const desiredAttackPoint = new THREE.Vector3();
    if (cloud) {
      desiredAttackPoint.subVectors(this.targetEntity.position, cloud.position);
      if (desiredAttackPoint.lengthSq() > 0.0001) {
        desiredAttackPoint.normalize().multiplyScalar(6.5).add(this.targetEntity.position);
      } else {
        desiredAttackPoint.copy(this.targetEntity.position);
      }
    } else {
      desiredAttackPoint.copy(this.targetEntity.position);
    }

    const toTarget = _tmpDir.subVectors(desiredAttackPoint, this.position);
    const distance = toTarget.length();
    const verticalWave = Math.sin(performance.now() * 0.002 + this.id * 0.9);
    
    let kbFactor = this.knockbackTimer > 0 ? 0.1 : 1.0;

    // bots must maintain significant forward cruising to look like they fly
    if (distance > 7.5) {
      toTarget.normalize();
      this.velocity.addScaledVector(toTarget, THRUST_FORCE * dt * 0.95 * kbFactor);
    } else if (distance < 4.8) {
      // back off
      toTarget.normalize().negate();
      this.velocity.addScaledVector(toTarget, THRUST_FORCE * dt * 0.85 * kbFactor);
    } else {
      // slow orbit distance
      toTarget.normalize();
      this.velocity.addScaledVector(toTarget, THRUST_FORCE * dt * 0.3 * kbFactor);
    }

    // strafe sideways significantly for orbiting speed
    const sx = -toTarget.z, sz = toTarget.x;
    const sl = Math.sqrt(sx * sx + sz * sz) || 1;
    const strafeMul = THRUST_FORCE * dt * 0.85 * kbFactor * (Math.sin(performance.now() * 0.0012) > 0 ? 1 : -1);
    this.velocity.x += (sx / sl) * strafeMul;
    this.velocity.z += (sz / sl) * strafeMul;

    const desiredAltitude = cloud
      ? THREE.MathUtils.lerp(this.targetEntity.position.y, cloud.position.y, 0.58) + verticalWave * 1.6
      : this.targetEntity.position.y + verticalWave * 2.2;
    const altitudeError = desiredAltitude - this.position.y;
    this.velocity.y += THREE.MathUtils.clamp(altitudeError * dt * 3.1, -THRUST_FORCE * 0.5 * dt, THRUST_FORCE * 0.7 * dt);

    this.momentum += 12.0 * dt; // build momentum faster from movement

    this._doThrust(dt);
  }

  _doRoam(dt) {
    const toTarget = _tmpDir.subVectors(this._roamTarget, this.position);
    if (toTarget.length() < 3) {
      this._roamTarget.set(randRange(-15, 15), randRange(3, 12), randRange(-15, 15));
      return;
    }
    
    let kbFactor = this.knockbackTimer > 0 ? 0.1 : 1.0;
    toTarget.normalize();
    this.velocity.addScaledVector(toTarget, THRUST_FORCE * dt * 0.8 * kbFactor);
    const roamAltitude = this._roamTarget.y + Math.sin(performance.now() * 0.0016 + this.id) * 2.1;
    const roamAltitudeError = roamAltitude - this.position.y;
    this.velocity.y += THREE.MathUtils.clamp(roamAltitudeError * dt * 2.4, -THRUST_FORCE * 0.45 * dt, THRUST_FORCE * 0.6 * dt);
    this.momentum += 8.0 * dt;
    
    this._doThrust(dt);
  }

  _doThrust(dt) {
    if (this._thrustCooldown > 0) return;
    this.velocity.y += THRUST_FORCE * randRange(0.2, 0.42);
    this._thrustCooldown = 90 + randRange(20, 110);

    // momentum builds from movement → enables auto-shoot
    this.momentum += 2.0;
  }

  canFire() {
    if (!this.targetEntity || this.targetEntity.isDead) return false;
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
    if (!this.targetEntity || this.targetEntity.isDead) {
      return new THREE.Vector3(0, -0.2, -1).normalize();
    }
    const dir = new THREE.Vector3().subVectors(this.targetEntity.position, this.position).normalize();

    // add inaccuracy based on difficulty
    const inaccuracy = this.difficulty === 'easy' ? 0.52 : this.difficulty === 'medium' ? 0.32 : 0.18;
    dir.x += (Math.random() - 0.5) * inaccuracy;
    dir.y += (Math.random() - 0.5) * inaccuracy;
    dir.z += (Math.random() - 0.5) * inaccuracy;
    return dir.normalize();
  }
}
