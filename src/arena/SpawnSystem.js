import * as THREE from 'three';
import { FAIRY_RADIUS, FAIRY_CLOUD_CAPTURE_RADIUS, PLAYER_SAFE_SPAWN_DISTANCE } from '../constants.js';
import { dist, randRange } from '../utils/math.js';
import { getArenaConfig, getArenaMaxRadiusAtHeight } from '../core/Physics.js';

const SPAWN_PLANT_CLEARANCE = FAIRY_RADIUS * 3.5;
// Score per unit of distance from the cloud (capped) when a danger list is given.
// Large on purpose: the cloud matters more than other fairies for the player spawn.
const DANGER_DISTANCE_WEIGHT = 4;
const DANGER_DISTANCE_SCORE_CAP = 40;

// Spawn heading prediction: how far ahead (s) and how finely the paths are compared.
const HEADING_HORIZON_SEC = 3;
const HEADING_SAMPLE_STEP_SEC = 0.25;
const DEFAULT_HEADING_SPEED = 14;

function planarDist(a, b) {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.hypot(dx, dz);
}

function altitudeGap(a, b) {
  return Math.abs((a?.y ?? 0) - (b?.y ?? 0));
}

function getDangerPosition(node) {
  return node?.position ?? node ?? null;
}

// Smallest 3D distance from a point to any cloud node (head or tail segment).
export function getDangerDistance(point, dangerNodes = []) {
  let best = Infinity;
  for (const node of dangerNodes) {
    const position = getDangerPosition(node);
    if (!position) continue;
    const d = dist(point, position);
    if (d < best) best = d;
  }
  return best;
}

// Yaw (radians, Fairy convention: forward = (sin yaw, cos yaw)) of the arena tangent at
// `spawnPos`, picking the tangent direction whose next few seconds of flight stay farther
// from the cloud. The cloud head is extrapolated along `dangerVelocity`; tail nodes are
// treated as static. The fairy path is a straight line kept inside the arena wall.
export function chooseSpawnHeading(spawnPos, options = {}) {
  const config = options.config ?? getArenaConfig();
  const center = options.center ?? config?.collisionOffset ?? { x: 0, z: 0 };
  const dangerNodes = options.dangerNodes ?? [];
  const dangerVelocity = options.dangerVelocity ?? null;
  const speed = Number.isFinite(options.speed) && options.speed > 0 ? options.speed : DEFAULT_HEADING_SPEED;
  const horizon = Number.isFinite(options.horizon) && options.horizon > 0 ? options.horizon : HEADING_HORIZON_SEC;
  const wallRadius = Number.isFinite(options.wallRadius)
    ? options.wallRadius
    : getArenaMaxRadiusAtHeight(spawnPos.y, FAIRY_CLOUD_CAPTURE_RADIUS, config);

  let radialX = spawnPos.x - (center.x ?? 0);
  let radialZ = spawnPos.z - (center.z ?? 0);
  const radialLength = Math.hypot(radialX, radialZ);
  if (radialLength < 0.0001) {
    radialX = 0;
    radialZ = 1;
  } else {
    radialX /= radialLength;
    radialZ /= radialLength;
  }

  // The two tangents: counter-clockwise first, so ties resolve deterministically.
  const tangents = [
    { x: -radialZ, z: radialX },
    { x: radialZ, z: -radialX },
  ];

  const centerX = center.x ?? 0;
  const centerZ = center.z ?? 0;
  let best = tangents[0];
  let bestClearance = -Infinity;
  for (const tangent of tangents) {
    let clearance = Infinity;
    for (let t = 0; t <= horizon + 1e-6; t += HEADING_SAMPLE_STEP_SEC) {
      let px = spawnPos.x + tangent.x * speed * t;
      let pz = spawnPos.z + tangent.z * speed * t;
      const lx = px - centerX;
      const lz = pz - centerZ;
      const radius = Math.hypot(lx, lz);
      if (wallRadius > 0 && radius > wallRadius) {
        px = centerX + (lx / radius) * wallRadius;
        pz = centerZ + (lz / radius) * wallRadius;
      }
      for (let i = 0; i < dangerNodes.length; i++) {
        const nodePosition = getDangerPosition(dangerNodes[i]);
        if (!nodePosition) continue;
        // Only the head moves on its own; the tail follows it.
        const drift = i === 0 && dangerVelocity ? t : 0;
        const nx = nodePosition.x + (dangerVelocity?.x ?? 0) * drift;
        const ny = nodePosition.y + (dangerVelocity?.y ?? 0) * drift;
        const nz = nodePosition.z + (dangerVelocity?.z ?? 0) * drift;
        const d = Math.hypot(px - nx, spawnPos.y - ny, pz - nz);
        if (d < clearance) clearance = d;
      }
    }
    if (clearance > bestClearance + 1e-6) {
      bestClearance = clearance;
      best = tangent;
    }
  }

  return Math.atan2(best.x, best.z);
}

