/**
 * VisualClearance — keeps what the player sees of a fairy (its body and both wings) out of the
 * balloons of a glass tree's crown and out of the fans, not just its collision point.
 *
 * A fairy is drawn mostly above its collision point and much wider than it: the wings reach 1.7
 * up and 0.8 to the side. The obstacles' own collision only keeps that point away, so:
 * - a glass tree collides as cylinders around its trunk axis (Physics._getGenericObstacleHit),
 *   while the balloons of its crown are scattered around that axis at random and stick out of
 *   them (the lowest are the widest and hang below the crown cylinder); a fairy could rest
 *   against the cylinders with a wing, or half its body, inside a balloon;
 * - a ceiling fan only collides within a band around its own height, so a fairy just below it
 *   put its head and wings through the fan from underneath.
 * These passes run after the obstacles' collision and push the fairy out of whatever its drawn
 * shape still overlaps; they only ever add clearance, never let a fairy closer than before.
 */
import * as THREE from 'three';
import { getMeshPose } from '../entities/Entity.js';

// The drawn fairy as six spheres in the mesh's own space (origin = the mesh origin, which sits
// groundOffsetY above the collision point; +z = facing): the skirt with the petals, the head
// with the hair, and the lower and upper half of each wing. Fitted to public/models/fairy.glb
// over the whole wing beat; tests/visual-clearance.test.js checks that they still enclose it.
export const FAIRY_VISUAL_SPHERES = Object.freeze([
  Object.freeze({ x: 0, y: -0.02, z: 0.1, r: 0.72 }),
  Object.freeze({ x: 0.06, y: 0.69, z: 0.05, r: 0.47 }),
  Object.freeze({ x: 0.39, y: 0.42, z: -0.05, r: 0.5 }),
  Object.freeze({ x: 0.36, y: 0.9, z: 0, r: 0.6 }),
  Object.freeze({ x: -0.39, y: 0.42, z: -0.05, r: 0.5 }),
  Object.freeze({ x: -0.36, y: 0.9, z: 0.01, r: 0.6 }),
]);

// The whole drawn fairy, wings included, as one sphere in the same space (the smallest sphere
// around public/models/fairy.glb over the whole wing beat). The cloud catches a fairy by it
// (Fairy.getCloudCapturePoint / getCloudCaptureRadius): when what the player sees of the fairy
// reaches the cloud's catch zone, not when the point at its skirt does.
export const FAIRY_VISUAL_BOUNDS = Object.freeze({ x: 0, y: 0.52, z: 0, r: 0.96 });

// Spheres farther than this from a crown cannot reach it (largest sphere offset + radius).
const ENVELOPE_REACH = 1.6;
const MAX_PASSES = 4;
const SKIN = 0.01;

const _rotation = new THREE.Matrix4();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _local = new THREE.Vector3();
const _spheres = FAIRY_VISUAL_SPHERES.map(() => ({ x: 0, y: 0, z: 0, r: 0 }));
const _normal = new THREE.Vector3();

/**
 * The fairy's drawn shape as world-space spheres, posed as its mesh will be drawn this frame:
 * facing its yaw, leaning into its current velocity (Entity.syncMesh), at the mesh's scale.
 * @returns {{ x: number, y: number, z: number, r: number }[]} reused between calls
 */
export function getFairyVisualSpheres(entity, out = _spheres) {
  const scale = poseOf(entity);
  const originY = entity.position.y + (entity.mesh?.userData?.groundOffsetY ?? 0);
  for (let i = 0; i < FAIRY_VISUAL_SPHERES.length; i++) {
    const sphere = FAIRY_VISUAL_SPHERES[i];
    _local.set(sphere.x * scale, sphere.y * scale, sphere.z * scale).applyMatrix4(_rotation);
    const target = out[i] ?? (out[i] = { x: 0, y: 0, z: 0, r: 0 });
    target.x = entity.position.x + _local.x;
    target.y = originY + _local.y;
    target.z = entity.position.z + _local.z;
    target.r = sphere.r * scale;
  }
  out.length = FAIRY_VISUAL_SPHERES.length;
  return out;
}

