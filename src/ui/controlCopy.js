/**
 * All the copy that depends on how the player controls the game, in one place.
 *
 * Two lookups:
 *  - getControlCopy(mode): the title screen cards and the corner hint (#menu-hint). `mode` is
 *    'touch' for phones and tablets, anything else (captured mouse, cursor-follow, keyboard)
 *    gets the mouse + keyboard copy.
 *  - getOnboardingHint(step, inputMode): the first-round hints. `inputMode` is Input's
 *    'mouse' | 'keyboard' | 'touch', so the steering hint names the device the player uses.
 *
 * Game picks the mode from real input events and hands the result to the views.
 */
import { PLAYER_LIVES_PER_ROUND } from '../constants.js';

function livesText(lives) {
  const count = Math.max(1, Math.round(Number.isFinite(lives) ? lives : PLAYER_LIVES_PER_ROUND));
  return `${count} ${count === 1 ? 'life' : 'lives'}`;
}

const MOUSE_COPY = Object.freeze({
  steerIcon: 'mouse',
  steerText: 'Move the mouse or use arrow keys / WASD',
  startAlt: 'or press Enter',
  menuHint: 'Pause: P / Esc\nBrake: Space / Right Click',
});

const TOUCH_COPY = Object.freeze({
  steerIcon: 'touch',
  steerText: 'Drag to fly',
  startAlt: '',
  menuHint: 'Second finger: brake',
});

/** Mode-dependent copy plus the two cards that read the same everywhere. */
export function getControlCopy(mode, { lives = PLAYER_LIVES_PER_ROUND } = {}) {
  const base = mode === 'touch' ? TOUCH_COPY : MOUSE_COPY;
  return {
    ...base,
    aimText: 'Shooting is automatic. Keep an enemy in front of you.',
    cloudText: `Push enemies into the cloud. Don't touch it: you have ${livesText(lives)}.`,
  };
}

const ONBOARDING_STEER = Object.freeze({
  mouse: 'Move the mouse to steer',
  keyboard: 'Use arrow keys or WASD to steer',
  touch: 'Drag to steer',
});

/** Text of a first-round hint ('steer' | 'aim' | 'cloud'); null for an unknown step. */
export function getOnboardingHint(step, inputMode = 'mouse', { lives = PLAYER_LIVES_PER_ROUND } = {}) {
  switch (step) {
    case 'steer': return ONBOARDING_STEER[inputMode] ?? ONBOARDING_STEER.mouse;
    case 'aim': return 'Keep an enemy in front of you. You shoot automatically.';
    case 'cloud': return `Push them into the cloud. Stay away from it: you have ${livesText(lives)}.`;
    default: return null;
  }
}
