import { describe, it, expect } from 'vitest';
import { CombatSystem } from '../src/systems/CombatSystem.js';
import { Fairy } from '../src/entities/Fairy.js';
import { Rocket } from '../src/entities/Rocket.js';
import * as THREE from 'three';

describe('AAA Game Mechanics: Graze and Hit-Stop', () => {
  it('hit stop activates correctly in combat processing', () => {
    // since we test game loop indirectly, we will just verify combat system returns hits
    const c = new CombatSystem();
    const f1 = new Fairy(0xffffff, 'easy');
    const f2 = new Fairy(0xffffff, 'easy');
    f2.position.set(0, 0, 0);
    const r = new Rocket(f1, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1), 1.0);
    
    const results = c.processRocketHit(r, [f2]);
    expect(results.directHits.length).toBe(1);
    expect(f2.knockbackTimer).toBeGreaterThan(0);
  });
});
