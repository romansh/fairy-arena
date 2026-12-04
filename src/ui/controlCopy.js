/**
 * Control hints for the active input mode. `mode` is 'touch' for phones and tablets,
 * anything else (captured mouse, cursor-follow) gets the mouse + keyboard copy.
 * The attract screen (StartFlowController) and the corner hint (#menu-hint) read from here.
 */
const MOUSE_COPY = Object.freeze({
  attractText: 'Fly with the mouse or arrow keys / WASD. Shooting is automatic.',
  attractSub: 'Click or press Enter to start.',
  menuHint: 'Pause: P / Esc\nBrake: Space / Right Click',
});

const TOUCH_COPY = Object.freeze({
  attractText: 'Drag to fly. Shooting is automatic.',
  attractSub: 'Tap to start.',
  menuHint: 'Second finger: brake',
});

export function getControlCopy(mode) {
  return mode === 'touch' ? TOUCH_COPY : MOUSE_COPY;
}
