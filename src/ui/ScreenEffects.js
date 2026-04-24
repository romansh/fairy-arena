export class ScreenEffects {
  constructor() {
    this._overlay = document.createElement('div');
    this._overlay.style.cssText = [
      'position:fixed', 'inset:0', 'pointer-events:none', 'z-index:15',
      'mix-blend-mode:screen',
      'transition:box-shadow 0.15s ease, background 0.15s ease, opacity 0.2s ease',
    ].join(';');
    document.body.appendChild(this._overlay);
    this._halo = document.createElement('div');
    this._halo.style.cssText = [
      'position:fixed', 'inset:0', 'pointer-events:none', 'z-index:16',
      'transition:opacity 0.16s ease, background 0.12s ease',
      'mix-blend-mode:screen',
      'opacity:0',
    ].join(';');
    document.body.appendChild(this._halo);
    this._damageBursts = [];
    this._pulse = 0;
  }

  triggerDamage(intensity = 1, direction = 'center') {
    const nextAlpha = 0.28 + Math.min(1, Math.max(0, intensity)) * 0.56;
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
        return `inset 220px 0 160px -120px rgba(255,118,176,${alpha})`;
      case 'right':
        return `inset -220px 0 160px -120px rgba(255,118,176,${alpha})`;
      case 'top':
        return `inset 0 210px 150px -120px rgba(255,118,176,${alpha})`;
      case 'bottom':
        return `inset 0 -210px 150px -120px rgba(255,118,176,${alpha})`;
      default:
        return `inset 0 0 96px 36px rgba(255,118,176,${alpha})`;
    }
  }

  _apply() {
    const shadows = [];
    const haloGradients = [];
    let strongestBurst = null;
    this._overlay.style.opacity = this._damageBursts.length > 0 ? '1' : '0';
    this._overlay.style.background = 'none';
    for (const burst of this._damageBursts) {
      const a = (burst.alpha * burst.life).toFixed(2);
      shadows.push(this._buildDirectionalShadow(burst.direction, a));
      haloGradients.push(this._buildDirectionalHalo(burst.direction, Number(a)));
      if (!strongestBurst || burst.alpha * burst.life > strongestBurst.alpha * strongestBurst.life) {
        strongestBurst = burst;
      }
    }
    this._overlay.style.boxShadow = shadows.length > 0 ? shadows.join(', ') : 'none';
    if (haloGradients.length > 0) {
      const pulse = 0.42 + Math.sin(this._pulse) * 0.06;
      this._overlay.style.background = `radial-gradient(circle at 50% 50%, rgba(255,255,255,0) 24%, rgba(255,214,238,${pulse.toFixed(2)}) 62%, rgba(180,232,255,0.18) 100%)`;
    }

    if (haloGradients.length > 0) {
      const dominant = strongestBurst ? strongestBurst.alpha * strongestBurst.life : 0;
      this._halo.style.opacity = `${Math.min(1, 0.44 + dominant * 0.78)}`;
      this._halo.style.background = haloGradients.join(', ');
    } else {
      this._halo.style.opacity = '0';
      this._halo.style.background = 'none';
    }
  }

  _buildDirectionalHalo(direction, alpha) {
    const edge = Math.min(0.95, Math.max(0.05, alpha));
    const strong = `rgba(255,126,186,${(edge * 1.12).toFixed(2)})`;
    const mid = `rgba(147,223,255,${(edge * 0.52).toFixed(2)})`;
    const fade = 'rgba(255,126,186,0)';
    switch (direction) {
      case 'left':
        return `radial-gradient(85% 95% at 0% 50%, ${strong} 0%, ${mid} 30%, ${fade} 66%)`;
      case 'right':
        return `radial-gradient(85% 95% at 100% 50%, ${strong} 0%, ${mid} 30%, ${fade} 66%)`;
      case 'top':
        return `radial-gradient(95% 80% at 50% 0%, ${strong} 0%, ${mid} 30%, ${fade} 66%)`;
      case 'bottom':
        return `radial-gradient(95% 80% at 50% 100%, ${strong} 0%, ${mid} 30%, ${fade} 66%)`;
      default:
        return `radial-gradient(70% 70% at 50% 50%, ${strong} 0%, ${mid} 42%, ${fade} 74%)`;
    }
  }

  _clear() {
    this._damageBursts = [];
    this._overlay.style.boxShadow = 'none';
    this._overlay.style.background = 'none';
    this._halo.style.opacity = '0';
    this._halo.style.background = 'none';
  }
}
