import * as THREE from 'three';
import { ROCKET_SPLASH_RADIUS, SELF_DAMAGE_MIN, SELF_DAMAGE_MAX, RECOIL_FORCE_MULTIPLIER, HIT_EFFECT_RADIUS, FAIRY_RADIUS } from '../constants.js';

const _pushDir = new THREE.Vector3();
const _recoilDir = new THREE.Vector3();

export class CombatSystem {
  constructor(events) {
    this.events = events; // event emitter
    this.recentExplosions = [];
  }

  processRocketHit(rocket, entities) {
    const results = { directHits: [], splashHits: [], selfDamage: 0, kills: [] };
    const pos = rocket.position;
    const effectRadius = Math.max(ROCKET_SPLASH_RADIUS, HIT_EFFECT_RADIUS);

    for (const e of entities) {
      if (e.isDead || e.type === 'rocket') continue;

      const distance = pos.distanceTo(e.position);
      if (distance > effectRadius) continue;

      const damage = rocket.getSplashDamage(distance);
      if (damage <= 0) continue;

      const isSelf = e === rocket.owner;
      const isDirect = distance < e.radius + rocket.radius + 0.22;

      if (isSelf) {
        // self damage is reduced
        const selfDmg = Math.min(SELF_DAMAGE_MAX, Math.max(SELF_DAMAGE_MIN, damage * 0.22));
        const actual = e.takeDamage(selfDmg, rocket.owner);
        results.selfDamage = actual;
        // check self-kill
        if (e.isDead) {
          results.kills.push({ victim: e, killer: null });
          if (e.onDeath) e.onDeath();
        }
      } else {
        const actual = e.takeDamage(isDirect ? damage : damage * 0.9, rocket.owner);
        if (isDirect) {
          results.directHits.push({ entity: e, damage: actual });
        } else {
          results.splashHits.push({ entity: e, damage: actual });
        }
      }

      // check kill
      if (e.isDead && e !== rocket.owner) {
        results.kills.push({ victim: e, killer: rocket.owner });
        if (rocket.owner?.onKill) rocket.owner.onKill();
        if (e.onDeath) e.onDeath();
      }

      // push entities away from explosion
      if (!e.isDead) {
        _pushDir.subVectors(e.position, pos);
        if (_pushDir.lengthSq() < 0.0001) {
          _pushDir.set(0, 1, 0);
        } else {
          _pushDir.normalize();
        }
        _pushDir.y += isDirect ? 0.28 : 0.12;
        _pushDir.normalize();
        const proximity = Math.max(0, 1 - distance / HIT_EFFECT_RADIUS);
        
        // Distance traveled against air resistance is ~ V0 / 2.4
        // Calculate bounds to enforce 12x to 30x fairy radii knockback
        const V_FACTOR = 2.4;
        const minForce = 12 * FAIRY_RADIUS * V_FACTOR;
        const maxForce = 30 * FAIRY_RADIUS * V_FACTOR;
        const proximityFactor = isDirect ? 1.0 : (0.2 + 0.8 * proximity);
        
        // "чувствительное ускорение": impulse guarantees a rapid jolt
        let pushForce = maxForce * Math.max(0.5, rocket.power) * proximityFactor;
        pushForce = Math.max(minForce, Math.min(pushForce, maxForce));
        
        e.velocity.addScaledVector(_pushDir, pushForce);
        
        // Disable flight controls and clamping briefly based on force
        const kbTime = pushForce / maxForce * 0.8 + 0.2;
        e.knockbackTimer = Math.max(e.knockbackTimer || 0, kbTime);
      }
    }

    // track explosion for spawn system
    this.recentExplosions.push({ position: pos.clone(), time: performance.now() });
    // trim old — compact in place instead of filter()
    const now = performance.now();
    let w = 0;
    for (let i = 0; i < this.recentExplosions.length; i++) {
      if (now - this.recentExplosions[i].time < 5000) {
        this.recentExplosions[w++] = this.recentExplosions[i];
      }
    }
    this.recentExplosions.length = w;

    return results;
  }

  applyRecoil(entity, shotDirection, power) {
    _recoilDir.copy(shotDirection).negate().multiplyScalar(power * RECOIL_FORCE_MULTIPLIER);
    entity.velocity.add(_recoilDir);
  }
}
