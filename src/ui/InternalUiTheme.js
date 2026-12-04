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
  z-index: 10050;
  background: transparent;
  font-family: var(--fa-ui-font-body);
  text-align: center;
  backdrop-filter: none;
}

.fa-ui-modal-overlay--pause {
  background: transparent;
}

.fa-ui-modal-card {
  min-width: min(82vw, 420px);
  padding: 8px 10px;
  border: none;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  backdrop-filter: none;
}

.fa-ui-modal-card--pause {
  min-width: min(88vw, 460px);
  border: none;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  backdrop-filter: none;
}

.fa-ui-modal-card--pause .fa-ui-action {
  border: none;
  box-shadow: none;
}

.fa-ui-action--pause-resume {
  background: transparent;
  color: #ffe6b0;
}

.fa-ui-action--pause-restart {
  background: transparent;
  color: #ffb6aa;
}

.fa-ui-action--pause-spectator {
  background: transparent;
  color: #a7dfff;
}

/* Player pause menu: actions on the left, the settings rows on the right (one column when narrow). */
.fa-ui-modal-overlay--pause {
  overflow-y: auto;
  overscroll-behavior: contain;
  box-sizing: border-box;
  padding: 10px 0;
}

.fa-ui-modal-card--pause {
  /* margin: auto centres the card, and lets a taller one (the developer block) scroll from its top. */
  margin: auto;
  width: min(94vw, 820px);
  min-width: 0;
  box-sizing: border-box;
}

.fa-ui-pause-view {
  display: block;
}

.fa-ui-pause-layout {
  display: grid;
  grid-template-columns: minmax(210px, 0.78fr) minmax(0, 1.5fr);
  column-gap: clamp(20px, 4vw, 48px);
  align-items: center;
  text-align: left;
}

.fa-ui-pause-actions {
  display: flex;
  flex-direction: column;
  justify-content: center;
  text-align: center;
}

.fa-ui-pause-actions .fa-ui-action {
  min-height: 44px;
  margin-bottom: 6px;
}

.fa-ui-pause-actions .fa-ui-action--big {
  font-size: clamp(30px, 3.4vw, 42px);
  min-height: 56px;
  margin-bottom: 10px;
}

.fa-ui-pause-actions .fa-ui-action--small {
  font-size: 15px;
  min-height: 40px;
  padding: 6px 8px;
  margin-bottom: 6px;
}

