import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Fairy } from '../src/entities/Fairy.js';

describe('Respawn state reset', () => {
  it('clears freeze and knockback timers on respawn', () => {
    const fairy = new Fairy(0xffffff);
    fairy.freezeTimer = 0.8;
    fairy.knockbackTimer = 0.6;
    fairy.gameState = 'cloud-tail';

    fairy.respawn(new THREE.Vector3(3, 7, -2));

    expect(fairy.freezeTimer).toBe(0);
    expect(fairy.knockbackTimer).toBe(0);
    expect(fairy.gameState).toBe('active');
    expect(fairy.position.equals(new THREE.Vector3(3, 7, -2))).toBe(true);
  });
});