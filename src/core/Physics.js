import * as THREE from 'three';
import { GRAVITY, AIR_RESISTANCE, MAX_SPEED, ARENA_RADIUS, ARENA_HEIGHT, BOUNCE_FACTOR, ARENA_GROUND_Y } from '../constants.js';

const _tmpV = new THREE.Vector3();
const _tmpNormal = new THREE.Vector3();
const _tmpRelVel = new THREE.Vector3();
const _tmpTangent = new THREE.Vector3();

const ARENA_WALL_MARGIN = 1.55;
const DOME_CENTER_Y = 10;
const DOME_INNER_RADIUS = ARENA_RADIUS - 1.8;
const CYLINDER_TOP_Y = 9.2;

export function getArenaFloorY(entityRadius) {
  return entityRadius + ARENA_GROUND_Y;
}

export function getArenaMaxRadiusAtHeight(y, entityRadius = 0) {
  const clearance = ARENA_WALL_MARGIN + entityRadius;
  if (y <= CYLINDER_TOP_Y) {
    return Math.max(0, ARENA_RADIUS - clearance);
  }

  const verticalOffset = Math.max(0, y - DOME_CENTER_Y);
  const roofRadius = Math.sqrt(Math.max(0, DOME_INNER_RADIUS * DOME_INNER_RADIUS - verticalOffset * verticalOffset));
  return Math.max(0, roofRadius - entityRadius - 0.2);
}

export class Physics {
  update(entities, dt) {
    for (const e of entities) {
      if (e.isDead) continue;
      this.applyGravity(e, dt);
      this.applyAirResistance(e, dt);
      this.clampSpeed(e);
      e.position.add(_tmpV.copy(e.velocity).multiplyScalar(dt));
    }
  }

