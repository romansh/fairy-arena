import * as THREE from 'three';
import { Entity } from './Entity.js';
import {
  MOMENTUM_FIRE_THRESHOLD, MOMENTUM_COOLDOWN, MOMENTUM_DECAY,
  STALL_SPEED, FAIRY_RADIUS, FAIRY_CLOUD_CAPTURE_RADIUS, FAIRY_AIM_COLLISION_RADIUS, COLOR_PLAYER
} from '../constants.js';
import { createFairyMesh } from '../utils/ProceduralModels.js';
import { FAIRY_VISUAL_BOUNDS, getFairyVisualCenter } from '../core/VisualClearance.js';

// The glow shell is an additive ball around the head. At its old strength it painted the head one
// flat colour (the dark eyes behind it turned the colour of the skin); at this share of it the
// head still has its halo of light and the face and the hair show through. The respawn shield
// keeps the full glow: it has to be seen at once.
const HEAD_GLOW_OPACITY_SCALE = 0.42;

const _aimDefault = new THREE.Vector3(0, -0.2, -1).normalize();
const _aimToTarget = new THREE.Vector3();
const _aimForward = new THREE.Vector3();
const _lookDir = new THREE.Vector3();

export class Fairy extends Entity {
  constructor(color = COLOR_PLAYER) {
    super();
    this.type = 'fairy';
    this.color = color;
    this.shotColor = null; // colour of this fairy's shots when not its team colour (the player's look)
    this.radius = FAIRY_RADIUS;
    // The cloud catches the whole drawn fairy, measured from its centre (getCloudCapturePoint).
    this.cloudCaptureRadius = FAIRY_VISUAL_BOUNDS.r;
    this.aimCollisionRadius = FAIRY_AIM_COLLISION_RADIUS;
    this.staticCollisionRadius = FAIRY_CLOUD_CAPTURE_RADIUS;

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
    this.lookPitch = -0.12;
    this.useVelocityFacing = true;

    // animation state
    this._wingTime = Math.random() * Math.PI * 2;
    this._isStalling = false;
    this._fireVisual = 0;
    this._botVisualTick = 0;

    // create mesh
    this.mesh = createFairyMesh(color);
    this.mesh.userData.entity = this;
  }

  update(dt) {
    this.updateInvulnerability();
    this.updateKnockback(dt);
    this.updateStunVisuals(dt);
    this._updateMomentum(dt);
    this._fireVisual = Math.max(0, this._fireVisual - dt * 5.5);
    if (this.useVelocityFacing && this.velocity.lengthSq() > 0.2) {
      this.facingYaw = Math.atan2(this.velocity.x, this.velocity.z);
    }

    const isPlayer = this.type === 'player';
    const needsHighFreqVisuals = this.isInvulnerable || this._fireVisual > 0.01 || this.chargeLevel > 0.45 || this.isObjective;
    const shouldUpdateVisuals = isPlayer || needsHighFreqVisuals || ((this._botVisualTick++ & 1) === 0);

    this._animateWings(dt);
    if (shouldUpdateVisuals) this._updateVisuals();
    this.syncMesh();
  }

  getLookDirection(target = _lookDir) {
    const cosPitch = Math.cos(this.lookPitch);
    target.set(
      Math.sin(this.facingYaw) * cosPitch,
      Math.sin(this.lookPitch),
      Math.cos(this.facingYaw) * cosPitch,
    );
    return target.normalize();
  }

  _updateMomentum(dt) {
    const planarSpeed = Math.sqrt(this.velocity.x * this.velocity.x + this.velocity.z * this.velocity.z);
    const verticalSpeed = Math.abs(this.velocity.y);
    const glideBonus = planarSpeed > STALL_SPEED ? 1.4 : 0;
    const addMomentum = dt * (planarSpeed * 2.4 + verticalSpeed * 1.3 + glideBonus);

    this.momentum = Math.max(0, this.momentum - dt * 1.2);
    this.momentum += addMomentum;

    // charge level for visual display (0-1)
    this.chargeLevel = Math.min(this.momentum / MOMENTUM_FIRE_THRESHOLD, 1);

    // stall detection
    this._isStalling = this.speed < STALL_SPEED && this.position.y > 1;
  }

