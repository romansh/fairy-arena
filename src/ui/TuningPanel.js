import { normalizeRuntimeTuning, saveRuntimeTuning } from '../core/RuntimeTuning.js';

export class TuningPanel {
  constructor(initialTuning, onChange) {
    this._value = normalizeRuntimeTuning(initialTuning);
    this._onChange = onChange;
    this._saveTimer = null;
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
      this._controlMarkup('cloudAggression', 'Cloud Aggression', '0.45', '1.40', '0.01'),
      this._controlMarkup('cloudCaptureDiameter', 'Cloud Capture Diameter', '3.2', '8.2', '0.1'),
      this._controlMarkup('cloudSpeed', 'Cloud Speed', '1.0', '8.0', '0.1'),
      this._controlMarkup('fanLift', 'Fan Lift Force', '0.6', '2.8', '0.05'),
      this._controlMarkup('freezeDuration', 'Freeze Duration (s)', '0.2', '3.0', '0.1'),
      this._controlMarkup('crystalSpeedMul', 'Crystal Speed Boost', '1.0', '3.0', '0.1'),
      this._controlMarkup('crystalDuration', 'Crystal Duration (s)', '1.0', '15.0', '0.5'),
      this._controlMarkup('botCount', 'Bot Count (restart)', '1', '20', '1'),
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
      freezeDuration: this._root.querySelector('[data-key="freezeDuration"]'),
      crystalSpeedMul: this._root.querySelector('[data-key="crystalSpeedMul"]'),
      crystalDuration: this._root.querySelector('[data-key="crystalDuration"]'),
      botCount: this._root.querySelector('[data-key="botCount"]'),
      capturedBotsForRespawn: this._root.querySelector('[data-key="capturedBotsForRespawn"]'),
    };
    this._outputs = {
      cloudAggression: this._root.querySelector('[data-out="cloudAggression"]'),
      cloudCaptureDiameter: this._root.querySelector('[data-out="cloudCaptureDiameter"]'),
      cloudSpeed: this._root.querySelector('[data-out="cloudSpeed"]'),
      fanLift: this._root.querySelector('[data-out="fanLift"]'),
      freezeDuration: this._root.querySelector('[data-out="freezeDuration"]'),
      crystalSpeedMul: this._root.querySelector('[data-out="crystalSpeedMul"]'),
      crystalDuration: this._root.querySelector('[data-out="crystalDuration"]'),
      botCount: this._root.querySelector('[data-out="botCount"]'),
      capturedBotsForRespawn: this._root.querySelector('[data-out="capturedBotsForRespawn"]'),
    };

    for (const input of Object.values(this._inputs)) {
      input.addEventListener('input', (event) => this._handleInput(event));
    }

    this._root.querySelector('[data-action="close"]').addEventListener('click', () => this.toggle(false));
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
    if (key === 'cloudCaptureDiameter') return `${value.toFixed(1)} m`;
    if (key === 'cloudSpeed') return `${value.toFixed(1)}`;
    if (key === 'freezeDuration' || key === 'crystalDuration') return `${value.toFixed(1)}s`;
    if (key === 'crystalSpeedMul') return `x${value.toFixed(1)}`;
    if (key === 'botCount') return `${Math.round(value)}`;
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
    this._saveTimer = setTimeout(async () => {
      this._statusEl.textContent = 'Saving...';
      await saveRuntimeTuning(this._value);
      this._statusEl.textContent = 'Saved';
    }, 180);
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