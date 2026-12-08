import { normalizeRuntimeTuning, saveRuntimeTuning, getBotCountForTeamSize } from '../core/RuntimeTuning.js';
import { ensureInternalUiTheme } from './InternalUiTheme.js';
import { ensureDevUiTheme } from './DevUiTheme.js';

export class TuningPanel {
  constructor(initialTuning, onChange, onClose = null) {
    this._value = normalizeRuntimeTuning(initialTuning);
    this._onChange = onChange;
    this._onClose = onClose;
    this._saveTimer = null;
    this._pendingSavePromise = null;
    this._isOpen = false;

    ensureInternalUiTheme();
    ensureDevUiTheme();
    this._root = document.createElement('div');
    this._root.className = 'fa-ui-floating-panel fa-ui-floating-panel--right';
    this._root.style.width = 'min(360px,calc(100vw - 32px))';
    this._root.style.display = 'none';
    document.body.appendChild(this._root);

    this._render();
    this._syncInputs();

    this._onKeyDown = this._onKeyDown.bind(this);
    window.addEventListener('keydown', this._onKeyDown);
  }

  setValue(nextValue) {
    this._value = normalizeRuntimeTuning(nextValue);
    this._syncInputs();
  }

  _render() {
    this._root.innerHTML = [
      '<div class="fa-ui-panel-head">',
      '<div>',
      '<div class="fa-ui-panel-title">Arena Tuning</div>',
      '<div class="fa-ui-panel-note">F9 toggles this panel in dev mode. Changes apply instantly.</div>',
      '</div>',
      '<button data-action="close" class="fa-ui-action fa-ui-action--slate" style="width:auto;margin:0;padding:8px 12px;font-size:13px">Close</button>',
      '</div>',
      this._controlMarkup('cloudAggression', 'Cloud Aggression', '0.20', '0.95', '0.01'),
      this._controlMarkup('cloudCaptureDiameter', 'Cloud Capture Diameter', '0.8', '4.4', '0.1'),
      this._controlMarkup('cloudSpeedPercent', 'Cloud Speed (% of fairy)', '10', '100', '1'),
      this._controlMarkup('fanLift', 'Fan Lift Force', '0.4', '8.0', '0.1'),
      this._controlMarkup('shotPower', 'Shot Power', '1', '20', '1'),
      this._controlMarkup('playerFlightSpeed', 'Player Flight Speed', '0.6', '2.2', '0.05'),
      this._controlMarkup('botFlightSpeed', 'Bot Flight Speed', '0.6', '2.2', '0.05'),
      this._controlMarkup('pointBlankPushRadii', 'Push Radius (fairy radii)', '0', '50', '1'),
      this._controlMarkup('initialTeamSize', 'Initial Team Size (restart)', '1', '10', '1'),
      this._controlMarkup('capturedBotsForRespawn', 'Respawn Wave Trigger', '1', '10', '1'),
      '<div class="fa-ui-panel-row">',
      '<div data-role="status" class="fa-ui-status">Ready</div>',
      '<div class="fa-ui-footnote">Saved to public/game-tuning.json in dev mode</div>',
      '</div>',
    ].join('');

    this._statusEl = this._root.querySelector('[data-role="status"]');
    this._inputs = {
      cloudAggression: this._root.querySelector('[data-key="cloudAggression"]'),
      cloudCaptureDiameter: this._root.querySelector('[data-key="cloudCaptureDiameter"]'),
      cloudSpeedPercent: this._root.querySelector('[data-key="cloudSpeedPercent"]'),
      fanLift: this._root.querySelector('[data-key="fanLift"]'),
      shotPower: this._root.querySelector('[data-key="shotPower"]'),
      playerFlightSpeed: this._root.querySelector('[data-key="playerFlightSpeed"]'),
      botFlightSpeed: this._root.querySelector('[data-key="botFlightSpeed"]'),
      pointBlankPushRadii: this._root.querySelector('[data-key="pointBlankPushRadii"]'),
      initialTeamSize: this._root.querySelector('[data-key="initialTeamSize"]'),
      capturedBotsForRespawn: this._root.querySelector('[data-key="capturedBotsForRespawn"]'),
    };
    this._outputs = {
      cloudAggression: this._root.querySelector('[data-out="cloudAggression"]'),
      cloudCaptureDiameter: this._root.querySelector('[data-out="cloudCaptureDiameter"]'),
      cloudSpeedPercent: this._root.querySelector('[data-out="cloudSpeedPercent"]'),
      fanLift: this._root.querySelector('[data-out="fanLift"]'),
      shotPower: this._root.querySelector('[data-out="shotPower"]'),
      playerFlightSpeed: this._root.querySelector('[data-out="playerFlightSpeed"]'),
      botFlightSpeed: this._root.querySelector('[data-out="botFlightSpeed"]'),
      pointBlankPushRadii: this._root.querySelector('[data-out="pointBlankPushRadii"]'),
      initialTeamSize: this._root.querySelector('[data-out="initialTeamSize"]'),
      capturedBotsForRespawn: this._root.querySelector('[data-out="capturedBotsForRespawn"]'),
    };

    for (const input of Object.values(this._inputs)) {
      input.addEventListener('input', (event) => this._handleInput(event));
    }

    this._root.querySelector('[data-action="close"]').addEventListener('click', async () => {
      await this._flushSave();
      this.toggle(false);
      if (this._onClose) await this._onClose();
    });
  }

