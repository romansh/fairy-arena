import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Physics, getArenaFloorY, getArenaMaxRadiusAtHeight } from '../src/core/Physics.js';
import { ARENA_GROUND_Y } from '../src/constants.js';
import { Fairy } from '../src/entities/Fairy.js';

describe('Floor collision', () => {
  it('prevents fairies and bots from falling through the floor', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.velocity.y = -100; // falling fast
    fairy.position.set(0, -10, 0); // already below floor
    
    physics.update([fairy], 0.1);
    physics.handleStaticCollisions([fairy], { group: new THREE.Group() }); 
    
    expect(fairy.position.y).toBe(getArenaFloorY(fairy.radius));
    expect(fairy.position.y).toBeCloseTo(fairy.radius + ARENA_GROUND_Y, 5);
    expect(fairy.velocity.y).toBe(0);
  });

  it('clamps entities to the narrowing dome radius near the roof', () => {
    const physics = new Physics();
    const fairy = new Fairy(0xffffff);
    fairy.isDead = false;
    fairy.position.set(24, 16, 0);

    physics.enforceBounds(fairy);

    expect(getArenaMaxRadiusAtHeight(16, fairy.radius)).toBeLessThan(getArenaMaxRadiusAtHeight(4, fairy.radius));
    expect(Math.hypot(fairy.position.x, fairy.position.z)).toBeLessThanOrEqual(getArenaMaxRadiusAtHeight(16, fairy.radius));
  });
});
