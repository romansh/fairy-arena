/**
 * Pure placement maths for the off-screen edge indicators (arrows that point at the
 * nearest enemy / the cloud monster when they are not in the camera frame).
 *
 * Nothing in here touches the DOM, so it can be unit-tested with a plain THREE camera.
 * Screen coordinates are CSS pixels measured from the top-left corner (y down); the
 * direction inputs are camera view-space components (x = screen right, y = screen up).
 */
import * as THREE from 'three';

/** Default distance of the arrow ring from the screen edges, as a share of each side. */
export const EDGE_INSET_FRACTION = 0.06;

const NEAR_EPS = 1e-4;
const _view = new THREE.Vector3();

/**
 * Locate a world point relative to the camera.
 *
 * `dirX` / `dirY` are the view-space right/up components of the point. For a perspective
 * camera they point the same way on screen as the line from the screen centre to the
 * projected point, and, unlike the NDC position, they stay meaningful when the target is
 * behind the camera. `ndcX` / `ndcY` are Infinity for points behind the camera.
 *
 * The camera's matrixWorldInverse must be current (call camera.updateMatrixWorld()).
 */
export function getViewState(worldPos, camera, out = {}) {
  _view.copy(worldPos).applyMatrix4(camera.matrixWorldInverse);
  out.dirX = _view.x;
  out.dirY = _view.y;
  out.depth = -_view.z;
  if (_view.z < -NEAR_EPS) {
    out.behind = false;
    _view.applyMatrix4(camera.projectionMatrix); // perspective divide happens in applyMatrix4
    out.ndcX = _view.x;
    out.ndcY = _view.y;
  } else {
    out.behind = true;
    out.ndcX = Infinity;
    out.ndcY = Infinity;
  }
  return out;
}

/** True when the point is in front of the camera and inside +-limit in both NDC axes. */
export function isInsideScreen(state, limit = 1) {
  return !state.behind && Math.abs(state.ndcX) <= limit && Math.abs(state.ndcY) <= limit;
}

/**
 * Arrow-ring insets in pixels: the usual fraction of each side, but never smaller than
 * the space the top widgets need (topReserve) or a minimum bottom clearance.
 */
export function computeEdgeInsets(viewport, {
  fraction = EDGE_INSET_FRACTION,
  topReserve = 0,
  minSide = 28,
  minBottom = 44,
} = {}) {
  const w = viewport.width;
  const h = viewport.height;
  return {
    left: Math.max(minSide, w * fraction),
    right: Math.max(minSide, w * fraction),
    top: Math.max(minSide, h * fraction, topReserve),
    bottom: Math.max(minBottom, h * fraction),
  };
}

/**
 * Put a marker on the inset rounded rectangle, on the ray from the screen centre
 * towards (dirX, dirY).
 *
 * out.x / out.y are the marker centre; out.angle is the clockwise rotation in radians
 * (0 = pointing up, PI / 2 = pointing right) for an arrow glyph that points up when
 * unrotated. A zero direction falls back to "right".
 */
export function placeOnEdge(dirX, dirY, viewport, insets, cornerRadius = 0, out = {}) {
  const w = viewport.width;
  const h = viewport.height;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const left = Math.min(insets.left, cx - 1);
  const right = Math.max(w - insets.right, cx + 1);
  const top = Math.min(insets.top, cy - 1);
  const bottom = Math.max(h - insets.bottom, cy + 1);

  let dx = dirX;
  let dy = -dirY; // to screen space (y down)
  const len = Math.hypot(dx, dy);
  if (len > 1e-9) {
    dx /= len;
    dy /= len;
  } else {
    dx = 1;
    dy = 0;
  }

  let t = Infinity;
  if (dx > 1e-9) t = Math.min(t, (right - cx) / dx);
  else if (dx < -1e-9) t = Math.min(t, (left - cx) / dx);
  if (dy > 1e-9) t = Math.min(t, (bottom - cy) / dy);
  else if (dy < -1e-9) t = Math.min(t, (top - cy) / dy);

  let px = cx + dx * t;
  let py = cy + dy * t;

  const r = Math.max(0, Math.min(cornerRadius, (right - left) * 0.5, (bottom - top) * 0.5));
  if (r > 0) {
    const inLeft = px < left + r;
    const inRight = px > right - r;
    const inTop = py < top + r;
    const inBottom = py > bottom - r;
    if ((inLeft || inRight) && (inTop || inBottom)) {
      // The sharp rectangle corner is cut off by a circle; leave the ring on that arc.
      const ccx = inLeft ? left + r : right - r;
      const ccy = inTop ? top + r : bottom - r;
      const qx = cx - ccx;
      const qy = cy - ccy;
      const b = qx * dx + qy * dy;
      const disc = b * b - (qx * qx + qy * qy - r * r);
      if (disc >= 0) {
        const arcT = -b + Math.sqrt(disc);
        if (arcT > 0 && arcT < t) {
          px = cx + dx * arcT;
          py = cy + dy * arcT;
        }
      }
    }
  }

  out.x = px;
  out.y = py;
  out.angle = Math.atan2(dx, -dy);
  return out;
}

