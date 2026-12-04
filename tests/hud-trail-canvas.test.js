import { describe, it, expect, afterEach } from 'vitest';
import * as THREE from 'three';
import { HUD } from '../src/ui/HUD.js';

function makeCtx() {
  const calls = { clearRect: 0, stroke: 0 };
  return {
    calls,
    globalCompositeOperation: '',
    lineCap: '',
    lineJoin: '',
    strokeStyle: '',
    lineWidth: 0,
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    clearRect() { calls.clearRect++; },
    stroke() { calls.stroke++; },
  };
}

function makeCanvas(width = 800, height = 600) {
  const sizes = { widthWrites: 0, heightWrites: 0 };
  let w = width;
  let h = height;
  return {
    sizes,
    get width() { return w; },
    set width(value) { w = value; sizes.widthWrites++; },
    get height() { return h; },
    set height(value) { h = value; sizes.heightWrites++; },
  };
}

function makeHud() {
  const hud = Object.create(HUD.prototype);
  hud._trailCanvas = makeCanvas();
  hud._trailCtx = makeCtx();
  hud._trailDataMap = new Map();
  hud._tmpProjectedPoint = new THREE.Vector3();
  return hud;
}

function makeCamera(x = 0) {
  const camera = new THREE.PerspectiveCamera(70, 4 / 3, 0.1, 500);
  camera.position.set(x, 2, 10);
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  return camera;
}

function trailPoints(offset = 0) {
  return [
    new THREE.Vector3(-2 + offset, 1, 0),
    new THREE.Vector3(-1 + offset, 1.5, 0),
    new THREE.Vector3(0 + offset, 2, 0),
    new THREE.Vector3(1 + offset, 1.5, 0),
  ];
}

const style = { startColor: '#ffffff', midColor: '#aaddff', endColor: '#88ccff', width: 3, burst: 1, opacity: 0.8 };

