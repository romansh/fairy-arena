import * as THREE from 'three';
import { FAIRY_RADIUS } from '../constants.js';
import { dist, randRange } from '../utils/math.js';

const SPAWN_PLANT_CLEARANCE = FAIRY_RADIUS * 3.5;

function planarDist(a, b) {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.hypot(dx, dz);
}

function altitudeGap(a, b) {
  return Math.abs((a?.y ?? 0) - (b?.y ?? 0));
}

export class SpawnSystem {
  constructor() {
    this._points = [];
  }

  init(points) {
    this._points = points;
  }

  selectSpawn(entities = [], recentExplosions = [], arena = null) {
    const now = performance.now();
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
      // fallback: return random point
      return this._points[Math.floor(Math.random() * this._points.length)].clone();
    }

    // score viable points
    const scored = viable.map(point => {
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
      // randomness
      score += randRange(-2, 2);
      return { point, score };
    });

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
