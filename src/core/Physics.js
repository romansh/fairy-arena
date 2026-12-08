import * as THREE from 'three';
import { GRAVITY, AIR_RESISTANCE, MAX_SPEED, BOUNCE_FACTOR, ARENA_GROUND_Y } from '../constants.js';
import { DEFAULT_ARENA_CONFIG, normalizeArenaConfig } from './ArenaConfig.js';
import { keepClearOfCrown, keepClearOfCylinder } from './VisualClearance.js';

const _tmpV = new THREE.Vector3();
const _tmpNormal = new THREE.Vector3();
const _tmpRelVel = new THREE.Vector3();
const _tmpTangent = new THREE.Vector3();
const _tmpSweep = new THREE.Vector3();
const _tmpSweepVel = new THREE.Vector3();
const _tmpSweepClosest = new THREE.Vector3();
const _tmpCeilingLateral = new THREE.Vector3();

const ARENA_WALL_MARGIN = 1.0;
let _arenaConfig = normalizeArenaConfig(DEFAULT_ARENA_CONFIG);

// Wall steering assist for the player (see applyWallSteerAssist).
// Distance from the wall (units) at which the assist starts.
export const WALL_ASSIST_RANGE = 6;
// Heading turn rate (rad/s) when flying straight into the wall right next to it.
export const WALL_ASSIST_MAX_TURN_RATE = 3.6;
// Share of the assist that remains while the pilot is actively steering.
export const WALL_ASSIST_MANUAL_SCALE = 0.35;
// Player wall contact: share of the along-wall speed kept on a pure grazing touch.
// A head-on hit keeps the original (lower) retention; angles in between blend.
const PLAYER_WALL_GRAZE_RETENTION = 1;

// Wall ricochet: a knocked-back enemy that hits the side wall or the ceiling bounces off toward the
// cloud. Before, every hit also lifted the enemy, the ceiling stopped it dead and the side wall sent
// it straight back at the shooter, so under steady fire it stayed pressed against the ceiling or a
// wall (in a 150 s seek-pilot run: 89% of the time under fire, for up to 5 s at a stretch) - no
// closer to the cloud, and the chase stalled. Glancing touches (little speed into the surface)
// keep the plain bounce.
export const WALL_RICOCHET = Object.freeze({
  minIntoWallSpeed: 3, // u/s into the wall below which the plain bounce is kept
  cloudShare: 0.7, // how far the rebound turns from the wall normal toward the cloud (0..1)
  minInward: 0.35, // the rebound always leaves the wall at least this steeply (cosine)
  speedRetention: 0.8, // share of the impact speed the rebound keeps
  minSpeed: 9,
  maxSpeed: 28,
  // A shot on an enemy closer than this to the wall / ceiling is turned the same way at the hit
  // (Physics.deflectPushOffWalls), so it doesn't press the enemy in first.
  deflectRange: 3,
});

const _ricochetToCloud = new THREE.Vector3();
const _ceilingNormal = new THREE.Vector3(0, 1, 0);
const _deflectNormal = new THREE.Vector3();
const _deflectVelocity = new THREE.Vector3();

/**
 * Rebound velocity off a wall or the ceiling toward `target`. `normal`: the surface's outward
 * normal (unit; horizontal for the side wall, up for the ceiling); `velocity`: the velocity at
 * impact. Writes into `out` (may be `velocity` itself) and returns it. Pure: used by the tests.
 */
export function getWallRicochetVelocity(position, velocity, normal, target, out = new THREE.Vector3(), table = WALL_RICOCHET) {
  // read before `out` is written: the caller may pass the same vector for both
  const speed = THREE.MathUtils.clamp(velocity.length() * table.speedRetention, table.minSpeed, table.maxSpeed);
  const inwardX = -normal.x;
  const inwardY = -normal.y;
  const inwardZ = -normal.z;
  _ricochetToCloud.subVectors(target, position);
  const distance = _ricochetToCloud.length();
  if (distance > 0.0001) _ricochetToCloud.multiplyScalar(1 / distance);
  else _ricochetToCloud.set(inwardX, inwardY, inwardZ);
  const keep = 1 - table.cloudShare;
  out.set(
    inwardX * keep + _ricochetToCloud.x * table.cloudShare,
    inwardY * keep + _ricochetToCloud.y * table.cloudShare,
    inwardZ * keep + _ricochetToCloud.z * table.cloudShare,
  );
  if (out.lengthSq() < 0.0001) out.set(inwardX, inwardY, inwardZ);
  out.normalize();
  // Keep it off the surface: when the cloud lies along it (or behind it), add inward until the
  // rebound leaves at least at `minInward`.
  for (let i = 0; i < 3; i++) {
    const inward = out.x * inwardX + out.y * inwardY + out.z * inwardZ;
    if (inward >= table.minInward - 1e-6) break;
    const lift = (table.minInward - inward) * 1.6;
    out.x += inwardX * lift;
    out.y += inwardY * lift;
    out.z += inwardZ * lift;
    out.normalize();
  }
  return out.multiplyScalar(speed);
}

