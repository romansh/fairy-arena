/**
 * The on-screen touch stick: a thin ring where the finger came down and a knob that
 * follows the drag (clamped to the ring). Purely visual, fed by Input.getTouchStickView().
 * Same look as the HUD chrome: light thin outline, soft white glow, no fill colour.
 */
export class TouchStickView {
  constructor() {
    this._root = null;
    this._knob = null;
    this._shown = false;
    this._x = NaN;
    this._y = NaN;
    this._radius = NaN;
    this._knobX = NaN;
    this._knobY = NaN;
    if (typeof document === 'undefined' || !document.createElement) return;

    const root = document.createElement('div');
    root.id = 'touch-stick';
    root.setAttribute('aria-hidden', 'true');
    root.style.cssText = [
      'position:fixed',
      'left:0',
      'top:0',
      'z-index:119',
      'border-radius:999px',
      'border:2px solid rgba(233,242,252,0.55)',
      'box-shadow:0 0 8px rgba(255,255,255,0.28)',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 120ms ease',
      'will-change:transform',
    ].join(';');

    const knob = document.createElement('div');
    knob.style.cssText = [
      'position:absolute',
      'left:50%',
      'top:50%',
      'width:40%',
      'height:40%',
      'margin:-20% 0 0 -20%',
      'border-radius:999px',
      'border:2px solid rgba(233,242,252,0.9)',
      'background:rgba(233,242,252,0.18)',
      'box-shadow:0 0 8px rgba(255,255,255,0.5)',
      'will-change:transform',
    ].join(';');
    root.appendChild(knob);
    (document.getElementById?.('hud') ?? document.body)?.appendChild?.(root);
    this._root = root;
    this._knob = knob;
  }

  /** `view`: { active, originX, originY, knobX, knobY, radius } in client px. */
  update(view, visible = true) {
    if (!this._root) return;
    const show = visible === true && view?.active === true;
    if (show !== this._shown) {
      this._shown = show;
      this._root.style.opacity = show ? '1' : '0';
    }
    if (!show) return;

    const radius = Math.round(view.radius);
    if (radius !== this._radius) {
      this._radius = radius;
      this._root.style.width = `${radius * 2}px`;
      this._root.style.height = `${radius * 2}px`;
    }
    const x = Math.round(view.originX - radius);
    const y = Math.round(view.originY - radius);
    if (x !== this._x || y !== this._y) {
      this._x = x;
      this._y = y;
      this._root.style.transform = `translate(${x}px, ${y}px)`;
    }
    const knobX = Math.round(view.knobX);
    const knobY = Math.round(view.knobY);
    if (knobX !== this._knobX || knobY !== this._knobY) {
      this._knobX = knobX;
      this._knobY = knobY;
      this._knob.style.transform = `translate(${knobX}px, ${knobY}px)`;
    }
  }

  hide() {
    this.update(null, false);
  }
}
