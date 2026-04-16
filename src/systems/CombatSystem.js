import * as THREE from 'three';
import { ROCKET_SPLASH_RADIUS, SELF_DAMAGE_MIN, SELF_DAMAGE_MAX, RECOIL_FORCE_MULTIPLIER, HIT_EFFECT_RADIUS, FAIRY_RADIUS, LASER_DAMAGE, LASER_CLOUD_DAMAGE, LASER_PUSH_FORCE, LASER_SIDE_FORCE } from '../constants.js';

const _pushDir = new THREE.Vector3();
const _recoilDir = new THREE.Vector3();
const _sideDir = new THREE.Vector3();

// Default freeze duration on hit (seconds) — overridden by runtime tuning
let _freezeDuration = 1.0;

export class CombatSystem {
  constructor(events) {
    this.events = events; // event emitter
    this.recentExplosions = [];
  }

  setFreezeDuration(seconds) {
    _freezeDuration = seconds;
  }

  processRocketHit(rocket, entities, cloud = null) {
    const results = { directHits: [], splashHits: [], selfDamage: 0, kills: [], hitCloud: false };
    const pos = rocket.position;
    const effectRadius = Math.max(ROCKET_SPLASH_RADIUS, HIT_EFFECT_RADIUS);
    
    if (cloud && cloud.health > 0) {
      const distance = pos.distanceTo(cloud.position);
      if (distance < cloud.radius + effectRadius) {
        cloud.takeHit(14, pos);
        results.hitCloud = true;
      }
    }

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

  processLaserHit(shot, entities, cloud = null) {
    const results = { hits: [], kills: [], hitCloud: false, cloudDamage: 0 };

    if (shot.hitCloud && cloud && cloud.health > 0) {
      cloud.takeHit(LASER_CLOUD_DAMAGE, shot.endPoint);
      results.hitCloud = true;
      results.cloudDamage = LASER_CLOUD_DAMAGE;
    }

    const target = shot.hitEntity;
    if (!target || target.isDead) return results;

    const actual = target.takeDamage(LASER_DAMAGE, shot.owner);
    results.hits.push({ entity: target, damage: actual });

    if (!target.isDead) {
      // Close-range hits push harder (item 2)
      const shotDist = shot.distance ?? Infinity;
      const closeRangeMul = shotDist < 6 ? (1.5 + (6 - shotDist) * 0.25) : 1.0;

      _pushDir.copy(shot.direction).multiplyScalar(LASER_PUSH_FORCE * shot.power * closeRangeMul);
      _sideDir.set(-shot.direction.z, 0, shot.direction.x);
      if (_sideDir.lengthSq() > 0.0001) {
        _sideDir.normalize().multiplyScalar((shot.sideSign || 1) * LASER_SIDE_FORCE * shot.power * closeRangeMul);
        _pushDir.add(_sideDir);
      }
      _pushDir.y += 4.2 * shot.power * closeRangeMul;
      target.velocity.add(_pushDir);
      target.knockbackTimer = Math.max(target.knockbackTimer || 0, 0.45);

      // Freeze on hit (item 1)
      if (_freezeDuration > 0) {
        target.freezeTimer = Math.max(target.freezeTimer || 0, _freezeDuration);
      }
    }

    if (target.isDead) {
      results.kills.push({ victim: target, killer: shot.owner });
      if (shot.owner?.onKill) shot.owner.onKill();
      if (target.onDeath) target.onDeath();
    }

    return results;
  }
}