/**
 * Slide a marker sideways (along the top / bottom edge) so its box clears every
 * reserved rectangle (top widgets). Rects are { left, right, top, bottom } in pixels.
 * Returns the new x; y is left untouched, and the original x is kept when there is no
 * room inside [minX, maxX] to get clear.
 */
export function slideClearOfRects(x, y, half, rects, minX, maxX, pad = 6) {
  let px = x;
  for (let pass = 0; pass <= rects.length; pass++) {
    let moved = false;
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i];
      if (!rect) continue;
      if (y + half <= rect.top || y - half >= rect.bottom) continue;
      if (px + half <= rect.left || px - half >= rect.right) continue;
      const toLeft = rect.left - half - pad;
      const toRight = rect.right + half + pad;
      const leftOk = toLeft >= minX;
      const rightOk = toRight <= maxX;
      let next;
      if (leftOk && rightOk) next = (px - toLeft) <= (toRight - px) ? toLeft : toRight;
      else if (leftOk) next = toLeft;
      else if (rightOk) next = toRight;
      else continue;
      px = next;
      moved = true;
    }
    if (!moved) break;
  }
  return px;
}

/**
 * Keep two markers from sitting on top of each other: when closer than minDist, move
 * `b` along the tangent of its own ring position, away from `a`, then clamp it back
 * into the bounds { left, right, top, bottom, cx, cy }.
 */
export function separateMarkers(a, b, minDist, bounds) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist >= minDist) return;
  let tx = -(b.y - bounds.cy);
  let ty = b.x - bounds.cx;
  const tl = Math.hypot(tx, ty) || 1;
  tx /= tl;
  ty /= tl;
  if (tx * dx + ty * dy < 0) {
    tx = -tx;
    ty = -ty;
  }
  b.x = Math.min(bounds.right, Math.max(bounds.left, b.x + tx * minDist));
  b.y = Math.min(bounds.bottom, Math.max(bounds.top, b.y + ty * minDist));
}

/**
 * A marker that floats over a fairy in frame (the Star Fairy's gold star): `state` is getViewState
 * of the point just over its head. Returns the marker's centre in pixels and its size, which follows
 * the distance (`worldSize` world units on screen, within minPx..maxPx), written into `out`; null
 * when that point is behind the camera or out of frame. `projScaleY` is
 * camera.projectionMatrix.elements[5].
 */
export function placeOverheadMarker(state, width, height, projScaleY, out = {}, {
  worldSize = 0.55,
  minPx = 18,
  maxPx = 30,
  limit = 1,
} = {}) {
  if (!isInsideScreen(state, limit)) return null;
  const pixelsPerUnit = (Math.abs(projScaleY) * height * 0.5) / Math.max(state.depth, 0.5);
  out.size = Math.min(maxPx, Math.max(minPx, worldSize * pixelsPerUnit));
  out.x = (state.ndcX * 0.5 + 0.5) * width;
  out.y = (-state.ndcY * 0.5 + 0.5) * height - out.size * 0.5;
  return out;
}
