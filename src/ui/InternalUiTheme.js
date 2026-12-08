// Look of the player-facing overlays: the pause menu, the round overlays (round clear, loss,
// final win), the "Life lost" banner and the PLAY prompt after an ad.
//
// One family for all of them: a deep-plum glass card with a lavender / pink / cyan edge, the
// logo's bubbly lettering for titles (light fill, purple outline), pill buttons with a pressed
// edge, twinkling four-point sparkles (the Fairy Dust motif). The palette is the logo's and the
// boot screen's; the HUD chips keep their own style.
//
// Performance rules, because the 3D scene keeps rendering underneath:
//  - no backdrop-filter (it re-blurs the whole canvas every frame);
//  - everything that moves animates transform / opacity only, so it stays on the compositor;
//  - big shadows and gradients sit on elements that do not change, so they are painted once.
//
// The developer panels have their own stylesheet (DevUiTheme.js), which only developer builds load.

const INTERNAL_UI_THEME_ID = 'fairy-arena-internal-ui-theme';

/** Font stack of the overlays; the face itself is declared in index.html (assets/fonts). */
export const UI_FONT_STACK = 'var(--fa-font-display, "Fredoka", "Segoe UI", system-ui, sans-serif)';

const SPARKLE_COUNT = 6;

/** Decorative twinkling sparkles for a card (positions and timing come from the stylesheet). */
export function sparklesMarkup(count = SPARKLE_COUNT) {
  const total = Math.max(0, Math.min(SPARKLE_COUNT, Math.round(count)));
  return `<span class="fa-ui-sparkles" aria-hidden="true">${'<i></i>'.repeat(total)}</span>`;
}

let _themeInjected = false;

