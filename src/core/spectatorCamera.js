/**
 * Keep-out maths of the spectator camera (title screen demo battle, respawn and victory views).
 *
 * The camera orbits the fairies. Nothing may fill the screen: a tree crown, the cloud or a
 * fairy that the lens gets close to turns into a bright blob behind the title text. So the
 * camera is pushed out of
 *  - a vertical "capsule" around every tree-like obstacle (a cylinder with a rounded top: convex,
 *    so the push is continuous and the camera slides around it instead of snapping), and
 *  - a sphere around the cloud and around every fairy.
 *
 * Pure functions on THREE-style vectors ({ x, y, z }); nothing here touches the scene.
 */

// The crown orbs of a glass tree reach this much further out than the collision radius.
export const CROWN_REACH = 1.3;
// Metres between the visible crown surface and the camera.
export const TREE_CLEARANCE = 6;
// Metres between a fairy / the cloud surface and the camera.
export const FAIRY_CLEARANCE = 3;
export const CLOUD_CLEARANCE = 3.6;
// Obstacles wider than this are walls and shells, not something the camera orbits around.
const MAX_OBSTACLE_RADIUS = 20;

const EPS = 1e-6;

/**
 * Capsules ({ x, z, radius, top }) around the static obstacles of the arena. Only obstacles
 * with a collision radius and height count (glass trees, placed decor); shells are skipped.
 */
export function buildKeepOutCapsules(obstacles, out = []) {
  out.length = 0;
  for (const obstacle of obstacles ?? []) {
    const radius = Number(obstacle?.userData?.radius);
    const height = Number(obstacle?.userData?.collisionTop);
    if (!obstacle?.position || !Number.isFinite(radius) || radius <= 0 || radius > MAX_OBSTACLE_RADIUS) continue;
    if (!Number.isFinite(height) || height <= 0) continue;
    out.push({
      x: obstacle.position.x,
      z: obstacle.position.z,
      radius: radius * CROWN_REACH + TREE_CLEARANCE,
      top: obstacle.position.y + height + TREE_CLEARANCE,
    });
  }
  return out;
}

/**
 * Moves `point` out of a capsule (vertical axis through cap.x / cap.z, from the floor up to a
 * rounded top at cap.top). `maxY` is the ceiling the point may not exceed: under a low ceiling
 * the point is pushed sideways instead of up. Returns true when the point moved.
 */
export function pushOutOfCapsule(point, cap, maxY = Infinity) {
  const dx = point.x - cap.x;
  const dz = point.z - cap.z;
  const segTop = Math.max(0, cap.top - cap.radius);
  const dy = Math.max(0, point.y - segTop);
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= cap.radius) return false;

  let nx;
  let ny;
  let nz;
  if (dist > EPS) {
    nx = dx / dist;
    ny = dy / dist;
    nz = dz / dist;
  } else {
    // Exactly on the axis: leave sideways below the rounded top, upwards above it.
    const below = point.y <= segTop;
    nx = below ? 1 : 0;
    ny = below ? 0 : 1;
    nz = 0;
  }
  const targetY = Math.min(point.y, segTop) + ny * cap.radius;
  if (targetY <= maxY) {
    point.x = cap.x + nx * cap.radius;
    point.y = targetY;
    point.z = cap.z + nz * cap.radius;
    return true;
  }

  // Not enough room above: stay at the ceiling and leave the capsule sideways.
  point.y = maxY;
  const rise = Math.max(0, maxY - segTop);
  const reach = Math.sqrt(Math.max(0, cap.radius * cap.radius - rise * rise));
  const flat = Math.hypot(dx, dz);
  if (flat >= reach) return true;
  if (flat > EPS) {
    point.x = cap.x + (dx / flat) * reach;
    point.z = cap.z + (dz / flat) * reach;
  } else {
    point.x = cap.x + reach;
    point.z = cap.z;
  }
  return true;
}

/** Moves `point` to the surface of the sphere when it is inside. Returns true when it moved. */
export function pushOutOfSphere(point, center, radius) {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const dz = point.z - center.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq >= radius * radius) return false;
  const dist = Math.sqrt(distSq);
  if (dist > EPS) {
    const scale = radius / dist;
    point.x = center.x + dx * scale;
    point.y = center.y + dy * scale;
    point.z = center.z + dz * scale;
  } else {
    point.x = center.x;
    point.y = center.y + radius;
    point.z = center.z;
  }
  return true;
}

/** Is the point inside the capsule? */
export function isInsideCapsule(point, cap) {
  const dx = point.x - cap.x;
  const dz = point.z - cap.z;
  const dy = Math.max(0, point.y - Math.max(0, cap.top - cap.radius));
  return Math.hypot(dx, dy, dz) < cap.radius - 1e-4;
}

/**
 * Pushes the camera position clear of every keep-out: capsules first (static; a few passes, then
 * a lift over the top so two overlapping crowns cannot trap it), then the cloud and the fairies. `entities` are
 * anything with a `position`; dead and inactive ones are ignored. Returns true when it moved.
 */
export function resolveSpectatorClearance(position, {
  capsules = [],
  cloud = null,
  entities = null,
  maxY = Infinity,
  fairyClearance = FAIRY_CLEARANCE,
  cloudClearance = CLOUD_CLEARANCE,
} = {}) {
  let moved = false;
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const cap of capsules) {
      if (pushOutOfCapsule(position, cap, maxY)) changed = true;
    }
    if (!changed) break;
    moved = true;
  }
  // Two crowns that overlap can pass a point back and forth: go over them instead.
  let lift = -Infinity;
  for (const cap of capsules) {
    if (isInsideCapsule(position, cap)) lift = Math.max(lift, cap.top);
  }
  if (lift > position.y) position.y = Math.min(lift, maxY);

  if (cloud?.position && (typeof cloud.isActive !== 'function' || cloud.isActive())) {
    const radius = Math.max(1.4, Number(cloud.radius) || 1.8) * 1.2 + cloudClearance;
    if (pushOutOfSphere(position, cloud.position, radius)) moved = true;
  }

  if (entities) {
    for (const entity of entities) {
      if (!entity?.position || entity.isDead || entity.gameState === 'inactive') continue;
      if (pushOutOfSphere(position, entity.position, fairyClearance)) moved = true;
    }
  }
  return moved;
}
