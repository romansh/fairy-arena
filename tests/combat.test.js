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

  it('pushes point-blank laser hits farther than distant ones using the runtime profile', () => {
    const combat = new CombatSystem();
    combat.setLaserPushProfile(100);

    const makeVictim = () => ({
      isDead: false,
      isInvulnerable: false,
      type: 'fairy',
      radius: 0.42,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
    });

    const near = makeVictim();
    const far = makeVictim();

    combat.processLaserHit({
      owner: null,
      power: 1,
      distance: 1.2,
      endPoint: new THREE.Vector3(-0.3, 0, 0),
      direction: new THREE.Vector3(1, 0, 0),
      hitEntity: near,
      sideSign: 1,
    }, [near]);

    combat.processLaserHit({
      owner: null,
      power: 1,
      distance: 18,
      endPoint: new THREE.Vector3(-0.3, 0, 0),
      direction: new THREE.Vector3(1, 0, 0),
      hitEntity: far,
      sideSign: 1,
    }, [far]);

    expect(near.velocity.length()).toBeGreaterThan(far.velocity.length());
    expect(far.velocity.length()).toBeGreaterThan(15);
  });
});