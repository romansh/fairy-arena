import { ensureInternalUiTheme, sparklesMarkup } from './InternalUiTheme.js';
import { ensureDevUiTheme } from './DevUiTheme.js';
import { DEV_TOOLS } from '../buildFlags.js';
import {
  SENSITIVITY_MIN,
  SENSITIVITY_MAX,
  sensitivityFromSlider,
  sensitivityToSlider,
} from '../core/Settings.js';

function clamp(value, min, max, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, numeric));
}

// The sensitivity slider is logarithmic (see Settings.js) and runs 0..SLIDER_STEPS.
const SENSITIVITY_SLIDER_STEPS = 40;

export const GRAPHICS_CHOICES = Object.freeze(['auto', 'high', 'medium', 'low']);

/** The Music on/off row. Off while in-game music is silent by design (only the victory march plays). */
const SHOW_MUSIC_ROW = false;

const DEFAULT_GRAPHICS = Object.freeze({ available: false, preference: 'auto', activeTier: null });

const DEFAULT_PAUSE_SETTINGS = Object.freeze({
  // player settings
  soundOn: true,
  musicOn: true,
  volume: 1,
  sensitivity: 1,
  mouseCapture: true,
  showMouseCapture: true, // false in touch mode: a finger has no mouse to capture or aim with
  soundMutedByPortal: false,
  graphics: DEFAULT_GRAPHICS,
  // developer tuning (only shown with devTools)
  shape: 'spherical',
  arenaRadius: 24,
  arenaHeight: 25,
  roundCount: 10,
  initialTeamSize: 3,
});

function capitalise(text) {
  const value = String(text ?? '');
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}

function normalizeGraphics(graphics, previous = DEFAULT_GRAPHICS) {
  const source = graphics && typeof graphics === 'object' ? graphics : previous;
  const preference = GRAPHICS_CHOICES.includes(source.preference) ? source.preference : 'auto';
  const tier = GRAPHICS_CHOICES.includes(source.activeTier) && source.activeTier !== 'auto' ? source.activeTier : null;
  return { available: source.available === true, preference, activeTier: tier };
}

/** Complete, valid menu state from a (partial) one; `previous` supplies what is missing. */
export function normalizePauseSettings(settings = {}, previous = DEFAULT_PAUSE_SETTINGS) {
  const bool = (key) => (typeof settings[key] === 'boolean' ? settings[key] : previous[key]);
  const shape = settings.shape === 'rectangular' || settings.shape === 'cylindrical' || settings.shape === 'spherical'
    ? settings.shape
    : previous.shape;
  return {
    soundOn: bool('soundOn'),
    musicOn: bool('musicOn'),
    volume: clamp(settings.volume, 0, 1, previous.volume),
    sensitivity: clamp(settings.sensitivity, SENSITIVITY_MIN, SENSITIVITY_MAX, previous.sensitivity),
    mouseCapture: bool('mouseCapture'),
    showMouseCapture: bool('showMouseCapture'),
    soundMutedByPortal: bool('soundMutedByPortal'),
    graphics: normalizeGraphics(settings.graphics ?? previous.graphics, previous.graphics),
    shape,
    arenaRadius: clamp(settings.arenaRadius, 6, 110, previous.arenaRadius),
    arenaHeight: clamp(settings.arenaHeight, 8, 120, previous.arenaHeight),
    roundCount: Math.round(clamp(settings.roundCount, 1, 20, previous.roundCount)),
    initialTeamSize: Math.round(clamp(settings.initialTeamSize, 1, 10, previous.initialTeamSize)),
  };
}

export function formatPauseSettingValue(key, value) {
  if (key === 'arenaRadius' || key === 'arenaHeight') return `${value.toFixed(1)} m`;
  if (key === 'roundCount' || key === 'initialTeamSize') return `${Math.round(value)}`;
  if (key === 'volume') return `${Math.round(value * 100)}%`;
  if (key === 'sensitivity') return `${value.toFixed(2)}x`;
  return `${value}`;
}

/** Label of a graphics choice; "Auto" carries the tier it currently runs at. */
export function graphicsChoiceLabel(choice, graphics) {
  if (choice === 'auto') {
    return graphics?.preference === 'auto' && graphics?.activeTier
      ? `Auto (${capitalise(graphics.activeTier)})`
      : 'Auto';
  }
  return capitalise(choice);
}

