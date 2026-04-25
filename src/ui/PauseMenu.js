import { ensureInternalUiTheme } from './InternalUiTheme.js';

export class PauseMenu {
  constructor() {
    this._paused = false;
    this._overlay = null;
    this._onResume = null;
    this._onRestart = null;
    this._onExit = null;
    this._onDismiss = null;
    this._build();
  }

  _build() {
    ensureInternalUiTheme();
    const overlay = document.createElement('div');
    overlay.className = 'fa-ui-modal-overlay fa-ui-modal-overlay--pause';
    overlay.style.display = 'none';

    overlay.innerHTML = [
      '<div class="fa-ui-modal-card fa-ui-modal-card--pause">',
      '<div class="fa-ui-modal-title">PAUSED</div>',
      '<div id="pause-round-label" class="fa-ui-modal-subtitle">ROUND 1</div>',
      '<button id="pause-resume" class="fa-ui-action fa-ui-action--pause-resume">RESUME</button>',
      '<button id="pause-restart" class="fa-ui-action fa-ui-action--pause-restart">RESTART</button>',
      '<button id="pause-exit" class="fa-ui-action fa-ui-action--pause-spectator">FREE-FLY SPECTATOR</button>',
      '</div>',
    ].join('');

    document.body.appendChild(overlay);
    this._overlay = overlay;

    overlay.querySelector('#pause-resume').addEventListener('click', (e) => {
      e.stopPropagation();
      this.resume();
    });
    overlay.querySelector('#pause-restart').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._onRestart) this._onRestart();
      this.resume();
    });
    overlay.querySelector('#pause-exit').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._onExit) this._onExit();
      this.close({ invokeResume: false });
    });
    overlay.addEventListener('click', (e) => {
      // Allow clicks on buttons to be handled by their own listeners.
      if (e.target.closest('button')) return;
      if (this._onDismiss) {
        this._onDismiss();
        return;
      }
      this.resume();
    });
  }

  get isPaused() { return this._paused; }

  close({ invokeResume = false } = {}) {
    if (!this._paused) return;
    this._paused = false;
    this._overlay.style.display = 'none';
    this._onDismiss = null;
    if (invokeResume && this._onResume) this._onResume();
  }

  toggle(onResume, onRestart, onExit, options = {}) {
    if (this._paused) {
      this.close({ invokeResume: true });
    } else {
      this.pause(onResume, onRestart, onExit, options);
    }
  }

  pause(onResume, onRestart, onExit, options = {}) {
    if (this._paused) return;
    this._paused = true;
    this._onResume = onResume;
    this._onRestart = onRestart;
    this._onExit = onExit;
    this._onDismiss = typeof options.onDismiss === 'function' ? options.onDismiss : null;
    const roundLabel = this._overlay?.querySelector?.('#pause-round-label');
    if (roundLabel) roundLabel.textContent = options.roundLabel ?? 'ROUND 1';
    this._overlay.style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock();
  }

  resume() {
    this.close({ invokeResume: true });
  }
}
