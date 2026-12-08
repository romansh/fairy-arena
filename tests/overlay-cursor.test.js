import { describe, expect, it, vi } from 'vitest';
import { Game } from '../src/core/Game.js';
import { OVERLAY_CURSOR_HOVER_CLASS, OverlayCursor, clampCursor, findRectAt, pickCursorStart } from '../src/ui/OverlayCursor.js';

const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height });

/** Enough of a DOM for the cursor: elements with style, attributes, children and a class list. */
function fakeDocument() {
  const make = (tag) => ({
    tag,
    style: {},
    attributes: {},
    children: [],
    innerHTML: '',
    animate: vi.fn(),
    setAttribute(name, value) { this.attributes[name] = String(value); },
    appendChild(node) { this.children.push(node); return node; },
    remove: vi.fn(),
  });
  const body = make('body');
  return { body, createElement: make };
}

function fakeButton({ left, top, width = 160, height = 60, disabled = false, offer = 'boost:power-shot' }) {
  const classes = new Set();
  return {
    disabled,
    dataset: { offer },
    classes,
    classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name) },
    getBoundingClientRect: () => rect(left, top, width, height),
    closest() { return this; },
    blur: vi.fn(),
  };
}

const VIEW = { innerWidth: 1920, innerHeight: 1080 };
const createCursor = () => new OverlayCursor({ doc: fakeDocument(), win: VIEW });

describe('pickCursorStart: where the cursor appears', () => {
  it('is the middle of the screen', () => {
    expect(pickCursorStart(1920, 1080)).toEqual({ x: 960, y: 540 });
    expect(pickCursorStart(1920, 1080, [rect(700, 600, 160, 150)])).toEqual({ x: 960, y: 540 }); // buttons elsewhere
  });

  it('moves above the buttons when the middle is on one of them (or right next to it)', () => {
    const start = pickCursorStart(1920, 1080, [rect(880, 500, 160, 150), rect(700, 520, 160, 150)]);
    expect(start.x).toBe(960);
    expect(start.y).toBeLessThan(500 - 10);
    expect(findRectAt(start.x, start.y, [rect(880, 500, 160, 150)])).toBe(-1);

    const near = pickCursorStart(1920, 1080, [rect(880, 548, 160, 150)]); // 8 px under the middle
    expect(near.y).toBeLessThan(540);
  });

  it('moves below the buttons when there is no room above', () => {
    const start = pickCursorStart(800, 450, [rect(300, 10, 200, 260)]);
    expect(start.y).toBeGreaterThan(270);
    expect(start.y).toBeLessThan(450);
  });

  it('copes with a missing viewport and empty rects', () => {
    expect(pickCursorStart(undefined, undefined)).toEqual({ x: 0, y: 0 });
    expect(pickCursorStart(1000, 600, [null, rect(0, 0, 0, 0)])).toEqual({ x: 500, y: 300 });
  });
});

describe('clampCursor and findRectAt', () => {
  it('keeps the tip inside the viewport', () => {
    expect(clampCursor(-5, 2000, 1920, 1080)).toEqual({ x: 0, y: 1079 });
    expect(clampCursor(100, 200, 1920, 1080)).toEqual({ x: 100, y: 200 });
  });

  it('finds the rect under a point', () => {
    const rects = [rect(0, 0, 10, 10), rect(20, 0, 10, 10)];
    expect(findRectAt(25, 5, rects)).toBe(1);
    expect(findRectAt(15, 5, rects)).toBe(-1);
    expect(findRectAt(5, 5)).toBe(-1);
  });
});

