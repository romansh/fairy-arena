import { normalizeRuntimeTuning, saveRuntimeTuning, getBotCountForTeamSize } from '../core/RuntimeTuning.js';

export class TuningPanel {
  constructor(initialTuning, onChange, onClose = null) {
    this._value = normalizeRuntimeTuning(initialTuning);
    this._onChange = onChange;
    this._onClose = onClose;
    this._saveTimer = null;
    this._pendingSavePromise = null;
    this._isOpen = false;

    this._root = document.createElement('div');
    this._root.style.cssText = [
      'position:fixed',
      'top:20px',
      'right:20px',
      'width:min(360px,calc(100vw - 32px))',
      'padding:16px 16px 14px',
      'border:1px solid rgba(180,220,255,0.24)',
      'border-radius:16px',
      'background:rgba(8,14,24,0.94)',
      'box-shadow:0 18px 50px rgba(0,0,0,0.42)',
      'color:#e6f3ff',
      'font:13px/1.45 system-ui,sans-serif',
      'z-index:10020',
      'pointer-events:auto',
      'display:none',
    ].join(';');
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
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px">',
      '<div>',
      '<div style="font-size:16px;font-weight:800;letter-spacing:0.3px">Arena Tuning</div>',
      '<div style="margin-top:2px;color:#9db1c5;font-size:12px">F9 toggles this panel. Changes apply instantly.</div>',
      '</div>',
      '<button data-action="close" style="border:0;border-radius:10px;background:#173047;color:#d9eeff;padding:8px 10px;cursor:pointer">Close</button>',
      '</div>',
      this._controlMarkup('cloudAggression', 'Cloud Aggression', '0.20', '0.95', '0.01'),
      this._controlMarkup('cloudCaptureDiameter', 'Cloud Capture Diameter', '0.8', '4.4', '0.1'),
      this._controlMarkup('cloudSpeed', 'Cloud Speed', '0.6', '3.2', '0.1'),
      this._controlMarkup('fanLift', 'Fan Lift Force', '0.4', '8.0', '0.1'),
      this._controlMarkup('shotPower', 'Shot Power', '1', '10', '1'),
      this._controlMarkup('playerFlightSpeed', 'Player Flight Speed', '0.6', '2.2', '0.05'),
      this._controlMarkup('botFlightSpeed', 'Bot Flight Speed', '0.6', '2.2', '0.05'),
      this._controlMarkup('pointBlankPushRadii', 'Push Radius (fairy radii)', '0', '50', '1'),
      this._controlMarkup('initialTeamSize', 'Initial Team Size (restart)', '1', '10', '1'),
      this._controlMarkup('capturedBotsForRespawn', 'Respawn Wave Trigger', '1', '10', '1'),
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px">',
      '<div data-role="status" style="color:#8ac6a2;font-size:12px">Ready</div>',
      '<div style="color:#7e97b0;font-size:12px">Saved to public/game-tuning.json in dev mode</div>',
      '</div>',
    ].join('');

    this._statusEl = this._root.querySelector('[data-role="status"]');
    this._inputs = {
      cloudAggression: this._root.querySelector('[data-key="cloudAggression"]'),
      cloudCaptureDiameter: this._root.querySelector('[data-key="cloudCaptureDiameter"]'),
      cloudSpeed: this._root.querySelector('[data-key="cloudSpeed"]'),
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
      cloudSpeed: this._root.querySelector('[data-out="cloudSpeed"]'),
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
      '<label style="display:block;margin-top:10px">',
      `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px"><span>${label}</span><span data-out="${key}" style="font-variant-numeric:tabular-nums;color:#8fe1ff"></span></div>`,
      `<input data-key="${key}" type="range" min="${min}" max="${max}" step="${step}" style="width:100%;accent-color:#6fd3ff;cursor:pointer" />`,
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
    if (key === 'cloudSpeed') return `${value.toFixed(1)}`;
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