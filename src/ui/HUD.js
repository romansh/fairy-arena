import * as THREE from 'three';
import { COLOR_DAMAGE_SELF, COLOR_DAMAGE_SPLASH, COLOR_DAMAGE_DIRECT, COLOR_HEAL } from '../constants.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TRAIL_RENDER_SEGMENTS = 6;
const TRAIL_LAYERS_PER_SEGMENT = 1;

export class HUD {
  constructor(renderer) {
    this._renderer = renderer;
    this._killFeed = document.getElementById('kill-feed');
    this._statTuning = document.getElementById('stat-tuning');
    this._hud = document.getElementById('hud');
    this._damageNumbers = [];
    this._alertQueue = [];
    this._activeAlert = null;
    this._tmpPopupWorldPos = new THREE.Vector3();
    this._tmpProjectedPoint = new THREE.Vector3();
    this._createCloudCounter();
    this._createPointerLockHint();
    this._createThreatGuidanceLayer();
    this._createAnnouncementLayer();
    this._createRoundProgress();
    this._teamDotSize = 16;
    this._onResize = () => {
      this._syncKnockbackTrailViewport();
      this._applyResponsiveLayout();
    };
    window.addEventListener('resize', this._onResize, { passive: true });
    this._applyResponsiveLayout();
  }

  _createCloudCounter() {
    this._cloudCounter = document.createElement('div');
    this._cloudCounter.style.cssText = [
      'position:fixed',
      'top:22px',
      'left:22px',
      'z-index:131',
      'display:none',
      'flex-direction:column',
      'align-items:stretch',
      'justify-content:center',
      'gap:10px',
      'padding:12px 14px',
      'border-radius:20px',
      'background:rgba(10,14,24,0.66)',
      'border:1px solid rgba(170,218,255,0.24)',
      'box-shadow:0 20px 48px rgba(0,0,0,0.3)',
      'color:#c9ffdf',
      'font:800 12px/1 system-ui,sans-serif',
      'letter-spacing:0.6px',
      'backdrop-filter:blur(8px)',
      'pointer-events:none',
      'box-sizing:border-box',
      'width:360px',
    ].join(';');
    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px';
    const title = document.createElement('div');
    title.textContent = 'Caught Fairies';
    title.style.cssText = 'color:#ffe38d;text-transform:uppercase;font-size:11px;letter-spacing:1.15px;white-space:nowrap';
    header.appendChild(title);
    this._cloudCounter.appendChild(header);
    const teams = document.createElement('div');
    teams.style.cssText = 'display:flex;flex-direction:column;align-items:stretch;justify-content:center;gap:10px';
    this._cloudTeams = teams;
    this._cloudCounter.appendChild(teams);
    this._cloudAlly = this._createTeamCounterRow('Allies');
    this._cloudEnemy = this._createTeamCounterRow('Enemies');
    teams.append(this._cloudAlly.row, this._cloudEnemy.row);
    this._hud.appendChild(this._cloudCounter);
  }

  _getRoundPanelTargetHeight(total = 10) {
    return 108;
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

  _createTeamCounterRow(label) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0;flex:1';

    const left = document.createElement('div');
    left.style.cssText = 'display:flex;align-items:center;gap:8px;min-width:0';

    const name = document.createElement('span');
    name.textContent = label;
    name.style.cssText = 'font:800 11px/1 system-ui,sans-serif;text-transform:uppercase;letter-spacing:0.45px;white-space:nowrap';

    const chips = document.createElement('div');
    chips.style.cssText = 'display:flex;align-items:center;gap:6px;justify-content:flex-end;flex-wrap:nowrap';

    const count = document.createElement('span');
    count.style.cssText = 'font:900 12px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap;min-width:34px;text-align:right';

    left.append(name, count);
    row.append(left, chips);
    return { row, name, chips, count };
  }