export class SpawnSystem {
  constructor() {
    this._points = [];
  }

  init(points) {
    this._points = points;
  }

  // options.dangerNodes: cloud head/tail nodes ({ position } or vectors). When given, points
  // at least options.safeDistance (default PLAYER_SAFE_SPAWN_DISTANCE) from every node are
  // preferred over all others, and cloud distance weighs heavily in the score.
  selectSpawn(entities = [], recentExplosions = [], arena = null, options = {}) {
    const now = performance.now();
    const dangerNodes = Array.isArray(options?.dangerNodes) ? options.dangerNodes : [];
    const hasDanger = dangerNodes.length > 0;
    const safeDistance = Number.isFinite(options?.safeDistance) ? options.safeDistance : PLAYER_SAFE_SPAWN_DISTANCE;

    const viable = this._points.filter(point => {
      // no enemies within 5 units
      for (const e of entities) {
        if (e.isDead) continue;
        if (dist(point, e.position) < 5) return false;
      }
      // no recent explosions within 3 seconds
      for (const exp of recentExplosions) {
        if (now - exp.time < 3000 && dist(point, exp.position) < 4) return false;
      }

      const flowers = arena?.flowers?.getFlowers?.() ?? [];
      for (const flower of flowers) {
        if (!flower?.mesh) continue;
        const radius = Math.max(flower.collisionRadius ?? 0, flower.collisionBaseRadius ?? 0.45) + SPAWN_PLANT_CLEARANCE;
        if (planarDist(point, flower.mesh.position) < radius) return false;
      }

      const obstacles = arena?.group?.children?.filter?.((child) => child.userData?.isObstacle) ?? [];
      for (const obstacle of obstacles) {
        const radius = (obstacle.userData?.radius ?? 1.0) + SPAWN_PLANT_CLEARANCE;
        if (planarDist(point, obstacle.position) < radius) return false;
      }

      return true;
    });

    if (viable.length === 0) {
      if (hasDanger && this._points.length > 0) {
        // Nothing passes the usual checks: at least stay as far from the cloud as possible.
        let farthest = this._points[0];
        let farthestDistance = -Infinity;
        for (const point of this._points) {
          const d = getDangerDistance(point, dangerNodes);
          if (d > farthestDistance) {
            farthestDistance = d;
            farthest = point;
          }
        }
        return farthest.clone();
      }
      // fallback: return random point
      return this._points[Math.floor(Math.random() * this._points.length)].clone();
    }

    let candidates = viable;
    let preferSafest = false;
    if (hasDanger) {
      const safe = viable.filter((point) => getDangerDistance(point, dangerNodes) >= safeDistance);
      if (safe.length > 0) {
        candidates = safe;
      } else {
        // No point is far enough: take the farthest one instead of a random top pick.
        preferSafest = true;
      }
    }

    // score viable points
    const scored = candidates.map(point => {
      let score = 0;
      // farther from enemies = better
      for (const e of entities) {
        if (e.isDead) continue;
        score += dist(point, e.position) * 0.5;
        const planar = planarDist(point, e.position);
        const yGap = altitudeGap(point, e.position);
        if (planar < 8) {
          score += Math.min(4, yGap * 1.2);
          if (yGap < 2.4) score -= (2.4 - yGap) * 2.8;
        }
      }
      let dangerDistance = Infinity;
      if (hasDanger) {
        dangerDistance = getDangerDistance(point, dangerNodes);
        score += Math.min(dangerDistance, DANGER_DISTANCE_SCORE_CAP) * DANGER_DISTANCE_WEIGHT;
      }
      // randomness
      score += randRange(-2, 2);
      return { point, score, dangerDistance };
    });

    if (preferSafest) {
      scored.sort((a, b) => b.dangerDistance - a.dangerDistance);
      return scored[0].point.clone();
    }

    scored.sort((a, b) => b.score - a.score);

    // pick from top 3
    const topN = scored.slice(0, Math.min(3, scored.length));
    const chosen = topN[Math.floor(Math.random() * topN.length)];
    return chosen.point.clone();
  }

  getPoints() {
    return this._points;
  }
}