function toggleRow(key, label) {
  return [
    `<div class="fa-ui-pause-row fa-ui-pause-row--toggle" data-setting-row="${key}">`,
    `<span class="fa-ui-pause-label" id="pause-label-${key}" data-setting-label="${key}">${label}</span>`,
    `<button type="button" class="fa-ui-pause-toggle" data-setting-toggle="${key}" role="switch" aria-checked="true" aria-labelledby="pause-label-${key}">ON</button>`,
    '</div>',
  ].join('');
}

function sliderRow(key, label, { min, max, step }) {
  return [
    `<label class="fa-ui-pause-row fa-ui-pause-row--slider" data-setting-row="${key}">`,
    `<span class="fa-ui-pause-label">${label}</span>`,
    `<input data-setting="${key}" class="fa-ui-range" type="range" min="${min}" max="${max}" step="${step}" />`,
    `<span data-setting-out="${key}" class="fa-ui-pause-value"></span>`,
    '</label>',
  ].join('');
}

const PLAYER_SLIDERS = {
  volume: { min: 0, max: 100, step: 1 },
  sensitivity: { min: 0, max: SENSITIVITY_SLIDER_STEPS, step: 1 },
};
// The developer block (arena size, round count, free-fly) exists in developer builds only.
const DEV_SLIDERS = DEV_TOOLS ? {
  arenaRadius: { min: 6, max: 110, step: 0.5 },
  arenaHeight: { min: 8, max: 120, step: 0.5 },
  roundCount: { min: 1, max: 20, step: 1 },
  initialTeamSize: { min: 1, max: 10, step: 1 },
} : {};
/** Keeps the filled part of a slider's track (the theme's --fill) in step with its value. */
function syncSliderFill(input) {
  if (typeof input?.style?.setProperty !== 'function') return;
  const min = Number(input.min ?? 0);
  const max = Number(input.max ?? 100);
  const value = Number(input.value);
  if (!Number.isFinite(value) || !(max > min)) return;
  const share = Math.min(1, Math.max(0, (value - min) / (max - min)));
  input.style.setProperty('--fill', `${(share * 100).toFixed(1)}%`);
}

// Changes that are applied while the slider moves; the developer sliders rebuild the arena, so they wait for release.
const LIVE_SLIDER_KEYS = new Set(['volume', 'sensitivity']);

