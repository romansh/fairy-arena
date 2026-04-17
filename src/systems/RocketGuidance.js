import * as THREE from 'three';
import { ROCKET_SPEED } from '../constants.js';

const _desiredDirection = new THREE.Vector3();
const _meshLookTarget = new THREE.Vector3();

export function steerRocket(rocket, dt, turnLerp = 5.4) {
  if (!rocket.owner || rocket.owner.isDead || typeof rocket.owner.getLookDirection !== 'function') {
    rocket.velocity.copy(rocket.direction).multiplyScalar(ROCKET_SPEED);
    return rocket.direction;
  }

  rocket.owner.getLookDirection(_desiredDirection);
  rocket.direction.lerp(_desiredDirection, Math.min(1, dt * turnLerp)).normalize();
  rocket.velocity.copy(rocket.direction).multiplyScalar(ROCKET_SPEED);
  return rocket.direction;
}

export function orientRocketMesh(mesh, position, direction) {
  if (!mesh) return;
  _meshLookTarget.copy(position).add(direction);
  mesh.lookAt(_meshLookTarget);
  mesh.rotateY(Math.PI);
}