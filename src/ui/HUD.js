import * as THREE from 'three';
import {
  computeEdgeInsets,
  getViewState,
  isInsideScreen,
  placeOnEdge,
  separateMarkers,
  slideClearOfRects,
} from './edgeIndicators.js';
import { ScorePopupQueue, formatComboLabel, formatPopupPoints } from './scorePopups.js';

// Share of the half-screen that counts as "in frame" for the enemy arrow at the screen edge.
const ENEMY_IN_FRAME_MARGIN = 0.92;

const TRAIL_RENDER_SEGMENTS = 6;

// Shared look of the small translucent HUD chips (score, timer, round progress).
const CHIP_BACKGROUND = 'rgba(8,14,22,0.68)';
const CHIP_SHADOW = '0 8px 22px rgba(0,0,0,0.30)';
const SOFT_TEXT_SHADOW = '0 2px 4px rgba(0,0,0,1), 0 0 16px rgba(0,0,0,0.98), 1px 1px 0 rgba(0,0,0,0.9)';
const HUD_FONT = 'system-ui,sans-serif';

// Seconds before the end of the round at which the timer switches to its warning colour.
const TIMER_WARNING_SEC = 10;
// The "Menu: right click / space" hint fades out this long after the round starts.
const MENU_HINT_FADE_DELAY_MS = 6000;
// The cloud arrow pulses when the cloud is closer than this (metres between surfaces).
const CLOUD_PULSE_DISTANCE = 10;
const EDGE_MARKER_SIZE = 28;
// Height of the cloud badge plus its gap: the hint slot starts below it so the two never overlap.
const HINT_CLOUD_BADGE_RESERVE = 38;
// Space kept free at both sides of the hint slot for the edge arrows and their distance labels.
const HINT_SIDE_MARGIN = 172;

const HUD_WIDGET_CSS = `
@keyframes faEdgePulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.3); } }
@keyframes faTimerWarn { 0%, 100% { opacity: 1; } 50% { opacity: 0.6; } }
.fa-edge-pulse { animation: faEdgePulse 520ms ease-in-out infinite; }
.fa-timer-warn { animation: faTimerWarn 1000ms ease-in-out infinite; }
@keyframes faHintIn { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
@keyframes faSlotPop { 0% { opacity: 0; transform: scale(1.12); } 10% { opacity: 1; transform: scale(1); } 80% { opacity: 1; } 100% { opacity: 0; } }
`;
// Pre-allocated scratch pool for trail projection — avoids per-frame heap allocations.
const _trailProjected = Array.from({ length: 64 }, () => ({ x: 0, y: 0 }));
// Pre-allocated scratch for color mixing — avoids per-frame {r,g,b} allocations.
const _colorScratch = { r: 0, g: 0, b: 0 };
const _colorScratchA = { r: 0, g: 0, b: 0 };
const _colorScratchB = { r: 0, g: 0, b: 0 };
// Reusable rgba string cache (avoids template literal allocations for common colors).
const _rgbaCache = new Map();
function _toRgba(r, g, b, a) {
  const key = (r << 24 | g << 16 | b << 8 | Math.round(a * 255)) >>> 0;
  let s = _rgbaCache.get(key);
  if (!s) {
    s = `rgba(${r},${g},${b},${a.toFixed(2)})`;
    if (_rgbaCache.size > 128) _rgbaCache.clear();
    _rgbaCache.set(key, s);
  }
  return s;
}
// The knockback-trail canvas is sized in CSS pixels and never multiplied by devicePixelRatio
// (cap of 1): a full-screen 2D canvas at DPR 2-3 would cost 4-9x the fill for a thin overlay.
const TRAIL_CANVAS_PIXEL_RATIO = 1;
// FNV-style hash over float32 bit patterns, used to tell whether a trail frame would draw
// exactly the same pixels as the previous one (no allocation, no string building).
const _sigFloat = new Float32Array(1);
const _sigWord = new Uint32Array(_sigFloat.buffer);
function _sigNumber(hash, value) {
  _sigFloat[0] = value;
  return Math.imul(hash ^ _sigWord[0], 16777619) >>> 0;
}
function _sigText(hash, text) {
  if (typeof text !== 'string') return Math.imul(hash ^ 0x7f4a7c15, 16777619) >>> 0;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;
  }
  return Math.imul(hash ^ 0x2545f491, 16777619) >>> 0;
}

export class HUD {
  constructor(renderer) {
    this._renderer = renderer;
    this._killFeed = document.getElementById('kill-feed');
    this._statTuning = document.getElementById('stat-tuning');
    this._hud = document.getElementById('hud');
    this._crosshair = document.getElementById('crosshair');
    this._crosshairFireTimeout = null;
    this._crosshairOffsetX = 0;
    this._crosshairOffsetY = 0;
    this._alertQueue = [];
    this._activeAlert = null;
    this._hasCloudSummary = false;
    this._tmpPopupWorldPos = new THREE.Vector3();
    this._tmpProjectedPoint = new THREE.Vector3();
    this._pauseModeActive = false;
    this._infoPanelFocusMode = false;
    // true while the title screen shows the demo battle; null until Game reports it
    this._attractMode = null;
    this._allyColor = '#00ffff';
    this._menuHint = document.getElementById('menu-hint');
    this._menuHintTimer = null;
    this._viewW = Math.max(1, window.innerWidth || 1);
    this._viewH = Math.max(1, window.innerHeight || 1);
    this._scratchState = {};
    this._edgeInsetsDirty = true;
    this._injectWidgetStyles();
    this._createPointerLockHint();
    this._createThreatGuidanceLayer();
    this._createScoreWidgets();
    this._createAnnouncementLayer();
    this._createRoundProgress();
    this._createEdgeIndicators();
    this._teamDotSize = 16;
    this._onResize = () => {
      this._resizeTrailCanvas();
      this._applyResponsiveLayout();
    };
    window.addEventListener('resize', this._onResize, { passive: true });
    this._applyResponsiveLayout();
  }

  _injectWidgetStyles() {
    if (document.getElementById('fa-hud-widget-style')) return;
    const style = document.createElement('style');
    style.id = 'fa-hud-widget-style';
    style.textContent = HUD_WIDGET_CSS;
    document.head.appendChild(style);
  }


