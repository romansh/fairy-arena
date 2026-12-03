import { ensureInternalUiTheme } from './InternalUiTheme.js';

// The legacy "You Were Pushed" prompt rejoins by itself after this long (a click or
// Enter / Space rejoins at once).
const PROMPT_AUTO_REJOIN_SEC = 3;
// Death-beat messages sit on top of the bright cloud: same dark outline as the round overlay text.
const MESSAGE_TITLE_SHADOW = '0 2px 8px rgba(0,0,0,1), 0 0 26px rgba(0,0,0,0.95), 2px 2px 0 rgba(0,0,0,0.9)';
const MESSAGE_SUB_SHADOW = '0 2px 6px rgba(0,0,0,1), 0 0 16px rgba(0,0,0,0.9), 1px 1px 0 rgba(0,0,0,0.86)';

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
    this._rejoinRequested = false;
    this._promptTimer = 0;
    this._deathFocus = null;
    this._suppressPrompt = false;
    this._messageShown = false;
  }

  /**
   * Starts the short camera beat after the player went out. `cause.message` ({ title, sub })
   * is shown right away and stays up until reset() (used for "Life lost / 2 lives left").
   */
  beginDeathBeat(cause = {}) {
    const title = cause.kind === 'caught' ? 'The Cloud Got You' : 'You Were Pushed';
    this.state = 'death-beat';
    this._timer = cause.duration ?? 0.46;
    this._pendingRejoin = false;
    this._rejoinRequested = false;
    // Cloud catches are handled by Game (lives, loss screen), so this legacy prompt stays hidden.
    this._suppressPrompt = cause.suppressPrompt === true || cause.kind === 'caught';
    this._deathFocus = {
      position: cause.position?.clone?.() ?? null,
      sourcePosition: cause.sourcePosition?.clone?.() ?? null,
    };
    const message = cause.message ?? null;
    this._messageShown = Boolean(message?.title || message?.sub);
    this._titleEl.textContent = this._messageShown ? (message.title ?? '') : '';
    this._subEl.textContent = this._messageShown ? (message.sub ?? '') : '';
    if (this._titleEl.style) this._titleEl.style.textShadow = this._messageShown ? MESSAGE_TITLE_SHADOW : '';
    if (this._subEl.style) this._subEl.style.textShadow = this._messageShown ? MESSAGE_SUB_SHADOW : '';
    this._promptTitle = title;
    this._overlay.style.opacity = this._messageShown ? '1' : '0';
  }

  update(dt, input) {
    if (this.state === 'inactive') return;
    if (this.state === 'death-beat') {
      this._timer = Math.max(0, this._timer - dt);
      if (this._timer <= 0) {
        if (this._suppressPrompt) {
          this.state = 'hold';
          if (!this._messageShown) this._overlay.style.opacity = '0';
          return;
        }
        this.state = 'prompt';
        this._promptTimer = PROMPT_AUTO_REJOIN_SEC;
        this._rejoinRequested = false;
        this._messageShown = false;
        if (this._titleEl.style) this._titleEl.style.textShadow = '';
        if (this._subEl.style) this._subEl.style.textShadow = '';
        this._titleEl.textContent = this._promptTitle || 'You Were Pushed';
        this._subEl.textContent = this._promptTitle === 'The Cloud Got You' ? '' : 'Click or press Enter to rejoin';
        this._overlay.style.opacity = '1';
      }
      return;
    }
    if (this.state === 'prompt') {
      this._promptTimer = Math.max(0, this._promptTimer - (Number.isFinite(dt) ? dt : 0));
      if (input?.wasClicked || this._rejoinRequested || this._promptTimer <= 0) {
        this._pendingRejoin = true;
        this._rejoinRequested = false;
        this._overlay.style.opacity = '0';
        this.state = 'inactive';
      }
    }
  }

  /** True while the "Click to rejoin" prompt waits for the player. */
  isAwaitingRejoin() {
    return this.state === 'prompt';
  }

  /** Keyboard stand-in for the rejoin click (Enter / Space); handled on the next update. */
  requestRejoin() {
    if (this.state !== 'prompt') return false;
    this._rejoinRequested = true;
    return true;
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
    this._promptTimer = 0;
    this._pendingRejoin = false;
    this._rejoinRequested = false;
    this._suppressPrompt = false;
    this._messageShown = false;
    this._deathFocus = null;
    this._promptTitle = 'You Were Pushed';
    this._overlay.style.opacity = '0';
  }
}
