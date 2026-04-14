import { describe, it, expect } from 'vitest';
import { Physics } from '../src/core/Physics.js';
import { Fairy } from '../src/entities/Fairy.js';

describe('Fairy collisions', () => {
  it('separates overlapping fairies and applies collision impulse', () => {
    const physics = new Physics();
    const a = new Fairy(0xffffff);
    const b = new Fairy(0xff00ff);
    a.isDead = false;
    b.isDead = false;
    a.position.set(0, 1, 0);
    b.position.set(0.3, 1, 0);
    a.velocity.set(1, 0, 0);
    b.velocity.set(-1, 0, 0);

    physics.checkEntityCollisions([a, b]);

    expect(a.position.distanceTo(b.position)).toBeGreaterThanOrEqual(a.radius + b.radius - 0.001);
    expect(a.velocity.x).toBeLessThan(0.5);
    expect(b.velocity.x).toBeGreaterThan(-0.5);
  });
});