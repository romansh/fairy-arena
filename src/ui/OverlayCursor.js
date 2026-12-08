// The game's own cursor for a round overlay with buttons, shown while the mouse is captured.
//
// A player who flies with the captured mouse has no system cursor. Giving the pointer lock back
// for an overlay button does not help much: the browser puts the cursor back where it was when
// the lock was taken (the PLAY click, a round or two ago), not where the player looks, so the
// player has to hunt for it. The mouse therefore stays captured and the game draws this cursor
// instead: it appears in the middle of the screen, next to the buttons, and moves with the mouse.
//
// The view draws the arrow and keeps its position. Game decides when it is shown (a captured
// mouse and an enabled offer button on screen), feeds it the mouse movement and turns a press
// over a button into that button's click (Game._syncOverlayCursor and the two handlers next to it).

/** Class a button carries while the cursor is over it (the theme styles it like :hover). */
export const OVERLAY_CURSOR_HOVER_CLASS = 'fa-ov-hover';

const SIZE_PX = 38;
// The arrow's tip inside its 32-unit box.
const TIP_X = 5;
const TIP_Y = 3;
const ARROW_SVG = '<svg viewBox="0 0 32 32" width="100%" height="100%" aria-hidden="true">'
  + '<path d="M5 3 L5 25.5 L11.2 19.8 L15.2 29 L19.4 27.2 L15.4 18.2 L24 18.2 Z" fill="#ffffff" stroke="#2a1458" stroke-width="2.2" stroke-linejoin="round"/>'
  + '</svg>';

const ROOT_STYLE = [
  'position:fixed',
  'left:0',
  'top:0',
  `width:${SIZE_PX}px`,
  `height:${SIZE_PX}px`,
  'z-index:10001', // above the round overlay (9999)
  'pointer-events:none',
  'user-select:none',
  '-webkit-user-select:none',
  'visibility:hidden',
  'will-change:transform',
  'filter:drop-shadow(0 2px 3px rgba(14,4,40,0.55))',
].join(';');

// A ring that opens around the tip when the cursor appears, so the eye finds it at once.
const PING_PX = 76;
const PING_STYLE = [
  'position:absolute',
  `left:${(TIP_X / 32) * SIZE_PX - PING_PX / 2}px`,
  `top:${(TIP_Y / 32) * SIZE_PX - PING_PX / 2}px`,
  `width:${PING_PX}px`,
  `height:${PING_PX}px`,
  'box-sizing:border-box',
  'border:3px solid #ffffff',
  'border-radius:50%',
  'opacity:0',
].join(';');

/** Keeps the tip inside the viewport. */
export function clampCursor(x, y, width, height) {
  const maxX = Math.max(0, (Number(width) || 0) - 1);
  const maxY = Math.max(0, (Number(height) || 0) - 1);
  return {
    x: Math.min(maxX, Math.max(0, Number(x) || 0)),
    y: Math.min(maxY, Math.max(0, Number(y) || 0)),
  };
}

const contains = (rect, x, y, margin = 0) => x >= rect.left - margin && x <= rect.right + margin
  && y >= rect.top - margin && y <= rect.bottom + margin;

/** Index of the rect under the point, -1 for none. */
export function findRectAt(x, y, rects = []) {
  for (let i = 0; i < rects.length; i += 1) {
    if (rects[i] && contains(rects[i], x, y)) return i;
  }
  return -1;
}

/**
 * Where the cursor appears: the middle of the screen. A cursor that would start on a button (or
 * within `margin` of one) starts just above the buttons instead, or below them when there is no
 * room above: a click left over from the round must not press anything.
 */
export function pickCursorStart(width, height, rects = [], margin = 16) {
  const w = Math.max(0, Number(width) || 0);
  const h = Math.max(0, Number(height) || 0);
  const x = w * 0.5;
  let y = h * 0.5;
  const near = rects.filter((rect) => rect && rect.right > rect.left && rect.bottom > rect.top);
  if (near.some((rect) => contains(rect, x, y, margin))) {
    const top = Math.min(...near.map((rect) => rect.top));
    const bottom = Math.max(...near.map((rect) => rect.bottom));
    y = top - margin - 1 >= margin ? top - margin - 1 : bottom + margin + 1;
  }
  return clampCursor(x, y, w, h);
}