.fa-ui-pause-settings {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.fa-ui-pause-row {
  display: grid;
  grid-template-columns: 172px minmax(0, 1fr) 56px;
  align-items: center;
  column-gap: 12px;
  min-height: 40px;
  margin: 0;
  color: #f7ecd7;
  text-shadow: 0 1px 4px rgba(0,0,0,0.9), 0 0 10px rgba(0,0,0,0.82);
}

.fa-ui-pause-row--toggle {
  grid-template-columns: minmax(0, 1fr) auto;
}

.fa-ui-pause-row--graphics {
  grid-template-columns: minmax(80px, auto) minmax(0, 1fr);
}

.fa-ui-pause-label {
  color: #f7ecd7;
  font: 800 18px / 1.1 var(--fa-ui-font-body);
  letter-spacing: 0.4px;
}

.fa-ui-pause-value {
  color: #cfe9ff;
  font: 800 17px / 1 var(--fa-ui-font-body);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.fa-ui-pause-toggle,
.fa-ui-pause-choice {
  min-height: 40px;
  padding: 0 8px;
  border: 0;
  border-radius: 0;
  background: none;
  color: #cfe9ff;
  font: 900 18px / 1 var(--fa-ui-font-body);
  letter-spacing: 0.8px;
  text-transform: uppercase;
  text-shadow: 0 1px 4px rgba(0,0,0,0.95), 0 0 10px rgba(0,0,0,0.86);
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}

.fa-ui-pause-toggle {
  min-width: 72px;
  text-align: right;
}

.fa-ui-pause-toggle[aria-checked="false"] {
  color: #ffb6aa;
}

.fa-ui-pause-toggle:hover,
.fa-ui-pause-choice:hover {
  color: #fff2d7;
}

.fa-ui-pause-choices {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0 4px;
}

.fa-ui-pause-choice {
  color: rgba(207, 233, 255, 0.72);
  font-size: 16px;
}

.fa-ui-pause-choice[aria-checked="true"] {
  color: #ffe6b0;
  text-decoration: underline;
  text-decoration-thickness: 2px;
  text-underline-offset: 6px;
}

.fa-ui-modal-card--pause .fa-ui-range {
  height: 40px;
  margin: 0;
}

.fa-ui-modal-card--pause :is(button, input):focus-visible {
  outline: 2px solid rgba(255, 213, 142, 0.78);
  outline-offset: 2px;
  border-radius: 4px;
}

.fa-ui-pause-confirm-actions {
  width: min(100%, 300px);
  margin: 0 auto;
}

.fa-ui-pause-dev {
  margin-top: 12px;
  padding-top: 8px;
  border-top: 1px solid rgba(240, 221, 182, 0.22);
  text-align: left;
}

.fa-ui-pause-dev-title {
  color: #a7dfff;
  font: 900 13px / 1 var(--fa-ui-font-head);
  letter-spacing: 1.6px;
  margin-bottom: 4px;
  text-shadow: 0 2px 6px rgba(0,0,0,1);
}

.fa-ui-pause-dev-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(190px, 0.78fr);
  column-gap: clamp(20px, 4vw, 48px);
  align-items: start;
}

.fa-ui-pause-dev-note {
  color: #d0c4b7;
  font: 700 13px / 1.2 var(--fa-ui-font-body);
  text-shadow: 0 1px 3px rgba(0,0,0,0.9);
}

@media (max-width: 639px) {
  .fa-ui-modal-card--pause {
    width: min(94vw, 440px);
  }

  .fa-ui-pause-layout,
  .fa-ui-pause-dev-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .fa-ui-pause-actions {
    margin-bottom: 6px;
  }

  .fa-ui-pause-row {
    grid-template-columns: minmax(104px, 0.9fr) minmax(0, 1.3fr) 50px;
  }

  .fa-ui-pause-row--toggle {
    grid-template-columns: minmax(0, 1fr) auto;
  }
}

@media (max-height: 560px) {
  .fa-ui-modal-overlay--pause {
    padding: 6px 0;
  }

  .fa-ui-modal-card--pause .fa-ui-modal-title {
    font-size: 34px;
    margin-bottom: 4px;
  }

  .fa-ui-modal-card--pause .fa-ui-modal-subtitle {
    margin-bottom: 8px;
    font-size: 15px;
  }

  .fa-ui-pause-actions .fa-ui-action--big {
    font-size: 30px;
    min-height: 50px;
    margin-bottom: 6px;
  }

  .fa-ui-pause-actions .fa-ui-action {
    font-size: 20px;
    margin-bottom: 4px;
  }

  .fa-ui-pause-actions .fa-ui-action--small {
    font-size: 14px;
  }

  .fa-ui-pause-label {
    font-size: 17px;
  }
}

.fa-ui-modal-title {
  color: #fff2d7;
  font: 950 clamp(36px, 3.8vw, 56px) / 1 var(--fa-ui-font-head);
  letter-spacing: 2.8px;
  text-transform: uppercase;
  text-shadow: 0 2px 8px rgba(0,0,0,1), 0 0 22px rgba(0,0,0,0.94), 2px 2px 0 rgba(0,0,0,0.9);
  margin-bottom: 16px;
}

.fa-ui-modal-subtitle {
  margin: 0 0 20px;
  color: #cddfed;
  font: 900 20px / 1.2 var(--fa-ui-font-body);
  letter-spacing: 1.1px;
  text-transform: uppercase;
  text-shadow: 0 2px 6px rgba(0,0,0,1), 0 0 14px rgba(0,0,0,0.9), 1px 1px 0 rgba(0,0,0,0.85);
}

.fa-ui-action {
  display: block;
  width: 100%;
  margin: 0 auto 10px;
  padding: 8px 6px;
  border: 0;
  border-radius: 0;
  color: #fff;
  font: 900 24px / 1 var(--fa-ui-font-head);
  letter-spacing: 1.1px;
  cursor: pointer;
  transition: transform 120ms ease, filter 120ms ease, opacity 120ms ease;
  text-transform: uppercase;
  background: transparent;
  text-shadow: 0 2px 6px rgba(0,0,0,1), 0 0 14px rgba(0,0,0,0.9), 1px 1px 0 rgba(0,0,0,0.85);
}

.fa-ui-action:hover {
  filter: brightness(1.15);
  transform: translateY(-1px);
}

.fa-ui-action:active {
  transform: translateY(0);
}

.fa-ui-action--primary { background: transparent; color: #9fd4ff; }
.fa-ui-action--danger { background: transparent; color: #ffb4a8; }
.fa-ui-action--amber { background: transparent; color: #ffdca2; }
.fa-ui-action--teal { background: transparent; color: #a9e4ff; }
.fa-ui-action--slate { background: transparent; color: #d4e3f2; }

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
  background: transparent;
  border: none;
  box-shadow: none;
  backdrop-filter: none;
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
  padding: 0;
  border: none;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  color: var(--fa-ui-ink);
  font: 13px / 1.42 var(--fa-ui-font-body);
  z-index: 10020;
  pointer-events: auto;
  backdrop-filter: none;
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
  font: 900 28px / 1 var(--fa-ui-font-head);
  letter-spacing: 0.45px;
  text-shadow: 0 2px 8px rgba(0,0,0,1), 0 0 18px rgba(0,0,0,0.92), 1px 1px 0 rgba(0,0,0,0.88);
}

.fa-ui-panel-note {
  margin-top: 4px;
  color: #dce7f2;
  font: 800 14px / 1.3 var(--fa-ui-font-body);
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

.fa-ui-control-row > span:not(.fa-ui-control-value) {
  color: #f7ecd7;
  font-weight: 800;
}

.fa-ui-control-value {
  color: #cfe9ff;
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
  background: transparent;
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
  color: #e2ddad;
  font-size: 13px;
  text-shadow: 0 1px 4px rgba(0,0,0,0.86);
}

.fa-ui-footnote {
  color: #d0c4b7;
  font-size: 12px;
  text-align: right;
  text-shadow: 0 1px 3px rgba(0,0,0,0.82);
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
  background: transparent;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.46);
  z-index: 10024;
  pointer-events: auto;
  backdrop-filter: none;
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
    padding: 6px 8px;
    border-radius: 18px;
  }

  .fa-ui-modal-card--pause {
    min-width: min(95vw, 420px);
  }

  .fa-ui-modal-title {
    letter-spacing: 1.8px;
    margin-bottom: 12px;
  }

  .fa-ui-modal-subtitle {
    margin-bottom: 14px;
    font-size: 16px;
  }

  .fa-ui-action {
    font-size: 19px;
    padding: 7px 6px;
    margin-bottom: 10px;
  }
}
`;

  head.appendChild(style);
  _themeInjected = true;
}