  handleStaticCollisions(entities, greenhouse) {
    if (!greenhouse) return;
    
    // Trees (grass patches)
    const obstacles = greenhouse.group.children.filter(c => c.userData.isObstacle);
    const fans = greenhouse.wind?.fans ?? [];
    
    // Flowers
    const flowers = greenhouse.flowers ? greenhouse.flowers.getFlowers() : [];
    
    for (const e of entities) {
      if (e.isDead) continue;
      
      // Flowers: block stems and broad leaf/flower heads so entities don't pass through them.
      for (const f of flowers) {
        if (!f.mesh) continue;
        const dx = e.position.x - f.mesh.position.x;
        const dz = e.position.z - f.mesh.position.z;
        const distSq = dx * dx + dz * dz;
        const canopyHeight = f.collisionTop ?? (f.height + 0.5);
        const trunkRadius = f.collisionBaseRadius ?? 0.5;
        const canopyRadius = f.collisionRadius ?? trunkRadius;
        const collisionRadius = e.position.y < canopyHeight * 0.58 ? trunkRadius : canopyRadius;
        const minDist = e.radius + collisionRadius;
        
        if (e.position.y < canopyHeight + e.radius * 0.2 && distSq < minDist * minDist) {
          // If we're coming down from above, land on the canopy instead of sliding through
          if (e.position.y > canopyHeight - e.radius && e.velocity.y < 0 && distSq < canopyRadius * canopyRadius * 0.64) {
            e.position.y = canopyHeight + e.radius * 0.2;
            e.velocity.y = Math.max(0, e.velocity.y) * BOUNCE_FACTOR;
          } else {
            // Push away horizontally
            const dist = Math.sqrt(distSq);
            if (dist > 0) {
              const overlap = minDist - dist;
              const nx = dx / dist;
              const nz = dz / dist;
              e.position.x += nx * (overlap + 0.02);
              e.position.z += nz * (overlap + 0.02);
              this._slideAlongHorizontalObstacle(e, nx, nz, e.knockbackTimer > 0 ? 1.02 : 0.96, e.knockbackTimer > 0 ? 0.88 : 0.08, e.knockbackTimer > 0 ? 0.28 : 0.08);
            } else {
              e.position.x += minDist;
              this._slideAlongHorizontalObstacle(e, 1, 0, e.knockbackTimer > 0 ? 1.02 : 0.96, e.knockbackTimer > 0 ? 0.88 : 0.08, e.knockbackTimer > 0 ? 0.28 : 0.08);
            }
          }
        }
      }
      
      // Other obstacles (trees)
      for (const p of obstacles) {
        const dx = e.position.x - p.position.x;
        const dz = e.position.z - p.position.z;
        const distSq = dx * dx + dz * dz;
        const trunkRadius = p.userData.radius || 1.0;
        const minDist = e.radius + trunkRadius;
        
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          if (dist > 0) {
            const overlap = minDist - dist;
            const nx = dx / dist;
            const nz = dz / dist;
            e.position.x += nx * (overlap + 0.02);
            e.position.z += nz * (overlap + 0.02);
            this._slideAlongHorizontalObstacle(e, nx, nz, e.knockbackTimer > 0 ? 1.02 : 0.98, e.knockbackTimer > 0 ? 0.92 : 0.1, e.knockbackTimer > 0 ? 0.3 : 0.1);
          } else {
            e.position.x += minDist;
            this._slideAlongHorizontalObstacle(e, 1, 0, e.knockbackTimer > 0 ? 1.02 : 0.98, e.knockbackTimer > 0 ? 0.92 : 0.1, e.knockbackTimer > 0 ? 0.3 : 0.1);
          }
        }
      }

      for (const fan of fans) {
        const dx = e.position.x - fan.position.x;
        const dz = e.position.z - fan.position.z;
        const distSq = dx * dx + dz * dz;
        const minDist = e.radius + (fan.collisionRadius ?? 2.45);
        const verticalBand = fan.isFloor
          ? e.position.y < fan.position.y + (fan.collisionHeight ?? 1.35)
          : Math.abs(e.position.y - fan.position.y) < (fan.collisionHeight ?? 1.35);

        if (!verticalBand || distSq >= minDist * minDist) continue;

        const dist = Math.sqrt(distSq);
        const nx = dist > 0.0001 ? dx / dist : 1;
        const nz = dist > 0.0001 ? dz / dist : 0;
        const overlap = minDist - Math.max(dist, 0.0001);
        e.position.x += nx * (overlap + 0.03);
        e.position.z += nz * (overlap + 0.03);
        this._slideAlongHorizontalObstacle(e, nx, nz, 1.04, 0.94, fan.isFloor ? 0.42 : 0.2);

        if (fan.isFloor) {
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
          const outwardBoost = 2.4 + overlap * 2.6;
          const tangentBoost = 1.8 + overlap * 1.4;
          e.velocity.x += nx * outwardBoost + tangentX * tangentBoost * tangentSign;
          e.velocity.z += nz * outwardBoost + tangentZ * tangentBoost * tangentSign;
          e.velocity.y = Math.max(e.velocity.y, 2.8 + overlap * 2.2);
        } else {
          const tangentX = -nz;
          const tangentZ = nx;
          const lateral = 1.6 + Math.abs(e.position.y - fan.position.y) * 0.8;
          e.velocity.x += tangentX * lateral;
          e.velocity.z += tangentZ * lateral;
          e.velocity.y = Math.min(e.velocity.y, -1.8);
        }
      }
      
      // Enforce bounds after all static collision resolutions
      this.enforceBounds(e);
    }
  }

  _slideAlongHorizontalObstacle(entity, normalX, normalZ, tangentRetention = 0.94, bounceRetention = 0.2, lift = 0.06) {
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
    entity.velocity.y = Math.max(entity.velocity.y, Math.abs(inwardSpeed) * lift);
  }

  applyGravity(entity, dt) {
    entity.velocity.y += GRAVITY * dt;
  }

  applyAirResistance(entity, dt) {
    entity.velocity.multiplyScalar(Math.pow(1 - AIR_RESISTANCE, dt * 60));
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
  }

  enforceBounds(entity) {
    // ground
    const MIN_Y = getArenaFloorY(entity.radius);
    if (entity.position.y < MIN_Y) {
      entity.position.y = MIN_Y;
      entity.velocity.y = 0;
    }

    // ceiling
    if (entity.position.y > ARENA_HEIGHT) {
      entity.position.y = ARENA_HEIGHT;
      entity.velocity.y = -Math.abs(entity.velocity.y) * (entity.knockbackTimer > 0 ? 0.92 : BOUNCE_FACTOR);
    }

    // greenhouse boundary: cylindrical lower wall plus narrowing dome roof
    const distFromCenter = Math.sqrt(entity.position.x * entity.position.x + entity.position.z * entity.position.z);
    const maxRadius = getArenaMaxRadiusAtHeight(entity.position.y, entity.radius);
    if (distFromCenter > maxRadius && distFromCenter > 0) {
      const pushBack = maxRadius / distFromCenter;
      entity.position.x *= pushBack;
      entity.position.z *= pushBack;

      // reflect velocity inward
      const normal = _tmpNormal.set(entity.position.x, 0, entity.position.z).normalize();
      const dot = entity.velocity.dot(normal);
      if (dot > 0) {
        entity.velocity.addScaledVector(normal, -dot * (entity.knockbackTimer > 0 ? 1.96 : 1.38));
        const tangentX = -normal.z;
        const tangentZ = normal.x;
        const tangentSpeed = entity.velocity.x * tangentX + entity.velocity.z * tangentZ;
        const tangentRetention = entity.knockbackTimer > 0 ? 1.01 : 0.96;
        const reflectedNormal = entity.velocity.dot(normal);
        entity.velocity.x = normal.x * reflectedNormal + tangentX * tangentSpeed * tangentRetention;
        entity.velocity.z = normal.z * reflectedNormal + tangentZ * tangentSpeed * tangentRetention;
        entity.velocity.y = Math.max(entity.velocity.y, Math.abs(dot) * (entity.knockbackTimer > 0 ? 0.32 : 0.1));
      }
    }
  }

  checkEntityCollisions(entities) {
    const collisions = [];
    for (let i = 0; i < entities.length; i++) {
      for (let j = i + 1; j < entities.length; j++) {
        const a = entities[i], b = entities[j];
        if (a.isDead || b.isDead) continue;
        const d = a.position.distanceTo(b.position);
        const minDist = (a.radius + b.radius) * 1.8; // enlarged collision radius so fairies can't clip through
        if (d < minDist) {
          collisions.push({ a, b, overlap: minDist - d });
          const overlap = minDist - d;
          if (d > 0.0001) {
            _tmpNormal.subVectors(a.position, b.position).multiplyScalar(1 / d);
          } else {
            _tmpNormal.set(1, 0, 0);
          }

          // Strong position correction — push apart fully
          a.position.addScaledVector(_tmpNormal, overlap * 0.55);
          b.position.addScaledVector(_tmpNormal, -overlap * 0.55);

          _tmpRelVel.subVectors(a.velocity, b.velocity);
          const closingSpeed = _tmpRelVel.dot(_tmpNormal);
          if (closingSpeed < 0) {
            const impulse = Math.min(12, -closingSpeed * 0.6 + overlap * 12);
            a.velocity.addScaledVector(_tmpNormal, impulse * 0.5);
            b.velocity.addScaledVector(_tmpNormal, -impulse * 0.5);
          }
        }
      }
    }
    return collisions;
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
