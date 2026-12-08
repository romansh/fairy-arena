import * as THREE from 'three';
import { MAX_HEALTH, FAIRY_RADIUS, SPAWN_PROTECTION_DURATION } from '../constants.js';

let _nextId = 1;

/**
 * How the mesh of a moving entity is turned: facing `facingYaw`, leaning into its velocity.
 * Writes x, y, z of `out` (an Euler in 'YXZ' order) and returns it.
 */
export function getMeshPose(facingYaw, velocity, out) {
  const cos = Math.cos(-facingYaw);
  const sin = Math.sin(-facingYaw);
  const localVx = velocity.x * cos - velocity.z * sin;
  const localVz = velocity.x * sin + velocity.z * cos;
  out.y = facingYaw;
  out.z = THREE.MathUtils.clamp(-localVx * 0.042, -1.02, 1.02);
  out.x = THREE.MathUtils.clamp(localVz * 0.042, -1.02, 1.02);
  return out;
}

export class Entity {
  constructor() {
    this.id = _nextId++;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.facingYaw = 0;
    this.health = MAX_HEALTH;
    this.maxHealth = MAX_HEALTH;
    this.isDead = false;
    if (this.mesh && this.mesh.userData && this.mesh.userData.star) {
      if (this.isObjective) this.mesh.userData.star.material.emissiveIntensity = 2.0;
      else this.mesh.userData.star.material.emissiveIntensity = 0.0;
    }
    this.isInvulnerable = false;
    this.invulnerableUntil = 0;
    this.radius = FAIRY_RADIUS;
    this.mesh = null;
    this.previousPosition = null;
    this.type = 'entity';
    this.gameState = 'active'; // 'active', 'stunned', 'tethered'
    this.knockbackTimer = 0;
    this.freezeTimer = 0; // freeze (stun) on hit
    this.recoilRedirectTimer = 0;
    this.recoilRedirectStrength = 0;
    this.recoilShotDirection = new THREE.Vector3();
    this.leader = null;
    this.tail = [];
    this.colorPulseTime = 0;
  }

  takeDamage(amount, source = null) {
    if (this.isDead || this.isInvulnerable || this.gameState !== 'active') return 0;
    const actual = Math.min(this.health, amount);
    this.health -= actual;

    if (this.health <= 0) {
      this.health = 0;
      this.isDead = true;
    }
    return actual;
  }

  heal(amount) {
    if (this.isDead) return 0;
    const actual = Math.min(this.maxHealth - this.health, amount);
    this.health += actual;
    return actual;
  }

  setInvulnerable(durationMs) {
    this.isInvulnerable = true;
    this.invulnerableUntil = performance.now() + durationMs;
  }

  updateInvulnerability() {
    if (this.isInvulnerable && performance.now() > this.invulnerableUntil) {
      this.isInvulnerable = false;
    }
  }

  updateKnockback(dt) {
    if (this.knockbackTimer > 0) {
      this.knockbackTimer -= dt;
    }
    if (this.recoilRedirectTimer > 0) {
      this.recoilRedirectTimer -= dt;
      if (this.recoilRedirectTimer <= 0) {
        this.recoilRedirectTimer = 0;
        this.recoilRedirectStrength = 0;
        this.recoilShotDirection.set(0, 0, 0);
      }
    }
    if (this.freezeTimer > 0) {
      this.freezeTimer -= dt;
      this.velocity.set(0, 0, 0);
    }
  }

  get isFrozen() {
    return this.freezeTimer > 0;
  }

  updateStunVisuals(dt) {
    if (this.gameState === 'stunned' && this.mesh && this.mesh.userData.bodyMat) {
      const g = (Math.sin(performance.now() * 0.01) * 0.5 + 0.5) * 0.5;
      this.mesh.userData.bodyMat.color.setRGB(g, g, g);
      this.mesh.userData.bodyMat.emissive.setRGB(g*0.5, g*0.5, g*0.5);
      this.lookPitch += dt * 4.0; // tumble
    } else if (this.gameState === 'tethered' && this.mesh && this.mesh.userData.bodyMat) {
      this.mesh.userData.bodyMat.color.setHex(0x00ffff);
      this.mesh.userData.bodyMat.emissive.setHex(0x00aaff);
      this.lookPitch = -0.5; // looking forward/down slightly
    }
  }

  respawn(pos) {
    this.position.copy(pos);
    if (!this.previousPosition) this.previousPosition = pos.clone();
    else this.previousPosition.copy(pos);
    this.velocity.set(0, 0, 0);
    this.health = this.maxHealth;
    this.isDead = false;
    this.gameState = 'active';
    this.freezeTimer = 0;
    this.knockbackTimer = 0;
    this.recoilRedirectTimer = 0;
    this.recoilRedirectStrength = 0;
    this.recoilShotDirection.set(0, 0, 0);
    this.leader = null;
    this.tail = [];
    this._deathProcessed = false;
    this.setInvulnerable(SPAWN_PROTECTION_DURATION);
    if (this.mesh) this.mesh.visible = true;
  }

  syncMesh() {
    if (this.mesh) {
      this.mesh.position.copy(this.position);
      this.mesh.position.y += this.mesh.userData.groundOffsetY ?? 0;
      this.mesh.rotation.order = 'YXZ';
      getMeshPose(this.facingYaw, this.velocity, this.mesh.rotation);
    }
  }

  get speed() {
    return this.velocity.length();
  }
}