export class OverlayCursor {
  constructor({ doc = globalThis.document, win = globalThis.window } = {}) {
    this._doc = doc ?? null;
    this._win = win ?? null;
    this._root = null;
    this._ping = null;
    this._visible = false;
    this._placed = false; // has a position for this overlay
    this._moved = false; // the player moved it since it was placed
    this._x = 0;
    this._y = 0;
    this._hovered = null;
  }

  get visible() { return this._visible; }
  get x() { return this._x; }
  get y() { return this._y; }
  /** The player moved the cursor since it appeared (until then the start spot may still shift). */
  get moved() { return this._moved; }

  _viewport() {
    return { width: Number(this._win?.innerWidth) || 0, height: Number(this._win?.innerHeight) || 0 };
  }

  _ensure() {
    if (this._root || !this._doc?.createElement || !this._doc.body) return this._root;
    const root = this._doc.createElement('div');
    root.style.cssText = ROOT_STYLE;
    root.setAttribute('data-role', 'overlay-cursor');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = ARROW_SVG;
    const ping = this._doc.createElement('div');
    ping.style.cssText = PING_STYLE;
    root.appendChild(ping);
    this._doc.body.appendChild(root);
    this._root = root;
    this._ping = ping;
    return root;
  }

  _render() {
    if (!this._root) return;
    const scale = SIZE_PX / 32;
    this._root.style.transform = `translate3d(${(this._x - TIP_X * scale).toFixed(1)}px,${(this._y - TIP_Y * scale).toFixed(1)}px,0)`;
  }

  /**
   * Shows the cursor; cheap to call every frame. `rects`: the buttons' client rects. Until the
   * player moves the mouse the cursor keeps to its start spot (pickCursorStart), which follows
   * the buttons while the overlay is still popping in.
   */
  show(rects = []) {
    if (!this._ensure()) return;
    if (!this._moved) {
      const { width, height } = this._viewport();
      const start = pickCursorStart(width, height, rects);
      this._x = start.x;
      this._y = start.y;
      this._placed = true;
      this._render();
    }
    if (this._visible) return;
    this._visible = true;
    this._root.style.visibility = 'visible';
    this._ping?.animate?.(
      [{ transform: 'scale(0.25)', opacity: 0.95 }, { transform: 'scale(1)', opacity: 0 }],
      { duration: 620, iterations: 2, easing: 'ease-out' },
    );
  }

  hide() {
    this.setHover(null);
    if (!this._visible) return;
    this._visible = false;
    if (this._root) this._root.style.visibility = 'hidden';
  }

  /** The overlay is over: the next one starts from the middle of the screen again. */
  forget() {
    this._placed = false;
    this._moved = false;
  }

  /** Mouse movement (movementX / movementY of a captured mouse). */
  moveBy(dx, dy) {
    if (!this._visible || !this._placed) return;
    const stepX = Number(dx) || 0;
    const stepY = Number(dy) || 0;
    if (stepX === 0 && stepY === 0) return;
    const { width, height } = this._viewport();
    const next = clampCursor(this._x + stepX, this._y + stepY, width, height);
    this._x = next.x;
    this._y = next.y;
    this._moved = true;
    this._render();
  }

  /** Marks `element` (or nothing) as the button under the cursor. */
  setHover(element) {
    const next = element ?? null;
    if (next === this._hovered) return;
    this._hovered?.classList?.remove?.(OVERLAY_CURSOR_HOVER_CLASS);
    this._hovered = next;
    next?.classList?.add?.(OVERLAY_CURSOR_HOVER_CLASS);
  }

  dispose() {
    this.hide();
    this._root?.remove?.();
    this._root = null;
    this._ping = null;
  }
}
