export class ScreenEffects {
  constructor() {
    this._overlay = document.createElement('div');
    this._overlay.style.cssText = [
      'position:fixed', 'inset:0', 'pointer-events:none', 'z-index:15',
      'transition:box-shadow 0.15s ease, opacity 0.2s ease',
    ].join(';');
    document.body.appendChild(this._overlay);
    this._damageBursts = [];
    this._pulse = 0;
  }

  triggerDamage(intensity = 1, direction = 'center') {
    const nextAlpha = 0.18 + Math.min(1, Math.max(0, intensity)) * 0.42;
    this._damageBursts.push({
      alpha: nextAlpha,
      life: 1,
      direction: this._normalizeDirection(direction),
    });
    while (this._damageBursts.length > 6) {
      this._damageBursts.shift();
    }
  }

  update() {
    for (const burst of this._damageBursts) {
      burst.life = Math.max(0, burst.life - 0.22);
    }
    this._damageBursts = this._damageBursts.filter((burst) => burst.life > 0.01);
    this._pulse += 0.012;
    this._apply();
  }

  _normalizeDirection(direction) {
    switch (direction) {
      case 'left':
      case 'right':
      case 'top':
      case 'bottom':
      case 'center':
        return direction;
      default:
        return 'center';
    }
  }

  _buildDirectionalShadow(direction, alpha) {
    switch (direction) {
      case 'left':
        return `inset 220px 0 160px -120px rgba(255,72,72,${alpha})`;
      case 'right':
        return `inset -220px 0 160px -120px rgba(255,72,72,${alpha})`;
      case 'top':
        return `inset 0 210px 150px -120px rgba(255,72,72,${alpha})`;
      case 'bottom':
        return `inset 0 -210px 150px -120px rgba(255,72,72,${alpha})`;
      default:
        return `inset 0 0 96px 36px rgba(255,72,72,${alpha})`;
    }
  }

  _apply() {
    const shadows = [];
    this._overlay.style.opacity = this._damageBursts.length > 0 ? '1' : '0';
    this._overlay.style.background = 'none';
    for (const burst of this._damageBursts) {
      const a = (burst.alpha * burst.life).toFixed(2);
      shadows.push(this._buildDirectionalShadow(burst.direction, a));
    }
    this._overlay.style.boxShadow = shadows.length > 0 ? shadows.join(', ') : 'none';
  }

  _clear() {
    this._damageBursts = [];
    this._overlay.style.boxShadow = 'none';
    this._overlay.style.background = 'none';
  }
}
