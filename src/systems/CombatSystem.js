import * as THREE from 'three';
import { ROCKET_SPLASH_RADIUS, SELF_DAMAGE_MIN, SELF_DAMAGE_MAX, RECOIL_FORCE_MULTIPLIER } from '../constants.js';

export class CombatSystem {
  constructor(events) {
    this.events = events; // event emitter
    this.recentExplosions = [];
  }

  processRocketHit(rocket, entities) {
    const results = { directHits: [], splashHits: [], selfDamage: 0, kills: [] };
    const pos = rocket.position;

    for (const e of entities) {
      if (e.isDead || e.type === 'rocket') continue;

      const distance = pos.distanceTo(e.position);
      if (distance > ROCKET_SPLASH_RADIUS) continue;

      const damage = rocket.getSplashDamage(distance);
      if (damage <= 0) continue;

      const isSelf = e === rocket.owner;
      const isDirect = distance < e.radius * 2;

      if (isSelf) {
        // self damage is reduced
        const selfDmg = Math.min(SELF_DAMAGE_MAX, Math.max(SELF_DAMAGE_MIN, damage * 0.3));
        const actual = e.takeDamage(selfDmg, rocket.owner);
        results.selfDamage = actual;
        // check self-kill
        if (e.isDead) {
          results.kills.push({ victim: e, killer: null });
          if (e.onDeath) e.onDeath();
        }
      } else {
        const actual = e.takeDamage(damage, rocket.owner);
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
        const pushDir = new THREE.Vector3().subVectors(e.position, pos).normalize();
        const pushForce = (1 - distance / ROCKET_SPLASH_RADIUS) * rocket.power * 8;
        e.velocity.add(pushDir.multiplyScalar(pushForce));
      }
    }

    // track explosion for spawn system
    this.recentExplosions.push({ position: pos.clone(), time: performance.now() });
    // trim old
    const now = performance.now();
    this.recentExplosions = this.recentExplosions.filter(e => now - e.time < 5000);

    return results;
  }

  applyRecoil(entity, shotDirection, power) {
    const recoilDir = shotDirection.clone().negate();
    entity.velocity.add(recoilDir.multiplyScalar(power * RECOIL_FORCE_MULTIPLIER));
  }
}
