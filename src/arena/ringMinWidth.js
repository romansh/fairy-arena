import * as THREE from 'three';

// The glowing ring under the ceiling of a round arena is a 10 cm tube 35-75 m from the camera:
// on screen it is 0.4-1.1 px wide, depending on the distance and the viewport. The scene is drawn
// into the post-processing buffer without anti-aliasing, so how many pixel rows the tube covers in
// a column depends on where its centre line falls between two pixel centres: a line just over one
// pixel wide covers one row over long runs and two rows over shorter ones. The bloom makes it
// worse: its bright pass thresholds 2x2 pixel blocks and passes a block with its whole colour, so a
// two-row run glows about twice as much as a one-row run, or not, depending on whether the two rows
// share a block. On screen: thick glowing dashes joined by thin lines (play-test feedback).
//
// Into the post-processing buffer the tube is therefore drawn as a pixel-snapped line that carries
// the same light in every column, wherever its centre falls:
// - The vertex shader projects the centre line to the screen (its point and direction in pixels),
//   computes how many pixel rows of light the line carries per column (its width, at least
//   RING_MIN_DIAMETER_PX, divided by the cosine of its slope) and widens the tube so the geometry
//   covers them, plus a margin.
// - The fragment shader finds the pixel row nearest to the centre line (the column, for a steep
//   line), lights it fully and the rows on both sides symmetrically with what is left
//   (getRingRowWeight). The profile is symmetric around a whole row, so its two halves fall into
//   the bloom's 2x2 blocks the same way whatever the parity of that row: the bloom gets the same
//   input everywhere along the line.
// - A shallow line steps one row at a time; the row is picked once per pair of columns (the
//   bloom's blocks are two pixels wide), so a step never splits a block between two rows.
// Beyond RING_SNAP_MAX_PX the tube is drawn as it is (it is wide enough not to break up); the
// margin fades out before that so nothing jumps where the snapping ends.
//
// Drawn straight into the canvas (LOW tier: no post-processing, MSAA canvas, no bloom) the tube
// is only kept at least RING_MIN_RADIUS_PX wide and faded by the widening, so it carries the same
// light as before and the canvas' MSAA smooths it.

export const RING_MIN_RADIUS_PX = 0.6; // canvas (LOW)
export const RING_MIN_DIAMETER_PX = 1.2; // post-processing buffer: at least the light of the 0.6 px radius tube
export const RING_SNAP_MAX_PX = 24; // tube diameter up to which it is drawn as a snapped line
export const RING_SNAP_MARGIN_PX = 1.5; // geometry margin around the snapped rows
export const RING_SNAP_MIN_DEPTH = 0.75; // metres: closer than this the tube is drawn as it is
export const RING_PAIR_MAX_SLOPE = 0.5; // shallower lines step per pair of columns
export const RING_SILHOUETTE_FACTOR = 0.92; // the octagonal tube's silhouette is at least 0.92 of its radius
export const RING_MIN_WIDTH_PROGRAM_KEY = 'arena-ring-min-width-v2';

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

/**
 * Rows of light a snapped line carries per column (per row for a steep line): its width, at least
 * `minDiameterPx`, over the cosine of its slope. `dirX`, `dirY`: its direction on screen.
 */
export function getRingRows(diameterPx, dirX, dirY, minDiameterPx = RING_MIN_DIAMETER_PX) {
  const length = Math.hypot(dirX, dirY) || 1;
  const major = Math.max(Math.abs(dirX), Math.abs(dirY)) / length;
  return Math.max(diameterPx, minDiameterPx) / Math.max(1e-6, major);
}

/**
 * Light of pixel row `j` of a snapped line (0 = the row nearest to the centre line, then outwards
 * on both sides), for a line carrying `rows` rows of light: the middle row first, the rest split
 * evenly between both sides. The weights add up to `rows`.
 */
export function getRingRowWeight(j, rows) {
  const offset = Math.abs(Math.round(j));
  if (offset === 0) return Math.min(rows, 1);
  return Math.min(1, Math.max(0, 0.5 * (rows - 1) - (offset - 1)));
}

/** Geometry widening that covers a snapped line of `rows` rows (see the vertex shader). */
export function getRingSnapWidening(radiusPx, minDiameterPx = RING_MIN_DIAMETER_PX) {
  const diameterPx = 2 * radiusPx;
  const diameter = Math.max(diameterPx, minDiameterPx);
  const fadeStart = (2 / 3) * RING_SNAP_MAX_PX;
  const t = Math.min(1, Math.max(0, (diameterPx - fadeStart) / (RING_SNAP_MAX_PX - fadeStart)));
  const margin = RING_SNAP_MARGIN_PX * (1 - t * t * (3 - 2 * t));
  return Math.max(1, (0.5 * diameter + margin) / (RING_SILHOUETTE_FACTOR * Math.max(1e-6, radiusPx)));
}

