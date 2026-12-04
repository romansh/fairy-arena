/**
 * Analog steering math for the two pointer modes that do not use the pointer lock:
 * cursor-follow (desktop, system cursor visible) and the touch stick.
 *
 * Both produce the same command as the keyboard: x = right (+) / left (-),
 * y = up (+) / down (-), each in -1..1. Game turns it into a yaw rate and a pitch goal
 * with the keyboard constants, so the analog modes turn exactly as fast as the keys
 * at full deflection.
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
