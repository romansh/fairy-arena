import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Input } from '../src/core/Input.js';

function createFakeCanvas(extra = {}) {
  return {
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 400, height: 240 };
    },
    ...extra,
  };
}

function touch(identifier, clientX, clientY) {
  return { identifier, clientX, clientY };
}

function touchEvent(...touches) {
  return { preventDefault: vi.fn(), cancelable: true, changedTouches: touches };
}

function mountDom(windowExtra = {}) {
  globalThis.document = { addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 854, innerHeight: 480, ...windowExtra };
}

function unmountDom() {
  delete globalThis.document;
  delete globalThis.window;
}

describe('Input touch controls', () => {
  let input = null;

  beforeEach(() => {
    mountDom();
    input = new Input(createFakeCanvas());
  });

  afterEach(() => {
    input.destroy();
    unmountDom();
  });

  it('does not click on touchstart, so a drag does not also start or fire', () => {
    input._onTouchStart(touchEvent(touch(1, 320, 120)));
    expect(input.wasClicked).toBe(false);
  });

  it('turns a short tap anywhere into a click (start, continue, rejoin)', () => {
    for (const x of [40, 320]) {
      input._onTouchStart(touchEvent(touch(1, x, 120)));
      input._onTouchEnd(touchEvent(touch(1, x + 4, 122)));
      expect(input.wasClicked).toBe(true);
      input.endFrame();
    }
  });

  it('does not count a drag or a cancelled touch as a tap', () => {
    input._onTouchStart(touchEvent(touch(1, 300, 120)));
    input._onTouchMove(touchEvent(touch(1, 336, 132)));
    input._onTouchEnd(touchEvent(touch(1, 336, 132)));
    expect(input.wasClicked).toBe(false);

    input._onTouchStart(touchEvent(touch(2, 300, 120)));
    input._onTouchCancel(touchEvent(touch(2, 300, 120)));
    expect(input.wasClicked).toBe(false);
  });

  it('prevents the browser default (scroll, zoom, emulated mouse) on the canvas', () => {
    const start = touchEvent(touch(1, 100, 100));
    const move = touchEvent(touch(1, 140, 100));
    const end = touchEvent(touch(1, 140, 100));
    input._onTouchStart(start);
    input._onTouchMove(move);
    input._onTouchEnd(end);
    expect(start.preventDefault).toHaveBeenCalled();
    expect(move.preventDefault).toHaveBeenCalled();
    expect(end.preventDefault).toHaveBeenCalled();
  });

  describe('relative stick', () => {
    it('is centred where the finger lands: no command until it drags', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300)));
      expect(input.controlMode).toBe('touch');
      const steer = input.getAnalogSteer();
      expect(steer.active).toBe(true);
      expect(steer.x).toBe(0);
      expect(steer.y).toBe(0);
    });

    it('steers with the drag vector: right/left, up = climb, down = dive, full at the radius (70 px)', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300)));
      input._onTouchMove(touchEvent(touch(1, 670, 300)));
      expect(input.getAnalogSteer().x).toBe(1);
      input._onTouchMove(touchEvent(touch(1, 565, 300)));
      const left = input.getAnalogSteer().x;
      expect(left).toBeLessThan(0);
      expect(left).toBeGreaterThan(-1);
      input._onTouchMove(touchEvent(touch(1, 600, 230)));
      expect(input.getAnalogSteer()).toMatchObject({ x: 0, y: 1 });
      input._onTouchMove(touchEvent(touch(1, 600, 400)));
      expect(input.getAnalogSteer().y).toBe(-1);
    });

    it('ignores finger jitter around the centre (dead zone)', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300)));
      input._onTouchMove(touchEvent(touch(1, 605, 296)));
      expect(input.getAnalogSteer()).toMatchObject({ x: 0, y: 0 });
    });

    it('goes back to neutral (level, straight) when the finger lifts', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300)));
      input._onTouchMove(touchEvent(touch(1, 680, 240)));
      input._onTouchEnd(touchEvent(touch(1, 680, 240)));
      expect(input.getAnalogSteer()).toMatchObject({ active: true, x: 0, y: 0 });
      expect(input.getTouchStickView().active).toBe(false);
    });

    it('reports the ring at the touch-down point and the knob clamped to it', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300)));
      input._onTouchMove(touchEvent(touch(1, 900, 300)));
      const view = input.getTouchStickView();
      expect(view).toMatchObject({ active: true, originX: 600, originY: 300, radius: 70 });
      expect(view.knobX).toBeCloseTo(70, 9);
      expect(view.knobY).toBeCloseTo(0, 9);
    });

    it('starts a fresh stick at the next touch-down point', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300)));
      input._onTouchEnd(touchEvent(touch(1, 600, 300)));
      input._onTouchStart(touchEvent(touch(2, 100, 100)));
      input._onTouchMove(touchEvent(touch(2, 170, 100)));
      expect(input.getAnalogSteer().x).toBe(1);
    });
  });

  describe('second-finger brake', () => {
    it('brakes while a second finger is held anywhere, and lets go with it', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300)));
      expect(input.isBrakeHeld()).toBe(false);
      input._onTouchStart(touchEvent(touch(2, 100, 200)));
      expect(input.isBrakeHeld()).toBe(true);
      input._onTouchEnd(touchEvent(touch(2, 100, 200)));
      expect(input.isBrakeHeld()).toBe(false);
    });

    it('a two-finger landing: the first is the stick, the second brakes', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300), touch(2, 100, 200)));
      expect(input.isBrakeHeld()).toBe(true);
      input._onTouchMove(touchEvent(touch(2, 300, 200))); // moving the brake finger does not steer
      expect(input.getAnalogSteer().x).toBe(0);
    });

    it('the brake finger neither steers nor clicks', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300)));
      input._onTouchStart(touchEvent(touch(2, 100, 200)));
      input._onTouchEnd(touchEvent(touch(2, 100, 200)));
      expect(input.wasClicked).toBe(false);
      expect(input.getAnalogSteer().x).toBe(0);
    });

    it('lifting the stick finger keeps the brake finger braking', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300)));
      input._onTouchStart(touchEvent(touch(2, 100, 200)));
      input._onTouchEnd(touchEvent(touch(1, 600, 300)));
      expect(input.isBrakeHeld()).toBe(true);
    });

    it('lets go of everything when the window loses focus', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300), touch(2, 100, 200)));
      input._onTouchMove(touchEvent(touch(1, 680, 300)));
      input._onBlur();
      expect(input.isBrakeHeld()).toBe(false);
      expect(input.getAnalogSteer().x).toBe(0);
    });
  });

  describe('input mode (no feature detection, real events only)', () => {
    it('starts in mouse mode even where the browser reports touch support', () => {
      unmountDom();
      mountDom({ matchMedia: () => ({ matches: true }), ontouchstart: null });
      const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
      Object.defineProperty(globalThis, 'navigator', { value: { maxTouchPoints: 5 }, configurable: true });
      try {
        const fresh = new Input(createFakeCanvas());
        expect(fresh.isTouchDevice).toBe(false);
        expect(fresh.inputMode).toBe('mouse');
        fresh.destroy();
      } finally {
        if (prevNavigator) Object.defineProperty(globalThis, 'navigator', prevNavigator);
        else delete globalThis.navigator;
      }
    });

    it('switches to touch on the first real touch', () => {
      expect(input.isTouchDevice).toBe(false);
      input._onTouchStart(touchEvent(touch(1, 10, 10)));
      expect(input.isTouchDevice).toBe(true);
      expect(input.inputMode).toBe('touch');
    });

    it('goes back to mouse on a real mouse move, and to keyboard on a key press', () => {
      input._onTouchStart(touchEvent(touch(1, 10, 10)));
      input._onTouchEnd(touchEvent(touch(1, 10, 10)));
      input._lastTouchAt = performance.now() - 5000; // the touch is long over

      input._onMove({ clientX: 100, clientY: 100 }); // first report only fixes the position
      input._onMove({ clientX: 140, clientY: 110 });
      expect(input.inputMode).toBe('mouse');

      input._onTouchStart(touchEvent(touch(2, 10, 10)));
      input._onKeyDown({ code: 'ArrowLeft', target: { tagName: 'BODY' }, preventDefault() {} });
      expect(input.inputMode).toBe('keyboard');
      expect(input.isTouchDevice).toBe(false);
    });

    it('ignores the mouse events a browser emulates right after a touch', () => {
      input._onTouchStart(touchEvent(touch(1, 10, 10)));
      input._onTouchEnd(touchEvent(touch(1, 10, 10)));
      input._onMove({ clientX: 10, clientY: 10 });
      input._onMove({ clientX: 60, clientY: 60 });
      input._onDown({ button: 0, preventDefault() {} });
      expect(input.isTouchDevice).toBe(true);
      expect(input.wasClicked).toBe(true); // from the tap itself
      input.endFrame();
      expect(input.wasClicked).toBe(false); // the emulated mousedown added nothing
    });

    it('setInputMode is the single switch, e.g. for the portal device info', () => {
      expect(input.setInputMode('touch')).toBe(true);
      expect(input.controlMode).toBe('touch');
      expect(input.setInputMode('touch')).toBe(false); // unchanged
      expect(input.setInputMode('tablet')).toBe(false); // unknown modes are ignored
      expect(input.setInputMode('keyboard')).toBe(true);
      expect(input.controlMode).toBe('cursor');
    });

    it('leaving touch mode lets go of the stick and the brake fingers', () => {
      input._onTouchStart(touchEvent(touch(1, 600, 300), touch(2, 100, 200)));
      input.setInputMode('mouse');
      expect(input.isBrakeHeld()).toBe(false);
      expect(input.getTouchStickView().active).toBe(false);
    });
  });

  it('a tap on the UI above the canvas also switches to touch controls', () => {
    expect(input.inputMode).toBe('mouse');
    input._onAnyTouch();
    expect(input.inputMode).toBe('touch');
    expect(input.wantsPointerLock).toBe(false);
  });

  it('the emulated mouse events that follow a UI tap are not taken for a real mouse', () => {
    input._onAnyTouch();
    input._onMove({ clientX: 100, clientY: 100 });
    input._onMove({ clientX: 180, clientY: 140 });
    input._onDown({ button: 0, preventDefault() {} });
    expect(input.inputMode).toBe('touch');
    expect(input.wasClicked).toBe(false);
  });

  it('listens for touches on the whole page, passively, so UI buttons keep their clicks', () => {
    const added = [];
    mountDom({ addEventListener: (type, handler, options) => added.push({ type, options }) });
    const pageInput = new Input(createFakeCanvas());
    const pageTouch = added.filter((entry) => entry.type === 'touchstart' || entry.type === 'touchend');
    expect(pageTouch.map((entry) => entry.type).sort()).toEqual(['touchend', 'touchstart']);
    for (const entry of pageTouch) expect(entry.options).toMatchObject({ capture: true, passive: true });
    pageInput.destroy();
  });

  it('never asks for the pointer lock on touch', () => {
    const canvas = createFakeCanvas({ requestPointerLock: vi.fn(() => Promise.resolve()) });
    const touchInput = new Input(canvas);
    touchInput._onTouchStart(touchEvent(touch(1, 100, 100)));
    touchInput._onTouchEnd(touchEvent(touch(1, 100, 100)));
    expect(touchInput.wantsPointerLock).toBe(false);
    expect(touchInput.requestPointerLock({ force: true })).toBe(false);
    expect(canvas.requestPointerLock).not.toHaveBeenCalled();
    touchInput.destroy();
  });
});