/**
 * Light of the pixel whose centre is (`x`, `y`) (window pixels, centres at .5) for a snapped line
 * through `centre` with direction `dir`, carrying `rows` rows per column. Mirrors the fragment
 * shader; used by the tests.
 */
export function getRingPixelWeight(x, y, { centre, dir, rows, pairMaxSlope = RING_PAIR_MAX_SLOPE }) {
  const length = Math.hypot(dir.x, dir.y) || 1;
  const dx = dir.x / length;
  const dy = dir.y / length;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const major = horizontal ? dx : dy;
  const minorPerMajor = (horizontal ? dy : dx) / major;
  const relX = x - centre.x;
  const relY = y - centre.y;
  // distance along the minor axis from the pixel centre to the line
  let minor = horizontal ? relY - relX * minorPerMajor : relX - relY * minorPerMajor;
  if (Math.abs(minorPerMajor) <= pairMaxSlope) {
    // measured at the middle of the pixel pair instead, so both pixels of a pair pick the same row
    const along = horizontal ? x : y;
    const pairMiddle = Math.floor((along - 0.5) * 0.5) * 2 + 1;
    minor -= (pairMiddle - along) * minorPerMajor;
  }
  const j = Math.floor(minor + 0.5);
  return getRingRowWeight(j, rows);
}

// Same maths as the helpers above. The torus lies in its local XY plane around the origin, so the
// centre line point of a vertex is its XY direction at the ring radius.
const RING_VERTEX_GLSL = /* glsl */`
	{
		vec3 ringCentre = vec3( normalize( position.xy ) * ringRadius, 0.0 );
		vec3 ringOffset = position - ringCentre;
		vec3 ringTangent = vec3( - ringCentre.y, ringCentre.x, 0.0 ) / max( 1e-6, ringRadius );
		mat4 ringModelView = modelViewMatrix;
		#ifdef USE_INSTANCING
			ringModelView = modelViewMatrix * instanceMatrix;
		#endif
		vec4 ringCentreView = ringModelView * vec4( ringCentre, 1.0 );
		float ringDepth = isPerspectiveMatrix( projectionMatrix ) ? max( 1e-4, - ringCentreView.z ) : 1.0;
		float ringRadiusPx = length( ( ringModelView * vec4( ringOffset, 0.0 ) ).xyz ) * projectionMatrix[ 1 ][ 1 ] * 0.5 * ringViewport.w / ringDepth;
		float ringWidening = 1.0;
		vRingAlpha = 1.0;
		vRingSnap = 0.0;
		vRingCentre = vec2( 0.0 );
		vRingDir = vec2( 1.0, 0.0 );
		vRingRows = 1.0;
		if ( ringFade > 0.5 ) {
			ringWidening = max( 1.0, ringMinRadiusPx / max( 1e-6, ringRadiusPx ) );
			vRingAlpha = 1.0 / ringWidening;
		} else if ( - ringCentreView.z > ringSnapMinDepth && 2.0 * ringRadiusPx < ringSnapMaxPx ) {
			vec3 ringTangentView = ( ringModelView * vec4( ringTangent, 0.0 ) ).xyz;
			vec4 ringClip0 = projectionMatrix * ringCentreView;
			vec4 ringClip1 = projectionMatrix * vec4( ringCentreView.xyz + ringTangentView * ( 0.01 * ringDepth ), 1.0 );
			vec2 ringPx0 = ringViewport.xy + ( ringClip0.xy / ringClip0.w * 0.5 + 0.5 ) * ringViewport.zw;
			vec2 ringPx1 = ringViewport.xy + ( ringClip1.xy / ringClip1.w * 0.5 + 0.5 ) * ringViewport.zw;
			vec2 ringDir = ringPx1 - ringPx0;
			float ringDirLength = length( ringDir );
			ringDir = ringDirLength > 1e-6 ? ringDir / ringDirLength : vec2( 1.0, 0.0 );
			float ringDiameter = max( 2.0 * ringRadiusPx, ringMinDiameterPx );
			float ringMargin = ringSnapMarginPx * ( 1.0 - smoothstep( ringSnapMaxPx * 2.0 / 3.0, ringSnapMaxPx, 2.0 * ringRadiusPx ) );
			ringWidening = max( 1.0, ( 0.5 * ringDiameter + ringMargin ) / ( ${RING_SILHOUETTE_FACTOR.toFixed(2)} * max( 1e-6, ringRadiusPx ) ) );
			vRingRows = ringDiameter / max( abs( ringDir.x ), abs( ringDir.y ) );
			vRingCentre = ringPx0;
			vRingDir = ringDir;
			vRingSnap = 1.0;
		}
		transformed = ringCentre + ringOffset * ringWidening;
	}
`;