describe('HUD knockback trail canvas', () => {
  const realWindow = globalThis.window;
  afterEach(() => {
    globalThis.window = realWindow;
  });

  it('draws a trail once and skips frames where nothing changed', () => {
    const hud = makeHud();
    const camera = makeCamera();
    hud.upsertKnockbackTrail('a', trailPoints(), camera, { ...style });

    hud._flushTrailCanvas(camera);
    expect(hud._trailCtx.calls.clearRect).toBe(1);
    expect(hud._trailCtx.calls.stroke).toBeGreaterThan(0);
    const strokes = hud._trailCtx.calls.stroke;

    // identical data and camera, even re-submitted as new objects: no redraw
    for (let frame = 0; frame < 5; frame++) {
      hud.upsertKnockbackTrail('a', trailPoints(), camera, { ...style });
      hud._flushTrailCanvas(camera);
    }
    expect(hud._trailCtx.calls.clearRect).toBe(1);
    expect(hud._trailCtx.calls.stroke).toBe(strokes);
  });

  it('redraws when the camera, the points or the style change', () => {
    const hud = makeHud();
    const camera = makeCamera();
    hud.upsertKnockbackTrail('a', trailPoints(), camera, { ...style });
    hud._flushTrailCanvas(camera);
    expect(hud._trailCtx.calls.clearRect).toBe(1);

    const movedCamera = makeCamera(0.5);
    hud._flushTrailCanvas(movedCamera);
    expect(hud._trailCtx.calls.clearRect).toBe(2);

    hud.upsertKnockbackTrail('a', trailPoints(0.25), movedCamera, { ...style });
    hud._flushTrailCanvas(movedCamera);
    expect(hud._trailCtx.calls.clearRect).toBe(3);

    hud.upsertKnockbackTrail('a', trailPoints(0.25), movedCamera, { ...style, opacity: 0.5 });
    hud._flushTrailCanvas(movedCamera);
    expect(hud._trailCtx.calls.clearRect).toBe(4);

    hud.upsertKnockbackTrail('a', trailPoints(0.25), movedCamera, { ...style, opacity: 0.5, midColor: '#ff8800' });
    hud._flushTrailCanvas(movedCamera);
    expect(hud._trailCtx.calls.clearRect).toBe(5);

    hud.upsertKnockbackTrail('b', trailPoints(3), movedCamera, { ...style });
    hud._flushTrailCanvas(movedCamera);
    expect(hud._trailCtx.calls.clearRect).toBe(6);
  });

  it('notices a trail that grows in place (the game appends to the same array)', () => {
    const hud = makeHud();
    const camera = makeCamera();
    const points = trailPoints();
    hud.upsertKnockbackTrail('a', points, camera, { ...style });
    hud._flushTrailCanvas(camera);
    points.push(new THREE.Vector3(2, 1, 0));
    hud.upsertKnockbackTrail('a', points, camera, { ...style });
    hud._flushTrailCanvas(camera);
    expect(hud._trailCtx.calls.clearRect).toBe(2);
  });

  it('clears the canvas exactly once when the last trail ends', () => {
    const hud = makeHud();
    const camera = makeCamera();
    hud.upsertKnockbackTrail('a', trailPoints(), camera, { ...style });
    hud.upsertKnockbackTrail('b', trailPoints(2), camera, { ...style });
    hud._flushTrailCanvas(camera);
    expect(hud._trailCtx.calls.clearRect).toBe(1);

    hud.clearKnockbackTrail('a');
    hud._flushTrailCanvas(camera); // one trail left: redrawn (clear + draw)
    expect(hud._trailCtx.calls.clearRect).toBe(2);

    hud.clearKnockbackTrail('b');
    hud._flushTrailCanvas(camera); // last one gone: wiped once
    expect(hud._trailCtx.calls.clearRect).toBe(3);
    const strokes = hud._trailCtx.calls.stroke;

    for (let frame = 0; frame < 10; frame++) hud._flushTrailCanvas(camera);
    expect(hud._trailCtx.calls.clearRect).toBe(3);
    expect(hud._trailCtx.calls.stroke).toBe(strokes);

    // a new trail after that draws again
    hud.upsertKnockbackTrail('c', trailPoints(), camera, { ...style });
    hud._flushTrailCanvas(camera);
    expect(hud._trailCtx.calls.clearRect).toBe(4);
    expect(hud._trailCtx.calls.stroke).toBeGreaterThan(strokes);
  });

  it('clearKnockbackTrails() only wipes a canvas that has something on it', () => {
    const hud = makeHud();
    const camera = makeCamera();
    hud.clearKnockbackTrails();
    expect(hud._trailCtx.calls.clearRect).toBe(0);

    hud.upsertKnockbackTrail('a', trailPoints(), camera, { ...style });
    hud._flushTrailCanvas(camera);
    expect(hud._trailCtx.calls.clearRect).toBe(1);
    hud.clearKnockbackTrails();
    expect(hud._trailCtx.calls.clearRect).toBe(2);
    hud.clearKnockbackTrails();
    hud._flushTrailCanvas(camera);
    expect(hud._trailCtx.calls.clearRect).toBe(2);
  });

  it('keeps the backing store at CSS size even on high-DPR screens', () => {
    const hud = makeHud();
    globalThis.window = { devicePixelRatio: 3, innerWidth: 1280, innerHeight: 720, visualViewport: { width: 1280, height: 720 } };
    hud._resizeTrailCanvas();
    expect(hud._trailCanvas.width).toBe(1280);
    expect(hud._trailCanvas.height).toBe(720);

    globalThis.window = { devicePixelRatio: 2, innerWidth: 1000, innerHeight: 500 }; // no visualViewport
    hud._resizeTrailCanvas();
    expect(hud._trailCanvas.width).toBe(1000);
    expect(hud._trailCanvas.height).toBe(500);
  });

  it('does not reallocate the canvas on a resize that did not change its size, and redraws after one that did', () => {
    const hud = makeHud();
    const camera = makeCamera();
    globalThis.window = { devicePixelRatio: 1, visualViewport: { width: 800, height: 600 } };
    hud._resizeTrailCanvas(); // same as the current 800x600
    expect(hud._trailCanvas.sizes.widthWrites).toBe(0);
    expect(hud._trailCanvas.sizes.heightWrites).toBe(0);

    hud.upsertKnockbackTrail('a', trailPoints(), camera, { ...style });
    hud._flushTrailCanvas(camera);
    hud._resizeTrailCanvas(); // still the same size: the drawn trail must survive
    hud._flushTrailCanvas(camera);
    expect(hud._trailCtx.calls.clearRect).toBe(1);

    globalThis.window = { devicePixelRatio: 1, visualViewport: { width: 640, height: 480 } };
    hud._resizeTrailCanvas(); // resizing blanks the canvas, so the next frame has to redraw
    expect(hud._trailCanvas.width).toBe(640);
    hud._flushTrailCanvas(camera);
    expect(hud._trailCtx.calls.clearRect).toBe(2);
    expect(hud._trailCtx.calls.stroke).toBeGreaterThan(0);
  });
});
