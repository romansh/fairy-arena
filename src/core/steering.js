/**
 * Steering math for everything that is not the captured mouse: cursor-follow (desktop, system
 * cursor visible), the touch stick and the keyboard.
 *
 * All produce the same kind of command: x = right (+) / left (-), y = up (+) / down (-), each
 * in -1..1. The cursor and the stick are analog by nature. A key is all or nothing, so the
 * keyboard gets its analog feel from time (see the key ramp at the end of this file).
 */

// Cursor-follow: share of the canvas half-size (per axis) around the centre that flies straight.
export const CURSOR_DEAD_ZONE = 0.06;
// Cursor-follow: share of the canvas half-size at which the command reaches full strength.
export const CURSOR_FULL_DEFLECTION = 0.7;

// Touch stick: full deflection at this drag distance (px) on a ~480 px tall screen.
export const TOUCH_STICK_BASE_RADIUS_PX = 70;
// Touch stick: share of the radius around the touch-down point that is neutral (finger jitter).
export const TOUCH_STICK_DEAD_ZONE = 0.12;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

// Screen y points down, steering y up. (0 - 0 stays +0, unlike -0.)
function flip(value) {
  return value === 0 ? 0 : -value;
}

/**
 * Shapes one signed axis: 0 inside the dead zone, 1 from `full` on, and a smoothstep in
 * between, so the command starts gently at the edge of the dead zone (no jump) and eases
 * into the saturation (no kink). `value`, `deadZone` and `full` share the same unit.
 */
export function shapeSteerAxis(value, deadZone, full) {
  if (!Number.isFinite(value)) return 0;
  const magnitude = Math.abs(value);
  if (magnitude <= deadZone) return 0;
  const span = Math.max(1e-6, full - deadZone);
  const t = clamp((magnitude - deadZone) / span, 0, 1);
  const eased = t * t * (3 - 2 * t);
  return value < 0 ? -eased : eased;
}

/**
 * Cursor-follow command from the cursor offset to the canvas centre (px, screen y down).
 * Each axis is measured against its own half-size, so the left/right edges give a full
 * turn and the top/bottom edges a full climb/dive whatever the aspect ratio.
 */
export function cursorSteer(offsetX, offsetY, halfWidth, halfHeight, out = { x: 0, y: 0 }) {
  const nx = halfWidth > 0 ? offsetX / halfWidth : 0;
  const ny = halfHeight > 0 ? offsetY / halfHeight : 0;
  out.x = shapeSteerAxis(nx, CURSOR_DEAD_ZONE, CURSOR_FULL_DEFLECTION);
  out.y = flip(shapeSteerAxis(ny, CURSOR_DEAD_ZONE, CURSOR_FULL_DEFLECTION));
  return out;
}

/** Stick radius for the screen: ~70 px, a bit smaller on small phones, larger on tablets. */
export function getTouchStickRadius(viewWidth, viewHeight) {
  const shortSide = Math.min(Number(viewWidth) || 0, Number(viewHeight) || 0);
  if (!(shortSide > 0)) return TOUCH_STICK_BASE_RADIUS_PX;
  return Math.round(TOUCH_STICK_BASE_RADIUS_PX * clamp(shortSide / 480, 0.85, 1.3));
}

/**
 * Relative virtual stick: the drag vector (px, screen y down) from the touch-down point.
 * Full command at `radius`, same curve as the cursor.
 */
export function stickSteer(dx, dy, radius, out = { x: 0, y: 0 }) {
  const r = radius > 0 ? radius : TOUCH_STICK_BASE_RADIUS_PX;
  out.x = shapeSteerAxis(dx / r, TOUCH_STICK_DEAD_ZONE, 1);
  out.y = flip(shapeSteerAxis(dy / r, TOUCH_STICK_DEAD_ZONE, 1));
  return out;
}

