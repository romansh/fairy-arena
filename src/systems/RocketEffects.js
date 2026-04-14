import * as THREE from 'three';

const _tailDir = new THREE.Vector3();
const _backblastPos = new THREE.Vector3();
const _backblastDir = new THREE.Vector3();

export function emitRocketFlightEffects(particles, rocket, dt) {
  if (rocket.hasExploded) return false;

  rocket.trailCooldown = (rocket.trailCooldown ?? 0) - dt;
  if (rocket.trailCooldown > 0) return false;

  _tailDir.copy(rocket.velocity);
  if (_tailDir.lengthSq() < 0.0001) {
    _tailDir.copy(rocket.direction ?? new THREE.Vector3(0, 0, 1));
  }
  _tailDir.normalize().multiplyScalar(-0.38);

  particles.emit('rocketTrail', rocket.position, {
    count: 3,
    direction: _tailDir,
    scale: 1.35,
  });
  particles.emit('rocketFire', rocket.position, {
    count: 3,
    direction: _tailDir.clone().multiplyScalar(1.8),
    scale: 1.2,
  });
  rocket.trailCooldown = 0.05;
  return true;
}

export function emitLauncherBackblast(particles, owner, rocketDirection) {
  const launcherBarrel = owner?.mesh?.userData?.launcherBarrel;
  if (!launcherBarrel) return false;

  launcherBarrel.getWorldPosition(_backblastPos);
  launcherBarrel.getWorldDirection(_backblastDir);
  _backblastDir.negate();
  if (rocketDirection) {
    _backblastDir.lerp(rocketDirection.clone().negate(), 0.45).normalize();
  }

  particles.emit('rocketFire', _backblastPos, {
    count: 5,
    direction: _backblastDir.multiplyScalar(1.1),
    scale: 0.9,
  });
  return true;
}