/**
 * The title screen's view: logo, PLAY, three how-to cards (markup and look live in index.html,
 * `#click-prompt`). It only shows copy and toggles visibility; the start itself is not handled
 * here. The whole screen ignores the pointer, so a click on PLAY or anywhere else reaches the
 * canvas, where Input turns it into the one start gesture (round start, pointer lock request,
 * audio unlock). The mouse is tracked only to light up PLAY under the cursor. The one exception
 * is the look buttons of the Fairy Dust strip (LookStrip, `data-role="meta"`), which take clicks to
 * pick a look.
 */

import { LookStrip } from './LookStrip.js';

const SVG_OPEN = '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">';

// Thin-line pictograms in the HUD's style (stroke colour and glow come from the CSS).
export const TITLE_ICONS = Object.freeze({
  // a mouse with a steering chevron on each side
  mouse: `${SVG_OPEN}<rect x="14" y="3" width="20" height="34" rx="10"/><path d="M24 3v14M14 17h20"/><path d="M7 22l-5 5 5 5M41 22l5 5-5 5"/><path d="M12 44h24" class="warm"/></svg>`,
  // a finger drag: the touch point, its dashed ring and the way it moves
  touch: `${SVG_OPEN}<circle cx="14" cy="25" r="6"/><circle cx="14" cy="25" r="12.5" stroke-dasharray="2.4 3.6"/><path d="M30 25h16m-5.5-5.5L46 25l-5.5 5.5"/></svg>`,
  // the crosshair that locks onto an enemy by itself
  aim: `${SVG_OPEN}<circle cx="24" cy="24" r="13"/><path d="M24 3v9M24 36v9M3 24h9M36 24h9"/><circle cx="24" cy="24" r="2" class="dot"/></svg>`,
  // an arrow pushing into the cloud
  cloud: `${SVG_OPEN}<path d="M15 34h21a8 8 0 0 0 1.6-15.8A11 11 0 0 0 16.4 16.3 9 9 0 0 0 15 34z"/><path d="M3 45l11-9m.5 0l-1.4 6.6M14.5 36l-6.6-1.4" class="warm"/></svg>`,
});

const ROLES = ['play', 'alt', 'steer-icon', 'steer-text', 'aim-icon', 'aim-text', 'cloud-icon', 'cloud-text', 'meta'];

export class TitleScreen {
  constructor(root = globalThis.document?.getElementById?.('click-prompt') ?? null, {
    canvas = globalThis.document?.getElementById?.('game-canvas') ?? null,
    onPlayActivated = null,
    onLookPicked = null,
  } = {}) {
    this._root = root;
    this._canvas = canvas;
    this._onPlayActivated = onPlayActivated;
    this._visible = false;
    this._hover = false;
    this._icons = new Map();
    this._el = {};
    for (const role of ROLES) this._el[role] = root?.querySelector?.(`[data-role="${role}"]`) ?? null;

    this._onMouseMove = this._onMouseMove.bind(this);
    this._onPlayClick = this._onPlayClick.bind(this);
    // A click that did not come from a pointer (assistive tech, a script) has no mousedown for
    // the canvas to see: it starts the round the way the Enter key does.
    this._el.play?.addEventListener?.('click', this._onPlayClick);
    this._setIcon('aim-icon', TITLE_ICONS.aim);
    this._setIcon('cloud-icon', TITLE_ICONS.cloud);
    this._lookStrip = new LookStrip(this._el.meta, { onPick: (id) => onLookPicked?.(id) });
  }

  get visible() { return this._visible; }

  /** Starts / stops showing the screen (the attract state). */
  setVisible(visible) {
    const next = visible === true;
    this._root?.classList?.toggle?.('visible', next);
    this._root?.classList?.toggle?.('attract', next);
    this._root?.setAttribute?.('aria-hidden', next ? 'false' : 'true');
    if (next === this._visible) return;
    this._visible = next;
    globalThis.document?.body?.classList?.toggle?.('title-active', next);
    if (next) globalThis.window?.addEventListener?.('mousemove', this._onMouseMove, { passive: true });
    else globalThis.window?.removeEventListener?.('mousemove', this._onMouseMove);
    if (!next) this._setHover(false);
  }

  /** Shows the copy of `getControlCopy(mode)`: steering card text and icon, the other cards, the start alternatives. */
  setCopy(copy) {
    if (!copy) return;
    this._setText('steer-text', copy.steerText);
    this._setText('aim-text', copy.aimText);
    this._setText('cloud-text', copy.cloudText);
    this._setText('alt', copy.startAlt);
    this._setIcon('steer-icon', TITLE_ICONS[copy.steerIcon] ?? TITLE_ICONS.mouse);
  }

  /** Balance, best round and looks (Cosmetics.buildLookStripModel); hidden for a brand-new player. */
  setMeta(model) {
    this._lookStrip?.render(model);
  }

  flashLook(id, action) {
    this._lookStrip?.flash(id, action);
  }

  _setText(role, text) {
    const el = this._el[role];
    if (!el || typeof text !== 'string' || el.textContent === text) return;
    el.textContent = text;
  }

  _setIcon(role, svg) {
    const el = this._el[role];
    if (!el || this._icons.get(role) === svg) return;
    this._icons.set(role, svg);
    el.innerHTML = svg;
  }

  _onMouseMove(event) {
    const rect = this._el.play?.getBoundingClientRect?.();
    if (!rect) return;
    this._setHover(event.clientX >= rect.left && event.clientX <= rect.right
      && event.clientY >= rect.top && event.clientY <= rect.bottom);
  }

  _setHover(hover) {
    if (hover === this._hover) return;
    this._hover = hover;
    this._el.play?.classList?.toggle?.('hover', hover);
  }

  _onPlayClick(event) {
    event?.preventDefault?.();
    if (this._visible) this._onPlayActivated?.();
  }

  dispose() {
    this.setVisible(false);
    this._el.play?.removeEventListener?.('click', this._onPlayClick);
    this._lookStrip?.dispose();
  }
}