  _createPointerLockHint() {
    this._pointerLockHint = document.createElement('div');
    this._pointerLockHint.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:92px',
      'transform:translateX(-50%)',
      'z-index:120',
      'padding:10px 14px',
      'border-radius:999px',
      'background:rgba(7,12,22,0.82)',
      'border:1px solid rgba(154,220,255,0.34)',
      'box-shadow:0 10px 26px rgba(0,0,0,0.28)',
      'backdrop-filter:blur(6px)',
      'color:#ffd69f',
      'font-size:13px',
      'font-weight:800',
      'letter-spacing:0.35px',
      'opacity:0',
      'transition:opacity 120ms ease',
      'pointer-events:none',
    ].join(';');
    this._pointerLockHint.textContent = 'Click to continue flying';
    this._hud.appendChild(this._pointerLockHint);
  }

  _createThreatGuidanceLayer() {
    this._teamScoreBadge = document.createElement('div');
    this._teamScoreBadge.style.cssText = [
      'position:fixed',
      'left:50%',
      'top:116px',
      'transform:translateX(-50%)',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'gap:8px',
      'padding:0',
      'border-radius:0',
      'background:transparent',
      'border:none',
      'box-shadow:none',
      'backdrop-filter:none',
      'z-index:132',
      'pointer-events:none',
      'transition:transform 120ms ease',
      'width:max-content',
      'max-width:calc(100vw - 24px)',
      'box-sizing:border-box',
    ].join(';');
    const labelStyle = `font:900 13px/1 ${HUD_FONT};letter-spacing:1.6px;text-transform:uppercase;white-space:nowrap;text-shadow:${SOFT_TEXT_SHADOW}`;
    this._teamScoreBadge.innerHTML = [
      '<div data-role="row" style="display:flex;align-items:center;justify-content:center;gap:16px;min-width:0">',
      '<div data-role="allyGroup" style="display:flex;flex-direction:column;align-items:center;gap:5px;min-width:0">',
      `<span data-role="allyLabel" style="color:#bdf6ff;${labelStyle}">Allies</span>`,
      '<span data-role="leftDots" style="display:flex;align-items:center;gap:4px;min-width:0;justify-content:center"></span>',
      '</div>',
      '<span data-role="versus" style="color:#ffffff;font:900 36px/1 system-ui,sans-serif;letter-spacing:1px;white-space:nowrap;text-shadow:0 2px 6px rgba(0,0,0,1), 0 0 20px rgba(0,0,0,0.98), 2px 2px 0 rgba(0,0,0,0.9)">0 - 0</span>',
      '<div data-role="enemyGroup" style="display:flex;flex-direction:column;align-items:center;gap:5px;min-width:0">',
      `<span data-role="enemyLabel" style="color:#ffcfa6;${labelStyle}">Enemies</span>`,
      '<span data-role="rightDots" style="display:flex;align-items:center;gap:4px;min-width:0;justify-content:center"></span>',
      '</div>',
      '</div>',
      `<div data-role="timer" style="display:inline-flex;align-items:center;justify-content:center;min-width:62px;padding:3px 11px;border-radius:999px;background:${CHIP_BACKGROUND};border:1px solid rgba(170,218,255,0.36);box-shadow:${CHIP_SHADOW};color:#c8eeff;font:900 14px/1 ${HUD_FONT};letter-spacing:1px;font-variant-numeric:tabular-nums;white-space:nowrap">0:00</div>`,
    ].join('');
    this._teamScoreAllyLabel = this._teamScoreBadge.querySelector('[data-role="allyLabel"]');
    this._teamScoreEnemyLabel = this._teamScoreBadge.querySelector('[data-role="enemyLabel"]');
    this._teamScoreLeftDots = this._teamScoreBadge.querySelector('[data-role="leftDots"]');
    this._teamScoreRightDots = this._teamScoreBadge.querySelector('[data-role="rightDots"]');
    this._teamScoreVersus = this._teamScoreBadge.querySelector('[data-role="versus"]');
    this._matchTimerBadge = this._teamScoreBadge.querySelector('[data-role="timer"]');
    this._matchTimerKey = '';
    document.body.appendChild(this._teamScoreBadge);

    this._cloudDangerBadge = document.createElement('div');
    this._cloudDangerBadge.style.cssText = [
      'position:fixed',
      'left:50%',
      'top:212px',
      'transform:translateX(-50%)',
      'display:none',
      'align-items:center',
      'gap:8px',
      'padding:7px 11px',
      'border-radius:999px',
      'background:rgba(8,14,22,0.82)',
      'border:1px solid rgba(255,223,143,0.42)',
      'box-shadow:0 8px 26px rgba(0,0,0,0.34)',
      'backdrop-filter:blur(7px)',
      'z-index:132',
      'pointer-events:none',
      'font:900 11px/1.1 system-ui,sans-serif',
      'letter-spacing:0.9px',
      'text-transform:uppercase',
    ].join(';');
    this._cloudDangerBadge.innerHTML = [
      '<span data-role="icon" style="color:#ffd29d">Cloud</span>',
      '<span data-role="gap" style="color:#8fdfff;font:850 11px/1 system-ui,sans-serif;letter-spacing:0.6px"></span>',
    ].join('');
    this._cloudDangerIcon = this._cloudDangerBadge.querySelector('[data-role="icon"]');
    this._cloudDangerGap = this._cloudDangerBadge.querySelector('[data-role="gap"]');
    this._hud.appendChild(this._cloudDangerBadge);

    // Canvas 2D overlay for knockback trails — far cheaper than SVG:
    // single clearRect + lineTo/stroke per frame, zero DOM mutations.
    this._trailCanvas = document.createElement('canvas');
    this._trailCanvas.style.cssText = [
      'position:fixed',
      'inset:0',
      'width:100vw',
      'height:100vh',
      'pointer-events:none',
      'z-index:133',
      'display:block',
    ].join(';');
    this._trailCtx = this._trailCanvas.getContext('2d');
    this._trailDataMap = new Map(); // entityId → {pointsWorld, options}
    this._hud.appendChild(this._trailCanvas);
    this._resizeTrailCanvas();
  }

  /** Top-left score chip, the (initially hidden) lives row, and the floating "+N" popups. */
  _createScoreWidgets() {
    this._scoreChip = document.createElement('div');
    this._scoreChip.style.cssText = [
      'position:fixed',
      'left:16px',
      'top:16px',
      'z-index:132',
      'display:flex',
      'align-items:center',
      'gap:9px',
      'padding:6px 15px 6px 13px',
      'border-radius:999px',
      `background:${CHIP_BACKGROUND}`,
      'border:1px solid rgba(143,223,255,0.4)',
      `box-shadow:${CHIP_SHADOW}`,
      'pointer-events:none',
      'white-space:nowrap',
    ].join(';');
    this._scoreChip.innerHTML = [
      `<span data-role="label" style="color:#fff0d1;font:900 11px/1 ${HUD_FONT};letter-spacing:1.4px;text-transform:uppercase">Score</span>`,
      `<span data-role="value" style="display:inline-block;min-width:3ch;text-align:right;color:#ffffff;font:900 20px/1 ${HUD_FONT};font-variant-numeric:tabular-nums;text-shadow:0 0 12px rgba(143,223,255,0.5), 0 2px 3px rgba(0,0,0,0.8)">0</span>`,
    ].join('');
    this._scoreLabelEl = this._scoreChip.querySelector('[data-role="label"]');
    this._scoreValueEl = this._scoreChip.querySelector('[data-role="value"]');
    this._scoreShown = 0;
    document.body.appendChild(this._scoreChip);

    // Lives: stays hidden until setLives() is called for the first time.
    this._livesRow = document.createElement('div');
    this._livesRow.style.cssText = [
      'position:fixed',
      'left:16px',
      'top:52px',
      'z-index:132',
      'display:none',
      'align-items:center',
      'gap:5px',
      'padding:5px 10px',
      'border-radius:999px',
      `background:${CHIP_BACKGROUND}`,
      'border:1px solid rgba(143,223,255,0.28)',
      `box-shadow:${CHIP_SHADOW}`,
      'pointer-events:none',
    ].join(';');
    this._livesState = null;
    this._livesKey = '';
    this._livesDotSize = 12;
    document.body.appendChild(this._livesRow);

    // The active round boost (src/meta/RoundBoosts.js), under the lives: hidden without one.
    this._boostChip = document.createElement('div');
    this._boostChip.setAttribute('data-role', 'boost-chip');
    this._boostChip.style.cssText = [
      'position:fixed',
      'left:16px',
      'top:84px',
      'z-index:132',
      'display:none',
      'align-items:center',
      'gap:6px',
      'padding:4px 11px 4px 8px',
      'border-radius:999px',
      `background:${CHIP_BACKGROUND}`,
      'border:1px solid rgba(255,228,154,0.45)',
      `box-shadow:${CHIP_SHADOW}`,
      `font:900 13px/1 ${HUD_FONT}`,
      'letter-spacing:0.8px',
      'text-transform:uppercase',
      'white-space:nowrap',
      'pointer-events:none',
    ].join(';');
    this._boostChipHtml = '';
    document.body.appendChild(this._boostChip);

    this._scorePopups = new ScorePopupQueue();
    this._popupLayer = document.createElement('div');
    this._popupLayer.style.cssText = 'position:fixed;inset:0;z-index:134;pointer-events:none;overflow:hidden';
    this._popupPool = [];
    for (let i = 0; i < this._scorePopups.maxActive; i++) {
      const root = document.createElement('div');
      root.style.cssText = 'position:absolute;left:0;top:0;display:none;will-change:transform';
      const inner = document.createElement('div');
      inner.style.cssText = `display:flex;align-items:baseline;gap:6px;white-space:nowrap;font:900 26px/1 ${HUD_FONT};opacity:0;will-change:transform,opacity`;
      const pts = document.createElement('span');
      pts.style.cssText = 'color:#fff3c9;text-shadow:0 2px 4px rgba(0,0,0,0.95), 0 0 14px rgba(255,214,102,0.6), 1px 1px 0 rgba(0,0,0,0.85)';
      const combo = document.createElement('span');
      combo.style.cssText = 'display:none;color:#8fdfff;font-size:16px;letter-spacing:0.6px;text-shadow:0 2px 3px rgba(0,0,0,0.95), 0 0 10px rgba(143,223,255,0.55)';
      inner.appendChild(pts);
      inner.appendChild(combo);
      root.appendChild(inner);
      this._popupLayer.appendChild(root);
      this._popupPool.push({ root, inner, pts, combo, anim: null, hideTimer: null });
    }
    this._hud.appendChild(this._popupLayer);
  }

  _createAnnouncementLayer() {
    this._captureAlertContainer = document.createElement('div');
    this._captureAlertContainer.style.cssText = [
      'position:fixed',
      'bottom:100px',
      'left:50%',
      'transform:translateX(-50%)',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'gap:12px',
      'pointer-events:none',
      'z-index:132',
      'text-align:center',
    ].join(';');
    this._hud.appendChild(this._captureAlertContainer);

    // Top-centre slot under the round timer (and the cloud badge): the first-round hints and the
    // commentary alerts. Nothing of the player's fairy or the other widgets sits here.
    this._hintSlot = document.createElement('div');
    this._hintSlot.style.cssText = [
      'position:fixed',
      'top:136px',
      'left:50%',
      'transform:translateX(-50%)',
      'width:max-content',
      'max-width:min(88vw,640px)',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'gap:8px',
      'pointer-events:none',
      'z-index:132',
      'text-align:center',
    ].join(';');
    this._hintEl = document.createElement('div');
    this._hintEl.style.cssText = [
      'display:none',
      'padding:7px 16px 8px',
      'border-radius:16px',
      `background:${CHIP_BACKGROUND}`,
      'border:1px solid rgba(143,223,255,0.4)',
      `box-shadow:${CHIP_SHADOW}`,
      'color:#fff0d1',
      `font:800 18px/1.25 ${HUD_FONT}`,
      'letter-spacing:0.3px',
      'text-wrap:balance',
      `text-shadow:${SOFT_TEXT_SHADOW}`,
    ].join(';');
    this._hintShown = false;
    this._hintHideTimer = null;
    this._hintSlot.appendChild(this._hintEl);
    this._hud.appendChild(this._hintSlot);

    this._masteryOverlay = document.createElement('div');
    this._masteryOverlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'display:none',
      'align-items:center',
      'justify-content:center',
      'pointer-events:none',
      'z-index:150',
      'text-align:center',
    ].join(';');
    document.body.appendChild(this._masteryOverlay);
  }

  /**
   * Compact "ROUND n / N" progress chip in the top-right corner. The dots are the rounds
   * (gold = cleared, bright ring = the one being played); the small number inside a dot is
   * how many attempts that round has had (the old "Round attempts" counters).
   */
  _createRoundProgress(total = 10) {
    this._roundProgress = document.createElement('div');
    this._roundProgress.style.cssText = [
      'position:fixed',
      'top:16px',
      'right:16px',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'justify-content:center',
      'gap:5px',
      'padding:6px 12px 7px',
      'border-radius:16px',
      `background:${CHIP_BACKGROUND}`,
      'border:1px solid rgba(255,223,132,0.34)',
      `box-shadow:${CHIP_SHADOW}`,
      'z-index:133',
      'pointer-events:none',
      'transform-origin:top right',
      'box-sizing:border-box',
    ].join(';');

    const label = document.createElement('div');
    label.textContent = 'Round 1 / 1';
    label.style.cssText = `color:#fff0d1;font:900 11px/1 ${HUD_FONT};letter-spacing:1.4px;text-transform:uppercase;white-space:nowrap`;
    this._roundProgress.appendChild(label);
    this._roundLabelEl = label;

    this._progressSlots = [];
    this._progressCounts = [];
    this._roundSlotsRow = document.createElement('div');
    this._roundSlotsRow.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:nowrap';
    this._ensureRoundSlots(total);
    this._roundProgress.appendChild(this._roundSlotsRow);

    // Total attempts across all rounds; only shown once there is something to show.
    this._totalAttemptsBadge = document.createElement('div');
    this._totalAttemptsBadge.style.cssText = `display:none;color:rgba(255,232,161,0.86);font:800 10px/1 ${HUD_FONT};letter-spacing:0.8px;text-transform:uppercase;white-space:nowrap`;
    this._totalAttemptsBadge.textContent = 'Attempts: 0';
    this._roundProgress.appendChild(this._totalAttemptsBadge);

    document.body.appendChild(this._roundProgress);
    this.updateRoundProgress(0, total, []);
  }

  _createRoundSlot() {
    const slot = document.createElement('div');
    slot.style.cssText = [
      'position:relative',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'width:20px',
      'height:20px',
      'border-radius:999px',
      'border:1px solid rgba(255,223,132,0.3)',
      'background:radial-gradient(circle at 32% 30%, rgba(255,255,255,0.1), rgba(98,78,24,0.28) 45%, rgba(32,24,8,0.8) 100%)',
      'box-shadow:inset 0 0 0 1px rgba(255,255,255,0.04)',
      'opacity:0.55',
      'transform:scale(0.92)',
      'transition:transform 180ms ease, opacity 180ms ease, box-shadow 180ms ease, border-color 180ms ease, background 180ms ease',
    ].join(';');
    const countBadge = document.createElement('span');
    countBadge.style.cssText = [
      'display:none',
      'align-items:center',
      'justify-content:center',
      'color:#ffe8a1',
      `font:900 10px/1 ${HUD_FONT}`,
      'text-shadow:0 1px 2px rgba(0,0,0,0.6)',
    ].join(';');
    slot.appendChild(countBadge);
    return { slot, countBadge };
  }

  _ensureRoundSlots(total = 10) {
    const safeTotal = Math.max(1, Math.round(total) || 1);
    if (!this._roundSlotsRow || !Array.isArray(this._progressSlots) || !Array.isArray(this._progressCounts)) return;

    let changed = false;
    while (this._progressSlots.length < safeTotal) {
      const { slot, countBadge } = this._createRoundSlot();
      this._roundSlotsRow.appendChild(slot);
      this._progressSlots.push(slot);
      this._progressCounts.push(countBadge);
      changed = true;
    }

    while (this._progressSlots.length > safeTotal) {
      const slot = this._progressSlots.pop();
      slot?.remove?.();
      this._progressCounts.pop();
      changed = true;
    }
    if (changed) this._applyResponsiveLayout();
  }

  _getViewportProfile() {
    const width = Math.max(1, window.innerWidth || document.documentElement?.clientWidth || 1);
    const height = Math.max(1, window.innerHeight || document.documentElement?.clientHeight || 1);
    const compact = width <= 1280 || height <= 760;
    const mobile = width <= 760;
    const micro = width <= 560 || height <= 520;
    const large = width >= 1700 && height >= 940;
    return { width, height, compact, mobile, micro, large };
  }

  _applyResponsiveLayout() {
    if (!this._roundProgress || !this._teamScoreBadge || !this._cloudDangerBadge) return;
    const { width, height, compact, mobile, micro, large } = this._getViewportProfile();
    this._viewW = width;
    this._viewH = height;
    // mobile / compact / normal / large variants of a size
    const pick = (m, c, n, l = n) => (mobile ? m : compact ? c : large ? l : n);
    const margin = pick(10, 14, 18, 22);

    // Round progress chip, top right, to the left of the two buttons that own the corner: the pause
    // button at the edge and the sound button beside it (#pause-button / #sound-button in index.html:
    // 40 px wide, 46 px on touch, 8 px apart, 12 px from the edge, 8 px on narrow screens).
    const cornerButtonReserve = 46 + 8;
    const pauseButtonReserve = (width <= 760 ? 8 : 12) + 2 * cornerButtonReserve;
    this._roundProgress.style.top = `${margin}px`;
    this._roundProgress.style.right = `${pauseButtonReserve}px`;
    this._roundProgress.style.padding = mobile ? '5px 9px 6px' : '6px 12px 7px';
    this._roundProgress.style.gap = mobile ? '4px' : '5px';
    if (this._roundLabelEl) {
      this._roundLabelEl.style.fontSize = `${pick(9, 10, 11, 13)}px`;
      this._roundLabelEl.style.letterSpacing = mobile ? '1.1px' : '1.4px';
    }
    if (this._totalAttemptsBadge) {
      this._totalAttemptsBadge.style.fontSize = `${pick(8, 9, 10, 11)}px`;
    }
    if (this._roundSlotsRow) {
      this._roundSlotsRow.style.gap = `${pick(4, 5, 6, 7)}px`;
    }
    const slotSize = pick(15, 17, 20, 24);
    for (const slot of this._progressSlots ?? []) {
      slot.style.width = `${slotSize}px`;
      slot.style.height = `${slotSize}px`;
    }
    for (const badge of this._progressCounts ?? []) {
      if (badge) badge.style.fontSize = `${pick(8, 9, 10, 12)}px`;
    }

    // Score chip and lives row, top left.
    if (this._scoreChip) {
      this._scoreChip.style.left = `${margin}px`;
      this._scoreChip.style.top = `${margin}px`;
      this._scoreChip.style.padding = mobile ? '5px 12px 5px 10px' : '6px 15px 6px 13px';
      this._scoreChip.style.gap = mobile ? '7px' : '9px';
      this._scoreLabelEl.style.fontSize = `${pick(9, 10, 11, 13)}px`;
      this._scoreValueEl.style.fontSize = `${pick(16, 18, 20, 24)}px`;
    }
    this._livesDotSize = pick(10, 11, 12, 14);
    if (this._livesRow) {
      const chipHeight = Math.round(this._scoreChip?.getBoundingClientRect?.().height ?? 30);
      this._livesRow.style.left = `${margin}px`;
      this._livesRow.style.top = `${margin + chipHeight + 6}px`;
      this._livesRow.style.padding = mobile ? '4px 8px' : '5px 10px';
      this._renderLives();
    }
    this._boostChipFontSize = pick(11, 12, 13, 15);
    this._layoutBoostChip(margin);

    // Allies - enemies widget with the round timer, top centre.
    const scoreTop = mobile ? 14 : compact ? 16 : 20;
    this._teamScoreBadge.style.top = `${scoreTop}px`;
    this._teamScoreBadge.style.gap = mobile ? '6px' : '8px';
    this._teamDotSize = mobile ? 12 : compact ? 14 : 16;
    const teamLabelSize = mobile ? '10px' : compact ? '12px' : '13px';
    for (const labelEl of [this._teamScoreAllyLabel, this._teamScoreEnemyLabel]) {
      if (!labelEl) continue;
      labelEl.style.fontSize = teamLabelSize;
      labelEl.style.letterSpacing = mobile ? '1.1px' : compact ? '1.3px' : '1.6px';
    }
    if (this._teamScoreVersus) {
      this._teamScoreVersus.style.fontSize = mobile ? '24px' : compact ? '30px' : '36px';
    }
    if (this._matchTimerBadge) {
      this._matchTimerBadge.style.fontSize = `${pick(11, 12, 14, 16)}px`;
      this._matchTimerBadge.style.padding = mobile ? '3px 9px' : '3px 11px';
      this._matchTimerBadge.style.minWidth = mobile ? '52px' : '62px';
    }

    if (micro) {
      this._roundProgress.style.transform = 'scale(0.95)';
      this._teamScoreBadge.style.transform = 'translateX(-50%) scale(0.95)';
    } else {
      this._roundProgress.style.transform = '';
      this._teamScoreBadge.style.transform = 'translateX(-50%)';
    }

    // The team dots were drawn at the old size.
    if (this._lastTeamScorePayload) this.updateTeamScoreDisplay(this._lastTeamScorePayload);

    const scoreRect = this._teamScoreBadge.getBoundingClientRect();
    this._cloudDangerBadge.style.top = `${Math.round(scoreRect.bottom + (mobile ? 8 : 10))}px`;
    this._cloudDangerBadge.style.fontSize = mobile ? '10px' : '11px';
    this._cloudDangerBadge.style.padding = mobile ? '6px 9px' : '7px 11px';

    if (this._captureAlertContainer) {
      this._captureAlertContainer.style.bottom = `${mobile ? 78 : compact ? 86 : 100}px`;
      this._captureAlertContainer.style.maxWidth = `${Math.max(220, width - (mobile ? 18 : 24))}px`;
    }

    if (this._hintSlot) {
      // Below the timer and the (sometimes visible) cloud badge, so neither is covered.
      this._hintSlot.style.top = `${Math.round(scoreRect.bottom + (mobile ? 8 : 10) + HINT_CLOUD_BADGE_RESERVE)}px`;
      // Wide enough for one line, but off the side margins where the edge arrows' labels sit.
      const slotWidth = mobile ? width * 0.94 : Math.max(240, Math.min(width * 0.88, 640, width - 2 * HINT_SIDE_MARGIN));
      this._hintSlot.style.maxWidth = `${Math.round(slotWidth)}px`;
      this._hintSlot.style.gap = mobile ? '6px' : '8px';
      this._hintEl.style.fontSize = `${pick(14, 16, 18, 22)}px`;
      this._hintEl.style.padding = mobile ? '5px 12px 6px' : '7px 16px 8px';
      this._hintSlotFontScale = pick(0.58, 0.67, 0.75, 0.92);
    }

    if (this._pointerLockHint) {
      this._pointerLockHint.style.bottom = `${mobile ? 72 : 92}px`;
      this._pointerLockHint.style.fontSize = mobile ? '12px' : '13px';
      this._pointerLockHint.style.padding = mobile ? '8px 12px' : '10px 14px';
    }

    this._popupFontSize = pick(20, 22, 26, 30);
    this._edgeMarkerSize = pick(22, 24, EDGE_MARKER_SIZE, 32);
    this._applyEdgeMarkerSize();
    this._edgeInsetsDirty = true;
  }

  updateCloudCatchSummary(summary = {}) {
    const enemyTotal = Math.max(0, summary.enemyTotal ?? 0);
    const allyTotal = Math.max(0, summary.playerTotal ?? 0);
    const enemyCaptured = Math.max(0, summary.enemyCaptured ?? 0);
    const allyCaptured = Math.max(0, summary.playerCaptured ?? 0);
    const enemyAlive = Math.max(0, Math.round(summary.enemyAlive ?? (enemyTotal - enemyCaptured)));
    const allyAlive = Math.max(0, Math.round(summary.playerAlive ?? (allyTotal - allyCaptured)));
    const enemyColor = `#${(summary.enemyColor ?? 0xffffff).toString(16).padStart(6, '0')}`;
    const allyColor = `#${(summary.playerColor ?? 0xffffff).toString(16).padStart(6, '0')}`;

    this._hasCloudSummary = enemyTotal > 0 || allyTotal > 0;
    if (this._allyColor !== allyColor) {
      this._allyColor = allyColor;
      this._renderLives();
    }
    this.updateTeamScoreDisplay({
      allyScore: allyAlive,
      enemyScore: enemyAlive,
      allyTotal,
      enemyTotal,
      allyColor,
      enemyColor,
    });
  }

  _buildTeamDotsMarkup(total = 0, alive = 0, color = '#00ffff', deadFirst = false, size = null) {
    const dotSize = Math.max(8, Math.round(size ?? this._teamDotSize ?? 16));
    const safeTotal = Math.max(0, Math.round(total));
    const safeAlive = Math.min(safeTotal, Math.max(0, Math.round(alive)));
    const deadCount = Math.max(0, safeTotal - safeAlive);
    const states = deadFirst
      ? [...Array.from({ length: deadCount }, () => 'dead'), ...Array.from({ length: safeAlive }, () => 'alive')]
      : [...Array.from({ length: safeAlive }, () => 'alive'), ...Array.from({ length: deadCount }, () => 'dead')];

    return states.map((state) => {
      const activeBackground = `radial-gradient(circle at 30% 28%, #ffffff 0%, ${color} 34%, ${color} 58%, rgba(24,24,24,0.86) 100%)`;
      const inactiveBackground = 'radial-gradient(circle at 30% 28%, #f5efe3 0%, #c0b199 40%, #8e7f69 70%, #5c5143 100%)';
      const background = state === 'alive' ? activeBackground : inactiveBackground;
      const border = state === 'alive' ? `${color}cc` : 'rgba(232,214,184,0.7)';
      const glow = state === 'alive'
        ? `0 0 10px ${color}88, inset 0 0 0 1px rgba(255,255,255,0.28), inset 0 -2px 6px rgba(0,0,0,0.42)`
        : '0 0 6px rgba(190,170,136,0.3), inset 0 0 0 1px rgba(255,255,255,0.18), inset 0 -2px 5px rgba(0,0,0,0.35)';
      return `<span style="display:inline-flex;align-items:center;justify-content:center;width:${dotSize}px;height:${dotSize}px;border-radius:999px;background:${background};border:1px solid ${border};box-shadow:${glow};opacity:${state === 'alive' ? '1' : '0.92'}"></span>`;
    }).join('');
  }

  updateTeamScoreDisplay({
    allyScore = 0,
    enemyScore = 0,
    allyTotal = allyScore,
    enemyTotal = enemyScore,
    allyColor = '#00ffff',
    enemyColor = '#ff6600',
  } = {}) {
    if (!this._teamScoreBadge || !this._teamScoreLeftDots || !this._teamScoreRightDots || !this._teamScoreVersus) return;

    const safeAllyScore = Math.max(0, Math.round(allyScore));
    const safeEnemyScore = Math.max(0, Math.round(enemyScore));
    const safeAllyTotal = Math.max(safeAllyScore, Math.round(allyTotal));
    const safeEnemyTotal = Math.max(safeEnemyScore, Math.round(enemyTotal));

    const scoreKey = `${safeAllyScore}:${safeEnemyScore}:${safeAllyTotal}:${safeEnemyTotal}`;
    const previous = this._lastTeamScoreKey ?? scoreKey;
    this._lastTeamScoreKey = scoreKey;
    this._lastTeamScorePayload = { allyScore, enemyScore, allyTotal, enemyTotal, allyColor, enemyColor };

    // Rebuilding the dots is the expensive part; skip it when nothing visible changed.
    const drawKey = `${scoreKey}:${allyColor}:${enemyColor}:${this._teamDotSize}`;
    if (drawKey === this._teamScoreDrawKey) return;
    this._teamScoreDrawKey = drawKey;

    this._teamScoreLeftDots.innerHTML = this._buildTeamDotsMarkup(safeAllyTotal, safeAllyScore, allyColor, true);
    this._teamScoreRightDots.innerHTML = this._buildTeamDotsMarkup(safeEnemyTotal, safeEnemyScore, enemyColor, false);
    this._teamScoreVersus.textContent = `${safeAllyScore} - ${safeEnemyScore}`;
    this._teamScoreVersus.style.color = '#ffffff';
    this._teamScoreVersus.style.textShadow = `0 0 14px rgba(0,0,0,0.92), 0 0 14px ${allyColor}66, 0 0 14px ${enemyColor}66`;

    if (previous !== scoreKey) {
      this._teamScoreBadge.style.transform = 'translateX(-50%) scale(1.05)';
      setTimeout(() => {
        if (this._teamScoreBadge) this._teamScoreBadge.style.transform = 'translateX(-50%) scale(1)';
      }, 180);
    }
  }

  /**
   * `roundNumber`: the round being played. Past the last scripted round (endless rounds) every
   * slot stays gold and the label shows the real round ("Round 7"); when omitted, the last one
   * given is kept (the coin award refreshes the slots without it).
   */
  updateRoundProgress(completed = 0, total = 10, clearCounts = [], roundNumber = undefined) {
    this._ensureRoundSlots?.(total);
    if (!this._progressSlots?.length) return;
    const safeTotal = Math.max(1, Math.round(total) || 1);
    const completedClamped = THREE.MathUtils.clamp(Math.round(completed) || 0, 0, safeTotal);
    if (roundNumber !== undefined) this._roundNumber = Math.round(Number(roundNumber)) || 0;
    const endlessRound = this._roundNumber > safeTotal ? this._roundNumber : 0;

    // Game refreshes this every frame while paused; do the styling work only on change.
    let countsKey = '';
    for (let index = 0; index < this._progressSlots.length; index++) {
      countsKey += `${Math.max(0, Math.round(clearCounts?.[index] ?? 0))},`;
    }
    const progressKey = `${completedClamped}|${safeTotal}|${this._progressSlots.length}|${countsKey}|${endlessRound}`;
    if (progressKey === this._roundProgressKey) return;
    this._roundProgressKey = progressKey;

    const hasCurrentRound = completedClamped < safeTotal;
    const currentIndex = hasCurrentRound ? completedClamped : -1;
    let totalAttempts = 0;
    for (let index = 0; index < this._progressSlots.length; index++) {
      let count = Math.max(0, Math.round(clearCounts?.[index] ?? 0));
      const active = index < completedClamped && index < safeTotal;
      const current = index === currentIndex;
      totalAttempts += count;
      // active = completed round (golden filled); current = next round to play (bright border, empty)
      this._progressSlots[index].style.opacity = (active || current) ? '1' : '0.55';
      this._progressSlots[index].style.transform = (active || current) ? 'scale(1)' : 'scale(0.92)';
      this._progressSlots[index].style.borderColor = active
        ? 'rgba(255,233,136,0.96)'
        : current
          ? 'rgba(255,233,136,0.72)'
          : 'rgba(255,223,132,0.3)';
      this._progressSlots[index].style.background = active
        ? 'radial-gradient(circle at 32% 30%, #fff4b0, #ffd54a 42%, #b4780f 78%, #5b3605 100%)'
        : current
          ? 'radial-gradient(circle at 32% 30%, rgba(255,250,200,0.20) 0%, rgba(255,196,48,0.22) 36%, rgba(80,55,10,0.58) 68%, rgba(28,20,6,0.9) 100%)'
          : 'radial-gradient(circle at 32% 30%, rgba(255,255,255,0.1), rgba(98,78,24,0.28) 45%, rgba(32,24,8,0.8) 100%)';
      this._progressSlots[index].style.boxShadow = active
        ? '0 0 12px rgba(255,214,84,0.48), inset 0 0 0 1px rgba(255,255,255,0.22)'
        : current
          ? '0 0 10px rgba(255,214,84,0.32), inset 0 0 8px rgba(255,196,48,0.12), inset 0 0 0 1px rgba(255,255,255,0.14)'
          : 'inset 0 0 0 1px rgba(255,255,255,0.04)';
      const badge = this._progressCounts?.[index] ?? null;
      if (badge) {
        badge.style.display = (current || active || count > 0) ? 'flex' : 'none';
        badge.textContent = `${count}`;
        // dark digits on the gold fill, pale digits on the dark dots
        badge.style.color = active ? '#4a2a03' : '#ffe8a1';
        badge.style.textShadow = active ? 'none' : '0 1px 2px rgba(0,0,0,0.6)';
      }
    }
    if (this._roundLabelEl) {
      this._roundLabelEl.textContent = endlessRound > 0
        ? `Round ${endlessRound}`
        : `Round ${Math.min(completedClamped + 1, safeTotal)} / ${safeTotal}`;
    }
    if (this._totalAttemptsBadge) {
      this._totalAttemptsBadge.textContent = `Attempts: ${totalAttempts}`;
      const showTotal = totalAttempts > 0;
      if (this._totalAttemptsBadge.style) {
        const nextDisplay = showTotal ? 'block' : 'none';
        if (this._totalAttemptsBadge.style.display !== nextDisplay) {
          this._totalAttemptsBadge.style.display = nextDisplay;
          this._edgeInsetsDirty = true; // the chip grows / shrinks
        }
      }
    }
  }

  /**
   * Per-frame HUD work while a round (or the title-screen demo) is running.
   * `enemies` is the list of active enemy entities (anything with a `position`).
   */
  update(player, camera, cloud, wind = null, scoring = null, enemies = null) {
    if (!player) return;

    if (scoring) this._setScoreValue(scoring.score);
    this._updateEdgeIndicators(player, camera, cloud, enemies);

    // Flush all queued trail data to the canvas in one pass (zero DOM mutations).
    this._flushTrailCanvas(camera);
  }

  updateCloudDanger(level = 'SAFE', urgency = 0, gap = Infinity) {
    if (!this._cloudDangerBadge || !this._cloudDangerIcon || !this._cloudDangerGap) return;
    if (level === 'SAFE' || !Number.isFinite(gap) || this._attractMode === true) {
      this._cloudDangerBadge.style.display = 'none';
      return;
    }

    const palette = {
      CAUTION: { color: '#ffe39d', border: 'rgba(255,218,130,0.62)', glow: 'rgba(255,198,102,0.45)' },
      DANGER: { color: '#ffb272', border: 'rgba(255,153,93,0.68)', glow: 'rgba(255,126,92,0.5)' },
      CRITICAL: { color: '#ff7a90', border: 'rgba(255,112,143,0.76)', glow: 'rgba(255,94,128,0.56)' },
    };
    const style = palette[level] ?? palette.CAUTION;

    this._cloudDangerIcon.style.color = style.color;
    this._cloudDangerGap.textContent = `${Math.max(0, gap).toFixed(1)} m`;
    this._cloudDangerBadge.style.display = 'flex';
    this._cloudDangerBadge.style.borderColor = style.border;
    this._cloudDangerBadge.style.boxShadow = `0 8px 26px rgba(0,0,0,0.34), 0 0 20px ${style.glow}`;
    this._cloudDangerBadge.style.opacity = `${Math.min(1, 0.56 + urgency * 0.5)}`;
  }

  /**
   * Round clock badge: "m:ss" counting down, warning colour for the last seconds, then
   * "OVERTIME". Called every frame, but the DOM is only written when the shown text or
   * colour state changes (about once per second).
   */
  updateMatchTimer(remainingSec = 0, totalSec = 180, overtime = false) {
    if (!this._matchTimerBadge) return;
    const safeRemaining = Number.isFinite(remainingSec) ? Math.max(0, remainingSec) : 0;
    const wholeSeconds = Math.ceil(safeRemaining);
    let state = 'normal';
    let text;
    if (overtime) {
      state = 'overtime';
      text = 'OVERTIME';
    } else {
      if (wholeSeconds <= TIMER_WARNING_SEC) state = 'warning';
      text = `${Math.floor(wholeSeconds / 60)}:${`${wholeSeconds % 60}`.padStart(2, '0')}`;
    }

    const key = `${state}|${text}`;
    if (key === this._matchTimerKey) return;
    const previousState = this._matchTimerState;
    this._matchTimerKey = key;
    this._matchTimerState = state;

    const badge = this._matchTimerBadge;
    badge.textContent = text;
    if (state === previousState) return;
    if (state === 'overtime') {
      badge.style.color = '#ff9aa8';
      badge.style.borderColor = 'rgba(255,120,152,0.6)';
      badge.style.boxShadow = `${CHIP_SHADOW}, 0 0 18px rgba(255,110,152,0.45)`;
    } else if (state === 'warning') {
      badge.style.color = '#ffb272';
      badge.style.borderColor = 'rgba(255,153,93,0.68)';
      badge.style.boxShadow = `${CHIP_SHADOW}, 0 0 16px rgba(255,126,92,0.5)`;
    } else {
      badge.style.color = '#c8eeff';
      badge.style.borderColor = 'rgba(170,218,255,0.36)';
      badge.style.boxShadow = CHIP_SHADOW;
    }
    badge.classList?.toggle('fa-timer-warn', state !== 'normal');
  }

  hideCloudDanger() {
    if (!this._cloudDangerBadge) return;
    this._cloudDangerBadge.style.display = 'none';
  }

  showPushTrajectory(startWorld, endWorld, camera, { danger = false } = {}) {
    this.hidePushTrajectory();
  }

  hidePushTrajectory() {
    // Legacy push vector visualization intentionally disabled.
  }

  _resizeTrailCanvas() {
    if (!this._trailCanvas) return;
    const viewport = window.visualViewport;
    const w = Math.max(1, Math.round(viewport?.width ?? window.innerWidth ?? 1));
    const h = Math.max(1, Math.round(viewport?.height ?? window.innerHeight ?? 1));
    const width = Math.max(1, Math.round(w * TRAIL_CANVAS_PIXEL_RATIO));
    const height = Math.max(1, Math.round(h * TRAIL_CANVAS_PIXEL_RATIO));
    // Assigning width/height reallocates and clears the backing store, even with the same value.
    if (this._trailCanvas.width === width && this._trailCanvas.height === height) return;
    this._trailCanvas.width = width;
    this._trailCanvas.height = height;
    // The canvas is blank now: nothing is drawn, and the next frame with trails must redraw them.
    this._trailCanvasDirty = false;
    this._trailSignature = null;
  }

  _ensureKnockbackTrailPath() { /* no-op — canvas needs no per-entity DOM */ }

  _hexToRgb(color = '#ffffff', out = _colorScratch) {
    const normalized = `${color}`.replace('#', '').trim();
    const full = normalized.length === 3
      ? normalized.split('').map((part) => `${part}${part}`).join('')
      : normalized.padStart(6, '0').slice(-6);
    out.r = Number.parseInt(full.slice(0, 2), 16);
    out.g = Number.parseInt(full.slice(2, 4), 16);
    out.b = Number.parseInt(full.slice(4, 6), 16);
    return out;
  }

  _mixColor(colorA, colorB, t = 0.5, alpha = 1) {
    const a = this._hexToRgb(colorA, _colorScratchA);
    const b = this._hexToRgb(colorB, _colorScratchB);
    const clamped = THREE.MathUtils.clamp(t, 0, 1);
    const r = Math.round(a.r + (b.r - a.r) * clamped);
    const g = Math.round(a.g + (b.g - a.g) * clamped);
    const blue = Math.round(a.b + (b.b - a.b) * clamped);
    return `rgba(${r}, ${g}, ${blue}, ${alpha})`;
  }

  _applyTrailSegment() { /* no-op — canvas draws directly in _flushTrailCanvas */ }

  _compressTrailPoints(points = [], maxPoints = TRAIL_RENDER_SEGMENTS + 1) {
    if (!Array.isArray(points) || points.length <= maxPoints) return points;
    const sampled = [points[0]];
    const step = (points.length - 1) / (maxPoints - 1);
    for (let index = 1; index < maxPoints - 1; index++) {
      sampled.push(points[Math.round(step * index)]);
    }
    sampled.push(points[points.length - 1]);
    return sampled;
  }

  _projectTrailPoints(pointsWorld = [], camera) {
    if (!Array.isArray(pointsWorld) || pointsWorld.length === 0) return _trailProjected.slice(0, 0);
    if (!camera) return _trailProjected.slice(0, 0);
    let count = 0;
    const screenW = this._trailCanvas?.width ?? window.innerWidth;
    const screenH = this._trailCanvas?.height ?? window.innerHeight;
    for (const worldPoint of pointsWorld) {
      const v = this._tmpProjectedPoint.copy(worldPoint).project(camera);
      if (v.z > 1) continue; // behind camera
      const slot = _trailProjected[count] ?? { x: 0, y: 0 };
      slot.x = (v.x * 0.5 + 0.5) * screenW;
      slot.y = (-v.y * 0.5 + 0.5) * screenH;
      _trailProjected[count] = slot;
      count++;
      if (count >= _trailProjected.length) break;
    }
    return _trailProjected.slice(0, count);
  }

  _buildSmoothTrailPath(points = []) {
    if (!Array.isArray(points) || points.length < 2) return '';
    if (points.length === 2) {
      return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
    }

    let path = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 1; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) * 0.5;
      const midY = (points[i].y + points[i + 1].y) * 0.5;
      path += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
    }
    const lastControl = points[points.length - 2];
    const last = points[points.length - 1];
    path += ` Q ${lastControl.x.toFixed(1)} ${lastControl.y.toFixed(1)} ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
    return path;
  }

  upsertKnockbackTrail(entityId, pointsWorld = [], camera, options = {}) {
    // Store trail data — canvas flush happens once per frame in update().
    if (!this._trailDataMap || !camera) return;
    if (!Array.isArray(pointsWorld) || pointsWorld.length < 2) {
      this._trailDataMap.delete(String(entityId));
      return;
    }
    this._trailDataMap.set(String(entityId), { pointsWorld, options });
  }

  /**
   * Hash of everything a trail frame is drawn from: the camera matrices used for projection, the
   * canvas size and every trail's world points and style. Same hash = same pixels.
   */
  _computeTrailSignature(camera) {
    let hash = 2166136261;
    const view = camera.matrixWorldInverse.elements;
    const projection = camera.projectionMatrix.elements;
    for (let i = 0; i < 16; i++) {
      hash = _sigNumber(hash, view[i]);
      hash = _sigNumber(hash, projection[i]);
    }
    hash = _sigNumber(hash, this._trailCanvas.width);
    hash = _sigNumber(hash, this._trailCanvas.height);
    for (const data of this._trailDataMap.values()) {
      const { pointsWorld, options } = data;
      hash = _sigNumber(hash, pointsWorld.length);
      for (let i = 0; i < pointsWorld.length; i++) {
        const point = pointsWorld[i];
        hash = _sigNumber(hash, point.x);
        hash = _sigNumber(hash, point.y);
        hash = _sigNumber(hash, point.z);
      }
      hash = _sigText(hash, options.startColor);
      hash = _sigText(hash, options.midColor);
      hash = _sigText(hash, options.endColor);
      hash = _sigText(hash, options.color);
      hash = _sigNumber(hash, options.width ?? -1);
      hash = _sigNumber(hash, options.burst ?? -1);
      hash = _sigNumber(hash, options.opacity ?? -1);
    }
    return hash;
  }

  /**
   * Draw all active trails to the canvas in one pass. Called once per frame from update().
   * This replaces the SVG per-entity DOM approach with a single clearRect + canvas strokes.
   *
   * The canvas keeps its pixels between frames, so a frame whose inputs are identical to the last
   * drawn one is skipped, and the canvas is wiped exactly once when the last trail goes away.
   */
  _flushTrailCanvas(camera) {
    const ctx = this._trailCtx;
    const hasTrails = this._trailDataMap?.size > 0;

    if (!ctx || !camera || !hasTrails) {
      if (ctx && this._trailCanvasDirty) {
        ctx.clearRect(0, 0, this._trailCanvas.width, this._trailCanvas.height);
        this._trailCanvasDirty = false;
      }
      this._trailSignature = null;
      return;
    }

    const signature = this._computeTrailSignature(camera);
    if (signature === this._trailSignature) return; // nothing changed since the last draw
    this._trailSignature = signature;

    const cw = this._trailCanvas.width;
    const ch = this._trailCanvas.height;
    ctx.clearRect(0, 0, cw, ch);
    this._trailCanvasDirty = true;

    // ── Pass 1: knockback trails ──────────────────────────────────────────
    if (hasTrails) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (const data of this._trailDataMap.values()) {
        const { pointsWorld, options } = data;
        const projected = this._compressTrailPoints(this._projectTrailPoints(pointsWorld, camera));
        if (projected.length < 2) continue;

        const startColor = options.startColor ?? options.color ?? '#f4f6ff';
        const midColor   = options.midColor   ?? options.color ?? '#f4f6ff';
        const endColor   = options.endColor   ?? options.color ?? '#dff8ff';
        const baseWidth  = Number.isFinite(options.width) ? options.width : 3.5;
        const burst      = Number.isFinite(options.burst) ? options.burst : 1;
        const opacity    = THREE.MathUtils.clamp(options.opacity ?? 0.94, 0.05, 1);

        const segments = projected.length - 1;
        for (let i = 0; i < segments; i++) {
          const t = segments <= 1 ? 0 : i / (segments - 1);
          const taper      = Math.max(0.18, 0.7 + t * 2.0);
          const segOpacity = opacity * Math.max(0.03, t * 0.90 + 0.08);

          const ca = this._hexToRgb(t < 0.45 ? startColor : midColor, _colorScratchA);
          const cb = this._hexToRgb(t < 0.45 ? midColor   : endColor, _colorScratchB);
          const blend = t < 0.45 ? t / 0.45 : (t - 0.45) / 0.55;
          const r = Math.round(ca.r + (cb.r - ca.r) * blend);
          const g = Math.round(ca.g + (cb.g - ca.g) * blend);
          const b = Math.round(ca.b + (cb.b - ca.b) * blend);

          ctx.beginPath();
          ctx.strokeStyle = _toRgba(r, g, b, segOpacity);
          const startThinFactor = THREE.MathUtils.lerp(0.8, 1, t);
          ctx.lineWidth   = baseWidth * taper * burst * 1.5 * startThinFactor;
          ctx.moveTo(projected[i].x, projected[i].y);
          ctx.lineTo(projected[i + 1].x, projected[i + 1].y);
          ctx.stroke();
        }
      }

      ctx.restore();
    }
  }

  clearKnockbackTrail(entityId) {
    this._trailDataMap?.delete(String(entityId));
  }

  clearKnockbackTrails() {
    this._trailDataMap?.clear();
    const ctx = this._trailCtx;
    // Only wipe the canvas if something is actually on it.
    if (ctx && this._trailCanvasDirty) ctx.clearRect(0, 0, this._trailCanvas.width, this._trailCanvas.height);
    this._trailCanvasDirty = false;
    this._trailSignature = null;
  }

  showDamageNumber() { /* removed — damage numbers not used in this game mode */ }

  showScoreDelta() {}

  showKillFeed(killerName, victimName) {
    const el = document.createElement('div');
    el.className = 'kill-entry';
    el.innerHTML = [
      `<span class="kill-killer">${this._esc(killerName)}</span>`,
      '<span class="kill-arrow">-></span>',
      `<span class="kill-victim">${this._esc(victimName)}</span>`,
    ].join(' ');
    this._killFeed.appendChild(el);
    requestAnimationFrame(() => {
      el.classList.add('active');
    });
    setTimeout(() => el.remove(), 3500);
    // trim kill feed
    while (this._killFeed.children.length > 5) {
      this._killFeed.removeChild(this._killFeed.firstChild);
    }
  }

  /** Soft center-screen alert for notable arena events */
  showCaptureAlert(message, color = '#dbe9ff', variant = 'capture') {
    // Round-loss is rendered as a fullscreen round overlay in Game; drawing it
    // here duplicates messaging and can visually stack alerts.
    if (variant === 'round-loss') return;
    // The title-screen demo battle must not queue alerts that would pop up in the real round.
    if (this._attractMode === true) return;

    // A first-round hint is on screen: it has priority over commentary.
    if (variant === 'commentary' && this._hintShown) return;

    const highPriority = variant === 'round-win' || variant === 'round-loss' || variant === 'mastery';
    if (highPriority) {
      this._alertQueue.length = 0;
      if (this._activeAlert?.el?.isConnected) {
        this._activeAlert.el.remove();
      }
      this._activeAlert = null;
    }

    this._alertQueue.push({ message, color, variant });
    this._drainAlertQueue();
  }

  /** Drop every queued and visible alert (used when the player's round starts). */
  clearAlerts() {
    if (this._alertQueue) this._alertQueue.length = 0;
    if (this._activeAlert?.el?.isConnected) this._activeAlert.el.remove();
    this._activeAlert = null;
    if (this._captureAlertContainer) {
      while (this._captureAlertContainer.firstChild) {
        this._captureAlertContainer.removeChild(this._captureAlertContainer.firstChild);
      }
    }
    this._removeSlotAlerts();
  }

  /** Commentary alerts sitting in the hint slot (everything in it except the hint itself). */
  _removeSlotAlerts() {
    const slot = this._hintSlot;
    if (!slot) return;
    for (const child of [...slot.children]) {
      if (child !== this._hintEl) slot.removeChild(child);
    }
  }

  /**
   * First-round hint in the top-centre slot. Safe to call every frame with the same text. A
   * hint replaces any commentary on screen and keeps commentary away while it is up.
   */
  showHint(text) {
    const el = this._hintEl;
    if (!el || typeof text !== 'string' || text === '') return;
    if (this._hintHideTimer) {
      clearTimeout(this._hintHideTimer);
      this._hintHideTimer = null;
    }
    if (el.textContent !== text) el.textContent = text;
    if (this._hintShown) return;
    this._hintShown = true;
    this._alertQueue = this._alertQueue.filter((alert) => alert.variant !== 'commentary');
    if (this._activeAlert?.variant === 'commentary') {
      this._activeAlert.el?.remove?.();
      this._activeAlert = null;
    }
    this._removeSlotAlerts();
    el.style.opacity = '1';
    el.style.transition = 'none';
    el.style.display = 'block';
    el.style.animation = 'faHintIn 220ms ease-out';
  }

  /** Takes the hint away (a short fade). */
  hideHint() {
    const el = this._hintEl;
    if (!el || !this._hintShown) return;
    this._hintShown = false;
    el.style.animation = 'none';
    el.style.transition = 'opacity 200ms ease';
    el.style.opacity = '0';
    this._hintHideTimer = setTimeout(() => {
      this._hintHideTimer = null;
      if (!this._hintShown) el.style.display = 'none';
    }, 220);
  }

  get hintVisible() { return this._hintShown === true; }

  _drainAlertQueue() {
    if (this._activeAlert || this._alertQueue.length === 0) return;

    const { message, color, variant } = this._alertQueue.shift();
    const el = document.createElement('div');
    const glowColor = `${color}55`;
    const capturePopupBackground = 'rgba(8, 14, 24, 0.10)';
    const capturePopupBorder = '1px solid rgba(189, 220, 244, 0.18)';
    const presets = {
      capture: {
        fontSize: '30px',
        fontWeight: '900',
        letterSpacing: '0.5px',
        padding: '14px 22px',
        radius: '22px',
        background: capturePopupBackground,
        border: capturePopupBorder,
        shadow: `0 0 22px ${glowColor}, 0 12px 30px rgba(0,0,0,0.24)`,
        duration: 2400,
      },
      commentary: {
        fontSize: '24px',
        fontWeight: '850',
        letterSpacing: '0.35px',
        padding: '12px 18px',
        radius: '18px',
        background: 'transparent',
        border: 'none',
        shadow: `0 0 18px ${glowColor}, 0 8px 24px rgba(0,0,0,0.22)`,
        duration: 2200,
      },
      'round-win': {
        fontSize: '42px',
        fontWeight: '950',
        letterSpacing: '1.1px',
        padding: '16px 24px',
        radius: '24px',
        background: 'transparent',
        border: 'none',
        shadow: '0 0 30px rgba(255,220,112,0.48), 0 16px 40px rgba(0,0,0,0.28)',
        duration: 2600,
      },
      'round-up': {
        fontSize: '28px',
        fontWeight: '900',
        letterSpacing: '0.8px',
        padding: '14px 20px',
        radius: '20px',
        background: 'transparent',
        border: 'none',
        shadow: '0 0 24px rgba(255,201,94,0.42), 0 14px 32px rgba(0,0,0,0.25)',
        duration: 2400,
      },
      'round-loss': {
        fontSize: '26px',
        fontWeight: '900',
        letterSpacing: '0.7px',
        padding: '14px 20px',
        radius: '20px',
        background: 'transparent',
        border: 'none',
        shadow: '0 0 22px rgba(255,110,140,0.34), 0 12px 30px rgba(0,0,0,0.24)',
        duration: 2400,
      },
      mastery: {
        fontSize: '32px',
        fontWeight: '950',
        letterSpacing: '0.95px',
        padding: '16px 24px',
        radius: '24px',
        background: 'transparent',
        border: 'none',
        shadow: '0 0 28px rgba(255,214,106,0.52), 0 16px 38px rgba(0,0,0,0.3)',
        duration: 3400,
      },
    };
    const style = presets[variant] ?? presets.capture;
    el.style.cssText = [
      `color:${color}`,
      `font-size:${style.fontSize}`,
      `font-weight:${style.fontWeight}`,
      `text-shadow:0 0 16px ${glowColor},0 3px 10px rgba(0,0,0,0.72)`,
      `letter-spacing:${style.letterSpacing}`,
      'white-space:nowrap',
      `padding:${style.padding}`,
      `border-radius:${style.radius}`,
      `background:${style.background}`,
      `border:${style.border}`,
      `box-shadow:${style.shadow}`,
      'will-change:transform,opacity',
      'animation:capturePop 2s ease-out forwards',
      'transform-origin:center',
    ].join(';');
    el.textContent = message;
    if (variant === 'commentary' && this._hintSlot) {
      // Commentary sits in the top-centre slot, clear of the player's fairy; long lines wrap.
      // Same chip as the hints: the pale text has to read on the bright sky and ceiling up here.
      el.style.whiteSpace = 'normal';
      el.style.textWrap = 'balance';
      el.style.background = CHIP_BACKGROUND;
      el.style.border = '1px solid rgba(143,223,255,0.4)';
      el.style.borderRadius = '16px';
      el.style.padding = '7px 16px 8px';
      el.style.boxShadow = CHIP_SHADOW;
      el.style.animation = 'faSlotPop 2s ease-out forwards';
      el.style.fontSize = `${Math.round(parseFloat(style.fontSize) * (this._hintSlotFontScale ?? 1))}px`;
      this._hintSlot.appendChild(el);
    } else {
      this._captureAlertContainer.appendChild(el);
    }
    this._activeAlert = { el, variant };
    setTimeout(() => {
      el.remove();
      if (this._activeAlert?.el === el) {
        this._activeAlert = null;
      }
      this._drainAlertQueue();
    }, style.duration);
  }

  playCoinAward(slotIndex, total = 10, reachedMastery = false, clearCounts = []) {
    this._ensureRoundSlots?.(total);
    const safeSlotIndex = THREE.MathUtils.clamp(
      Math.round(slotIndex ?? 0),
      0,
      Math.max(0, (this._progressSlots?.length ?? 1) - 1),
    );
    const targetSlot = this._progressSlots?.[safeSlotIndex] ?? null;
    if (!targetSlot) {
      this.updateRoundProgress(safeSlotIndex + 1, total, clearCounts);
      return;
    }

    const coin = document.createElement('div');
    const startSize = 88;
    const endSize = 28;
    const startLeft = window.innerWidth * 0.5 - startSize * 0.5;
    const startTop = window.innerHeight * 0.5 - startSize * 0.5;
    coin.style.cssText = [
      'position:fixed',
      `left:${startLeft}px`,
      `top:${startTop}px`,
      `width:${startSize}px`,
      `height:${startSize}px`,
      'border-radius:999px',
      'transform:scale(0.72)',
      'background:radial-gradient(circle at 30% 28%, #fff6be 0%, #ffe482 16%, #ffc93c 44%, #c38212 76%, #6c3e05 100%)',
      'border:2px solid rgba(255,241,173,0.88)',
      'box-shadow:0 0 42px rgba(255,215,96,0.72), inset 0 0 0 3px rgba(255,255,255,0.22)',
      'z-index:10020',
      'pointer-events:none',
      'transition:left 900ms cubic-bezier(0.2, 0.8, 0.2, 1), top 900ms cubic-bezier(0.2, 0.8, 0.2, 1), width 900ms cubic-bezier(0.2, 0.8, 0.2, 1), height 900ms cubic-bezier(0.2, 0.8, 0.2, 1), transform 900ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 900ms ease',
    ].join(';');
    coin.innerHTML = '<div style="position:absolute;inset:10px;border-radius:999px;border:2px solid rgba(140,82,6,0.3)"></div><div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(110,58,0,0.92);font:900 30px/1 system-ui,sans-serif">WIN</div>';
    document.body.appendChild(coin);

    this._spawnRoundConfetti();

    requestAnimationFrame(() => {
      coin.style.transform = 'scale(1.04)';
    });

    setTimeout(() => {
      const targetRect = targetSlot.getBoundingClientRect();
      const targetLeft = targetRect.left + targetRect.width * 0.5 - endSize * 0.5;
      const targetTop = targetRect.top + targetRect.height * 0.5 - endSize * 0.5;
      coin.style.opacity = '0.92';
      coin.style.left = `${targetLeft}px`;
      coin.style.top = `${targetTop}px`;
      coin.style.width = `${endSize}px`;
      coin.style.height = `${endSize}px`;
      coin.style.transform = 'scale(0.34)';
    }, 820);

    setTimeout(() => {
      coin.remove();
      this.updateRoundProgress(safeSlotIndex + 1, total, clearCounts);
      targetSlot.style.transform = 'scale(1.18)';
      setTimeout(() => {
        targetSlot.style.transform = 'scale(1)';
      }, 180);
      if (reachedMastery) {
        this._spawnMasteryConfetti();
      }
    }, 1740);
  }

  /** Spawn a smaller confetti burst for each individual round win. */
  _spawnRoundConfetti() {
    for (let index = 0; index < 22; index++) {
      const piece = document.createElement('div');
      const hue = [45, 32, 340, 190, 60][index % 5];
      const startX = 30 + Math.random() * 40; // concentrate around center
      piece.style.cssText = [
        'position:fixed',
        `left:${startX}%`,
        'top:-14px',
        `width:${6 + Math.random() * 7}px`,
        `height:${8 + Math.random() * 10}px`,
        `background:hsl(${hue} 96% 62%)`,
        'border-radius:3px',
        'z-index:10021',
        'pointer-events:none',
        `transform:rotate(${Math.random() * 140}deg)`,
        'transition:transform 1400ms cubic-bezier(0.2, 0.8, 0.2, 1), top 1400ms linear, opacity 1200ms ease',
      ].join(';');
      document.body.appendChild(piece);
      requestAnimationFrame(() => {
        piece.style.top = `${40 + Math.random() * 40}%`;
        piece.style.opacity = '0';
        piece.style.transform = `translateX(${(Math.random() - 0.5) * 120}px) rotate(${360 + Math.random() * 360}deg)`;
      });
      setTimeout(() => piece.remove(), 1500);
    }
  }

  /** Spawn celebratory confetti when mastery is reached (the text is now in the round overlay). */
  _spawnMasteryConfetti() {
    for (let index = 0; index < 42; index++) {
      const piece = document.createElement('div');
      const hue = [45, 32, 340, 190][index % 4];
      piece.style.cssText = [
        'position:fixed',
        `left:${Math.random() * 100}%`,
        'top:-18px',
        `width:${8 + Math.random() * 8}px`,
        `height:${10 + Math.random() * 12}px`,
        `background:hsl(${hue} 94% 64%)`,
        'border-radius:3px',
        'z-index:149',
        'pointer-events:none',
        `transform:rotate(${Math.random() * 160}deg)`,
        'transition:transform 1800ms cubic-bezier(0.2, 0.8, 0.2, 1), top 1800ms linear, opacity 1800ms ease',
      ].join(';');
      document.body.appendChild(piece);
      requestAnimationFrame(() => {
        piece.style.top = `${55 + Math.random() * 45}%`;
        piece.style.opacity = '0';
        piece.style.transform = `translateX(${(Math.random() - 0.5) * 160}px) rotate(${540 + Math.random() * 420}deg)`;
      });
      setTimeout(() => piece.remove(), 1900);
    }
  }

  /** @deprecated Use _spawnMasteryConfetti – kept for backward compat */
  showMasteryCelebration() {
    this._spawnMasteryConfetti();
  }

  showPointerLockHint(message = 'Click to continue flying') {
    if (!this._pointerLockHint) return;
    this._pointerLockHint.textContent = message;
    this._pointerLockHint.style.opacity = '1';
  }

  hidePointerLockHint() {
    if (!this._pointerLockHint) return;
    this._pointerLockHint.style.opacity = '0';
  }

  /** Running score shown in the top-left chip. Safe to call as often as you like. */
  updateObjectiveScore(score = 0) {
    this._setScoreValue(score);
  }

  _setScoreValue(score) {
    if (!this._scoreValueEl) return;
    const rounded = Math.round(Number.isFinite(score) ? score : 0);
    if (rounded === this._scoreShown) return;
    this._scoreShown = rounded;
    this._scoreValueEl.textContent = `${rounded}`;
  }

  /**
   * Float a "+N" (or "-N") popup near the target the points came from; falls back to the
   * crosshair when the target is off screen. Rapid hits merge into one popup and gains
   * within ~1.5 s show a combo label (display only).
   */
  showScorePopup(points, worldPos = null) {
    if (!this._scorePopups || !this._popupLayer || this._attractMode === true) return;
    const anchor = this._getPopupAnchor(worldPos);
    const result = this._scorePopups.push(points, performance.now(), anchor.x, anchor.y);
    if (!result) return;
    this._renderScorePopup(result.entry);
    if (result.entry.positive) this._bumpScoreChip();
  }

  _getPopupAnchor(worldPos) {
    const w = this._viewW;
    const h = this._viewH;
    let x = w * 0.5 + this._crosshairOffsetX;
    let y = h * 0.5 + this._crosshairOffsetY;
    const camera = this._renderer?.camera;
    if (worldPos && camera) {
      camera.updateMatrixWorld();
      const state = getViewState(worldPos, camera, this._scratchState);
      if (isInsideScreen(state, 0.94)) {
        x = (state.ndcX * 0.5 + 0.5) * w;
        y = (-state.ndcY * 0.5 + 0.5) * h;
      }
    }
    // a little above the target, and clear of the top widgets and the bottom edge
    if (this._edgeInsetsDirty && this._teamScoreBadge?.getBoundingClientRect) this._refreshEdgeInsets();
    const topLimit = Math.max(this._edgeInsets?.top ?? 0, this._topClusterRect?.bottom ?? 0) + 28;
    return {
      x: Math.min(w - 60, Math.max(60, x)),
      y: Math.min(h - 90, Math.max(topLimit, y - 30)),
    };
  }

  _renderScorePopup(entry) {
    const slot = this._popupPool?.[entry.slot];
    if (!slot) return;
    const comboLabel = entry.positive ? formatComboLabel(entry.combo) : '';
    slot.pts.textContent = formatPopupPoints(entry.points);
    slot.pts.style.color = entry.positive ? '#fff3c9' : '#ffb0bb';
    slot.combo.textContent = comboLabel;
    slot.combo.style.display = comboLabel ? 'inline' : 'none';
    slot.inner.style.fontSize = `${this._popupFontSize ?? 26}px`;
    slot.root.style.display = 'block';
    slot.root.style.transform = `translate(${Math.round(entry.x + entry.jitterX)}px, ${Math.round(entry.y)}px) translate(-50%, -50%)`;

    slot.anim?.cancel?.();
    if (slot.hideTimer) clearTimeout(slot.hideTimer);
    if (typeof slot.inner.animate === 'function') {
      slot.anim = slot.inner.animate([
        { transform: 'translateY(8px) scale(0.6)', opacity: 0 },
        { transform: 'translateY(-4px) scale(1.18)', opacity: 1, offset: 0.14 },
        { transform: 'translateY(-14px) scale(1)', opacity: 1, offset: 0.55 },
        { transform: 'translateY(-54px) scale(1)', opacity: 0 },
      ], { duration: this._scorePopups.lifetimeMs, easing: 'ease-out', fill: 'forwards' });
    } else {
      slot.anim = null;
      slot.inner.style.opacity = '1';
      slot.hideTimer = setTimeout(() => { slot.inner.style.opacity = '0'; }, this._scorePopups.lifetimeMs);
    }
  }

  _bumpScoreChip() {
    this._scoreValueEl?.animate?.(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.24)' }, { transform: 'scale(1)' }],
      { duration: 240, easing: 'ease-out' },
    );
  }

  _clearScorePopups() {
    this._scorePopups?.clear();
    for (const slot of this._popupPool ?? []) {
      slot.anim?.cancel?.();
      slot.anim = null;
      if (slot.hideTimer) clearTimeout(slot.hideTimer);
      slot.hideTimer = null;
      slot.inner.style.opacity = '0';
      slot.root.style.display = 'none';
    }
  }

  /** Lives row (player-team coloured bubbles); hidden until this is called once. */
  setLives(current = 0, max = 0) {
    const safeMax = Math.max(0, Math.round(Number.isFinite(max) ? max : 0));
    const safeCurrent = THREE.MathUtils.clamp(Math.round(Number.isFinite(current) ? current : 0), 0, safeMax);
    this._livesState = { current: safeCurrent, max: safeMax };
    this._renderLives();
  }

  /** Short bump with a warm glow on the lives row, after a life was lost. */
  pulseLives() {
    const row = this._livesRow;
    if (!row || typeof row.animate !== 'function') return;
    if (row.style) row.style.transformOrigin = 'left center';
    this._livesPulse?.cancel?.();
    this._livesPulse = row.animate([
      { transform: 'scale(1)', boxShadow: CHIP_SHADOW, borderColor: 'rgba(143,223,255,0.28)' },
      { transform: 'scale(1.32)', boxShadow: '0 0 18px rgba(255,175,192,0.75), 0 8px 22px rgba(0,0,0,0.30)', borderColor: 'rgba(255,175,192,0.9)', offset: 0.22 },
      { transform: 'scale(1)', boxShadow: CHIP_SHADOW, borderColor: 'rgba(143,223,255,0.28)' },
    ], { duration: 520, iterations: 2, easing: 'ease-out' });
  }

  _renderLives() {
    if (!this._livesRow || !this._livesState) return;
    const { current, max } = this._livesState;
    const key = `${current}/${max}/${this._allyColor}/${this._livesDotSize}`;
    if (key === this._livesKey) return;
    this._livesKey = key;
    const visible = max > 0;
    if (visible) {
      this._livesRow.innerHTML = this._buildTeamDotsMarkup(max, current, this._allyColor, false, this._livesDotSize);
    }
    const nextDisplay = visible ? 'flex' : 'none';
    if (this._livesRow.style.display !== nextDisplay) {
      this._livesRow.style.display = nextDisplay;
      this._edgeInsetsDirty = true;
      this._layoutBoostChip();
    }
  }

  setCrosshairTargeting(active = false) {
    if (!this._crosshair?.classList) return;
    this._crosshair.classList.toggle('targeting', active === true);
  }

  /** Shift the crosshair from the screen centre by whole pixels (0, 0 puts it back). */
  setCrosshairOffset(dx = 0, dy = 0) {
    if (!this._crosshair?.style) return;
    const x = Math.round(Number.isFinite(dx) ? dx : 0);
    const y = Math.round(Number.isFinite(dy) ? dy : 0);
    if (x === this._crosshairOffsetX && y === this._crosshairOffsetY) return;
    this._crosshairOffsetX = x;
    this._crosshairOffsetY = y;
    this._crosshair.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
  }

  setCrosshairVisible(active = true) {
    if (!this._crosshair?.style) return;
    const visible = active === true;
    this._crosshair.style.display = visible ? 'block' : 'none';
    if (!visible && this._crosshair?.classList) {
      this._crosshair.classList.remove('targeting', 'firing');
    }
  }

  pulseCrosshairFire(durationMs = 120) {
    if (!this._crosshair?.classList) return;
    this._crosshair.classList.add('firing');
    if (this._crosshairFireTimeout) clearTimeout(this._crosshairFireTimeout);
    this._crosshairFireTimeout = setTimeout(() => {
      this._crosshair?.classList?.remove('firing');
      this._crosshairFireTimeout = null;
    }, Math.max(60, durationMs));
  }

  _esc(str) {
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  setPauseMode(active = false) {
    if (!this._roundProgress || !this._teamScoreBadge) return;
    const next = active === true;
    if (this._pauseModeActive === next) return;
    this._pauseModeActive = next;
    if (this._captureAlertContainer) {
      this._captureAlertContainer.style.display = this._pauseModeActive ? 'none' : 'flex';
    }
    if (this._hintSlot) this._hintSlot.style.display = this._pauseModeActive ? 'none' : 'flex';
    if (this._masteryOverlay) {
      this._masteryOverlay.style.visibility = this._pauseModeActive ? 'hidden' : 'visible';
    }
    this._refreshInfoPanelLayers();
    this._applyOverlayLayerVisibility();
    if (this._pauseModeActive) {
      this.hidePointerLockHint();
    }
  }

  setInfoPanelFocusMode(active = false) {
    if (!this._roundProgress || !this._teamScoreBadge) return;
    const next = active === true;
    if (this._infoPanelFocusMode === next) return;
    this._infoPanelFocusMode = next;
    this._refreshInfoPanelLayers();
  }

  /** Widgets that sit on document.body (not inside #hud): round chip, team widget, score, lives, boost. */
  _getInfoPanels() {
    return [this._roundProgress, this._teamScoreBadge, this._scoreChip, this._livesRow, this._boostChip];
  }

  /** The active round boost: chip markup (icon + name), '' / null hides the chip. */
  setBoostChip(html = '') {
    const next = typeof html === 'string' ? html : '';
    if (!this._boostChip || next === this._boostChipHtml) return;
    this._boostChipHtml = next;
    this._boostChip.innerHTML = next;
    this._boostChip.style.display = next ? 'flex' : 'none';
    this._layoutBoostChip();
  }

  /** Under the lives row (or the score chip while the lives are hidden), left-aligned with both. */
  _layoutBoostChip(margin = this._boostChipMargin ?? 16) {
    if (!this._boostChip) return;
    this._boostChipMargin = margin;
    if (this._boostChipFontSize) this._boostChip.style.fontSize = `${this._boostChipFontSize}px`;
    if (!this._boostChipHtml) return;
    const above = this._livesRow?.style?.display === 'flex' ? this._livesRow : this._scoreChip;
    const rect = above?.getBoundingClientRect?.();
    const top = rect && rect.height > 0 ? Math.round(rect.bottom + 6) : margin + 70;
    this._boostChip.style.left = `${margin}px`;
    this._boostChip.style.top = `${top}px`;
  }

  _refreshInfoPanelLayers() {
    if (!this._roundProgress || !this._teamScoreBadge) return;

    this._hud.style.opacity = '1';
    const panels = this._getInfoPanels();
    for (const panel of panels) {
      if (panel) panel.style.opacity = this._pauseModeActive ? '0' : '1';
    }
    if (this._pauseModeActive) return;

    // While the respawn overlay is up the info panels are lifted above it.
    const focus = this._infoPanelFocusMode;
    this._roundProgress.style.zIndex = focus ? '10011' : '133';
    this._teamScoreBadge.style.zIndex = focus ? '10012' : '132';
    if (this._scoreChip) this._scoreChip.style.zIndex = focus ? '10012' : '132';
    if (this._livesRow) this._livesRow.style.zIndex = focus ? '10012' : '132';
  }

  /**
   * The title screen shows a demo battle: hide the gameplay widgets and alerts there, and
   * start fresh (no demo alerts, popups or hint timer) when the real round begins.
   */
  setAttractMode(active = false) {
    const next = active === true;
    if (this._attractMode === next) return;
    this._attractMode = next;

    for (const panel of this._getInfoPanels()) {
      if (panel) panel.style.visibility = next ? 'hidden' : 'visible';
    }
    if (this._captureAlertContainer) {
      this._captureAlertContainer.style.visibility = next ? 'hidden' : 'visible';
    }
    if (this._hintSlot) this._hintSlot.style.visibility = next ? 'hidden' : 'visible';
    // The title screen explains the controls in its cards; the corner hint (pause / brake keys)
    // belongs to the round and would sit on top of the cards on small screens.
    if (this._menuHint) this._menuHint.style.visibility = next ? 'hidden' : 'visible';
    if (next) this.hideCloudDanger();
    this._applyOverlayLayerVisibility();
    this.clearAlerts();
    this._clearScorePopups();

    if (next) {
      this._resetMenuHint();
    } else {
      this._scheduleMenuHintFade();
    }
  }

  /** Kept under its old name: Game passes `startFlow.shouldSpectate()` here every frame. */
  setIntroHintsVisible(active = false) {
    this.setAttractMode(active);
  }

  _applyOverlayLayerVisibility() {
    const hidden = this._attractMode === true || this._pauseModeActive === true;
    const visibility = hidden ? 'hidden' : 'visible';
    if (this._edgeLayer) this._edgeLayer.style.visibility = visibility;
    if (this._popupLayer) this._popupLayer.style.visibility = visibility;
  }

  /** Text of the corner controls hint (#menu-hint), set by Game for the input mode. */
  setMenuHintText(text) {
    if (!this._menuHint || typeof text !== 'string') return;
    if (this._menuHint.textContent !== text) this._menuHint.textContent = text;
  }

  _resetMenuHint() {
    if (this._menuHintTimer) clearTimeout(this._menuHintTimer);
    this._menuHintTimer = null;
    if (!this._menuHint) return;
    this._menuHint.style.transition = 'none';
    this._menuHint.style.opacity = '1';
  }

  /** The "Menu: right click / space" hint stays for a few seconds, then fades away. */
  _scheduleMenuHintFade() {
    if (this._menuHintTimer) clearTimeout(this._menuHintTimer);
    this._menuHintTimer = null;
    if (!this._menuHint) return;
    this._menuHint.style.transition = 'opacity 700ms ease';
    this._menuHint.style.opacity = '1';
    this._menuHintTimer = setTimeout(() => {
      this._menuHintTimer = null;
      if (this._menuHint) this._menuHint.style.opacity = '0';
    }, MENU_HINT_FADE_DELAY_MS);
  }

  hide() {
    this._hud.style.opacity = '0';
    this.hideCloudDanger();
    this.clearKnockbackTrails();
  }
  show() { this._hud.style.opacity = '1'; }

  // ---------------------------------------------------------------------------
  // Edge indicators: arrows at the screen edge that point at the nearest enemy (only
  // when none is in frame) and at the cloud (whenever it is out of frame).
  // ---------------------------------------------------------------------------

  _createEdgeIndicators() {
    this._edgeLayer = document.createElement('div');
    this._edgeLayer.style.cssText = 'position:fixed;inset:0;z-index:131;pointer-events:none;overflow:hidden';
    this._enemyMarker = this._createEdgeMarker('#ff7a2b', 'rgba(72,24,0,0.92)', 'rgba(255,122,43,0.55)', false);
    this._cloudMarker = this._createEdgeMarker('#f6faff', 'rgba(10,18,32,0.9)', 'rgba(220,236,255,0.5)', true);
    this._edgeLayer.appendChild(this._enemyMarker.root);
    this._edgeLayer.appendChild(this._cloudMarker.root);
    this._hud.appendChild(this._edgeLayer);

    this._edgeViewport = { width: this._viewW, height: this._viewH };
    this._edgeInsets = computeEdgeInsets(this._edgeViewport, {});
    this._edgeBounds = { left: 0, right: 0, top: 0, bottom: 0, cx: 0, cy: 0 };
    this._topClusterRect = { left: 0, right: 0, top: 0, bottom: 0 };
    this._cloudBadgeRect = { left: 0, right: 0, top: 0, bottom: 0 };
    this._avoidRects = [this._topClusterRect, null];
    this._enemyPlaced = { x: 0, y: 0, angle: 0 };
    this._cloudPlaced = { x: 0, y: 0, angle: 0 };
    this._edgeInsetsDirty = true;
    this._applyEdgeMarkerSize();
    this._applyOverlayLayerVisibility();
  }

  _createEdgeMarker(fill, stroke, glow, withLabel) {
    const root = document.createElement('div');
    root.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;opacity:0;transition:opacity 140ms ease;will-change:transform,opacity';
    const arrow = document.createElement('div');
    arrow.style.cssText = 'position:absolute;will-change:transform';
    const glyph = document.createElement('div');
    glyph.style.cssText = `width:100%;height:100%;filter:drop-shadow(0 0 5px ${glow}) drop-shadow(0 2px 3px rgba(0,0,0,0.5))`;
    glyph.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" style="display:block;overflow:visible"><path d="M12 3.5 L20.5 20 L3.5 20 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round"/></svg>`;
    arrow.appendChild(glyph);
    root.appendChild(arrow);

    let label = null;
    if (withLabel) {
      label = document.createElement('div');
      label.style.cssText = [
        'position:absolute',
        'left:0',
        'top:0',
        'padding:3px 8px',
        'border-radius:999px',
        `background:${CHIP_BACKGROUND}`,
        `border:1px solid ${glow}`,
        `color:${fill}`,
        `font:900 11px/1 ${HUD_FONT}`,
        'letter-spacing:0.9px',
        'text-transform:uppercase',
        'white-space:nowrap',
        'font-variant-numeric:tabular-nums',
        'will-change:transform',
      ].join(';');
      root.appendChild(label);
    }
    return {
      root, arrow, glyph, label, visible: false, x: NaN, y: NaN, deg: NaN, pulse: false,
      labelText: '', labelShown: null, lx: NaN, ly: NaN,
    };
  }

  _applyEdgeMarkerSize() {
    const size = this._edgeMarkerSize ?? EDGE_MARKER_SIZE;
    for (const marker of [this._enemyMarker, this._cloudMarker]) {
      if (!marker) continue;
      marker.arrow.style.width = `${size}px`;
      marker.arrow.style.height = `${size}px`;
      marker.arrow.style.left = `${-size / 2}px`;
      marker.arrow.style.top = `${-size / 2}px`;
      if (marker.label) marker.label.style.fontSize = size <= 24 ? '10px' : size >= 32 ? '13px' : '11px';
      marker.lx = NaN;
    }
  }

  /** Re-measure the widgets the arrow ring has to stay clear of (layout read; rare). */
  _refreshEdgeInsets() {
    this._edgeInsetsDirty = false;
    const width = this._viewW;
    const height = this._viewH;
    const half = (this._edgeMarkerSize ?? EDGE_MARKER_SIZE) / 2;

    let cornersBottom = 0;
    for (const el of [this._scoreChip, this._roundProgress, this._livesRow]) {
      if (!el || el.style.display === 'none') continue;
      cornersBottom = Math.max(cornersBottom, el.getBoundingClientRect().bottom);
    }
    const teamRect = this._teamScoreBadge.getBoundingClientRect();

    this._edgeViewport.width = width;
    this._edgeViewport.height = height;
    this._edgeInsets = computeEdgeInsets(this._edgeViewport, { topReserve: cornersBottom + half + 8 });

    const cluster = this._topClusterRect;
    cluster.left = teamRect.left - 10;
    cluster.right = teamRect.right + 10;
    cluster.top = 0;
    cluster.bottom = teamRect.bottom + 6;
    const badge = this._cloudBadgeRect;
    badge.left = width * 0.5 - 76;
    badge.right = width * 0.5 + 76;
    badge.top = cluster.bottom;
    badge.bottom = cluster.bottom + 38;
  }

  _hideEdgeMarker(marker) {
    if (!marker || !marker.visible) return;
    marker.visible = false;
    marker.root.style.opacity = '0';
    if (marker.pulse) {
      marker.pulse = false;
      marker.glyph.classList.remove('fa-edge-pulse');
    }
  }

  _showEdgeMarker(marker, placed, labelText = '', pulse = false) {
    const px = Math.round(placed.x);
    const py = Math.round(placed.y);
    if (!marker.visible) {
      marker.visible = true;
      marker.root.style.opacity = '1';
    }
    if (px !== marker.x || py !== marker.y) {
      marker.x = px;
      marker.y = py;
      marker.root.style.transform = `translate3d(${px}px,${py}px,0)`;
    }
    const deg = Math.round(placed.angle * (180 / Math.PI));
    if (deg !== marker.deg) {
      marker.deg = deg;
      marker.arrow.style.transform = `rotate(${deg}deg)`;
    }
    if (pulse !== marker.pulse) {
      marker.pulse = pulse;
      marker.glyph.classList.toggle('fa-edge-pulse', pulse);
    }
    if (marker.label) {
      if (labelText !== marker.labelText) {
        marker.labelText = labelText;
        marker.label.textContent = labelText;
      }
      // keep the label on the inner side of the arrow, clear of the screen edge
      const size = this._edgeMarkerSize ?? EDGE_MARKER_SIZE;
      const ux = Math.sin(placed.angle);
      const uy = -Math.cos(placed.angle);
      const labelHalfW = labelText.length * 3.9 + 9;
      const labelHalfH = 9;
      const reach = size * 0.5 + 8;
      const lx = Math.round(-ux * (reach + Math.abs(ux) * labelHalfW));
      const ly = Math.round(-uy * (reach + Math.abs(uy) * labelHalfH));
      if (lx !== marker.lx || ly !== marker.ly || labelText !== marker.labelShown) {
        marker.lx = lx;
        marker.ly = ly;
        marker.labelShown = labelText;
        marker.label.style.transform = `translate(-50%,-50%) translate(${lx}px,${ly}px)`;
      }
    }
  }

  _updateEdgeIndicators(player, camera, cloud, enemies) {
    if (!this._edgeLayer || !this._enemyMarker) return;
    const active = this._attractMode !== true
      && this._pauseModeActive !== true
      && !!camera
      && player.isDead !== true;
    if (!active) {
      this._hideEdgeMarker(this._enemyMarker);
      this._hideEdgeMarker(this._cloudMarker);
      return;
    }

    camera.updateMatrixWorld();
    if (this._edgeInsetsDirty) this._refreshEdgeInsets();
    const state = this._scratchState;

    // Enemy arrow: only when no enemy is in frame. Hysteresis keeps it from flickering
    // when an enemy hovers on the border of the frame.
    let nearest = null;
    let nearestSq = Infinity;
    let nearDirX = 0;
    let nearDirY = 0;
    let anyInFrame = false;
    const enemyLimit = this._enemyMarker.visible
      ? ENEMY_IN_FRAME_MARGIN - 0.06
      : Math.min(1, ENEMY_IN_FRAME_MARGIN + 0.05);
    if (enemies) {
      for (let i = 0; i < enemies.length; i++) {
        const enemy = enemies[i];
        if (!enemy?.position) continue;
        getViewState(enemy.position, camera, state);
        if (isInsideScreen(state, enemyLimit)) {
          anyInFrame = true;
          break;
        }
        const distSq = enemy.position.distanceToSquared(player.position);
        if (distSq < nearestSq) {
          nearestSq = distSq;
          nearest = enemy;
          nearDirX = state.dirX;
          nearDirY = state.dirY;
        }
      }
    }
    const showEnemy = !anyInFrame && nearest !== null;

    // Cloud arrow: whenever the cloud head is out of frame.
    let showCloud = false;
    let cloudGap = 0;
    let cloudDirX = 0;
    let cloudDirY = 0;
    if (cloud?.position && (typeof cloud.isActive !== 'function' || cloud.isActive())) {
      getViewState(cloud.position, camera, state);
      const radius = cloud.radius ?? 0;
      // the head is big: count it as on screen until it has (almost) left the frame
      const apparent = state.behind
        ? 0
        : Math.min(3, (radius * Math.abs(camera.projectionMatrix.elements[5])) / Math.max(state.depth, 0.5));
      const limit = (this._cloudMarker.visible ? 0.9 : 1) + apparent;
      showCloud = !isInsideScreen(state, limit);
      if (showCloud) {
        cloudDirX = state.dirX;
        cloudDirY = state.dirY;
        const playerRadius = player.getCloudCaptureRadius?.() ?? player.radius ?? 0;
        cloudGap = Math.max(0, cloud.position.distanceTo(player.position) - radius - playerRadius);
      }
    }

    const viewport = this._edgeViewport;
    const insets = this._edgeInsets;
    const half = (this._edgeMarkerSize ?? EDGE_MARKER_SIZE) / 2;
    const cornerRadius = Math.min(viewport.width, viewport.height) * 0.09;
    const minX = insets.left;
    const maxX = viewport.width - insets.right;
    this._avoidRects[1] = this._cloudDangerBadge.style.display !== 'none' ? this._cloudBadgeRect : null;

    const enemyPlaced = this._enemyPlaced;
    const cloudPlaced = this._cloudPlaced;
    if (showEnemy) {
      placeOnEdge(nearDirX, nearDirY, viewport, insets, cornerRadius, enemyPlaced);
      enemyPlaced.x = slideClearOfRects(enemyPlaced.x, enemyPlaced.y, half, this._avoidRects, minX, maxX);
    }
    if (showCloud) {
      placeOnEdge(cloudDirX, cloudDirY, viewport, insets, cornerRadius, cloudPlaced);
      cloudPlaced.x = slideClearOfRects(cloudPlaced.x, cloudPlaced.y, half, this._avoidRects, minX, maxX);
    }
    if (showEnemy && showCloud) {
      const bounds = this._edgeBounds;
      bounds.left = minX;
      bounds.right = maxX;
      bounds.top = insets.top;
      bounds.bottom = viewport.height - insets.bottom;
      bounds.cx = viewport.width * 0.5;
      bounds.cy = viewport.height * 0.5;
      separateMarkers(enemyPlaced, cloudPlaced, half * 2.6, bounds);
    }

    if (showEnemy) this._showEdgeMarker(this._enemyMarker, enemyPlaced);
    else this._hideEdgeMarker(this._enemyMarker);

    if (showCloud) {
      const text = cloudGap < 10 ? `${cloudGap.toFixed(1)} m` : `${Math.round(cloudGap)} m`;
      this._showEdgeMarker(this._cloudMarker, cloudPlaced, `Cloud ${text}`, cloudGap < CLOUD_PULSE_DISTANCE);
    } else {
      this._hideEdgeMarker(this._cloudMarker);
    }
  }

  _worldToScreen(worldPos, camera) {
    if (!camera) return null;
    const v = this._tmpProjectedPoint.copy(worldPos).project(camera);
    if (v.z > 1) return null; // behind camera
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    };
  }
}