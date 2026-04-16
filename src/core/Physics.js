import * as THREE from 'three';
import { GRAVITY, AIR_RESISTANCE, MAX_SPEED, ARENA_RADIUS, ARENA_HEIGHT, BOUNCE_FACTOR, FAIRY_FLOOR_HEIGHT } from '../constants.js';

const _tmpV = new THREE.Vector3();
const _tmpNormal = new THREE.Vector3();
const _tmpRelVel = new THREE.Vector3();

const ARENA_WALL_MARGIN = 1.55;
const DOME_CENTER_Y = 10;
const DOME_INNER_RADIUS = ARENA_RADIUS - 1.8;
const CYLINDER_TOP_Y = 9.2;

export function getArenaFloorY(entityRadius) {
  return Math.max(entityRadius + 0.22, FAIRY_FLOOR_HEIGHT);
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
              e.position.x += (dx / dist) * overlap;
              e.position.z += (dz / dist) * overlap;
            } else {
              e.position.x += minDist;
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
            e.position.x += (dx / dist) * overlap;
            e.position.z += (dz / dist) * overlap;
          }
        }
      }
      
      // Enforce bounds after all static collision resolutions
      this.enforceBounds(e);
    }
  }

  applyGravity(entity, dt) {
    entity.velocity.y += GRAVITY * dt;
  }

  applyAirResistance(entity, dt) {
    entity.velocity.multiplyScalar(Math.pow(1 - AIR_RESISTANCE, dt * 60));
  }

  clampSpeed(entity) {
    const limit = entity.knockbackTimer > 0 ? MAX_SPEED * 2.5 : MAX_SPEED;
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
      entity.velocity.y = -Math.abs(entity.velocity.y) * BOUNCE_FACTOR;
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
        entity.velocity.addScaledVector(normal, -dot * (1 + BOUNCE_FACTOR));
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
