import * as THREE from 'three';
import { normalizeArenaConfig } from '../core/ArenaConfig.js';

// A grid that fades in on the arena wall around the point nearest to the player's fairy, so a
// player flying at the wall can read the distance (the glass wall alone is a flat lilac surface).
// It lives in the wall material's shader (a few uniforms, no extra mesh), so the order of the
// transparent glass wall, tree trunks and stripes is untouched, and with the strength at zero
// the wall renders exactly as before.

export const WALL_GRID_REVEAL_DISTANCE = 13; // the grid starts to show this close to the wall
export const WALL_GRID_FULL_DISTANCE = 2.5; // full strength from here on
export const WALL_GRID_SPOT_RADIUS = 9.5; // radius of the grid patch on the wall
// Same pitch, line width and colour as the floor grid at the wall base (sky-panels texture:
// 3 px blue lines every 64 px, about 2.2 world units per cell).
export const WALL_GRID_CELL_SIZE = 2.2;
const WALL_GRID_LINE_HALF_WIDTH = 0.025; // in cells
// Up close a line of that width is a bar a dozen pixels thick. The crisp core of a line is never
// wider than this many pixels on screen (each side), and a soft band of the same colour, fixed in
// wall units, carries the rest: the grid still grows as the wall comes nearer, but as light in
// the glass rather than as drawn bars.
const WALL_GRID_CORE_MAX_HALF_PX = 1.1;
const WALL_GRID_HALO_HALF_WIDTH = 0.085; // in cells
const WALL_GRID_HALO_ALPHA = 0.3; // share of the line's own opacity at the line, falling off squared
// Linear colour of the floor grid lines as they end up on screen (the game writes linear
// values to the canvas), slightly brighter so they read on the pale glass.
const WALL_GRID_LINE_COLOR = new THREE.Color().setRGB(0.36, 0.44, 0.82, THREE.LinearSRGBColorSpace);
const WALL_GRID_MAX_ALPHA = 0.85;
const WALL_GRID_FADE_RATE = 9; // 1/s, how fast the strength follows its target

/** 0 beyond the reveal distance, 1 close to the wall, smooth in between. */
export function getWallGridStrength(distance) {
  if (!Number.isFinite(distance)) return 0;
  return 1 - THREE.MathUtils.smoothstep(distance, WALL_GRID_FULL_DISTANCE, WALL_GRID_REVEAL_DISTANCE);
}

/**
 * Nearest point of the drawn wall to `position` (world space) and the distance to it.
 * Round arenas: the cylinder (an ellipse in plan for width != depth, approximated radially);
 * rectangular arenas: the nearest of the four walls. The height is clamped to the wall.
 */
export function computeWallProximity(arenaConfig, position, target = {}) {
  const config = normalizeArenaConfig(arenaConfig);
  const offset = config.visualOffset;
  const halfWidth = Math.max(0.5, config.width * 0.5);
  const halfDepth = Math.max(0.5, config.depth * 0.5);
  const localX = position.x - offset.x;
  const localZ = position.z - offset.z;
  const wallHeight = config.shape === 'rectangular' || config.shape === 'cylindrical'
    ? config.height
    : Math.max(0.25, Math.min(config.roundingStartHeight, config.height));
  const y = THREE.MathUtils.clamp(position.y - offset.y, 0, wallHeight);
  let wallX;
  let wallZ;
  if (config.shape === 'rectangular') {
    const gapX = halfWidth - Math.abs(localX);
    const gapZ = halfDepth - Math.abs(localZ);
    if (gapX < gapZ) {
      wallX = Math.sign(localX || 1) * halfWidth;
      wallZ = THREE.MathUtils.clamp(localZ, -halfDepth, halfDepth);
    } else {
      wallX = THREE.MathUtils.clamp(localX, -halfWidth, halfWidth);
      wallZ = Math.sign(localZ || 1) * halfDepth;
    }
  } else {
    const radial = Math.sqrt((localX * localX) / (halfWidth * halfWidth) + (localZ * localZ) / (halfDepth * halfDepth));
    if (radial < 1e-6) {
      wallX = halfWidth;
      wallZ = 0;
    } else {
      wallX = localX / radial;
      wallZ = localZ / radial;
    }
  }
  target.x = wallX + offset.x;
  target.y = y + offset.y;
  target.z = wallZ + offset.z;
  const dx = target.x - position.x;
  const dy = target.y - position.y;
  const dz = target.z - position.z;
  target.distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
  return target;
}

