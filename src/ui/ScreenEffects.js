/**
 * Screen edge glow effects:
 * - Green galo when crystal speed boost is active (fades over duration)
 * - Blue galo when player is frozen by a hit
 */
export class ScreenEffects {
  constructor() {
    this._overlay = document.createElement('div');
    this._overlay.style.cssText = [
      'position:fixed', 'inset:0', 'pointer-events:none', 'z-index:15',
      'transition:box-shadow 0.15s ease',
    ].join(';');
    document.body.appendChild(this._overlay);
    this._greenAlpha = 0;
    this._blueAlpha = 0;
  }

  update(player) {
    if (!player) { this._clear(); return; }

    const now = performance.now();

    // Green glow: crystal speed boost
    if (player._speedBoostUntil && now < player._speedBoostUntil) {
      const remaining = (player._speedBoostUntil - now) / 1000;
      const total = (player._speedBoostMul > 1 ? 5 : 1); // 5s default
      this._greenAlpha = Math.min(0.55, (remaining / total) * 0.55);
    } else {
      this._greenAlpha = Math.max(0, this._greenAlpha - 0.03);
    }

    // Blue glow: freeze
    if (player.freezeTimer > 0) {
      this._blueAlpha = Math.min(0.6, player.freezeTimer * 0.6);
    } else {
      this._blueAlpha = Math.max(0, this._blueAlpha - 0.04);
    }

    this._apply();
  }

  _apply() {
    const shadows = [];
    if (this._greenAlpha > 0.01) {
      const a = this._greenAlpha.toFixed(2);
      shadows.push(`inset 0 0 80px 30px rgba(34,255,102,${a})`);
    }
    if (this._blueAlpha > 0.01) {
      const a = this._blueAlpha.toFixed(2);
      shadows.push(`inset 0 0 90px 35px rgba(80,180,255,${a})`);
    }
    this._overlay.style.boxShadow = shadows.length > 0 ? shadows.join(', ') : 'none';
  }

  _clear() {
    this._greenAlpha = 0;
    this._blueAlpha = 0;
    this._overlay.style.boxShadow = 'none';
  }
}
