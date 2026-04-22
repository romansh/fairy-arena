export class RespawnController {
  constructor() {
    this.state = 'inactive';
    this._timer = 0;
    this._overlay = document.createElement('div');
    this._overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'pointer-events:none',
      'z-index:120',
      'opacity:0',
      'transition:opacity 160ms ease',
    ].join(';');
    this._overlay.innerHTML = [
      '<div style="display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center">',
      '<div data-role="title" style="font:900 clamp(64px,7vw,88px)/1 system-ui,sans-serif;letter-spacing:2.4px;color:#ffe38f;text-shadow:0 0 24px rgba(255,161,214,0.36)"></div>',
      '<div data-role="sub" style="font:800 clamp(22px,2.1vw,28px)/1.2 system-ui,sans-serif;letter-spacing:0.8px;color:rgba(186,255,222,0.88)"></div>',
      '</div>',
    ].join('');
    document.body.appendChild(this._overlay);
    this._titleEl = this._overlay.querySelector('[data-role="title"]');
    this._subEl = this._overlay.querySelector('[data-role="sub"]');
    this._pendingRejoin = false;
    this._deathFocus = null;
  }

  beginDeathBeat(cause = {}) {
    const title = cause.kind === 'caught' ? 'The Cloud Got You' : 'You Were Pushed';
    this.state = 'death-beat';
    this._timer = cause.duration ?? 0.46;
    this._pendingRejoin = false;
    this._deathFocus = {
      position: cause.position?.clone?.() ?? null,
      sourcePosition: cause.sourcePosition?.clone?.() ?? null,
    };
    this._titleEl.textContent = '';
    this._subEl.textContent = '';
    this._promptTitle = title;
    this._overlay.style.opacity = '0';
  }

  update(dt, input) {
    if (this.state === 'inactive') return;
    if (this.state === 'death-beat') {
      this._timer = Math.max(0, this._timer - dt);
      if (this._timer <= 0) {
        this.state = 'prompt';
        this._titleEl.textContent = this._promptTitle || 'You Were Pushed';
        this._subEl.textContent = 'Click to rejoin';
        this._overlay.style.opacity = '1';
      }
      return;
    }
    if (this.state === 'prompt' && input.wasClicked) {
      this._pendingRejoin = true;
      this._overlay.style.opacity = '0';
      this.state = 'inactive';
    }
  }

  consumePendingRejoin() {
    const next = this._pendingRejoin;
    this._pendingRejoin = false;
    return next;
  }

  isBlockingGameplay() {
    return this.state === 'death-beat' || this.state === 'prompt';
  }

  isDeathBeatActive() {
    return this.state === 'death-beat';
  }

  getDeathFocus() {
    return this._deathFocus;
  }

  reset() {
    this.state = 'inactive';
    this._timer = 0;
    this._pendingRejoin = false;
    this._deathFocus = null;
    this._promptTitle = 'You Were Pushed';
    this._overlay.style.opacity = '0';
  }
}