  _syncTeamCounterRow(target, { label, total, captured, alive, color }) {
    if (!target) return;
    target.name.textContent = label;
    target.name.style.color = color;
    target.count.textContent = `${captured}/${total}`;
    target.count.style.color = color;

    while (target.chips.children.length < total) {
      const chip = document.createElement('div');
      chip.style.cssText = [
        'width:16px',
        'height:16px',
        'flex:0 0 auto',
        'border-radius:999px',
        'border:1px solid rgba(255,255,255,0.18)',
        'transition:opacity 180ms ease, transform 180ms ease, background 180ms ease, box-shadow 180ms ease',
      ].join(';');
      target.chips.appendChild(chip);
    }
    while (target.chips.children.length > total) {
      target.chips.lastChild.remove();
    }

    for (let index = 0; index < target.chips.children.length; index++) {
      const chip = target.chips.children[index];
      const filled = index < captured;
      chip.style.opacity = filled ? '1' : '0.58';
      chip.style.transform = filled ? 'scale(1)' : 'scale(0.9)';
      chip.style.background = filled
        ? `radial-gradient(circle at 32% 30%, ${color}, rgba(24,18,10,0.96) 88%)`
        : 'radial-gradient(circle at 32% 30%, rgba(255,255,255,0.08), rgba(34,42,58,0.9) 88%)';
      chip.style.boxShadow = filled ? `0 0 14px ${color}66` : 'none';
    }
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
      'padding:12px 16px 14px',
      'border-radius:26px',
      'background:linear-gradient(145deg, rgba(54, 40, 26, 0.34), rgba(16, 26, 38, 0.26), rgba(74, 28, 26, 0.24))',
      'border:1px solid rgba(240,221,182,0.16)',
      'box-shadow:0 12px 32px rgba(0,0,0,0.18)',
      'backdrop-filter:blur(14px) saturate(116%)',
      'z-index:132',
      'pointer-events:none',
      'transition:border-color 120ms ease, box-shadow 120ms ease, transform 120ms ease',
      'width:min(700px,calc(100vw - 24px))',
      'box-sizing:border-box',
    ].join(';');
    this._teamScoreBadge.innerHTML = [
      '<div data-role="title" style="color:#fff0d1;font:900 14px/1 system-ui,sans-serif;letter-spacing:1.6px;text-transform:uppercase;text-shadow:0 0 10px rgba(0,0,0,0.95), 0 0 14px rgba(255,208,134,0.36)">TEAMMATES LEFT</div>',
      '<div data-role="row" style="display:flex;align-items:center;justify-content:center;gap:16px;width:100%;min-width:0">',
      '<span data-role="leftDots" style="display:flex;align-items:center;gap:4px;min-width:0;justify-content:flex-end"></span>',
      '<span data-role="versus" style="color:#ffffff;font:900 36px/1 system-ui,sans-serif;letter-spacing:1px;white-space:nowrap;text-shadow:0 0 12px rgba(0,0,0,0.95), 0 0 18px rgba(255,255,255,0.28)">0 vs 0</span>',
      '<span data-role="rightDots" style="display:flex;align-items:center;gap:4px;min-width:0;justify-content:flex-start"></span>',
      '</div>',
    ].join('');
    this._teamScoreTitle = this._teamScoreBadge.querySelector('[data-role="title"]');
    this._teamScoreLeftDots = this._teamScoreBadge.querySelector('[data-role="leftDots"]');
    this._teamScoreRightDots = this._teamScoreBadge.querySelector('[data-role="rightDots"]');
    this._teamScoreVersus = this._teamScoreBadge.querySelector('[data-role="versus"]');
    this._hud.appendChild(this._teamScoreBadge);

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