  canFire() {
    const now = performance.now();
    if (this.activeRocket && !this.activeRocket.hasExploded) return false;
    if (this.isDead || this.gameState !== 'active') return false;
    if (this.freezeTimer > 0) return false;
    if (now - this.lastFireTime < MOMENTUM_COOLDOWN) return false;
    // Player can fire whenever cooldown is ready (item 14)
    if (this.type === 'player') return true;
    return this.momentum >= MOMENTUM_FIRE_THRESHOLD;
  }

  onFire() {
    this.momentum *= 0.2; // spend most momentum
    this.lastFireTime = performance.now();
    this._fireVisual = 1;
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
    const assist = Math.max(this.aimAssist, 0);
    if (targets.length === 0 || assist <= 0) {
      return this.getLookDirection(_aimForward);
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

    if (!nearest) return this.getLookDirection(_aimForward);

    _aimToTarget.subVectors(nearest.position, this.position).normalize();
    this.getLookDirection(_aimForward);

    // blend between forward and target based on aim assist
    _aimForward.lerp(_aimToTarget, assist);
    return _aimForward.normalize();
  }

  _animateWings(dt) {
    const upwardBoost = Math.max(0, this.velocity.y) * 0.32;
    const downwardDrag = Math.max(0, -this.velocity.y) * 0.12;
    const flapRate = 2.4 + upwardBoost + (this._isStalling ? 0.9 : 0) - downwardDrag;
    this._wingTime += dt * Math.max(1.8, flapRate);
    const [leftWing, rightWing] = this.mesh?.userData.wings ?? [];
    if (!leftWing || !rightWing) return;
    const baseLeftZ = leftWing.userData.baseRotZ ?? leftWing.rotation.z;
    const baseRightZ = rightWing.userData.baseRotZ ?? rightWing.rotation.z;
    const baseLeftX = leftWing.userData.baseRotX ?? leftWing.rotation.x;
    const baseRightX = rightWing.userData.baseRotX ?? rightWing.rotation.x;
    const swing = Math.sin(this._wingTime);
    const flutter = swing > 0 ? swing * 0.18 : swing * 0.34;
    const lift = Math.cos(this._wingTime * 0.5) * 0.06;
    leftWing.rotation.z = baseLeftZ + flutter;
    rightWing.rotation.z = baseRightZ - flutter;
    leftWing.rotation.x = baseLeftX + lift;
    rightWing.rotation.x = baseRightX + lift;
  }

  _updateVisuals() {
    if (!this.mesh) return;
    const isEnemyTeam = this.teamId === 1;
    const enemyTeamGlowBoost = isEnemyTeam ? 0.5 : 0;
    const enemyPulse = isEnemyTeam ? (0.6 + Math.sin(performance.now() * 0.01 + this.id * 0.37) * 0.4) : 0;

    // wing glow based on charge
    const wingMaterials = this.mesh.userData.wingMaterials?.length
      ? this.mesh.userData.wingMaterials
      : (this.mesh.userData.wingMat ? [this.mesh.userData.wingMat] : []);
    for (const wingMat of wingMaterials) {
      if (!wingMat) continue;
      wingMat.emissiveIntensity = 0.34 + this.chargeLevel * 0.34 + (this.isObjective ? 0.14 : 0) + enemyTeamGlowBoost * 0.8 + enemyPulse * 0.22;
      wingMat.opacity = THREE.MathUtils.clamp(0.58 - this.chargeLevel * 0.06 - this._fireVisual * 0.04, 0.42, 0.62);
    }

    // body glow on invulnerability
    const glow = this.mesh.userData.glow;
    if (glow?.material) {
      const objectivePulse = this.isObjective ? (0.55 + Math.sin(performance.now() * 0.012 + this.id) * 0.18) : 0;
      glow.material.emissiveIntensity = (this.isInvulnerable
        ? 1.45
        : (0.46 + this.chargeLevel * 0.34 + this._fireVisual * 0.42 + objectivePulse * 0.56 + enemyTeamGlowBoost * 1.35 + enemyPulse * 0.38)) * 0.48;
      if (typeof glow.material.opacity === 'number') {
        const maxGlowOpacity = isEnemyTeam ? 0.74 : 0.52;
        glow.material.opacity = THREE.MathUtils.clamp(
          this.isInvulnerable
            ? maxGlowOpacity
            : (0.24 + this.chargeLevel * 0.14 + this._fireVisual * 0.16 + objectivePulse * 0.06 + enemyTeamGlowBoost * 0.24 + enemyPulse * 0.12) * HEAD_GLOW_OPACITY_SCALE,
          0.22 * HEAD_GLOW_OPACITY_SCALE,
          maxGlowOpacity,
        );
      }
      const scale = this.isInvulnerable
        ? 1.18
        : (0.94 + this.chargeLevel * 0.16 + this._fireVisual * 0.12 + (this.isObjective ? 0.16 : 0) + enemyTeamGlowBoost * 0.07 + enemyPulse * 0.05);
      glow.scale.setScalar(scale);
    }

    const halo = this.mesh.userData.halo;
    if (halo?.material) {
      if (typeof halo.material.opacity === 'number') {
        halo.material.opacity = THREE.MathUtils.clamp(
          0.72 + this.chargeLevel * 0.08 + this._fireVisual * 0.08 + enemyTeamGlowBoost * 0.22 + enemyPulse * 0.1,
          0.66,
          1,
        );
      }
      const haloScale = 1 + enemyTeamGlowBoost * 0.09 + enemyPulse * 0.05;
      halo.scale.set(haloScale, haloScale, haloScale);
    }

    const backAura = this.mesh.userData.backAura;
    if (backAura?.material) {
      if (typeof backAura.material.opacity === 'number') {
        backAura.material.opacity = THREE.MathUtils.clamp(
          0.4 + this.chargeLevel * 0.08 + this._fireVisual * 0.12 + enemyTeamGlowBoost * 0.24 + enemyPulse * 0.12,
          0.32,
          0.9,
        );
      }
      const auraScale = 1 + enemyTeamGlowBoost * 0.08 + enemyPulse * 0.06;
      backAura.scale.set(auraScale, auraScale, auraScale);
    }

    const launcher = this.mesh.userData.launcher;
    const launcherBarrel = this.mesh.userData.launcherBarrel;
    const star = this.mesh.userData.star;
    if (launcher) {
      launcher.scale.set(
        1 + this.chargeLevel * 0.08 - this._fireVisual * 0.04,
        1 + this.chargeLevel * 0.08 - this._fireVisual * 0.04,
        1 + this.chargeLevel * 0.12 + this._fireVisual * 0.08,
      );
    }
    if (launcherBarrel) {
      launcherBarrel.scale.set(
        1 + this.chargeLevel * 0.45 - this._fireVisual * 0.35,
        1 + this.chargeLevel * 0.45 - this._fireVisual * 0.35,
        1 + this.chargeLevel * 0.12 + this._fireVisual * 0.18,
      );
    }
    if (star) {
      const starScale = 0.8 + this.chargeLevel * 0.8 + this._fireVisual * 1.25;
      star.scale.setScalar(starScale);
      if (star.material) {
        star.material.emissiveIntensity = (0.7 + this.chargeLevel * 0.72 + this._fireVisual * 1.2 + (this.isObjective ? 1.5 : 0)) * 0.5;
      }
    }

    // invulnerability shimmer
    const bodyMat = this.mesh.userData.bodyMat;
    if (bodyMat && this.isInvulnerable) {
      bodyMat.emissiveIntensity = (0.46 + Math.sin(performance.now() * 0.01) * 0.22) * 0.5;
    } else if (bodyMat) {
      bodyMat.emissiveIntensity = (0.42 + this.chargeLevel * 0.34 + (this.isObjective ? 0.38 : 0) + enemyTeamGlowBoost * 0.22 + enemyPulse * 0.08) * 0.62;
    }
  }

  get isStalling() {
    return this._isStalling;
  }

  getCloudCaptureRadius() {
    const scale = this.mesh?.scale?.x;
    return (this.cloudCaptureRadius ?? this.radius) * (Number.isFinite(scale) && scale > 0 ? scale : 1);
  }

  /**
   * Where the cloud measures this fairy from: the centre of the drawn fairy, about 0.8 above its
   * collision point (which sits at the skirt) and leaning with it.
   * @param {THREE.Vector3} out
   */
  getCloudCapturePoint(out) {
    return getFairyVisualCenter(this, out);
  }

  getAimCollisionRadius() {
    return Math.max(this.aimCollisionRadius ?? 0, this.cloudCaptureRadius ?? 0, this.radius);
  }

  getStaticCollisionRadius() {
    return this.staticCollisionRadius ?? this.cloudCaptureRadius ?? this.radius;
  }
}
