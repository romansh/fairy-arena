import * as THREE from 'three';
import { MAX_PARTICLES } from '../constants.js';

const _tmpColor = new THREE.Color();
const _particleForward = new THREE.Vector3(0, 0, 1);
const _noConfig = Object.freeze({});

function createParticle() {
  return {
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    life: 0, maxLife: 1, size: 0.1,
    r: 1, g: 1, b: 1,
    gravity: 0, drag: 0.98,
  };
}

export class ParticleSystem {
  constructor(scene) {
    this.scene = scene;
    // Every particle object is allocated once, here. `_particles` always holds MAX_PARTICLES
    // objects: the first `_count` are alive, the rest are free and get reused by emit(), so
    // emitting and expiring particles never allocates or produces garbage.
    this._particles = Array.from({ length: MAX_PARTICLES }, createParticle);
    this._count = 0;
    this._maxParticles = MAX_PARTICLES;
    this._emissionScale = 1;

    // GPU particle mesh using instanced mesh
    const geo = new THREE.SphereGeometry(0.11, 6, 5);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this._instancedMesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this._instancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._instancedMesh.count = 0;
    this._instancedMesh.frustumCulled = false;
    this.scene.add(this._instancedMesh);

    this._dummy = new THREE.Object3D();
    this._velocityDirection = new THREE.Vector3();
    this._colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);
    this._instancedMesh.instanceColor = this._colorAttr;
  }

  setEmissionScale(scale = 1) {
    this._emissionScale = THREE.MathUtils.clamp(
      Number.isFinite(scale) ? scale : 1,
      0.35,
      1,
    );
  }

  emit(type, position, config = _noConfig) {
    const presets = PARTICLE_PRESETS[type];
    if (!presets) return;

    const requestedCount = Math.max(0, Number(config.count ?? presets.count));
    const scaledCount = requestedCount <= 0
      ? 0
      : Math.max(1, Math.round(requestedCount * (config.ignoreEmissionScale ? 1 : this._emissionScale)));
    const count = Math.min(scaledCount, this._maxParticles - this._count);
    const speed = config.speed ?? presets.speed ?? 2;
    const life = config.life ?? presets.life ?? 1;
    const size = config.size ?? presets.size ?? 0.1;
    const spread = config.spread ?? presets.spread ?? 0.3;
    const gravity = config.gravity ?? presets.gravity ?? 0;
    const drag = config.drag ?? presets.drag ?? 0.98;
    const upward = config.upward ?? presets.upward ?? 0;
    _tmpColor.set(config.color ?? presets.color ?? 0xffffff);

    for (let i = 0; i < count; i++) {
      // Take the next free (pre-allocated) particle and overwrite all of its fields.
      const p = this._particles[this._count++];
      p.x = position.x + (Math.random() - 0.5) * spread;
      p.y = position.y + (Math.random() - 0.5) * spread;
      p.z = position.z + (Math.random() - 0.5) * spread;
      p.vx = (Math.random() - 0.5) * speed;
      p.vy = (Math.random() - 0.5) * speed + upward;
      p.vz = (Math.random() - 0.5) * speed;
      p.life = life;
      p.maxLife = life;
      p.size = size * (config.scale ?? 1) * (0.8 + Math.random() * 0.4);
      p.r = _tmpColor.r;
      p.g = _tmpColor.g;
      p.b = _tmpColor.b;
      p.gravity = gravity;
      p.drag = drag;

      // direction override
      if (config.direction) {
        p.vx = config.direction.x * speed + (Math.random() - 0.5) * 0.35;
        p.vy = config.direction.y * speed + (Math.random() - 0.5) * 0.35;
        p.vz = config.direction.z * speed + (Math.random() - 0.5) * 0.35;
      }
    }
  }

  update(dt) {
    const particles = this._particles;
    const liveCount = this._count;
    let writeIndex = 0;
    for (let i = 0; i < liveCount; i++) {
      const p = particles[i];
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

      // Stable compaction by swapping: survivors keep their order at the front, and the dead
      // object that sat at `writeIndex` moves out to `i`, where it is free for reuse.
      if (i !== writeIndex) {
        particles[i] = particles[writeIndex];
        particles[writeIndex] = p;
      }
      writeIndex++;
    }
    this._count = writeIndex;

    // sync to instanced mesh
    const count = Math.min(this._count, this._maxParticles);
    this._instancedMesh.count = count;

    for (let i = 0; i < count; i++) {
      const p = this._particles[i];
      const alpha = p.life / p.maxLife;
      const speed = this._velocityDirection.set(p.vx, p.vy, p.vz).length();
      const stretch = THREE.MathUtils.clamp(1 + speed * 0.18, 1, 2.4);
      const thickness = p.size * (0.45 + alpha * 0.5);

      this._dummy.position.set(p.x, p.y, p.z);
      if (speed > 0.14) {
        this._dummy.quaternion.setFromUnitVectors(_particleForward, this._velocityDirection);
      } else {
        this._dummy.quaternion.identity();
      }
      this._dummy.scale.set(thickness * 0.82, thickness * 0.82, thickness * stretch);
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
    return this._count;
  }
}

