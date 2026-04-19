import { ASSISTED_PHASE_1_DURATION, ASSISTED_PHASE_2_DURATION } from '../constants.js';

const COUNTDOWN_STEP_MS = 320;
const COUNTDOWN_SEQUENCE = ['3', '2', '1', 'GO'];
const COUNTDOWN_DURATION = COUNTDOWN_SEQUENCE.length * COUNTDOWN_STEP_MS;

export class IntroFlow {
  constructor() {
    this.state = 'countdown'; // countdown → assisted1 → assisted2 → playing
    this._timer = 0;
    this._clickPrompt = document.getElementById('click-prompt');
    this._clickPromptText = this._clickPrompt?.querySelector?.('.text') ?? null;
    this._countdownEl = document.getElementById('intro-countdown');
    if (!this._countdownEl && typeof document !== 'undefined') {
      this._countdownEl = document.createElement('div');
      this._countdownEl.id = 'intro-countdown';
      this._countdownEl.style.cssText = [
        'position:fixed',
        'left:50%',
        'top:50%',
        'transform:translate(-50%,-54%)',
        'z-index:24',
        'pointer-events:none',
        'font:900 112px/1 system-ui,sans-serif',
        'letter-spacing:6px',
        'color:#f5fbff',
        'text-shadow:0 0 24px rgba(122,225,255,0.5), 0 0 56px rgba(255,130,220,0.22)',
        'opacity:0',
        'transition:opacity 120ms ease',
      ].join(';');
      document.body.appendChild(this._countdownEl);
    }
    this._stateStartTime = performance.now();
    this._applyPromptState();
  }

  update(dt, input) {
    this._timer += dt * 1000;

    switch (this.state) {
      case 'countdown':
        this._renderCountdown();
        if (input.anyClickEver) {
          this._transition('assisted1');
          break;
        }
        if (this._timer > COUNTDOWN_DURATION) {
          this._transition('assisted1');
        }
        break;

      case 'assisted1':
        if (this._timer > ASSISTED_PHASE_1_DURATION) {
          this._transition('assisted2');
        }
        break;

      case 'assisted2':
        if (this._timer > ASSISTED_PHASE_2_DURATION) {
          this._transition('playing');
        }
        break;

      case 'playing':
        break;
    }
  }

  _transition(newState) {
    this.state = newState;
    this._timer = 0;
    this._stateStartTime = performance.now();
    this._applyPromptState();
  }

  resetToSpectator() {
    this.state = 'countdown';
    this._timer = 0;
    this._stateStartTime = performance.now();
    this._applyPromptState();
  }

  getAimAssist() {
    switch (this.state) {
      case 'assisted1': return 1.0;
      case 'assisted2': return Math.max(0, 0.5 - this._timer / (ASSISTED_PHASE_2_DURATION * 2));
      default: return 0;
    }
  }

  shouldSpectate() {
    return this.state === 'countdown';
  }

  isPlaying() {
    return this.state === 'assisted1' || this.state === 'assisted2' || this.state === 'playing';
  }

  get isFullControl() {
    return this.state === 'playing';
  }

  _applyPromptState() {
    if (this._clickPrompt) {
      if (this.state === 'countdown') {
        this._clickPrompt.classList.add('visible');
      } else {
        this._clickPrompt.classList.remove('visible');
      }
    }
    if (this._clickPromptText) {
      this._clickPromptText.innerHTML = this.state === 'countdown'
        ? 'Click to start immediately'
        : '';
    }
    if (this._countdownEl && this.state !== 'countdown') {
      this._countdownEl.style.opacity = '0';
    }
  }

  _renderCountdown() {
    if (!this._countdownEl) return;
    const stepIndex = Math.min(COUNTDOWN_SEQUENCE.length - 1, Math.floor(this._timer / COUNTDOWN_STEP_MS));
    this._countdownEl.textContent = COUNTDOWN_SEQUENCE[stepIndex];
    this._countdownEl.style.opacity = '1';
  }
}
