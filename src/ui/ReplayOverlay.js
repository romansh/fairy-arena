export class ReplayOverlay {
  constructor() {
    this._overlay = document.getElementById('replay-overlay');
    this._text = document.getElementById('replay-text');
    this._killcamPanel = document.getElementById('killcam-panel');
    this._killcamTitle = this._killcamPanel?.querySelector?.('[data-role="killcam-title"]') ?? null;
    this._killcamSub = this._killcamPanel?.querySelector?.('[data-role="killcam-sub"]') ?? null;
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

  showKillcam(title = 'Close replay', subtitle = 'The last push stays in view while you rejoin.') {
    if (this._killcamTitle) this._killcamTitle.textContent = title;
    if (this._killcamSub) this._killcamSub.textContent = subtitle;
    this._killcamPanel?.classList.add('active');
  }

  hideKillcam() {
    this._killcamPanel?.classList.remove('active');
  }

  get isActive() {
    return this._active;
  }
}
