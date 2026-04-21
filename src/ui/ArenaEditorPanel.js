import {
  DEFAULT_ARENA_CONFIG,
  ARENA_SHAPES,
  ARENA_TEXTURE_PRESETS,
  normalizeArenaConfig,
  saveArenaConfigToStorage,
} from '../core/ArenaConfig.js';

export class ArenaEditorPanel {
  constructor(initialConfig, handlers = {}) {
    this._value = normalizeArenaConfig(initialConfig);
    this._handlers = handlers;
    this._isOpen = false;

    this._root = document.createElement('div');
    this._root.style.cssText = [
      'position:fixed',
      'top:20px',
      'left:20px',
      'width:min(420px,calc(100vw - 32px))',
      'max-height:calc(100vh - 40px)',
      'overflow:auto',
      'padding:16px',
      'border:1px solid rgba(187,227,255,0.24)',
      'border-radius:18px',
      'background:rgba(6,10,18,0.95)',
      'box-shadow:0 22px 64px rgba(0,0,0,0.46)',
      'color:#e6f3ff',
      'font:13px/1.45 system-ui,sans-serif',
      'z-index:10023',
      'display:none',
      'pointer-events:auto',
    ].join(';');
    document.body.appendChild(this._root);

    this._render();
    this.setValue(this._value);
    this._bindGlobalKey();
  }

  _bindGlobalKey() {
    this._onKeyDown = (event) => {
      if (event.key !== 'F10') return;
      event.preventDefault();
      this.toggle();
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  _render() {
    this._root.innerHTML = [
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px">',
      '<div><div style="font-size:17px;font-weight:800">Arena Editor</div><div style="margin-top:2px;color:#9eb5c8;font-size:12px">F10 toggles. Only geometry and wall or ceiling materials are editable.</div></div>',
      '<button data-action="close" style="border:0;border-radius:10px;background:#173047;color:#d9eeff;padding:8px 10px;cursor:pointer">Close</button>',
      '</div>',
      this._selectMarkup('shape', 'Arena shape', ARENA_SHAPES),
      this._rangeMarkup('width', 'Width', 12, 220, 0.5),
      this._rangeMarkup('depth', 'Depth', 12, 220, 0.5),
      this._rangeMarkup('height', 'Height', 8, 120, 0.5),
      this._rangeMarkup('glassTreeHeight', 'Glass tree max height (m)', 2, 120, 0.5),
      this._selectMarkup('wallTexture', 'Wall texture', ARENA_TEXTURE_PRESETS),
      this._selectMarkup('ceilingTexture', 'Ceiling texture', ARENA_TEXTURE_PRESETS),
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:16px">',
      '<button data-action="reset" style="border:0;border-radius:10px;background:#362121;color:#ffd6cf;padding:9px 10px;cursor:pointer">Reset</button>',
      '</div>',
      '<div data-role="status" style="margin-top:10px;color:#8fc7a0;font-size:12px">Ready</div>',
    ].join('');

    this._statusEl = this._root.querySelector('[data-role="status"]');

    this._root.querySelector('[data-action="close"]').addEventListener('click', () => this.toggle(false));
    this._root.querySelector('[data-action="reset"]').addEventListener('click', () => {
      this._apply(DEFAULT_ARENA_CONFIG);
      this._statusEl.textContent = 'Arena reset';
    });

    for (const element of this._root.querySelectorAll('input[data-key], select[data-key], textarea[data-key]')) {
      const eventName = element.tagName === 'SELECT' || element.type === 'text' ? 'change' : 'input';
      element.addEventListener(eventName, (event) => this._handleInput(event));
    }
  }

  _selectMarkup(key, label, options) {
    return [
      '<label style="display:block;margin-top:10px">',
      `<div style="margin-bottom:6px">${label}</div>`,
      `<select data-key="${key}" style="width:100%;border-radius:10px;border:1px solid rgba(170,210,240,0.2);background:#101b28;color:#e6f3ff;padding:9px">${options.map((option) => `<option value="${option}">${option}</option>`).join('')}</select>`,
      '</label>',
    ].join('');
  }

  _rangeMarkup(key, label, min, max, step) {
    return [
      '<label style="display:block;margin-top:10px">',
      `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px"><span>${label}</span><span data-out="${key}" style="color:#8fe1ff;font-variant-numeric:tabular-nums"></span></div>`,
      `<input data-key="${key}" type="range" min="${min}" max="${max}" step="${step}" style="width:100%;accent-color:#7de0ff;cursor:pointer" />`,
      '</label>',
    ].join('');
  }

  _getByPath(source, path) {
    return path.split('.').reduce((value, part) => value?.[part], source);
  }

  _setByPath(target, path, rawValue) {
    const parts = path.split('.');
    const next = typeof globalThis.structuredClone === 'function'
      ? globalThis.structuredClone(target)
      : JSON.parse(JSON.stringify(target));
    let ref = next;
    for (let i = 0; i < parts.length - 1; i++) {
      ref[parts[i]] = { ...(ref[parts[i]] ?? {}) };
      ref = ref[parts[i]];
    }
    ref[parts[parts.length - 1]] = rawValue;
    return next;
  }

  _handleInput(event) {
    const key = event.currentTarget.dataset.key;
    const rawValue = event.currentTarget.type === 'range' ? Number(event.currentTarget.value) : event.currentTarget.value;
    this._apply(this._coerceEditorArenaConfig(this._setByPath(this._value, key, rawValue), key));
  }

  _coerceEditorArenaConfig(nextValue, changedKey = '') {
    const next = typeof globalThis.structuredClone === 'function'
      ? globalThis.structuredClone(nextValue)
      : JSON.parse(JSON.stringify(nextValue));
    if (changedKey === 'height' || changedKey === 'shape' || changedKey === '') {
      if (next.shape === 'spherical') {
        const roofThickness = Math.min(8, Math.max(2.8, next.height * 0.18));
        next.roundingStartHeight = Math.max(1, next.height - roofThickness);
      } else {
        next.roundingStartHeight = next.height;
      }
    }
    if (Number.isFinite(next.height)) {
      next.glassTreeHeight = Math.min(next.height, Math.max(2, Number(next.glassTreeHeight ?? 2)));
    }
    return next;
  }

  _syncInputs() {
    for (const input of this._root.querySelectorAll('input[data-key], select[data-key]')) {
      const key = input.dataset.key;
      const value = this._getByPath(this._value, key);
      if (key === 'glassTreeHeight' && input.type === 'range') {
        input.max = `${this._value.height}`;
      }
      if (input.type === 'range' || input.type === 'text' || input.tagName === 'SELECT') {
        input.value = `${value}`;
      }
      const out = this._root.querySelector(`[data-out="${key}"]`);
      if (out) out.textContent = Number.isFinite(value) ? value.toFixed(1) : value;
    }
  }

  _apply(nextValue) {
    this._value = normalizeArenaConfig(this._coerceEditorArenaConfig(nextValue));
    saveArenaConfigToStorage(this._value);
    this._syncInputs();
    this._handlers.onChange?.(this._value);
  }

  setValue(nextValue) {
    this._value = normalizeArenaConfig(this._coerceEditorArenaConfig(nextValue));
    this._syncInputs();
  }

  toggle(force) {
    this._isOpen = typeof force === 'boolean' ? force : !this._isOpen;
    this._root.style.display = this._isOpen ? 'block' : 'none';
    this._handlers.onToggle?.(this._isOpen);
    if (this._isOpen) this._syncInputs();
  }

  get isOpen() {
    return this._isOpen;
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    this._root.remove();
  }
}