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
    const overlay = document.createElement('div');
    overlay.style.cssText = [
      'position:fixed', 'inset:0', 'display:none',
      'align-items:center', 'justify-content:center',
      'z-index:9000', 'background:rgba(6,8,16,0.55)',
      'font-family:system-ui,sans-serif', 'text-align:center',
      'backdrop-filter:blur(4px)',
    ].join(';');

    overlay.innerHTML = [
      '<div style="padding:32px 48px;border:1px solid rgba(255,255,255,0.15);border-radius:20px;background:rgba(8,12,20,0.82);box-shadow:0 18px 60px rgba(0,0,0,0.4)">',
      '<div style="color:#f4fbff;font-size:42px;font-weight:900;letter-spacing:3px;margin-bottom:28px">PAUSED</div>',
      '<div id="pause-round-label" style="margin:-10px 0 18px;color:#9fdfff;font-size:15px;font-weight:800;letter-spacing:1.3px">ROUND 1</div>',
      '<button id="pause-resume" style="display:block;width:220px;margin:0 auto 14px;padding:12px 0;font-size:18px;font-weight:700;border:none;border-radius:10px;background:linear-gradient(135deg,#44aaff,#6644ff);color:#fff;cursor:pointer;transition:transform 0.1s">RESUME</button>',
      '<button id="pause-restart" style="display:block;width:220px;margin:0 auto 14px;padding:12px 0;font-size:18px;font-weight:700;border:none;border-radius:10px;background:linear-gradient(135deg,#ff6644,#ff4488);color:#fff;cursor:pointer;transition:transform 0.1s">RESTART</button>',
      '<button id="pause-reset-round" style="display:block;width:220px;margin:0 auto 14px;padding:12px 0;font-size:16px;font-weight:800;border:none;border-radius:10px;background:linear-gradient(135deg,#ffb347,#ff7a59);color:#fff;cursor:pointer;transition:transform 0.1s">RESET CURRENT ROUND</button>',
      '<button id="pause-exit" style="display:block;width:220px;margin:0 auto 14px;padding:12px 0;font-size:18px;font-weight:700;border:none;border-radius:10px;background:linear-gradient(135deg,#3bd6b0,#1578c9);color:#fff;cursor:pointer;transition:transform 0.1s">FREE-FLY SPECTATOR</button>',
      '<button id="pause-reset-record" style="display:block;width:220px;margin:0 auto;padding:12px 0;font-size:16px;font-weight:800;border:none;border-radius:10px;background:linear-gradient(135deg,#4d5f6f,#21303d);color:#fff;cursor:pointer;transition:transform 0.1s">RESET RECORD</button>',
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
