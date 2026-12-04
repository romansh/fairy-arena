import * as THREE from 'three';

// The glowing ring under the ceiling of a round arena is a 10 cm tube 35-75 m from the camera:
// on screen it is 0.4-1.1 px wide, depending on the distance and the viewport. The scene is drawn
// into the post-processing buffer without anti-aliasing, so a tube thinner than a pixel misses
// whole pixel columns: the line breaks into dashes, the bloom glows only on the dashes, and the
// pattern crawls along the ring as the camera moves.
//
// The vertex shader keeps the tube at least RING_MIN_RADIUS_PX on screen: where it would be
// thinner, the tube is widened around its centre line (0.6 px radius = a silhouette of 1.1-1.2 px,
// so no pixel column is left out). Where it is already that wide - closer than ~20 m in an
// 800x450 view, ~35 m at 1366x768 - nothing changes.
//
// Fade: drawn straight into the canvas (LOW tier: no post-processing, MSAA canvas, no bloom) the
// widened tube is faded by the widening, so it carries the same light as before and only stops
// flickering. Into the post-processing buffer it keeps its full strength: the bloom's bright pass
// passes a pixel only above its threshold, a faded line would drop under it and the glow would
// break up again. At full strength the far ring reads as the 1-px line a large screen shows today.

export const RING_MIN_RADIUS_PX = 0.6;
export const RING_MIN_WIDTH_PROGRAM_KEY = 'arena-ring-min-width-v1';

/** On-screen radius in pixels of a tube of radius `tubeRadius` seen at view depth `depth`. */
export function getTubeRadiusPx(tubeRadius, depth, projectionScaleY, viewportHeight) {
  return tubeRadius * projectionScaleY * 0.5 * viewportHeight / Math.max(1e-4, depth);
}

/** Factor the tube radius is scaled by so it is at least `minRadiusPx` on screen (1 = as is). */
export function getTubeWidening(radiusPx, minRadiusPx = RING_MIN_RADIUS_PX) {
  return Math.max(1, minRadiusPx / Math.max(1e-6, radiusPx));
}

/** Alpha factor of a widened tube: the inverse widening when faded (same light), else 1. */
export function getTubeAlpha(widening, fade) {
  return fade ? 1 / widening : 1;
}

// Same maths as the helpers above. The torus lies in its local XY plane around the origin, so the
// centre line point of a vertex is its XY direction at the ring radius.
const RING_VERTEX_GLSL = /* glsl */`
	{
		vec3 ringCentre = vec3( normalize( position.xy ) * ringRadius, 0.0 );
		vec3 ringOffset = position - ringCentre;
		mat4 ringModelView = modelViewMatrix;
		#ifdef USE_INSTANCING
			ringModelView = modelViewMatrix * instanceMatrix;
		#endif
		vec4 ringCentreView = ringModelView * vec4( ringCentre, 1.0 );
		float ringDepth = isPerspectiveMatrix( projectionMatrix ) ? max( 1e-4, - ringCentreView.z ) : 1.0;
		float ringRadiusPx = length( ( ringModelView * vec4( ringOffset, 0.0 ) ).xyz ) * projectionMatrix[ 1 ][ 1 ] * 0.5 * ringViewportHeight / ringDepth;
		float ringWidening = max( 1.0, ringMinRadiusPx / max( 1e-6, ringRadiusPx ) );
		transformed = ringCentre + ringOffset * ringWidening;
		vRingAlpha = mix( 1.0, 1.0 / ringWidening, ringFade );
	}
`;

/**
 * Patches the (unlit, additive) material of a torus ring - a mesh or an instanced mesh of torus
 * arcs, all of radius `ringRadius` - so the tube stays at least `minRadiusPx` wide on screen.
 * The viewport height and the fade switch are read right before the ring is drawn.
 * @returns {object} the shader uniforms
 */
export function applyRingMinScreenWidth(mesh, { ringRadius, minRadiusPx = RING_MIN_RADIUS_PX } = {}) {
  const material = mesh.material;
  const uniforms = {
    ringRadius: { value: ringRadius },
    ringMinRadiusPx: { value: minRadiusPx },
    ringViewportHeight: { value: 720 }, // set before every draw
    ringFade: { value: 0 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float ringRadius;\nuniform float ringMinRadiusPx;\nuniform float ringViewportHeight;\nuniform float ringFade;\nvarying float vRingAlpha;',
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${RING_VERTEX_GLSL}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRingAlpha;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.a *= vRingAlpha;');
  };
  material.customProgramCacheKey = () => RING_MIN_WIDTH_PROGRAM_KEY;
  material.needsUpdate = true;

  const viewport = new THREE.Vector4();
  mesh.onBeforeRender = (renderer) => {
    // Pixels of whatever is being drawn into: the post-processing buffer or the canvas.
    renderer.getCurrentViewport(viewport);
    uniforms.ringViewportHeight.value = Math.max(1, viewport.w);
    uniforms.ringFade.value = renderer.getRenderTarget() === null ? 1 : 0;
  };
  mesh.userData.ringMinWidth = uniforms;
  return uniforms;
}
