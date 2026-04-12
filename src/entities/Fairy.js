import * as THREE from 'three';
import { Entity } from './Entity.js';
import {
  MOMENTUM_FIRE_THRESHOLD, MOMENTUM_COOLDOWN, MOMENTUM_DECAY,
  STALL_SPEED, FAIRY_RADIUS, COLOR_PLAYER
} from '../constants.js';
import { createFairyMesh } from '../utils/ProceduralModels.js';

export class Fairy extends Entity {
  constructor(color = COLOR_PLAYER) {
    super();
    this.type = 'fairy';
    this.color = color;
    this.radius = FAIRY_RADIUS;

    // momentum weapon system
    this.momentum = 0;
    this.lastFireTime = 0;
    this.chargeLevel = 0;

    // stats
    this.kills = 0;
    this.deaths = 0;
    this.killStreak = 0;
    this.lastKillTime = 0;
    this._deathProcessed = false;
    this.lastKillTime = 0;

    // aim assist (for intro flow)
    this.aimAssist = 0;

    // animation state
    this._wingTime = Math.random() * Math.PI * 2;
    this._isStalling = false;

    // create mesh
    this.mesh = createFairyMesh(color);
    this.mesh.userData.entity = this;
  }

  update(dt) {
    this.updateInvulnerability();
    this._updateMomentum(dt);
    this._animateWings(dt);
    this._updateVisuals();
    this.syncMesh();
  }

  _updateMomentum(dt) {
    // momentum builds from speed + acceleration changes
    const speed = this.speed;
    const accelMag = this.velocity.length(); // approximate

    // momentum based on flying skill: speed + directional changes
    const speedContrib = speed * 0.5;
    const addMomentum = speedContrib * dt * 2;

    this.momentum += addMomentum;
    this.momentum *= MOMENTUM_DECAY;

    // charge level for visual display (0-1)
    this.chargeLevel = Math.min(this.momentum / MOMENTUM_FIRE_THRESHOLD, 1);

    // stall detection
    this._isStalling = speed < STALL_SPEED && this.position.y > 1;
  }

  canFire() {
    const now = performance.now();
    return this.momentum >= MOMENTUM_FIRE_THRESHOLD &&
           now - this.lastFireTime > MOMENTUM_COOLDOWN &&
           !this.isDead;
  }

  onFire() {
    this.momentum *= 0.2; // spend most momentum
    this.lastFireTime = performance.now();
  }

  onKill() {
    this.kills++;
    const now = performance.now();
    if (now - this.lastKillTime < 3000) {
      this.killStreak++;
    } else {
      this.killStreak = 1;
    }
    this.lastKillTime = now;
  }

  onDeath() {
    if (this._deathProcessed) return;
    this._deathProcessed = true;
    this.deaths++;
    this.killStreak = 0;
    this.momentum = 0;
    this.isDead = true;
    if (this.mesh) this.mesh.visible = false;
  }

  getAimDirection(targets) {
    if (targets.length === 0 || this.aimAssist <= 0) {
      // default: forward + slightly down
      return new THREE.Vector3(0, -0.2, -1).normalize();
    }

    // find nearest alive target
    let nearest = null;
    let nearestDist = Infinity;
    for (const t of targets) {
      if (t.isDead || t === this) continue;
      const d = this.position.distanceTo(t.position);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = t;
      }
    }

    if (!nearest) return new THREE.Vector3(0, -0.2, -1).normalize();

    const toTarget = new THREE.Vector3().subVectors(nearest.position, this.position).normalize();
    const forward = new THREE.Vector3(0, -0.2, -1).normalize();

    // blend between forward and target based on aim assist
    forward.lerp(toTarget, this.aimAssist);
    return forward.normalize();
  }

  _animateWings(dt) {
    this._wingTime += dt * (this._isStalling ? 20 : 12);
    const wings = this.mesh?.userData.wings;
    if (!wings) return;
    const flutter = Math.sin(this._wingTime) * 0.4;
    wings[0].rotation.z = wings[0].userData.baseRotZ + flutter;
    wings[1].rotation.z = wings[1].userData.baseRotZ - flutter;
  }

  _updateVisuals() {
    if (!this.mesh) return;

    // wing glow based on charge
    const wingMat = this.mesh.userData.wingMat;
    if (wingMat) {
      wingMat.emissiveIntensity = 0.3 + this.chargeLevel * 0.7;
      wingMat.opacity = 0.35 + this.chargeLevel * 0.3;
    }

    // body glow on invulnerability
    const glow = this.mesh.userData.glow;
    if (glow) {
      glow.intensity = this.isInvulnerable ? 1.5 : (0.4 + this.chargeLevel * 0.6);
    }

    // invulnerability shimmer
    const bodyMat = this.mesh.userData.bodyMat;
    if (bodyMat && this.isInvulnerable) {
      bodyMat.emissiveIntensity = 0.3 + Math.sin(performance.now() * 0.01) * 0.2;
    } else if (bodyMat) {
      bodyMat.emissiveIntensity = 0.15 + this.chargeLevel * 0.15;
    }
  }

  get isStalling() {
    return this._isStalling;
  }
}
