import { ensureInternalUiTheme } from './InternalUiTheme.js';

export class RespawnController {
  constructor() {
    this.state = 'inactive';
    this._timer = 0;
    ensureInternalUiTheme();
    this._overlay = document.createElement('div');
    this._overlay.className = 'fa-ui-respawn-overlay';
    this._overlay.innerHTML = [
      '<div class="fa-ui-respawn-shell">',
      '<div data-role="title" class="fa-ui-respawn-title"></div>',
      '<div data-role="sub" class="fa-ui-respawn-sub"></div>',
      '</div>',
    ].join('');
    document.body.appendChild(this._overlay);
    this._titleEl = this._overlay.querySelector('[data-role="title"]');
    this._subEl = this._overlay.querySelector('[data-role="sub"]');
    this._pendingRejoin = false;
    this._deathFocus = null;
    this._suppressPrompt = false;
  }

  beginDeathBeat(cause = {}) {
    const title = cause.kind === 'caught' ? 'The Cloud Got You' : 'You Were Pushed';
    this.state = 'death-beat';
    this._timer = cause.duration ?? 0.46;
    this._pendingRejoin = false;
    // Cloud-catch now uses round overlay messaging, so this legacy prompt should stay hidden.
    this._suppressPrompt = cause.suppressPrompt === true || cause.kind === 'caught';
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
        if (this._suppressPrompt) {
          this.state = 'hold';
          this._overlay.style.opacity = '0';
          return;
        }
        this.state = 'prompt';
        this._titleEl.textContent = this._promptTitle || 'You Were Pushed';
        this._subEl.textContent = this._promptTitle === 'The Cloud Got You' ? '' : 'Click to rejoin';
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
    return this.state === 'death-beat' || this.state === 'prompt' || this.state === 'hold';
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
    this._suppressPrompt = false;
    this._deathFocus = null;
    this._promptTitle = 'You Were Pushed';
    this._overlay.style.opacity = '0';
  }
}