export class StartFlowController {
  constructor() {
    this.state = 'attract';
    this._clickPrompt = document.getElementById('click-prompt');
    this._titleEl = this._clickPrompt?.querySelector?.('[data-role="title"]') ?? null;
    this._textEl = this._clickPrompt?.querySelector?.('[data-role="text"]') ?? null;
    this._subEl = this._clickPrompt?.querySelector?.('[data-role="sub"]') ?? null;
    this._transitionTimer = 0;
    this._firstShotQueued = false;
    this._attractCopy = {
      title: 'Push Enemies Onto The Cloud',
      text: 'Click to shoot',
      sub: 'Your first shot starts the round',
    };
    this._applyState();
  }

  setRoundIntro(roundNumber = 1) {
    const safeRound = Math.max(1, Math.round(roundNumber) || 1);
    this._attractCopy.title = 'Push Enemies Onto The Cloud';
    this._attractCopy.sub = safeRound <= 1 ? 'Your first shot starts the round' : `Your first shot starts round ${safeRound}`;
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
    if (this._clickPrompt) {
      this._clickPrompt.classList.toggle('visible', this.state === 'attract');
      this._clickPrompt.classList.toggle('attract', this.state === 'attract');
    }
    if (this._titleEl) {
      this._titleEl.textContent = this.state === 'attract' ? this._attractCopy.title : '';
    }
    if (this._textEl) {
      this._textEl.textContent = this.state === 'attract' ? this._attractCopy.text : '';
    }
    if (this._subEl) {
      this._subEl.textContent = this.state === 'attract' ? this._attractCopy.sub : '';
    }
  }
}