import * as THREE from 'three';
import { COLOR_DAMAGE_SELF, COLOR_DAMAGE_SPLASH, COLOR_DAMAGE_DIRECT, COLOR_HEAL } from '../constants.js';

export class HUD {
  constructor(renderer) {
    this._renderer = renderer;
    this._killFeed = document.getElementById('kill-feed');
    this._healthBar = document.getElementById('health-bar');
    this._momentumBar = document.getElementById('momentum-bar');
    this._statKills = document.getElementById('stat-kills');
    this._statDeaths = document.getElementById('stat-deaths');
    this._statStreak = document.getElementById('stat-streak');
    this._statTuning = document.getElementById('stat-tuning');
    this._roundTimer = document.getElementById('round-timer');
    this._hud = document.getElementById('hud');
    this._damageNumbers = [];
    this._tmpPopupWorldPos = new THREE.Vector3();
    this._createTeamObjectives();
    this._createPointerLockHint();
  }

  _createTeamObjectives() {
    this._teamObjectives = document.createElement('div');
    this._teamObjectives.style.cssText = [
      'position:fixed',
      'top:16px',
      'left:50%',
      'transform:translateX(-50%)',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'gap:10px',
      'z-index:110',
      'padding:15px 22px 18px',
      'border-radius:18px',
      'background:linear-gradient(180deg, rgba(11,18,34,0.88), rgba(9,14,28,0.72))',
      'border:1px solid rgba(170,220,255,0.22)',
      'box-shadow:0 10px 30px rgba(0,0,0,0.28), 0 0 24px rgba(90,180,255,0.10)',
      'backdrop-filter:blur(8px)',
    ].join(';');

    const title = document.createElement('div');
    title.textContent = 'CAUGHT BY CLOUD';
    title.style.cssText = 'color:#eaf6ff;font-size:15px;font-weight:900;letter-spacing:2.1px;text-shadow:0 0 12px rgba(120,200,255,0.42)';
    this._teamObjectives.appendChild(title);

    const subtitle = document.createElement('div');
    subtitle.textContent = 'Enemy team and your team this round';
    subtitle.style.cssText = 'color:rgba(220,236,255,0.88);font-size:13px;font-weight:700;letter-spacing:0.3px';
    this._teamObjectives.appendChild(subtitle);

    const scoreRow = document.createElement('div');
    scoreRow.style.cssText = 'display:flex;align-items:baseline;gap:18px;justify-content:center;flex-wrap:wrap';

    const scoreLine = document.createElement('div');
    scoreLine.textContent = 'SCORE 0/0';
    scoreLine.style.cssText = 'color:#ffd978;font-size:26px;font-weight:900;letter-spacing:0.9px;line-height:1;transition:transform 0.18s ease, filter 0.18s ease, text-shadow 0.18s ease';
    scoreRow.appendChild(scoreLine);
    this._objectiveScoreEl = scoreLine;

    this._teamObjectives.appendChild(scoreRow);
    this._objectiveScoreValue = 0;
    this._objectiveBestValue = 0;
    this._objectiveScorePulseTimer = null;

    const diamondsCol = document.createElement('div');
    diamondsCol.style.cssText = 'display:flex;flex-direction:column;align-items:stretch;gap:12px;padding-top:6px;min-width:260px';

    this._teamDiamonds = [];
    for (let i = 0; i < 2; i++) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:14px';

      const left = document.createElement('div');
      left.style.cssText = 'display:flex;align-items:center;gap:12px';

      const diamond = document.createElement('div');
      diamond.style.cssText = [
        'width:24px',
        'height:24px',
        'transform:rotate(45deg)',
        'border:3px solid rgba(255,255,255,0.28)',
        'background:rgba(255,255,255,0.02)',
        'box-shadow:inset 0 0 12px rgba(255,255,255,0.06)',
        'transition:all 0.22s ease',
        'flex:0 0 auto',
      ].join(';');

      const label = document.createElement('div');
      label.style.cssText = 'color:#dcecff;font-size:14px;font-weight:800;letter-spacing:0.2px';

      const count = document.createElement('div');
      count.style.cssText = 'color:#f7fbff;font-size:20px;font-weight:900;letter-spacing:0.6px;font-variant-numeric:tabular-nums';

      left.appendChild(diamond);
      left.appendChild(label);
      row.appendChild(left);
      row.appendChild(count);
      diamondsCol.appendChild(row);
      this._teamDiamonds.push({ diamond, label, count });
    }
    this._teamObjectives.appendChild(diamondsCol);
    this._hud.appendChild(this._teamObjectives);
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
      'color:#ecf8ff',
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

