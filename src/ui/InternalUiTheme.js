const INTERNAL_UI_THEME_ID = 'fairy-arena-internal-ui-theme';

let _themeInjected = false;

export function ensureInternalUiTheme() {
  if (_themeInjected) return;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return;
  const head = document.head || document.getElementsByTagName?.('head')?.[0];
  if (!head) return;

  const existing = document.getElementById?.(INTERNAL_UI_THEME_ID);
  if (existing) {
    _themeInjected = true;
    return;
  }

  const style = document.createElement('style');
  style.id = INTERNAL_UI_THEME_ID;
  style.textContent = `
:root {
  --fa-ui-font-head: "Orbitron", "Rajdhani", "Segoe UI", sans-serif;
  --fa-ui-font-body: "Rajdhani", "Segoe UI", sans-serif;
  --fa-ui-border: rgba(163, 228, 255, 0.34);
  --fa-ui-border-strong: rgba(255, 213, 132, 0.55);
  --fa-ui-ink: #e7f6ff;
  --fa-ui-muted: #9ec7df;
  --fa-ui-panel-shadow: 0 26px 72px rgba(0, 0, 0, 0.45);
  --fa-ui-surface: linear-gradient(150deg, rgba(7, 18, 29, 0.95), rgba(17, 11, 29, 0.9));
  --fa-ui-overlay: radial-gradient(110% 88% at 50% 8%, rgba(41, 104, 130, 0.25), transparent 56%), rgba(4, 8, 15, 0.74);
}

.fa-ui-modal-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9000;
  background: var(--fa-ui-overlay);
  font-family: var(--fa-ui-font-body);
  text-align: center;
  backdrop-filter: blur(8px) saturate(118%);
}

.fa-ui-modal-card {
  min-width: min(82vw, 420px);
  padding: 30px 34px;
  border: 1px solid var(--fa-ui-border);
  border-radius: 22px;
  background: var(--fa-ui-surface);
  box-shadow: var(--fa-ui-panel-shadow);
}

.fa-ui-modal-title {
  color: #f2fcff;
  font: 900 clamp(30px, 3.2vw, 44px) / 1 var(--fa-ui-font-head);
  letter-spacing: 2.4px;
  text-transform: uppercase;
  text-shadow: 0 0 22px rgba(145, 220, 255, 0.34);
  margin-bottom: 16px;
}

.fa-ui-modal-subtitle {
  margin: 0 0 20px;
  color: #9fdfff;
  font: 800 14px / 1.2 var(--fa-ui-font-body);
  letter-spacing: 1.1px;
  text-transform: uppercase;
}

.fa-ui-action {
  display: block;
  width: 100%;
  margin: 0 auto 12px;
  padding: 11px 14px;
  border: 0;
  border-radius: 12px;
  color: #fff;
  font: 800 16px / 1 var(--fa-ui-font-head);
  letter-spacing: 0.7px;
  cursor: pointer;
  transition: transform 120ms ease, filter 120ms ease;
  text-transform: uppercase;
}

.fa-ui-action:hover {
  filter: brightness(1.08);
  transform: translateY(-1px);
}

.fa-ui-action:active {
  transform: translateY(0);
}

.fa-ui-action--primary { background: linear-gradient(135deg, #50b8ff, #4f5dff); }
.fa-ui-action--danger { background: linear-gradient(135deg, #ff7f5d, #ff4d87); }
.fa-ui-action--amber { background: linear-gradient(135deg, #ffbb58, #ff7d4f); }
.fa-ui-action--teal { background: linear-gradient(135deg, #44dbbc, #177fcb); }
.fa-ui-action--slate { background: linear-gradient(135deg, #597289, #2b3b4a); }

.fa-ui-respawn-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 120;
  opacity: 0;
  transition: opacity 160ms ease;
}

.fa-ui-respawn-shell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 16px 20px;
  border-radius: 20px;
  background: linear-gradient(150deg, rgba(12, 16, 28, 0.6), rgba(18, 12, 24, 0.54));
  border: 1px solid rgba(190, 233, 255, 0.24);
  box-shadow: 0 16px 42px rgba(0, 0, 0, 0.32);
}

.fa-ui-respawn-title {
  font: 900 clamp(52px, 6.3vw, 84px) / 1 var(--fa-ui-font-head);
  letter-spacing: 1.8px;
  color: #ffe7a0;
  text-shadow: 0 0 24px rgba(255, 180, 108, 0.34), 0 0 34px rgba(124, 226, 255, 0.25);
}

.fa-ui-respawn-sub {
  font: 800 clamp(18px, 2vw, 26px) / 1.2 var(--fa-ui-font-body);
  letter-spacing: 0.65px;
  color: rgba(183, 255, 222, 0.92);
}

.fa-ui-floating-panel {
  position: fixed;
  width: min(420px, calc(100vw - 32px));
  padding: 16px;
  border: 1px solid var(--fa-ui-border);
  border-radius: 18px;
  background: var(--fa-ui-surface);
  box-shadow: var(--fa-ui-panel-shadow);
  color: var(--fa-ui-ink);
  font: 13px / 1.42 var(--fa-ui-font-body);
  z-index: 10020;
  pointer-events: auto;
}

.fa-ui-floating-panel--right {
  right: 20px;
  top: 20px;
}

.fa-ui-floating-panel--left {
  left: 20px;
  top: 20px;
}

.fa-ui-panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.fa-ui-panel-title {
  font: 800 17px / 1 var(--fa-ui-font-head);
  letter-spacing: 0.45px;
}

.fa-ui-panel-note {
  margin-top: 4px;
  color: var(--fa-ui-muted);
  font: 700 12px / 1.3 var(--fa-ui-font-body);
}

.fa-ui-control {
  display: block;
  margin-top: 10px;
}

.fa-ui-control-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
}

.fa-ui-control-value {
  color: #8fe1ff;
  font-variant-numeric: tabular-nums;
}

.fa-ui-range {
  width: 100%;
  cursor: pointer;
  accent-color: #7bd9ff;
}

.fa-ui-select {
  width: 100%;
  border-radius: 10px;
  border: 1px solid rgba(170, 210, 240, 0.24);
  background: rgba(10, 22, 35, 0.92);
  color: #e6f3ff;
  padding: 9px;
  font: 700 13px/1 var(--fa-ui-font-body);
}

.fa-ui-panel-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
}

.fa-ui-status {
  color: #8ac6a2;
  font-size: 12px;
}

.fa-ui-footnote {
  color: #7e97b0;
  font-size: 12px;
  text-align: right;
}

.fa-ui-preview-panel {
  position: fixed;
  left: 20px;
  bottom: 20px;
  width: min(420px, calc(100vw - 40px));
  height: min(260px, 34vh);
  border: 1px solid var(--fa-ui-border);
  border-radius: 18px;
  overflow: hidden;
  background: rgba(4, 8, 14, 0.95);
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
  background: rgba(8, 16, 24, 0.8);
  border: 1px solid rgba(175, 225, 255, 0.22);
  color: #d9efff;
  font: 700 12px / 1.2 var(--fa-ui-font-body);
  letter-spacing: 0.2px;
  pointer-events: none;
}

.fa-ui-countdown {
  position: fixed;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -54%);
  z-index: 24;
  pointer-events: none;
  font: 900 112px / 1 var(--fa-ui-font-head);
  letter-spacing: 6px;
  color: #f5fbff;
  text-shadow: 0 0 24px rgba(122, 225, 255, 0.5), 0 0 56px rgba(255, 130, 220, 0.22);
  opacity: 0;
  transition: opacity 120ms ease;
}
`;

  head.appendChild(style);
  _themeInjected = true;
}