/**
 * SpatialGrid — bucket-based 3D spatial hash for broad-phase culling.
 *
 * Usage:
 *   const grid = new SpatialGrid(cellSize);
 *   // each frame:
 *   grid.clear();
 *   for (const e of activeEntities) grid.insert(e);
 *   // query:
 *   const candidates = grid.queryRadius(x, y, z, radius);
 *   // for rays:
 *   grid.queryRayInto(origin, direction, maxDist, result);
 */
export class SpatialGrid {
  /**
   * @param {number} cellSize  World-unit size of each grid cell (default 4.5).
   *   Rule of thumb: choose ≈ typical interaction radius.
   */
  constructor(cellSize = 4.5) {
    this._inv = 1 / cellSize;
    this._cells = new Map();
    // Reusable result buffer to avoid allocations inside tight loops.
    this._resultBuf = [];
    this._seenSet = new Set();
  }

  // ─── Mutations ──────────────────────────────────────────────────────────────

  clear() {
    this._cells.clear();
  }

  /**
   * Insert an entity.  Entity must have a `.position` with x/y/z.
   * Each entity is inserted into a single cell (its centre cell).
   * Broad-phase queries over-approximate — caller is responsible for the
   * exact distance / intersection test.
   */
  insert(entity) {
    const p = entity.position;
    if (!p) return;
    const key = this._packKey(
      Math.floor(p.x * this._inv),
      Math.floor(p.y * this._inv),
      Math.floor(p.z * this._inv),
    );
    let cell = this._cells.get(key);
    if (!cell) { cell = []; this._cells.set(key, cell); }
    cell.push(entity);
  }

  // ─── Queries ─────────────────────────────────────────────────────────────

  /**
   * Return all entities whose cell overlaps a sphere of the given radius.
   * Allocates a new array — use `queryRadiusInto` in hot paths.
   */
  queryRadius(cx, cy, cz, radius) {
    const out = [];
    this._queryRadiusInto(cx, cy, cz, radius, out);
    return out;
  }

  /**
   * Fill `result` (cleared first) with entities near (cx,cy,cz) within radius.
   * No heap allocation beyond whatever is already in `result`.
   */
  queryRadiusInto(cx, cy, cz, radius, result) {
    result.length = 0;
    this._queryRadiusInto(cx, cy, cz, radius, result);
  }

  /**
   * Fill `result` (cleared first) with entities whose cell overlaps a
   * bounding box around the ray segment [origin → origin + direction*maxDist].
   * This is a broad-phase — caller must still run exact ray-sphere tests.
   */
  queryRayInto(origin, direction, maxDist, result) {
    result.length = 0;
    const inv = this._inv;

    const ex = origin.x + direction.x * maxDist;
    const ey = origin.y + direction.y * maxDist;
    const ez = origin.z + direction.z * maxDist;

    const x0 = Math.floor(Math.min(origin.x, ex) * inv);
    const x1 = Math.floor(Math.max(origin.x, ex) * inv);
    const y0 = Math.floor(Math.min(origin.y, ey) * inv);
    const y1 = Math.floor(Math.max(origin.y, ey) * inv);
    const z0 = Math.floor(Math.min(origin.z, ez) * inv);
    const z1 = Math.floor(Math.max(origin.z, ez) * inv);

    this._collectBox(x0, x1, y0, y1, z0, z1, result);
  }

  // ─── Internal ────────────────────────────────────────────────────────────

  _queryRadiusInto(cx, cy, cz, radius, result) {
    const inv = this._inv;
    const x0 = Math.floor((cx - radius) * inv);
    const x1 = Math.floor((cx + radius) * inv);
    const y0 = Math.floor((cy - radius) * inv);
    const y1 = Math.floor((cy + radius) * inv);
    const z0 = Math.floor((cz - radius) * inv);
    const z1 = Math.floor((cz + radius) * inv);
    this._collectBox(x0, x1, y0, y1, z0, z1, result);
  }

  _collectBox(x0, x1, y0, y1, z0, z1, result) {
    const seen = this._seenSet;
    seen.clear();
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        for (let iz = z0; iz <= z1; iz++) {
          const cell = this._cells.get(this._packKey(ix, iy, iz));
          if (!cell) continue;
          for (const e of cell) {
            if (!seen.has(e)) {
              seen.add(e);
              result.push(e);
            }
          }
        }
      }
    }
  }

  /**
   * Pack three signed integers into a string key.
   * Using a pipe-separated string is fast enough and avoids overflow.
   */
  _packKey(ix, iy, iz) {
    return `${ix}|${iy}|${iz}`;
  }
}
