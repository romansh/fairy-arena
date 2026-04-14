import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CombatSystem } from '../src/systems/CombatSystem.js';

describe('Combat knockback', () => {
  it('applies strong knockback on direct rocket hits', () => {
    const combat = new CombatSystem();
    const victim = {
      isDead: false,
      isInvulnerable: false,
      type: 'fairy',
      radius: 0.42,
      health: 100,
      position: new THREE.Vector3(0.2, 0, 0),
      velocity: new THREE.Vector3(),
      takeDamage(amount) {
        this.health -= amount;
        if (this.health <= 0) this.isDead = true;
        return amount;
      },
    };
    const rocket = {
      owner: null,
      power: 1,
      radius: 0.12,
      position: new THREE.Vector3(),
      getSplashDamage() {
        return 35;
      },
    };

    combat.processRocketHit(rocket, [victim]);

    expect(victim.velocity.length()).toBeGreaterThan(10);
  });
});