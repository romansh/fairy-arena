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

describe('Input keyboard steering', () => {
  let input = null;

  beforeEach(() => {
    globalThis.document = { addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    input = new Input(createFakeCanvas());
  });

  afterEach(() => {
    input.destroy();
    delete globalThis.document;
    delete globalThis.window;
  });

  it('reports no steering while no key is held', () => {
    expect(input.getSteerAxes()).toEqual({ x: 0, y: 0 });
  });

  it('maps the arrow keys to left/right and up/down', () => {
    input._onKeyDown(key('ArrowRight'));
    expect(input.getSteerAxes()).toEqual({ x: 1, y: 0 });
    input._onKeyUp(key('ArrowRight'));

    input._onKeyDown(key('ArrowLeft'));
    expect(input.getSteerAxes()).toEqual({ x: -1, y: 0 });
    input._onKeyUp(key('ArrowLeft'));

    input._onKeyDown(key('ArrowUp'));
    expect(input.getSteerAxes()).toEqual({ x: 0, y: 1 });
    input._onKeyUp(key('ArrowUp'));

    input._onKeyDown(key('ArrowDown'));
    expect(input.getSteerAxes()).toEqual({ x: 0, y: -1 });
  });

  it('steers diagonally while two keys are held, and straightens when one is released', () => {
    input._onKeyDown(key('ArrowUp'));
    input._onKeyDown(key('ArrowRight'));
    expect(input.getSteerAxes()).toEqual({ x: 1, y: 1 });

    input._onKeyUp(key('ArrowUp'));
    expect(input.getSteerAxes()).toEqual({ x: 1, y: 0 });
  });

  it('accepts WASD as well, also mixed with the arrows', () => {
    input._onKeyDown(key('KeyA'));
    input._onKeyDown(key('KeyS'));
    expect(input.getSteerAxes()).toEqual({ x: -1, y: -1 });

    input._onKeyDown(key('ArrowLeft'));
    expect(input.getSteerAxes().x).toBe(-1);
  });

  it('cancels opposite keys', () => {
    input._onKeyDown(key('ArrowLeft'));
    input._onKeyDown(key('KeyD'));
    input._onKeyDown(key('ArrowUp'));
    input._onKeyDown(key('ArrowDown'));
    expect(input.getSteerAxes()).toEqual({ x: 0, y: 0 });
  });

  it('stops the arrow keys from scrolling the page but leaves other keys alone', () => {
    const arrow = key('ArrowDown');
    const letter = key('KeyS');
    input._onKeyDown(arrow);
    input._onKeyDown(letter);
    expect(arrow.preventDefault).toHaveBeenCalled();
    expect(letter.preventDefault).not.toHaveBeenCalled();
  });

  it('ignores keys typed into a form control', () => {
    const slider = key('ArrowRight', { tagName: 'INPUT' });
    input._onKeyDown(slider);
    expect(input.getSteerAxes()).toEqual({ x: 0, y: 0 });
    expect(slider.preventDefault).not.toHaveBeenCalled();
  });

  it('releases every key when the window loses focus', () => {
    input._onKeyDown(key('ArrowUp'));
    input._onKeyDown(key('KeyD'));
    input._onBlur();
    expect(input.getSteerAxes()).toEqual({ x: 0, y: 0 });
    expect(input.isKeyPressed('KeyD')).toBe(false);
  });
});
