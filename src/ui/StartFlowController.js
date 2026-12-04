import { TitleScreen } from './TitleScreen.js';

export class StartFlowController {
  /**
   * @param {object} [options]
   * @param {TitleScreen} [options.titleScreen] the view of the attract state (default: the page's #click-prompt)
   * @param {() => void} [options.onPlayActivated] PLAY was activated without a pointer (assistive tech, a script)
   * @param {(id: string) => void} [options.onLookPicked] a look was clicked in the title screen's Fairy Dust strip
   */
  constructor({ titleScreen = null, onPlayActivated = null, onLookPicked = null } = {}) {
    this.state = 'attract';
    this._overlaySuppressed = false;
    this._title = titleScreen ?? new TitleScreen(undefined, { onPlayActivated, onLookPicked });
    this._transitionTimer = 0;
    this._firstShotQueued = false;
    this._applyState();
  }

  /** Copy of the title screen for the current input mode (see controlCopy.getControlCopy). */
  setControlCopy(copy) {
    this._title.setCopy(copy);
  }

  /** Fairy Dust strip of the title screen (see TitleScreen.setMeta). */
  setMeta(model) {
    this._title.setMeta?.(model);
  }

  flashLook(id, action) {
    this._title.flashLook?.(id, action);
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

  /** Kept for Game's round resets: the title screen no longer shows anything round specific. */
  setRoundIntro() {}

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
    this._title.setVisible(this.state === 'attract' && !this._overlaySuppressed);
  }
}
