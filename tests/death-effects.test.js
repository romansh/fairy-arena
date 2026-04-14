import { describe, it, expect } from 'vitest';
import { emitFairyDeathEffects } from '../src/systems/DeathEffects.js';

describe('Death effects', () => {
  it('emits shards and a cloud without relying on replay overlays', () => {
    const emitted = [];
    const particles = {
      emit(name) {
        emitted.push(name);
      },
    };
    const fairy = {
      color: 0xff66cc,
      position: { x: 0, y: 0, z: 0 },
    };

    emitFairyDeathEffects(particles, fairy);

    expect(emitted).toEqual(['deathShard', 'deathCloud', 'killFlash']);
  });
});