function wrapAngle(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

// 0 for a head-on wall hit, 1 for a pure grazing touch. Only the player outside knockback
// slides along the side wall; bots and knocked-back fairies keep the original bounce.
function getPlayerWallGraze(entity, outwardSpeed, knockback) {
  if (knockback || entity?.type !== 'player') return 0;
  const planarSpeed = Math.hypot(entity.velocity.x, entity.velocity.z);
  if (planarSpeed < 0.001) return 0;
  return 1 - THREE.MathUtils.clamp(outwardSpeed / planarSpeed, 0, 1);
}

function getConfig(config = _arenaConfig) {
  return normalizeArenaConfig(config);
}

function getCapBlend(localY, config = _arenaConfig) {
  if (config.shape === 'cylindrical' || config.shape === 'rectangular') return 1;
  if (localY <= config.roundingStartHeight) return 1;
  const capHeight = Math.max(0.001, config.height - config.roundingStartHeight);
  const t = THREE.MathUtils.clamp((localY - config.roundingStartHeight) / capHeight, 0, 1);
  return Math.sqrt(Math.max(0, 1 - t * t));
}

function getArenaLocalHalfExtentsAtHeight(localY, entityRadius = 0, config = _arenaConfig) {
  const normalized = getConfig(config);
  const clearance = ARENA_WALL_MARGIN + entityRadius;
  const blend = getCapBlend(localY, normalized);
  return {
    halfWidth: Math.max(0.001, (normalized.width * 0.5 - clearance) * blend),
    halfDepth: Math.max(0.001, (normalized.depth * 0.5 - clearance) * blend),
  };
}

export function setArenaConfig(nextConfig) {
  _arenaConfig = getConfig(nextConfig);
  return _arenaConfig;
}

export function getArenaConfig() {
  return _arenaConfig;
}

export function getArenaFloorY(entityRadius) {
  return entityRadius + ARENA_GROUND_Y;
}

export function getArenaMaxRadiusAtHeight(y, entityRadius = 0, config = _arenaConfig) {
  const normalized = getConfig(config);
  const localY = y - normalized.collisionOffset.y;
  const { halfWidth, halfDepth } = getArenaLocalHalfExtentsAtHeight(localY, entityRadius, normalized);
  return Math.max(0, Math.min(halfWidth, halfDepth) - 0.2);
}

export function getArenaHalfExtentsAtHeight(y, entityRadius = 0, config = _arenaConfig) {
  const normalized = getConfig(config);
  const localY = y - normalized.collisionOffset.y;
  return getArenaLocalHalfExtentsAtHeight(localY, entityRadius, normalized);
}

export function getArenaNormalizedDistance(x, y, z, entityRadius = 0, config = _arenaConfig) {
  const normalized = getConfig(config);
  const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(y, entityRadius, normalized);
  const localX = x - normalized.collisionOffset.x;
  const localZ = z - normalized.collisionOffset.z;
  if (normalized.shape === 'rectangular') {
    return Math.max(Math.abs(localX) / Math.max(0.001, halfWidth), Math.abs(localZ) / Math.max(0.001, halfDepth));
  }
  return Math.sqrt(
    (localX * localX) / Math.max(0.001, halfWidth * halfWidth)
    + (localZ * localZ) / Math.max(0.001, halfDepth * halfDepth)
  );
}

export function isArenaPointInsideBounds(x, y, z, entityRadius = 0, config = _arenaConfig) {
  return getArenaNormalizedDistance(x, y, z, entityRadius, config) <= 1;
}

// Planar distance to the side wall (for an entity of the given radius) and the wall's
// outward normal at the nearest point. Distance is negative when already past the wall.
export function getArenaWallProximity(position, entityRadius = 0, config = _arenaConfig) {
  const normalized = getConfig(config);
  const offset = normalized.collisionOffset;
  const localX = position.x - offset.x;
  const localY = position.y - offset.y;
  const localZ = position.z - offset.z;
  const { halfWidth, halfDepth } = getArenaLocalHalfExtentsAtHeight(localY, entityRadius, normalized);

  if (normalized.shape === 'rectangular') {
    const gapX = halfWidth - Math.abs(localX);
    const gapZ = halfDepth - Math.abs(localZ);
    if (gapX <= gapZ) return { distance: gapX, normalX: Math.sign(localX) || 1, normalZ: 0 };
    return { distance: gapZ, normalX: 0, normalZ: Math.sign(localZ) || 1 };
  }

  const planar = Math.hypot(localX, localZ);
  if (planar < 0.0001) {
    return { distance: Math.min(halfWidth, halfDepth), normalX: 1, normalZ: 0 };
  }
  const metric = Math.sqrt(
    (localX * localX) / (halfWidth * halfWidth)
    + (localZ * localZ) / (halfDepth * halfDepth)
  );
  // Measured along the ray from the centre; exact for circular arenas.
  const distance = planar * (1 / metric - 1);
  let normalX = localX / (halfWidth * halfWidth);
  let normalZ = localZ / (halfDepth * halfDepth);
  const normalLength = Math.hypot(normalX, normalZ) || 1;
  normalX /= normalLength;
  normalZ /= normalLength;
  return { distance, normalX, normalZ };
}

// Gentle steering assist near the side wall. Returns a new target yaw (Fairy convention:
// forward = (sin yaw, cos yaw)) turned toward the wall tangent. The turn rate grows as
// the fairy gets closer (from WALL_ASSIST_RANGE in) and the more directly it heads into
// the wall; headings that are already along or away from the wall are left alone, and
// the assist is scaled down while the pilot steers.
export function applyWallSteerAssist(entity, targetYaw, dt, manualSteering = false, options = {}) {
  if (!entity?.position || !Number.isFinite(targetYaw) || !(dt > 0)) return targetYaw;
  if (entity.isDead || (entity.gameState && entity.gameState !== 'active')) return targetYaw;

  const range = options.range ?? WALL_ASSIST_RANGE;
  const radius = entity.getStaticCollisionRadius?.() ?? entity.radius ?? 0;
  const wall = getArenaWallProximity(entity.position, radius, options.config ?? _arenaConfig);
  if (!(wall.distance < range)) return targetYaw;

  const headingX = Math.sin(targetYaw);
  const headingZ = Math.cos(targetYaw);
  const into = headingX * wall.normalX + headingZ * wall.normalZ;
  if (into <= 0) return targetYaw;

  const proximity = THREE.MathUtils.clamp(1 - wall.distance / range, 0, 1);
  // Turn toward the tangent on the side the fairy is already drifting to.
  const tangentX = -wall.normalZ;
  const tangentZ = wall.normalX;
  let side = headingX * tangentX + headingZ * tangentZ;
  if (Math.abs(side) < 0.001) {
    side = (entity.velocity?.x ?? 0) * tangentX + (entity.velocity?.z ?? 0) * tangentZ;
  }
  const sign = side >= 0 ? 1 : -1;
  const goalYaw = Math.atan2(tangentX * sign, tangentZ * sign);

  const manualScale = manualSteering ? WALL_ASSIST_MANUAL_SCALE : 1;
  const maxTurnRate = options.maxTurnRate ?? WALL_ASSIST_MAX_TURN_RATE;
  const turnRate = maxTurnRate * proximity * into * manualScale;
  const maxStep = turnRate * dt;
  const delta = wrapAngle(goalYaw - targetYaw);
  return targetYaw + THREE.MathUtils.clamp(delta, -maxStep, maxStep);
}

export function sampleArenaPointAtHeight(y, entityRadius = 0, config = _arenaConfig, random = Math.random) {
  const normalized = getConfig(config);
  const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(y, entityRadius, normalized);
  if (normalized.shape === 'rectangular') {
    return {
      x: normalized.collisionOffset.x + (random() * 2 - 1) * halfWidth,
      z: normalized.collisionOffset.z + (random() * 2 - 1) * halfDepth,
    };
  }

  const angle = random() * Math.PI * 2;
  const radius = Math.sqrt(random());
  return {
    x: normalized.collisionOffset.x + Math.cos(angle) * halfWidth * radius,
    z: normalized.collisionOffset.z + Math.sin(angle) * halfDepth * radius,
  };
}

export class Physics {
  constructor(config = _arenaConfig) {
    this._arenaConfig = setArenaConfig(config);
    this._wallRicochetTarget = null;
    this._wallRicochetTable = WALL_RICOCHET;
  }

  /**
   * `getTarget(entity)` -> the point a knocked-back fairy rebounds toward when it hits the side
   * wall or the ceiling (Vector3), or null for the plain bounce. Game points enemies at the cloud.
   * `table`: WALL_RICOCHET or a variant of it.
   */
  setWallRicochetTarget(getTarget = null, table = WALL_RICOCHET) {
    this._wallRicochetTarget = typeof getTarget === 'function' ? getTarget : null;
    this._wallRicochetTable = table ?? WALL_RICOCHET;
  }

  /**
   * A shot pushing an enemy that is already close to the side wall or the ceiling: the part of
   * the push that would drive it into that surface is turned toward the ricochet target instead
   * (fully at the surface, fading out WALL_RICOCHET.deflectRange away), so the hit carries it
   * along the wall toward the cloud rather than pressing it in. The push keeps its strength.
   * Changes `push` in place.
   */
  deflectPushOffWalls(entity, push) {
    if (!this._wallRicochetTarget || !entity?.position || !push) return push;
    const table = this._wallRicochetTable ?? WALL_RICOCHET;
    const range = table.deflectRange ?? 0;
    if (!(range > 0)) return push;
    const config = this._arenaConfig ?? _arenaConfig;
    const strength = push.length();
    let target = null;

    const wall = getArenaWallProximity(entity.position, this._getHorizontalCollisionRadius(entity), config);
    _deflectNormal.set(wall.normalX, 0, wall.normalZ);
    const intoWall = push.dot(_deflectNormal);
    if (wall.distance < range && intoWall > 0) {
      target = this._wallRicochetTarget(entity);
      if (!target) return push;
      this._deflectPushPart(entity, push, _deflectNormal, intoWall, 1 - Math.max(0, wall.distance) / range, target, table);
    }

    const offsetY = config.collisionOffset?.y ?? 0;
    const ceilingClearanceY = entity.mesh?.userData?.ceilingClearanceY ?? Math.max(0.35, entity.radius * 1.1);
    const ceilingGap = offsetY + config.height - ceilingClearanceY - entity.position.y;
    const intoCeiling = push.y;
    if (ceilingGap < range && intoCeiling > 0) {
      target = target ?? this._wallRicochetTarget(entity);
      if (!target) return push;
      this._deflectPushPart(entity, push, _ceilingNormal, intoCeiling, 1 - Math.max(0, ceilingGap) / range, target, table);
    }
    // turned, not weakened: the shot keeps its strength
    if (target && push.lengthSq() > 1e-8) push.setLength(strength);
    return push;
  }

  _deflectPushPart(entity, push, normal, into, proximity, target, table) {
    const share = THREE.MathUtils.clamp(proximity, 0, 1);
    if (share <= 0) return;
    // the direction a rebound off this surface would take (unit), scaled to the converted part
    if (this._deflectTableSource !== table) {
      this._deflectTableSource = table;
      this._deflectTable = { ...table, minSpeed: 0, maxSpeed: Infinity, speedRetention: 1 };
    }
    _deflectVelocity.copy(normal).multiplyScalar(into);
    getWallRicochetVelocity(entity.position, _deflectVelocity, normal, target, _deflectVelocity, this._deflectTable);
    const converted = into * share;
    push.addScaledVector(normal, -converted);
    if (_deflectVelocity.lengthSq() > 1e-8) push.addScaledVector(_deflectVelocity.normalize(), converted);
  }

  /** Rebounds `entity` toward its ricochet target; false (nothing changed) for the plain bounce. */
  _applyWallRicochet(entity, normal, outwardSpeed) {
    if (!this._wallRicochetTarget || !(entity.knockbackTimer > 0)) return false;
    const table = this._wallRicochetTable ?? WALL_RICOCHET;
    if (outwardSpeed < table.minIntoWallSpeed) return false;
    const target = this._wallRicochetTarget(entity);
    if (!target) return false;
    getWallRicochetVelocity(entity.position, entity.velocity, normal, target, entity.velocity, table);
    return true;
  }

  setArenaConfig(nextConfig) {
    this._arenaConfig = setArenaConfig(nextConfig);
    return this._arenaConfig;
  }

  update(entities, dt) {
    for (const e of entities) {
      if (e.isDead) continue;
      if (!e.previousPosition) e.previousPosition = e.position.clone();
      else e.previousPosition.copy(e.position);
      this.applyGravity(e, dt);
      this.applyAirResistance(e, dt);
      this.clampSpeed(e);
      e.position.add(_tmpV.copy(e.velocity).multiplyScalar(dt));
    }
  }

  handleStaticCollisions(entities, greenhouse) {
    if (!greenhouse) return;
    
    // Trees (grass patches)
    const obstacles = greenhouse.getStaticObstacles?.() ?? greenhouse._staticObstacles ?? greenhouse.group.children.filter(c => c.userData.isObstacle);
    const fans = greenhouse.wind?.fans ?? [];
    
    // Flowers
    const flowers = greenhouse.flowers ? greenhouse.flowers.getFlowers() : [];
    
    for (const e of entities) {
      if (e.isDead) continue;
      const horizontalRadius = this._getHorizontalCollisionRadius(e);
      
      // Flowers: block stems and broad leaf/flower heads so entities don't pass through them.
      for (const f of flowers) {
        if (!f.mesh) continue;
        const canopyHeight = f.collisionTop ?? (f.height + 0.5);
        const trunkRadius = f.collisionBaseRadius ?? 0.5;
        const canopyRadius = f.collisionRadius ?? trunkRadius;
        const peakY = Math.max(e.position.y, e.previousPosition?.y ?? e.position.y);
        const collisionRadius = peakY < canopyHeight * 0.34 ? trunkRadius : canopyRadius;
        let hit = null;

        const considerHit = (centerX, centerZ, radius, top) => {
          const minDist = horizontalRadius + radius;
          const dx = e.position.x - centerX;
          const dz = e.position.z - centerZ;
          const distSq = dx * dx + dz * dz;
          const sweepHit = this._getHorizontalSweepHit(e.previousPosition, e.position, centerX, centerZ);
          const hitsNow = e.position.y < top + e.radius * 0.35 && distSq < minDist * minDist;
          const hitsSweep = !!(sweepHit && peakY < top + e.radius * 0.35 && sweepHit.distSq < minDist * minDist);
          if (!hitsNow && !hitsSweep) return;

          const candidate = hitsNow
            ? { dx, dz, distSq, minDist, top, radius, hitsNow }
            : { dx: sweepHit.dx, dz: sweepHit.dz, distSq: sweepHit.distSq, minDist, top, radius, hitsNow };
          if (!hit || candidate.distSq < hit.distSq) {
            hit = candidate;
          }
        };

        considerHit(f.mesh.position.x, f.mesh.position.z, collisionRadius, canopyHeight);

        const rotationY = f.mesh.rotation?.y ?? 0;
        const cosY = Math.cos(rotationY);
        const sinY = Math.sin(rotationY);
        for (const node of f.collisionNodes ?? []) {
          const offsetX = node.offsetX ?? 0;
          const offsetZ = node.offsetZ ?? 0;
          const nodeX = f.mesh.position.x + offsetX * cosY - offsetZ * sinY;
          const nodeZ = f.mesh.position.z + offsetX * sinY + offsetZ * cosY;
          considerHit(nodeX, nodeZ, node.radius ?? canopyRadius, node.top ?? canopyHeight);
        }

        if (hit) {
          this._markStaticContact(e);
          if (hit.hitsNow && e.position.y > hit.top - e.radius && e.velocity.y < 0 && hit.distSq < hit.radius * hit.radius * 0.7) {
            e.position.y = canopyHeight + e.radius * 0.2;
            e.velocity.y = Math.max(0, e.velocity.y) * BOUNCE_FACTOR;
          } else {
            const dist = Math.sqrt(hit.distSq);
            if (dist > 0) {
              const overlap = hit.minDist - dist;
              const nx = hit.dx / dist;
              const nz = hit.dz / dist;
              e.position.x += nx * (overlap + 0.02);
              e.position.z += nz * (overlap + 0.02);
              this._slideAlongHorizontalObstacle(e, nx, nz, e.knockbackTimer > 0 ? 1.01 : 0.995, e.knockbackTimer > 0 ? 0.9 : 0.02, e.knockbackTimer > 0 ? 0.3 : 0.06);
            } else {
              e.position.x += hit.minDist;
              this._slideAlongHorizontalObstacle(e, 1, 0, e.knockbackTimer > 0 ? 1.01 : 0.995, e.knockbackTimer > 0 ? 0.9 : 0.02, e.knockbackTimer > 0 ? 0.3 : 0.06);
            }
          }
        }
      }
      
      // Other obstacles (trees / decor clusters)
      for (const p of obstacles) {
        const obstacleHit = this._getGenericObstacleHit(e, p, horizontalRadius);
        if (obstacleHit) {
          this._markStaticContact(e);
          const dist = Math.sqrt(obstacleHit.distSq);

          if (obstacleHit.isBottomHit) {
            // Entity flying into crown from below — deflect gently downward and slide outward
            e.velocity.y = Math.min(e.velocity.y * 0.25, -0.6 - Math.abs(e.velocity.y) * 0.18);
            if (dist > 0) {
              const overlap = obstacleHit.minDist - dist;
              const nx = obstacleHit.dx / dist;
              const nz = obstacleHit.dz / dist;
              // Small lateral nudge to slide around the crown
              e.position.x += nx * Math.min(0.22, overlap * 0.35 + 0.06);
              e.position.z += nz * Math.min(0.22, overlap * 0.35 + 0.06);
              // Gentle outward velocity boost to help orbit around the crown
              e.velocity.x += nx * (0.6 + overlap * 0.4);
              e.velocity.z += nz * (0.6 + overlap * 0.4);
            }
          } else if (dist > 0) {
            const overlap = obstacleHit.minDist - dist;
            const nx = obstacleHit.dx / dist;
            const nz = obstacleHit.dz / dist;
            if (obstacleHit.shellOnlyContact) {
              // Wing shell touch: nudge sideways around round crowns instead of letting wings clip in.
              e.position.x += nx * (overlap + 0.03);
              e.position.z += nz * (overlap + 0.03);
              this._slideAlongHorizontalObstacle(e, nx, nz, 1.01, 0.04, 0.02);
              const tangentX = -nz;
              const tangentZ = nx;
              const sideBias = e.velocity.x * tangentX + e.velocity.z * tangentZ;
              const tangentSign = sideBias >= 0 ? 1 : -1;
              e.velocity.x += nx * (0.45 + overlap * 0.45) + tangentX * (0.3 + overlap * 0.35) * tangentSign;
              e.velocity.z += nz * (0.45 + overlap * 0.45) + tangentZ * (0.3 + overlap * 0.35) * tangentSign;
            } else {
              e.position.x += nx * (overlap + 0.02);
              e.position.z += nz * (overlap + 0.02);
              this._slideAlongHorizontalObstacle(e, nx, nz, e.knockbackTimer > 0 ? 1.02 : 0.995, e.knockbackTimer > 0 ? 0.92 : 0.02, e.knockbackTimer > 0 ? 0.3 : 0.06);
            }
          } else {
            e.position.x += obstacleHit.minDist;
            this._slideAlongHorizontalObstacle(e, 1, 0, e.knockbackTimer > 0 ? 1.02 : 0.995, e.knockbackTimer > 0 ? 0.92 : 0.02, e.knockbackTimer > 0 ? 0.3 : 0.06);
          }
        }
      }

      // The cylinders above keep the collision point away from a glass tree; its balloons stick
      // out of them, and the drawn fairy is much larger than its collision point. Push whatever
      // of the body or the wings is still inside a balloon back out.
      for (const p of obstacles) {
        const crown = p.userData?.crown;
        if (crown && keepClearOfCrown(e, crown)) this._markStaticContact(e);
      }

      for (const fan of fans) {
        const dx = e.position.x - fan.position.x;
        const dz = e.position.z - fan.position.z;
        const distSq = dx * dx + dz * dz;
        const bodyCollisionRadius = Math.min(horizontalRadius, e.radius ?? horizontalRadius);
        const wingCollisionRadius = Math.max(horizontalRadius, (e.radius ?? horizontalRadius) * 2.4);
        const bodyMinDist = bodyCollisionRadius + (fan.collisionRadius ?? 2.45);
        const wingMinDist = wingCollisionRadius + (fan.collisionRadius ?? 2.45);
        const verticalBand = fan.isFloor
          ? e.position.y < fan.position.y + (fan.collisionHeight ?? 1.35)
          : Math.abs(e.position.y - fan.position.y) < Math.max(0.72, (fan.collisionHeight ?? 1.55) - 0.35);

        if (!verticalBand || distSq >= wingMinDist * wingMinDist) continue;

        this._markStaticContact(e);

        const dist = Math.sqrt(distSq);
        const nx = dist > 0.0001 ? dx / dist : 1;
        const nz = dist > 0.0001 ? dz / dist : 0;
        const shellOnlyContact = distSq >= bodyMinDist * bodyMinDist;
        const actualMinDist = shellOnlyContact ? wingMinDist : bodyMinDist;
        const overlap = actualMinDist - Math.max(dist, 0.0001);
        const incomingVelocityY = e.velocity.y;
        let skipHorizontal = false;
        let bottomHit = false;

        if (!fan.isFloor) {
          const bottomCoreY = fan.bottomCoreY ?? (fan.position.y - 0.98);
          const vertOverlap = (e.position.y + e.radius * 0.9) - bottomCoreY;
          if (vertOverlap > 0 && vertOverlap < overlap && e.position.y < bottomCoreY + 0.1) {
            skipHorizontal = true;
            bottomHit = true;
          }
        }

        if (fan.isFloor) {
          if (!skipHorizontal) {
            e.position.x += nx * (overlap + 0.03);
            e.position.z += nz * (overlap + 0.03);
            this._slideAlongHorizontalObstacle(
              e,
              nx,
              nz,
              shellOnlyContact ? 1.01 : 1.04,
              shellOnlyContact ? 0.04 : 0.94,
              shellOnlyContact ? 0.02 : 0.42
            );
          }
          const topSurfaceY = (fan.topSurfaceY ?? 0.96) + e.radius * 0.95;
          const topCoreRadius = fan.topCoreRadius ?? 1.5;
          if (dist < topCoreRadius && e.position.y < topSurfaceY) {
            e.position.y = topSurfaceY;
            e.velocity.y = Math.max(e.velocity.y, 3.6 + overlap * 2.4);
          }
          const tangentX = -nz;
          const tangentZ = nx;
          const sideBias = e.velocity.x * tangentX + e.velocity.z * tangentZ;
          const tangentSign = sideBias >= 0 ? 1 : -1;
          const outwardBoost = shellOnlyContact ? (0.75 + overlap * 1.1) : (2.4 + overlap * 2.6);
          const tangentBoost = shellOnlyContact ? (0.55 + overlap * 0.7) : (1.8 + overlap * 1.4);
          e.velocity.x += nx * outwardBoost + tangentX * tangentBoost * tangentSign;
          e.velocity.z += nz * outwardBoost + tangentZ * tangentBoost * tangentSign;
          if (!shellOnlyContact) {
            e.velocity.y = Math.max(e.velocity.y, 2.8 + overlap * 2.2);
          }
        } else {
          const ceilingTopSurfaceY = (fan.topSurfaceY ?? fan.position.y) + e.radius * 0.95;
          const ceilingTopRadius = Math.max(0.95, actualMinDist - e.radius * 0.08);
          const topVertOverlap = ceilingTopSurfaceY - e.position.y;
          let hitCeilingTop = false;
          const ceilingCoreRadius = fan.topCoreRadius ?? 1.12;
          const bottomCoreY = fan.bottomCoreY ?? (fan.position.y - 0.98);
          const undersideCoreHit = dist < ceilingCoreRadius && e.position.y > bottomCoreY - e.radius * 0.15;
          const undersideWingHit = shellOnlyContact
            && incomingVelocityY > 0.15
            && e.position.y > bottomCoreY - e.radius * 0.35
            && e.position.y < fan.position.y + e.radius * 0.28;

          if (e.position.y > fan.position.y - e.radius && topVertOverlap > -e.radius * 0.7 && topVertOverlap < overlap + e.radius * 0.25) {
            skipHorizontal = true;
            if (incomingVelocityY < -0.1 && dist < ceilingTopRadius) {
              hitCeilingTop = true;
            }
          }

          if (!skipHorizontal) {
            e.position.x += nx * (overlap + 0.03);
            e.position.z += nz * (overlap + 0.03);
            this._slideAlongHorizontalObstacle(
              e,
              nx,
              nz,
              shellOnlyContact ? 1.01 : 1.02,
              shellOnlyContact ? 0.04 : 0.2,
              shellOnlyContact ? 0.02 : 0.08
            );
          }

          if (hitCeilingTop) {
            e.position.x += nx * Math.min(0.22, overlap * 0.18 + 0.04);
            e.position.z += nz * Math.min(0.22, overlap * 0.18 + 0.04);
            e.position.y = Math.max(e.position.y, ceilingTopSurfaceY);
            e.velocity.y = Math.max(e.velocity.y * -0.08, 0.65 + overlap * 0.55);
            e.velocity.x += nx * (1.05 + overlap * 1.05);
            e.velocity.z += nz * (1.05 + overlap * 1.05);
          }

          if (bottomHit || (undersideCoreHit && incomingVelocityY >= -0.1) || undersideWingHit) {
            e.position.x += nx * Math.max(0.2, overlap * 0.18);
            e.position.z += nz * Math.max(0.2, overlap * 0.18);
            e.position.y = undersideWingHit
              ? Math.min(e.position.y, bottomCoreY - e.radius * 0.42)
              : bottomCoreY - e.radius * 0.92;
            e.velocity.x += nx * (1.2 + overlap * 0.5);
            e.velocity.z += nz * (1.2 + overlap * 0.5);
            e.velocity.y = Math.min(e.velocity.y, undersideWingHit ? -1.2 : -2.9);
          } else if (!hitCeilingTop && !skipHorizontal && !shellOnlyContact) {
            e.velocity.y = Math.min(e.velocity.y, -0.9);
          }
        }
      }

      // The same for the fans: the collision above keeps the collision point away from them,
      // but a fairy passing under a ceiling fan, or leaning hard over a floor fan, could still
      // put its head or a wing into the drawn fan.
      for (const fan of fans) {
        if (!fan.solids) continue;
        for (const solid of fan.solids) {
          if (keepClearOfCylinder(e, solid)) this._markStaticContact(e);
        }
      }

      // Enforce bounds after all static collision resolutions
      this.enforceBounds(e, horizontalRadius);

      // The side wall can push a fairy straight back into a fan that stands right next to it:
      // then it leaves the fan upward (downward, under a ceiling fan), not through the wall.
      for (const fan of fans) {
        if (!fan.solids) continue;
        for (const solid of fan.solids) {
          if (keepClearOfCylinder(e, solid, fan.isFloor ? 1 : -1)) this._markStaticContact(e);
        }
      }
    }
  }

  _slideAlongHorizontalObstacle(entity, normalX, normalZ, tangentRetention = 0.94, bounceRetention = 0.2, lift = 0.06) {
    const planarSpeedBefore = Math.hypot(entity.velocity.x, entity.velocity.z);
    _tmpNormal.set(normalX, 0, normalZ);
    const inwardSpeed = entity.velocity.dot(_tmpNormal);
    if (inwardSpeed < 0) {
      entity.velocity.addScaledVector(_tmpNormal, -inwardSpeed * (1 + bounceRetention));
    }

    _tmpTangent.set(-normalZ, 0, normalX);
    const tangentSpeed = entity.velocity.dot(_tmpTangent);
    const outwardSpeed = entity.velocity.dot(_tmpNormal);
    if (Math.abs(tangentSpeed) > 0.001) {
      entity.velocity.x = _tmpNormal.x * outwardSpeed + _tmpTangent.x * tangentSpeed * tangentRetention;
      entity.velocity.z = _tmpNormal.z * outwardSpeed + _tmpTangent.z * tangentSpeed * tangentRetention;
    } else {
      entity.velocity.x = _tmpNormal.x * outwardSpeed + _tmpTangent.x * 0.12;
      entity.velocity.z = _tmpNormal.z * outwardSpeed + _tmpTangent.z * 0.12;
    }

    const planarSpeedAfter = Math.hypot(entity.velocity.x, entity.velocity.z);
    const impactFactor = Math.abs(inwardSpeed) / (planarSpeedBefore + 0.001);
    const speedPreservation = 1.0 - Math.pow(impactFactor, 1.5);
    const desiredPlanarSpeed = Math.max(
      Math.abs(tangentSpeed) * tangentRetention,
      planarSpeedBefore * tangentRetention * speedPreservation,
    );

    if (planarSpeedAfter > 0.001 && desiredPlanarSpeed > planarSpeedAfter) {
      const scale = desiredPlanarSpeed / planarSpeedAfter;
      entity.velocity.x = _tmpNormal.x * outwardSpeed + _tmpTangent.x * tangentSpeed * scale;
      entity.velocity.z = _tmpNormal.z * outwardSpeed + _tmpTangent.z * tangentSpeed * scale;
    }
    entity.velocity.y = Math.max(entity.velocity.y, Math.abs(inwardSpeed) * lift);
  }

  applyGravity(entity, dt) {
    entity.velocity.y += GRAVITY * dt;
  }

  applyAirResistance(entity, dt) {
    let resistance = AIR_RESISTANCE;
    // Preserve readable impulse arcs for bots: while they are in knockback,
    // reduce drag so they don't immediately lose bounce energy.
    if (entity?.type === 'bot' && (entity.knockbackTimer ?? 0) > 0) {
      resistance *= 0.22;
    }
    entity.velocity.multiplyScalar(Math.pow(1 - resistance, dt * 60));
  }

  clampSpeed(entity) {
    const limit = entity.knockbackTimer > 0 ? MAX_SPEED * 6 : MAX_SPEED;
    const speed = entity.velocity.length();
    if (speed > limit) {
      entity.velocity.multiplyScalar(limit / speed);
    }
  }

  applyThrust(entity, force) {
    // thrust always goes partially up and partially forward based on mouse direction
    entity.velocity.y += force * 0.8;
    // slight forward kick
    entity.velocity.z -= force * 0.15;
  }

  applyDirectionalThrust(entity, direction, force) {
    _tmpV.copy(direction).normalize().multiplyScalar(force);
    entity.velocity.add(_tmpV);
  }

  applyRecoil(entity, shotDirection, power) {
    _tmpV.copy(shotDirection).negate().multiplyScalar(power);
    entity.velocity.add(_tmpV);
    entity.recoilRedirectTimer = Math.max(entity.recoilRedirectTimer || 0, 0.22);
    entity.recoilRedirectStrength = Math.max(entity.recoilRedirectStrength || 0, _tmpV.length());
    entity.recoilShotDirection.copy(shotDirection);
  }

  enforceBounds(entity, horizontalRadius = this._getHorizontalCollisionRadius(entity)) {
    const config = this._arenaConfig ?? _arenaConfig;
    const collisionOffset = config.collisionOffset ?? { x: 0, y: 0, z: 0 };

    // ground
    const MIN_Y = getArenaFloorY(entity.radius) + collisionOffset.y;
    if (entity.position.y < MIN_Y) {
      entity.position.y = MIN_Y;
      entity.velocity.y = 0;
    }

    // ceiling
    const ceilingClearanceY = entity.mesh?.userData?.ceilingClearanceY ?? Math.max(0.35, entity.radius * 1.1);
    const ceilingY = collisionOffset.y + config.height - ceilingClearanceY;
    if (entity.position.y > ceilingY) {
      const hadRecentRecoil = (entity.recoilRedirectTimer ?? 0) > 0;
      const impactSpeed = Math.max(0, entity.velocity.y);
      entity.position.y = ceilingY;
      // A knocked-back enemy bounces off the ceiling toward the cloud; everything else stops there.
      const ricocheted = this._applyWallRicochet(entity, _ceilingNormal, impactSpeed);
      if (!ricocheted) {
        entity.velocity.y = hadRecentRecoil
          ? -Math.max(0.45, impactSpeed * 0.18)
          : -Math.abs(entity.velocity.y) * 0.12;
      }

      if (hadRecentRecoil && !ricocheted) {
        _tmpCeilingLateral.copy(entity.recoilShotDirection ?? _tmpV).setY(0);
        const lateralLengthSq = _tmpCeilingLateral.lengthSq();
        if (lateralLengthSq > 0.0001) {
          _tmpCeilingLateral.multiplyScalar(1 / Math.sqrt(lateralLengthSq));
          const lateralImpulse = Math.max(
            impactSpeed * 0.9,
            (entity.recoilRedirectStrength ?? 0) * 0.55,
          );
          entity.velocity.addScaledVector(_tmpCeilingLateral, lateralImpulse);
        }
        entity.recoilRedirectTimer = 0;
        entity.recoilRedirectStrength = 0;
        entity.recoilShotDirection.set(0, 0, 0);
      }
    }

    const localX = entity.position.x - collisionOffset.x;
    const localY = entity.position.y - collisionOffset.y;
    const localZ = entity.position.z - collisionOffset.z;
    const domeCollisionRadius = entity.mesh?.userData?.domeCollisionRadius ?? horizontalRadius;
    const boundsRadius = Math.max(horizontalRadius, domeCollisionRadius);
    const { halfWidth: wallHalfWidth, halfDepth: wallHalfDepth } = getArenaLocalHalfExtentsAtHeight(localY, boundsRadius, config);
    const normalizedWidth = Math.max(0.001, Math.abs(localX) / wallHalfWidth);
    const normalizedDepth = Math.max(0.001, Math.abs(localZ) / wallHalfDepth);
    const distFromCenter = Math.hypot(localX, localZ);
    const wallRadius = Math.max(0.001, Math.min(wallHalfWidth, wallHalfDepth));
    const rawRadialRatio = Math.min(1, Math.max(0, distFromCenter / wallRadius));
    const radialBlend = Math.min(1, Math.max(0, (rawRadialRatio - 0.78) / 0.18));
    const lowRoofSampleOffset = Math.max(entity.radius * 0.4, Math.min(ceilingClearanceY * 0.28, 0.7));
    const sideRoofSampleOffset = Math.max(lowRoofSampleOffset, Math.min(ceilingClearanceY * 0.94, ceilingClearanceY - entity.radius * 0.03));
    const edgeBias = radialBlend * radialBlend * (1.15 - 0.15 * radialBlend);
    const roofSampleOffset = lowRoofSampleOffset + (sideRoofSampleOffset - lowRoofSampleOffset) * edgeBias;
    const roofSampleLocalY = Math.min(config.height, localY + roofSampleOffset);
    const maxRadius = getArenaMaxRadiusAtHeight(roofSampleLocalY + collisionOffset.y, boundsRadius, config);
    const capHeight = Math.max(0.001, config.height - config.roundingStartHeight);
    const roofHeightBlend = Math.min(1, Math.max(0, (roofSampleLocalY - config.roundingStartHeight) / capHeight));
    const roofEdgeBlend = radialBlend * roofHeightBlend;
    const visualInset = (0.45 + domeCollisionRadius * 0.18) * roofEdgeBlend;
    const constrainedRadius = Math.max(0.001, maxRadius - visualInset);

    if (config.shape === 'rectangular') {
      const constrainedHalfWidth = Math.max(0.001, wallHalfWidth - 0.2 - visualInset * (0.45 + normalizedDepth * 0.15));
      const constrainedHalfDepth = Math.max(0.001, wallHalfDepth - 0.2 - visualInset * (0.45 + normalizedWidth * 0.15));
      const clampedX = THREE.MathUtils.clamp(localX, -constrainedHalfWidth, constrainedHalfWidth);
      const clampedZ = THREE.MathUtils.clamp(localZ, -constrainedHalfDepth, constrainedHalfDepth);
      if (clampedX !== localX || clampedZ !== localZ) {
        const hitX = clampedX !== localX;
        const hitZ = clampedZ !== localZ;
        entity.position.x = collisionOffset.x + clampedX;
        entity.position.z = collisionOffset.z + clampedZ;
        const normal = _tmpNormal.set(hitX ? Math.sign(localX) : 0, 0, hitZ ? Math.sign(localZ) : 0);
        if (normal.lengthSq() < 0.0001) normal.set(1, 0, 0);
        normal.normalize();
        const outwardSpeed = entity.velocity.dot(normal);
        const ricocheted = outwardSpeed > 0 && this._applyWallRicochet(entity, normal, outwardSpeed);
        if (outwardSpeed > 0 && !ricocheted) {
          const knockback = entity.knockbackTimer > 0;
          const graze = getPlayerWallGraze(entity, outwardSpeed, knockback);
          const bounceScale = knockback ? 1.72 : 1.24;
          entity.velocity.addScaledVector(normal, -outwardSpeed * bounceScale);

          const tangentX = -normal.z;
          const tangentZ = normal.x;
          const tangentSpeed = entity.velocity.x * tangentX + entity.velocity.z * tangentZ;
          const tangentRetention = THREE.MathUtils.lerp(knockback ? 0.42 : 0.58, PLAYER_WALL_GRAZE_RETENTION, graze);
          const inwardSpeed = Math.abs(outwardSpeed) * (knockback ? 0.78 : 0.46);
          entity.velocity.x = -normal.x * inwardSpeed + tangentX * tangentSpeed * tangentRetention;
          entity.velocity.z = -normal.z * inwardSpeed + tangentZ * tangentSpeed * tangentRetention;

          const verticalSeed = Math.sin((localX * 0.19) + (localZ * 0.23) + (localY * 0.17));
          const verticalBias = localY > config.height * 0.56 ? -0.26 : 0.24;
          entity.velocity.y += (verticalBias + verticalSeed * 0.22) * Math.max(0.55, Math.abs(outwardSpeed) * 0.22) * (1 - graze);
        }
      }
      return;
    }

    const constrainedHalfWidth = Math.max(0.001, wallHalfWidth - 0.2 - visualInset * (0.45 + normalizedDepth * 0.15));
    const constrainedHalfDepth = Math.max(0.001, wallHalfDepth - 0.2 - visualInset * (0.45 + normalizedWidth * 0.15));
    const ellipseMetric = (localX * localX) / Math.max(0.001, constrainedHalfWidth * constrainedHalfWidth)
      + (localZ * localZ) / Math.max(0.001, constrainedHalfDepth * constrainedHalfDepth);
    if (ellipseMetric > 1 && distFromCenter > 0.0001) {
      const pushBack = 1 / Math.sqrt(ellipseMetric);
      entity.position.x = collisionOffset.x + localX * pushBack;
      entity.position.z = collisionOffset.z + localZ * pushBack;

      const normal = _tmpNormal.set(
        localX / Math.max(0.001, constrainedHalfWidth * constrainedHalfWidth),
        0,
        localZ / Math.max(0.001, constrainedHalfDepth * constrainedHalfDepth),
      ).normalize();
      const outwardSpeed = entity.velocity.dot(normal);
      const ricocheted = outwardSpeed > 0 && this._applyWallRicochet(entity, normal, outwardSpeed);
      if (outwardSpeed > 0 && !ricocheted) {
        const knockback = entity.knockbackTimer > 0;
        const graze = getPlayerWallGraze(entity, outwardSpeed, knockback);
        const bounceScale = knockback ? 1.84 : (1.24 - roofEdgeBlend * 0.1);
        entity.velocity.addScaledVector(normal, -outwardSpeed * bounceScale);

        const tangentX = -normal.z;
        const tangentZ = normal.x;
        const tangentSpeed = entity.velocity.x * tangentX + entity.velocity.z * tangentZ;
        const baseTangentRetention = knockback ? 0.38 : (0.54 + roofEdgeBlend * 0.08);
        const tangentRetention = THREE.MathUtils.lerp(baseTangentRetention, PLAYER_WALL_GRAZE_RETENTION, graze);
        const inwardSpeed = Math.abs(outwardSpeed) * (knockback ? 0.82 : (0.48 + roofEdgeBlend * 0.14));
        entity.velocity.x = -normal.x * inwardSpeed + tangentX * tangentSpeed * tangentRetention;
        entity.velocity.z = -normal.z * inwardSpeed + tangentZ * tangentSpeed * tangentRetention;

        const verticalSeed = Math.sin((localX * 0.17) + (localZ * 0.21) + (localY * 0.13));
        const verticalBias = localY > config.roundingStartHeight ? -0.28 : 0.26;
        entity.velocity.y += (verticalBias + verticalSeed * 0.22)
          * Math.max(0.52, Math.abs(outwardSpeed) * (knockback ? 0.26 : 0.17))
          * (1 - graze);
      }
    }
  }

  checkEntityCollisions(entities) {
    for (let i = 0; i < entities.length; i++) {
      for (let j = i + 1; j < entities.length; j++) {
        const a = entities[i], b = entities[j];
        if (a.isDead || b.isDead) continue;
        _tmpRelVel.subVectors(a.velocity, b.velocity);
        const relativeSpeed = _tmpRelVel.length();
        const minDist = (a.radius + b.radius) * (1.8 + Math.min(0.85, relativeSpeed * 0.035));
        const dSq = a.position.distanceToSquared(b.position);
        const minDistSq = minDist * minDist;
        const touching = dSq < minDistSq;
        const d = touching ? Math.sqrt(dSq) : 0;
        const sweepHit = touching ? null : this._getSweepCollision(a, b, minDist);
        if (touching || sweepHit) {
          const overlap = touching ? minDist - d : Math.max(minDist * 0.08, sweepHit.penetration);
          if (touching && d > 0.0001) {
            _tmpNormal.subVectors(a.position, b.position).multiplyScalar(1 / d);
          } else if (sweepHit) {
            _tmpNormal.copy(sweepHit.normal);
          } else {
            _tmpNormal.set(1, 0, 0);
          }

          if (touching) {
            a.position.addScaledVector(_tmpNormal, overlap * 0.55);
            b.position.addScaledVector(_tmpNormal, -overlap * 0.55);
          } else {
            a.position.addScaledVector(_tmpNormal, overlap * 0.28);
            b.position.addScaledVector(_tmpNormal, -overlap * 0.28);
          }

          _tmpRelVel.subVectors(a.velocity, b.velocity);
          const closingSpeed = _tmpRelVel.dot(_tmpNormal);
          const impactSpeed = sweepHit ? Math.max(sweepHit.approachSpeed, -closingSpeed) : -closingSpeed;
          if (closingSpeed < 0 || sweepHit) {
            const restitution = THREE.MathUtils.clamp(0.48 + impactSpeed * 0.045 + overlap * 0.55, 0.52, 1.02);
            const impulse = Math.min(48, ((1 + restitution) * Math.max(0.2, impactSpeed)) / 2 + overlap * 14);
            a.velocity.addScaledVector(_tmpNormal, impulse * 0.5);
            b.velocity.addScaledVector(_tmpNormal, -impulse * 0.5);

            _tmpTangent.set(-_tmpNormal.z, 0, _tmpNormal.x);
            const tangentSpeed = _tmpRelVel.dot(_tmpTangent) * 0.06;
            a.velocity.addScaledVector(_tmpTangent, -tangentSpeed);
            b.velocity.addScaledVector(_tmpTangent, tangentSpeed);
          }
        }
      }
    }
  }

  _getHorizontalSweepHit(previousPosition, currentPosition, centerX, centerZ) {
    if (!previousPosition || !currentPosition) return null;
    const vx = currentPosition.x - previousPosition.x;
    const vz = currentPosition.z - previousPosition.z;
    const lenSq = vx * vx + vz * vz;
    if (lenSq < 1e-6) return null;
    const px = previousPosition.x - centerX;
    const pz = previousPosition.z - centerZ;
    const t = THREE.MathUtils.clamp(-(px * vx + pz * vz) / lenSq, 0, 1);
    const closestX = previousPosition.x + vx * t;
    const closestZ = previousPosition.z + vz * t;
    const dx = closestX - centerX;
    const dz = closestZ - centerZ;
    return { dx, dz, distSq: dx * dx + dz * dz, t };
  }

  _getSweepCollision(a, b, minDist) {
    if (!a.previousPosition || !b.previousPosition) return null;
    _tmpSweep.subVectors(a.previousPosition, b.previousPosition);
    _tmpSweepVel.subVectors(a.position, a.previousPosition);
    _tmpSweepVel.sub(_tmpV.subVectors(b.position, b.previousPosition));
    const lenSq = _tmpSweepVel.lengthSq();
    if (lenSq < 1e-6) return null;
    const t = THREE.MathUtils.clamp(-_tmpSweep.dot(_tmpSweepVel) / lenSq, 0, 1);
    _tmpSweepClosest.copy(_tmpSweep).addScaledVector(_tmpSweepVel, t);
    const distSq = _tmpSweepClosest.lengthSq();
    if (distSq >= minDist * minDist) return null;
    let dist = Math.sqrt(Math.max(distSq, 1e-6));
    let normal = _tmpSweepClosest.multiplyScalar(1 / dist);
    if (distSq < 1e-6) {
      normal = _tmpNormal.subVectors(a.previousPosition, b.previousPosition);
      if (normal.lengthSq() < 1e-6) {
        normal.copy(_tmpSweepVel).normalize().negate();
      } else {
        normal.normalize();
      }
      dist = 0;
    }
    return {
      normal,
      penetration: minDist - dist,
      approachSpeed: Math.sqrt(lenSq),
    };
  }

  _getHorizontalCollisionRadius(entity) {
    return entity.getStaticCollisionRadius?.() ?? entity.staticCollisionRadius ?? entity.radius;
  }

  _getGenericObstacleHit(entity, obstacle, horizontalRadius) {
    if (!obstacle?.position || !obstacle?.userData) return null;

    const peakY = Math.max(entity.position.y, entity.previousPosition?.y ?? entity.position.y);
    const bodyCollisionRadius = horizontalRadius;
    const wingCollisionRadius = Math.max(horizontalRadius, (entity.radius ?? horizontalRadius) * 2.35);
    const isGlassTree = obstacle.userData?.groundDecor === 'glass-tree';
    let bestHit = null;
    const rotationY = obstacle.rotation?.y ?? 0;
    const cosY = Math.cos(rotationY);
    const sinY = Math.sin(rotationY);
    const obstacleBaseY = obstacle.position.y ?? 0;

    const considerHit = (centerX, centerZ, radius, top, bottom = null, wingAvoidance = 1) => {
      if (!Number.isFinite(radius) || radius <= 0) return;
      if (peakY > top + entity.radius * 0.35) return;
      const bodyMinDist = bodyCollisionRadius + radius;
      const wingMinDist = Math.max(bodyMinDist, wingCollisionRadius * wingAvoidance + radius);
      const dx = entity.position.x - centerX;
      const dz = entity.position.z - centerZ;
      const distSq = dx * dx + dz * dz;
      const sweepHit = this._getHorizontalSweepHit(entity.previousPosition, entity.position, centerX, centerZ);
      const useWingShell = isGlassTree && bottom != null;
      const detectMinDist = useWingShell ? wingMinDist : bodyMinDist;
      const hitsNow = distSq < detectMinDist * detectMinDist;
      const hitsSweep = !!(sweepHit && sweepHit.distSq < detectMinDist * detectMinDist);
      if (!hitsNow && !hitsSweep) return;
      const shellOnlyContact = useWingShell && distSq >= bodyMinDist * bodyMinDist;
      const actualMinDist = shellOnlyContact ? wingMinDist : bodyMinDist;

      // Bottom surface hit: entity is below the crown bottom and moving upward
      const isBottomHit = bottom != null
        && hitsNow
        && entity.position.y < obstacleBaseY + bottom
        && (entity.velocity?.y ?? 0) > 0.1;

      const candidate = hitsNow
        ? { dx, dz, distSq, minDist: actualMinDist, isBottomHit, shellOnlyContact }
        : { dx: sweepHit.dx, dz: sweepHit.dz, distSq: sweepHit.distSq, minDist: actualMinDist, isBottomHit: false, shellOnlyContact };
      if (!bestHit || candidate.distSq < bestHit.distSq) {
        bestHit = candidate;
      }
    };

    const baseRadius = obstacle.userData.radius || 1.0;
    const top = obstacleBaseY + (obstacle.userData.collisionTop ?? obstacle.userData.top ?? Infinity);
    considerHit(obstacle.position.x, obstacle.position.z, baseRadius, top, null);

    for (const node of obstacle.userData.collisionNodes ?? []) {
      const offsetX = node.offsetX ?? 0;
      const offsetZ = node.offsetZ ?? 0;
      const nodeX = obstacle.position.x + offsetX * cosY - offsetZ * sinY;
      const nodeZ = obstacle.position.z + offsetX * sinY + offsetZ * cosY;
      considerHit(
        nodeX,
        nodeZ,
        node.radius ?? baseRadius,
        obstacleBaseY + (node.top ?? (obstacle.userData.collisionTop ?? obstacle.userData.top ?? Infinity)),
        node.bottom ?? null,
        Number.isFinite(node.wingAvoidance) ? Math.max(1, node.wingAvoidance) : 1,
      );
    }

    return bestHit;
  }

  _markStaticContact(entity) {
    entity._lastStaticCollisionTime = performance.now();
  }

  raycast(origin, direction, entities, maxDist) {
    let closest = null;
    let closestDist = maxDist;

    for (const e of entities) {
      if (e.isDead) continue;
      // sphere intersection
      _tmpV.subVectors(e.position, origin);
      const tca = _tmpV.dot(direction);
      if (tca < 0) continue;
      const d2 = _tmpV.lengthSq() - tca * tca;
      const r2 = e.radius * e.radius;
      if (d2 > r2) continue;
      const thc = Math.sqrt(r2 - d2);
      const t = tca - thc;
      if (t > 0 && t < closestDist) {
        closestDist = t;
        closest = { entity: e, distance: t, point: origin.clone().add(direction.clone().multiplyScalar(t)) };
      }
    }
    return closest;
  }
}
