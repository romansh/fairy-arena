import * as THREE from 'three';
import { ARENA_RADIUS, ARENA_HEIGHT } from '../constants.js';

const _tmpDiff = new THREE.Vector3();

/**
 * Floating power crystals that spawn periodically and grant temporary buffs.
 * - Speed boost (cyan)
 * - Shield (gold)
 * - Rapid fire (magenta)
 */
const CRYSTAL_TYPES = [
  { name: 'speed', color: 0x00ffcc, emissive: 0x00aa88, duration: 5000, label: 'SPEED BOOST' },
  { name: 'shield', color: 0xffdd00, emissive: 0xaa8800, duration: 4000, label: 'SHIELD' },
  { name: 'rapid', color: 0xff44ff, emissive: 0xaa22aa, duration: 4000, label: 'RAPID FIRE' },
];

export class PowerCrystals {
  constructor(scene) {
    this.scene = scene;
    this.crystals = [];
    this._spawnTimer = 8; // first crystal after 8s
    this._maxCrystals = 3;
    this._time = 0;
  }

  update(dt, entities, particles, hud) {
    this._time += dt;
    this._spawnTimer -= dt;

    if (this._spawnTimer <= 0 && this.crystals.length < this._maxCrystals) {
      this._spawn();
      this._spawnTimer = 12 + Math.random() * 8; // 12-20s between spawns
    }

    // Update active crystals
    let write = 0;
    for (let i = 0; i < this.crystals.length; i++) {
      const crystal = this.crystals[i];
      crystal.life -= dt;

      // Floating bob + spin
      crystal.mesh.rotation.y += dt * 2;
      crystal.mesh.rotation.x += dt * 0.5;
      crystal.mesh.position.y = crystal.baseY + Math.sin(this._time * 2 + crystal.phase) * 0.5;

      // Glow pulse
      const pulse = 0.6 + Math.sin(this._time * 3 + crystal.phase) * 0.3;
      crystal.glow.material.opacity = pulse * 0.3;
      crystal.glow.scale.setScalar(1.5 + pulse * 0.3);

      // Check collection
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

    // Update active buffs
    this._updateBuffs(entities, dt);
  }

  _spawn() {
    const type = CRYSTAL_TYPES[Math.floor(Math.random() * CRYSTAL_TYPES.length)];
    const angle = Math.random() * Math.PI * 2;
    const r = 4 + Math.random() * (ARENA_RADIUS - 8);
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const y = 4 + Math.random() * (ARENA_HEIGHT - 8);

    const group = new THREE.Group();

    // Crystal body
    const geo = new THREE.OctahedronGeometry(0.4, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: type.color,
      emissive: type.emissive,
      emissiveIntensity: 0.8,
      flatShading: true,
      metalness: 0.4,
      roughness: 0.2,
    });
    const body = new THREE.Mesh(geo, mat);
    group.add(body);

    // Outer glow
    const glowGeo = new THREE.SphereGeometry(0.7, 10, 8);
    const glowMat = new THREE.MeshBasicMaterial({
      color: type.color,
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
      type,
      baseY: y,
      phase: Math.random() * Math.PI * 2,
      life: 20 + Math.random() * 10,
    });
  }

  _collect(crystal, entity, particles) {
    // Apply buff
    entity._powerBuff = entity._powerBuff || {};
    entity._powerBuff[crystal.type.name] = performance.now() + crystal.type.duration;

    // Effect
    if (particles) {
      particles.emit('chargeGlow', crystal.mesh.position, {
        count: 15,
        color: crystal.type.color,
        scale: 1.5,
      });
    }
  }

  _updateBuffs(entities, dt) {
    const now = performance.now();
    for (const entity of entities) {
      if (!entity._powerBuff) continue;

      // Speed buff
      if (entity._powerBuff.speed && now < entity._powerBuff.speed) {
        entity.velocity.multiplyScalar(1 + dt * 1.5); // boost
      }

      // Shield buff
      if (entity._powerBuff.shield && now < entity._powerBuff.shield) {
        if (!entity.isInvulnerable) {
          entity.isInvulnerable = true;
          entity.invulnerableUntil = entity._powerBuff.shield;
        }
      }

      // Rapid fire buff
      if (entity._powerBuff.rapid && now < entity._powerBuff.rapid) {
        entity.momentum += dt * 15; // much faster fire rate
      }
    }
  }
}