const VERTEX_PARS = /* glsl */`
varying vec3 vWallGridWorld;
`;
const VERTEX_MAIN = /* glsl */`
	vWallGridWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
`;
const FRAGMENT_PARS = /* glsl */`
varying vec3 vWallGridWorld;
uniform float wallGridStrength;
uniform vec3 wallGridCenter;
uniform vec4 wallGridShape; // xy: arena centre (x, z), z: radians per cell (round), w: 1 = rectangular
uniform vec2 wallGridHalfExtents;
uniform float wallGridAngleOrigin;
uniform float wallGridCell;
uniform float wallGridSpotRadius;
uniform vec3 wallGridColor;
uniform float wallGridAlpha;
`;
// After <opaque_fragment>: gl_FragColor holds the lit wall colour; fog follows afterwards.
const FRAGMENT_MAIN = /* glsl */`
	if ( wallGridStrength > 0.0 ) {
		float wallGridSpot = 1.0 - smoothstep( wallGridSpotRadius * 0.3, wallGridSpotRadius, distance( vWallGridWorld, wallGridCenter ) );
		float wallGridMask = wallGridSpot * wallGridStrength;
		if ( wallGridMask > 0.0 ) {
			vec2 wallGridRel = vWallGridWorld.xz - wallGridShape.xy;
			float wallGridAlong;
			if ( wallGridShape.w > 0.5 ) {
				// rectangular: along x on the north / south walls, along z on the east / west walls
				bool sideWall = abs( wallGridRel.x ) * wallGridHalfExtents.y > abs( wallGridRel.y ) * wallGridHalfExtents.x;
				wallGridAlong = ( sideWall ? wallGridRel.y : wallGridRel.x ) / wallGridCell;
			} else {
				// round: angle in cells, measured from the cell boundary nearest to the grid patch,
				// so the atan seam (+-180 degrees from there) lies on the far side of the arena
				float c = cos( wallGridAngleOrigin );
				float s = sin( wallGridAngleOrigin );
				vec2 r = vec2( wallGridRel.x * c + wallGridRel.y * s, wallGridRel.y * c - wallGridRel.x * s );
				wallGridAlong = atan( r.y, r.x ) / wallGridShape.z;
			}
			vec2 wallGridUv = vec2( wallGridAlong, vWallGridWorld.y / wallGridCell );
			vec2 wallGridDist = abs( fract( wallGridUv - 0.5 ) - 0.5 );
			vec2 wallGridWidth = min( fwidth( wallGridUv ), vec2( 0.25 ) );
			vec2 wallGridCore = min( vec2( ${WALL_GRID_LINE_HALF_WIDTH.toFixed(4)} ), wallGridWidth * ${WALL_GRID_CORE_MAX_HALF_PX.toFixed(2)} );
			vec2 wallGridLines = 1.0 - smoothstep( wallGridCore, wallGridCore + wallGridWidth * 1.25, wallGridDist );
			vec2 wallGridHalo = 1.0 - smoothstep( vec2( 0.0 ), vec2( ${WALL_GRID_HALO_HALF_WIDTH.toFixed(4)} ), wallGridDist );
			wallGridLines = max( wallGridLines, wallGridHalo * wallGridHalo * ${WALL_GRID_HALO_ALPHA.toFixed(2)} );
			// lines thinner than a pixel fade out instead of shimmering
			wallGridLines *= 1.0 - smoothstep( vec2( 0.12 ), vec2( 0.3 ), wallGridWidth );
			// the line is laid over the (semi-transparent) glass: "over" compositing, so a fading
			// line fades to the glass as it would look without it, not to a more opaque glass
			float wallGridLine = max( wallGridLines.x, wallGridLines.y ) * wallGridMask * wallGridAlpha;
			float wallGridGlassAlpha = gl_FragColor.a;
			float wallGridOutAlpha = wallGridGlassAlpha + wallGridLine - wallGridGlassAlpha * wallGridLine;
			gl_FragColor.rgb = ( wallGridColor * wallGridLine + gl_FragColor.rgb * wallGridGlassAlpha * ( 1.0 - wallGridLine ) ) / max( wallGridOutAlpha, 1e-4 );
			gl_FragColor.a = wallGridOutAlpha;
		}
	}
`;