describe('OverlayCursor', () => {
  it('appears in the middle of the screen and moves with the mouse', () => {
    const cursor = createCursor();
    expect(cursor.visible).toBe(false);
    cursor.show();
    expect(cursor.visible).toBe(true);
    expect([cursor.x, cursor.y]).toEqual([960, 540]);
    expect(cursor.moved).toBe(false);

    cursor.moveBy(-200, 130);
    expect([cursor.x, cursor.y]).toEqual([760, 670]);
    expect(cursor.moved).toBe(true);
  });

  it('follows the buttons with its start spot until the player moves it', () => {
    const cursor = createCursor();
    cursor.show();
    cursor.show([rect(880, 500, 160, 150)]); // the overlay settled: a card is under the middle now
    expect(cursor.y).toBeLessThan(500);

    cursor.moveBy(0, 100);
    const y = cursor.y;
    cursor.show([rect(880, 300, 160, 400)]);
    expect(cursor.y).toBe(y); // the player's position is kept
  });

  it('stays inside the screen', () => {
    const cursor = createCursor();
    cursor.show();
    cursor.moveBy(-5000, 5000);
    expect([cursor.x, cursor.y]).toEqual([0, 1079]);
  });

  it('does not move while hidden, and a zero move is not a move', () => {
    const cursor = createCursor();
    cursor.moveBy(50, 50);
    expect([cursor.x, cursor.y]).toEqual([0, 0]);
    cursor.show();
    cursor.moveBy(0, 0);
    expect(cursor.moved).toBe(false);
  });

  it('keeps its place while the same overlay hides and shows it, and starts over after forget()', () => {
    const cursor = createCursor();
    cursor.show();
    cursor.moveBy(100, 0);
    cursor.hide();
    cursor.show();
    expect(cursor.x).toBe(1060);

    cursor.hide();
    cursor.forget();
    cursor.show();
    expect([cursor.x, cursor.y]).toEqual([960, 540]);
    expect(cursor.moved).toBe(false);
  });

  it('marks the button under it and unmarks it when it leaves or hides', () => {
    const cursor = createCursor();
    const a = fakeButton({ left: 0, top: 0 });
    const b = fakeButton({ left: 200, top: 0 });
    cursor.show();
    cursor.setHover(a);
    expect(a.classes.has(OVERLAY_CURSOR_HOVER_CLASS)).toBe(true);
    cursor.setHover(b);
    expect(a.classes.has(OVERLAY_CURSOR_HOVER_CLASS)).toBe(false);
    expect(b.classes.has(OVERLAY_CURSOR_HOVER_CLASS)).toBe(true);
    cursor.hide();
    expect(b.classes.has(OVERLAY_CURSOR_HOVER_CLASS)).toBe(false);
  });

  it('does nothing without a document', () => {
    const cursor = new OverlayCursor({ doc: null, win: null });
    cursor.show();
    expect(cursor.visible).toBe(false);
  });
});

