export class ScreenEffects {
  constructor() {
    this._overlay = document.createElement('div');
    this._overlay.style.cssText = [
      'position:fixed', 'inset:0', 'pointer-events:none', 'z-index:15',
      'transition:box-shadow 0.15s ease, opacity 0.2s ease',
    ].join(';');
    document.body.appendChild(this._overlay);
    this._damageAlpha = 0;
    this._pulse = 0;
  }

  triggerDamage(intensity = 1) {
    const nextAlpha = 0.18 + Math.min(1, Math.max(0, intensity)) * 0.42;
    this._damageAlpha = Math.max(this._damageAlpha, nextAlpha);
  }

  update() {
    this._damageAlpha = Math.max(0, this._damageAlpha - 0.045);
    this._pulse += 0.012;
    this._apply();
  }

  _apply() {
    const shadows = [];
    this._overlay.style.opacity = this._damageAlpha > 0.01 ? '1' : '0';
    this._overlay.style.background = 'none';
    if (this._damageAlpha > 0.01) {
      const a = this._damageAlpha.toFixed(2);
      shadows.push(`inset 0 0 96px 36px rgba(255,72,72,${a})`);
    }
    this._overlay.style.boxShadow = shadows.length > 0 ? shadows.join(', ') : 'none';
  }

  _clear() {
    this._damageAlpha = 0;
    this._overlay.style.boxShadow = 'none';
    this._overlay.style.background = 'none';
  }
}
