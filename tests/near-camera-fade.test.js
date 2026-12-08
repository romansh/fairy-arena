import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  FADE_END_GAP,
  FADE_START_GAP,
  getNearCameraFade,
  getOrbGap,
  updateNearCameraFade,
} from '../src/systems/NearCameraFade.js';
import { patchMergedFairyShaderForTest, setFairyMeshFade } from '../src/utils/ProceduralModels.js';
import { FAIRY_VISUAL_BOUNDS, getFairyVisualCenter } from '../src/core/VisualClearance.js';

function makeFadingFairy(x, y, z) {
  const fade = { value: 1 };
  const mesh = new THREE.Group();
  mesh.userData.groundOffsetY = 0.28;
  mesh.userData.fairyMergedRuntime = { fade };
  return {
    fade,
    fairy: { position: new THREE.Vector3(x, y, z), velocity: new THREE.Vector3(), facingYaw: 0, mesh },
  };
}

describe('NearCameraFade', () => {
  it('draws a fairy whole until it is close, and not at all right at the camera', () => {
    expect(getNearCameraFade(5)).toBe(1);
    expect(getNearCameraFade(FADE_START_GAP)).toBe(1);
    expect(getNearCameraFade(FADE_END_GAP)).toBe(0);
    expect(getNearCameraFade(-0.5)).toBe(0);
    const middle = getNearCameraFade((FADE_START_GAP + FADE_END_GAP) / 2);
    expect(middle).toBeCloseTo(0.5, 6);
    for (let gap = FADE_END_GAP; gap < FADE_START_GAP; gap += 0.05) {
      expect(getNearCameraFade(gap + 0.05)).toBeGreaterThanOrEqual(getNearCameraFade(gap));
    }
  });

  it('sets each fairy from the gap between the camera and its drawn sphere', () => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 0);
    const far = makeFadingFairy(0, 0, -10);
    const near = makeFadingFairy(0, 0, -1.5);
    const inside = makeFadingFairy(0, -0.6, 0.2);
    const plain = { position: new THREE.Vector3(0, 0, -1), velocity: new THREE.Vector3(), mesh: new THREE.Group() };

    updateNearCameraFade(camera, [far.fairy, near.fairy, inside.fairy, plain]);

    expect(far.fade.value).toBe(1);
    const centre = getFairyVisualCenter(near.fairy, new THREE.Vector3());
    const gap = centre.length() - FAIRY_VISUAL_BOUNDS.r;
    expect(near.fade.value).toBeCloseTo(getNearCameraFade(gap), 6);
    expect(near.fade.value).toBeGreaterThan(0);
    expect(near.fade.value).toBeLessThan(1);
    expect(inside.fade.value).toBe(0);
  });

  it('comes back when the fairy moves away', () => {
    const camera = new THREE.PerspectiveCamera();
    const { fairy, fade } = makeFadingFairy(0, -0.6, 0.2);
    updateNearCameraFade(camera, [fairy]);
    expect(fade.value).toBe(0);
    fairy.position.set(0, 0, -6);
    updateNearCameraFade(camera, [fairy]);
    expect(fade.value).toBe(1);
  });

  it('fades only fairies drawn by the merged mesh, and drops pixels in its shader', () => {
    expect(setFairyMeshFade(new THREE.Group(), 0.5)).toBe(false);
    const { fairy, fade } = makeFadingFairy(0, 0, 0);
    expect(setFairyMeshFade(fairy.mesh, 0.25)).toBe(true);
    expect(fade.value).toBe(0.25);

    const material = new THREE.MeshStandardMaterial();
    const shader = THREE.ShaderLib.standard;
    const patched = patchMergedFairyShaderForTest({
      uniforms: {},
      vertexShader: shader.vertexShader,
      fragmentShader: shader.fragmentShader,
    }, { fairyFade: fade });
    expect(patched.uniforms.fairyFade).toBe(fade);
    expect(patched.fragmentShader).toContain('uniform float fairyFade;');
    expect(patched.fragmentShader).toContain('if ( ditherFadeDrops( fairyFade ) ) discard;');
    expect(patched.fragmentShader).toContain('bool ditherFadeDrops( float fade )');
    material.dispose();
  });

  it('measures a crown balloon (an upright ellipsoid) from its surface', () => {
    const orb = { x: 1, y: 5, z: -2, rh: 0.8, rv: 1.2 };
    expect(getOrbGap(orb, new THREE.Vector3(1 + 0.8 + 0.5, 5, -2))).toBeCloseTo(0.5, 6);
    expect(getOrbGap(orb, new THREE.Vector3(1, 5 + 1.2 + 0.5, -2))).toBeCloseTo(0.5, 6);
    expect(getOrbGap(orb, new THREE.Vector3(1, 5 - 1.2, -2 - 0.0))).toBeCloseTo(0, 6);
    expect(getOrbGap(orb, new THREE.Vector3(1, 5, -2))).toBe(-1.2);
    expect(getOrbGap(orb, new THREE.Vector3(1.3, 5.2, -2))).toBeLessThan(0);
  });

  it('keeps the dither pattern a full 4x4 ordered set: every share of pixels from 0 to 16', async () => {
    const { DITHER_FADE_GLSL } = await import('../src/utils/ditherFade.js');
    expect(DITHER_FADE_GLSL).toContain('float ditherFadeBayer4( vec2 cell )');
    // The same formula in JS: the 16 cells get the thresholds 0..15 once each.
    const bayer = (x, y) => {
      const ax = x % 2; const ay = y % 2;
      const bx = Math.floor(x / 2) % 2; const by = Math.floor(y / 2) % 2;
      return 4 * ((2 * ax + 3 * ay) % 4) + ((2 * bx + 3 * by) % 4);
    };
    const values = [];
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) values.push(bayer(x, y));
    expect(values.sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i));
  });
});