    this._knockbackTrailOverlay = document.createElementNS(SVG_NS, 'svg');
    this._knockbackTrailOverlay.setAttribute('viewBox', `0 0 ${window.innerWidth} ${window.innerHeight}`);
    this._knockbackTrailOverlay.setAttribute('preserveAspectRatio', 'none');
    this._knockbackTrailOverlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'width:100vw',
      'height:100vh',
      'pointer-events:none',
      'z-index:133',
      'display:block',
    ].join(';');
    this._knockbackTrailPaths = new Map();
    this._hud.appendChild(this._knockbackTrailOverlay);
  }

  _createAnnouncementLayer() {
    this._captureAlertContainer = document.createElement('div');
    this._captureAlertContainer.style.cssText = [
      'position:fixed',
      'bottom:88px',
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
      'top:18px',
      'left:50%',
      'transform:translateX(-50%)',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'justify-content:center',
      'gap:12px',
      'padding:12px 18px 14px',
      'border-radius:26px',
      'background:linear-gradient(145deg, rgba(54, 40, 26, 0.34), rgba(16, 26, 38, 0.26), rgba(74, 28, 26, 0.24))',
      'border:1px solid rgba(240,221,182,0.16)',
      'box-shadow:0 12px 32px rgba(0,0,0,0.18)',
      'backdrop-filter:blur(14px) saturate(116%)',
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
    label.style.cssText = 'color:#fff0c9;font:900 14px/1 system-ui,sans-serif;letter-spacing:1.4px;text-transform:uppercase;white-space:nowrap;text-shadow:0 0 10px rgba(0,0,0,0.95), 0 0 12px rgba(255,214,96,0.4)';
    header.appendChild(label);
    this._roundLabelEl = label;

    this._totalAttemptsBadge = document.createElement('div');
    this._totalAttemptsBadge.style.cssText = [
      'padding:0',
      'border-radius:0',
      'border:none',
      'background:transparent',
      'color:#ffe9b0',
      'font:900 15px/1.1 system-ui,sans-serif',
      'letter-spacing:0.75px',
      'text-transform:uppercase',
      'white-space:nowrap',
      'text-shadow:0 0 10px rgba(0,0,0,0.95), 0 0 12px rgba(255,225,140,0.32)',
    ].join(';');
    this._totalAttemptsBadge.textContent = 'Total: 0';
    header.appendChild(this._totalAttemptsBadge);
    this._roundProgress.appendChild(header);

    this._progressSlots = [];
    this._progressCounts = [];
    this._roundSlotsRow = document.createElement('div');
    this._roundSlotsRow.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:9px;width:100%;flex-wrap:nowrap';
    this._ensureRoundSlots(total);

    this._roundProgress.appendChild(this._roundSlotsRow);

    document.body.appendChild(this._roundProgress);
    this._syncCloudCounterHeight(total);
    this.updateRoundProgress(0, total, []);
  }

  _createRoundSlot() {
    const slot = document.createElement('div');
    slot.style.cssText = [
      'position:relative',
      'width:32px',
      'height:32px',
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
      'min-width:16px',
      'height:16px',
      'padding:0 4px',
      'border-radius:999px',
      'display:none',
      'align-items:center',
      'justify-content:center',
      'background:rgba(12,18,28,0.92)',
      'border:1px solid rgba(255,231,140,0.38)',
      'color:#ffe8a1',
      'font:900 10px/1 system-ui,sans-serif',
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
    if (!this._roundProgress || !this._cloudCounter || !this._teamScoreBadge || !this._cloudDangerBadge) return;
    const { width, compact, mobile, micro } = this._getViewportProfile();

    const roundTop = mobile ? 8 : compact ? 10 : 18;
    const roundWidth = Math.max(260, Math.round(
      mobile
        ? width - 14
        : compact
          ? Math.min(660, width - 18)
          : Math.min(700, width - 24)
    ));

    this._roundProgress.style.top = `${roundTop}px`;
    this._roundProgress.style.width = `${roundWidth}px`;
    this._roundProgress.style.padding = mobile ? '9px 10px 10px' : compact ? '10px 14px 12px' : '12px 18px 14px';
    this._roundProgress.style.gap = mobile ? '8px' : '12px';

    if (this._roundLabelEl) {
      this._roundLabelEl.style.fontSize = mobile ? '11px' : compact ? '12px' : '14px';
      this._roundLabelEl.style.letterSpacing = mobile ? '0.9px' : compact ? '1.1px' : '1.4px';
    }
    if (this._totalAttemptsBadge) {
      this._totalAttemptsBadge.style.fontSize = mobile ? '12px' : compact ? '13px' : '15px';
    }

    if (this._roundSlotsRow) {
      this._roundSlotsRow.style.flexWrap = compact ? 'wrap' : 'nowrap';
      this._roundSlotsRow.style.columnGap = mobile ? '6px' : compact ? '7px' : '9px';
      this._roundSlotsRow.style.rowGap = compact ? '6px' : '0';
    }

    const slotSize = mobile ? 24 : compact ? 28 : 32;
    for (const slot of this._progressSlots ?? []) {
      slot.style.width = `${slotSize}px`;
      slot.style.height = `${slotSize}px`;
    }
    for (const badge of this._progressCounts ?? []) {
      if (!badge) continue;
      const badgeSize = mobile ? 14 : 16;
      badge.style.minWidth = `${badgeSize}px`;
      badge.style.height = `${badgeSize}px`;
      badge.style.right = mobile ? '-5px' : '-6px';
      badge.style.bottom = mobile ? '-4px' : '-5px';
      badge.style.fontSize = mobile ? '9px' : '10px';
    }

    const roundRect = this._roundProgress.getBoundingClientRect();
    const cloudWidth = Math.max(250, Math.round(
      mobile
        ? width - 14
        : compact
          ? Math.min(350, width * 0.42)
          : 360
    ));
    const cloudTop = compact ? Math.round(roundRect.bottom + 10) : 22;
    const cloudLeft = mobile ? 7 : compact ? 12 : 22;
    this._cloudCounter.style.top = `${cloudTop}px`;
    this._cloudCounter.style.left = `${cloudLeft}px`;
    this._cloudCounter.style.width = `${cloudWidth}px`;
    this._cloudCounter.style.padding = mobile ? '8px 10px' : compact ? '10px 12px' : '12px 14px';
    this._cloudCounter.style.borderRadius = mobile ? '16px' : '20px';

    const cloudRect = this._cloudCounter.getBoundingClientRect();
    const scoreTop = compact ? Math.round(Math.max(roundRect.bottom, cloudRect.bottom) + 10) : 116;
    this._teamScoreBadge.style.top = `${scoreTop}px`;
    this._teamScoreBadge.style.width = `${roundWidth}px`;
    this._teamScoreBadge.style.padding = mobile ? '8px 12px 10px' : compact ? '10px 14px 12px' : '12px 16px 14px';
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
      this._captureAlertContainer.style.bottom = `${mobile ? 68 : compact ? 76 : 88}px`;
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
    if (this._cloudEnemy && this._cloudAlly) {
      this._syncTeamCounterRow(this._cloudEnemy, { label: 'Enemies', total: enemyTotal, captured: enemyCaptured, alive: enemyAlive, color: enemyColor });
      this._syncTeamCounterRow(this._cloudAlly, { label: 'Allies', total: allyTotal, captured: allyCaptured, alive: allyAlive, color: allyColor });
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

  _buildTeamDotsMarkup(total = 0, alive = 0, color = '#00ffff', deadFirst = false) {
    const dotSize = Math.max(10, Math.round(this._teamDotSize ?? 16));
    const safeTotal = Math.max(0, Math.round(total));
    const safeAlive = Math.min(safeTotal, Math.max(0, Math.round(alive)));
    const deadCount = Math.max(0, safeTotal - safeAlive);
    const states = deadFirst
      ? [...Array.from({ length: deadCount }, () => 'dead'), ...Array.from({ length: safeAlive }, () => 'alive')]
      : [...Array.from({ length: safeAlive }, () => 'alive'), ...Array.from({ length: deadCount }, () => 'dead')];

    return states.map((state) => {
      const fill = state === 'alive' ? color : 'rgba(255,255,255,0.74)';
      const border = state === 'alive' ? `${color}aa` : 'rgba(255,255,255,0.42)';
      const glow = state === 'alive' ? `0 0 10px ${color}66` : 'none';
      return `<span style="display:inline-flex;align-items:center;justify-content:center;width:${dotSize}px;height:${dotSize}px;border-radius:999px;background:${fill};border:1px solid ${border};box-shadow:${glow};opacity:${state === 'alive' ? '1' : '0.86'}"></span>`;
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

    const leadingColor = safeAllyScore === safeEnemyScore ? '#ffffff55' : (safeAllyScore > safeEnemyScore ? `${allyColor}aa` : `${enemyColor}aa`);
    this._teamScoreBadge.style.borderColor = `${leadingColor}`;
    this._teamScoreBadge.style.boxShadow = `0 12px 28px rgba(0,0,0,0.2), 0 0 18px ${leadingColor}`;
    this._teamScoreBadge.style.filter = `drop-shadow(0 0 8px ${leadingColor}) drop-shadow(0 2px 8px rgba(0,0,0,0.8))`;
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
    const currentIndex = Math.min(Math.max(0, completed), Math.max(0, total - 1));
    let totalAttempts = 0;
    for (let index = 0; index < this._progressSlots.length; index++) {
      const active = index < completed && index < total;
      let count = Math.max(0, Math.round(clearCounts?.[index] ?? 0));
      const current = index === currentIndex && index < total;
      totalAttempts += count;
      const visible = active || current;
      this._progressSlots[index].style.opacity = visible ? '1' : '0.55';
      this._progressSlots[index].style.transform = visible ? 'scale(1)' : 'scale(0.92)';
      this._progressSlots[index].style.borderColor = visible ? 'rgba(255,233,136,0.96)' : 'rgba(255,223,132,0.3)';
      this._progressSlots[index].style.background = visible
        ? 'radial-gradient(circle at 32% 30%, #fff4b0, #ffd54a 42%, #b4780f 78%, #5b3605 100%)'
        : 'radial-gradient(circle at 32% 30%, rgba(255,255,255,0.1), rgba(98,78,24,0.28) 45%, rgba(32,24,8,0.8) 100%)';
      this._progressSlots[index].style.boxShadow = visible
        ? '0 0 20px rgba(255,214,84,0.48), inset 0 0 0 1px rgba(255,255,255,0.22)'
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

    // update floating damage numbers
    this._updateDamageNumbers(camera);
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

  _syncKnockbackTrailViewport() {
    if (!this._knockbackTrailOverlay) return;
    const width = Math.max(1, window.innerWidth || 1);
    const height = Math.max(1, window.innerHeight || 1);
    this._knockbackTrailOverlay.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }

  _ensureKnockbackTrailPath(entityId) {
    if (!this._knockbackTrailOverlay) return null;
    const key = String(entityId);
    let bundle = this._knockbackTrailPaths.get(key);
    if (!bundle) {
      const root = document.createElementNS(SVG_NS, 'g');
      this._knockbackTrailOverlay.appendChild(root);
      bundle = { root };
      this._knockbackTrailPaths.set(key, bundle);
    }
    return bundle;
  }

  _ensureTrailPathPool(bundle, count) {
    bundle.paths = bundle.paths ?? [];
    while (bundle.paths.length < count) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      bundle.root.appendChild(path);
      bundle.paths.push(path);
    }
  }

  _hexToRgb(color = '#ffffff') {
    const normalized = `${color}`.replace('#', '').trim();
    const full = normalized.length === 3
      ? normalized.split('').map((part) => `${part}${part}`).join('')
      : normalized.padStart(6, '0').slice(-6);
    return {
      r: Number.parseInt(full.slice(0, 2), 16),
      g: Number.parseInt(full.slice(2, 4), 16),
      b: Number.parseInt(full.slice(4, 6), 16),
    };
  }

  _mixColor(colorA, colorB, t = 0.5, alpha = 1) {
    const a = this._hexToRgb(colorA);
    const b = this._hexToRgb(colorB);
    const clamped = THREE.MathUtils.clamp(t, 0, 1);
    const r = Math.round(a.r + (b.r - a.r) * clamped);
    const g = Math.round(a.g + (b.g - a.g) * clamped);
    const blue = Math.round(a.b + (b.b - a.b) * clamped);
    return `rgba(${r}, ${g}, ${blue}, ${alpha})`;
  }

  _applyTrailSegment(path, start, end, stroke, strokeWidth, filter, opacity) {
    path.setAttribute('d', `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} L ${end.x.toFixed(1)} ${end.y.toFixed(1)}`);
    path.setAttribute('stroke', stroke);
    path.setAttribute('stroke-width', `${strokeWidth}`);
    path.style.filter = filter;
    path.style.opacity = `${opacity}`;
    path.style.display = 'block';
  }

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
    if (!Array.isArray(pointsWorld) || pointsWorld.length === 0) return [];
    const points = [];
    for (const worldPoint of pointsWorld) {
      const projected = this._worldToScreen(worldPoint, camera);
      if (!projected) continue;
      points.push(projected);
    }
    return points;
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
    if (!this._knockbackTrailOverlay || !camera) return;
    this._syncKnockbackTrailViewport();
    const projected = this._compressTrailPoints(this._projectTrailPoints(pointsWorld, camera));
    if (projected.length < 2) {
      this.clearKnockbackTrail(entityId);
      return;
    }
    const bundle = this._ensureKnockbackTrailPath(entityId);
    if (!bundle) return;

    const startColor = options.startColor ?? options.color ?? '#f4f6ff';
    const midColor = options.midColor ?? options.color ?? '#f4f6ff';
    const endColor = options.endColor ?? options.color ?? '#dff8ff';
    const glow = options.glow ?? 'rgba(244,246,255,0.52)';
    const strokeWidth = Number.isFinite(options.width) ? options.width : 3.5;
    const burst = Number.isFinite(options.burst) ? options.burst : 1;
    const opacity = THREE.MathUtils.clamp(options.opacity ?? 0.94, 0.05, 1);

    const segments = Math.max(1, projected.length - 1);
    const requiredPaths = segments * TRAIL_LAYERS_PER_SEGMENT;
    this._ensureTrailPathPool(bundle, requiredPaths);
    for (let index = 0; index < segments; index++) {
      const start = projected[index];
      const end = projected[index + 1];
      const t = segments <= 1 ? 0 : index / (segments - 1);
      const taper = 2 - t;
      const color = t < 0.45
        ? this._mixColor(startColor, midColor, t / 0.45, 1)
        : this._mixColor(midColor, endColor, (t - 0.45) / 0.55, 1);
      const baseIndex = index * TRAIL_LAYERS_PER_SEGMENT;
      this._applyTrailSegment(
        bundle.paths[baseIndex],
        start,
        end,
        color,
        strokeWidth * taper * burst * 1.5,
        'none', /* Убрали все фильтры для радикальной оптимизации! */
        opacity * 0.8
      );
    }

    for (let index = requiredPaths; index < (bundle.paths?.length ?? 0); index++) {
      const path = bundle.paths[index];
      path.style.display = 'none';
    }

    bundle.root.style.mixBlendMode = 'screen';
  }

  clearKnockbackTrail(entityId) {
    if (!this._knockbackTrailPaths) return;
    const key = String(entityId);
    const bundle = this._knockbackTrailPaths.get(key);
    if (!bundle) return;
    bundle.root.remove();
    this._knockbackTrailPaths.delete(key);
  }

  clearKnockbackTrails() {
    if (!this._knockbackTrailPaths) return;
    for (const bundle of this._knockbackTrailPaths.values()) {
      bundle.root.remove();
    }
    this._knockbackTrailPaths.clear();
  }

  showDamageNumber(worldPos, amount, type, camera) {
    const screenPos = this._worldToScreen(worldPos, camera);
    if (!screenPos) return;

    const el = document.createElement('div');
    el.className = 'damage-number';
    el.textContent = type === 'heal' ? `+${Math.round(amount)}` : `-${Math.round(amount)}`;

    const colors = { self: COLOR_DAMAGE_SELF, splash: COLOR_DAMAGE_SPLASH, direct: COLOR_DAMAGE_DIRECT, heal: COLOR_HEAL };
    el.style.color = colors[type] || COLOR_DAMAGE_DIRECT;
    el.style.left = screenPos.x + 'px';
    el.style.top = screenPos.y + 'px';
    el.style.fontSize = type === 'direct' ? '40px' : type === 'heal' ? '34px' : '32px';
    el.style.fontWeight = '900';
    el.style.letterSpacing = '0.4px';
    el.style.textShadow = '0 2px 10px rgba(0,0,0,0.72), 0 0 18px currentColor';
    el.style.transform = 'translate(-50%, -50%)';

    this._hud.appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }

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
    const presets = {
      capture: {
        fontSize: '30px',
        fontWeight: '900',
        letterSpacing: '0.5px',
        padding: '14px 22px',
        radius: '22px',
        background: 'linear-gradient(145deg, rgba(54, 40, 26, 0.56), rgba(16, 26, 38, 0.52), rgba(74, 28, 26, 0.46))',
        border: '1px solid rgba(240,221,182,0.24)',
        shadow: `0 0 22px ${glowColor}, 0 12px 30px rgba(0,0,0,0.24)`,
        duration: 2400,
      },
      commentary: {
        fontSize: '24px',
        fontWeight: '850',
        letterSpacing: '0.35px',
        padding: '12px 18px',
        radius: '18px',
        background: 'linear-gradient(145deg, rgba(54, 40, 26, 0.5), rgba(16, 26, 38, 0.46), rgba(74, 28, 26, 0.42))',
        border: '1px solid rgba(240,221,182,0.22)',
        shadow: `0 0 18px ${glowColor}, 0 8px 24px rgba(0,0,0,0.22)`,
        duration: 2200,
      },
      'round-win': {
        fontSize: '42px',
        fontWeight: '950',
        letterSpacing: '1.1px',
        padding: '16px 24px',
        radius: '24px',
        background: 'linear-gradient(145deg, rgba(62,46,24,0.68), rgba(18,26,38,0.56), rgba(74,32,24,0.48))',
        border: '1px solid rgba(255,230,120,0.44)',
        shadow: '0 0 30px rgba(255,220,112,0.48), 0 16px 40px rgba(0,0,0,0.28)',
        duration: 2600,
      },
      'round-up': {
        fontSize: '28px',
        fontWeight: '900',
        letterSpacing: '0.8px',
        padding: '14px 20px',
        radius: '20px',
        background: 'linear-gradient(145deg, rgba(62,46,24,0.64), rgba(18,26,38,0.56), rgba(74,32,24,0.44))',
        border: '1px solid rgba(255,210,110,0.42)',
        shadow: '0 0 24px rgba(255,201,94,0.42), 0 14px 32px rgba(0,0,0,0.25)',
        duration: 2400,
      },
      'round-loss': {
        fontSize: '26px',
        fontWeight: '900',
        letterSpacing: '0.7px',
        padding: '14px 20px',
        radius: '20px',
        background: 'linear-gradient(145deg, rgba(54,38,24,0.62), rgba(18,26,38,0.56), rgba(90,34,34,0.48))',
        border: '1px solid rgba(224,124,106,0.36)',
        shadow: '0 0 22px rgba(255,110,140,0.34), 0 12px 30px rgba(0,0,0,0.24)',
        duration: 2400,
      },
      mastery: {
        fontSize: '32px',
        fontWeight: '950',
        letterSpacing: '0.95px',
        padding: '16px 24px',
        radius: '24px',
        background: 'linear-gradient(145deg, rgba(62,46,24,0.76), rgba(18,26,38,0.6), rgba(74,32,24,0.52))',
        border: '1px solid rgba(255,227,134,0.52)',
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
      'backdrop-filter:blur(16px) saturate(118%)',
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
    coin.style.cssText = [
      'position:fixed',
      'left:50%',
      'top:50%',
      'width:88px',
      'height:88px',
      'border-radius:999px',
      'transform:translate(-50%, -50%) scale(0.72)',
      'background:radial-gradient(circle at 30% 28%, #fff6be 0%, #ffe482 16%, #ffc93c 44%, #c38212 76%, #6c3e05 100%)',
      'border:2px solid rgba(255,241,173,0.88)',
      'box-shadow:0 0 42px rgba(255,215,96,0.72), inset 0 0 0 3px rgba(255,255,255,0.22)',
      'z-index:10020',
      'pointer-events:none',
      'transition:transform 900ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 900ms ease',
    ].join(';');
    coin.innerHTML = '<div style="position:absolute;inset:10px;border-radius:999px;border:2px solid rgba(140,82,6,0.3)"></div><div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(110,58,0,0.92);font:900 30px/1 system-ui,sans-serif">WIN</div>';
    document.body.appendChild(coin);

    requestAnimationFrame(() => {
      coin.style.transform = 'translate(-50%, -50%) scale(1.04)';
    });

    setTimeout(() => {
      const targetRect = targetSlot.getBoundingClientRect();
      const dx = targetRect.left + targetRect.width * 0.5 - window.innerWidth * 0.5;
      const dy = targetRect.top + targetRect.height * 0.5 - window.innerHeight * 0.5;
      coin.style.opacity = '0.92';
      coin.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.34)`;
    }, 820);

    setTimeout(() => {
      coin.remove();
      this.updateRoundProgress(safeSlotIndex + 1, total, clearCounts);
      targetSlot.style.transform = 'scale(1.18)';
      setTimeout(() => {
        targetSlot.style.transform = 'scale(1)';
      }, 180);
      if (reachedMastery) {
        this.showMasteryCelebration();
      }
    }, 1740);
  }

  showMasteryCelebration() {
    if (!this._masteryOverlay) return;
    if (this._masteryOverlay.style.display === 'flex') return;
    this._masteryOverlay.style.display = 'flex';
    this._masteryOverlay.innerHTML = [
      '<div style="padding:26px 32px;border-radius:30px;background:linear-gradient(135deg, rgba(46,22,4,0.9), rgba(16,8,2,0.72));border:1px solid rgba(255,226,128,0.72);box-shadow:0 26px 70px rgba(0,0,0,0.35), 0 0 36px rgba(255,213,102,0.28)">',
      '<div style="color:#fff3c2;font:950 74px/0.92 system-ui,sans-serif;letter-spacing:1.5px;text-shadow:0 0 28px rgba(255,220,122,0.55), 0 4px 16px rgba(0,0,0,0.5)">ARENA<br/>MASTER</div>',
      '<div style="margin-top:16px;color:#ffe8a1;font:900 26px/1.15 system-ui,sans-serif">You reached perfection. Casual chaos mastered.</div>',
      '<div style="margin-top:10px;color:rgba(255,243,204,0.82);font:800 18px/1.35 system-ui,sans-serif">Every coin locked in. Every round conquered.</div>',
      '</div>',
    ].join('');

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

    setTimeout(() => {
      if (this._masteryOverlay) {
        this._masteryOverlay.style.display = 'none';
        this._masteryOverlay.innerHTML = '';
      }
    }, 3800);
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

  _esc(str) {
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  hide() {
    this._hud.style.opacity = '0';
    this.hideCloudDanger();
    this.clearKnockbackTrails();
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

  _updateDamageNumbers(camera) {
    if (!camera || this._damageNumbers.length === 0) return;

    const now = performance.now();
    let writeIndex = 0;
    for (let i = 0; i < this._damageNumbers.length; i++) {
      const popup = this._damageNumbers[i];
      if (!popup?.el || now >= popup.expiresAt || !popup.el.isConnected) {
        popup?.el?.remove();
        continue;
      }

      const anchorPos = popup.anchor?.position ?? popup.anchor;
      const worldPos = popup.anchor?.position
        ? this._tmpPopupWorldPos.copy(popup.anchor.position).setY(popup.anchor.position.y + (popup.worldOffsetY ?? 0))
        : anchorPos;
      const screenPos = this._worldToScreen(worldPos, camera);
      if (screenPos) {
        popup.el.style.left = screenPos.x + 'px';
        popup.el.style.top = (screenPos.y - popup.offsetY) + 'px';
      }

      this._damageNumbers[writeIndex++] = popup;
    }
    this._damageNumbers.length = writeIndex;
  }
}
