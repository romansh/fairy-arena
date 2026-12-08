import {
  DEFAULT_ARENA_CONFIG,
  ARENA_SHAPES,
  ARENA_TEXTURE_PRESETS,
  GLASS_TREE_HEIGHT_MIN,
  GLASS_TREE_HEIGHT_MAX,
  TRAIL_LENGTH_MIN,
  TRAIL_LENGTH_MAX,
  ROUND_COUNT_MIN,
  ROUND_COUNT_MAX,
  normalizeArenaConfig,
  saveArenaConfig,
  saveArenaConfigToStorage,
} from '../core/ArenaConfig.js';
import { ensureInternalUiTheme } from './InternalUiTheme.js';
import { ensureDevUiTheme } from './DevUiTheme.js';

export class ArenaEditorPanel {
  constructor(initialConfig, handlers = {}) {
    this._value = normalizeArenaConfig(initialConfig);
    this._handlers = handlers;
    this._isOpen = false;
    this._saveTimer = null;
    this._pendingSavePromise = null;

    ensureInternalUiTheme();
    ensureDevUiTheme();
    this._root = document.createElement('div');
    this._root.className = 'fa-ui-floating-panel fa-ui-floating-panel--left';
    this._root.style.width = 'min(420px,calc(100vw - 32px))';
    this._root.style.maxHeight = 'calc(100vh - 40px)';
    this._root.style.overflow = 'auto';
    this._root.style.display = 'none';
    this._root.style.zIndex = '10023';
    document.body.appendChild(this._root);

    this._render();
    this.setValue(this._value);
    this._bindGlobalKey();
  }