/** Where to draw the stick knob: the drag vector, clamped to the ring. */
export function clampToRadius(dx, dy, radius, out = { x: 0, y: 0 }) {
  const length = Math.hypot(dx, dy);
  const scale = length > radius && length > 0 ? radius / length : 1;
  out.x = dx * scale;
  out.y = dy * scale;
  return out;
}

// --- keyboard -----------------------------------------------------------------------------

// A key press starts at this share of the full rate, so a tap is a fine correction...
export const KEY_RAMP_START = 0.4;
// ...and reaches the full rate after being held this long, so a held key turns fast.
export const KEY_RAMP_SEC = 0.3;

/** Share of the full rate after a key was held for `heldSec`: eases in, then stays at 1. */
export function keyRampShare(heldSec) {
  if (!(heldSec > 0)) return KEY_RAMP_START;
  if (heldSec >= KEY_RAMP_SEC) return 1;
  const t = heldSec / KEY_RAMP_SEC;
  return KEY_RAMP_START + (1 - KEY_RAMP_START) * t * t;
}

/** State of the key ramp for both axes. `x` / `y` hold the current command (-1..1). */
export function createKeyRamp() {
  return { x: 0, y: 0, heldX: 0, heldY: 0 };
}

// Seconds the key of `direction` has been held; a fresh press, or a switch to the opposite key, restarts at 0.
function rampAxis(direction, previous, heldSec, dt) {
  if (direction === 0) return 0;
  return previous !== 0 && Math.sign(previous) === direction ? heldSec + dt : 0;
}

/**
 * Advances the ramp by one frame. `axes` is the raw key state (x, y in -1 / 0 / 1); the ramp's
 * `x` / `y` become the command for this frame. The first frame of a press gets KEY_RAMP_START.
 */
export function updateKeyRamp(ramp, axes, dt) {
  const step = dt > 0 ? dt : 0;
  const dirX = Math.sign(axes?.x || 0);
  const dirY = Math.sign(axes?.y || 0);
  ramp.heldX = rampAxis(dirX, ramp.x, ramp.heldX, step);
  ramp.heldY = rampAxis(dirY, ramp.y, ramp.heldY, step);
  ramp.x = dirX === 0 ? 0 : dirX * keyRampShare(ramp.heldX);
  ramp.y = dirY === 0 ? 0 : dirY * keyRampShare(ramp.heldY);
  return ramp;
}

// --- keys vs. a hand resting on the captured mouse ----------------------------------------

// Under pointer lock a hand resting on the mouse while the other one steers with the keys nudges
// it by a count or two now and then. Such a nudge must not take the steering from the keys: the
// keys fly level once up / down is released, the mouse flies free, and a free-flying fairy with
// the nose level climbs (the keys always leave it level), so a single stray count sent a keyboard
// pilot up to the ceiling. The mouse takes over while it is really moving: this much travel
// (counts, |x| + |y|)...
export const MOUSE_TAKEOVER_COUNTS = 6;
// ...within about this long (time constant of the decaying travel sum, seconds).
export const MOUSE_TAKEOVER_WINDOW_SEC = 0.25;

/** State of the captured-mouse travel sum (see updateMouseTakeover). */
export function createMouseTakeover() {
  return { travel: 0 };
}

/**
 * Adds one frame of captured-mouse movement (`dx`, `dy` in counts). True when the mouse is really
 * being moved on this frame: it moved, and enough travel came together within the window. A stray
 * count is false, and so is a frame without movement (a key pressed right after a real mouse move
 * takes over at once).
 */
export function updateMouseTakeover(state, dx, dy, dt) {
  const step = dt > 0 ? dt : 0;
  const moved = (Math.abs(dx) || 0) + (Math.abs(dy) || 0);
  state.travel = (state.travel || 0) * Math.exp(-step / MOUSE_TAKEOVER_WINDOW_SEC) + moved;
  return moved > 0 && state.travel >= MOUSE_TAKEOVER_COUNTS;
}
