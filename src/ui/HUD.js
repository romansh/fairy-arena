import * as THREE from 'three';

const TRAIL_RENDER_SEGMENTS = 6;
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
    this._introHintsVisible = false;
    this._createPointerLockHint();
    this._createThreatGuidanceLayer();
    this._createIntroHintsLayer();
    this._createAnnouncementLayer();
    this._createRoundProgress();
    this._teamDotSize = 16;
    this._onResize = () => {
      this._resizeTrailCanvas();
      this._applyResponsiveLayout();
    };
    window.addEventListener('resize', this._onResize, { passive: true });
    this._applyResponsiveLayout();
  }



  _getRoundPanelTargetHeight(total = 10) {
    return 140;
  }

  _syncCloudCounterHeight(total = 10) {
    if (!this._roundProgress) return;
    const measured = Math.max(
      this._getRoundPanelTargetHeight(total),
      Math.round(this._teamScoreBadge?.getBoundingClientRect?.().height ?? 0),
    );
    this._roundProgress.style.minHeight = `${measured}px`;
    if (this._teamScoreBadge) {
      this._teamScoreBadge.style.minHeight = `${Math.max(76, measured - 20)}px`;
    }
    this._applyResponsiveLayout();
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
      'gap:10px',
      'padding:0',
      'border-radius:0',
      'background:transparent',
      'border:none',
      'box-shadow:none',
      'backdrop-filter:none',
      'z-index:132',
      'pointer-events:none',
      'transition:transform 120ms ease',
      'width:min(700px,calc(100vw - 24px))',
      'box-sizing:border-box',
    ].join(';');
    this._teamScoreBadge.innerHTML = [
      '<div data-role="title" style="color:#fff0d1;font:900 14px/1 system-ui,sans-serif;letter-spacing:1.6px;text-transform:uppercase;text-shadow:0 2px 4px rgba(0,0,0,1), 0 0 16px rgba(0,0,0,0.98), 1px 1px 0 rgba(0,0,0,0.9)">TEAMMATES LEFT</div>',
      '<div data-role="row" style="display:flex;align-items:center;justify-content:center;gap:16px;width:100%;min-width:0">',
      '<span data-role="leftDots" style="display:flex;align-items:center;gap:4px;min-width:0;justify-content:flex-end"></span>',
      '<span data-role="versus" style="color:#ffffff;font:900 36px/1 system-ui,sans-serif;letter-spacing:1px;white-space:nowrap;text-shadow:0 2px 6px rgba(0,0,0,1), 0 0 20px rgba(0,0,0,0.98), 2px 2px 0 rgba(0,0,0,0.9)">0 vs 0</span>',
      '<span data-role="rightDots" style="display:flex;align-items:center;gap:4px;min-width:0;justify-content:flex-start"></span>',
      '</div>',
    ].join('');
    this._teamScoreTitle = this._teamScoreBadge.querySelector('[data-role="title"]');
    this._teamScoreLeftDots = this._teamScoreBadge.querySelector('[data-role="leftDots"]');
    this._teamScoreRightDots = this._teamScoreBadge.querySelector('[data-role="rightDots"]');
    this._teamScoreVersus = this._teamScoreBadge.querySelector('[data-role="versus"]');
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

  _createIntroHintsLayer() {
    this._introHintsLayer = document.createElement('div');
    this._introHintsLayer.style.cssText = [
      'position:fixed',
      'left:50%',
      'top:190px',
      'transform:translateX(-50%)',
      'display:none',
      'align-items:flex-start',
      'justify-content:space-between',
      'gap:16px',
      'width:min(1000px,calc(100vw - 24px))',
      'z-index:131',
      'pointer-events:none',
    ].join(';');

    this._introHintsLayer.innerHTML = [
      '<div data-role="hint-objective" style="flex:1;max-width:420px;padding:14px 16px;border-radius:14px;background:rgba(22,28,42,0.58);border:2px solid rgba(68,226,190,0.88);box-shadow:0 10px 28px rgba(0,0,0,0.25)">',
      '<div style="color:#79f3cf;font:900 14px/1 system-ui,sans-serif;letter-spacing:1px;text-transform:uppercase">Objective</div>',
      '<div style="margin-top:8px;color:#ffffff;font:800 34px/1.05 system-ui,sans-serif;text-shadow:0 2px 4px rgba(0,0,0,0.8)">Push enemies onto the cloud</div>',
      '<div style="margin-top:8px;color:rgba(230,242,255,0.94);font:700 18px/1.2 system-ui,sans-serif">Shoot rivals to knock them off the arena.</div>',
      '</div>',
      '<div data-role="hint-controls" style="flex:1;max-width:420px;padding:14px 16px;border-radius:14px;background:rgba(24,22,34,0.58);border:2px solid rgba(255,182,57,0.9);box-shadow:0 10px 28px rgba(0,0,0,0.25)">',
      '<div style="color:#ffd46f;font:900 14px/1 system-ui,sans-serif;letter-spacing:1px;text-transform:uppercase">Controls</div>',
      '<div style="margin-top:8px;color:#ffffff;font:800 34px/1.05 system-ui,sans-serif;text-shadow:0 2px 4px rgba(0,0,0,0.8)">Mouse only</div>',
      '<div style="margin-top:8px;color:rgba(230,242,255,0.94);font:700 18px/1.2 system-ui,sans-serif">Aim and fire with the mouse. No keyboard required.</div>',
      '</div>',
    ].join('');

    this._objectiveHintCard = this._introHintsLayer.querySelector('[data-role="hint-objective"]');
    this._controlsHintCard = this._introHintsLayer.querySelector('[data-role="hint-controls"]');
    document.body.appendChild(this._introHintsLayer);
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

  _createRoundProgress(total = 10) {
    this._roundProgress = document.createElement('div');
    this._roundProgress.style.cssText = [
      'position:fixed',
      'bottom:18px',
      'left:50%',
      'transform:translateX(-50%)',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'justify-content:center',
      'gap:12px',
      'padding:0',
      'border-radius:0',
      'background:transparent',
      'border:none',
      'box-shadow:none',
      'backdrop-filter:none',
      'z-index:133',
      'pointer-events:none',
      `min-height:${this._getRoundPanelTargetHeight(total)}px`,
      'width:min(700px,calc(100vw - 24px))',
      'box-sizing:border-box',
    ].join(';');

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:100%';

    const label = document.createElement('div');
    label.textContent = 'Round Attempts';
    label.style.cssText = 'color:#fff0d1;font:900 14px/1 system-ui,sans-serif;letter-spacing:1.6px;text-transform:uppercase;white-space:nowrap;text-shadow:0 2px 4px rgba(0,0,0,1), 0 0 16px rgba(0,0,0,0.98), 1px 1px 0 rgba(0,0,0,0.9)';
    header.appendChild(label);
    this._roundLabelEl = label;

    this._roundProgress.appendChild(header);

    this._progressSlots = [];
    this._progressCounts = [];
    this._roundSlotsRow = document.createElement('div');
    this._roundSlotsRow.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:12px;width:100%;flex-wrap:nowrap';
    this._ensureRoundSlots(total);

    this._roundProgress.appendChild(this._roundSlotsRow);

    this._totalAttemptsBadge = document.createElement('div');
    this._totalAttemptsBadge.style.cssText = [
      'padding:0',
      'border-radius:0',
      'border:none',
      'background:transparent',
      'color:#ffffff',
      'font:900 36px/1 system-ui,sans-serif',
      'letter-spacing:1px',
      'text-transform:uppercase',
      'white-space:nowrap',
      'text-shadow:0 2px 4px rgba(0,0,0,1), 0 0 16px rgba(0,0,0,0.98), 1px 1px 0 rgba(0,0,0,0.9)',
    ].join(';');
    this._totalAttemptsBadge.textContent = 'Total: 0';
    this._roundProgress.appendChild(this._totalAttemptsBadge);

    document.body.appendChild(this._roundProgress);
    this._syncCloudCounterHeight(total);
    this.updateRoundProgress(0, total, []);
  }

  _createRoundSlot() {
    const slot = document.createElement('div');
    slot.style.cssText = [
      'position:relative',
      'width:34px',
      'height:34px',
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
      'position:absolute',
      'right:-6px',
      'bottom:-5px',
      'min-width:18px',
      'height:18px',
      'padding:0 4px',
      'border-radius:999px',
      'display:none',
      'align-items:center',
      'justify-content:center',
      'background:rgba(12,18,28,0.92)',
      'border:1px solid rgba(255,231,140,0.38)',
      'color:#ffe8a1',
      'font:900 11px/1 system-ui,sans-serif',
      'box-shadow:0 0 14px rgba(255,214,84,0.24)',
    ].join(';');
    slot.appendChild(countBadge);
    return { slot, countBadge };
  }

  _ensureRoundSlots(total = 10) {
    const safeTotal = Math.max(1, Math.round(total) || 1);
    if (!this._roundSlotsRow || !Array.isArray(this._progressSlots) || !Array.isArray(this._progressCounts)) return;

    while (this._progressSlots.length < safeTotal) {
      const { slot, countBadge } = this._createRoundSlot();
      this._roundSlotsRow.appendChild(slot);
      this._progressSlots.push(slot);
      this._progressCounts.push(countBadge);
    }

    while (this._progressSlots.length > safeTotal) {
      const slot = this._progressSlots.pop();
      slot?.remove?.();
      this._progressCounts.pop();
    }
    this._applyResponsiveLayout();
  }

  _getViewportProfile() {
    const width = Math.max(1, window.innerWidth || document.documentElement?.clientWidth || 1);
    const height = Math.max(1, window.innerHeight || document.documentElement?.clientHeight || 1);
    const compact = width <= 1280 || height <= 760;
    const mobile = width <= 760;
    const micro = width <= 560 || height <= 520;
    return { width, height, compact, mobile, micro };
  }

  _applyResponsiveLayout() {
    if (!this._roundProgress || !this._teamScoreBadge || !this._cloudDangerBadge) return;
    const { width, compact, mobile, micro } = this._getViewportProfile();

    const roundBottom = mobile ? 4 : compact ? 7 : 12;
    const roundWidth = Math.max(260, Math.round(
      mobile
        ? width - 14
        : compact
          ? Math.min(660, width - 18)
          : Math.min(700, width - 24)
    ));

    this._roundProgress.style.top = 'auto';
    this._roundProgress.style.bottom = `${roundBottom}px`;
    this._roundProgress.style.width = `${roundWidth}px`;
    this._roundProgress.style.gap = mobile ? '10px' : '14px';

    if (this._roundLabelEl) {
      this._roundLabelEl.style.fontSize = mobile ? '11px' : compact ? '12px' : '14px';
      this._roundLabelEl.style.letterSpacing = mobile ? '1.1px' : compact ? '1.3px' : '1.6px';
    }
    if (this._totalAttemptsBadge) {
      this._totalAttemptsBadge.style.fontSize = mobile ? '16px' : compact ? '18px' : '20px';
      this._totalAttemptsBadge.style.letterSpacing = '0.8px';
    }

    if (this._roundSlotsRow) {
      this._roundSlotsRow.style.flexWrap = compact ? 'wrap' : 'nowrap';
      this._roundSlotsRow.style.columnGap = mobile ? '7px' : compact ? '8px' : '10px';
      this._roundSlotsRow.style.rowGap = compact ? '8px' : '0';
    }

    const slotSize = mobile ? 25 : compact ? 29 : 34;
    for (const slot of this._progressSlots ?? []) {
      slot.style.width = `${slotSize}px`;
      slot.style.height = `${slotSize}px`;
    }
    for (const badge of this._progressCounts ?? []) {
      if (!badge) continue;
      const badgeSize = mobile ? 15 : 18;
      badge.style.minWidth = `${badgeSize}px`;
      badge.style.height = `${badgeSize}px`;
      badge.style.right = mobile ? '-5px' : '-6px';
      badge.style.bottom = mobile ? '-4px' : '-5px';
      badge.style.fontSize = mobile ? '9px' : '11px';
    }

    const scoreTop = mobile ? 14 : compact ? 16 : 20;
    this._teamScoreBadge.style.top = `${scoreTop}px`;
    this._teamScoreBadge.style.width = `${roundWidth}px`;
    this._teamScoreBadge.style.gap = mobile ? '7px' : '10px';

    this._teamDotSize = mobile ? 12 : compact ? 14 : 16;
    if (this._teamScoreTitle) {
      this._teamScoreTitle.style.fontSize = mobile ? '11px' : compact ? '12px' : '14px';
      this._teamScoreTitle.style.letterSpacing = mobile ? '1.1px' : compact ? '1.3px' : '1.6px';
    }
    if (this._teamScoreVersus) {
      this._teamScoreVersus.style.fontSize = mobile ? '24px' : compact ? '30px' : '36px';
    }

    const scoreRect = this._teamScoreBadge.getBoundingClientRect();
    this._cloudDangerBadge.style.top = `${Math.round(scoreRect.bottom + (mobile ? 8 : 10))}px`;
    this._cloudDangerBadge.style.fontSize = mobile ? '10px' : '11px';
    this._cloudDangerBadge.style.padding = mobile ? '6px 9px' : '7px 11px';

    if (this._captureAlertContainer) {
      this._captureAlertContainer.style.bottom = `${mobile ? 78 : compact ? 86 : 100}px`;
      this._captureAlertContainer.style.maxWidth = `${Math.max(220, width - (mobile ? 18 : 24))}px`;
    }

    if (this._pointerLockHint) {
      this._pointerLockHint.style.bottom = `${mobile ? 72 : 92}px`;
      this._pointerLockHint.style.fontSize = mobile ? '12px' : '13px';
      this._pointerLockHint.style.padding = mobile ? '8px 12px' : '10px 14px';
    }

    if (micro) {
      this._roundProgress.style.transform = 'translateX(-50%) scale(0.95)';
      this._teamScoreBadge.style.transform = 'translateX(-50%) scale(0.95)';
    } else {
      this._roundProgress.style.transform = 'translateX(-50%)';
      this._teamScoreBadge.style.transform = 'translateX(-50%)';
    }

    if (this._introHintsLayer) {
      this._introHintsLayer.style.width = `${Math.max(260, Math.round(
        mobile
          ? width - 14
          : compact
            ? Math.min(920, width - 18)
            : Math.min(1000, width - 24)
      ))}px`;
      this._introHintsLayer.style.top = `${Math.round(scoreRect.bottom + (mobile ? 8 : 12))}px`;
      this._introHintsLayer.style.flexDirection = mobile ? 'column' : 'row';
      this._introHintsLayer.style.alignItems = mobile ? 'stretch' : 'flex-start';
      this._introHintsLayer.style.gap = mobile ? '8px' : '16px';

      const titleSize = mobile ? '13px' : compact ? '13px' : '14px';
      const headlineSize = mobile ? '20px' : compact ? '23px' : '34px';
      const bodySize = mobile ? '14px' : compact ? '15px' : '18px';
      for (const card of [this._objectiveHintCard, this._controlsHintCard]) {
        if (!card) continue;
        card.style.maxWidth = mobile ? '100%' : '420px';
        card.style.padding = mobile ? '10px 12px' : '14px 16px';
        const nodes = card.children;
        if (nodes[0]) nodes[0].style.fontSize = titleSize;
        if (nodes[1]) nodes[1].style.fontSize = headlineSize;
        if (nodes[2]) nodes[2].style.fontSize = bodySize;
      }
    }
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
    this.updateTeamScoreDisplay({
      allyScore: allyAlive,
      enemyScore: enemyAlive,
      allyTotal,
      enemyTotal,
      allyColor,
      enemyColor,
    });
  }

  _buildTeamDotsMarkup(total = 0, alive = 0, color = '#00ffff', deadFirst = false) {
    const dotSize = Math.max(10, Math.round(this._teamDotSize ?? 16));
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

    this._teamScoreLeftDots.innerHTML = this._buildTeamDotsMarkup(safeAllyTotal, safeAllyScore, allyColor, true);
    this._teamScoreRightDots.innerHTML = this._buildTeamDotsMarkup(safeEnemyTotal, safeEnemyScore, enemyColor, false);
    this._teamScoreVersus.textContent = `${safeAllyScore} vs ${safeEnemyScore}`;
    this._teamScoreVersus.style.color = '#ffffff';
    this._teamScoreVersus.style.textShadow = `0 0 14px rgba(0,0,0,0.92), 0 0 14px ${allyColor}66, 0 0 14px ${enemyColor}66`;

    if (previous !== scoreKey) {
      this._teamScoreBadge.style.transform = 'translateX(-50%) scale(1.05)';
      setTimeout(() => {
        if (this._teamScoreBadge) this._teamScoreBadge.style.transform = 'translateX(-50%) scale(1)';
      }, 180);
    }
  }

  updateRoundProgress(completed = 0, total = 10, clearCounts = []) {
    this._ensureRoundSlots?.(total);
    if (!this._progressSlots?.length) return;
    this._syncCloudCounterHeight(total);
    const safeTotal = Math.max(1, Math.round(total) || 1);
    const completedClamped = THREE.MathUtils.clamp(Math.round(completed) || 0, 0, safeTotal);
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
        ? '0 0 20px rgba(255,214,84,0.48), inset 0 0 0 1px rgba(255,255,255,0.22)'
        : current
          ? '0 0 14px rgba(255,214,84,0.32), inset 0 0 8px rgba(255,196,48,0.12), inset 0 0 0 1px rgba(255,255,255,0.14)'
          : 'inset 0 0 0 1px rgba(255,255,255,0.04)';
      const badge = this._progressCounts?.[index] ?? null;
      if (badge) {
        badge.style.display = (current || active || count > 0) ? 'flex' : 'none';
        badge.textContent = `${count}`;
        badge.style.background = 'rgba(12,18,28,0.92)';
        badge.style.borderColor = 'rgba(255,231,140,0.38)';
        badge.style.color = '#ffe8a1';
      }
    }
    if (this._totalAttemptsBadge) {
      this._totalAttemptsBadge.textContent = `Total: ${totalAttempts}`;
    }
  }

  update(player, camera, cloud, wind = null) {
    if (!player) return;

    // Flush all queued trail data to the canvas in one pass (zero DOM mutations).
    this._flushTrailCanvas(camera);
  }

  updateCloudDanger(level = 'SAFE', urgency = 0, gap = Infinity) {
    if (!this._cloudDangerBadge || !this._cloudDangerIcon || !this._cloudDangerGap) return;
    if (level === 'SAFE' || !Number.isFinite(gap)) {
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

  updateMatchTimer(remainingSec = 0, totalSec = 180, overtime = false) {
    if (!this._matchTimerBadge) return;
    const safeRemaining = Math.max(0, remainingSec);
    const minutes = Math.floor(safeRemaining / 60).toString().padStart(2, '0');
    const seconds = Math.floor(safeRemaining % 60).toString().padStart(2, '0');
    this._matchTimerBadge.textContent = `${minutes}:${seconds}`;

    if (overtime) {
      this._matchTimerBadge.style.color = '#ff889d';
      this._matchTimerBadge.style.borderColor = 'rgba(255,120,152,0.6)';
      this._matchTimerBadge.style.boxShadow = '0 10px 28px rgba(0,0,0,0.34), 0 0 22px rgba(255,110,152,0.45)';
      return;
    }

    const ratio = totalSec > 0 ? safeRemaining / totalSec : 0;
    if (ratio <= 0.2) {
      this._matchTimerBadge.style.color = '#ffb076';
      this._matchTimerBadge.style.borderColor = 'rgba(255,155,104,0.62)';
      this._matchTimerBadge.style.boxShadow = '0 10px 28px rgba(0,0,0,0.34), 0 0 20px rgba(255,145,98,0.36)';
    } else if (ratio <= 0.45) {
      this._matchTimerBadge.style.color = '#ffe39f';
      this._matchTimerBadge.style.borderColor = 'rgba(255,216,134,0.58)';
      this._matchTimerBadge.style.boxShadow = '0 10px 28px rgba(0,0,0,0.34), 0 0 16px rgba(255,211,120,0.28)';
    } else {
      this._matchTimerBadge.style.color = '#c8eeff';
      this._matchTimerBadge.style.borderColor = 'rgba(170,218,255,0.36)';
      this._matchTimerBadge.style.boxShadow = '0 10px 28px rgba(0,0,0,0.34)';
    }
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
    this._captureAlertContainer.appendChild(el);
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

  updateObjectiveScore() {}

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
    if (this._masteryOverlay) {
      this._masteryOverlay.style.visibility = this._pauseModeActive ? 'hidden' : 'visible';
    }
    this._refreshInfoPanelLayers();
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

  _refreshInfoPanelLayers() {
    if (!this._roundProgress || !this._teamScoreBadge) return;

    this._hud.style.opacity = '1';
    this._roundProgress.style.opacity = '1';
    this._teamScoreBadge.style.opacity = '1';

    if (this._pauseModeActive) {
      this._roundProgress.style.opacity = '0';
      this._teamScoreBadge.style.opacity = '0';
      return;
    }

    if (this._infoPanelFocusMode) {
      this._roundProgress.style.zIndex = '10011';
      this._teamScoreBadge.style.zIndex = '10012';
      if (this._introHintsLayer) this._introHintsLayer.style.zIndex = '10010';
      return;
    }

    this._roundProgress.style.zIndex = '133';
    this._teamScoreBadge.style.zIndex = '132';
    if (this._introHintsLayer) this._introHintsLayer.style.zIndex = '131';
  }

  setIntroHintsVisible(active = false) {
    this._introHintsVisible = false;
    if (!this._introHintsLayer) return;
    this._introHintsLayer.style.display = 'none';
  }

  hide() {
    this._hud.style.opacity = '0';
    this.hideCloudDanger();
    this.clearKnockbackTrails();
    this.setIntroHintsVisible(false);
  }
  show() { this._hud.style.opacity = '1'; }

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