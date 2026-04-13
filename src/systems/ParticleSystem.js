import * as THREE from 'three';
import { MAX_PARTICLES } from '../constants.js';

const _tmpColor = new THREE.Color();

export class ParticleSystem {
  constructor(scene) {
    this.scene = scene;
    this._particles = [];
    this._maxParticles = MAX_PARTICLES;

    // GPU particle mesh using instanced mesh
    const geo = new THREE.PlaneGeometry(0.1, 0.1);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.8,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._instancedMesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this._instancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._instancedMesh.count = 0;
    this._instancedMesh.frustumCulled = false;
    this.scene.add(this._instancedMesh);

    this._dummy = new THREE.Object3D();
    this._colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);
    this._instancedMesh.instanceColor = this._colorAttr;
  }

  emit(type, position, config = {}) {
    const presets = PARTICLE_PRESETS[type];
    if (!presets) return;

    const count = Math.min(config.count || presets.count, this._maxParticles - this._particles.length);

    for (let i = 0; i < count; i++) {
      const p = {
        x: position.x + (Math.random() - 0.5) * (presets.spread || 0.3),
        y: position.y + (Math.random() - 0.5) * (presets.spread || 0.3),
        z: position.z + (Math.random() - 0.5) * (presets.spread || 0.3),
        vx: (Math.random() - 0.5) * (presets.speed || 2),
        vy: (Math.random() - 0.5) * (presets.speed || 2) + (presets.upward || 0),
        vz: (Math.random() - 0.5) * (presets.speed || 2),
        life: presets.life || 1,
        maxLife: presets.life || 1,
        size: (presets.size || 0.1) * (0.8 + Math.random() * 0.4),
        r: ((presets.color >> 16) & 255) / 255,
        g: ((presets.color >> 8) & 255) / 255,
        b: (presets.color & 255) / 255,
        gravity: presets.gravity || 0,
        drag: presets.drag || 0.98,
      };

      // direction override
      if (config.direction) {
        p.vx = config.direction.x * (presets.speed || 2) + (Math.random() - 0.5) * 0.5;
        p.vy = config.direction.y * (presets.speed || 2) + (Math.random() - 0.5) * 0.5;
        p.vz = config.direction.z * (presets.speed || 2) + (Math.random() - 0.5) * 0.5;
      }

      this._particles.push(p);
    }
  }

  update(dt) {
    let writeIndex = 0;
    for (let i = 0; i < this._particles.length; i++) {
      const p = this._particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        continue;
      }

      p.vy += p.gravity * dt;
      p.vx *= p.drag;
      p.vy *= p.drag;
      p.vz *= p.drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      // ground collision for some particles
      if (p.y < 0.05) {
        p.y = 0.05;
        p.vy *= -0.3;
      }

      this._particles[writeIndex++] = p;
    }

    if (writeIndex !== this._particles.length) {
      this._particles.length = writeIndex;
    }

    // sync to instanced mesh
    const count = Math.min(this._particles.length, this._maxParticles);
    this._instancedMesh.count = count;

    for (let i = 0; i < count; i++) {
      const p = this._particles[i];
      const alpha = p.life / p.maxLife;

      this._dummy.position.set(p.x, p.y, p.z);
      this._dummy.scale.setScalar(p.size * (0.5 + alpha * 0.5));
      this._dummy.updateMatrix();
      this._instancedMesh.setMatrixAt(i, this._dummy.matrix);

      // color with fade
      this._colorAttr.setXYZ(i, p.r * alpha, p.g * alpha, p.b * alpha);
    }

    if (count > 0) {
      this._instancedMesh.instanceMatrix.needsUpdate = true;
      this._colorAttr.needsUpdate = true;
    }
  }

  get activeCount() {
    return this._particles.length;
  }
}

const PARTICLE_PRESETS = {
  rocketTrail: {
    count: 1, color: 0xc7c3bc, speed: 0.18, life: 0.45, size: 0.18,
    spread: 0.02, gravity: 0.08, drag: 0.96, upward: 0.03,
  },
  explosion: {
    count: 18, color: 0xffaa33, speed: 8, life: 0.6, size: 0.24,
    spread: 0.35, gravity: -4.5, drag: 0.92, upward: 2.5,
  },
  wingTrail: {
    count: 2, color: 0xff88cc, speed: 0.3, life: 0.55, size: 0.08,
    spread: 0.15, gravity: -0.5, drag: 0.97, upward: 0.2,
  },
  chargeGlow: {
    count: 1, color: 0xaa44ff, speed: 1.5, life: 0.35, size: 0.1,
    spread: 0.3, gravity: 0, drag: 0.90, upward: 0.5,
  },
  nectarStream: {
    count: 3, color: 0xffd700, speed: 1, life: 0.65, size: 0.1,
    spread: 0.1, gravity: 1, drag: 0.96, upward: 1.5,
  },
  waterSplash: {
    count: 10, color: 0x3388ff, speed: 3.5, life: 0.55, size: 0.12,
    spread: 0.3, gravity: -8, drag: 0.95, upward: 3,
  },
  petalBurst: {
    count: 6, color: 0xffcccc, speed: 4, life: 1.5, size: 0.18,
    spread: 0.2, gravity: -2, drag: 0.96, upward: 1,
  },
  deathPoof: {
    count: 14, color: 0xffffff, speed: 3.1, life: 0.7, size: 0.16,
    spread: 0.3, gravity: -1, drag: 0.94, upward: 2,
  },
  spawnShimmer: {
    count: 5, color: 0xffffaa, speed: 1, life: 0.55, size: 0.08,
    spread: 0.5, gravity: 0.5, drag: 0.97, upward: 1,
  },
  killFlash: {
    count: 24, color: 0xffff44, speed: 9, life: 0.35, size: 0.24,
    spread: 0.12, gravity: -3, drag: 0.90, upward: 0,
  },
};
