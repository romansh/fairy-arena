import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getViewState, placeOverheadMarker } from '../src/ui/edgeIndicators.js';
import { HUD } from '../src/ui/HUD.js';

const W = 1280;
const H = 720;

function makeCamera() {
  const camera = new THREE.PerspectiveCamera(70, W / H, 0.08, 200);
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld(true);
  return camera;
}

function place(camera, point) {
  return placeOverheadMarker(getViewState(new THREE.Vector3(...point), camera), W, H, camera.projectionMatrix.elements[5]);
}

describe('the overhead marker placement', () => {
  it('sits over the point in frame, smaller with distance within its limits', () => {
    const camera = makeCamera();
    const near = place(camera, [0, 0, -4]);
    expect(near.x).toBeCloseTo(W / 2);
    expect(near.y).toBeCloseTo(H / 2 - near.size / 2);
    expect(near.size).toBe(30); // close up: the largest size
    const far = place(camera, [0, 0, -60]);
    expect(far.size).toBe(18); // far away: the smallest
    const middle = place(camera, [0, 0, -15]);
    expect(middle.size).toBeGreaterThan(18);
    expect(middle.size).toBeLessThan(30);
  });

  it('is not drawn behind the camera or out of frame', () => {
    const camera = makeCamera();
    expect(place(camera, [0, 0, 5])).toBe(null);
    expect(place(camera, [40, 0, -5])).toBe(null);
  });
});

function makeEl() {
  const style = {};
  return { style, dataset: {}, className: '' };
}

function makeHud() {
  const hud = Object.create(HUD.prototype);
  hud._viewW = W;
  hud._viewH = H;
  hud._attractMode = false;
  const root = makeEl();
  const glyph = makeEl();
  hud._starMarker = { root, glyph, visible: false, x: NaN, y: NaN, size: NaN, view: {}, placed: {} };
  return hud;
}

describe('the Star Fairy marker', () => {
  it('shows over the star while it is in frame and hides without one', () => {
    const hud = makeHud();
    const camera = makeCamera();
    const star = { position: new THREE.Vector3(0, -1.05, -8) };
    hud.updateStarMarker(star, camera);
    const marker = hud._starMarker;
    expect(marker.visible).toBe(true);
    expect(marker.root.style.opacity).toBe('1');
    expect(marker.root.style.transform).toMatch(/^translate3d\(640px,\d+px,0\)$/);
    expect(marker.glyph.style.width).toBe(`${marker.size}px`);

    star.position.set(0, 0, 8); // behind the camera
    hud.updateStarMarker(star, camera);
    expect(marker.visible).toBe(false);
    expect(marker.root.style.opacity).toBe('0');

    star.position.set(0, -1.05, -8);
    hud.updateStarMarker(star, camera);
    hud.updateStarMarker(null, camera);
    expect(marker.visible).toBe(false);
  });

  it('stays off on the title screen demo battle', () => {
    const hud = makeHud();
    hud._attractMode = true;
    hud.updateStarMarker({ position: new THREE.Vector3(0, 0, -8) }, makeCamera());
    expect(hud._starMarker.visible).toBe(false);
  });
});
