import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildArenaShell } from '../src/arena/ArenaShell.js';
import {
  RING_MIN_RADIUS_PX,
  RING_MIN_WIDTH_PROGRAM_KEY,
  applyRingMinScreenWidth,
  getTubeAlpha,
  getTubeRadiusPx,
  getTubeWidening,
} from '../src/arena/ringMinWidth.js';

function findCeilingRings(root) {
  const rings = [];
  root.traverse((node) => {
    if (node.isMesh && node.userData?.arenaAccentRole === 'ceiling-stripe') rings.push(node);
  });
  return rings;
}

function makeRing() {
  const geometry = new THREE.TorusGeometry(36.81, 0.05, 8, 20, 0.5);
  const material = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending });
  return new THREE.InstancedMesh(geometry, material, 3);
}

function fakeRenderer({ height, target = null }) {
  return {
    getCurrentViewport(out) {
      return out.set(0, 0, height * 16 / 9, height);
    },
    getRenderTarget() {
      return target;
    },
  };
}

describe('ceiling ring minimum on-screen width', () => {
  it('measures the tube in pixels like a perspective projection does', () => {
    // 10 cm tube, 37 m away, 85 degree vertical field of view, 768 px tall view: about 1.1 px wide
    const projectionScaleY = 1 / Math.tan(THREE.MathUtils.degToRad(85 / 2));
    const radiusPx = getTubeRadiusPx(0.05, 37, projectionScaleY, 768);
    expect(radiusPx * 2).toBeGreaterThan(1.05);
    expect(radiusPx * 2).toBeLessThan(1.2);
    // half the view height, half the size
    expect(getTubeRadiusPx(0.05, 37, projectionScaleY, 384)).toBeCloseTo(radiusPx / 2, 10);
  });

  it('widens only a tube thinner than the minimum, by exactly what is missing', () => {
    expect(getTubeWidening(5)).toBe(1);
    expect(getTubeWidening(RING_MIN_RADIUS_PX)).toBe(1);
    expect(getTubeWidening(RING_MIN_RADIUS_PX / 2)).toBeCloseTo(2, 10);
    expect(getTubeWidening(0.2, 0.6) * 0.2).toBeCloseTo(0.6, 10);
    expect(Number.isFinite(getTubeWidening(0))).toBe(true);
  });

  it('keeps the light of a faded tube and the full strength of an unfaded one', () => {
    const widening = getTubeWidening(0.25);
    expect(getTubeAlpha(widening, true) * widening).toBeCloseTo(1, 10);
    expect(getTubeAlpha(widening, false)).toBe(1);
    expect(getTubeAlpha(1, true)).toBe(1);
  });

  it('patches the basic material shader around the tube centre line', () => {
    const ring = makeRing();
    const uniforms = applyRingMinScreenWidth(ring, { ringRadius: 36.81 });
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.basic.vertexShader,
      fragmentShader: THREE.ShaderLib.basic.fragmentShader,
    };
    ring.material.onBeforeCompile(shader, null);

    expect(shader.uniforms.ringRadius).toBe(uniforms.ringRadius);
    expect(shader.uniforms.ringViewportHeight).toBe(uniforms.ringViewportHeight);
    expect(uniforms.ringRadius.value).toBe(36.81);
    expect(uniforms.ringMinRadiusPx.value).toBe(RING_MIN_RADIUS_PX);
    // the anchors exist in this three.js version, so the code really is in the shader
    expect(shader.vertexShader).toContain('transformed = ringCentre + ringOffset * ringWidening;');
    expect(shader.vertexShader).toContain('uniform float ringViewportHeight;');
    expect(shader.vertexShader).toContain('ringModelView = modelViewMatrix * instanceMatrix;');
    expect(shader.vertexShader.indexOf('#include <begin_vertex>')).toBeLessThan(shader.vertexShader.indexOf('ringWidening'));
    expect(shader.vertexShader.indexOf('ringWidening')).toBeLessThan(shader.vertexShader.indexOf('#include <project_vertex>'));
    expect(shader.fragmentShader).toContain('diffuseColor.a *= vRingAlpha;');
    expect(ring.material.customProgramCacheKey()).toBe(RING_MIN_WIDTH_PROGRAM_KEY);
  });

  it('reads the pixel height of the current target and fades only when drawing to the canvas', () => {
    const ring = makeRing();
    const uniforms = applyRingMinScreenWidth(ring, { ringRadius: 36.81 });

    ring.onBeforeRender(fakeRenderer({ height: 450, target: { isWebGLRenderTarget: true } }));
    expect(uniforms.ringViewportHeight.value).toBe(450);
    expect(uniforms.ringFade.value).toBe(0); // post-processing buffer: the bloom follows

    ring.onBeforeRender(fakeRenderer({ height: 960, target: null }));
    expect(uniforms.ringViewportHeight.value).toBe(960);
    expect(uniforms.ringFade.value).toBe(1); // canvas (LOW): same light as the thin tube
  });

  it('gives the glowing ring of a round arena the minimum width, and nothing else', () => {
    const round = buildArenaShell({ shape: 'cylindrical', width: 75, depth: 75, height: 30 });
    const rings = findCeilingRings(round);
    expect(rings.length).toBe(1);
    const ring = rings[0];
    expect(ring.geometry.type).toBe('TorusGeometry');
    expect(ring.userData.ringMinWidth?.ringRadius.value).toBeCloseTo(ring.geometry.parameters.radius, 10);
    expect(ring.material.customProgramCacheKey()).toBe(RING_MIN_WIDTH_PROGRAM_KEY);
    // the look of the ring itself is unchanged
    expect(ring.material.blending).toBe(THREE.AdditiveBlending);
    expect(ring.material.opacity).toBe(0.55);
    expect(ring.geometry.parameters.tube).toBe(0.05);

    const unlit = buildArenaShell({ shape: 'cylindrical', width: 75, depth: 75, height: 30, ceilingNeonEnabled: false });
    expect(findCeilingRings(unlit).every((mesh) => !mesh.userData.ringMinWidth)).toBe(true);

    const rectangular = buildArenaShell({ shape: 'rectangular', width: 50, depth: 38, height: 20 });
    const bands = findCeilingRings(rectangular);
    expect(bands.length).toBeGreaterThan(0);
    expect(bands.every((mesh) => !mesh.userData.ringMinWidth)).toBe(true);
  });
});
