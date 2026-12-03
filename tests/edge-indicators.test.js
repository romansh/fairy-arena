import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  computeEdgeInsets,
  getViewState,
  isInsideScreen,
  placeOnEdge,
  separateMarkers,
  slideClearOfRects,
} from '../src/ui/edgeIndicators.js';

const VIEWPORT = { width: 1366, height: 768 };

function makeCamera() {
  // Looks down -Z from the origin, +X is screen right, +Y is screen up.
  const camera = new THREE.PerspectiveCamera(75, VIEWPORT.width / VIEWPORT.height, 0.08, 200);
  camera.position.set(0, 0, 0);
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld(true);
  return camera;
}

function insideRing(point, insets, tolerance = 0.01) {
  return point.x >= insets.left - tolerance
    && point.x <= VIEWPORT.width - insets.right + tolerance
    && point.y >= insets.top - tolerance
    && point.y <= VIEWPORT.height - insets.bottom + tolerance;
}

describe('getViewState / isInsideScreen', () => {
  it('reports a target straight ahead as on screen and centred', () => {
    const state = getViewState(new THREE.Vector3(0, 0, -10), makeCamera());
    expect(state.behind).toBe(false);
    expect(state.ndcX).toBeCloseTo(0, 5);
    expect(state.ndcY).toBeCloseTo(0, 5);
    expect(state.depth).toBeCloseTo(10, 5);
    expect(isInsideScreen(state)).toBe(true);
  });

  it('reports a far-right target in front of the camera as off screen to the right', () => {
    const state = getViewState(new THREE.Vector3(30, 0, -10), makeCamera());
    expect(state.behind).toBe(false);
    expect(state.ndcX).toBeGreaterThan(1);
    expect(state.dirX).toBeGreaterThan(0);
    expect(isInsideScreen(state)).toBe(false);
  });

  it('flags targets behind the camera and keeps their side in the direction', () => {
    const state = getViewState(new THREE.Vector3(5, 2, 10), makeCamera());
    expect(state.behind).toBe(true);
    expect(isInsideScreen(state, 100)).toBe(false);
    expect(state.dirX).toBeGreaterThan(0);
    expect(state.dirY).toBeGreaterThan(0);
  });

  it('honours the limit so a target near the edge can count as off screen', () => {
    const state = getViewState(new THREE.Vector3(10, 0, -10), makeCamera());
    expect(state.ndcX).toBeGreaterThan(0.6);
    expect(state.ndcX).toBeLessThan(1);
    expect(isInsideScreen(state, 1)).toBe(true);
    expect(isInsideScreen(state, 0.5)).toBe(false);
  });
});

