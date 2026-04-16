import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CombatSystem } from '../src/systems/CombatSystem.js';

describe('Laser hit control lock', () => {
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

  it('does not set freezeTimer on hit victim', () => {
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
    expect(victim.freezeTimer).toBe(0);
    expect(victim.knockbackTimer).toBeGreaterThan(0);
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

  it('setFreezeDuration does not restore hit freezing', () => {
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
    expect(victim.freezeTimer).toBe(0);
    expect(victim.knockbackTimer).toBeGreaterThan(0);
  });

  it('does not freeze or push invulnerable targets', () => {
    const combat = new CombatSystem();
    const victim = makeEntity([0.3, 0, 0]);
    victim.isInvulnerable = true;
    const shot = {
      owner: null, power: 1, distance: 3,
      endPoint: new THREE.Vector3(0, 0, 0),
      direction: new THREE.Vector3(1, 0, 0),
      hitEntity: victim,
      sideSign: 1,
    };

    combat.processLaserHit(shot, [victim]);

    expect(victim.freezeTimer).toBe(0);
    expect(victim.knockbackTimer).toBe(0);
    expect(victim.velocity.length()).toBe(0);
  });

  it('pushes targets differently based on impact point', () => {
    const combat = new CombatSystem();
    const victimA = makeEntity([0, 0, 0]);
    const victimB = makeEntity([0, 0, 0]);

    const leftHit = {
      owner: null, power: 1, distance: 4,
      endPoint: new THREE.Vector3(-0.42, 0, 0),
      direction: new THREE.Vector3(1, 0, 0),
      hitEntity: victimA,
      sideSign: 1,
    };
    const rightHit = {
      owner: null, power: 1, distance: 4,
      endPoint: new THREE.Vector3(0.42, 0, 0),
      direction: new THREE.Vector3(1, 0, 0),
      hitEntity: victimB,
      sideSign: 1,
    };

    combat.processLaserHit(leftHit, [victimA]);
    combat.processLaserHit(rightHit, [victimB]);

    expect(victimA.velocity.x).toBeGreaterThan(0);
    expect(victimB.velocity.x).toBeLessThan(0);
  });
});
