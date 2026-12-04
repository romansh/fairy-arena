import * as THREE from 'three';
import { ROCKET_SPLASH_RADIUS, SELF_DAMAGE_MIN, SELF_DAMAGE_MAX, RECOIL_FORCE_MULTIPLIER, HIT_EFFECT_RADIUS, FAIRY_RADIUS, LASER_DAMAGE, LASER_CLOUD_DAMAGE, LASER_PUSH_FORCE, LASER_SIDE_FORCE, PLAYER_KNOCKBACK_MAX_TIME, ALLY_BOT_PUSH_FACTOR } from '../constants.js';

const _pushDir = new THREE.Vector3();
const _recoilDir = new THREE.Vector3();
const _sideDir = new THREE.Vector3();
const _impactOffset = new THREE.Vector3();

/**
 * Team of a fairy: the explicit `teamId`, else 0 for the player (who carries no
 * teamId of its own), else null when the fairy belongs to no team.
 */
export function getFairyTeamId(entity) {
  if (Number.isFinite(entity?.teamId)) return entity.teamId;
  if (entity?.type === 'player') return 0;
  return null;
}

/** True when both fairies are on the same team (fairies without a team are nobody's teammates). */
export function areTeammates(a, b) {
  const teamA = getFairyTeamId(a);
  return teamA !== null && teamA === getFairyTeamId(b);
}

/** Share of the normal push strength that shots from `owner` apply. Allied bots are weaker. */
export function getShotPushScale(owner) {
  return owner?.type === 'bot' && getFairyTeamId(owner) === 0 ? ALLY_BOT_PUSH_FACTOR : 1;
}

/**
 * Loss of control after a push. The player is capped at PLAYER_KNOCKBACK_MAX_TIME so
 * a hit never leaves them helpless; bots keep the full time. Never shortens a running timer.
 */
export function applyKnockbackTimer(target, seconds) {
  const time = target.type === 'player' ? Math.min(seconds, PLAYER_KNOCKBACK_MAX_TIME) : seconds;
  target.knockbackTimer = Math.max(target.knockbackTimer || 0, time);
}

// Default freeze duration on hit (seconds) — overridden by runtime tuning
let _freezeDuration = 1.0;
let _pointBlankPushRadii = 24;
let _shotPowerMultiplier = 1;

export class CombatSystem {
  constructor(events) {
    this.events = events; // event emitter
    this.recentExplosions = [];
    this._pushFilter = null;
    this._playerPushScale = 1; // the Power Shot boost (src/meta/RoundBoosts.js)
  }

  setFreezeDuration(seconds) {
    _freezeDuration = seconds;
  }

  setLaserPushProfile(pointBlankPushRadii = 24) {
    _pointBlankPushRadii = pointBlankPushRadii;
  }

  setShotPower(multiplier = 1) {
    _shotPowerMultiplier = multiplier;
  }

  /** Extra push of the player's own shots (1 = normal). */
  setPlayerPushScale(scale = 1) {
    this._playerPushScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  }

  /** `filter(target, push)` may change a shot's push vector in place before it is applied. */
  setPushFilter(filter = null) {
    this._pushFilter = typeof filter === 'function' ? filter : null;
  }

