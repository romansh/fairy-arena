/**
 * CloudCatchShape — the cloud catches what touches it as it is drawn.
 *
 * The cloud is drawn as clusters of puffs (stretched spheres, ProceduralModels CLOUD_HEAD_PUFFS /
 * CLOUD_SEGMENT_PUFFS): the head is wide and flat, its side, front and back puffs reach about
 * 3.4 m from its centre, the top 2.4 m and the underside only 1.8 m; a tail segment is a smaller
 * cluster. The catch used round zones around those centres instead, so a fairy could fly half
 * into a side puff of the head unharmed, while one hanging under the head was caught before it
 * touched it.
 *
 * Here the distance is measured to the puffs themselves, from the fairy's body: the skirt and
 * the head spheres of FAIRY_VISUAL_SPHERES (the thin wings do not count). The cloud catches when
 * that body comes within the catch reach of the drawn surface (CloudMonster: a negative reach
 * lets the body sink that far into the puffs first).
 */
import { CLOUD_HEAD_PUFFS, CLOUD_SEGMENT_PUFFS } from '../utils/ProceduralModels.js';

export { CLOUD_HEAD_PUFFS, CLOUD_SEGMENT_PUFFS };

/** Indices in FAIRY_VISUAL_SPHERES of the body: the skirt with the petals and the head with the hair. */
export const FAIRY_BODY_SPHERE_INDICES = Object.freeze([0, 1]);

/** Farthest reach of a puff cluster from its centre, in the mesh's own space. */
export function getPuffClusterBound(puffs) {
  let bound = 0;
  for (const { position, scale } of puffs) {
    bound = Math.max(bound, Math.hypot(position[0], position[1], position[2]) + Math.max(scale[0], scale[1], scale[2]));
  }
  return bound;
}

// One puff packed for the distance loop: centre, 1 / radii, 1 / radii squared, smallest and
// largest radius.
const PUFF_STRIDE = 11;

/**
 * A puff cluster packed for getPuffClusterDistance (it runs for every fairy near the cloud every
 * frame): `{ data, count, bound }`.
 */
export function compilePuffCluster(puffs) {
  const data = new Float64Array(puffs.length * PUFF_STRIDE);
  puffs.forEach(({ position, scale }, i) => {
    const o = i * PUFF_STRIDE;
    data[o] = position[0];
    data[o + 1] = position[1];
    data[o + 2] = position[2];
    for (let axis = 0; axis < 3; axis++) {
      data[o + 3 + axis] = 1 / scale[axis];
      data[o + 6 + axis] = 1 / (scale[axis] * scale[axis]);
    }
    data[o + 9] = Math.min(scale[0], scale[1], scale[2]);
    data[o + 10] = Math.max(scale[0], scale[1], scale[2]);
  });
  return Object.freeze({ data, count: puffs.length, bound: getPuffClusterBound(puffs) });
}

export const CLOUD_HEAD_SHAPE = compilePuffCluster(CLOUD_HEAD_PUFFS);
export const CLOUD_SEGMENT_SHAPE = compilePuffCluster(CLOUD_SEGMENT_PUFFS);
export const CLOUD_HEAD_BOUND = CLOUD_HEAD_SHAPE.bound;
export const CLOUD_SEGMENT_BOUND = CLOUD_SEGMENT_SHAPE.bound;

/**
 * Signed distance in metres from the world point (x, y, z) to the surface of a puff cluster
 * (compilePuffCluster) drawn at `center`, turned by `yaw` about the vertical (the mesh's
 * rotation.y) and scaled by `scale`; negative inside a puff.
 *
 * Each puff is a unit sphere stretched by its radii; its distance is the usual ellipsoid
 * approximation k0 (k0 - 1) / k1: exact on the surface and along the axes, within a few per cent
 * nearby, which is all a catch test needs. A puff whose largest radius cannot bring it closer than
 * the best so far is skipped.
 */
export function getPuffClusterDistance(shape, center, yaw, scale, x, y, z) {
  const dx = x - center.x;
  const dy = y - center.y;
  const dz = z - center.z;
  // Into the mesh's space: undo the yaw (three.js rotation.y turns +z towards +x), then the scale.
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const lx = (dx * cos - dz * sin) / scale;
  const ly = dy / scale;
  const lz = (dx * sin + dz * cos) / scale;
  const { data, count } = shape;
  let best = Infinity;
  for (let i = 0, o = 0; i < count; i++, o += PUFF_STRIDE) {
    const qx = lx - data[o];
    const qy = ly - data[o + 1];
    const qz = lz - data[o + 2];
    const lengthSq = qx * qx + qy * qy + qz * qz;
    const maxRadius = data[o + 10];
    // Nothing in this puff is nearer than |q| - its largest radius.
    if (best < Infinity && lengthSq > (best + maxRadius) * (best + maxRadius) && best + maxRadius > 0) continue;
    const ax = qx * data[o + 3];
    const ay = qy * data[o + 4];
    const az = qz * data[o + 5];
    const bx = qx * data[o + 6];
    const by = qy * data[o + 7];
    const bz = qz * data[o + 8];
    const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
    let d = -data[o + 9];
    if (k1 >= 1e-9) {
      const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
      d = (k0 * (k0 - 1)) / k1;
    }
    if (d < best) best = d;
  }
  return best * scale;
}