  _controlMarkup(key, label, min, max, step) {
    return [
      '<label class="fa-ui-control">',
      `<div class="fa-ui-control-row"><span>${label}</span><span data-out="${key}" class="fa-ui-control-value"></span></div>`,
      `<input data-key="${key}" class="fa-ui-range" type="range" min="${min}" max="${max}" step="${step}" />`,
      '</label>',
    ].join('');
  }

  _syncInputs() {
    if (!this._inputs) return;
    for (const [key, input] of Object.entries(this._inputs)) {
      input.value = `${this._value[key]}`;
      this._outputs[key].textContent = this._formatValue(key, this._value[key]);
    }
  }

  _formatValue(key, value) {
    if (key === 'shotPower') return `${Math.round(value)}`;
    if (key === 'cloudCaptureDiameter') return `${value.toFixed(1)} m`;
    if (key === 'cloudSpeedPercent') return `${Math.round(value)}%`;
    if (key === 'playerFlightSpeed' || key === 'botFlightSpeed') return `x${value.toFixed(2)}`;
    if (key === 'pointBlankPushRadii') return `${Math.round(value)}r`;
    if (key === 'initialTeamSize') return `${Math.round(value)} per team / ${getBotCountForTeamSize(value)} bots total`;
    if (key === 'capturedBotsForRespawn') return `${Math.round(value)}`;
    return value.toFixed(2);
  }

  _handleInput(event) {
    const key = event.currentTarget.dataset.key;
    this._value = normalizeRuntimeTuning({ ...this._value, [key]: Number(event.currentTarget.value) });
    this._syncInputs();
    this._statusEl.textContent = 'Applying...';
    this._onChange(this._value);

    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this._pendingSavePromise = this._saveCurrentValue();
    }, 180);
  }

  async _saveCurrentValue() {
    this._statusEl.textContent = 'Saving...';
    await saveRuntimeTuning(this._value);
    this._statusEl.textContent = 'Saved';
  }

  async _flushSave() {
    clearTimeout(this._saveTimer);
    if (!this._pendingSavePromise) {
      this._pendingSavePromise = this._saveCurrentValue();
    }
    try {
      await this._pendingSavePromise;
    } finally {
      this._pendingSavePromise = null;
    }
  }

  _onKeyDown(event) {
    if (!import.meta.env.DEV) return;
    if (event.key !== 'F9') return;
    event.preventDefault();
    this.toggle();
  }

  toggle(force) {
    this._isOpen = typeof force === 'boolean' ? force : !this._isOpen;
    this._root.style.display = this._isOpen ? 'block' : 'none';
    if (this._isOpen && document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }
}