export const INTERNAL_UI_CSS = `
:root {
  --fa-ui-font-head: ${UI_FONT_STACK};
  --fa-ui-font-body: ${UI_FONT_STACK};
  --fa-ui-ink: #f6efff;
  --fa-ui-muted: #cdbfee;
  --fa-ui-cream: #fff3d6;
  --fa-ui-gold: #ffd36b;
  --fa-ui-pink: #f89be6;
  --fa-ui-lav: #b690ff;
  --fa-ui-violet: #8e4be4;
  --fa-ui-cyan: #8fdfff;
  --fa-ui-mint: #9ff6a9;
  --fa-ui-coral: #ffb0a4;
  --fa-ui-card-fill: linear-gradient(165deg, rgba(66, 40, 122, 0.95) 0%, rgba(39, 23, 82, 0.96) 48%, rgba(27, 16, 60, 0.97) 100%);
  --fa-ui-card-edge: linear-gradient(140deg, #efe3ff 0%, #b690ff 26%, #f89be6 60%, #8fdfff 100%);
  --fa-ui-scrim: radial-gradient(120% 92% at 50% 40%, rgba(52, 24, 104, 0.42) 0%, rgba(26, 10, 58, 0.72) 58%, rgba(13, 5, 32, 0.88) 100%);
  --fa-ui-scrim-soft: radial-gradient(110% 86% at 50% 44%, rgba(40, 18, 86, 0.50) 0%, rgba(26, 10, 58, 0.40) 46%, rgba(13, 5, 32, 0.58) 100%);
  /* a won round keeps the fireworks and the colours of the arena in view */
  --fa-ui-scrim-festive: radial-gradient(110% 86% at 50% 44%, rgba(40, 18, 86, 0.34) 0%, rgba(30, 12, 66, 0.20) 48%, rgba(13, 5, 32, 0.42) 100%);
}

@keyframes faScrimIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes faCardIn {
  0% { opacity: 0; transform: translateY(20px) scale(0.9); }
  60% { opacity: 1; transform: translateY(-3px) scale(1.015); }
  100% { opacity: 1; transform: none; }
}
@keyframes faRiseIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
@keyframes faPopIn {
  0% { opacity: 0; transform: scale(0.6); }
  62% { opacity: 1; transform: scale(1.08); }
  100% { opacity: 1; transform: none; }
}
@keyframes faTwinkle {
  0%, 100% { opacity: 0; transform: scale(0.3) rotate(0deg); }
  45% { opacity: 1; transform: scale(1) rotate(45deg); }
  70% { opacity: 0.5; transform: scale(0.7) rotate(70deg); }
}
@keyframes faShine {
  0%, 62% { transform: translateX(-140%) skewX(-22deg); }
  100% { transform: translateX(340%) skewX(-22deg); }
}
@keyframes faRaysSpin { from { transform: translate(-50%, -50%) rotate(0deg); } to { transform: translate(-50%, -50%) rotate(360deg); } }
@keyframes faBreathe { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.035); } }
@keyframes faHintPulse { 0%, 100% { opacity: 0.72; } 50% { opacity: 1; } }
@keyframes faBannerIn {
  0% { opacity: 0; transform: translateY(-14px) scale(0.86); }
  60% { opacity: 1; transform: translateY(2px) scale(1.03); }
  100% { opacity: 1; transform: none; }
}

/* ---------- shared pieces ---------- */

.fa-ui-card {
  position: relative;
  box-sizing: border-box;
  border: 2px solid transparent;
  border-radius: clamp(20px, 3.6vh, 30px);
  background: var(--fa-ui-card-fill) padding-box, var(--fa-ui-card-edge) border-box;
  box-shadow:
    0 28px 70px rgba(14, 4, 40, 0.55),
    0 0 0 5px rgba(182, 144, 255, 0.12),
    0 0 64px rgba(182, 144, 255, 0.30),
    inset 0 1px 0 rgba(255, 255, 255, 0.20),
    inset 0 0 44px rgba(182, 144, 255, 0.10);
  color: var(--fa-ui-ink);
  font-family: var(--fa-ui-font-body);
  animation: faCardIn 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

/* soft light from above and a pink glow from below, inside the card */
.fa-ui-card::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  background:
    radial-gradient(90% 55% at 50% -8%, rgba(255, 255, 255, 0.20), rgba(255, 255, 255, 0) 62%),
    radial-gradient(64% 42% at 50% 108%, rgba(248, 155, 230, 0.18), rgba(248, 155, 230, 0) 70%);
}

.fa-ui-card > * { position: relative; }

.fa-ui-sparkles {
  position: absolute !important;
  inset: 0;
  pointer-events: none;
}

.fa-ui-sparkles i {
  position: absolute;
  width: var(--s, 18px);
  height: var(--s, 18px);
  background: radial-gradient(circle, #ffffff 0%, #ffe6fb 45%, #ffb8ee 100%);
  clip-path: polygon(50% 0, 61% 39%, 100% 50%, 61% 61%, 50% 100%, 39% 61%, 0 50%, 39% 39%);
  opacity: 0;
  animation: faTwinkle 3.2s ease-in-out infinite;
  will-change: transform, opacity;
}
.fa-ui-sparkles i:nth-child(1) { --s: 22px; left: -9px; top: 14%; animation-delay: 0.1s; }
.fa-ui-sparkles i:nth-child(2) { --s: 14px; left: 7%; top: -7px; animation-delay: 1.3s; }
.fa-ui-sparkles i:nth-child(3) { --s: 26px; right: -11px; top: 9%; animation-delay: 0.7s; }
.fa-ui-sparkles i:nth-child(4) { --s: 13px; right: 9%; bottom: -6px; animation-delay: 2.1s; }
.fa-ui-sparkles i:nth-child(5) { --s: 18px; left: -8px; bottom: 16%; animation-delay: 1.8s; }
.fa-ui-sparkles i:nth-child(6) { --s: 12px; right: 30%; top: -6px; animation-delay: 2.6s; }

/* The logo's lettering: light fill, purple outline, soft drop shadow. */
.fa-ui-title,
.fa-ui-modal-title {
  margin: 0;
  color: #fff3d6;
  font: 700 clamp(30px, 6.8vh, 58px) / 1.04 var(--fa-ui-font-head);
  letter-spacing: 0.035em;
  text-wrap: balance;
  background: linear-gradient(180deg, #ffffff 0%, #fff3d6 34%, #ffd0f2 72%, #f5a3e6 100%);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  filter: drop-shadow(0 2px 0 #7d4bd8) drop-shadow(0 4px 0 #4f2a9c) drop-shadow(0 10px 16px rgba(14, 4, 40, 0.55));
}

.fa-ui-title--gold {
  background-image: linear-gradient(180deg, #fffbe6 0%, #ffe89a 38%, #ffc24a 76%, #ff9d3c 100%);
  filter: drop-shadow(0 2px 0 #b5651d) drop-shadow(0 4px 0 #7a3d0c) drop-shadow(0 10px 18px rgba(14, 4, 40, 0.55));
}

.fa-ui-title--cool {
  background-image: linear-gradient(180deg, #ffffff 0%, #ece4ff 42%, #c3b0ff 100%);
  filter: drop-shadow(0 2px 0 #6541c4) drop-shadow(0 4px 0 #3a2380) drop-shadow(0 10px 16px rgba(14, 4, 40, 0.55));
}

/* ---------- pause menu ---------- */

.fa-ui-modal-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10050;
  background: var(--fa-ui-scrim);
  font-family: var(--fa-ui-font-body);
  text-align: center;
  animation: faScrimIn 200ms ease both;
}

.fa-ui-modal-overlay--pause {
  overflow-y: auto;
  overscroll-behavior: contain;
  box-sizing: border-box;
  padding: 12px 0;
}

.fa-ui-modal-card {
  min-width: min(82vw, 420px);
  padding: clamp(14px, 3vh, 30px) clamp(14px, 2.6vw, 34px) clamp(14px, 2.8vh, 28px);
}

.fa-ui-modal-card--pause {
  /* margin: auto centres the card, and lets a taller one (the developer block) scroll from its top. */
  margin: auto;
  width: min(94vw, 860px);
  min-width: 0;
}

/* the "Restart?" question is a small dialog */
.fa-ui-modal-card--pause.is-confirm { width: min(92vw, 520px); }

.fa-ui-pause-view { display: block; }

.fa-ui-modal-title { margin-bottom: clamp(6px, 1.4vh, 12px); }

.fa-ui-modal-subtitle {
  display: inline-block;
  margin: 0 0 clamp(12px, 2.6vh, 22px);
  padding: 5px 16px 6px;
  border-radius: 999px;
  border: 1px solid rgba(214, 196, 255, 0.28);
  background: rgba(255, 255, 255, 0.08);
  color: #e3d8ff;
  font: 600 clamp(12px, 2vh, 15px) / 1.2 var(--fa-ui-font-body);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  white-space: pre;
}

.fa-ui-modal-text {
  margin: 0 auto clamp(14px, 3vh, 24px);
  max-width: 30em;
  color: #e9e0ff;
  font: 500 clamp(15px, 2.6vh, 19px) / 1.35 var(--fa-ui-font-body);
  letter-spacing: 0.01em;
  text-wrap: balance;
}

.fa-ui-pause-layout {
  display: grid;
  grid-template-columns: minmax(200px, 0.8fr) minmax(0, 1.5fr);
  column-gap: clamp(14px, 2.6vw, 30px);
  align-items: center;
  text-align: left;
}

.fa-ui-pause-actions {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: clamp(8px, 1.7vh, 13px);
  text-align: center;
  animation: faRiseIn 360ms 90ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.fa-ui-pause-settings {
  display: flex;
  flex-direction: column;
  padding: clamp(6px, 1.4vh, 12px) clamp(12px, 1.6vw, 18px);
  border-radius: 20px;
  border: 1px solid rgba(214, 196, 255, 0.16);
  background: rgba(12, 6, 34, 0.38);
  box-shadow: inset 0 2px 10px rgba(8, 2, 26, 0.4);
  animation: faRiseIn 360ms 150ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.fa-ui-pause-row {
  display: grid;
  grid-template-columns: minmax(118px, 0.9fr) minmax(0, 1.2fr) 54px;
  align-items: center;
  column-gap: 12px;
  min-height: clamp(36px, 6.2vh, 46px);
  margin: 0;
  color: var(--fa-ui-ink);
}

.fa-ui-pause-row + .fa-ui-pause-row { border-top: 1px solid rgba(214, 196, 255, 0.10); }

.fa-ui-pause-row--toggle { grid-template-columns: minmax(0, 1fr) auto; }

.fa-ui-pause-row--graphics { grid-template-columns: minmax(74px, auto) minmax(0, 1fr); }

.fa-ui-pause-label {
  color: #f1e9ff;
  font: 600 clamp(15px, 2.5vh, 18px) / 1.1 var(--fa-ui-font-body);
  letter-spacing: 0.02em;
}

.fa-ui-pause-value {
  color: #ffd9f6;
  font: 600 clamp(14px, 2.3vh, 16px) / 1 var(--fa-ui-font-body);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

/* On / off: a switch with the knob on the side that is active and the word on the other one. */
.fa-ui-pause-toggle {
  position: relative;
  box-sizing: border-box;
  width: 74px;
  height: 34px;
  padding: 0 11px 0 38px;
  border: 1.5px solid rgba(214, 196, 255, 0.30);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.10);
  color: #cdbfee;
  font: 700 13px / 1 var(--fa-ui-font-body);
  letter-spacing: 0.08em;
  text-align: center;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  transition: background-color 160ms ease, border-color 160ms ease, color 160ms ease;
}

.fa-ui-pause-toggle::before {
  content: '';
  position: absolute;
  left: 3px;
  top: 50%;
  width: 26px;
  height: 26px;
  margin-top: -13px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #ffffff 0%, #efe6ff 70%, #cbb8f5 100%);
  box-shadow: 0 2px 5px rgba(14, 4, 40, 0.5);
  transition: transform 180ms cubic-bezier(0.3, 1.5, 0.5, 1);
}

.fa-ui-pause-toggle[aria-checked="true"] {
  padding: 0 38px 0 11px;
  border-color: rgba(255, 220, 248, 0.75);
  background: linear-gradient(90deg, #9a5bf0 0%, #f58fe0 100%);
  color: #fffbe8;
  box-shadow: 0 0 16px rgba(248, 155, 230, 0.45);
}

.fa-ui-pause-toggle[aria-checked="true"]::before { transform: translateX(39px); }

.fa-ui-pause-toggle:hover { border-color: #ffffff; }

/* Graphics: a segmented control. */
.fa-ui-pause-choices {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
  justify-self: end;
  padding: 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.07);
}

.fa-ui-pause-choice {
  min-height: 30px;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  background: none;
  color: #cdbfee;
  font: 600 clamp(12px, 2vh, 14px) / 1 var(--fa-ui-font-body);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  transition: background-color 140ms ease, color 140ms ease;
}

.fa-ui-pause-choice:hover { color: #ffffff; background: rgba(255, 255, 255, 0.10); }

.fa-ui-pause-choice[aria-checked="true"] {
  background: linear-gradient(90deg, #9a5bf0 0%, #f58fe0 100%);
  color: #fffbe8;
  box-shadow: 0 2px 8px rgba(120, 50, 200, 0.5);
}

/* Sliders: a pink-filled track up to the thumb (--fill is kept in step by PauseMenu). */
.fa-ui-modal-card--pause .fa-ui-range {
  --fill: 50%;
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 32px;
  margin: 0;
  background: transparent;
  cursor: pointer;
}

.fa-ui-modal-card--pause .fa-ui-range::-webkit-slider-runnable-track {
  height: 10px;
  border-radius: 999px;
  background: linear-gradient(90deg, #b690ff 0%, #f89be6 var(--fill), rgba(255, 255, 255, 0.16) var(--fill), rgba(255, 255, 255, 0.16) 100%);
  box-shadow: inset 0 1px 3px rgba(8, 2, 26, 0.5);
}

.fa-ui-modal-card--pause .fa-ui-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 22px;
  height: 22px;
  margin-top: -6px;
  border: 2px solid #ffffff;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #ffffff 0%, #ffe9fb 60%, #f6b5ea 100%);
  box-shadow: 0 2px 6px rgba(20, 6, 50, 0.5), 0 0 12px rgba(248, 155, 230, 0.7);
}

.fa-ui-modal-card--pause .fa-ui-range::-moz-range-track {
  height: 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
}

.fa-ui-modal-card--pause .fa-ui-range::-moz-range-progress {
  height: 10px;
  border-radius: 999px;
  background: linear-gradient(90deg, #b690ff 0%, #f89be6 100%);
}

.fa-ui-modal-card--pause .fa-ui-range::-moz-range-thumb {
  width: 18px;
  height: 18px;
  border: 2px solid #ffffff;
  border-radius: 50%;
  background: #ffe9fb;
  box-shadow: 0 2px 6px rgba(20, 6, 50, 0.5), 0 0 12px rgba(248, 155, 230, 0.7);
}

.fa-ui-modal-card--pause :is(button, input):focus-visible {
  outline: 3px solid rgba(255, 211, 107, 0.9);
  outline-offset: 3px;
}

.fa-ui-pause-confirm-actions {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(100%, 320px);
  margin: 0 auto;
}

/* ---------- buttons ---------- */

.fa-ui-action {
  position: relative;
  display: block;
  box-sizing: border-box;
  width: 100%;
  margin: 0;
  padding: 0.62em 1em 0.66em;
  border: 1.5px solid rgba(214, 196, 255, 0.36);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.07);
  color: #efe6ff;
  font: 600 clamp(15px, 2.6vh, 20px) / 1 var(--fa-ui-font-head);
  letter-spacing: 0.09em;
  text-transform: uppercase;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  transition: transform 120ms ease, background-color 120ms ease, border-color 120ms ease, box-shadow 120ms ease, filter 120ms ease;
}

.fa-ui-action:hover {
  background: rgba(255, 255, 255, 0.15);
  border-color: rgba(236, 224, 255, 0.78);
  transform: translateY(-1px);
}

.fa-ui-action:active { transform: translateY(1px) scale(0.985); }

/* The main action: the title screen's purple PLAY pill, with a pressed edge and a passing shine. */
.fa-ui-action--big,
.fa-ui-action--pause-resume {
  overflow: hidden;
  border: 0;
  background: linear-gradient(180deg, #c9a6ff 0%, #a56cf5 48%, #8444e0 100%);
  color: #fffbe8;
  font-weight: 700;
  text-shadow: 0 2px 0 rgba(70, 28, 150, 0.65);
  box-shadow:
    0 5px 0 #5a2bb4,
    0 12px 26px rgba(72, 24, 160, 0.5),
    0 0 30px rgba(182, 144, 255, 0.45),
    inset 0 2px 0 rgba(255, 255, 255, 0.45);
}

.fa-ui-action--big {
  padding: 0.5em 1em 0.56em;
  font-size: clamp(22px, 4.6vh, 34px);
  letter-spacing: 0.1em;
}

.fa-ui-action--big::after,
.fa-ui-action--pause-resume::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 34%;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.5) 50%, rgba(255, 255, 255, 0) 100%);
  transform: translateX(-140%) skewX(-22deg);
  animation: faShine 3.4s ease-in-out infinite;
  pointer-events: none;
}

.fa-ui-action--big:hover,
.fa-ui-action--pause-resume:hover {
  background: linear-gradient(180deg, #d5b8ff 0%, #b17cfa 48%, #8e4be4 100%);
  transform: translateY(-2px);
  filter: brightness(1.05);
}

.fa-ui-action--big:active,
.fa-ui-action--pause-resume:active {
  transform: translateY(3px);
  box-shadow: 0 2px 0 #5a2bb4, 0 6px 14px rgba(72, 24, 160, 0.5), inset 0 2px 0 rgba(255, 255, 255, 0.45);
}

.fa-ui-action--pause-restart {
  border-color: rgba(255, 176, 164, 0.5);
  color: #ffc9bf;
}

.fa-ui-action--pause-restart:hover {
  border-color: #ffc9bf;
  background: rgba(255, 150, 140, 0.16);
}

/* A destructive confirmation: filled coral. */
.fa-ui-action--confirm-danger {
  border: 0;
  background: linear-gradient(180deg, #ffb3a6 0%, #f4718a 100%);
  color: #fffaf2;
  font-weight: 700;
  text-shadow: 0 1px 0 rgba(140, 30, 60, 0.6);
  box-shadow: 0 4px 0 #a8324f, 0 10px 22px rgba(160, 30, 70, 0.4), inset 0 2px 0 rgba(255, 255, 255, 0.4);
}

.fa-ui-action--confirm-danger:hover {
  background: linear-gradient(180deg, #ffc2b7 0%, #f78299 100%);
  transform: translateY(-2px);
}

.fa-ui-action--confirm-danger:active {
  transform: translateY(3px);
  box-shadow: 0 1px 0 #a8324f, inset 0 2px 0 rgba(255, 255, 255, 0.4);
}

.fa-ui-action--primary { color: #cfe6ff; }
.fa-ui-action--danger { color: #ffc9bf; }
.fa-ui-action--amber { color: #ffe3ae; }
.fa-ui-action--teal { color: #bdeeff; }
.fa-ui-action--slate { color: #e3d8ff; }
.fa-ui-action--pause-spectator { color: #bdeeff; }

.fa-ui-action--small {
  padding: 0.6em 0.8em;
  font-size: clamp(12px, 2vh, 14px);
}

/* ---------- round overlays (Game._doShowRoundOverlay) ---------- */

.fa-ov { font-family: var(--fa-ui-font-body); }

.fa-ov-scrim {
  position: absolute;
  inset: 0;
  background: var(--fa-ui-scrim-soft);
  pointer-events: none;
}

.fa-ov--loss .fa-ov-scrim { background: var(--fa-ui-scrim); }
.fa-ov--win .fa-ov-scrim,
.fa-ov--final .fa-ov-scrim { background: var(--fa-ui-scrim-festive); }

.fa-ov-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  max-width: 100%;
  max-height: 100%;
  padding: 10px;
}

/* Slow sun rays behind a winning card. */
.fa-ov-rays {
  position: absolute;
  left: 50%;
  top: 50%;
  width: min(170vmin, 1300px);
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  background: repeating-conic-gradient(from 0deg, rgba(255, 236, 170, 0.22) 0deg 9deg, rgba(255, 236, 170, 0) 9deg 18deg);
  -webkit-mask-image: radial-gradient(closest-side, rgba(0, 0, 0, 0.95) 0%, rgba(0, 0, 0, 0.4) 46%, transparent 74%);
  mask-image: radial-gradient(closest-side, rgba(0, 0, 0, 0.95) 0%, rgba(0, 0, 0, 0.4) 46%, transparent 74%);
  animation: faRaysSpin 36s linear infinite;
  pointer-events: none;
  will-change: transform;
}

.fa-ov-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: fit-content;
  max-width: min(94vw, 780px);
  padding: clamp(14px, 3.4vh, 32px) clamp(16px, 3.4vw, 44px) clamp(14px, 3vh, 28px);
  text-align: center;
}

.fa-ov--win .fa-ov-card,
.fa-ov--final .fa-ov-card {
  --fa-ui-card-edge: linear-gradient(140deg, #fff6d0 0%, #ffd36b 28%, #f89be6 62%, #b690ff 100%);
  box-shadow:
    0 28px 70px rgba(14, 4, 40, 0.55),
    0 0 0 5px rgba(255, 211, 107, 0.14),
    0 0 70px rgba(255, 211, 107, 0.32),
    inset 0 1px 0 rgba(255, 255, 255, 0.22),
    inset 0 0 44px rgba(255, 211, 107, 0.08);
}

/* "ROUND CLEAR!": the headline of a won round. */
.fa-ov-kicker {
  font-size: clamp(30px, 7vh, 62px);
  animation: faPopIn 520ms 120ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.fa-ov-title { animation: faRiseIn 420ms 100ms cubic-bezier(0.22, 1, 0.36, 1) both; }

.fa-ov-title--huge { font-size: clamp(34px, 8vh, 72px); }

/* The next round under the headline: "UP NEXT - ROUND 2 -". */
.fa-ov-next {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: clamp(8px, 1.8vh, 16px);
  color: #e3d8ff;
  font: 600 clamp(11px, 1.8vh, 13px) / 1 var(--fa-ui-font-body);
  letter-spacing: 0.22em;
  text-transform: uppercase;
  animation: faRiseIn 420ms 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.fa-ov-next::before,
.fa-ov-next::after {
  content: '';
  width: clamp(26px, 6vw, 64px);
  height: 2px;
  border-radius: 2px;
  background: linear-gradient(90deg, rgba(214, 196, 255, 0), rgba(214, 196, 255, 0.7));
}

.fa-ov-next::after { transform: scaleX(-1); }

.fa-ov-next + .fa-ov-title {
  margin-top: 4px;
  font-size: clamp(24px, 5vh, 42px);
  animation-delay: 260ms;
}

/* "ARENA MASTER" */
.fa-ov-badge {
  margin-top: clamp(8px, 1.8vh, 14px);
  padding: 6px 22px 7px;
  border-radius: 999px;
  background: linear-gradient(180deg, #ffe9a3 0%, #f7b93f 100%);
  color: #4a2a05;
  font: 700 clamp(15px, 3.2vh, 26px) / 1.1 var(--fa-ui-font-head);
  letter-spacing: 0.16em;
  box-shadow: 0 4px 0 #a86a10, 0 10px 24px rgba(120, 70, 10, 0.5), inset 0 2px 0 rgba(255, 255, 255, 0.6);
  animation: faPopIn 520ms 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.fa-ov-sub {
  display: flex;
  flex-direction: column;
  align-items: center;
  max-width: 100%;
  margin-top: clamp(6px, 1.6vh, 14px);
  color: #e9e0ff;
  font: 500 clamp(14px, 2.3vh, 17px) / 1.35 var(--fa-ui-font-body);
  animation: faRiseIn 420ms 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.fa-ov-hint {
  margin-top: clamp(10px, 2.4vh, 20px);
  padding: 8px 22px 9px;
  border-radius: 999px;
  border: 1.5px solid rgba(214, 196, 255, 0.45);
  background: rgba(255, 255, 255, 0.09);
  color: #fffbe8;
  font: 600 clamp(14px, 2.6vh, 20px) / 1 var(--fa-ui-font-head);
  letter-spacing: 0.14em;
  animation: faHintPulse 1.6s ease-in-out infinite;
}

.fa-ov-score { margin-top: clamp(10px, 2.2vh, 18px); }
.fa-ov-score-label { color: #ffe3ae; font: 600 clamp(14px, 2.4vh, 20px) / 1 var(--fa-ui-font-head); letter-spacing: 0.16em; }
.fa-ov-score-value { margin-top: 4px; color: #fffbe8; font: 700 clamp(40px, 9vh, 68px) / 1 var(--fa-ui-font-head); }
.fa-ov-score-meta { margin-top: 8px; color: #e3d8ff; font: 500 clamp(14px, 2.4vh, 20px) / 1.3 var(--fa-ui-font-body); }
.fa-ov-score-record { margin-top: 10px; color: var(--fa-ui-mint); font: 700 clamp(18px, 3.2vh, 28px) / 1 var(--fa-ui-font-head); letter-spacing: 0.08em; }

/* lines inside the subtitle (the builders in lossScreen.js, roundReward.js, Game) */

.fa-ov-perks {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: clamp(6px, 1.4vh, 10px);
}

.fa-ov-perk {
  padding: 5px 14px 6px;
  border-radius: 999px;
  border: 1px solid rgba(143, 223, 255, 0.4);
  background: rgba(143, 223, 255, 0.12);
  color: #d8f4ff;
  font: 600 clamp(13px, 2.2vh, 16px) / 1.15 var(--fa-ui-font-body);
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.fa-ov-perk--lead {
  border-color: rgba(255, 227, 174, 0.55);
  background: rgba(255, 211, 107, 0.16);
  color: #ffeec4;
  font-weight: 700;
}

.fa-ov-reward {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  margin-top: clamp(6px, 1.4vh, 10px);
  padding: 5px 16px 6px;
  border-radius: 999px;
  border: 1px solid rgba(255, 184, 238, 0.42);
  background: rgba(255, 184, 238, 0.13);
  color: #ffc4f1;
  font: 700 clamp(15px, 2.5vh, 20px) / 1.2 var(--fa-ui-font-body);
  letter-spacing: 0.02em;
}

.fa-ov-reward-hint {
  color: rgba(255, 226, 248, 0.86);
  font-weight: 500;
  font-size: 0.82em;
  letter-spacing: 0.01em;
}

.fa-ov-best {
  margin-bottom: clamp(4px, 1vh, 8px);
  padding: 4px 16px 5px;
  border-radius: 999px;
  background: linear-gradient(180deg, #c9ffd0 0%, #7fe58c 100%);
  color: #0f4a1c;
  font: 700 clamp(14px, 2.5vh, 19px) / 1.15 var(--fa-ui-font-head);
  letter-spacing: 0.06em;
  box-shadow: 0 3px 0 #2f9a45, 0 8px 18px rgba(20, 110, 50, 0.35);
}

.fa-ov-stats {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: clamp(6px, 1.2vw, 12px);
  margin-top: clamp(4px, 1vh, 8px);
}

.fa-ov-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: clamp(78px, 13vw, 112px);
  padding: clamp(6px, 1.3vh, 10px) 12px;
  border-radius: 16px;
  border: 1px solid rgba(214, 196, 255, 0.2);
  background: rgba(12, 6, 34, 0.40);
  box-shadow: inset 0 2px 8px rgba(8, 2, 26, 0.35);
}

.fa-ov-stat strong {
  color: #fffbe8;
  font: 700 clamp(19px, 3.8vh, 30px) / 1.05 var(--fa-ui-font-head);
  font-variant-numeric: tabular-nums;
}

.fa-ov-stat span {
  margin-top: 2px;
  color: #cdbfee;
  font: 600 clamp(10px, 1.7vh, 12px) / 1.1 var(--fa-ui-font-body);
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.fa-ov-tip {
  max-width: 34em;
  margin-top: clamp(8px, 1.6vh, 12px);
  color: #e3d8ff;
  font: 500 clamp(13px, 2.2vh, 16px) / 1.3 var(--fa-ui-font-body);
  text-wrap: balance;
}

.fa-ov-countdown {
  margin-top: clamp(10px, 2vh, 16px);
  color: #d5c8f5;
  font: 600 clamp(12px, 2.1vh, 15px) / 1.2 var(--fa-ui-font-body);
  letter-spacing: 0.08em;
}

.fa-ov-offer-title {
  margin-bottom: clamp(6px, 1.4vh, 10px);
  color: #fff3d6;
  font: 600 clamp(14px, 2.4vh, 18px) / 1.2 var(--fa-ui-font-head);
  letter-spacing: 0.04em;
}

/* "watch an ad" button: gold, with a pressed edge and a passing shine */
.fa-ov-gold {
  position: relative;
  display: inline-block;
  box-sizing: border-box;
  flex-shrink: 0;
  overflow: hidden;
  min-height: 56px;
  max-width: min(92vw, 560px);
  padding: 12px 30px;
  border: 2px solid rgba(255, 246, 214, 0.95);
  border-radius: 999px;
  background: linear-gradient(180deg, #ffe9a3 0%, #f7b93f 100%);
  color: #3a2306;
  font: 700 clamp(17px, 3vh, 24px) / 1.2 var(--fa-ui-font-head);
  letter-spacing: 0.04em;
  text-shadow: 0 1px 0 rgba(255, 246, 214, 0.7);
  box-shadow: 0 5px 0 #a86a10, 0 12px 26px rgba(120, 70, 10, 0.5), 0 0 30px rgba(255, 211, 107, 0.45), inset 0 2px 0 rgba(255, 255, 255, 0.65);
  cursor: pointer;
  pointer-events: auto;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
  transition: transform 120ms ease, filter 120ms ease, box-shadow 120ms ease;
  animation: faBreathe 1.8s ease-in-out infinite;
}

.fa-ov-gold::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 30%;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.7) 50%, rgba(255, 255, 255, 0) 100%);
  transform: translateX(-140%) skewX(-22deg);
  animation: faShine 2.8s ease-in-out infinite;
  pointer-events: none;
}

/* .fa-ov-hover: the game's own cursor (OverlayCursor.js) is over the button. */
.fa-ov-gold:hover, .fa-ov-gold.fa-ov-hover { filter: brightness(1.07); }
.fa-ov-gold:active { transform: translateY(3px); box-shadow: 0 2px 0 #a86a10, inset 0 2px 0 rgba(255, 255, 255, 0.65); }

.fa-ov-gold[disabled] {
  cursor: default;
  opacity: 0.8;
  filter: saturate(0.7);
  animation: none;
}

.fa-ov-gold[disabled]::after { display: none; }

.fa-ov-note {
  display: inline-block;
  color: #d5c8f5;
  font: 600 clamp(14px, 2.3vh, 18px) / 1.2 var(--fa-ui-font-body);
  letter-spacing: 0.04em;
}

/* round-boost cards (boostOffer.js) */

.fa-boost-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: clamp(8px, 1.6vw, 14px);
}

.fa-boost-card {
  --boost: #fff0d1;
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: clamp(3px, 0.9vh, 6px);
  box-sizing: border-box;
  width: clamp(112px, 25vw, 176px);
  padding: clamp(8px, 1.8vh, 14px) 10px clamp(8px, 1.6vh, 12px);
  border: 2px solid var(--boost);
  border-radius: 20px;
  background:
    radial-gradient(120% 70% at 50% 0%, color-mix(in srgb, var(--boost) 26%, transparent), transparent 70%),
    rgba(14, 8, 38, 0.72);
  color: #fff3d6;
  font-family: inherit;
  text-align: center;
  line-height: 1.15;
  box-shadow: 0 8px 22px rgba(8, 2, 26, 0.5), 0 0 18px color-mix(in srgb, var(--boost) 30%, transparent);
  cursor: pointer;
  pointer-events: auto;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
  transition: transform 140ms cubic-bezier(0.3, 1.4, 0.5, 1), box-shadow 140ms ease, filter 140ms ease;
  /* backwards, not both: a finished animation that kept its last frame would hold the transform
     and the hover lift below would never show. */
  animation: faPopIn 420ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
}

.fa-boost-card:nth-child(1) { animation-delay: 380ms; }
.fa-boost-card:nth-child(2) { animation-delay: 460ms; }
.fa-boost-card:nth-child(3) { animation-delay: 540ms; }

.fa-boost-card:hover, .fa-boost-card.fa-ov-hover {
  transform: translateY(-5px) scale(1.03);
  box-shadow: 0 14px 28px rgba(8, 2, 26, 0.55), 0 0 30px color-mix(in srgb, var(--boost) 55%, transparent);
}

.fa-boost-card:active { transform: translateY(0) scale(0.98); }

.fa-boost-card[disabled] { cursor: default; transform: none; }
.fa-boost-card--off { opacity: 0.42; filter: saturate(0.5); }

.fa-boost-icon {
  display: inline-flex;
  width: clamp(24px, 5vh, 40px);
  height: clamp(24px, 5vh, 40px);
  color: var(--boost);
  filter: drop-shadow(0 0 6px color-mix(in srgb, var(--boost) 55%, transparent));
}

.fa-boost-icon svg { width: 100%; height: 100%; }

.fa-boost-title {
  display: block;
  color: #fffbe8;
  font: 700 clamp(14px, 2.6vh, 20px) / 1.1 var(--fa-ui-font-head);
  letter-spacing: 0.02em;
}

.fa-boost-text {
  display: block;
  min-height: 2.3em;
  color: #e3d8ff;
  font: 500 clamp(11px, 1.9vh, 14px) / 1.15 var(--fa-ui-font-body);
}

.fa-boost-action {
  display: block;
  margin-top: 2px;
  padding: 6px 14px 7px;
  border-radius: 999px;
  background: linear-gradient(180deg, #ffe9a3 0%, #f7b93f 100%);
  color: #3a2306;
  font: 700 clamp(12px, 2vh, 15px) / 1 var(--fa-ui-font-head);
  letter-spacing: 0.03em;
  white-space: nowrap;
  box-shadow: 0 3px 0 #a86a10, inset 0 1px 0 rgba(255, 255, 255, 0.6);
}

.fa-boost-bar {
  display: block;
  width: min(560px, 84vw);
  max-width: 100%;
  height: 5px;
  margin: clamp(8px, 1.8vh, 14px) auto 0;
  border-radius: 3px;
  background: rgba(255, 240, 209, 0.2);
  overflow: hidden;
}

.fa-boost-bar > span {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: linear-gradient(90deg, #ffd36b, #f89be6);
  transform-origin: left center;
}

.fa-boost-granted {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 8px 20px;
  border-radius: 999px;
  border: 2px solid var(--boost, #fff0d1);
  background: rgba(14, 8, 38, 0.72);
  color: var(--boost, #fff0d1);
  font: 700 clamp(16px, 3vh, 24px) / 1.2 var(--fa-ui-font-head);
  letter-spacing: 0.03em;
  animation: faPopIn 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.fa-boost-granted .fa-boost-icon { width: 1.5em; height: 1.5em; }

/* ---------- "Life lost" banner (RespawnController) ---------- */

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
  font-family: var(--fa-ui-font-body);
}

.fa-ui-respawn-shell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: clamp(26px, 7vh, 60px) clamp(60px, 14vw, 170px);
  /* a soft dark glow, so the lettering reads over the bright cloud and the balloons */
  background: radial-gradient(closest-side, rgba(30, 12, 66, 0.66) 0%, rgba(30, 12, 66, 0.42) 46%, rgba(30, 12, 66, 0) 100%);
}

.fa-ui-respawn-shell.is-shown { animation: faBannerIn 420ms cubic-bezier(0.22, 1, 0.36, 1) both; }

.fa-ui-respawn-title {
  color: #ffd9d2;
  font: 700 clamp(40px, 9vh, 80px) / 1 var(--fa-ui-font-head);
  letter-spacing: 0.03em;
  background: linear-gradient(180deg, #ffffff 0%, #ffe3dc 38%, #ffb0a4 78%, #ff8fa3 100%);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  filter: drop-shadow(0 2px 0 #b03a5a) drop-shadow(0 4px 0 #6b1f3c) drop-shadow(0 10px 16px rgba(14, 4, 40, 0.6));
}

.fa-ui-respawn-title:empty,
.fa-ui-respawn-sub:empty { display: none; }

.fa-ui-respawn-sub {
  padding: 5px 18px 6px;
  border-radius: 999px;
  border: 1px solid rgba(214, 196, 255, 0.3);
  background: rgba(20, 8, 48, 0.72);
  color: #f1e9ff;
  font: 600 clamp(16px, 3vh, 24px) / 1.2 var(--fa-ui-font-body);
  letter-spacing: 0.06em;
}

/* ---------- narrow and short frames ---------- */

@media (max-width: 639px) {
  .fa-ui-modal-card--pause { width: min(94vw, 460px); }

  .fa-ui-pause-layout { grid-template-columns: minmax(0, 1fr); row-gap: 12px; }

  .fa-ui-pause-row { grid-template-columns: minmax(96px, 0.9fr) minmax(0, 1.3fr) 48px; }
  .fa-ui-pause-row--toggle { grid-template-columns: minmax(0, 1fr) auto; }
  .fa-ui-pause-row--graphics { grid-template-columns: minmax(0, 1fr); row-gap: 4px; padding: 6px 0; }
  /* one line across the card: four choices never wrap in a portrait phone frame */
  .fa-ui-pause-choices { justify-self: stretch; flex-wrap: nowrap; justify-content: space-between; }
  .fa-ui-pause-choice { flex: 1 1 auto; padding: 0 6px; letter-spacing: 0.03em; white-space: nowrap; }
}

/* A portrait phone: the boost cards become rows (icon, text, button) instead of wrapping 2 + 1. */
@media (max-width: 519px) {
  .fa-boost-row { flex-direction: column; flex-wrap: nowrap; align-items: stretch; gap: 8px; }

  .fa-boost-card {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: "icon title action" "icon text action";
    align-items: center;
    column-gap: 10px;
    row-gap: 2px;
    width: 100%;
    padding: 8px 10px 9px 12px;
    border-radius: 18px;
    text-align: left;
  }

  .fa-boost-icon { grid-area: icon; width: 34px; height: 34px; }
  .fa-boost-title { grid-area: title; align-self: end; font-size: 17px; }
  .fa-boost-text { grid-area: text; align-self: start; min-height: 0; font-size: 13px; }
  .fa-boost-action { grid-area: action; margin-top: 0; }
}

@media (max-width: 359px) {
  .fa-ui-pause-choice { padding: 0 4px; font-size: 11px; letter-spacing: 0.02em; }
}

@media (max-height: 560px) {
  .fa-ui-modal-overlay--pause { padding: 6px 0; }
  .fa-ui-modal-card--pause .fa-ui-modal-title { font-size: clamp(24px, 8vh, 34px); margin-bottom: 4px; }
  .fa-ui-modal-card--pause .fa-ui-modal-subtitle { margin-bottom: 8px; }
  .fa-ui-pause-actions { gap: 7px; }
  .fa-ui-pause-actions .fa-ui-action--big { font-size: clamp(20px, 6.4vh, 28px); }
  .fa-ui-pause-row { min-height: 34px; }
  .fa-ui-pause-toggle { height: 30px; }
  .fa-ui-pause-toggle::before { width: 22px; height: 22px; margin-top: -11px; }
  .fa-ui-pause-toggle[aria-checked="true"]::before { transform: translateX(43px); }
}

@media (prefers-reduced-motion: reduce) {
  .fa-ui-card,
  .fa-ui-modal-overlay,
  .fa-ui-pause-actions,
  .fa-ui-pause-settings,
  .fa-ov-kicker,
  .fa-ov-title,
  .fa-ov-next,
  .fa-ov-badge,
  .fa-ov-sub,
  .fa-ov-hint,
  .fa-ov-gold,
  .fa-ov-rays,
  .fa-boost-card,
  .fa-boost-granted,
  .fa-ui-respawn-shell.is-shown { animation: none !important; }

  .fa-ui-sparkles,
  .fa-ui-action--big::after,
  .fa-ui-action--pause-resume::after,
  .fa-ov-gold::after { display: none !important; }
}
`;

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
  style.textContent = INTERNAL_UI_CSS;
  head.appendChild(style);
  _themeInjected = true;
}
