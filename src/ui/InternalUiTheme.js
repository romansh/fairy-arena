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
  --fa-ui-border: rgba(240, 221, 182, 0.34);
  --fa-ui-border-strong: rgba(255, 213, 142, 0.62);
  --fa-ui-ink: #f7f0e2;
  --fa-ui-muted: #d9ccb7;
  --fa-ui-panel-shadow: 0 26px 72px rgba(0, 0, 0, 0.45);
  --fa-ui-surface: linear-gradient(145deg, rgba(46, 33, 20, 0.78), rgba(18, 26, 38, 0.72) 48%, rgba(54, 18, 18, 0.68));
  --fa-ui-overlay: radial-gradient(120% 96% at 50% 6%, rgba(112, 180, 215, 0.18), transparent 52%), radial-gradient(90% 76% at 50% 100%, rgba(205, 96, 78, 0.18), transparent 48%), rgba(8, 10, 16, 0.56);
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
  backdrop-filter: blur(12px) saturate(118%);
}

.fa-ui-modal-overlay--pause {
  background:
    radial-gradient(120% 96% at 18% 10%, rgba(143, 206, 236, 0.24), transparent 54%),
    radial-gradient(92% 84% at 84% 94%, rgba(228, 120, 92, 0.24), transparent 50%),
    linear-gradient(135deg, rgba(40, 32, 24, 0.54), rgba(18, 28, 42, 0.58), rgba(58, 24, 24, 0.48));
}

.fa-ui-modal-card {
  min-width: min(82vw, 420px);
  padding: 30px 34px;
  border: 1px solid var(--fa-ui-border);
  border-radius: 22px;
  background: var(--fa-ui-surface);
  box-shadow: var(--fa-ui-panel-shadow);
  backdrop-filter: blur(18px) saturate(118%);
}

.fa-ui-modal-card--pause {
  min-width: min(88vw, 460px);
  border-color: rgba(240, 221, 182, 0.34);
  background:
    radial-gradient(138% 120% at 16% 8%, rgba(255, 230, 183, 0.16), transparent 52%),
    radial-gradient(118% 100% at 88% 92%, rgba(216, 100, 92, 0.18), transparent 48%),
    linear-gradient(145deg, rgba(54, 40, 26, 0.74), rgba(16, 26, 38, 0.68), rgba(74, 28, 26, 0.58));
  box-shadow: 0 26px 72px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

.fa-ui-modal-card--pause .fa-ui-action {
  border: 1px solid rgba(255, 238, 205, 0.22);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 8px 18px rgba(0, 0, 0, 0.22);
}

.fa-ui-action--pause-resume {
  background: linear-gradient(135deg, #e7c78e, #c89253);
  color: #2e1d10;
}

.fa-ui-action--pause-restart {
  background: linear-gradient(135deg, #df7f6f, #b8453e);
}

.fa-ui-action--pause-spectator {
  background: linear-gradient(135deg, #8dc7e1, #447ba5);
}

.fa-ui-modal-title {
  color: #fff2d7;
  font: 900 clamp(30px, 3.2vw, 44px) / 1 var(--fa-ui-font-head);
  letter-spacing: 2.4px;
  text-transform: uppercase;
  text-shadow: 0 0 18px rgba(255, 210, 134, 0.32), 0 0 22px rgba(106, 190, 222, 0.24);
  margin-bottom: 16px;
}

.fa-ui-modal-subtitle {
  margin: 0 0 20px;
  color: #cddfed;
  font: 800 16px / 1.2 var(--fa-ui-font-body);
  letter-spacing: 1.1px;
  text-transform: uppercase;
  text-shadow: 0 0 10px rgba(0,0,0,0.5);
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

.fa-ui-action--primary { background: linear-gradient(135deg, #6db8ff, #3a88dd); }
.fa-ui-action--danger { background: linear-gradient(135deg, #e97b6f, #c84949); }
.fa-ui-action--amber { background: linear-gradient(135deg, #f2ca7c, #d79c49); }
.fa-ui-action--teal { background: linear-gradient(135deg, #89cce4, #477fab); }
.fa-ui-action--slate { background: linear-gradient(135deg, #7e8ea0, #4d5a6a); }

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
  padding: 18px 24px;
  border-radius: 24px;
  background: linear-gradient(145deg, rgba(58, 42, 26, 0.54), rgba(18, 26, 38, 0.5), rgba(72, 28, 26, 0.48));
  border: 1px solid rgba(246, 223, 176, 0.3);
  box-shadow: 0 16px 42px rgba(0, 0, 0, 0.32);
  backdrop-filter: blur(18px) saturate(118%);
}

.fa-ui-respawn-title {
  font: 900 clamp(52px, 6.3vw, 84px) / 1 var(--fa-ui-font-head);
  letter-spacing: 1.8px;
  color: #ffedc9;
  text-shadow: 0 0 24px rgba(255, 194, 128, 0.38), 0 0 30px rgba(119, 189, 224, 0.24);
}

.fa-ui-respawn-sub {
  font: 800 clamp(18px, 2vw, 26px) / 1.2 var(--fa-ui-font-body);
  letter-spacing: 0.65px;
  color: rgba(206, 224, 239, 0.92);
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
  backdrop-filter: blur(18px) saturate(118%);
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
  color: #a9d7ef;
  font-variant-numeric: tabular-nums;
}

.fa-ui-range {
  width: 100%;
  cursor: pointer;
  accent-color: #d9b36d;
}

.fa-ui-select {
  width: 100%;
  border-radius: 10px;
  border: 1px solid rgba(216, 193, 150, 0.24);
  background: rgba(26, 24, 28, 0.72);
  color: #f3ead8;
  padding: 9px;
  font: 700 13px/1 var(--fa-ui-font-body);
}

.fa-ui-checkbox {
  width: 18px;
  height: 18px;
  accent-color: #d9b36d;
  cursor: pointer;
}

.fa-ui-panel-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
}

.fa-ui-status {
  color: #d3d0a1;
  font-size: 12px;
}

.fa-ui-footnote {
  color: #bbaea0;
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
  background: rgba(24, 20, 22, 0.78);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.46);
  z-index: 10024;
  pointer-events: auto;
  backdrop-filter: blur(18px) saturate(118%);
}

.fa-ui-preview-label {
  position: absolute;
  left: 12px;
  top: 10px;
  padding: 6px 9px;
  border-radius: 999px;
  background: rgba(38, 30, 24, 0.64);
  border: 1px solid rgba(232, 212, 178, 0.22);
  color: #f0e2ca;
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
  color: #fff1d1;
  text-shadow: 0 0 24px rgba(255, 205, 134, 0.42), 0 0 48px rgba(117, 190, 226, 0.24);
  opacity: 0;
  transition: opacity 120ms ease;
}

@media (max-width: 760px) {
  .fa-ui-modal-card {
    padding: 22px 18px;
    border-radius: 18px;
  }

  .fa-ui-modal-card--pause {
    min-width: min(95vw, 420px);
  }

  .fa-ui-modal-title {
    letter-spacing: 1.6px;
    margin-bottom: 12px;
  }

  .fa-ui-modal-subtitle {
    margin-bottom: 14px;
    font-size: 14px;
  }

  .fa-ui-action {
    font-size: 14px;
    padding: 10px 12px;
    margin-bottom: 10px;
  }
}
`;

  head.appendChild(style);
  _themeInjected = true;
}