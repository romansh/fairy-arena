export class StartFlowController {
  constructor() {
    this.state = 'attract';
    this._overlaySuppressed = false;
    this._clickPrompt = document.getElementById('click-prompt');
    this._titleEl = this._clickPrompt?.querySelector?.('[data-role="title"]') ?? null;
    this._textEl = this._clickPrompt?.querySelector?.('[data-role="text"]') ?? null;
    this._subEl = this._clickPrompt?.querySelector?.('[data-role="sub"]') ?? null;
    this._transitionTimer = 0;
    this._firstShotQueued = false;
    // How to fly and how to start; Game swaps it for the touch copy (see setControlCopy).
    this._controlCopy = {
      text: 'Fly with the mouse or arrow keys / WASD. Shooting is automatic.',
      sub: 'Click or press Enter to start.',
    };
    this._attractCopy = {
      title: 'Push Enemies Onto The Cloud',
      text: this._controlCopy.text,
      sub: this._controlCopy.sub,
    };
    this._applyState();
  }

  /** Control lines of the attract screen for the current input mode (mouse or touch). */
  setControlCopy({ text, sub } = {}) {
    if (typeof text === 'string') this._controlCopy.text = text;
    if (typeof sub === 'string') this._controlCopy.sub = sub;
    if (this._attractCopy.text === this._controlCopy.text && this._attractCopy.sub === this._controlCopy.sub) return;
    this._attractCopy.text = this._controlCopy.text;
    this._attractCopy.sub = this._controlCopy.sub;
    if (this.state === 'attract') this._applyState();
  }

  setOverlaySuppressed(active = false) {
    const next = active === true;
    if (this._overlaySuppressed === next) return;
    this._overlaySuppressed = next;
    this._applyState();
  }

  isHandoff() {
    return this.state === 'handoff';
  }

  setRoundIntro(roundNumber = 1) {
    this._attractCopy.title = 'Push Enemies Onto The Cloud';
    this._attractCopy.text = this._controlCopy.text;
    this._attractCopy.sub = this._controlCopy.sub;
    if (this.state === 'attract') this._applyState();
  }

  update(dt, input) {
    if (this.state === 'attract' && input.wasClicked) {
      this.beginHandoff({ duration: 0.95, queueShot: true });
      return;
    }

    if (this.state === 'handoff') {
      this._transitionTimer = Math.max(0, this._transitionTimer - dt);
      if (this._transitionTimer <= 0) {
        this.state = 'playing';
        this._applyState();
      }
    }
  }

  queueRejoinShot() {
    this._firstShotQueued = true;
  }

  beginHandoff({ duration = 0.7, queueShot = false } = {}) {
    this.state = 'handoff';
    this._transitionTimer = duration;
    if (queueShot) {
      this._firstShotQueued = true;
    }
    this._applyState();
  }

  consumeQueuedShot() {
    const queued = this._firstShotQueued;
    this._firstShotQueued = false;
    return queued;
  }

  shouldSpectate() {
    return this.state === 'attract';
  }

  isGameplayActive() {
    return this.state === 'handoff' || this.state === 'playing';
  }

  resetToAttract() {
    this.state = 'attract';
    this._transitionTimer = 0;
    this._firstShotQueued = false;
    this._applyState();
  }

  _applyState() {
    const showAttract = this.state === 'attract' && !this._overlaySuppressed;
    if (this._clickPrompt) {
      this._clickPrompt.classList.toggle('visible', showAttract);
      this._clickPrompt.classList.toggle('attract', showAttract);
    }
    if (this._titleEl) {
      this._titleEl.textContent = showAttract ? this._attractCopy.title : '';
    }
    if (this._textEl) {
      this._textEl.textContent = showAttract ? this._attractCopy.text : '';
    }
    if (this._subEl) {
      this._subEl.textContent = showAttract ? this._attractCopy.sub : '';
    }
  }
}