/**
 * Centre of the whole drawn fairy (FAIRY_VISUAL_BOUNDS) in world space, posed like
 * getFairyVisualSpheres; its radius is FAIRY_VISUAL_BOUNDS.r times the mesh's scale.
 * @param {THREE.Vector3} out
 * @returns {THREE.Vector3} out
 */
export function getFairyVisualCenter(entity, out) {
  const scale = poseOf(entity);
  _local.set(FAIRY_VISUAL_BOUNDS.x * scale, FAIRY_VISUAL_BOUNDS.y * scale, FAIRY_VISUAL_BOUNDS.z * scale).applyMatrix4(_rotation);
  return out.set(
    entity.position.x + _local.x,
    entity.position.y + (entity.mesh?.userData?.groundOffsetY ?? 0) + _local.y,
    entity.position.z + _local.z,
  );
}

/** The mesh's scale, and _rotation set to how the mesh will be turned this frame (Entity.syncMesh). */
function poseOf(entity) {
  if (entity.velocity) getMeshPose(entity.facingYaw ?? 0, entity.velocity, _euler);
  else _euler.set(0, entity.facingYaw ?? 0, 0, 'YXZ');
  _rotation.makeRotationFromEuler(_euler);
  const scale = entity.mesh?.scale?.x;
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/**
 * Describes a crown for keepClearOfCrown: every balloon as an upright ellipsoid (world centre,
 * horizontal and vertical radius at its largest breath) plus a bounding cylinder for a quick reject.
 * @param {{ x: number, y: number, z: number, rh: number, rv: number }[]} orbs
 */
export function describeCrown(orbs, centerX, centerZ) {
  let reach = 0;
  let bottom = Infinity;
  let top = -Infinity;
  for (const orb of orbs) {
    reach = Math.max(reach, Math.hypot(orb.x - centerX, orb.z - centerZ) + orb.rh);
    bottom = Math.min(bottom, orb.y - orb.rv);
    top = Math.max(top, orb.y + orb.rv);
  }
  return { orbs, centerX, centerZ, reach, bottom, top };
}

/**
 * Pushes the fairy out of the crown's balloons until no sphere of its drawn shape overlaps one
 * (a few passes: the balloons overlap each other). The velocity loses only the part that points
 * into the balloon, so a fairy flying past slides along the crown.
 * @returns {boolean} whether the fairy was moved
 */
export function keepClearOfCrown(entity, crown) {
  if (!crown?.orbs?.length) return false;
  const reach = crown.reach + ENVELOPE_REACH;
  const dxAxis = entity.position.x - crown.centerX;
  const dzAxis = entity.position.z - crown.centerZ;
  if (dxAxis * dxAxis + dzAxis * dzAxis > reach * reach) return false;
  if (entity.position.y + ENVELOPE_REACH * 1.4 < crown.bottom || entity.position.y - ENVELOPE_REACH > crown.top) return false;

  let moved = false;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const spheres = getFairyVisualSpheres(entity);
    let deepest = 0;
    let push = 0;
    for (const sphere of spheres) {
      for (const orb of crown.orbs) {
        // Squash space vertically so the balloon becomes a sphere of radius rh.
        const k = orb.rh / orb.rv;
        const dx = sphere.x - orb.x;
        const dy = (sphere.y - orb.y) * k;
        const dz = sphere.z - orb.z;
        const reachSq = (orb.rh + sphere.r) * (orb.rh + sphere.r);
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq >= reachSq) continue;
        const dist = Math.sqrt(distSq);
        const depth = orb.rh + sphere.r - dist;
        if (depth <= deepest) continue;
        deepest = depth;
        if (dist > 1e-5) {
          // Out along the ellipsoid's surface normal in world space; a world step along it moves
          // the sphere only (n · (ux, k·uy, uz)) as far in squashed space, so step that much more.
          _normal.set(dx, dy * k, dz).normalize();
          const along = (_normal.x * dx + _normal.y * k * dy + _normal.z * dz) / dist;
          push = depth / Math.max(0.25, along);
        } else {
          _normal.set(dxAxis, 0, dzAxis);
          if (_normal.lengthSq() < 1e-10) _normal.set(1, 0, 0);
          _normal.normalize();
          push = depth;
        }
      }
    }
    if (deepest <= 0) break;
    entity.position.addScaledVector(_normal, push + SKIN);
    const into = entity.velocity.dot(_normal);
    if (into < 0) entity.velocity.addScaledVector(_normal, -into);
    moved = true;
  }
  return moved;
}

