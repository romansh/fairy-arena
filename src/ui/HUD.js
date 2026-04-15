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
      this._roundTimer.textContent = `${mins}:${pad}${secs} | ${Math.round(scoring.score)} pts`;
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
    el.style.fontSize = type === 'direct' ? '24px' : '16px';

    this._hud.appendChild(el);
    setTimeout(() => el.remove(), 1000);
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

  _updateDamageNumbers() {
    // managed by CSS animations, auto cleanup via setTimeout
  }
}