describe('placeOnEdge', () => {
  const insets = computeEdgeInsets(VIEWPORT, { topReserve: 100 });

  it('uses about 6% insets with a larger top inset for the top widgets', () => {
    expect(insets.left).toBeCloseTo(VIEWPORT.width * 0.06, 5);
    expect(insets.right).toBeCloseTo(VIEWPORT.width * 0.06, 5);
    expect(insets.bottom).toBeCloseTo(VIEWPORT.height * 0.06, 5);
    expect(insets.top).toBe(100);
    const relaxed = computeEdgeInsets(VIEWPORT, { topReserve: 10 });
    expect(relaxed.top).toBeCloseTo(VIEWPORT.height * 0.06, 5);
  });

  it('puts a target on the right on the right edge pointing right', () => {
    const out = placeOnEdge(1, 0, VIEWPORT, insets, 40);
    expect(out.x).toBeCloseTo(VIEWPORT.width - insets.right, 3);
    expect(out.y).toBeCloseTo(VIEWPORT.height / 2, 3);
    expect(out.angle).toBeCloseTo(Math.PI / 2, 5);
  });

  it('puts a target on the left on the left edge pointing left', () => {
    const out = placeOnEdge(-1, 0, VIEWPORT, insets, 40);
    expect(out.x).toBeCloseTo(insets.left, 3);
    expect(out.angle).toBeCloseTo(-Math.PI / 2, 5);
  });

  it('puts an upward target on the top inset and a downward one on the bottom inset', () => {
    const up = placeOnEdge(0, 1, VIEWPORT, insets, 40);
    expect(up.y).toBeCloseTo(insets.top, 3);
    expect(up.x).toBeCloseTo(VIEWPORT.width / 2, 3);
    expect(up.angle).toBeCloseTo(0, 5);

    const down = placeOnEdge(0, -1, VIEWPORT, insets, 40);
    expect(down.y).toBeCloseTo(VIEWPORT.height - insets.bottom, 3);
    expect(Math.abs(down.angle)).toBeCloseTo(Math.PI, 5);
  });

  it('keeps every direction inside the inset ring', () => {
    for (let deg = 0; deg < 360; deg += 7) {
      const rad = (deg * Math.PI) / 180;
      const out = placeOnEdge(Math.cos(rad), Math.sin(rad), VIEWPORT, insets, 48);
      expect(insideRing(out, insets)).toBe(true);
    }
  });

  it('rounds the corners: a diagonal marker sits on the arc, not on the sharp corner', () => {
    const radius = 60;
    // aim straight at the top-right corner of the inset rectangle
    const toCornerX = VIEWPORT.width / 2 - insets.right;
    const toCornerY = VIEWPORT.height / 2 - insets.top;
    const sharp = placeOnEdge(toCornerX, toCornerY, VIEWPORT, insets, 0);
    const round = placeOnEdge(toCornerX, toCornerY, VIEWPORT, insets, radius);
    expect(sharp.x).toBeCloseTo(VIEWPORT.width - insets.right, 3);
    expect(sharp.y).toBeCloseTo(insets.top, 3);
    // The sharp corner is reached only when the ray passes through the corner itself.
    const cornerDist = Math.hypot(sharp.x - VIEWPORT.width / 2, sharp.y - VIEWPORT.height / 2);
    const roundDist = Math.hypot(round.x - VIEWPORT.width / 2, round.y - VIEWPORT.height / 2);
    expect(roundDist).toBeLessThan(cornerDist);
    // the arc is centred on the corner circle
    const right = VIEWPORT.width - insets.right;
    const top = insets.top;
    const ccx = right - radius;
    const ccy = top + radius;
    expect(Math.hypot(round.x - ccx, round.y - ccy)).toBeCloseTo(radius, 3);
  });

  it('points the glyph along the target direction', () => {
    const out = placeOnEdge(1, 1, VIEWPORT, insets, 40);
    expect(out.angle).toBeCloseTo(Math.PI / 4, 5);
    const lowerLeft = placeOnEdge(-1, -1, VIEWPORT, insets, 40);
    expect(lowerLeft.angle).toBeCloseTo(-Math.PI * 0.75, 5);
  });

  it('falls back to the right edge for a zero direction', () => {
    const out = placeOnEdge(0, 0, VIEWPORT, insets, 40);
    expect(out.x).toBeCloseTo(VIEWPORT.width - insets.right, 3);
    expect(Number.isFinite(out.angle)).toBe(true);
  });

  it('places targets behind the camera on the side they lie on', () => {
    const camera = makeCamera();
    const state = getViewState(new THREE.Vector3(-6, 1, 12), camera);
    expect(state.behind).toBe(true);
    const out = placeOnEdge(state.dirX, state.dirY, VIEWPORT, insets, 40);
    expect(out.x).toBeLessThan(VIEWPORT.width / 2);
    expect(insideRing(out, insets)).toBe(true);
  });

  it('agrees with the projected position for off-screen targets in front of the camera', () => {
    const camera = makeCamera();
    const world = new THREE.Vector3(30, 0, -10);
    const state = getViewState(world, camera);
    const out = placeOnEdge(state.dirX, state.dirY, VIEWPORT, insets, 0);
    const projected = world.clone().project(camera);
    const screenY = (-projected.y * 0.5 + 0.5) * VIEWPORT.height;
    // target is on the horizon line, so the marker must be vertically centred too
    expect(out.y).toBeCloseTo(screenY, 3);
    expect(out.x).toBeCloseTo(VIEWPORT.width - insets.right, 3);
  });

  it('survives a tiny viewport without producing NaN', () => {
    const tiny = { width: 120, height: 90 };
    const tinyInsets = computeEdgeInsets(tiny, { topReserve: 200 });
    const out = placeOnEdge(0.3, 0.9, tiny, tinyInsets, 40);
    expect(Number.isFinite(out.x)).toBe(true);
    expect(Number.isFinite(out.y)).toBe(true);
  });
});

describe('slideClearOfRects', () => {
  const widget = { left: 560, right: 806, top: 0, bottom: 130 };

  it('leaves a marker alone when it does not touch the widget', () => {
    expect(slideClearOfRects(300, 100, 14, [widget], 80, 1286)).toBe(300);
    expect(slideClearOfRects(683, 200, 14, [widget], 80, 1286)).toBe(683);
  });

  it('slides a marker out of the widget to the nearer side', () => {
    const left = slideClearOfRects(600, 100, 14, [widget], 80, 1286);
    expect(left).toBeLessThanOrEqual(widget.left - 14);
    const right = slideClearOfRects(780, 100, 14, [widget], 80, 1286);
    expect(right).toBeGreaterThanOrEqual(widget.right + 14);
  });

  it('keeps the original x when there is no room on either side', () => {
    expect(slideClearOfRects(683, 100, 14, [widget], 600, 700)).toBe(683);
  });

  it('clears several stacked rects', () => {
    const badge = { left: 600, right: 770, top: 120, bottom: 160 };
    const x = slideClearOfRects(683, 140, 14, [widget, badge], 80, 1286);
    expect(x < widget.left || x > widget.right).toBe(true);
    expect(x < badge.left || x > badge.right).toBe(true);
  });
});

describe('separateMarkers', () => {
  const bounds = { left: 82, right: 1284, top: 100, bottom: 722, cx: 683, cy: 384 };

  it('leaves well separated markers alone', () => {
    const a = { x: 100, y: 300 };
    const b = { x: 1200, y: 300 };
    separateMarkers(a, b, 40, bounds);
    expect(b).toEqual({ x: 1200, y: 300 });
  });

  it('pushes overlapping markers apart along the edge', () => {
    const a = { x: 1284, y: 384 };
    const b = { x: 1284, y: 390 };
    separateMarkers(a, b, 40, bounds);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThan(30);
    expect(b.x).toBeLessThanOrEqual(bounds.right);
    expect(b.y).toBeLessThanOrEqual(bounds.bottom);
  });
});
