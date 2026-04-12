import * as THREE from 'three';
import { Entity } from './Entity.js';
import { ROCKET_SPEED, ROCKET_LIFETIME, ROCKET_RADIUS, ROCKET_SPLASH_RADIUS,
         ROCKET_DIRECT_DAMAGE, ROCKET_SPLASH_DAMAGE_MIN, COLOR_ROCKET } from '../constants.js';
import { createRocketMesh } from '../utils/ProceduralModels.js';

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

    this.mesh = createRocketMesh();
    this.mesh.lookAt(this.position.clone().add(this.direction));
    this.mesh.userData.entity = this;
  }

  update(dt) {
    if (this.hasExploded) return;
    this.age += dt;
    if (this.age > this.lifetime) {
      this.explode();
      return;
    }
    this.position.add(new THREE.Vector3().copy(this.velocity).multiplyScalar(dt));
    this.syncMesh();

    // orient mesh to direction of travel
    if (this.mesh) {
      const lookTarget = this.position.clone().add(this.velocity.clone().normalize());
      this.mesh.lookAt(lookTarget);
    }
  }

  explode() {
    this.hasExploded = true;
    this.isDead = true;
    if (this.mesh) this.mesh.visible = false;
  }

  getSplashDamage(distance) {
    if (distance <= 0) return ROCKET_DIRECT_DAMAGE * this.power;
    if (distance >= ROCKET_SPLASH_RADIUS) return 0;
    // quadratic falloff
    const falloff = 1 - (distance / ROCKET_SPLASH_RADIUS);
    return (ROCKET_SPLASH_DAMAGE_MIN + (ROCKET_DIRECT_DAMAGE - ROCKET_SPLASH_DAMAGE_MIN) * falloff * falloff) * this.power;
  }
}
