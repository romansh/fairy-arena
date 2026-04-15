import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CombatSystem } from '../src/systems/CombatSystem.js';

describe('Freeze on hit', () => {
  function makeEntity(pos = [0, 0, 0]) {
    return {
      isDead: false,
      isInvulnerable: false,
      isFrozen: false,
      freezeTimer: 0,
      knockbackTimer: 0,
      type: 'fairy',
      radius: 0.42,
      health: 100,
      position: new THREE.Vector3(...pos),
      velocity: new THREE.Vector3(),
      takeDamage(amount) {
        this.health -= amount;
        if (this.health <= 0) this.isDead = true;
        return amount;
      },
    };
  }

  it('sets freezeTimer on hit victim', () => {
    const combat = new CombatSystem();
    const victim = makeEntity([0.3, 0, 0]);
    const shot = {
      owner: null,
      power: 1,
      endPoint: new THREE.Vector3(0, 0, 0),
      distance: 10,
      direction: new THREE.Vector3(1, 0, 0),
      hitEntity: victim,
      sideSign: 1,
    };

    combat.processLaserHit(shot, [victim]);
    expect(victim.freezeTimer).toBeGreaterThan(0);
  });

  it('applies stronger push at close range', () => {
    const combat = new CombatSystem();
    const farVictim = makeEntity([0.3, 0, 0]);
    const closeVictim = makeEntity([0.3, 0, 0]);

    const farShot = {
      owner: null, power: 1, distance: 20,
      endPoint: new THREE.Vector3(0, 0, 0),
      direction: new THREE.Vector3(1, 0, 0),
      hitEntity: farVictim,
      sideSign: 1,
    };
    const closeShot = {
      owner: null, power: 1, distance: 2,
      endPoint: new THREE.Vector3(0, 0, 0),
      direction: new THREE.Vector3(1, 0, 0),
      hitEntity: closeVictim,
      sideSign: 1,
    };

    combat.processLaserHit(farShot, [farVictim]);
    combat.processLaserHit(closeShot, [closeVictim]);

    expect(closeVictim.velocity.length()).toBeGreaterThan(farVictim.velocity.length());
  });

  it('setFreezeDuration changes freeze time', () => {
    const combat = new CombatSystem();
    combat.setFreezeDuration(2.5);
    const victim = makeEntity([0.3, 0, 0]);
    const shot = {
      owner: null, power: 1, distance: 10,
      endPoint: new THREE.Vector3(0, 0, 0),
      direction: new THREE.Vector3(1, 0, 0),
      hitEntity: victim,
      sideSign: 1,
    };

    combat.processLaserHit(shot, [victim]);
    expect(victim.freezeTimer).toBeCloseTo(2.5, 1);
  });
});
