import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildArenaShell } from '../src/arena/ArenaShell.js';
import {
  RING_MIN_DIAMETER_PX,
  RING_MIN_RADIUS_PX,
  RING_MIN_WIDTH_PROGRAM_KEY,
  RING_SILHOUETTE_FACTOR,
  RING_SNAP_MARGIN_PX,
  RING_SNAP_MAX_PX,
  applyRingMinScreenWidth,
  getRingPixelWeight,
  getRingRowWeight,
  getRingRows,
  getRingSnapWidening,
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
      return out.set(0, 0, Math.round(height * 16 / 9), height);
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
    expect(shader.uniforms.ringViewport).toBe(uniforms.ringViewport);
    expect(shader.uniforms.ringPairMaxSlope).toBe(uniforms.ringPairMaxSlope);
    expect(uniforms.ringRadius.value).toBe(36.81);
    expect(uniforms.ringMinRadiusPx.value).toBe(RING_MIN_RADIUS_PX);
    expect(uniforms.ringMinDiameterPx.value).toBe(RING_MIN_DIAMETER_PX);
    // the anchors exist in this three.js version, so the code really is in the shader
    expect(shader.vertexShader).toContain('transformed = ringCentre + ringOffset * ringWidening;');
    expect(shader.vertexShader).toContain('uniform vec4 ringViewport;');
    expect(shader.vertexShader).toContain('vRingRows = ringDiameter / max( abs( ringDir.x ), abs( ringDir.y ) );');
    expect(shader.fragmentShader).toContain('float ringRow = abs( floor( ringMinor + 0.5 ) );');
    expect(shader.fragmentShader).toContain('varying vec2 vRingCentre;');
    expect(shader.vertexShader).toContain('ringModelView = modelViewMatrix * instanceMatrix;');
    expect(shader.vertexShader.indexOf('#include <begin_vertex>')).toBeLessThan(shader.vertexShader.indexOf('ringWidening'));
    expect(shader.vertexShader.indexOf('ringWidening')).toBeLessThan(shader.vertexShader.indexOf('#include <project_vertex>'));
    expect(shader.fragmentShader).toContain('diffuseColor.a *= vRingAlpha;');
    expect(shader.fragmentShader).toContain('diffuseColor.a *= ringWeight;');
    expect(shader.fragmentShader.indexOf('#include <color_fragment>')).toBeLessThan(shader.fragmentShader.indexOf('ringWeight'));
    expect(ring.material.customProgramCacheKey()).toBe(RING_MIN_WIDTH_PROGRAM_KEY);
  });

  it('reads the pixel height of the current target and fades only when drawing to the canvas', () => {
    const ring = makeRing();
    const uniforms = applyRingMinScreenWidth(ring, { ringRadius: 36.81 });

    ring.onBeforeRender(fakeRenderer({ height: 450, target: { isWebGLRenderTarget: true } }));
    expect(uniforms.ringViewport.value.toArray()).toEqual([0, 0, 800, 450]);
    expect(uniforms.ringFade.value).toBe(0); // post-processing buffer: drawn as a snapped line

    ring.onBeforeRender(fakeRenderer({ height: 960, target: null }));
    expect(uniforms.ringViewport.value.w).toBe(960);
    expect(uniforms.ringFade.value).toBe(1); // canvas (LOW): same light as the thin tube
  });

  it('gives the glowing ring of a round arena the minimum width, and nothing else', () => {
    const round = buildArenaShell({ shape: 'cylindrical', width: 75, depth: 75, height: 30 });
    const rings = findCeilingRings(round);
    expect(rings.length).toBe(1);
    const ring = rings[0];
    expect(ring.geometry.type).toBe('TorusGeometry');
    // one closed ring: no overlapping arcs that glow twice as bright
    expect(ring.count).toBe(1);
    expect(ring.geometry.parameters.arc).toBeCloseTo(Math.PI * 2, 10);
    // drawn after the glass wall and ceiling it hangs inside of
    expect(ring.renderOrder).toBe(1);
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

// Pixel values of a snapped line in a window of `columns` x `rows` pixels (y up, centres at .5).
function rasterize({ centreY, slope = 0, rows, columns = 16, height = 12 }) {
  const dir = { x: 1, y: slope };
  const centre = { x: 0, y: centreY };
  const image = [];
  for (let y = 0; y < height; y++) {
    const line = [];
    for (let x = 0; x < columns; x++) line.push(getRingPixelWeight(x + 0.5, y + 0.5, { centre, dir, rows }));
    image.push(line);
  }
  return image;
}

// The bloom's bright pass on HIGH: the average of every 2x2 block, passed with its whole value when
// it is above the threshold (the line adds `light` per fully lit pixel to a background `bg`).
function bloomInput(image, { bg = 0.7, light = 0.92, threshold = 0.9 } = {}) {
  let total = 0;
  for (let y = 0; y + 1 < image.length; y += 2) {
    for (let x = 0; x + 1 < image[0].length; x += 2) {
      const mean = bg + light * (image[y][x] + image[y][x + 1] + image[y + 1][x] + image[y + 1][x + 1]) / 4;
      if (mean > threshold) total += mean;
    }
  }
  return total;
}

describe('ceiling ring drawn as a snapped line into the post-processing buffer', () => {
  it('splits the light of a line around its middle row, the weights adding up to the light', () => {
    for (const rows of [1, 1.2, 1.5, 2, 2.7, 3, 4.4]) {
      let sum = 0;
      for (let j = -4; j <= 4; j++) sum += getRingRowWeight(j, rows);
      expect(sum).toBeCloseTo(rows, 10);
      expect(getRingRowWeight(-1, rows)).toBe(getRingRowWeight(1, rows));
    }
    expect(getRingRowWeight(0, 0.5)).toBe(0.5);
    expect(getRingRowWeight(1, 1)).toBe(0);
    expect(getRingRowWeight(1, 1.2)).toBeCloseTo(0.1, 10);
  });

  it('carries at least the minimum light, more per column on a slope', () => {
    expect(getRingRows(0.4, 1, 0)).toBe(RING_MIN_DIAMETER_PX);
    expect(getRingRows(3, 1, 0)).toBe(3);
    expect(getRingRows(0.4, 1, 1)).toBeCloseTo(RING_MIN_DIAMETER_PX * Math.SQRT2, 10);
    expect(getRingRows(2, 0, -5)).toBe(2); // steep: per row instead of per column
  });

  it('puts the same light into every column wherever the centre line falls', () => {
    for (const rows of [1.2, 1.5, 2.3]) {
      const sums = [];
      for (let offset = 0; offset < 1; offset += 0.0625) {
        const image = rasterize({ centreY: 6 + offset, rows });
        for (let x = 0; x < image[0].length; x++) sums.push(image.reduce((sum, line) => sum + line[x], 0));
      }
      for (const sum of sums) expect(sum).toBeCloseTo(rows, 10);
    }
  });

  it('feeds the bloom the same input wherever the centre line falls', () => {
    // a natural tube 1.2 px wide (no snapping) covers one or two rows: its bloom input doubles
    const natural = (centreY) => {
      const image = [];
      for (let y = 0; y < 12; y++) image.push(new Array(16).fill(Math.abs(y + 0.5 - centreY) < 0.6 ? 1 : 0));
      return bloomInput(image);
    };
    const naturalInputs = [6.1, 6.5, 6.95, 7.0].map(natural);
    expect(Math.max(...naturalInputs) / Math.min(...naturalInputs)).toBeGreaterThan(1.5);

    for (const rows of [1.2, 1.5, 2.6]) {
      const inputs = [];
      for (let offset = 0; offset < 2; offset += 0.125) inputs.push(bloomInput(rasterize({ centreY: 5 + offset, rows })));
      expect(Math.max(...inputs) / Math.min(...inputs)).toBeCloseTo(1, 10);
    }
  });

  it('steps a shallow line one row at a time, per pair of columns', () => {
    const image = rasterize({ centreY: 4.2, slope: 0.21, rows: 1, columns: 24 });
    const middleRows = [];
    for (let x = 0; x < 24; x++) middleRows.push(image.findIndex((line) => line[x] === 1));
    for (let x = 0; x < 24; x += 2) expect(middleRows[x + 1]).toBe(middleRows[x]);
    for (let x = 1; x < 24; x++) expect(Math.abs(middleRows[x] - middleRows[x - 1])).toBeLessThanOrEqual(1);
    expect(middleRows[23]).toBeGreaterThan(middleRows[0]);
    // with whole pairs, a step never splits a 2x2 block of the bloom: same input as a flat line
    const flat = bloomInput(rasterize({ centreY: 4.5, rows: 1.2, columns: 24 }));
    expect(bloomInput(rasterize({ centreY: 4.2, slope: 0.21, rows: 1.2, columns: 24 }))).toBeCloseTo(flat, 10);
  });

  it('widens the tube to cover the snapped rows, and no more once it is wide', () => {
    // far: the minimum light plus the margin, over the octagon's silhouette
    const far = 0.3;
    expect(getRingSnapWidening(far) * far * RING_SILHOUETTE_FACTOR)
      .toBeCloseTo(0.5 * RING_MIN_DIAMETER_PX + RING_SNAP_MARGIN_PX, 10);
    // wide enough: the margin has faded out where the snapping ends
    expect(getRingSnapWidening(RING_SNAP_MAX_PX / 2)).toBeCloseTo(1 / RING_SILHOUETTE_FACTOR, 10);
    expect(getRingSnapWidening(100)).toBeGreaterThanOrEqual(1);
  });
});
