import * as THREE from 'three';
import { MAX_HEALTH, FAIRY_RADIUS, SPAWN_PROTECTION_DURATION } from '../constants.js';

let _nextId = 1;

export class Entity {
  constructor() {
    this.id = _nextId++;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.facingYaw = 0;
    this.health = MAX_HEALTH;
    this.maxHealth = MAX_HEALTH;
    this.isDead = false;
    this.isInvulnerable = false;
    this.invulnerableUntil = 0;
    this.radius = FAIRY_RADIUS;
    this.mesh = null;
    this.type = 'entity';
  }

  takeDamage(amount, source = null) {
    if (this.isDead || this.isInvulnerable) return 0;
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

  respawn(pos) {
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.health = this.maxHealth;
    this.isDead = false;
    this._deathProcessed = false;
    this.setInvulnerable(SPAWN_PROTECTION_DURATION);
    if (this.mesh) this.mesh.visible = true;
  }

  syncMesh() {
    if (this.mesh) {
      this.mesh.position.copy(this.position);
      this.mesh.position.y += this.mesh.userData.groundOffsetY ?? 0;
      this.mesh.rotation.order = 'YXZ';
      this.mesh.rotation.y = this.facingYaw;
      // tilt based on velocity
      this.mesh.rotation.z = -this.velocity.x * 0.016;
      this.mesh.rotation.x = this.velocity.z * 0.016;
    }
  }

  get speed() {
    return this.velocity.length();
  }
}
