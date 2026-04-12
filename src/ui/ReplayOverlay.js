export class ReplayOverlay {
  constructor() {
    this._overlay = document.getElementById('replay-overlay');
    this._text = document.getElementById('replay-text');
    this._timer = 0;
    this._active = false;
  }

  show(text) {
    this._text.textContent = text;
    this._overlay.classList.add('active');
    this._active = true;
    this._timer = 0;

    // re-trigger animation
    this._text.style.animation = 'none';
    requestAnimationFrame(() => {
      this._text.style.animation = '';
    });
  }

  hide() {
    this._overlay.classList.remove('active');
    this._active = false;
  }

  get isActive() {
    return this._active;
  }
}
