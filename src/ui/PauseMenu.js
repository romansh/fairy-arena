import { ensureInternalUiTheme } from './InternalUiTheme.js';

export class PauseMenu {
  constructor() {
    this._paused = false;
    this._overlay = null;
    this._onResume = null;
    this._onRestart = null;
    this._onExit = null;
    this._onResetRecord = null;
    this._onResetCurrentRound = null;
    this._build();
  }

  _build() {
    ensureInternalUiTheme();
    const overlay = document.createElement('div');
    overlay.className = 'fa-ui-modal-overlay';
    overlay.style.display = 'none';

    overlay.innerHTML = [
      '<div class="fa-ui-modal-card">',
      '<div class="fa-ui-modal-title">PAUSED</div>',
      '<div id="pause-round-label" class="fa-ui-modal-subtitle">ROUND 1</div>',
      '<button id="pause-resume" class="fa-ui-action fa-ui-action--primary">RESUME</button>',
      '<button id="pause-restart" class="fa-ui-action fa-ui-action--danger">RESTART</button>',
      '<button id="pause-reset-round" class="fa-ui-action fa-ui-action--amber">RESET CURRENT ROUND</button>',
      '<button id="pause-exit" class="fa-ui-action fa-ui-action--teal">FREE-FLY SPECTATOR</button>',
      '<button id="pause-reset-record" class="fa-ui-action fa-ui-action--slate" style="margin-bottom:0">RESET RECORD</button>',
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
    overlay.querySelector('#pause-reset-round').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._onResetCurrentRound) this._onResetCurrentRound();
      this.resume();
    });
    overlay.querySelector('#pause-exit').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._onExit) this._onExit();
      this.close({ invokeResume: false });
    });
    overlay.querySelector('#pause-reset-record').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._onResetRecord) this._onResetRecord();
    });
  }

  get isPaused() { return this._paused; }

  close({ invokeResume = false } = {}) {
    if (!this._paused) return;
    this._paused = false;
    this._overlay.style.display = 'none';
    if (invokeResume && this._onResume) this._onResume();
  }

  toggle(onResume, onRestart, onExit, onResetRecord, options = {}) {
    if (this._paused) {
      this.close({ invokeResume: true });
    } else {
      this.pause(onResume, onRestart, onExit, onResetRecord, options);
    }
  }

  pause(onResume, onRestart, onExit, onResetRecord, options = {}) {
    if (this._paused) return;
    this._paused = true;
    this._onResume = onResume;
    this._onRestart = onRestart;
    this._onExit = onExit;
    this._onResetRecord = onResetRecord;
    this._onResetCurrentRound = options.onResetCurrentRound ?? null;
    const roundLabel = this._overlay?.querySelector?.('#pause-round-label');
    if (roundLabel) roundLabel.textContent = options.roundLabel ?? 'ROUND 1';
    this._overlay.style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock();
  }

  resume() {
    this.close({ invokeResume: true });
  }
}
