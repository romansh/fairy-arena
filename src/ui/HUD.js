import * as THREE from 'three';
import { COLOR_DAMAGE_SELF, COLOR_DAMAGE_SPLASH, COLOR_DAMAGE_DIRECT, COLOR_HEAL } from '../constants.js';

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
    this._createCloudCounter();
    this._createPointerLockHint();
    this._createAnnouncementLayer();
    this._createRoundProgress();
  }

  _createCloudCounter() {
    this._cloudCounter = document.createElement('div');
    this._cloudCounter.style.cssText = [
      'position:fixed',
      'top:22px',
      'left:22px',
      'z-index:131',
      'display:flex',
      'flex-direction:column',
      'align-items:flex-start',
      'gap:8px',
      'padding:12px 12px',
      'border-radius:18px',
      'background:rgba(10,14,24,0.66)',
      'border:1px solid rgba(170,218,255,0.24)',
      'box-shadow:0 20px 48px rgba(0,0,0,0.3)',
      'color:#c9ffdf',
      'font:800 12px/1 system-ui,sans-serif',
      'letter-spacing:0.6px',
      'backdrop-filter:blur(8px)',
      'pointer-events:none',
      `height:${this._getRoundPanelTargetHeight()}px`,
      'box-sizing:border-box',
    ].join(';');
    const title = document.createElement('div');
    title.textContent = 'Teams Alive';
    title.style.cssText = 'color:#ffe38d;text-transform:uppercase;font-size:11px;letter-spacing:1.25px';
    this._cloudCounter.appendChild(title);
    const teams = document.createElement('div');
    teams.style.cssText = 'display:flex;align-items:stretch;gap:12px;flex:1;min-height:0;width:100%';
    this._cloudTeams = teams;
    this._cloudCounter.appendChild(teams);
    this._cloudAlly = this._createTeamCounterRow('Allies');
    this._cloudEnemy = this._createTeamCounterRow('Enemies');
    teams.append(this._cloudAlly.row, this._cloudEnemy.row);
    this._hud.appendChild(this._cloudCounter);
  }

  _getRoundPanelTargetHeight(total = 10) {
    return 24 + 15 + total * 26 + total * 8;
  }

  _syncCloudCounterHeight(total = 10) {
    if (!this._cloudCounter || !this._cloudTeams) return;
    const measuredHeight = Math.max(
      Math.round(this._roundProgress?.getBoundingClientRect?.().height ?? 0),
      Math.round(this._roundProgress?.offsetHeight ?? 0),
    );
    const targetHeight = Math.max(this._getRoundPanelTargetHeight(total), measuredHeight);
    this._cloudCounter.style.height = `${targetHeight}px`;
    this._cloudTeams.style.height = `${Math.max(0, targetHeight - 46)}px`;
  }

  _createTeamCounterRow(label) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;flex:1;flex-direction:column;align-items:center;gap:6px;min-width:56px;min-height:0';

    const name = document.createElement('span');
    name.textContent = label;
    name.style.cssText = 'font:800 11px/1 system-ui,sans-serif;text-transform:uppercase;letter-spacing:0.5px';

    const chips = document.createElement('div');
    chips.style.cssText = 'display:flex;flex:1;flex-direction:column;justify-content:space-between;align-items:center;gap:5px;min-height:0;width:100%';

    const count = document.createElement('span');
    count.style.cssText = 'font:900 12px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums';

    row.append(name, chips, count);
    return { row, name, chips, count };
  }

  _syncTeamCounterRow(target, { label, total, captured, alive, color }) {
    if (!target) return;
    target.name.textContent = label;
    target.name.style.color = color;
    target.count.textContent = `${alive}/${total}`;
    target.count.style.color = color;
    target.chips.style.justifyContent = total > 2 ? 'space-between' : 'center';

    while (target.chips.children.length < total) {
      const chip = document.createElement('div');
      chip.style.cssText = [
        'width:18px',
        'height:18px',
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

  _createAnnouncementLayer() {
    this._captureAlertContainer = document.createElement('div');
    this._captureAlertContainer.style.cssText = [
      'position:fixed',
      'top:22%',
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
      'top:22px',
      'right:22px',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'gap:8px',
      'padding:12px 10px',
      'border-radius:18px',
      'background:rgba(10,14,24,0.66)',
      'border:1px solid rgba(255,214,96,0.24)',
      'box-shadow:0 20px 48px rgba(0,0,0,0.3)',
      'backdrop-filter:blur(8px)',
      'z-index:131',
      'pointer-events:none',
    ].join(';');

    const label = document.createElement('div');
    label.textContent = 'Round Coins';
    label.style.cssText = 'color:#ffe9a8;font:900 11px/1 system-ui,sans-serif;letter-spacing:1.2px;text-transform:uppercase;margin-bottom:4px';
    this._roundProgress.appendChild(label);

    this._progressSlots = [];
    this._progressCounts = [];
    for (let index = 0; index < total; index++) {
      const slot = document.createElement('div');
      slot.style.cssText = [
        'position:relative',
        'width:26px',
        'height:26px',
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
        'right:-7px',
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
      this._roundProgress.appendChild(slot);
      this._progressSlots.push(slot);
      this._progressCounts.push(countBadge);
    }

    document.body.appendChild(this._roundProgress);
    this._syncCloudCounterHeight(total);
    this.updateRoundProgress(0, total, []);
  }

  updateCloudCatchSummary(summary = {}) {
    if (!this._cloudEnemy || !this._cloudAlly) return;
    const enemyTotal = Math.max(0, summary.enemyTotal ?? 0);
    const allyTotal = Math.max(0, summary.playerTotal ?? 0);
    const enemyCaptured = Math.max(0, summary.enemyCaptured ?? 0);
    const allyCaptured = Math.max(0, summary.playerCaptured ?? 0);
    const enemyAlive = Math.max(0, Math.round(summary.enemyAlive ?? (enemyTotal - enemyCaptured)));
    const allyAlive = Math.max(0, Math.round(summary.playerAlive ?? (allyTotal - allyCaptured)));
    const enemyColor = `#${(summary.enemyColor ?? 0xffffff).toString(16).padStart(6, '0')}`;
    const allyColor = `#${(summary.playerColor ?? 0xffffff).toString(16).padStart(6, '0')}`;
    this._syncTeamCounterRow(this._cloudEnemy, { label: 'Enemies', total: enemyTotal, captured: enemyCaptured, alive: enemyAlive, color: enemyColor });
    this._syncTeamCounterRow(this._cloudAlly, { label: 'Allies', total: allyTotal, captured: allyCaptured, alive: allyAlive, color: allyColor });
  }

  updateRoundProgress(completed = 0, total = 10, clearCounts = []) {
    if (!this._progressSlots?.length) return;
    this._syncCloudCounterHeight(total);
    for (let index = 0; index < this._progressSlots.length; index++) {
      const active = index < completed && index < total;
      const count = Math.max(0, Math.round(clearCounts?.[index] ?? 0));
      const current = index === Math.min(completed, total - 1);
      this._progressSlots[index].style.opacity = active ? '1' : '0.55';
      this._progressSlots[index].style.transform = active ? 'scale(1)' : 'scale(0.92)';
      this._progressSlots[index].style.borderColor = active ? 'rgba(255,233,136,0.96)' : 'rgba(255,223,132,0.3)';
      this._progressSlots[index].style.background = active
        ? 'radial-gradient(circle at 32% 30%, #fff4b0, #ffd54a 42%, #b4780f 78%, #5b3605 100%)'
        : 'radial-gradient(circle at 32% 30%, rgba(255,255,255,0.1), rgba(98,78,24,0.28) 45%, rgba(32,24,8,0.8) 100%)';
      this._progressSlots[index].style.boxShadow = active
        ? '0 0 20px rgba(255,214,84,0.48), inset 0 0 0 1px rgba(255,255,255,0.22)'
        : (current && count > 0)
          ? '0 0 16px rgba(255,192,94,0.22), inset 0 0 0 1px rgba(255,255,255,0.08)'
          : 'inset 0 0 0 1px rgba(255,255,255,0.04)';
      const badge = this._progressCounts?.[index] ?? null;
      if (badge) {
        badge.style.display = count > 0 ? 'flex' : 'none';
        badge.textContent = count > 0 ? `${count}` : '';
        badge.style.background = current && !active ? 'rgba(36,22,10,0.96)' : 'rgba(12,18,28,0.92)';
        badge.style.borderColor = current && !active ? 'rgba(255,194,112,0.62)' : 'rgba(255,231,140,0.38)';
        badge.style.color = current && !active ? '#ffd796' : '#ffe8a1';
      }
    }
  }

  update(player, camera, cloud, wind = null) {
    if (!player) return;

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

  showScoreDelta() {}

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
        padding: '14px 20px',
        radius: '22px',
        background: 'linear-gradient(135deg, rgba(16,24,40,0.78), rgba(20,12,28,0.52))',
        border: `1px solid ${glowColor}`,
        shadow: `0 0 22px ${glowColor}, 0 12px 30px rgba(0,0,0,0.24)`,
        duration: 2400,
      },
      commentary: {
        fontSize: '24px',
        fontWeight: '850',
        letterSpacing: '0.35px',
        padding: '12px 18px',
        radius: '18px',
        background: 'rgba(10,14,24,0.7)',
        border: `1px solid ${glowColor}`,
        shadow: `0 0 18px ${glowColor}, 0 8px 24px rgba(0,0,0,0.22)`,
        duration: 2200,
      },
      'round-win': {
        fontSize: '42px',
        fontWeight: '950',
        letterSpacing: '1.1px',
        padding: '16px 24px',
        radius: '24px',
        background: 'linear-gradient(135deg, rgba(22,26,10,0.82), rgba(54,28,8,0.58))',
        border: '1px solid rgba(255,230,120,0.7)',
        shadow: '0 0 30px rgba(255,220,112,0.48), 0 16px 40px rgba(0,0,0,0.28)',
        duration: 2600,
      },
      'round-up': {
        fontSize: '28px',
        fontWeight: '900',
        letterSpacing: '0.8px',
        padding: '14px 20px',
        radius: '20px',
        background: 'linear-gradient(135deg, rgba(40,22,8,0.8), rgba(18,20,38,0.58))',
        border: '1px solid rgba(255,210,110,0.62)',
        shadow: '0 0 24px rgba(255,201,94,0.42), 0 14px 32px rgba(0,0,0,0.25)',
        duration: 2400,
      },
      'round-loss': {
        fontSize: '26px',
        fontWeight: '900',
        letterSpacing: '0.7px',
        padding: '14px 20px',
        radius: '20px',
        background: 'linear-gradient(135deg, rgba(34,10,18,0.82), rgba(16,18,26,0.62))',
        border: '1px solid rgba(255,130,150,0.48)',
        shadow: '0 0 22px rgba(255,110,140,0.34), 0 12px 30px rgba(0,0,0,0.24)',
        duration: 2400,
      },
      mastery: {
        fontSize: '32px',
        fontWeight: '950',
        letterSpacing: '0.95px',
        padding: '16px 24px',
        radius: '24px',
        background: 'linear-gradient(135deg, rgba(54,26,8,0.9), rgba(30,10,0,0.72))',
        border: '1px solid rgba(255,227,134,0.82)',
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
    const targetSlot = this._progressSlots?.[slotIndex] ?? null;
    if (!targetSlot) {
      this.updateRoundProgress(slotIndex + 1, total, clearCounts);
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
      'transform:translate(-50%, -50%) scale(0.72) rotate(0deg)',
      'background:radial-gradient(circle at 30% 28%, #fff6be 0%, #ffe482 16%, #ffc93c 44%, #c38212 76%, #6c3e05 100%)',
      'border:2px solid rgba(255,241,173,0.88)',
      'box-shadow:0 0 42px rgba(255,215,96,0.72), inset 0 0 0 3px rgba(255,255,255,0.22)',
      'z-index:10020',
      'pointer-events:none',
      'transition:transform 900ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 900ms ease',
    ].join(';');
    coin.innerHTML = '<div style="position:absolute;inset:10px;border-radius:999px;border:2px solid rgba(140,82,6,0.3)"></div><div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(110,58,0,0.92);font:900 34px/1 system-ui,sans-serif">$</div>';
    document.body.appendChild(coin);

    requestAnimationFrame(() => {
      coin.style.transform = 'translate(-50%, -50%) scale(1.04) rotate(180deg)';
    });

    setTimeout(() => {
      const targetRect = targetSlot.getBoundingClientRect();
      const dx = targetRect.left + targetRect.width * 0.5 - window.innerWidth * 0.5;
      const dy = targetRect.top + targetRect.height * 0.5 - window.innerHeight * 0.5;
      coin.style.opacity = '0.92';
      coin.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.34) rotate(840deg)`;
    }, 820);

    setTimeout(() => {
      coin.remove();
      this.updateRoundProgress(slotIndex + 1, total, clearCounts);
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
