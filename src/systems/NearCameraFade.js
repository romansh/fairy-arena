/**
 * NearCameraFade — a fairy that comes right up to the camera thins out instead of filling the
 * screen.
 *
 * The follow camera sits behind the player's fairy and keeps clear of the cloud and the walls
 * only, so other fairies fly through it: about once a minute in a round, for a few frames, a
 * wing or a head covered half the screen, often seen from inside. Now, as the drawn fairy (the
 * sphere around it, wings included: VisualClearance FAIRY_VISUAL_BOUNDS) comes closer than
 * FADE_START_GAP to the camera, it is drawn with fewer and fewer pixels (an ordered dither in its
 * shader, ProceduralModels setFairyMeshFade), and not at all closer than FADE_END_GAP. Farther
 * away nothing changes.
 *
 * The tree crowns get the same: a bright balloon the camera brushed (about three times a minute,
 * for a few frames) filled the frame; Greenhouse fades each balloon by its gap to the camera
 * (getOrbGap). The fans hardly ever come that close (closer than 0.6 m for half a second in seven
 * minutes of play), so they stay as they are.
 */
import * as THREE from 'three';
import { FAIRY_VISUAL_BOUNDS, getFairyVisualCenter } from '../core/VisualClearance.js';
import { setFairyMeshFade } from '../utils/ProceduralModels.js';

/** Gap (m) between the camera and the drawn fairy below which it starts to fade. */
export const FADE_START_GAP = 1.2;
/** Gap (m) at and below which it is not drawn at all (negative: the camera is inside its sphere). */
export const FADE_END_GAP = 0.15;

const _center = new THREE.Vector3();

/**
 * The gap (m) from `point` to the surface of a crown balloon (an upright ellipsoid: horizontal
 * radius rh, vertical rv, see Greenhouse), negative inside: the distance in the space squashed to
 * a sphere, stretched back along the line to the centre.
 */
export function getOrbGap(orb, point) {
  const dx = point.x - orb.x;
  const dy = point.y - orb.y;
  const dz = point.z - orb.z;
  const squashed = Math.sqrt(dx * dx + dy * dy * (orb.rh / orb.rv) ** 2 + dz * dz);
  if (squashed < 1e-6) return -orb.rv;
  return (squashed - orb.rh) * (Math.sqrt(dx * dx + dy * dy + dz * dz) / squashed);
}

/** How much of a fairy (or a balloon) to draw at `gap` metres from the camera: 1 far away, 0 right at it. */
export function getNearCameraFade(gap) {
  const t = THREE.MathUtils.clamp((gap - FADE_END_GAP) / (FADE_START_GAP - FADE_END_GAP), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Sets the fade of every fairy for this frame from the camera's final position (call after the
 * camera has moved, before drawing).
 * @param {THREE.Camera} camera
 * @param {Iterable<object>} fairies entities with a mesh
 */
export function updateNearCameraFade(camera, fairies) {
  if (!camera?.position || !fairies) return;
  for (const fairy of fairies) {
    const mesh = fairy?.mesh;
    if (!mesh?.userData?.fairyMergedRuntime) continue;
    const scale = Number.isFinite(mesh.scale?.x) && mesh.scale.x > 0 ? mesh.scale.x : 1;
    const gap = camera.position.distanceTo(getFairyVisualCenter(fairy, _center)) - FAIRY_VISUAL_BOUNDS.r * scale;
    setFairyMeshFade(mesh, getNearCameraFade(gap));
  }
}