describe("Game: the game's cursor on a round overlay", () => {
  function createGame({ buttons = [], locked = true } = {}) {
    const game = Object.create(Game.prototype);
    Object.assign(game, {
      input: { isPointerLocked: locked, consumeLookDelta: vi.fn(() => ({ x: 0, y: 0 })) },
      canvas: { style: {} },
      startFlow: { isGameplayActive: () => true },
      _roundResetPending: true,
      _roundOverlay: { querySelectorAll: () => buttons },
      _overlayCursor: createCursor(),
      _canvasCursor: '',
      _handleRoundOverlayClick: vi.fn(),
    });
    return game;
  }
  const press = (button = 0) => ({ button, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() });
  // Three cards under the middle of a 1920x1080 screen, like the round-clear overlay.
  const cards = () => [
    fakeButton({ left: 690, top: 600, offer: 'boost:power-shot' }),
    fakeButton({ left: 880, top: 600, offer: 'boost:extra-life' }),
    fakeButton({ left: 1070, top: 600, offer: 'boost:cloud-magnet' }),
  ];

  it('shows for a captured mouse while a button can be clicked, in the middle of the screen', () => {
    const game = createGame({ buttons: cards() });
    game._syncOverlayCursor();
    expect(game._overlayCursor.visible).toBe(true);
    expect([game._overlayCursor.x, game._overlayCursor.y]).toEqual([960, 540]);
    expect(game.input.consumeLookDelta).toHaveBeenCalled(); // moving the cursor is not a look turn
  });

  it.each([
    ['the mouse is not captured (the system cursor is there)', (game) => { game.input.isPointerLocked = false; }],
    ['the pause menu is open', (game) => { game.pauseMenu = { isPaused: true }; }],
    ['an ad is on screen', (game) => { game._adActive = true; }],
    ['no round overlay is up', (game) => { game._roundResetPending = false; }],
  ])('stays hidden when %s', (_label, arrange) => {
    const game = createGame({ buttons: cards() });
    arrange(game);
    game._syncOverlayCursor();
    expect(game._overlayCursor.visible).toBe(false);
  });

  it('stays hidden when every button is disabled (the ad is loading) or there is none', () => {
    const busy = createGame({ buttons: [fakeButton({ left: 880, top: 600, disabled: true })] });
    busy._syncOverlayCursor();
    expect(busy._overlayCursor.visible).toBe(false);

    const none = createGame();
    none._overlayCursor = null;
    none._syncOverlayCursor();
    expect(none._overlayCursor).toBeNull(); // not even created
  });

  it('a press over a card is that card\'s click and does not reach the game', () => {
    const buttons = cards();
    const game = createGame({ buttons });
    game._syncOverlayCursor();
    game._handleOverlayCursorMove({ movementX: -180, movementY: 120 }); // onto the first card
    expect(buttons[0].classes.has(OVERLAY_CURSOR_HOVER_CLASS)).toBe(true);

    const event = press();
    game._handleOverlayCursorDown(event);
    expect(game._handleRoundOverlayClick).toHaveBeenCalledTimes(1);
    expect(game._handleRoundOverlayClick.mock.calls[0][0].target).toBe(buttons[0]);
    expect(event.stopImmediatePropagation).toHaveBeenCalled();
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('a press next to the cards stays a click into the game (the loss screen retries on it)', () => {
    const game = createGame({ buttons: cards() });
    game._syncOverlayCursor();
    game._handleOverlayCursorMove({ movementX: 0, movementY: -200 });
    const event = press();
    game._handleOverlayCursorDown(event);
    expect(game._handleRoundOverlayClick).not.toHaveBeenCalled();
    expect(event.stopImmediatePropagation).not.toHaveBeenCalled();
  });

  it('a press over a disabled card does nothing at all', () => {
    const buttons = cards();
    buttons[1].disabled = true; // the boost already picked
    const game = createGame({ buttons });
    game._syncOverlayCursor();
    game._handleOverlayCursorMove({ movementX: 0, movementY: 120 });
    expect(buttons[1].classes.has(OVERLAY_CURSOR_HOVER_CLASS)).toBe(false);
    const event = press();
    game._handleOverlayCursorDown(event);
    expect(game._handleRoundOverlayClick).not.toHaveBeenCalled();
    expect(event.stopImmediatePropagation).toHaveBeenCalled(); // and it is not a "click to retry" either
  });

  it('a click left over from the round presses nothing: the cursor has not been moved yet', () => {
    // No room to start off the button: the cursor sits on it, unmoved.
    const buttons = [fakeButton({ left: 0, top: 0, width: 1920, height: 1080 })];
    const game = createGame({ buttons });
    game._syncOverlayCursor();
    const event = press();
    game._handleOverlayCursorDown(event);
    expect(game._handleRoundOverlayClick).not.toHaveBeenCalled();
    expect(event.stopImmediatePropagation).toHaveBeenCalled();
  });

  it('ignores the right button and presses while the cursor is not shown', () => {
    const buttons = cards();
    const game = createGame({ buttons });
    game._syncOverlayCursor();
    game._handleOverlayCursorMove({ movementX: -180, movementY: 120 });
    const right = press(2);
    game._handleOverlayCursorDown(right);
    expect(right.stopImmediatePropagation).not.toHaveBeenCalled();

    game.input.isPointerLocked = false; // Esc: the system cursor took over
    const left = press();
    game._handleOverlayCursorDown(left);
    expect(left.stopImmediatePropagation).not.toHaveBeenCalled();
    expect(game._handleRoundOverlayClick).not.toHaveBeenCalled();
  });

  it('hides when the offer is gone and starts from the middle again on the next overlay', () => {
    const buttons = cards();
    const game = createGame({ buttons });
    game._syncOverlayCursor();
    game._handleOverlayCursorMove({ movementX: 300, movementY: 0 });

    game._roundResetPending = false; // the next round runs
    game._syncOverlayCursor();
    expect(game._overlayCursor.visible).toBe(false);

    game._roundResetPending = true;
    game._syncOverlayCursor();
    expect([game._overlayCursor.x, game._overlayCursor.y]).toEqual([960, 540]);
  });

  it('gives the system cursor a shape that can be found: arrow on an overlay, hand on the PLAY prompt', () => {
    const game = createGame({ locked: false });
    game._syncOverlayCursor();
    expect(game.canvas.style.cursor).toBe('default');

    game._roundResetPending = false;
    game._continuePrompt = { visible: true };
    game._syncOverlayCursor();
    expect(game.canvas.style.cursor).toBe('pointer');

    game._continuePrompt.visible = false;
    game._syncOverlayCursor();
    expect(game.canvas.style.cursor).toBe(''); // back to the stylesheet (crosshair in play)
  });

  it('leaves the title screen\'s cursor alone during the demo battle', () => {
    const game = createGame({ locked: false });
    game.startFlow = { isGameplayActive: () => false };
    game._syncOverlayCursor();
    expect(game.canvas.style.cursor ?? '').toBe('');
  });
});
