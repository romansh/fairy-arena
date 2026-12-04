import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  BLOOM_PREFILTER_MAX_BLOCKS,
  getBloomPrefilterBlocks,
  getBloomPrefilterScale,
  installBloomPrefilter,
} from '../src/core/bloomPrefilter.js';
import { Renderer } from '../src/core/Renderer.js';
import { QUALITY_TIERS } from '../src/core/QualityManager.js';

function makeBloomPass() {
  return new UnrealBloomPass(new THREE.Vector2(1366, 768), 0.46, 0.4, 0.9);
}

/**
 * How much each scene pixel feeds the bright target along one axis, summed over all texels: a block
 * is read as the average of its two pixels, so each of them gets half of the block's overlap.
 */
function pixelWeights(scenePixels, brightTexels) {
  const scale = scenePixels / brightTexels;
  const weights = new Array(scenePixels).fill(0);
  for (let i = 0; i < brightTexels; i++) {
    for (const [corner, overlap] of getBloomPrefilterBlocks(i, scale)) {
      weights[corner - 1] += overlap / 2;
      if (corner < scenePixels) weights[corner] += overlap / 2;
    }
  }
  return weights;
}

describe('bloom bright-pass prefilter', () => {
  it('keeps the single stock read while a bright texel covers at most 2x2 scene pixels', () => {
    // HIGH at pixel ratio 1: the bright target is half the scene buffer
    expect(getBloomPrefilterScale(1366, 683)).toBe(0);
    expect(getBloomPrefilterScale(768, 384)).toBe(0);
    // odd sizes round the bright target up
    expect(getBloomPrefilterScale(1365, Math.round(1365 / 2))).toBe(0);
    expect(getBloomPrefilterScale(799, Math.round(799 / 2))).toBe(0);
  });

  it('measures coarser bright texels in scene pixels', () => {
    // MEDIUM: bloom at half resolution, a bright texel covers 4x4 scene pixels
    expect(getBloomPrefilterScale(768, 192)).toBe(4);
    expect(getBloomPrefilterScale(1366, 342)).toBeCloseTo(3.994, 3);
    // HIGH at pixel ratio 1.25 (bloom sized in CSS pixels): 2.5 scene pixels per texel;
    // a render target of fractional size gets a texture of the truncated size
    expect(getBloomPrefilterScale(1707.5, 683)).toBeCloseTo(1707 / 683, 10);
  });

  it('covers every texel footprint with whole 2x2 blocks of the HIGH grid', () => {
    for (const scale of [4, 1366 / 342, 2.5, 1707 / 683, 450 / 113, 6]) {
      for (let i = 0; i < 40; i++) {
        const blocks = getBloomPrefilterBlocks(i, scale);
        expect(blocks.length).toBeLessThanOrEqual(BLOOM_PREFILTER_MAX_BLOCKS);
        // the overlaps add up to the footprint: nothing is lost, nothing counted twice
        expect(blocks.reduce((sum, [, overlap]) => sum + overlap, 0)).toBeCloseTo(scale, 10);
        for (const [corner, overlap] of blocks) {
          expect(corner % 2).toBe(1); // a bilinear read on an odd pixel corner, like HIGH's
          expect(overlap).toBeGreaterThan(0);
          expect(overlap).toBeLessThanOrEqual(2);
        }
      }
    }
    // MEDIUM: exactly the four blocks of the 4x4 footprint (the stock read saw only the middle one)
    expect(getBloomPrefilterBlocks(5, 4)).toEqual([[21, 2], [23, 2]]);
  });

  it('lets every scene row reach the bloom equally, so a thin line glows the same wherever it lies', () => {
    for (const [scene, bright] of [[768, 192], [450, 113], [960, 384], [1707, 683]]) {
      const weights = pixelWeights(scene, bright);
      // ignore the last pixels where the footprint ends in a half block
      const inner = weights.slice(4, scene - 4);
      expect(Math.min(...inner)).toBeCloseTo(1, 10);
      expect(Math.max(...inner)).toBeCloseTo(1, 10);
    }
  });

  it('replaces the bright-pass material of the bloom pass and shares its uniforms with the pass', () => {
    const pass = makeBloomPass();
    const stock = pass.materialHighPassFilter;
    const prefilter = installBloomPrefilter(pass);

    expect(pass.materialHighPassFilter).toBe(prefilter.material);
    expect(pass.materialHighPassFilter).not.toBe(stock);
    // UnrealBloomPass sets the input texture and the threshold through highPassUniforms
    expect(pass.highPassUniforms).toBe(prefilter.material.uniforms);
    expect(pass.highPassUniforms.luminosityThreshold.value).toBe(0.9);
    expect(pass.highPassUniforms.smoothWidth.value).toBe(stock.uniforms.smoothWidth.value);
    expect(prefilter.material.fragmentShader).toContain(`#define MAX_BLOCKS ${BLOOM_PREFILTER_MAX_BLOCKS}`);
    expect(prefilter.material.fragmentShader).toContain('gl_FragColor = brightTap( vUv );');
  });

  it('sizes the footprint from the scene buffer and the bright target', () => {
    const pass = makeBloomPass();
    const prefilter = installBloomPrefilter(pass);
    const uniforms = prefilter.material.uniforms;

    pass.setSize(1366, 768); // HIGH, pixel ratio 1
    prefilter.update(1366, 768);
    expect(uniforms.sceneSize.value.toArray()).toEqual([1366, 768]);
    expect(uniforms.brightSize.value.toArray()).toEqual([683, 384]);
    expect(uniforms.texelScale.value.toArray()).toEqual([0, 0]);

    pass.setSize(683, 384); // MEDIUM
    prefilter.update(1366, 768);
    expect(uniforms.brightSize.value.toArray()).toEqual([342, 192]);
    expect(uniforms.texelScale.value.x).toBeCloseTo(1366 / 342, 10);
    expect(uniforms.texelScale.value.y).toBe(4);

    pass.setSize(1366, 768); // HIGH at pixel ratio 1.25
    prefilter.update(1366 * 1.25, 768 * 1.25);
    expect(uniforms.sceneSize.value.toArray()).toEqual([1707, 960]);
    expect(uniforms.texelScale.value.y).toBeCloseTo(2.5, 10);
  });

  it('is resized together with the composer by the renderer', () => {
    const calls = [];
    const bloomSizes = [];
    const renderer = Object.create(Renderer.prototype);
    renderer._composerBasePixelRatio = 1;
    renderer.renderer = { getPixelRatio: () => 1 };
    renderer._composer = {
      _pixelRatio: 1,
      renderTarget1: { width: 0, height: 0 },
      setPixelRatio(ratio) { this._pixelRatio = ratio; },
      setSize(w, h) { this.renderTarget1.width = w * this._pixelRatio; this.renderTarget1.height = h * this._pixelRatio; },
    };
    renderer._bloomPass = { setSize: (w, h) => bloomSizes.push([w, h]) };
    renderer._bloomPrefilter = { update: (w, h) => calls.push([w, h]) };

    renderer._quality = { ...QUALITY_TIERS.medium };
    renderer._syncComposerSize(1366, 768);
    expect(bloomSizes.at(-1)).toEqual([683, 384]);
    expect(calls.at(-1)).toEqual([1366, 768]);

    renderer._quality = { ...QUALITY_TIERS.high };
    renderer._syncComposerSize(800, 450);
    expect(bloomSizes.at(-1)).toEqual([800, 450]);
    expect(calls.at(-1)).toEqual([800, 450]);
  });
});