  _bindGlobalKey() {
    this._onKeyDown = (event) => {
      if (!import.meta.env.DEV) return;
      if (event.key !== 'F10') return;
      event.preventDefault();
      this.toggle();
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  _render() {
    this._root.innerHTML = [
      '<div class="fa-ui-panel-head">',
      '<div><div class="fa-ui-panel-title">Arena Editor</div><div class="fa-ui-panel-note">F10 toggles in dev mode. Geometry, materials, neon glow and trail length apply instantly.</div></div>',
      '<button data-action="close" class="fa-ui-action fa-ui-action--slate" style="width:auto;margin:0;padding:8px 12px;font-size:13px">Close</button>',
      '</div>',
      this._selectMarkup('shape', 'Arena shape', ARENA_SHAPES),
      this._rangeMarkup('width', 'Width', 12, 220, 0.5),
      this._rangeMarkup('depth', 'Depth', 12, 220, 0.5),
      this._rangeMarkup('height', 'Height', 8, 120, 0.5),
      this._rangeMarkup('glassTreeHeight', 'Glass tree max height (m)', GLASS_TREE_HEIGHT_MIN, GLASS_TREE_HEIGHT_MAX, 0.5),
      this._rangeMarkup('trailLengthMeters', 'Trail length (m)', TRAIL_LENGTH_MIN, TRAIL_LENGTH_MAX, 0.5),
      this._rangeMarkup('roundCount', 'Round count', ROUND_COUNT_MIN, ROUND_COUNT_MAX, 1),
      this._selectMarkup('wallTexture', 'Wall texture', ARENA_TEXTURE_PRESETS),
      this._selectMarkup('ceilingTexture', 'Ceiling texture', ARENA_TEXTURE_PRESETS),
      this._checkboxMarkup('ceilingNeonEnabled', 'Horizontal ceiling stripes glow'),
      this._checkboxMarkup('dividerNeonEnabled', 'Vertical divider stripes glow'),
      '<div class="fa-ui-panel-row">',
      '<button data-action="reset" class="fa-ui-action fa-ui-action--danger" style="width:auto;margin:0;padding:8px 14px;font-size:13px">Reset</button>',
      '</div>',
      '<div data-role="status" class="fa-ui-status">Ready</div>',
    ].join('');

    this._statusEl = this._root.querySelector('[data-role="status"]');

    this._root.querySelector('[data-action="close"]').addEventListener('click', () => this.toggle(false));
    this._root.querySelector('[data-action="reset"]').addEventListener('click', () => {
      this._apply(DEFAULT_ARENA_CONFIG);
      this._statusEl.textContent = 'Arena reset';
    });

    for (const element of this._root.querySelectorAll('input[data-key], select[data-key], textarea[data-key]')) {
      const eventName = element.tagName === 'SELECT' || element.type === 'text' || element.type === 'checkbox' ? 'change' : 'input';
      element.addEventListener(eventName, (event) => this._handleInput(event));
    }
  }

  _selectMarkup(key, label, options) {
    return [
      '<label class="fa-ui-control">',
      `<div class="fa-ui-control-row" style="justify-content:flex-start">${label}</div>`,
      `<select data-key="${key}" class="fa-ui-select">${options.map((option) => `<option value="${option}">${option}</option>`).join('')}</select>`,
      '</label>',
    ].join('');
  }

  _rangeMarkup(key, label, min, max, step) {
    return [
      '<label class="fa-ui-control">',
      `<div class="fa-ui-control-row"><span>${label}</span><span data-out="${key}" class="fa-ui-control-value"></span></div>`,
      `<input data-key="${key}" class="fa-ui-range" type="range" min="${min}" max="${max}" step="${step}" />`,
      '</label>',
    ].join('');
  }

  _checkboxMarkup(key, label) {
    return [
      '<label class="fa-ui-control">',
      `<div class="fa-ui-control-row"><span>${label}</span><input data-key="${key}" class="fa-ui-checkbox" type="checkbox" /></div>`,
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
    let rawValue;
    if (event.currentTarget.type === 'range') {
      rawValue = Number(event.currentTarget.value);
    } else if (event.currentTarget.type === 'checkbox') {
      rawValue = event.currentTarget.checked;
    } else {
      rawValue = event.currentTarget.value;
    }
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
    if (Number.isFinite(next.glassTreeHeight)) {
      next.glassTreeHeight = Math.min(
        GLASS_TREE_HEIGHT_MAX,
        Math.max(GLASS_TREE_HEIGHT_MIN, Number(next.glassTreeHeight ?? GLASS_TREE_HEIGHT_MIN)),
      );
    }
    if (Number.isFinite(next.trailLengthMeters)) {
      next.trailLengthMeters = Math.min(
        TRAIL_LENGTH_MAX,
        Math.max(TRAIL_LENGTH_MIN, Number(next.trailLengthMeters ?? TRAIL_LENGTH_MIN)),
      );
    }
    if (Number.isFinite(next.roundCount)) {
      next.roundCount = Math.min(
        ROUND_COUNT_MAX,
        Math.max(ROUND_COUNT_MIN, Math.round(Number(next.roundCount ?? ROUND_COUNT_MIN))),
      );
    }
    return next;
  }

  _syncInputs() {
    for (const input of this._root.querySelectorAll('input[data-key], select[data-key]')) {
      const key = input.dataset.key;
      const value = this._getByPath(this._value, key);
      if (input.type === 'checkbox') {
        input.checked = Boolean(value);
      } else if (input.type === 'range' || input.type === 'text' || input.tagName === 'SELECT') {
        input.value = `${value}`;
      }
      const out = this._root.querySelector(`[data-out="${key}"]`);
      if (out) out.textContent = Number.isFinite(value) ? value.toFixed(1) : value;
      if (out && key === 'roundCount') out.textContent = `${Math.round(value)}`;
    }
  }

  _apply(nextValue) {
    this._value = normalizeArenaConfig(this._coerceEditorArenaConfig(nextValue));
    saveArenaConfigToStorage(this._value);
    this._statusEl.textContent = 'Applying...';
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this._pendingSavePromise = saveArenaConfig(this._value);
      this._pendingSavePromise
        .then(() => {
          this._statusEl.textContent = 'Saved';
        })
        .catch(() => {
          this._statusEl.textContent = 'Saved locally';
        })
        .finally(() => {
          this._pendingSavePromise = null;
        });
    }, 180);
    this._syncInputs();
    this._handlers.onChange?.(this._value);
  }

  async _flushSave() {
    clearTimeout(this._saveTimer);
    if (!this._pendingSavePromise) {
      this._pendingSavePromise = saveArenaConfig(this._value);
    }
    try {
      await this._pendingSavePromise;
      this._statusEl.textContent = 'Saved';
    } catch {
      this._statusEl.textContent = 'Saved locally';
    } finally {
      this._pendingSavePromise = null;
    }
  }

  setValue(nextValue) {
    this._value = normalizeArenaConfig(this._coerceEditorArenaConfig(nextValue));
    this._syncInputs();
  }

  toggle(force) {
    this._isOpen = typeof force === 'boolean' ? force : !this._isOpen;
    this._root.style.display = this._isOpen ? 'block' : 'none';
    this._handlers.onToggle?.(this._isOpen);
    if (!this._isOpen) {
      void this._flushSave();
    }
    if (this._isOpen) this._syncInputs();
  }

  get isOpen() {
    return this._isOpen;
  }

  destroy() {
    clearTimeout(this._saveTimer);
    window.removeEventListener('keydown', this._onKeyDown);
    this._root.remove();
  }
}