/**
 * Wall grid state of one arena shell: shared uniforms patched into the wall material and the
 * per-frame update from the player's position.
 */
export class WallProximityGrid {
  constructor(arenaConfig) {
    this.config = normalizeArenaConfig(arenaConfig);
    const config = this.config;
    const halfWidth = Math.max(0.5, config.width * 0.5);
    const halfDepth = Math.max(0.5, config.depth * 0.5);
    const rectangular = config.shape === 'rectangular';
    // Round walls: a whole number of cells around, close to the floor grid's pitch.
    const circumference = Math.PI * 2 * Math.sqrt((halfWidth * halfWidth + halfDepth * halfDepth) * 0.5);
    const cellCount = Math.max(8, Math.round(circumference / WALL_GRID_CELL_SIZE));
    this._cellAngle = (Math.PI * 2) / cellCount;
    this.uniforms = {
      wallGridStrength: { value: 0 },
      wallGridCenter: { value: new THREE.Vector3() },
      wallGridShape: { value: new THREE.Vector4(config.visualOffset.x, config.visualOffset.z, this._cellAngle, rectangular ? 1 : 0) },
      wallGridHalfExtents: { value: new THREE.Vector2(halfWidth, halfDepth) },
      wallGridAngleOrigin: { value: 0 },
      wallGridCell: { value: WALL_GRID_CELL_SIZE },
      wallGridSpotRadius: { value: WALL_GRID_SPOT_RADIUS },
      wallGridColor: { value: WALL_GRID_LINE_COLOR.clone() },
      wallGridAlpha: { value: WALL_GRID_MAX_ALPHA },
    };
    this._proximity = { x: 0, y: 0, z: 0, distance: Infinity };
    this.targetStrength = 0;
  }

  /** Adds the grid to a wall material (once). */
  patchMaterial(material) {
    if (!material || material.userData?.wallProximityGrid) return material;
    const uniforms = this.uniforms;
    const previous = material.onBeforeCompile;
    material.userData.wallProximityGrid = this;
    material.onBeforeCompile = (shader, renderer) => {
      previous?.call(material, shader, renderer);
      // The same uniform objects every time: three.js builds a fresh uniforms object for each
      // new program variant (other quality tier), and all of them must follow the updates.
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_MAIN}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${FRAGMENT_MAIN}`);
    };
    const previousKey = Object.prototype.hasOwnProperty.call(material, 'customProgramCacheKey')
      ? material.customProgramCacheKey.bind(material)
      : null;
    material.customProgramCacheKey = () => (previousKey ? `${previousKey()}|` : '') + 'wall-proximity-grid-v2';
    material.needsUpdate = true;
    return material;
  }

  /**
   * @param {{x:number,y:number,z:number}|null} position the player's fairy, or null (no grid)
   * @param {number} dt seconds since the last update
   */
  update(position, dt = 1 / 60) {
    let target = 0;
    if (position) {
      const proximity = computeWallProximity(this.config, position, this._proximity);
      target = getWallGridStrength(proximity.distance);
      if (target > 0) {
        this.uniforms.wallGridCenter.value.set(proximity.x, proximity.y, proximity.z);
        const angle = Math.atan2(proximity.z - this.config.visualOffset.z, proximity.x - this.config.visualOffset.x);
        // a cell boundary near the patch: the lines stay fixed to the wall, the seam is opposite
        this.uniforms.wallGridAngleOrigin.value = Math.round(angle / this._cellAngle) * this._cellAngle;
      }
    }
    this.targetStrength = target;
    const strength = this.uniforms.wallGridStrength;
    const step = 1 - Math.exp(-WALL_GRID_FADE_RATE * Math.max(0, dt));
    strength.value += (target - strength.value) * step;
    if (strength.value < 0.002 && target === 0) strength.value = 0;
    return strength.value;
  }

  getStrength() {
    return this.uniforms.wallGridStrength.value;
  }
}
