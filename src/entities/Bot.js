import * as THREE from 'three';
import { Fairy } from './Fairy.js';
import {
  BOT_EASY_REACTION, BOT_MEDIUM_REACTION, BOT_HARD_REACTION,
  BOT_DIFFICULTY_KILLS_MEDIUM, BOT_DIFFICULTY_KILLS_HARD,
  THRUST_FORCE, STALL_SPEED
} from '../constants.js';
import { randRange, dist } from '../utils/math.js';

const _tmpDir = new THREE.Vector3();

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
    if (this.isDead) return;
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
    const { hazards, flowers, entities } = gameState;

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
      let nearest = null, nearestDist = Infinity;
      for (const e of entities) {
        if (e === this || e.isDead || e.type === 'rocket') continue;
        const d = dist(this.position, e.position);
        if (d < nearestDist) { nearestDist = d; nearest = e; }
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

    // always thrust to stay airborne
    if (this.position.y < 2 || this.speed < STALL_SPEED) {
      this._doThrust(dt);
    }
  }

  _doEvade(dt) {
    // move up and toward center
    _tmpDir.set(-this.position.x, 5, -this.position.z).normalize();
    this.velocity.addScaledVector(_tmpDir, THRUST_FORCE * dt * 0.5);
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

  _doAttack(dt) {
    if (!this.targetEntity || this.targetEntity.isDead) {
      this.aiState = 'roam';
      return;
    }
    const toTarget = _tmpDir.subVectors(this.targetEntity.position, this.position);
    const distance = toTarget.length();
    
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
    this.momentum += 8.0 * dt;
    
    this._doThrust(dt);
  }

  _doThrust(dt) {
    if (this._thrustCooldown > 0) return;
    this.velocity.y += THRUST_FORCE * 0.28; // bigger hop/flap manually
    this._thrustCooldown = 120 + randRange(30, 90); // flap more often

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
