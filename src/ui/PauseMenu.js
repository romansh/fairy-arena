import { ensureInternalUiTheme } from './InternalUiTheme.js';

function clamp(value, min, max, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, numeric));
}

export class PauseMenu {
  constructor() {
    this._paused = false;
    this._view = 'main';
    this._overlay = null;
    this._onResume = null;
    this._onRestart = null;
    this._onExit = null;
    this._onDismiss = null;
    this._onResumeRequest = null;
    this._onResetDefaults = null;
    this._onSettingsChange = null;
    this._soundCallbacks = {
      onOpen: null,
      onClose: null,
      onNavigate: null,
      onConfirm: null,
      onVolumePreview: null,
    };
    this._lastVolumePreviewAt = 0;
    this._suspendSettingsEvents = false;
    this._settings = {
      shape: 'spherical',
      arenaRadius: 24,
      arenaHeight: 25,
      roundCount: 10,
      initialTeamSize: 3,
      masterVolume: 1.0,
      mouseCapture: true,
      showMouseCapture: true,
    };
    this._build();
  }

  _build() {
    ensureInternalUiTheme();
    const overlay = document.createElement('div');
    overlay.className = 'fa-ui-modal-overlay fa-ui-modal-overlay--pause';
    overlay.style.display = 'none';
    overlay.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    overlay.innerHTML = [
      '<div class="fa-ui-modal-card fa-ui-modal-card--pause">',
      '<div id="pause-main-view" class="fa-ui-pause-view">',
      '<div class="fa-ui-modal-title">PAUSED</div>',
      '<div id="pause-round-label" class="fa-ui-modal-subtitle">ROUND 1</div>',
      '<button id="pause-open-settings" class="fa-ui-action fa-ui-action--teal">SETTINGS</button>',
      '<button id="pause-resume" class="fa-ui-action fa-ui-action--pause-resume">RESUME</button>',
      '<button id="pause-restart" class="fa-ui-action fa-ui-action--pause-restart">RESTART</button>',
      '<button id="pause-exit" class="fa-ui-action fa-ui-action--pause-spectator">FREE-FLY SPECTATOR</button>',
      '</div>',
      '<div id="pause-settings-view" class="fa-ui-pause-view" style="display:none;min-width:min(90vw,560px)">',
      '<div class="fa-ui-modal-title">SETTINGS</div>',
      '<div id="pause-settings-shape" class="fa-ui-modal-subtitle" style="font-size:16px;letter-spacing:0.8px;margin-bottom:12px">ARENA SETTINGS</div>',
      '<label data-setting-row="arenaRadius" class="fa-ui-control" style="margin-top:8px;text-align:left">',
      '<div class="fa-ui-control-row"><span>Arena Radius</span><span data-setting-out="arenaRadius" class="fa-ui-control-value"></span></div>',
      '<input data-setting="arenaRadius" class="fa-ui-range" type="range" min="6" max="110" step="0.5" />',
      '</label>',
      '<label class="fa-ui-control" style="margin-top:8px;text-align:left">',
      '<div class="fa-ui-control-row"><span>Arena Height</span><span data-setting-out="arenaHeight" class="fa-ui-control-value"></span></div>',
      '<input data-setting="arenaHeight" class="fa-ui-range" type="range" min="8" max="120" step="0.5" />',
      '</label>',
      '<label class="fa-ui-control" style="margin-top:8px;text-align:left">',
      '<div class="fa-ui-control-row"><span>Round Count</span><span data-setting-out="roundCount" class="fa-ui-control-value"></span></div>',
      '<input data-setting="roundCount" class="fa-ui-range" type="range" min="1" max="20" step="1" />',
      '</label>',
      '<label class="fa-ui-control" style="margin-top:8px;text-align:left">',
      '<div class="fa-ui-control-row"><span>Initial Team Size</span><span data-setting-out="initialTeamSize" class="fa-ui-control-value"></span></div>',
      '<input data-setting="initialTeamSize" class="fa-ui-range" type="range" min="1" max="10" step="1" />',
      '</label>',
      '<label class="fa-ui-control" style="margin-top:8px;text-align:left">',
      '<div class="fa-ui-control-row"><span>Master Volume</span><span data-setting-out="masterVolume" class="fa-ui-control-value"></span></div>',
      '<input data-setting="masterVolume" class="fa-ui-range" type="range" min="0" max="2" step="0.01" />',
      '</label>',
      // Mouse capture (pointer lock) on/off; Off = the fairy follows the visible cursor.
      '<div data-setting-row="mouseCapture" class="fa-ui-control" style="margin-top:8px;text-align:left">',
      '<div class="fa-ui-control-row"><span>Mouse Capture</span>',
      '<button type="button" data-setting-toggle="mouseCapture" class="fa-ui-control-value" aria-pressed="true" style="background:none;border:0;padding:4px 0 4px 16px;font:inherit;letter-spacing:inherit;cursor:pointer">ON</button>',
      '</div>',
      '</div>',
      '<button id="pause-settings-reset-defaults" class="fa-ui-action fa-ui-action--slate" style="width:auto;padding:8px 12px;font-size:15px;margin:12px auto 0;display:block">RESET TO DEFAULTS</button>',
      '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:12px">',
      '<button id="pause-settings-main" class="fa-ui-action fa-ui-action--slate" style="width:auto;padding:8px 12px;font-size:15px;margin:0">MAIN MENU</button>',
      '<button id="pause-settings-resume" class="fa-ui-action fa-ui-action--pause-resume" style="width:auto;padding:8px 12px;font-size:15px;margin:0">RESUME</button>',
      '<button id="pause-settings-restart" class="fa-ui-action fa-ui-action--pause-restart" style="width:auto;padding:8px 12px;font-size:15px;margin:0">RESTART</button>',
      '<button id="pause-settings-exit" class="fa-ui-action fa-ui-action--pause-spectator" style="width:auto;padding:8px 12px;font-size:15px;margin:0">FREE-FLY</button>',
      '</div>',
      '</div>',
      '</div>',
    ].join('');

    document.body.appendChild(overlay);
    this._overlay = overlay;
    this._mainView = overlay.querySelector('#pause-main-view');
    this._settingsView = overlay.querySelector('#pause-settings-view');
    this._settingsShapeLabel = overlay.querySelector('#pause-settings-shape');
    this._settingsRows = {
      arenaRadius: overlay.querySelector('[data-setting-row="arenaRadius"]'),
      mouseCapture: overlay.querySelector('[data-setting-row="mouseCapture"]'),
    };
    this._mouseCaptureToggle = overlay.querySelector('[data-setting-toggle="mouseCapture"]');
    this._settingsInputs = {
      arenaRadius: overlay.querySelector('[data-setting="arenaRadius"]'),
      arenaHeight: overlay.querySelector('[data-setting="arenaHeight"]'),
      roundCount: overlay.querySelector('[data-setting="roundCount"]'),
      initialTeamSize: overlay.querySelector('[data-setting="initialTeamSize"]'),
      masterVolume: overlay.querySelector('[data-setting="masterVolume"]'),
    };
    this._settingsOutputs = {
      arenaRadius: overlay.querySelector('[data-setting-out="arenaRadius"]'),
      arenaHeight: overlay.querySelector('[data-setting-out="arenaHeight"]'),
      roundCount: overlay.querySelector('[data-setting-out="roundCount"]'),
      initialTeamSize: overlay.querySelector('[data-setting-out="initialTeamSize"]'),
      masterVolume: overlay.querySelector('[data-setting-out="masterVolume"]'),
    };

    overlay.querySelector('#pause-open-settings').addEventListener('click', (e) => {
      e.stopPropagation();
      this._setView('settings');
    });
    overlay.querySelector('#pause-resume').addEventListener('click', (e) => {
      e.stopPropagation();
      this.requestResume();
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
    overlay.querySelector('#pause-settings-main').addEventListener('click', (e) => {
      e.stopPropagation();
      this._setView('main');
    });
    overlay.querySelector('#pause-settings-resume').addEventListener('click', (e) => {
      e.stopPropagation();
      this.requestResume();
    });
    overlay.querySelector('#pause-settings-restart').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._onRestart) this._onRestart();
      this.resume();
    });
    overlay.querySelector('#pause-settings-exit').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._onExit) this._onExit();
      this.close({ invokeResume: false });
    });
    overlay.querySelector('#pause-settings-reset-defaults').addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof this._onResetDefaults !== 'function') return;
      const nextSettings = this._onResetDefaults();
      if (!nextSettings || typeof nextSettings !== 'object') return;
      this._settings = this._normalizeSettings(nextSettings);
      this._syncSettingsUi();
      this._emitSettingsChange();
    });

    this._mouseCaptureToggle?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleMouseCapture();
    });

    for (const button of overlay.querySelectorAll('button')) {
      button.addEventListener('mouseenter', () => this._emitUiSound('onNavigate'));
      button.addEventListener('focus', () => this._emitUiSound('onNavigate'));
      button.addEventListener('click', () => this._emitUiSound('onConfirm'));
    }

    for (const [key, input] of Object.entries(this._settingsInputs)) {
      if (!input) continue;
      input.addEventListener('input', (event) => this._handleSettingInput(event, key, false));
      input.addEventListener('change', (event) => this._handleSettingInput(event, key, true));
    }

    const card = overlay.querySelector('.fa-ui-modal-card--pause');
    overlay.addEventListener('click', (e) => {
      if (card && card.contains(e.target)) return;
      if (this._onDismiss) {
        this._onDismiss();
        return;
      }
      this.requestResume();
    });
  }

  _setView(view = 'main') {
    const previousView = this._view;
    this._view = view === 'settings' ? 'settings' : 'main';
    if (previousView !== this._view) this._emitUiSound('onNavigate');
    if (this._mainView?.style) this._mainView.style.display = this._view === 'main' ? 'block' : 'none';
    if (this._settingsView?.style) this._settingsView.style.display = this._view === 'settings' ? 'block' : 'none';
  }

  _normalizeSettings(settings = {}) {
    const shape = settings.shape === 'rectangular' || settings.shape === 'cylindrical' || settings.shape === 'spherical'
      ? settings.shape
      : (this._settings?.shape ?? 'spherical');
    return {
      shape,
      arenaRadius: clamp(settings.arenaRadius, 6, 110, this._settings?.arenaRadius ?? 24),
      arenaHeight: clamp(settings.arenaHeight, 8, 120, this._settings?.arenaHeight ?? 25),
      roundCount: Math.round(clamp(settings.roundCount, 1, 20, this._settings?.roundCount ?? 10)),
      initialTeamSize: Math.round(clamp(settings.initialTeamSize, 1, 10, this._settings?.initialTeamSize ?? 3)),
      masterVolume: clamp(settings.masterVolume, 0, 2, this._settings?.masterVolume ?? 1.0),
      mouseCapture: typeof settings.mouseCapture === 'boolean'
        ? settings.mouseCapture
        : (this._settings?.mouseCapture ?? true),
      showMouseCapture: typeof settings.showMouseCapture === 'boolean'
        ? settings.showMouseCapture
        : (this._settings?.showMouseCapture ?? true),
    };
  }

  /** Flips "Mouse Capture" and reports it through onSettingsChange (Game applies it). */
  toggleMouseCapture() {
    this._settings = this._normalizeSettings({ ...this._settings, mouseCapture: !this._settings.mouseCapture });
    this._syncMouseCaptureUi();
    this._emitSettingsChange();
  }

  /** The row only makes sense with a mouse: Game hides it in touch mode. */
  setMouseCaptureVisible(visible) {
    this._settings = this._normalizeSettings({ ...this._settings, showMouseCapture: visible !== false });
    this._syncMouseCaptureUi();
  }

  _syncMouseCaptureUi() {
    const toggle = this._mouseCaptureToggle;
    if (toggle) {
      const on = this._settings.mouseCapture !== false;
      toggle.textContent = on ? 'ON' : 'OFF';
      toggle.setAttribute?.('aria-pressed', on ? 'true' : 'false');
    }
    const row = this._settingsRows?.mouseCapture;
    if (row?.style) row.style.display = this._settings.showMouseCapture === false ? 'none' : 'block';
  }

  _formatSettingValue(key, value) {
    if (key === 'arenaRadius' || key === 'arenaHeight') return `${value.toFixed(1)} m`;
    if (key === 'roundCount' || key === 'initialTeamSize') return `${Math.round(value)}`;
    if (key === 'masterVolume') return `${Math.round(value * 100)}%`;
    return `${value}`;
  }

  _syncSettingsUi() {
    this._suspendSettingsEvents = true;
    for (const [key, input] of Object.entries(this._settingsInputs ?? {})) {
      if (!input) continue;
      input.value = `${this._settings[key]}`;
      const out = this._settingsOutputs?.[key];
      if (out) out.textContent = this._formatSettingValue(key, this._settings[key]);
    }
    this._syncSettingsVisibility();
    this._syncMouseCaptureUi();
    this._suspendSettingsEvents = false;
  }

  _syncSettingsVisibility() {
    const showRadius = this._settings.shape === 'spherical' || this._settings.shape === 'cylindrical';
    if (this._settingsRows?.arenaRadius?.style) {
      this._settingsRows.arenaRadius.style.display = showRadius ? 'block' : 'none';
    }
    if (this._settingsShapeLabel) {
      this._settingsShapeLabel.textContent = 'ARENA SETTINGS';
    }
  }

  _emitSettingsChange() {
    if (this._suspendSettingsEvents) return;
    if (typeof this._onSettingsChange !== 'function') return;
    this._onSettingsChange({ ...this._settings });
  }

  _handleSettingInput(event, key, commit = false) {
    if (!event?.currentTarget) return;
    let nextValue = Number(event.currentTarget.value);
    if (key === 'roundCount' || key === 'initialTeamSize') {
      nextValue = Math.round(nextValue);
    }

    this._settings = this._normalizeSettings({ ...this._settings, [key]: nextValue });
    const out = this._settingsOutputs?.[key];
    if (out) out.textContent = this._formatSettingValue(key, this._settings[key]);

    if (key === 'masterVolume' || commit) {
      this._emitSettingsChange();
    }

    if (key === 'masterVolume') {
      const now = (typeof performance !== 'undefined' && performance.now)
        ? performance.now()
        : Date.now();
      if (commit || now - this._lastVolumePreviewAt >= 120) {
        this._lastVolumePreviewAt = now;
        this._emitUiSound('onVolumePreview', this._settings.masterVolume, commit);
      }
    }
  }

  get isPaused() { return this._paused; }

  close({ invokeResume = false } = {}) {
    if (!this._paused) return;
    this._paused = false;
    if (this._overlay?.style) this._overlay.style.display = 'none';
    this._onDismiss = null;
    this._onResumeRequest = null;
    this._onResetDefaults = null;
    this._setView('main');
    this._emitUiSound('onClose');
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
    this._onResumeRequest = typeof options.onResumeRequest === 'function' ? options.onResumeRequest : null;
    this._onResetDefaults = typeof options.onResetDefaults === 'function' ? options.onResetDefaults : null;
    this._onRestart = onRestart;
    this._onExit = onExit;
    this._onDismiss = typeof options.onDismiss === 'function' ? options.onDismiss : null;
    this._onSettingsChange = typeof options.onSettingsChange === 'function' ? options.onSettingsChange : null;
    this._settings = this._normalizeSettings(options.settings ?? this._settings);
    this._syncSettingsUi();

    const roundLabel = this._overlay?.querySelector?.('#pause-round-label');
    if (roundLabel) roundLabel.textContent = options.roundLabel ?? 'ROUND 1';
    this._setView(options.defaultView === 'settings' ? 'settings' : 'main');
    this._overlay.style.display = 'flex';
    this._emitUiSound('onOpen');
    if (options.releasePointerLock !== false && document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  resume() {
    this.close({ invokeResume: true });
  }

  requestResume() {
    if (typeof this._onResumeRequest === 'function') {
      this._onResumeRequest();
      return;
    }
    this.resume();
  }

  setSoundCallbacks(callbacks = {}) {
    this._soundCallbacks = {
      ...this._soundCallbacks,
      ...callbacks,
    };
  }

  _emitUiSound(eventName, ...args) {
    const callback = this._soundCallbacks?.[eventName];
    if (typeof callback !== 'function') return;
    callback(...args);
  }
}
