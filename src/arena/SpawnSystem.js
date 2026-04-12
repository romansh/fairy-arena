import * as THREE from 'three';
import { dist, randRange } from '../utils/math.js';

export class SpawnSystem {
  constructor() {
    this._points = [];
  }

  init(points) {
    this._points = points;
  }

  selectSpawn(entities = [], recentExplosions = []) {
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
        if (!e.isDead) score += dist(point, e.position) * 0.5;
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
