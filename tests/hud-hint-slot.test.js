import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HUD } from '../src/ui/HUD.js';

function makeEl() {
  const el = {
    style: {},
    children: [],
    parent: null,
    isConnected: true,
    textContent: '',
    appendChild(child) { child.parent = el; el.children.push(child); return child; },
    removeChild(child) { el.children = el.children.filter((c) => c !== child); child.parent = null; return child; },
    remove() { if (el.parent) el.parent.removeChild(el); el.isConnected = false; },
    classList: { toggle: vi.fn(), add: vi.fn(), remove: vi.fn() },
  };
  Object.defineProperty(el, 'firstChild', { get: () => el.children[0] ?? null });
  return el;
}

function makeHud() {
  const hud = Object.create(HUD.prototype);
  const slot = makeEl();
  const hint = makeEl();
  hint.style.display = 'none';
  slot.appendChild(hint);
  Object.assign(hud, {
    _attractMode: false,
    _pauseModeActive: false,
    _alertQueue: [],
    _activeAlert: null,
    _captureAlertContainer: makeEl(),
    _hintSlot: slot,
    _hintEl: hint,
    _hintShown: false,
    _hintHideTimer: null,
    _hintSlotFontScale: 0.75,
  });
  return hud;
}

describe('HUD first-round hint and commentary slot', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    globalThis.document = { createElement: () => makeEl() };
  });
  afterEach(() => {
    vi.useRealTimers();
    delete globalThis.document;
  });

  it('shows a hint, keeps showing it on repeated calls and fades it out', () => {
    const hud = makeHud();
    hud.showHint('Move the mouse to steer');
    expect(hud.hintVisible).toBe(true);
    expect(hud._hintEl.textContent).toBe('Move the mouse to steer');
    expect(hud._hintEl.style.display).toBe('block');
    hud.showHint('Move the mouse to steer');
    expect(hud._hintEl.style.opacity).toBe('1');

    hud.hideHint();
    expect(hud.hintVisible).toBe(false);
    expect(hud._hintEl.style.opacity).toBe('0');
    expect(hud._hintEl.style.display).toBe('block');
    vi.advanceTimersByTime(230);
    expect(hud._hintEl.style.display).toBe('none');
  });

  it('showing the next hint during the fade keeps it on screen', () => {
    const hud = makeHud();
    hud.showHint('one');
    hud.hideHint();
    hud.showHint('two');
    vi.advanceTimersByTime(300);
    expect(hud._hintEl.style.display).toBe('block');
    expect(hud._hintEl.style.opacity).toBe('1');
    expect(hud._hintEl.textContent).toBe('two');
  });

  it('follows a new text while it is up (the input mode changed)', () => {
    const hud = makeHud();
    hud.showHint('Move the mouse to steer');
    hud.showHint('Use arrow keys or WASD to steer');
    expect(hud._hintEl.textContent).toBe('Use arrow keys or WASD to steer');
  });

  it('ignores empty or non-string text and hiding when nothing shows', () => {
    const hud = makeHud();
    hud.showHint('');
    hud.showHint(null);
    expect(hud.hintVisible).toBe(false);
    expect(() => hud.hideHint()).not.toThrow();
  });

  it('commentary goes to the top-centre slot, other alerts stay at the bottom', () => {
    const hud = makeHud();
    hud.showCaptureAlert('Keep the pressure on.', '#bde9ff', 'commentary');
    expect(hud._hintSlot.children).toHaveLength(2); // the hint element and the alert
    expect(hud._captureAlertContainer.children).toHaveLength(0);
    const alert = hud._hintSlot.children[1];
    expect(alert.textContent).toBe('Keep the pressure on.');
    expect(alert.style.whiteSpace).toBe('normal');
    expect(parseFloat(alert.style.fontSize)).toBe(18); // 24 * 0.75
    vi.advanceTimersByTime(2300);
    expect(hud._hintSlot.children).toHaveLength(1);

    hud.showCaptureAlert('Petal got scooped', '#ffffff', 'capture');
    expect(hud._captureAlertContainer.children).toHaveLength(1);
    expect(hud._hintSlot.children).toHaveLength(1);
  });

  it('a visible hint has priority: commentary is dropped, not queued behind it', () => {
    const hud = makeHud();
    hud.showHint('Keep an enemy in front of you. You shoot automatically.');
    hud.showCaptureAlert('Keep the pressure on.', '#bde9ff', 'commentary');
    expect(hud._alertQueue).toHaveLength(0);
    expect(hud._hintSlot.children).toHaveLength(1);
    // other alerts are not affected
    hud.showCaptureAlert('Petal got scooped', '#ffffff', 'capture');
    expect(hud._captureAlertContainer.children).toHaveLength(1);
  });

  it('a reward alert goes ahead of the waiting ones', () => {
    const hud = makeHud();
    hud.showCaptureAlert('Petal got scooped', '#ffffff', 'capture');
    hud.showCaptureAlert('Moth got scooped', '#ffffff', 'capture');
    hud.showCaptureAlert('Star Fairy! +5 Fairy Dust', '#ffb8ee', 'capture', { first: true });
    hud.showCaptureAlert('Combo x2! +2 Fairy Dust', '#ffb8ee', 'capture', { first: true });
    expect(hud._activeAlert.el.textContent).toBe('Petal got scooped'); // the one on screen stays
    // rewards keep their own order
    expect(hud._alertQueue.map((alert) => alert.message)).toEqual(['Star Fairy! +5 Fairy Dust', 'Combo x2! +2 Fairy Dust', 'Moth got scooped']);
  });

  it('a hint that arrives while commentary is up replaces it', () => {
    const hud = makeHud();
    hud.showCaptureAlert('Their squad is thinning out.', '#ffd69a', 'commentary');
    hud.showCaptureAlert('Queued commentary', '#ffd69a', 'commentary');
    hud.showCaptureAlert('Queued capture', '#ffffff', 'capture');
    expect(hud._hintSlot.children).toHaveLength(2);
    hud.showHint('Push them into the cloud.');
    expect(hud._hintSlot.children).toEqual([hud._hintEl]);
    expect(hud._activeAlert).toBeNull();
    expect(hud._alertQueue.map((alert) => alert.message)).toEqual(['Queued capture']);
  });

  it('clearAlerts removes commentary from the slot but not the hint', () => {
    const hud = makeHud();
    hud.showHint('Drag to steer');
    hud._hintShown = false; // let a commentary in (the hint is between two steps)
    hud.showCaptureAlert('One rival left. Finish the round.', '#ffe082', 'commentary');
    expect(hud._hintSlot.children).toHaveLength(2);
    hud.clearAlerts();
    expect(hud._hintSlot.children).toEqual([hud._hintEl]);
  });
});
