import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Input } from '../src/core/Input.js';

function createFakeCanvas() {
  return {
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 400, height: 240 };
    },
  };
}

function key(code, target = { tagName: 'BODY' }) {
  return { code, target, preventDefault: vi.fn() };
}

function mouse(button) {
  return { button, preventDefault: vi.fn() };
}

function mountDom() {
  globalThis.document = { addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
}

function unmountDom() {
  delete globalThis.document;
  delete globalThis.window;
}

describe('Input brake (Space / right mouse)', () => {
  let input = null;

  beforeEach(() => {
    mountDom();
    input = new Input(createFakeCanvas());
  });

  afterEach(() => {
    input.destroy();
    unmountDom();
  });

  it('is not braking by default', () => {
    expect(input.isBrakeHeld()).toBe(false);
  });

  it('brakes while Space is held and lets go on release', () => {
    input._onKeyDown(key('Space'));
    expect(input.isBrakeHeld()).toBe(true);
    input._onKeyUp(key('Space'));
    expect(input.isBrakeHeld()).toBe(false);
  });

  it('brakes while the right mouse button is held and lets go on release', () => {
    input._onDown(mouse(2));
    expect(input.isBrakeHeld()).toBe(true);
    input._onUp({ button: 2 });
    expect(input.isBrakeHeld()).toBe(false);
  });

  it('also lets go when the right button is released outside the canvas', () => {
    input._onDown(mouse(2));
    input._onWindowUp({ button: 2 });
    expect(input.isBrakeHeld()).toBe(false);
  });

  it('does not brake for the left mouse button, and releasing the right button keeps a held left one', () => {
    input._onDown(mouse(0));
    expect(input.isBrakeHeld()).toBe(false);
    input._onDown(mouse(2));
    input._onUp({ button: 2 });
    expect(input.isPressed).toBe(true);
  });

  it('still reports the right click as an edge and as a first interaction', () => {
    const interaction = vi.fn();
    input.onFirstInteraction(interaction);
    input._onDown(mouse(2));
    expect(input.wasRightClicked).toBe(true);
    expect(interaction).toHaveBeenCalledTimes(1);
    input.endFrame();
    expect(input.wasRightClicked).toBe(false);
    expect(input.isBrakeHeld()).toBe(true);
  });

  it('is cleared when the window loses focus', () => {
    input._onKeyDown(key('Space'));
    input._onDown(mouse(2));
    input._onBlur();
    expect(input.isBrakeHeld()).toBe(false);
  });

  it('is cleared when the pointer lock changes', () => {
    input._onKeyDown(key('Space'));
    input._onDown(mouse(2));
    input._onPointerLockChange();
    expect(input.isBrakeHeld()).toBe(false);
  });

  it('keeps Space out of the steering axes', () => {
    input._onKeyDown(key('Space'));
    expect(input.getSteerAxes()).toEqual({ x: 0, y: 0 });
  });

  it('ignores Space typed into a form control', () => {
    input._onKeyDown(key('Space', { tagName: 'INPUT' }));
    expect(input.isBrakeHeld()).toBe(false);
  });

  it('does not brake on a Space press that was already used up, until it is pressed again', () => {
    input._onKeyDown(key('Space'));
    input.swallowBrakeKey();
    expect(input.isBrakeHeld()).toBe(false);
    input._onKeyDown({ ...key('Space'), repeat: true }); // auto-repeat of the same press
    expect(input.isBrakeHeld()).toBe(false);
    input._onKeyUp(key('Space'));
    input._onKeyDown(key('Space'));
    expect(input.isBrakeHeld()).toBe(true);
  });

  it('a used-up Space does not stop the right mouse button from braking', () => {
    input._onKeyDown(key('Space'));
    input.swallowBrakeKey();
    input._onDown(mouse(2));
    expect(input.isBrakeHeld()).toBe(true);
  });

  it('forgets a used-up Space when the window loses focus', () => {
    input._onKeyDown(key('Space'));
    input.swallowBrakeKey();
    input._onBlur();
    input._onKeyDown(key('Space'));
    expect(input.isBrakeHeld()).toBe(true);
  });
});

describe('Input keyboard start', () => {
  let input = null;

  beforeEach(() => {
    mountDom();
    input = new Input(createFakeCanvas());
  });

  afterEach(() => {
    input.destroy();
    unmountDom();
  });

  it('raises the same edge-triggered click a mouse press does, for one frame', () => {
    expect(input.wasClicked).toBe(false);
    input.registerKeyboardClick('Enter');
    expect(input.wasClicked).toBe(true);
    input.endFrame();
    expect(input.wasClicked).toBe(false);
  });

  it('runs the first-interaction callbacks once, like the first click (audio unlock)', () => {
    const interaction = vi.fn();
    input.onFirstInteraction(interaction);
    expect(input.anyClickEver).toBe(false);

    input.registerKeyboardClick('NumpadEnter');
    expect(interaction).toHaveBeenCalledTimes(1);
    expect(input.anyClickEver).toBe(true);

    input.registerKeyboardClick('Enter');
    expect(interaction).toHaveBeenCalledTimes(1);
  });

  it('does not ask for pointer lock, so keyboard-only play stays possible', () => {
    const canvas = createFakeCanvas();
    canvas.requestPointerLock = vi.fn();
    const keyboardInput = new Input(canvas);
    keyboardInput.registerKeyboardClick('Enter');
    expect(canvas.requestPointerLock).not.toHaveBeenCalled();
    keyboardInput.destroy();
  });

  it('does not leave a held fire button behind', () => {
    input.registerKeyboardClick('Enter');
    expect(input.isPressed).toBe(false);
  });

  it('a Space start does not also brake, but the next Space press does', () => {
    input._onKeyDown(key('Space'));
    input.registerKeyboardClick('Space');
    expect(input.wasClicked).toBe(true);
    expect(input.isBrakeHeld()).toBe(false);

    input._onKeyUp(key('Space'));
    input._onKeyDown(key('Space'));
    expect(input.isBrakeHeld()).toBe(true);
  });

  it('an Enter start leaves a Space pressed afterwards free to brake', () => {
    input._onKeyDown(key('Enter'));
    input.registerKeyboardClick('Enter');
    input._onKeyDown(key('Space'));
    expect(input.isBrakeHeld()).toBe(true);
  });
});
