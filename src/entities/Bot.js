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
    this._mistakeChance = difficulty === 'easy' ? 0.12 : difficulty === 'medium' ? 0.06 : 0.025;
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
    const enemies = (entities || []).filter(e => e !== this && !e.isDead && e.type !== 'rocket');
    if (enemies.length > 0 && this.health > 30) {
      let nearest = null, nearestDist = Infinity;
      for (const e of enemies) {
        const d = dist(this.position, e.position);
        if (d < nearestDist) { nearestDist = d; nearest = e; }
      }
      this.targetEntity = nearest;
      this.aiState = 'attack';
      return;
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

    // move toward target, but maintain distance for shooting
    if (distance > 6) {
      toTarget.normalize();
      this.velocity.addScaledVector(toTarget, THRUST_FORCE * dt * 0.55);
    } else if (distance < 3) {
      // too close, back off
      toTarget.normalize().negate();
      this.velocity.addScaledVector(toTarget, THRUST_FORCE * dt * 0.42);
    }

    // strafe (reuse _tmpDir as strafe vector)
    const sx = -toTarget.z, sz = toTarget.x;
    const sl = Math.sqrt(sx * sx + sz * sz) || 1;
    const strafeMul = THRUST_FORCE * dt * 0.28 * (Math.sin(performance.now() * 0.002) > 0 ? 1 : -1);
    this.velocity.x += (sx / sl) * strafeMul;
    this.velocity.z += (sz / sl) * strafeMul;

    this.momentum += 10 * dt + 0.7;

    this._doThrust(dt);
  }

  _doRoam(dt) {
    const toTarget = _tmpDir.subVectors(this._roamTarget, this.position);
    if (toTarget.length() < 3) {
      this._roamTarget.set(randRange(-15, 15), randRange(3, 12), randRange(-15, 15));
      return;
    }
    toTarget.normalize();
    this.velocity.addScaledVector(toTarget, THRUST_FORCE * dt * 0.35);
    this.momentum += 4 * dt;
    this._doThrust(dt);
  }

  _doThrust(dt) {
    if (this._thrustCooldown > 0) return;
    this.velocity.y += THRUST_FORCE * 0.22;
    this._thrustCooldown = 90 + randRange(0, 120);

    // momentum builds from movement → enables auto-shoot
    this.momentum += 3.5;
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
    const inaccuracy = this.difficulty === 'easy' ? 0.3 : this.difficulty === 'medium' ? 0.15 : 0.05;
    dir.x += (Math.random() - 0.5) * inaccuracy;
    dir.y += (Math.random() - 0.5) * inaccuracy;
    dir.z += (Math.random() - 0.5) * inaccuracy;
    return dir.normalize();
  }
}