const TOGGLE_KEYS = ['soundOn', 'musicOn', 'mouseCapture'];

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
    this._onMainMenu = null;
    this._soundCallbacks = {
      onOpen: null,
      onClose: null,
      onNavigate: null,
      onConfirm: null,
      onVolumePreview: null,
    };
    this._lastVolumePreviewAt = 0;
    this._suspendSettingsEvents = false;
    this._silentFocus = false;
    this._pressStartedInCard = false;
    this._devTools = false;
    this._settings = normalizePauseSettings({}, DEFAULT_PAUSE_SETTINGS);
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

    // Developer controls: only built into developer builds, only shown when Game says so (?dev=1).
    let devBlock = '';
    if (DEV_TOOLS) {
      ensureDevUiTheme();
      devBlock = [
        '<div id="pause-dev-block" class="fa-ui-pause-dev" style="display:none">',
        '<div class="fa-ui-pause-dev-title">DEVELOPER</div>',
        '<div class="fa-ui-pause-dev-grid">',
        '<div class="fa-ui-pause-settings">',
        sliderRow('arenaRadius', 'Arena Radius', DEV_SLIDERS.arenaRadius),
        sliderRow('arenaHeight', 'Arena Height', DEV_SLIDERS.arenaHeight),
        sliderRow('roundCount', 'Round Count', DEV_SLIDERS.roundCount),
        sliderRow('initialTeamSize', 'Initial Team Size', DEV_SLIDERS.initialTeamSize),
        '</div>',
        '<div class="fa-ui-pause-actions fa-ui-pause-actions--dev">',
        '<button id="pause-settings-reset-defaults" type="button" class="fa-ui-action fa-ui-action--slate fa-ui-action--small">RESET TO DEFAULTS</button>',
        '<button id="pause-exit" type="button" class="fa-ui-action fa-ui-action--pause-spectator fa-ui-action--small">FREE-FLY SPECTATOR</button>',
        '<div class="fa-ui-pause-dev-note">F8: shoot sound style</div>',
        '</div>',
        '</div>',
        '</div>',
      ].join('');
    }

    overlay.innerHTML = [
      '<div class="fa-ui-card fa-ui-modal-card fa-ui-modal-card--pause" role="dialog" aria-modal="true" aria-labelledby="pause-title">',
      sparklesMarkup(),
      '<div id="pause-main-view" class="fa-ui-pause-view">',
      '<div id="pause-title" class="fa-ui-modal-title">PAUSED</div>',
      '<div><div id="pause-round-label" class="fa-ui-modal-subtitle">ROUND 1</div></div>',
      '<div class="fa-ui-pause-layout">',
      '<div class="fa-ui-pause-actions">',
      '<button id="pause-resume" type="button" class="fa-ui-action fa-ui-action--pause-resume fa-ui-action--big">RESUME</button>',
      '<button id="pause-restart" type="button" class="fa-ui-action fa-ui-action--pause-restart">RESTART</button>',
      '<button id="pause-main-menu" type="button" class="fa-ui-action fa-ui-action--slate">MAIN MENU</button>',
      '</div>',
      '<div class="fa-ui-pause-settings" role="group" aria-label="Settings">',
      toggleRow('soundOn', 'Sound'),
      // Gameplay and pause music are deliberately near-silent (Audio._getMusicVolumeForState), so a
      // Music switch would do nothing a player can hear; the row stays hidden until that changes.
      SHOW_MUSIC_ROW ? toggleRow('musicOn', 'Music') : '',
      sliderRow('volume', 'Volume', PLAYER_SLIDERS.volume),
      sliderRow('sensitivity', 'Mouse Sensitivity', PLAYER_SLIDERS.sensitivity),
      // Mouse capture (pointer lock) on/off; Off = the fairy follows the visible cursor.
      toggleRow('mouseCapture', 'Mouse Capture'),
      '<div class="fa-ui-pause-row fa-ui-pause-row--graphics" data-setting-row="graphics" style="display:none">',
      '<span class="fa-ui-pause-label" id="pause-label-graphics">Graphics</span>',
      '<div class="fa-ui-pause-choices" role="radiogroup" aria-labelledby="pause-label-graphics">',
      GRAPHICS_CHOICES.map((choice) => (
        `<button type="button" class="fa-ui-pause-choice" role="radio" aria-checked="false" data-graphics="${choice}">${capitalise(choice)}</button>`
      )).join(''),
      '</div>',
      '</div>',
      '</div>',
      '</div>',
      devBlock,
      '</div>',
      '<div id="pause-confirm-view" class="fa-ui-pause-view" style="display:none" role="alertdialog" aria-labelledby="pause-confirm-title" aria-describedby="pause-confirm-text">',
      '<div id="pause-confirm-title" class="fa-ui-modal-title">RESTART?</div>',
      '<div id="pause-confirm-text" class="fa-ui-modal-text">Restart from round 1? Score and progress will be reset.</div>',
      '<div class="fa-ui-pause-confirm-actions">',
      '<button id="pause-confirm-yes" type="button" class="fa-ui-action fa-ui-action--confirm-danger">RESTART</button>',
      '<button id="pause-confirm-no" type="button" class="fa-ui-action">CANCEL</button>',
      '</div>',
      '</div>',
      '</div>',
    ].join('');

    document.body.appendChild(overlay);
    this._overlay = overlay;
    this._card = overlay.querySelector('.fa-ui-modal-card--pause');
    this._mainView = overlay.querySelector('#pause-main-view');
    this._confirmView = overlay.querySelector('#pause-confirm-view');
    this._devBlock = overlay.querySelector('#pause-dev-block');
    this._settingsRows = {};
    this._settingsInputs = {};
    this._settingsOutputs = {};
    this._toggles = {};
    for (const key of [...TOGGLE_KEYS, ...Object.keys(PLAYER_SLIDERS), ...Object.keys(DEV_SLIDERS), 'graphics']) {
      this._settingsRows[key] = overlay.querySelector(`[data-setting-row="${key}"]`);
    }
    for (const key of [...Object.keys(PLAYER_SLIDERS), ...Object.keys(DEV_SLIDERS)]) {
      this._settingsInputs[key] = overlay.querySelector(`[data-setting="${key}"]`);
      this._settingsOutputs[key] = overlay.querySelector(`[data-setting-out="${key}"]`);
    }
    for (const key of TOGGLE_KEYS) {
      this._toggles[key] = overlay.querySelector(`[data-setting-toggle="${key}"]`);
    }
    this._mouseCaptureToggle = this._toggles.mouseCapture;
    this._soundLabel = overlay.querySelector('[data-setting-label="soundOn"]');
    this._graphicsButtons = [...overlay.querySelectorAll('[data-graphics]')];
    this._roundLabel = overlay.querySelector('#pause-round-label');
    this._resumeButton = overlay.querySelector('#pause-resume');
    this._restartButton = overlay.querySelector('#pause-restart');
    this._confirmNoButton = overlay.querySelector('#pause-confirm-no');

    overlay.querySelector('#pause-resume').addEventListener('click', (e) => {
      e.stopPropagation();
      this.requestResume();
    });
    // RESTART wipes the score and the round progress: it asks first, inside the menu.
    overlay.querySelector('#pause-restart').addEventListener('click', (e) => {
      e.stopPropagation();
      this._setView('confirm');
    });
    overlay.querySelector('#pause-confirm-yes').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._onRestart) this._onRestart();
      this.resume();
    });
    overlay.querySelector('#pause-confirm-no').addEventListener('click', (e) => {
      e.stopPropagation();
      this._setView('main');
    });
    // Back to the title screen: the round in play is dropped, the round progress stays.
    overlay.querySelector('#pause-main-menu').addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof this._onMainMenu !== 'function') return;
      this._onMainMenu();
      this.resume();
    });
    if (DEV_TOOLS) {
      overlay.querySelector('#pause-exit')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this._onExit) this._onExit();
        this.close({ invokeResume: false });
      });
      overlay.querySelector('#pause-settings-reset-defaults')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof this._onResetDefaults !== 'function') return;
        const nextSettings = this._onResetDefaults();
        if (!nextSettings || typeof nextSettings !== 'object') return;
        this._settings = normalizePauseSettings(nextSettings, this._settings);
        this._syncSettingsUi();
        this._emitSettingsChange();
      });
    }

    for (const key of TOGGLE_KEYS) {
      this._toggles[key]?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleSetting(key);
      });
    }

    for (const button of this._graphicsButtons) {
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setGraphicsPreference(button.dataset.graphics);
      });
    }
    // Radio group: left / right (and up / down) move the choice, like the native control.
    this._settingsRows.graphics?.addEventListener('keydown', (e) => this._handleGraphicsKey(e));

    for (const button of overlay.querySelectorAll('button')) {
      button.addEventListener('mouseenter', () => this._emitUiSound('onNavigate'));
      button.addEventListener('focus', () => {
        if (!this._silentFocus) this._emitUiSound('onNavigate');
      });
      button.addEventListener('click', () => this._emitUiSound('onConfirm'));
    }

    for (const [key, input] of Object.entries(this._settingsInputs)) {
      if (!input) continue;
      input.addEventListener('input', (event) => this._handleSettingInput(event, key, false));
      input.addEventListener('change', (event) => this._handleSettingInput(event, key, true));
    }

    // Tab stays inside the open menu.
    overlay.addEventListener('keydown', (e) => this._handleTrapKey(e));

    // A press that starts in the card (a slider dragged past its end) must not count as a click outside.
    overlay.addEventListener('pointerdown', (e) => {
      this._pressStartedInCard = Boolean(this._card && this._card.contains(e.target));
    });
    overlay.addEventListener('click', (e) => {
      if (this._card && this._card.contains(e.target)) return;
      if (this._pressStartedInCard) {
        this._pressStartedInCard = false;
        return;
      }
      if (this._onDismiss) {
        this._onDismiss();
        return;
      }
      this.requestResume();
    });

    this._syncSettingsUi();
  }

  // --- views ---------------------------------------------------------------------------------

  _setView(view = 'main') {
    const previousView = this._view;
    this._view = view === 'confirm' ? 'confirm' : 'main';
    if (previousView !== this._view) this._emitUiSound('onNavigate');
    if (this._mainView?.style) this._mainView.style.display = this._view === 'main' ? 'block' : 'none';
    if (this._confirmView?.style) this._confirmView.style.display = this._view === 'confirm' ? 'block' : 'none';
    this._card?.classList?.toggle?.('is-confirm', this._view === 'confirm');
    if (previousView !== this._view && this._paused) {
      // Cancel is the safe default; coming back, the focus returns to the button that was used.
      this._focus(this._view === 'confirm' ? this._confirmNoButton : this._restartButton);
    }
  }

  get isConfirming() { return this._view === 'confirm'; }

  /** Esc / P while the restart question is open answer "Cancel". True when the key was used up that way. */
  dismissConfirm() {
    if (!this._paused || this._view !== 'confirm') return false;
    this._setView('main');
    return true;
  }

  _focus(element) {
    if (!element || typeof element.focus !== 'function') return;
    this._silentFocus = true;
    try {
      element.focus({ preventScroll: true });
    } catch {
      // a detached or hidden element: nothing to focus
    } finally {
      this._silentFocus = false;
    }
  }

  _focusableControls() {
    if (!this._card) return [];
    const selector = 'button:not([disabled]):not([tabindex="-1"]), input:not([disabled])';
    return [...this._card.querySelectorAll(selector)].filter((el) => el.offsetParent !== null || el.getClientRects?.().length > 0);
  }

  _handleTrapKey(e) {
    if (e.key !== 'Tab' || !this._paused) return;
    const controls = this._focusableControls();
    if (controls.length === 0) return;
    const first = controls[0];
    const last = controls[controls.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !this._card.contains(active))) {
      e.preventDefault();
      this._focus(last);
    } else if (!e.shiftKey && (active === last || !this._card.contains(active))) {
      e.preventDefault();
      this._focus(first);
    }
  }

  _handleGraphicsKey(e) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const current = Math.max(0, GRAPHICS_CHOICES.indexOf(this._settings.graphics.preference));
    const next = GRAPHICS_CHOICES[(current + step + GRAPHICS_CHOICES.length) % GRAPHICS_CHOICES.length];
    this.setGraphicsPreference(next);
    this._focus(this._graphicsButtons.find((button) => button.dataset.graphics === next));
  }

  // --- state ---------------------------------------------------------------------------------

  _normalizeSettings(settings = {}) {
    return normalizePauseSettings(settings, this._settings ?? DEFAULT_PAUSE_SETTINGS);
  }

  /** Flips an on/off row (soundOn, musicOn, mouseCapture) and reports it through onSettingsChange. */
  toggleSetting(key) {
    if (!TOGGLE_KEYS.includes(key)) return;
    this._settings = this._normalizeSettings({ ...this._settings, [key]: !this._settings[key] });
    this._syncToggleUi();
    this._emitSettingsChange();
  }

  /** Flips "Mouse Capture" and reports it through onSettingsChange (Game applies it). */
  toggleMouseCapture() {
    this.toggleSetting('mouseCapture');
  }

  setGraphicsPreference(choice) {
    if (!GRAPHICS_CHOICES.includes(choice) || !this._settings.graphics.available) return;
    if (choice === this._settings.graphics.preference) return;
    this._settings = this._normalizeSettings({
      ...this._settings,
      graphics: { ...this._settings.graphics, preference: choice },
    });
    this._syncGraphicsUi();
    this._emitSettingsChange();
  }

  /** The rows that only make sense with a mouse are hidden in touch mode: Game says which mode it is. */
  setMouseCaptureVisible(visible) {
    this._settings = this._normalizeSettings({ ...this._settings, showMouseCapture: visible !== false });
    this._syncMouseRowsUi();
  }

  /** Brings the rows in line with state that changed outside the menu (the M key, the portal's mute, the active tier). Reports nothing. */
  refreshSettings(patch = {}) {
    this._settings = this._normalizeSettings({ ...this._settings, ...patch });
    this._syncSettingsUi();
  }

  setDevToolsVisible(visible) {
    this._devTools = DEV_TOOLS && visible === true;
    if (this._devBlock?.style) this._devBlock.style.display = this._devTools ? 'block' : 'none';
  }

  _syncToggleUi() {
    const settings = this._settings;
    for (const key of TOGGLE_KEYS) {
      const toggle = this._toggles?.[key];
      if (!toggle) continue;
      // A portal that muted the game wins over the in-game switch: the row shows what the player hears.
      const on = key === 'soundOn'
        ? settings.soundOn !== false && settings.soundMutedByPortal !== true
        : settings[key] !== false;
      toggle.textContent = on ? 'ON' : 'OFF';
      toggle.setAttribute?.('aria-checked', on ? 'true' : 'false');
    }
    if (this._soundLabel) {
      this._soundLabel.textContent = settings.soundMutedByPortal === true ? 'Sound (muted by site)' : 'Sound';
    }
  }

  _syncMouseRowsUi() {
    const show = this._settings.showMouseCapture !== false;
    for (const key of ['mouseCapture', 'sensitivity']) {
      const row = this._settingsRows?.[key];
      if (row?.style) row.style.display = show ? '' : 'none';
    }
  }

  _syncGraphicsUi() {
    const graphics = this._settings.graphics;
    const row = this._settingsRows?.graphics;
    if (row?.style) row.style.display = graphics.available ? '' : 'none';
    for (const button of this._graphicsButtons ?? []) {
      const choice = button.dataset?.graphics;
      const selected = choice === graphics.preference;
      button.textContent = graphicsChoiceLabel(choice, graphics);
      button.setAttribute?.('aria-checked', selected ? 'true' : 'false');
      // Roving tab stop: Tab enters the group at the selected choice, the arrows move inside it.
      button.setAttribute?.('tabindex', selected ? '0' : '-1');
    }
  }

  _sliderValueFor(key) {
    if (key === 'volume') return Math.round(this._settings.volume * 100);
    if (key === 'sensitivity') return Math.round(sensitivityToSlider(this._settings.sensitivity) * SENSITIVITY_SLIDER_STEPS);
    return this._settings[key];
  }

  _syncSettingsUi() {
    this._suspendSettingsEvents = true;
    for (const [key, input] of Object.entries(this._settingsInputs ?? {})) {
      if (!input) continue;
      input.value = `${this._sliderValueFor(key)}`;
      syncSliderFill(input);
      const out = this._settingsOutputs?.[key];
      if (out) out.textContent = formatPauseSettingValue(key, this._settings[key]);
    }
    this._syncSettingsVisibility();
    this._syncToggleUi();
    this._syncMouseRowsUi();
    this._syncGraphicsUi();
    this._suspendSettingsEvents = false;
  }

  _syncSettingsVisibility() {
    const showRadius = this._settings.shape === 'spherical' || this._settings.shape === 'cylindrical';
    if (this._settingsRows?.arenaRadius?.style) {
      this._settingsRows.arenaRadius.style.display = showRadius ? '' : 'none';
    }
  }

  _emitSettingsChange() {
    if (this._suspendSettingsEvents) return;
    if (typeof this._onSettingsChange !== 'function') return;
    this._onSettingsChange({ ...this._settings, graphics: { ...this._settings.graphics } });
  }

  _handleSettingInput(event, key, commit = false) {
    if (!event?.currentTarget || this._suspendSettingsEvents) return;
    syncSliderFill(event.currentTarget);
    const raw = Number(event.currentTarget.value);
    let nextValue = raw;
    if (key === 'volume') nextValue = raw / 100;
    else if (key === 'sensitivity') nextValue = sensitivityFromSlider(raw / SENSITIVITY_SLIDER_STEPS);
    else if (key === 'roundCount' || key === 'initialTeamSize') nextValue = Math.round(raw);

    this._settings = this._normalizeSettings({ ...this._settings, [key]: nextValue });
    const out = this._settingsOutputs?.[key];
    if (out) out.textContent = formatPauseSettingValue(key, this._settings[key]);

    if (LIVE_SLIDER_KEYS.has(key) || commit) {
      this._emitSettingsChange();
    }

    if (key === 'volume') {
      const now = (typeof performance !== 'undefined' && performance.now)
        ? performance.now()
        : Date.now();
      if (commit || now - this._lastVolumePreviewAt >= 120) {
        this._lastVolumePreviewAt = now;
        this._emitUiSound('onVolumePreview', this._settings.volume, commit);
      }
    }
  }

  // --- opening and closing -------------------------------------------------------------------

  get isPaused() { return this._paused; }

  close({ invokeResume = false } = {}) {
    if (!this._paused) return;
    this._paused = false;
    if (this._overlay?.style) this._overlay.style.display = 'none';
    this._onDismiss = null;
    this._onResumeRequest = null;
    this._onResetDefaults = null;
    this._onMainMenu = null;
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
    this._onMainMenu = typeof options.onMainMenu === 'function' ? options.onMainMenu : null;
    this._onRestart = onRestart;
    this._onExit = onExit;
    this._onDismiss = typeof options.onDismiss === 'function' ? options.onDismiss : null;
    this._onSettingsChange = typeof options.onSettingsChange === 'function' ? options.onSettingsChange : null;
    this._settings = this._normalizeSettings(options.settings ?? this._settings);
    this._syncSettingsUi();
    this.setDevToolsVisible(options.devTools === true);

    if (this._roundLabel) this._roundLabel.textContent = options.roundLabel ?? 'ROUND 1';
    this._setView('main');
    this._overlay.style.display = 'flex';
    this._emitUiSound('onOpen');
    if (options.releasePointerLock !== false && document.pointerLockElement) {
      document.exitPointerLock();
    }
    // RESUME has the focus, so Enter resumes and Tab walks the rest of the menu.
    this._focus(this._resumeButton);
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
