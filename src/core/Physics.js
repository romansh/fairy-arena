import * as THREE from 'three';
import { GRAVITY, AIR_RESISTANCE, MAX_SPEED, ARENA_RADIUS, ARENA_HEIGHT, BOUNCE_FACTOR } from '../constants.js';

const _tmpV = new THREE.Vector3();
const _tmpNormal = new THREE.Vector3();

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
    const speed = entity.velocity.length();
    if (speed > MAX_SPEED) {
      entity.velocity.multiplyScalar(MAX_SPEED / speed);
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
    const MIN_Y = entity.radius + 0.22;
    if (entity.position.y < MIN_Y) {
      entity.position.y = MIN_Y;
      entity.velocity.y = Math.max(0, entity.velocity.y) * 0.12;
    }

    // ceiling
    if (entity.position.y > ARENA_HEIGHT) {
      entity.position.y = ARENA_HEIGHT;
      entity.velocity.y = -Math.abs(entity.velocity.y) * BOUNCE_FACTOR;
    }

    // arena cylinder boundary
    const distFromCenter = Math.sqrt(entity.position.x * entity.position.x + entity.position.z * entity.position.z);
    if (distFromCenter > ARENA_RADIUS - 1.5) {
      const pushBack = (ARENA_RADIUS - 1.5) / distFromCenter;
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
        const minDist = a.radius + b.radius;
        if (d < minDist) {
          collisions.push({ a, b, overlap: minDist - d });
          // push apart
          _tmpV.subVectors(a.position, b.position).normalize().multiplyScalar((minDist - d) * 0.5);
          a.position.add(_tmpV);
          b.position.sub(_tmpV);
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