const RING_FRAGMENT_GLSL = /* glsl */`
	if ( vRingSnap > 0.5 ) {
		vec2 ringDir = normalize( vRingDir );
		bool ringHorizontal = abs( ringDir.x ) >= abs( ringDir.y );
		float ringMinorPerMajor = ringHorizontal ? ringDir.y / ringDir.x : ringDir.x / ringDir.y;
		vec2 ringRel = gl_FragCoord.xy - vRingCentre;
		float ringMinor = ringHorizontal ? ringRel.y - ringRel.x * ringMinorPerMajor : ringRel.x - ringRel.y * ringMinorPerMajor;
		if ( abs( ringMinorPerMajor ) <= ringPairMaxSlope ) {
			float ringAlong = ringHorizontal ? gl_FragCoord.x : gl_FragCoord.y;
			float ringPairMiddle = floor( ( ringAlong - 0.5 ) * 0.5 ) * 2.0 + 1.0;
			ringMinor -= ( ringPairMiddle - ringAlong ) * ringMinorPerMajor;
		}
		float ringRow = abs( floor( ringMinor + 0.5 ) );
		float ringWeight = ringRow < 0.5
			? min( vRingRows, 1.0 )
			: clamp( 0.5 * ( vRingRows - 1.0 ) - ( ringRow - 1.0 ), 0.0, 1.0 );
		diffuseColor.a *= ringWeight;
	} else {
		diffuseColor.a *= vRingAlpha;
	}
`;

const RING_VARYINGS = 'varying float vRingAlpha;\nvarying float vRingSnap;\nvarying vec2 vRingCentre;\nvarying vec2 vRingDir;\nvarying float vRingRows;';

/**
 * Patches the (unlit, additive) material of a torus ring - a mesh or an instanced mesh of torus
 * arcs, all of radius `ringRadius` - so the tube neither breaks up nor turns into dashes on screen
 * (see the top of this file). The viewport and the target (canvas or post-processing buffer) are
 * read right before the ring is drawn.
 * @returns {object} the shader uniforms
 */
export function applyRingMinScreenWidth(mesh, {
  ringRadius,
  minRadiusPx = RING_MIN_RADIUS_PX,
  minDiameterPx = RING_MIN_DIAMETER_PX,
} = {}) {
  const material = mesh.material;
  const uniforms = {
    ringRadius: { value: ringRadius },
    ringMinRadiusPx: { value: minRadiusPx },
    ringMinDiameterPx: { value: minDiameterPx },
    ringSnapMaxPx: { value: RING_SNAP_MAX_PX },
    ringSnapMarginPx: { value: RING_SNAP_MARGIN_PX },
    ringSnapMinDepth: { value: RING_SNAP_MIN_DEPTH },
    ringPairMaxSlope: { value: RING_PAIR_MAX_SLOPE },
    ringViewport: { value: new THREE.Vector4(0, 0, 1280, 720) }, // set before every draw
    ringFade: { value: 0 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform float ringRadius;\nuniform float ringMinRadiusPx;\nuniform float ringMinDiameterPx;\nuniform float ringSnapMaxPx;\nuniform float ringSnapMarginPx;\nuniform float ringSnapMinDepth;\nuniform vec4 ringViewport;\nuniform float ringFade;\n${RING_VARYINGS}`,
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${RING_VERTEX_GLSL}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float ringPairMaxSlope;\n${RING_VARYINGS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${RING_FRAGMENT_GLSL}`);
  };
  material.customProgramCacheKey = () => RING_MIN_WIDTH_PROGRAM_KEY;
  material.needsUpdate = true;

  mesh.onBeforeRender = (renderer) => {
    // Pixels of whatever is being drawn into: the post-processing buffer or the canvas.
    renderer.getCurrentViewport(uniforms.ringViewport.value);
    uniforms.ringViewport.value.w = Math.max(1, uniforms.ringViewport.value.w);
    uniforms.ringFade.value = renderer.getRenderTarget() === null ? 1 : 0;
  };
  mesh.userData.ringMinWidth = uniforms;
  return uniforms;
}
