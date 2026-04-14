import { describe, it, expect } from 'vitest';
import { ParticleSystem } from '../src/systems/ParticleSystem.js';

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