const PARTICLE_PRESETS = {
  rocketTrail: {
    count: 3, color: 0xdac8ff, speed: 0.26, life: 1.05, size: 0.34,
    spread: 0.14, gravity: 0.02, drag: 0.985, upward: 0.1,
  },
  rocketFire: {
    count: 3, color: 0xffc38a, speed: 1.3, life: 0.28, size: 0.36,
    spread: 0.09, gravity: -0.1, drag: 0.9, upward: 0.08,
  },
  explosion: {
    count: 18, color: 0xffbd86, speed: 7.2, life: 0.7, size: 0.28,
    spread: 0.42, gravity: -4.8, drag: 0.92, upward: 2.8,
  },
  wingTrail: {
    count: 2, color: 0xffa9df, speed: 0.3, life: 0.55, size: 0.08,
    spread: 0.15, gravity: -0.5, drag: 0.97, upward: 0.2,
  },
  chargeGlow: {
    count: 1, color: 0xb79dff, speed: 1.5, life: 0.35, size: 0.1,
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
  deathShard: {
    count: 18, color: 0xffd0f0, speed: 5.6, life: 0.8, size: 0.18,
    spread: 0.22, gravity: -6.4, drag: 0.92, upward: 2.6,
  },
  deathCloud: {
    count: 16, color: 0xf8f3ff, speed: 1.8, life: 0.85, size: 0.34,
    spread: 0.42, gravity: 0.5, drag: 0.97, upward: 0.35,
  },
  magicDust: {
    count: 11, color: 0xf3d6ff, speed: 2.4, life: 0.62, size: 0.16,
    spread: 0.2, gravity: -0.35, drag: 0.93, upward: 0.72,
  },
  spawnShimmer: {
    count: 5, color: 0xfff4b8, speed: 1, life: 0.55, size: 0.08,
    spread: 0.5, gravity: 0.5, drag: 0.97, upward: 1,
  },
  killFlash: {
    count: 24, color: 0xfff2a0, speed: 9, life: 0.35, size: 0.24,
    spread: 0.12, gravity: -3, drag: 0.90, upward: 0,
  },
  laserImpact: {
    count: 6, color: 0xa8efff, speed: 3.6, life: 0.18, size: 0.12,
    spread: 0.08, gravity: -0.5, drag: 0.9, upward: 0.2,
  },
  plasmaMuzzle: {
    count: 7, color: 0xb8e9ff, speed: 4.6, life: 0.16, size: 0.16,
    spread: 0.1, gravity: -0.45, drag: 0.9, upward: 0.08,
  },
  plasmaTrailBurst: {
    count: 5, color: 0x9fe3ff, speed: 2.8, life: 0.22, size: 0.1,
    spread: 0.06, gravity: -0.22, drag: 0.92, upward: 0.02,
  },
  bubblePop: {
    count: 8, color: 0xcceeFF, speed: 3.5, life: 0.4, size: 0.09,
    spread: 0.15, gravity: -1, drag: 0.94, upward: 1.5,
  },
  laserHitMark: {
    count: 5, color: 0xff6f5f, speed: 1.4, life: 0.34, size: 0.22,
    spread: 0.06, gravity: 0, drag: 0.92, upward: 0,
  },
  bulletSpark: {
    count: 5, color: 0xfff4c8, speed: 4.2, life: 0.12, size: 0.07,
    spread: 0.05, gravity: -0.4, drag: 0.9, upward: 0.12,
  },
  bulletDust: {
    count: 6, color: 0xdde6ef, speed: 1.4, life: 0.26, size: 0.12,
    spread: 0.1, gravity: 0.12, drag: 0.94, upward: 0.18,
  },
  glassPing: {
    count: 7, color: 0xc7f6ff, speed: 2.3, life: 0.2, size: 0.09,
    spread: 0.07, gravity: -0.2, drag: 0.91, upward: 0.14,
  },
  bulletHitTrace: {
    count: 3, color: 0xff8f7d, speed: 0.1, life: 0.95, size: 0.34,
    spread: 0.02, gravity: 0.02, drag: 0.988, upward: 0.015,
  },
  bulletTracer: {
    // Fast directional particle — stretched by velocity into a visible line segment. Color overridden per shot.
    count: 1, color: 0xffffff, speed: 44, life: 0.42, size: 0.32,
    spread: 0.005, gravity: 0, drag: 0.996, upward: 0,
  },
  fanDust: {
    count: 2, color: 0xaaddff, speed: 0.8, life: 0.8, size: 0.06,
    spread: 0.2, gravity: 0.5, drag: 0.97, upward: 1.2,
  },
};
