import * as THREE from 'three';

// UnrealBloomPass finds the bright parts of the scene with one bilinear read per texel of its
// bright target, which is half the size the pass is given. That read averages the 2x2 scene pixels
// around the texel centre - every scene pixel counts once - only while the bright target is exactly
// half the scene buffer (HIGH at pixel ratio 1). On MEDIUM the bloom runs at half that size, a
// texel covers 4x4 scene pixels and the read sees only the middle 2x2: half of the pixel rows and
// columns never reach the bloom. HIGH with a pixel ratio above 1 (the bloom is sized in CSS
// pixels) skips every fifth row at 1.25. A thin bright line - the ring under the ceiling - then
// glows only where it crosses a row that is read: a string of beads that crawls as the camera
// moves.
//
// When a bright texel covers more than 2x2 scene pixels, this bright pass builds the texel from
// the 2x2 pixel blocks HIGH thresholds (blocks on the same fixed grid: corners at odd pixel
// coordinates), each weighted by the area it shares with the texel. Every scene pixel then counts
// exactly once, a thin line feeds the bloom the same amount wherever it lies, and a bright area
// stays as bright as before: the result is HIGH's bright image resampled to the coarser target.
// MEDIUM reads 4 blocks per texel, HIGH at pixel ratio 1.25 reads 4-9 (instead of 1). While a texel
// covers at most 2x2 pixels the shader takes the stock single read (same output as before).

export const BLOOM_PREFILTER_MAX_BLOCKS = 4; // per axis: up to 6 scene pixels per bright texel

/** Scene pixels per bright texel along one axis, 0 while a texel covers at most two of them. */
export function getBloomPrefilterScale(scenePixels, brightTexels) {
  const ratio = Math.floor(scenePixels) / Math.max(1, brightTexels);
  return ratio > 2.001 ? ratio : 0;
}

/**
 * Blocks of the 2x2 grid that overlap the footprint of bright texel `index` along one axis
 * (`scale` scene pixels per texel), as [corner, overlap] pairs; the overlaps add up to `scale`.
 * Mirrors the shader loop (used by the tests).
 */
export function getBloomPrefilterBlocks(index, scale) {
  const lo = index * scale;
  const hi = (index + 1) * scale;
  const blocks = [];
  for (let k = 0, corner = 2 * Math.floor(lo / 2) + 1; k < BLOOM_PREFILTER_MAX_BLOCKS && corner - 1 < hi; k++, corner += 2) {
    blocks.push([corner, Math.min(corner + 1, hi) - Math.max(corner - 1, lo)]);
  }
  return blocks;
}

const BLOOM_PREFILTER_FRAGMENT = /* glsl */`
	#define MAX_BLOCKS ${BLOOM_PREFILTER_MAX_BLOCKS}

	uniform sampler2D tDiffuse;
	uniform vec3 defaultColor;
	uniform float defaultOpacity;
	uniform float luminosityThreshold;
	uniform float smoothWidth;
	uniform vec2 sceneSize;
	uniform vec2 brightSize;
	uniform vec2 texelScale;

	varying vec2 vUv;

	vec4 brightTap( vec2 uv ) {
		vec4 texel = texture2D( tDiffuse, uv );
		float alpha = smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, luminance( texel.xyz ) );
		return mix( vec4( defaultColor.rgb, defaultOpacity ), texel, alpha );
	}

	void main() {
		if ( texelScale.x <= 0.0 || texelScale.y <= 0.0 ) {
			gl_FragColor = brightTap( vUv );
			return;
		}
		// footprint of this bright texel in scene pixels
		vec2 texelIndex = floor( vUv * brightSize );
		vec2 lo = texelIndex * texelScale;
		vec2 hi = ( texelIndex + 1.0 ) * texelScale;
		vec2 first = 2.0 * floor( lo * 0.5 ) + 1.0;
		vec4 sum = vec4( 0.0 );
		for ( int j = 0; j < MAX_BLOCKS; j ++ ) {
			float cy = first.y + 2.0 * float( j );
			if ( cy - 1.0 >= hi.y ) break;
			float wy = min( cy + 1.0, hi.y ) - max( cy - 1.0, lo.y );
			for ( int i = 0; i < MAX_BLOCKS; i ++ ) {
				float cx = first.x + 2.0 * float( i );
				if ( cx - 1.0 >= hi.x ) break;
				float wx = min( cx + 1.0, hi.x ) - max( cx - 1.0, lo.x );
				// a bilinear read exactly on the corner: the average of the 2x2 block around it
				sum += brightTap( vec2( cx, cy ) / sceneSize ) * ( wx * wy );
			}
		}
		gl_FragColor = sum / ( texelScale.x * texelScale.y );
	}
`;

/**
 * Swaps the bright-pass material of an UnrealBloomPass for the prefiltering one (same uniforms
 * plus the sizes). Call update() with the scene buffer size whenever the composer or the bloom
 * pass was resized.
 * @returns {{ material: THREE.ShaderMaterial, update(sceneWidth: number, sceneHeight: number): void }}
 */
export function installBloomPrefilter(bloomPass) {
  const stock = bloomPass.materialHighPassFilter;
  const uniforms = {
    tDiffuse: { value: null },
    luminosityThreshold: { value: stock.uniforms.luminosityThreshold.value },
    smoothWidth: { value: stock.uniforms.smoothWidth.value },
    defaultColor: { value: stock.uniforms.defaultColor.value.clone() },
    defaultOpacity: { value: stock.uniforms.defaultOpacity.value },
    sceneSize: { value: new THREE.Vector2(1, 1) },
    brightSize: { value: new THREE.Vector2(1, 1) },
    texelScale: { value: new THREE.Vector2(0, 0) },
  };
  const material = new THREE.ShaderMaterial({
    name: 'BloomPrefilterHighPass',
    uniforms,
    vertexShader: stock.vertexShader,
    fragmentShader: BLOOM_PREFILTER_FRAGMENT,
  });
  stock.dispose();
  bloomPass.materialHighPassFilter = material;
  // UnrealBloomPass writes tDiffuse and the threshold through this reference every frame.
  bloomPass.highPassUniforms = uniforms;

  return {
    material,
    update(sceneWidth, sceneHeight) {
      // A render target of fractional size gets a texture of the truncated size.
      const width = Math.max(1, Math.floor(sceneWidth));
      const height = Math.max(1, Math.floor(sceneHeight));
      const bright = bloomPass.renderTargetBright;
      uniforms.sceneSize.value.set(width, height);
      uniforms.brightSize.value.set(bright.width, bright.height);
      uniforms.texelScale.value.set(
        getBloomPrefilterScale(width, bright.width),
        getBloomPrefilterScale(height, bright.height),
      );
    },
  };
}