  updateCloudCatchSummary(summary) {
    if(!this._teamDiamonds) this._createTeamObjectives();

    const rows = [
      {
        index: 0,
        label: 'Enemy team',
        count: `${summary.enemyCaptured}/${summary.enemyTotal}`,
        colorHex: summary.enemyColor,
      },
      {
        index: 1,
        label: 'Your team',
        count: `${summary.playerCaptured}/${summary.playerTotal}`,
        colorHex: summary.playerColor,
      },
    ];

    for (const row of rows) {
      const entry = this._teamDiamonds[row.index];
      if (!entry) continue;
      const { diamond, label, count } = entry;
      label.textContent = row.label;
      count.textContent = row.count;

      const colorHex = row.colorHex;
      const rgb = [
        (colorHex >> 16) & 255,
        (colorHex >> 8) & 255,
        colorHex & 255,
      ].join(',');

      diamond.style.opacity = '1';
      diamond.style.background = `rgba(${rgb}, 0.16)`;
      diamond.style.borderColor = `rgba(${rgb}, 0.88)`;
      diamond.style.boxShadow = `0 0 18px rgba(${rgb}, 0.26), inset 0 0 10px rgba(255,255,255,0.18)`;
      diamond.style.transform = 'rotate(45deg) scale(1)';
    }
  }