/**
 * Pushes the fairy out of a solid upright cylinder (x, z, radius r, from y0 up to y1) until no
 * sphere of its drawn shape overlaps it, the shortest way out: sideways, up or down; or, with
 * exitY = 1 / -1, only straight up / down (for when the side way out is blocked). The velocity
 * loses only the part that points into the solid.
 * @param {{ x: number, z: number, r: number, y0: number, y1: number }} solid
 * @param {0 | 1 | -1} [exitY]
 * @returns {boolean} whether the fairy was moved
 */
export function keepClearOfCylinder(entity, solid, exitY = 0) {
  const dxAxis = entity.position.x - solid.x;
  const dzAxis = entity.position.z - solid.z;
  const reach = solid.r + ENVELOPE_REACH;
  if (dxAxis * dxAxis + dzAxis * dzAxis > reach * reach) return false;
  if (entity.position.y + ENVELOPE_REACH * 1.4 < solid.y0 || entity.position.y - ENVELOPE_REACH > solid.y1) return false;

  if (exitY !== 0) {
    // Straight up (down): far enough that every sphere clears the top (bottom) rim; one step, as
    // a vertical move does not change how far a sphere is from the axis.
    let lift = 0;
    for (const sphere of getFairyVisualSpheres(entity)) {
      const gap = Math.max(0, Math.hypot(sphere.x - solid.x, sphere.z - solid.z) - solid.r);
      if (gap >= sphere.r) continue;
      const over = Math.sqrt(sphere.r * sphere.r - gap * gap);
      const needed = exitY > 0 ? solid.y1 + over - sphere.y : sphere.y - (solid.y0 - over);
      // Only spheres that actually overlap the solid (not ones wholly beyond the far face).
      const overlaps = sphere.y + over > solid.y0 && sphere.y - over < solid.y1;
      if (overlaps && needed > lift) lift = needed;
    }
    if (lift <= 0) return false;
    entity.position.y += exitY * (lift + SKIN);
    if (entity.velocity.y * exitY < 0) entity.velocity.y = 0;
    return true;
  }

  let moved = false;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const spheres = getFairyVisualSpheres(entity);
    let deepest = 0;
    for (const sphere of spheres) {
      const dx = sphere.x - solid.x;
      const dz = sphere.z - solid.z;
      const radial = Math.hypot(dx, dz);
      // Nearest point of the solid to the sphere centre.
      const qr = Math.min(radial, solid.r);
      const qy = Math.min(Math.max(sphere.y, solid.y0), solid.y1);
      const ux = radial > 1e-6 ? dx / radial : (Math.hypot(dxAxis, dzAxis) > 1e-6 ? dxAxis / Math.hypot(dxAxis, dzAxis) : 1);
      const uz = radial > 1e-6 ? dz / radial : (Math.hypot(dxAxis, dzAxis) > 1e-6 ? dzAxis / Math.hypot(dxAxis, dzAxis) : 0);
      const ox = (radial - qr) * ux;
      const oy = sphere.y - qy;
      const oz = (radial - qr) * uz;
      const outside = Math.hypot(ox, oy, oz);
      let depth;
      if (outside > 1e-6) {
        depth = sphere.r - outside;
        if (depth <= deepest) continue;
        _normal.set(ox / outside, oy / outside, oz / outside);
      } else {
        // The centre is inside the solid: leave through the nearest face.
        const side = solid.r - radial;
        const up = solid.y1 - sphere.y;
        const down = sphere.y - solid.y0;
        const exit = Math.min(side, up, down);
        depth = exit + sphere.r;
        if (depth <= deepest) continue;
        if (exit === side) _normal.set(ux, 0, uz);
        else _normal.set(0, exit === up ? 1 : -1, 0);
      }
      deepest = depth;
    }
    if (deepest <= 0) break;
    entity.position.addScaledVector(_normal, deepest + SKIN);
    const into = entity.velocity.dot(_normal);
    if (into < 0) entity.velocity.addScaledVector(_normal, -into);
    moved = true;
  }
  return moved;
}
