import * as THREE from 'three';

const _planarDir = new THREE.Vector3();
const _desiredPlanar = new THREE.Vector3();

export function applyBalancedFlight(entity, lookDirection, dt, options = {}) {
  const thrust = options.thrust ?? 24;
  const cruiseSpeed = options.cruiseSpeed ?? 9.5;
  const response = options.response ?? 2.8;
  const climbAssist = options.climbAssist ?? 0.26;
  const diveAssist = options.diveAssist ?? 0.48;

  entity.velocity.addScaledVector(lookDirection, thrust * dt);

  _planarDir.copy(lookDirection).setY(0);
  if (_planarDir.lengthSq() > 0.0001) {
    _planarDir.normalize();
    _desiredPlanar.copy(_planarDir).multiplyScalar(cruiseSpeed);
    
    let blend = Math.min(1, dt * response);
    // Reduce handling massively if knocked back
    if (entity.knockbackTimer > 0) blend *= 0.05; 
    
    entity.velocity.x += (_desiredPlanar.x - entity.velocity.x) * blend;
    entity.velocity.z += (_desiredPlanar.z - entity.velocity.z) * blend;
  }

  // Vertical movement
  let cl = climbAssist;
  let di = diveAssist;
  if (entity.knockbackTimer > 0) { cl = di = 0.0; } // no vertical assist

  if (lookDirection.y >= 0) {
    entity.velocity.y += (cl - lookDirection.y * 0.08) * thrust * dt;
  } else {
    entity.velocity.y += lookDirection.y * thrust * dt * di;
  }
}