  update(player, camera, cloud, wind = null, scoring = null) {
    if (!player) return;

    // health bar
    const hp = Math.max(0, player.health) / player.maxHealth * 100;
    this._healthBar.style.width = hp + '%';

    // health bar color
    if (hp > 60) this._healthBar.style.background = 'linear-gradient(90deg, #44ff44, #88ff44)';
    else if (hp > 30) this._healthBar.style.background = 'linear-gradient(90deg, #ffaa00, #ffcc44)';
    else this._healthBar.style.background = 'linear-gradient(90deg, #ff2222, #ff6644)';

    // momentum bar
    this._momentumBar.style.width = (player.chargeLevel * 100) + '%';
    if (player.chargeLevel > 0.8) {
      this._momentumBar.style.background = 'linear-gradient(90deg, #ff44ff, #ffff44)';
    } else {
      this._momentumBar.style.background = 'linear-gradient(90deg, #8844ff, #ff44ff)';
    }

    // stats
    if (cloud) {
      if (cloud.health <= 0) this._statKills.textContent = 'DEAD';
      else this._statKills.textContent = `${Math.round((cloud.health / cloud.maxHealth) * 100)} | ${cloud.tail.length}`;
    }

    if (this._statTuning) {
      const cloudStats = cloud?.getRuntimeStats?.() ?? null;
      const windStats = wind?.getRuntimeStats?.() ?? null;
      const cloudAggro = cloud?._currentAggression ?? cloudStats?.aggressionMax ?? 0;
      const speed = cloudStats?.speed ?? 0;
      const catchDia = cloudStats?.captureDiameter ?? 0;
      const fanLift = windStats?.liftMultiplier ?? 0;
      const fanPower = windStats?.strongestFan ?? 0;
      this._statTuning.textContent = `Cloud aggr ${cloudAggro.toFixed(2)} | speed ${speed.toFixed(1)} | catch ${catchDia.toFixed(1)} | fan lift x${fanLift.toFixed(2)} | fan ${fanPower.toFixed(1)}`;
    }

    // Round timer + score
    if (this._roundTimer && scoring) {
      const t = scoring.roundTime;
      const mins = Math.floor(t / 60);
      const secs = Math.floor(t % 60);
      const pad = secs < 10 ? '0' : '';
      this._roundTimer.textContent = `${mins}:${pad}${secs}`;
    }

    if (scoring) {
      this.updateObjectiveScore(scoring.score, scoring.getBestScore(), false);
    }

    // update floating damage numbers
    this._updateDamageNumbers(camera);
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

  showScoreDelta(anchor, amount, color, camera) {
    const anchorPos = anchor?.position ?? anchor;
    const screenPos = this._worldToScreen(anchorPos, camera);
    if (!screenPos) return;

    const el = document.createElement('div');
    el.className = 'damage-number';
    el.textContent = amount >= 0 ? `+${Math.round(amount)}` : `${Math.round(amount)}`;
    el.style.color = color || '#ffd978';
    el.style.left = screenPos.x + 'px';
    el.style.top = (screenPos.y - 54) + 'px';
    el.style.fontSize = '36px';
    el.style.fontWeight = '900';
    el.style.letterSpacing = '0.6px';
    el.style.textShadow = '0 2px 10px rgba(0,0,0,0.72), 0 0 22px currentColor';
    el.style.transform = 'translate(-50%, -50%)';
    el.style.zIndex = '24';
    el.style.padding = '4px 10px';
    el.style.borderRadius = '999px';
    el.style.background = 'rgba(8, 12, 20, 0.62)';
    el.style.border = `1px solid ${color || '#ffd978'}`;
    el.style.boxShadow = `0 0 18px ${color || '#ffd978'}44`;

    this._hud.appendChild(el);
    this._damageNumbers.push({
      el,
      anchor,
      expiresAt: performance.now() + 1000,
      offsetY: 0,
      worldOffsetY: 1.35,
    });
  }

  showKillFeed(killerName, victimName) {
    const el = document.createElement('div');
    el.className = 'kill-entry';
    el.innerHTML = `<span style="color:#ff8888">${this._esc(killerName)}</span> → <span style="color:#aaaaaa">${this._esc(victimName)}</span>`;
    this._killFeed.appendChild(el);
    setTimeout(() => el.remove(), 3500);
    // trim kill feed
    while (this._killFeed.children.length > 5) {
      this._killFeed.removeChild(this._killFeed.firstChild);
    }
  }

  /** Soft center-screen alert for notable arena events */
  showCaptureAlert(message, color = '#dbe9ff') {
    if (!this._captureAlertContainer) {
      const c = document.createElement('div');
      c.style.cssText = 'position:absolute;top:28%;left:50%;transform:translateX(-50%);pointer-events:none;z-index:30;text-align:center';
      this._hud.appendChild(c);
      this._captureAlertContainer = c;
    }
    const el = document.createElement('div');
    const glowColor = `${color}55`;
    el.style.cssText = [
      `color:${color}`,
      'font-size:24px',
      'font-weight:800',
      `text-shadow:0 0 16px ${glowColor},0 2px 6px rgba(0,0,0,0.65)`,
      'letter-spacing:0.6px',
      'white-space:nowrap',
      'padding:10px 16px',
      'border-radius:999px',
      'background:rgba(8,12,20,0.32)',
      `border:1px solid ${glowColor}`,
      'animation:capturePop 2s ease-out forwards',
    ].join(';');
    el.textContent = message;
    this._captureAlertContainer.appendChild(el);
    setTimeout(() => el.remove(), 2200);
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

  updateObjectiveScore(score, bestScore = 0, emphasize = false) {
    if (!this._objectiveScoreEl) return;
    const rounded = Math.round(score || 0);
    if (rounded !== this._objectiveScoreValue) {
      this._objectiveScoreValue = rounded;
      emphasize = true;
    }
    const roundedBest = Math.round(bestScore || 0);
    if (roundedBest !== this._objectiveBestValue) {
      this._objectiveBestValue = roundedBest;
      emphasize = true;
    }
    this._objectiveScoreEl.textContent = `SCORE ${this._objectiveScoreValue}/${this._objectiveBestValue}`;
    if (!emphasize) return;

    this._objectiveScoreEl.style.transform = 'scale(1.14)';
    this._objectiveScoreEl.style.filter = 'brightness(1.28)';
    this._objectiveScoreEl.style.textShadow = '0 0 18px rgba(255,220,110,0.65)';
    clearTimeout(this._objectiveScorePulseTimer);
    this._objectiveScorePulseTimer = setTimeout(() => {
      this._objectiveScoreEl.style.transform = 'scale(1)';
      this._objectiveScoreEl.style.filter = 'brightness(1)';
      this._objectiveScoreEl.style.textShadow = 'none';
    }, 220);
  }

  _esc(str) {
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  hide() { this._hud.style.opacity = '0'; }
  show() { this._hud.style.opacity = '1'; }

  _worldToScreen(worldPos, camera) {
    if (!camera) return null;
    const v = worldPos.clone().project(camera);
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
