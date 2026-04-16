import { SPECTATOR_DURATION, ASSISTED_PHASE_1_DURATION, ASSISTED_PHASE_2_DURATION } from '../constants.js';

export class IntroFlow {
  constructor() {
    this.state = 'spectator'; // spectator → waitClick → assisted1 → assisted2 → playing
    this._timer = 0;
    this._clickPrompt = document.getElementById('click-prompt');
    this._stateStartTime = performance.now();
  }

  update(dt, input) {
    this._timer += dt * 1000;

    switch (this.state) {
      case 'spectator':
        // show click prompt after a second
        if (this._timer > 1000) {
          this._clickPrompt.classList.add('visible');
        }

        if (input.anyClickEver) {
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

    if (newState !== 'spectator') {
      this._clickPrompt.classList.remove('visible');
    }
  }

  resetToSpectator() {
    this.state = 'spectator';
    this._timer = 0;
    this._stateStartTime = performance.now();
    this._clickPrompt?.classList.remove('visible');
  }

  getAimAssist() {
    switch (this.state) {
      case 'assisted1': return 1.0;
      case 'assisted2': return Math.max(0, 0.5 - this._timer / (ASSISTED_PHASE_2_DURATION * 2));
      default: return 0;
    }
  }

  shouldSpectate() {
    return this.state === 'spectator';
  }

  isPlaying() {
    return this.state === 'assisted1' || this.state === 'assisted2' || this.state === 'playing';
  }

  get isFullControl() {
    return this.state === 'playing';
  }
}
