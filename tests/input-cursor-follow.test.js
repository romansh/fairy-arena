import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CURSOR_TAKEOVER_PX, Input } from '../src/core/Input.js';

// 400 x 240 canvas at the page origin: centre (200, 120), half-size 200 x 120.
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

function mountDom() {
  globalThis.document = { addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
}

function unmountDom() {
  delete globalThis.document;
  delete globalThis.window;
}

function key(code) {
  return { code, target: { tagName: 'BODY' }, preventDefault() {} };
}

/** Moves the cursor to (x, y) from somewhere else, so it counts as a real move. */
function moveTo(input, x, y) {
  input._onMove({ clientX: x + 50, clientY: y + 50 });
  input._onMove({ clientX: x, clientY: y });
}

function lockCanvas(input, canvas) {
  globalThis.document.pointerLockElement = canvas;
  input._onPointerLockChange();
}

function unlockCanvas(input) {
  globalThis.document.pointerLockElement = null;
  input._onPointerLockChange();
}

describe('Input cursor-follow steering', () => {
  let input = null;
  let canvas = null;

  beforeEach(() => {
    mountDom();
    canvas = createFakeCanvas();
    input = new Input(canvas);
  });

  afterEach(() => {
    input.destroy();
    unmountDom();
  });

  it('is the steering mode whenever the mouse is not captured', () => {
    expect(input.controlMode).toBe('cursor');
    expect(input.getAnalogSteer().active).toBe(true);
  });

  it('flies straight with the cursor in the dead zone around the centre', () => {
    moveTo(input, 205, 116);
    expect(input.getAnalogSteer()).toMatchObject({ active: true, x: 0, y: 0 });
  });

  it('turns right of centre one way, left the other, and saturates at 70 % of the half-size', () => {
    moveTo(input, 340, 120); // +140 px = 70 % of 200
    expect(input.getAnalogSteer().x).toBe(1);
    moveTo(input, 260, 120);
    const partial = input.getAnalogSteer().x;
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(1);
    moveTo(input, 60, 120);
    expect(input.getAnalogSteer().x).toBe(-1);
  });

  it('climbs above the centre and dives below it', () => {
    moveTo(input, 200, 20);
    expect(input.getAnalogSteer().y).toBe(1);
    moveTo(input, 200, 200);
    expect(input.getAnalogSteer().y).toBeLessThan(0);
    expect(input.getAnalogSteer().x).toBe(0);
  });

  it('goes neutral when the cursor leaves the window, and steers again once it comes back', () => {
    moveTo(input, 380, 20);
    input._onWindowMouseOut({ relatedTarget: null });
    expect(input.getAnalogSteer()).toMatchObject({ active: true, x: 0, y: 0 });
    input._onMove({ clientX: 370, clientY: 30 });
    expect(input.getAnalogSteer().x).toBe(1);
  });

  it('a mouseout to another element of the page is not leaving', () => {
    moveTo(input, 380, 120);
    input._onWindowMouseOut({ relatedTarget: { tagName: 'BUTTON' } });
    expect(input.getAnalogSteer().x).toBe(1);
  });

  it('is neutral outside the canvas', () => {
    moveTo(input, 520, 120);
    expect(input.getAnalogSteer()).toMatchObject({ x: 0, y: 0 });
  });

  it('restarts neutral after a reset (resume) until the cursor really moves', () => {
    moveTo(input, 380, 120);
    input.resetPointerState({ recenter: true, clearClicks: true });
    expect(input.getAnalogSteer().x).toBe(0);
    input._onMove({ clientX: 380, clientY: 120 }); // synthetic move at the same spot
    expect(input.getAnalogSteer().x).toBe(0);
    input._onMove({ clientX: 385, clientY: 120 });
    expect(input.getAnalogSteer().x).toBe(1);
  });

  it('goes neutral when the window loses focus', () => {
    moveTo(input, 380, 120);
    input._onBlur();
    expect(input.getAnalogSteer().x).toBe(0);
  });

  it('is inactive under pointer lock, where relative mouse movement steers instead', () => {
    lockCanvas(input, canvas);
    expect(input.controlMode).toBe('locked');
    input._onMove({ movementX: 30, movementY: -4 });
    expect(input.getAnalogSteer().active).toBe(false);
    expect(input.consumeLookDelta()).toEqual({ x: 30, y: -4 });
  });

  it('after the lock is gone it waits for a real move before steering', () => {
    moveTo(input, 380, 120);
    lockCanvas(input, canvas);
    unlockCanvas(input);
    expect(input.getAnalogSteer()).toMatchObject({ active: true, x: 0 });
    input._onMove({ clientX: 60, clientY: 120 });
    expect(input.getAnalogSteer().x).toBe(-1);
  });

  describe('last device wins with the keys', () => {
    it('a fresh key press takes over, a real cursor move takes it back', () => {
      moveTo(input, 380, 120);
      expect(input.lastSteerDevice).toBe('pointer');
      input._onKeyDown(key('ArrowLeft'));
      expect(input.lastSteerDevice).toBe('keys');
      input._onMove({ clientX: 381, clientY: 120 }); // a 1 px wobble is not a move
      expect(input.lastSteerDevice).toBe('keys');
      input._onMove({ clientX: 360, clientY: 120 });
      expect(input.lastSteerDevice).toBe('pointer');
    });

    it('a resting hand nudging the mouse a few px leaves the steering with the keys', () => {
      moveTo(input, 380, 120);
      input._onKeyDown(key('ArrowUp'));
      input._onKeyUp(key('ArrowUp'));
      input._onMove({ clientX: 384, clientY: 117 });
      input._onMove({ clientX: 377, clientY: 125 }); // still within CURSOR_TAKEOVER_PX of the rest
      expect(input.lastSteerDevice).toBe('keys');
      input._onMove({ clientX: 380 + CURSOR_TAKEOVER_PX, clientY: 120 });
      expect(input.lastSteerDevice).toBe('pointer');
      // and a new key press measures the nudges from the new resting point
      input._onKeyDown(key('ArrowLeft'));
      input._onMove({ clientX: 380 + CURSOR_TAKEOVER_PX + 5, clientY: 120 });
      expect(input.lastSteerDevice).toBe('keys');
    });

    it('a keyboard start before the cursor was ever reported: its first report is where it rests', () => {
      input.registerKeyboardClick('Enter');
      input._onMove({ clientX: 300, clientY: 40 });
      expect(input.lastSteerDevice).toBe('keys');
      input._onMove({ clientX: 304, clientY: 44 });
      expect(input.lastSteerDevice).toBe('keys');
      input._onMove({ clientX: 200, clientY: 120 });
      expect(input.lastSteerDevice).toBe('pointer');
    });

    it('key auto-repeat of a held key does not take steering back', () => {
      input._onKeyDown(key('ArrowLeft'));
      moveTo(input, 380, 120);
      input._onKeyDown({ ...key('ArrowLeft'), repeat: true });
      expect(input.lastSteerDevice).toBe('pointer');
    });

    it('non-steering keys (brake, pause) do not take steering', () => {
      moveTo(input, 380, 120);
      input._onKeyDown(key('Space'));
      input._onKeyDown(key('KeyP'));
      expect(input.lastSteerDevice).toBe('pointer');
    });

    it('a keyboard start hands steering to the keys, so a resting cursor does not steer', () => {
      moveTo(input, 380, 120);
      input.registerKeyboardClick('Enter');
      expect(input.lastSteerDevice).toBe('keys');
    });
  });
});

describe('Input pointer-lock policy', () => {
  let canvas = null;
  let input = null;

  beforeEach(() => {
    mountDom();
    canvas = createFakeCanvas({ requestPointerLock: vi.fn(() => new Promise(() => {})) });
    input = new Input(canvas);
  });

  afterEach(() => {
    vi.useRealTimers();
    input.destroy();
    unmountDom();
  });

  const click = () => input._onDown({ button: 0, preventDefault() {} });

  it('asks for the lock on a click by default (mouse capture on)', () => {
    expect(input.wantsPointerLock).toBe(true);
    click();
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);
  });

  it('never asks when mouse capture is off; the click still registers', () => {
    input.setCaptureEnabled(false);
    click();
    expect(canvas.requestPointerLock).not.toHaveBeenCalled();
    expect(input.wasClicked).toBe(true);
    expect(input.controlMode).toBe('cursor');
  });

  it('never asks when the page has no pointer-lock API', () => {
    const bare = new Input(createFakeCanvas());
    expect(bare.wantsPointerLock).toBe(false);
    expect(bare.isPointerLockUnavailable).toBe(true);
    bare.destroy();
  });

  it('keeps the cursor neutral while a request is in flight', () => {
    moveTo(input, 380, 120);
    click();
    expect(input.isLockRequestPending).toBe(true);
    expect(input.getAnalogSteer()).toMatchObject({ active: true, x: 0 });
  });

  it('a rejected first request: cursor-follow for the session, no more requests, callback fired', async () => {
    let reject;
    canvas.requestPointerLock = vi.fn(() => new Promise((_, r) => { reject = r; }));
    const refused = vi.fn();
    input.onPointerLockRefused(refused);
    click();
    reject(new Error('NotAllowedError'));
    await new Promise((resolve) => setTimeout(resolve, 0)); // let the rejection handlers run

    expect(refused).toHaveBeenCalledTimes(1);
    expect(input.isPointerLockUnavailable).toBe(true);
    expect(input.wantsPointerLock).toBe(false);
    expect(input.isLockRequestPending).toBe(false);
    moveTo(input, 380, 120);
    expect(input.getAnalogSteer().x).toBe(1);

    click();
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);
  });

  it('pointerlockerror counts as a refusal, reported once per request', () => {
    const refused = vi.fn();
    input.onPointerLockRefused(refused);
    click();
    input._onPointerLockError();
    input._onPointerLockError();
    expect(refused).toHaveBeenCalledTimes(1);
    expect(input.wantsPointerLock).toBe(false);
  });

  it('a request that throws counts as a refusal', () => {
    canvas.requestPointerLock = vi.fn(() => { throw new Error('SecurityError'); });
    const refused = vi.fn();
    input.onPointerLockRefused(refused);
    click();
    expect(refused).toHaveBeenCalledTimes(1);
    expect(input.isPointerLockUnavailable).toBe(true);
  });

  it('no answer shortly after the click counts as a refusal', () => {
    vi.useFakeTimers();
    const refused = vi.fn();
    input.onPointerLockRefused(refused);
    click();
    vi.advanceTimersByTime(799);
    expect(refused).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10);
    expect(refused).toHaveBeenCalledTimes(1);
    expect(input.isPointerLockUnavailable).toBe(true);
  });

  it('a timer that fires late (busy page) waits once more for the answer queued behind it', () => {
    vi.useFakeTimers();
    let clock = 1000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const refused = vi.fn();
    input.onPointerLockRefused(refused);
    click();
    clock += 1900; // the page was stuck: the 800 ms timer only runs now
    vi.advanceTimersByTime(800);
    expect(refused).not.toHaveBeenCalled();
    expect(input.isLockRequestPending).toBe(true);
    lockCanvas(input, canvas); // the grant was queued right behind the timer
    vi.advanceTimersByTime(2000);
    expect(refused).not.toHaveBeenCalled();
    expect(input.controlMode).toBe('locked');
    nowSpy.mockRestore();
  });

  it('a late timer still gives up when no answer follows', () => {
    vi.useFakeTimers();
    let clock = 1000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const refused = vi.fn();
    input.onPointerLockRefused(refused);
    click();
    clock += 1900;
    vi.advanceTimersByTime(800);
    clock += 3000; // stuck again: the grace is not extended a second time
    vi.advanceTimersByTime(400);
    expect(refused).toHaveBeenCalledTimes(1);
    expect(input.isLockRequestPending).toBe(false);
    nowSpy.mockRestore();
  });

  it('a granted lock cancels the timeout', () => {
    vi.useFakeTimers();
    const refused = vi.fn();
    input.onPointerLockRefused(refused);
    click();
    lockCanvas(input, canvas);
    vi.advanceTimersByTime(2000);
    expect(refused).not.toHaveBeenCalled();
    expect(input.controlMode).toBe('locked');
  });

  it('once the lock has been granted, a later refusal (e.g. a re-lock too soon) is not sticky', () => {
    const refused = vi.fn();
    input.onPointerLockRefused(refused);
    click();
    lockCanvas(input, canvas);
    unlockCanvas(input);
    input.requestPointerLock({ force: true });
    input._onPointerLockError();
    expect(refused).toHaveBeenCalledTimes(1);
    expect(input.isPointerLockUnavailable).toBe(false);
    expect(input.wantsPointerLock).toBe(true);
  });

  it('switching capture back on lets the player try again', () => {
    click();
    input._onPointerLockError();
    expect(input.wantsPointerLock).toBe(false);
    input.setCaptureEnabled(false);
    input.setCaptureEnabled(true);
    expect(input.wantsPointerLock).toBe(true);
  });

  it('does not stack requests while one is in flight', () => {
    expect(input.requestPointerLock({ force: true })).toBe(true);
    expect(input.requestPointerLock({ force: true })).toBe(true);
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);
  });

  it('a click takes the keyboard focus for the game window (mousedown is cancelled, e.g. in an iframe)', () => {
    globalThis.document.hasFocus = () => false;
    globalThis.window.focus = vi.fn();
    click();
    expect(globalThis.window.focus).toHaveBeenCalledTimes(1);

    globalThis.document.hasFocus = () => true;
    click();
    expect(globalThis.window.focus).toHaveBeenCalledTimes(1); // already focused: left alone
  });

  it('the brake keeps working without the lock (Space, right button)', () => {
    input.setCaptureEnabled(false);
    input._onKeyDown(key('Space'));
    expect(input.isBrakeHeld()).toBe(true);
    input._onKeyUp(key('Space'));
    input._onDown({ button: 2, preventDefault() {} });
    expect(input.isBrakeHeld()).toBe(true);
    expect(canvas.requestPointerLock).not.toHaveBeenCalled();
  });
});
