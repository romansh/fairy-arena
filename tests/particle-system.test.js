import { describe, it, expect } from 'vitest';
import { ParticleSystem } from '../src/systems/ParticleSystem.js';
import { MAX_PARTICLES } from '../src/constants.js';

describe('ParticleSystem', () => {
  it('uses volumetric particle geometry instead of flat planes', () => {
    const scene = { add() {} };
    const particles = new ParticleSystem(scene);

    expect(particles._instancedMesh.geometry.type).toBe('SphereGeometry');
  });

  it('applies runtime overrides for particle color, scale and life', () => {
    const scene = { add() {} };
    const particles = new ParticleSystem(scene);

    particles.emit('deathCloud', { x: 0, y: 0, z: 0 }, {
      count: 1,
      color: 0x3366ff,
      scale: 2,
      life: 1.25,
      size: 0.5,
    });

    expect(particles.activeCount).toBe(1);
    expect(particles._particles[0].b).toBeGreaterThan(particles._particles[0].r);
    expect(particles._particles[0].maxLife).toBe(1.25);
    expect(particles._particles[0].size).toBeGreaterThan(0.8);
  });
});

describe('ParticleSystem particle pool', () => {
  const origin = { x: 0, y: 5, z: 0 };

  it('pre-allocates every particle object and never replaces them while emitting and expiring', () => {
    const particles = new ParticleSystem({ add() {} });
    const pool = particles._particles;
    const objects = new Set(pool);
    expect(objects.size).toBe(MAX_PARTICLES);

    for (let frame = 0; frame < 120; frame++) {
      particles.emit('explosion', origin);
      particles.emit('wingTrail', origin, { count: 3 });
      particles.update(1 / 60);
    }
    particles.update(10); // everything expires

    expect(particles._particles).toBe(pool);
    expect(pool).toHaveLength(MAX_PARTICLES);
    expect(new Set(pool).size).toBe(MAX_PARTICLES);
    for (const p of pool) expect(objects.has(p)).toBe(true);
    expect(particles.activeCount).toBe(0);
  });

  it('caps live particles at MAX_PARTICLES and ignores emits beyond it', () => {
    const particles = new ParticleSystem({ add() {} });
    particles.emit('explosion', origin, { count: MAX_PARTICLES + 50, ignoreEmissionScale: true });
    expect(particles.activeCount).toBe(MAX_PARTICLES);

    particles.emit('explosion', origin, { count: 10 });
    expect(particles.activeCount).toBe(MAX_PARTICLES);

    particles.update(1 / 60);
    expect(particles._instancedMesh.count).toBe(MAX_PARTICLES);
  });

  it('reuses expired particles and overwrites all of their state', () => {
    const particles = new ParticleSystem({ add() {} });
    particles.emit('killFlash', origin, {
      count: 1, color: 0xff0000, life: 0.05, size: 2, scale: 3, gravity: -9, drag: 0.5,
      direction: { x: 1, y: 0, z: 0 }, speed: 50,
    });
    const reused = particles._particles[0];
    particles.update(1); // expires
    expect(particles.activeCount).toBe(0);

    particles.emit('chargeGlow', { x: 1, y: 2, z: 3 }, { count: 1 });
    expect(particles.activeCount).toBe(1);
    expect(particles._particles[0]).toBe(reused);
    // chargeGlow preset values, none left over from the previous particle
    expect(reused.maxLife).toBe(0.35);
    expect(reused.life).toBe(0.35);
    expect(reused.gravity).toBe(0);
    expect(reused.drag).toBe(0.9);
    expect(reused.size).toBeLessThan(0.2);
    expect(reused.b).toBeGreaterThan(reused.r);
    expect(Math.abs(reused.vx)).toBeLessThan(1);
    expect(Math.abs(reused.x - 1)).toBeLessThan(0.3);
  });

  it('keeps surviving particles, in order, when others expire', () => {
    const particles = new ParticleSystem({ add() {} });
    const lives = [0.5, 0.01, 0.5, 0.01, 0.01, 0.5];
    lives.forEach((life, i) => {
      particles.emit('chargeGlow', origin, { count: 1, life, size: 0.1 * (i + 1), spread: 0, ignoreEmissionScale: true });
    });
    expect(particles.activeCount).toBe(6);
    const survivors = [particles._particles[0], particles._particles[2], particles._particles[5]];

    particles.update(0.1);

    expect(particles.activeCount).toBe(3);
    expect(particles._particles.slice(0, 3)).toEqual(survivors);
    expect(particles._instancedMesh.count).toBe(3);
    // the expired ones are parked behind the live ones and are still distinct objects
    expect(new Set(particles._particles).size).toBe(MAX_PARTICLES);
    // sizes were 0.1 * (index + 1) * (0.8..1.2), so the survivors (index 0, 2, 5) stay in ascending size order
    expect(particles._particles[0].size).toBeLessThan(particles._particles[1].size);
    expect(particles._particles[1].size).toBeLessThan(particles._particles[2].size);
  });

  it('keeps the same visuals: instance colour fades with remaining life', () => {
    const particles = new ParticleSystem({ add() {} });
    particles.emit('chargeGlow', origin, { count: 1, color: 0xffffff, life: 1, ignoreEmissionScale: true });
    particles.update(0.5);
    const attr = particles._colorAttr;
    expect(attr.getX(0)).toBeCloseTo(0.5, 5);
    expect(attr.getY(0)).toBeCloseTo(0.5, 5);
    expect(attr.getZ(0)).toBeCloseTo(0.5, 5);
  });
});