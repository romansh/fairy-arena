import * as THREE from 'three';
import { ARENA_RADIUS, ARENA_HEIGHT } from '../constants.js';

const _tmpDiff = new THREE.Vector3();

/**
 * Green speed crystals that grant 1.5x speed boost for 5 seconds.
 * Settings tunable via runtime panel.
 */
const CRYSTAL_CONFIG = {
  color: 0x22ff66,
  emissive: 0x11aa44,
  boostMultiplier: 1.5,
  boostDuration: 5000, // ms
  label: 'SPEED BOOST',
};

export class PowerCrystals {
  constructor(scene) {
    this.scene = scene;
    this.crystals = [];
    this._spawnTimer = 8;
    this._maxCrystals = 3;
    this._time = 0;
    this._boostMultiplier = CRYSTAL_CONFIG.boostMultiplier;
    this._boostDuration = CRYSTAL_CONFIG.boostDuration;
  }

  setRuntimeTuning(tuning = {}) {
    if (Number.isFinite(tuning.crystalSpeedMul)) this._boostMultiplier = tuning.crystalSpeedMul;
    if (Number.isFinite(tuning.crystalDuration)) this._boostDuration = tuning.crystalDuration * 1000;
  }

  update(dt, entities, particles, hud) {
    this._time += dt;
    this._spawnTimer -= dt;

    if (this._spawnTimer <= 0 && this.crystals.length < this._maxCrystals) {
      this._spawn();
      this._spawnTimer = 12 + Math.random() * 8;
    }

    let write = 0;
    for (let i = 0; i < this.crystals.length; i++) {
      const crystal = this.crystals[i];
      crystal.life -= dt;

      crystal.mesh.rotation.y += dt * 2;
      crystal.mesh.rotation.x += dt * 0.5;
      crystal.mesh.position.y = crystal.baseY + Math.sin(this._time * 2 + crystal.phase) * 0.5;

      const pulse = 0.6 + Math.sin(this._time * 3 + crystal.phase) * 0.3;
      crystal.glow.material.opacity = pulse * 0.3;
      crystal.glow.scale.setScalar(1.5 + pulse * 0.3);

      let collected = false;
      for (const entity of entities) {
        if (entity.isDead || entity.gameState !== 'active') continue;
        _tmpDiff.subVectors(entity.position, crystal.mesh.position);
        if (_tmpDiff.length() < entity.radius + 0.8) {
          this._collect(crystal, entity, particles);
          collected = true;
          break;
        }
      }

      if (collected || crystal.life <= 0) {
        this.scene.remove(crystal.mesh);
        continue;
      }

      this.crystals[write++] = crystal;
    }
    this.crystals.length = write;

    this._updateBuffs(entities, dt);
  }

  _spawn() {
    const angle = Math.random() * Math.PI * 2;
    const r = 4 + Math.random() * (ARENA_RADIUS - 8);
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const y = 4 + Math.random() * (ARENA_HEIGHT - 8);

    const group = new THREE.Group();

    const geo = new THREE.OctahedronGeometry(0.4, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: CRYSTAL_CONFIG.color,
      emissive: CRYSTAL_CONFIG.emissive,
      emissiveIntensity: 0.8,
      flatShading: true,
      metalness: 0.4,
      roughness: 0.2,
    });
    const body = new THREE.Mesh(geo, mat);
    group.add(body);

    const glowGeo = new THREE.SphereGeometry(0.7, 10, 8);
    const glowMat = new THREE.MeshBasicMaterial({
      color: CRYSTAL_CONFIG.color,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glow = new THREE.Mesh(glowGeo, glowMat);
    group.add(glow);

    group.position.set(x, y, z);
    this.scene.add(group);

    this.crystals.push({
      mesh: group,
      glow,
      baseY: y,
      phase: Math.random() * Math.PI * 2,
      life: 20 + Math.random() * 10,
    });
  }

  _collect(crystal, entity, particles) {
    entity._speedBoostUntil = performance.now() + this._boostDuration;
    entity._speedBoostMul = this._boostMultiplier;

    if (particles) {
      particles.emit('chargeGlow', crystal.mesh.position, {
        count: 15,
        color: CRYSTAL_CONFIG.color,
        scale: 1.5,
      });
    }
  }

  _updateBuffs(entities, dt) {
    const now = performance.now();
    for (const entity of entities) {
      if (entity._speedBoostUntil && now < entity._speedBoostUntil) {
        const mul = entity._speedBoostMul || this._boostMultiplier;
        // Apply speed multiplier per frame
        entity.velocity.multiplyScalar(1 + (mul - 1) * dt);
      }
    }
  }
}