  processRocketHit(rocket, entities, cloud = null) {
    const results = { directHits: [], splashHits: [], selfDamage: 0, kills: [], hitCloud: false };
    const pos = rocket.position;
    const effectRadius = Math.max(ROCKET_SPLASH_RADIUS, HIT_EFFECT_RADIUS);
    
    if (cloud) {
      const distance = pos.distanceTo(cloud.position);
      if (distance < cloud.radius + effectRadius) {
        results.hitCloud = true;
      }
    }

    for (const e of entities) {
      if (e.isDead || e.type === 'rocket') continue;
      // No friendly fire: teammates are not caught in the blast (self damage still applies).
      if (e !== rocket.owner && areTeammates(e, rocket.owner)) continue;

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
        let pushForce = maxForce * Math.max(0.5, rocket.power * _shotPowerMultiplier) * proximityFactor;
        pushForce = Math.max(minForce, Math.min(pushForce, maxForce));
        
        // Disable flight controls and clamping briefly based on force
        const kbTime = pushForce / maxForce * 0.8 + 0.2;

        e.velocity.addScaledVector(_pushDir, pushForce * getShotPushScale(rocket.owner));
        applyKnockbackTimer(e, kbTime);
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
    entity.recoilRedirectTimer = Math.max(entity.recoilRedirectTimer || 0, 0.22);
    entity.recoilRedirectStrength = Math.max(entity.recoilRedirectStrength || 0, _recoilDir.length());
    entity.recoilShotDirection.copy(shotDirection);
  }

  processLaserHit(shot, entities, cloud = null) {
    const results = { hits: [], kills: [], hitCloud: false, cloudDamage: 0 };

    if (shot.hitCloud) {
      results.hitCloud = true;
    }

    const target = shot.hitEntity;
    if (!target || target.isDead) return results;
    if (target.isInvulnerable) return results;
    // No friendly fire. Shots are filtered at the trace already; this keeps stray hits harmless.
    if (areTeammates(target, shot.owner)) return results;

    results.hits.push({ entity: target, damage: 0 });

    const shotDist = shot.distance ?? Infinity;
    const closeRangeBlend = THREE.MathUtils.clamp(1 - shotDist / 18, 0, 1);
    const desiredTravelRadii = THREE.MathUtils.lerp(
      Math.max(22, _pointBlankPushRadii * 0.62),
      _pointBlankPushRadii,
      closeRangeBlend,
    );
    const velocityMagnitude = desiredTravelRadii * FAIRY_RADIUS * 2.9 * shot.power * _shotPowerMultiplier;

    const impactPoint = shot.endPoint ?? target.position;
    const impactOffsetNorm = THREE.MathUtils.clamp(
      impactPoint.distanceTo(target.position) / Math.max(target.radius ?? FAIRY_RADIUS, FAIRY_RADIUS * 0.6),
      0,
      1,
    );
    _pushDir.subVectors(target.position, impactPoint);
    if (_pushDir.lengthSq() < 0.0001) {
      _pushDir.copy(shot.direction);
    } else {
      const forwardBlend = THREE.MathUtils.lerp(0.72, 0.22, impactOffsetNorm);
      _pushDir.normalize().lerp(shot.direction, forwardBlend).normalize();
    }

    _pushDir.multiplyScalar(Math.max(LASER_PUSH_FORCE * 2.8, velocityMagnitude * 1.18));
    _impactOffset.subVectors(target.position, impactPoint);
    _impactOffset.y = 0;
    const lateralChaos = 1.3;
    if (_impactOffset.lengthSq() > 0.0001) {
      _impactOffset.normalize();
      const lateralScale = LASER_SIDE_FORCE * shot.power * _shotPowerMultiplier * lateralChaos * (0.34 + closeRangeBlend * 0.5) * (0.52 + impactOffsetNorm * 0.48);
      _pushDir.addScaledVector(_impactOffset, lateralScale);
    } else {
      _sideDir.set(-shot.direction.z, 0, shot.direction.x);
      if (_sideDir.lengthSq() > 0.0001) {
        const sideBias = shot.sideSign === 0 ? 1 : (shot.sideSign ?? 1);
        _sideDir.normalize().multiplyScalar(sideBias * LASER_SIDE_FORCE * shot.power * _shotPowerMultiplier * lateralChaos * (0.34 + closeRangeBlend * 0.5));
        _pushDir.add(_sideDir);
      }
    }
    _pushDir.y += (7.4 + desiredTravelRadii * 0.18) * shot.power * _shotPowerMultiplier;
    this._pushFilter?.(target, _pushDir);
    const ownerScale = shot.owner?.type === 'player' ? this._playerPushScale : 1;
    target.velocity.addScaledVector(_pushDir, getShotPushScale(shot.owner) * ownerScale);
    applyKnockbackTimer(target, 1.45 + closeRangeBlend * 0.45);

    return results;
  }
}
