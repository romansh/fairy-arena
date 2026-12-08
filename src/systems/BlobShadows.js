/**
 * BlobShadows — a soft dark spot on the arena floor straight under every fairy and under the cloud.
 *
 * Without it the characters read as stickers on the picture: nothing ties them to the room, and
 * how high a fairy hovers over the floor is a guess. Shadow maps are switched off for cost, so
 * this is one instanced mesh of flat discs: one draw call, two triangles per shadow, and the soft
 * edge is computed in the shader (no texture). The same on every quality tier.
 *
 * A spot is small and dark under a caster near the floor; it widens and fades as the caster climbs.
 */
import * as THREE from 'three';
import { BOT_COUNT, FAIRY_RADIUS } from '../constants.js';

// Every fairy (the player and the bots, including the ones riding the cloud's tail) and the cloud.
export const BLOB_SHADOW_CAPACITY = BOT_COUNT + 4;
// Just above the stage deck, which lies 0.055 over the arena floor (ArenaShell addFloorStage).
export const BLOB_SHADOW_Y = 0.075;
// Height over the floor at which a shadow has faded out completely (the arena is 30 high).
export const BLOB_SHADOW_FADE_HEIGHT = 26;
export const BLOB_SHADOW_MAX_ALPHA = 0.5;
// How much wider than at the floor the spot is at the fade height.
const BLOB_SHADOW_GROWTH = 1.5;
// Disc radius per unit of caster radius at the floor. The edge is soft, so the part that reads as
// shadow is about half of the disc.
const FAIRY_SHADOW_SCALE = 2.6;
const CLOUD_SHADOW_SCALE = 1.5;
// Deep indigo rather than black: the floor is lilac and a neutral grey spot would look dirty on it.
const BLOB_SHADOW_COLOR = 0x1c1440;

/**
 * Radius and peak opacity of the spot for a caster `height` above the floor.
 * @param {number} height metres from the floor to the caster's lowest point
 * @param {number} baseRadius disc radius when the caster touches the floor
 * @param {{ radius: number, alpha: number }} [out]
 */
export function getBlobShadowShape(height, baseRadius, out = { radius: 0, alpha: 0 }) {
  const lift = Number.isFinite(height) ? Math.min(1, Math.max(0, height / BLOB_SHADOW_FADE_HEIGHT)) : 1;
  const rest = 1 - lift;
  out.radius = Math.max(0, baseRadius) * (1 + BLOB_SHADOW_GROWTH * lift);
  // Slightly faster than linear: most of the darkness is gone by mid-height, a hint stays above.
  out.alpha = BLOB_SHADOW_MAX_ALPHA * rest * Math.sqrt(rest);
  return out;
}

function casts(entity) {
  return Boolean(entity?.position) && entity.isDead !== true && entity.mesh?.visible !== false;
}

const _shape = { radius: 0, alpha: 0 };

export class BlobShadows {
  constructor(scene) {
    this._scene = scene;

    // A flat square in the floor plane, corners at (+-1, 0, +-1); the shader cuts the disc out of it.
    const geometry = new THREE.PlaneGeometry(2, 2);
    geometry.rotateX(-Math.PI / 2);
    this._alpha = new THREE.InstancedBufferAttribute(new Float32Array(BLOB_SHADOW_CAPACITY), 1);
    this._alpha.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('blobAlpha', this._alpha);

    this._material = new THREE.MeshBasicMaterial({
      color: BLOB_SHADOW_COLOR,
      transparent: true,
      depthWrite: false,
      // The deck is 2 cm below: keep the spots from flickering against it far from the camera.
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this._material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', [
          '#include <common>',
          'attribute float blobAlpha;',
          'varying float vBlobAlpha;',
          'varying vec2 vBlobLocal;',
        ].join('\n'))
        .replace('#include <begin_vertex>', [
          '#include <begin_vertex>',
          'vBlobAlpha = blobAlpha;',
          'vBlobLocal = position.xz;',
        ].join('\n'));
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', [
          '#include <common>',
          'varying float vBlobAlpha;',
          'varying vec2 vBlobLocal;',
        ].join('\n'))
        .replace('#include <color_fragment>', [
          '#include <color_fragment>',
          'float blobFall = 1.0 - smoothstep( 0.08, 1.0, length( vBlobLocal ) );',
          'diffuseColor.a *= vBlobAlpha * blobFall * blobFall;',
        ].join('\n'));
    };
    this._material.customProgramCacheKey = () => 'blob-shadows-v1';

    this._mesh = new THREE.InstancedMesh(geometry, this._material, BLOB_SHADOW_CAPACITY);
    this._mesh.name = 'blobShadows';
    this._mesh.frustumCulled = false;
    this._mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._mesh.count = 0;
    // After the glass wall shell (-1), before every other see-through thing in the room: the
    // spots lie on the floor, so rings, columns, glows and particles are always in front of them.
    this._mesh.renderOrder = -0.5;
    scene.add(this._mesh);
  }

  get mesh() {
    return this._mesh;
  }

  /**
   * Places the spots for this frame. Call after the fairies and the cloud have moved.
   * @param {object|null} player
   * @param {object[]} bots
   * @param {object|null} cloud
   */
  update(player, bots, cloud) {
    let count = 0;
    if (casts(player)) count = this._put(count, player.position, player.radius ?? FAIRY_RADIUS, FAIRY_SHADOW_SCALE);
    if (bots) {
      for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
        if (casts(bot)) count = this._put(count, bot.position, bot.radius ?? FAIRY_RADIUS, FAIRY_SHADOW_SCALE);
      }
    }
    if (casts(cloud)) count = this._put(count, cloud.position, cloud.radius ?? 1.8, CLOUD_SHADOW_SCALE);

    if (count > 0 || this._mesh.count > 0) {
      this._mesh.instanceMatrix.needsUpdate = true;
      this._alpha.needsUpdate = true;
    }
    this._mesh.count = count;
    this._mesh.visible = count > 0;
  }

  _put(index, position, casterRadius, scale) {
    if (index >= BLOB_SHADOW_CAPACITY) return index;
    getBlobShadowShape(position.y - casterRadius - BLOB_SHADOW_Y, casterRadius * scale, _shape);
    if (!(_shape.alpha > 0.004) || !(_shape.radius > 0)) return index;

    // Scale in the floor plane and a translation; the discs never rotate.
    const m = this._mesh.instanceMatrix.array;
    const o = index * 16;
    m[o] = _shape.radius; m[o + 1] = 0; m[o + 2] = 0; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = 0; m[o + 9] = 0; m[o + 10] = _shape.radius; m[o + 11] = 0;
    m[o + 12] = position.x; m[o + 13] = BLOB_SHADOW_Y; m[o + 14] = position.z; m[o + 15] = 1;
    this._alpha.array[index] = _shape.alpha;
    return index + 1;
  }

  dispose() {
    this._scene?.remove(this._mesh);
    this._mesh.geometry.dispose();
    this._material.dispose();
  }
}
