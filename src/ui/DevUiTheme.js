// Look of the developer panels (tuning panel, arena editor, arena preview) and of the developer
// block inside the pause menu. Only developer builds load this (see src/buildFlags.js): the panels
// are plain text over the scene, with a dark outline so they stay readable on any background.

const DEV_UI_THEME_ID = 'fairy-arena-dev-ui-theme';

let _devThemeInjected = false;

export const DEV_UI_CSS = `
.fa-ui-floating-panel {
  position: fixed;
  width: min(420px, calc(100vw - 32px));
  padding: 0;
  border: none;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  color: #f7f0e2;
  font: 13px / 1.42 "Segoe UI", system-ui, sans-serif;
  z-index: 10020;
  pointer-events: auto;
}

.fa-ui-floating-panel--right { right: 20px; top: 20px; }
.fa-ui-floating-panel--left { left: 20px; top: 20px; }

/* the panels keep their plain text buttons */
.fa-ui-floating-panel .fa-ui-action {
  margin: 0 auto 10px;
  padding: 8px 6px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: #fff;
  font: 900 20px / 1 "Segoe UI", system-ui, sans-serif;
  letter-spacing: 1.1px;
  text-shadow: 0 2px 6px rgba(0,0,0,1), 0 0 14px rgba(0,0,0,0.9), 1px 1px 0 rgba(0,0,0,0.85);
}
.fa-ui-floating-panel .fa-ui-action:hover { background: transparent; filter: brightness(1.15); }
.fa-ui-floating-panel .fa-ui-action--danger { color: #ffb4a8; }
.fa-ui-floating-panel .fa-ui-action--slate { color: #d4e3f2; }

.fa-ui-panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.fa-ui-panel-title {
  font: 900 28px / 1 "Segoe UI", system-ui, sans-serif;
  letter-spacing: 0.45px;
  text-shadow: 0 2px 8px rgba(0,0,0,1), 0 0 18px rgba(0,0,0,0.92), 1px 1px 0 rgba(0,0,0,0.88);
}

.fa-ui-panel-note {
  margin-top: 4px;
  color: #dce7f2;
  font: 800 14px / 1.3 "Segoe UI", system-ui, sans-serif;
  text-shadow: 0 2px 6px rgba(0,0,0,1), 0 0 12px rgba(0,0,0,0.86);
}

.fa-ui-control {
  display: block;
  margin-top: 12px;
  text-shadow: 0 1px 4px rgba(0,0,0,0.9), 0 0 10px rgba(0,0,0,0.82);
}

.fa-ui-control-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
}

.fa-ui-control-row > span:not(.fa-ui-control-value) { color: #f7ecd7; font-weight: 800; }

.fa-ui-control-value { color: #cfe9ff; font-variant-numeric: tabular-nums; }

.fa-ui-floating-panel .fa-ui-range { width: 100%; cursor: pointer; accent-color: #d9b36d; }

.fa-ui-select {
  width: 100%;
  border-radius: 10px;
  border: 1px solid rgba(216, 193, 150, 0.24);
  background: transparent;
  color: #f3ead8;
  padding: 9px;
  font: 700 13px/1 "Segoe UI", system-ui, sans-serif;
}

.fa-ui-checkbox { width: 18px; height: 18px; accent-color: #d9b36d; cursor: pointer; }

.fa-ui-panel-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
}

.fa-ui-status { color: #e2ddad; font-size: 13px; text-shadow: 0 1px 4px rgba(0,0,0,0.86); }

.fa-ui-footnote { color: #d0c4b7; font-size: 12px; text-align: right; text-shadow: 0 1px 3px rgba(0,0,0,0.82); }

.fa-ui-preview-panel {
  position: fixed;
  left: 20px;
  bottom: 20px;
  width: min(420px, calc(100vw - 40px));
  height: min(260px, 34vh);
  border: 1px solid rgba(240, 221, 182, 0.34);
  border-radius: 18px;
  overflow: hidden;
  background: transparent;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.46);
  z-index: 10024;
  pointer-events: auto;
}

.fa-ui-preview-label {
  position: absolute;
  left: 12px;
  top: 10px;
  padding: 6px 9px;
  border-radius: 999px;
  background: transparent;
  border: 1px solid rgba(232, 212, 178, 0.22);
  color: #f0e2ca;
  font: 700 12px / 1.2 "Segoe UI", system-ui, sans-serif;
  letter-spacing: 0.2px;
  pointer-events: none;
}

/* developer block of the pause menu */
.fa-ui-pause-dev {
  margin-top: 14px;
  padding-top: 10px;
  border-top: 1px dashed rgba(143, 223, 255, 0.35);
  text-align: left;
}

.fa-ui-pause-dev-title {
  margin-bottom: 6px;
  color: #a7dfff;
  font: 700 12px / 1 var(--fa-ui-font-head);
  letter-spacing: 0.22em;
}

.fa-ui-pause-dev-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(190px, 0.78fr);
  column-gap: clamp(14px, 2.6vw, 30px);
  align-items: start;
}

.fa-ui-pause-dev-note { color: #cdbfee; font: 500 13px / 1.2 var(--fa-ui-font-body); text-align: center; }

@media (max-width: 639px) {
  .fa-ui-pause-dev-grid { grid-template-columns: minmax(0, 1fr); row-gap: 10px; }
}
`;

export function ensureDevUiTheme() {
  if (_devThemeInjected) return;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return;
  const head = document.head || document.getElementsByTagName?.('head')?.[0];
  if (!head) return;
  if (document.getElementById?.(DEV_UI_THEME_ID)) {
    _devThemeInjected = true;
    return;
  }
  const style = document.createElement('style');
  style.id = DEV_UI_THEME_ID;
  style.textContent = DEV_UI_CSS;
  head.appendChild(style);
  _devThemeInjected = true;
}
