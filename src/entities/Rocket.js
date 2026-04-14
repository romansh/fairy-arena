import * as THREE from 'three';
import { Entity } from './Entity.js';
import { ROCKET_SPEED, ROCKET_LIFETIME, ROCKET_RADIUS, ROCKET_SPLASH_RADIUS,
         ROCKET_DIRECT_DAMAGE, ROCKET_SPLASH_DAMAGE_MIN, COLOR_ROCKET, ROCKET_MAX_BOUNCES } from '../constants.js';
import { createRocketMesh } from '../utils/ProceduralModels.js';
import { steerRocket, orientRocketMesh } from '../systems/RocketGuidance.js';

const _rTmpV = new THREE.Vector3();
const _rTmpLook = new THREE.Vector3();

export class Rocket extends Entity {
  constructor(owner, origin, direction, power = 1) {
    super();
    this.type = 'rocket';
    this.radius = ROCKET_RADIUS;
    this.owner = owner;
    this.power = power;
    this.direction = direction.clone().normalize();
    this.position.copy(origin);
    this.velocity.copy(this.direction).multiplyScalar(ROCKET_SPEED);
    this.lifetime = ROCKET_LIFETIME;
    this.age = 0;
    this.hasExploded = false;
    this.bounceCount = 0;
    this.fuseTimeRemaining = null;
    this.maxBounces = ROCKET_MAX_BOUNCES;

    this.mesh = createRocketMesh();
    this.mesh.scale.setScalar(0.7 + power * 0.06);
    orientRocketMesh(this.mesh, this.position, this.direction);
    this.mesh.userData.entity = this;
  }

  update(dt) {
    if (this.hasExploded) return;
    this.age += dt;
    if (this.fuseTimeRemaining !== null) {
      this.fuseTimeRemaining -= dt;
    }
    if (this.fuseTimeRemaining !== null && this.fuseTimeRemaining <= 0) {
      this.explode();
      return;
    }
    steerRocket(this, dt);
    _rTmpV.copy(this.velocity).multiplyScalar(dt);
    this.position.add(_rTmpV);
    this.syncMesh();

    // orient mesh to direction of travel
    if (this.mesh) {
      _rTmpLook.copy(this.velocity).normalize();
      orientRocketMesh(this.mesh, this.position, _rTmpLook);
      const exhaust = this.mesh.userData.exhaust;
      if (exhaust) {
        const pulse = 0.8 + Math.sin(performance.now() * 0.04) * 0.2;
        exhaust.scale.setScalar(pulse + this.power * 0.12);
      }
    }
  }

  explode() {
    this.hasExploded = true;
    this.isDead = true;
    if (this.mesh) this.mesh.visible = false;
  }

  armFuse() {
    if (this.fuseTimeRemaining === null) {
      this.fuseTimeRemaining = this.lifetime;
    }
  }

  getSplashDamage(distance) {
    if (distance <= 0) return ROCKET_DIRECT_DAMAGE * this.power;
    if (distance >= ROCKET_SPLASH_RADIUS) return 0;
    // quadratic falloff
    const falloff = 1 - (distance / ROCKET_SPLASH_RADIUS);
    return (ROCKET_SPLASH_DAMAGE_MIN + (ROCKET_DIRECT_DAMAGE - ROCKET_SPLASH_DAMAGE_MIN) * falloff * falloff) * this.power;
  }
}
