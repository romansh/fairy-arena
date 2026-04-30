import { afterEach, describe, expect, it } from 'vitest';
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

describe('Input touch controls', () => {
  afterEach(() => {
    delete globalThis.document;
    delete globalThis.window;
  });

  it('does not fire immediately on touchstart on the right half', () => {
    globalThis.document = {
      addEventListener() {},
      removeEventListener() {},
      pointerLockElement: null,
    };
    globalThis.window = {
      addEventListener() {},
      removeEventListener() {},
    };

    const input = new Input(createFakeCanvas());

    input._onTouchStart({
      preventDefault() {},
      changedTouches: [{ identifier: 1, clientX: 320, clientY: 120 }],
    });

    expect(input.wasClicked).toBe(false);

    input.destroy();
  });

  it('fires on a short tap release on the right half', () => {
    globalThis.document = {
      addEventListener() {},
      removeEventListener() {},
      pointerLockElement: null,
    };
    globalThis.window = {
      addEventListener() {},
      removeEventListener() {},
    };

    const input = new Input(createFakeCanvas());

    input._onTouchStart({
      preventDefault() {},
      changedTouches: [{ identifier: 1, clientX: 320, clientY: 120 }],
    });
    input._onTouchEnd({
      changedTouches: [{ identifier: 1, clientX: 324, clientY: 122 }],
    });

    expect(input.wasClicked).toBe(true);

    input.endFrame();
    input.destroy();
  });

  it('treats a drag on the right half as look input instead of a shot', () => {
    globalThis.document = {
      addEventListener() {},
      removeEventListener() {},
      pointerLockElement: null,
    };
    globalThis.window = {
      addEventListener() {},
      removeEventListener() {},
    };

    const input = new Input(createFakeCanvas());

    input._onTouchStart({
      preventDefault() {},
      changedTouches: [{ identifier: 1, clientX: 300, clientY: 120 }],
    });
    input._onTouchMove({
      preventDefault() {},
      changedTouches: [{ identifier: 1, clientX: 336, clientY: 132 }],
    });
    input._onTouchEnd({
      changedTouches: [{ identifier: 1, clientX: 336, clientY: 132 }],
    });

    const lookDelta = input.consumeLookDelta();
    expect(lookDelta.x).toBeGreaterThan(20);
    expect(lookDelta.y).toBeGreaterThan(5);
    expect(input.wasClicked).toBe(false);

    input.destroy();
  });
});