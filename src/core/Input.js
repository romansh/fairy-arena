import {
  cursorSteer,
  stickSteer,
  clampToRadius,
  getTouchStickRadius,
} from './steering.js';

const ARROW_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const STEER_KEYS = new Set([...ARROW_KEYS, 'KeyW', 'KeyA', 'KeyS', 'KeyD']);

// A pointer-lock request that has neither succeeded nor failed after this long counts as refused.
const LOCK_REQUEST_TIMEOUT_MS = 800;
// When that timer itself fires this late, the page was busy (first frames after the click on a
// slow machine) and the browser's answer may be queued right behind it: wait this much longer once.
const LOCK_TIMEOUT_STALL_MS = 200;
const LOCK_TIMEOUT_GRACE_MS = 350;
// Mouse events this soon after a touch are the browser's emulation of that touch, not a mouse.
const TOUCH_MOUSE_GRACE_MS = 800;
// The cursor has to really move (px) before it takes steering back from the keys: browsers
// send synthetic mousemoves at the same spot when the page under a resting cursor changes.
const CURSOR_MOVE_THRESHOLD_PX = 2;
// ...and a hand resting on the mouse while the other one steers with the keys nudges it by a few
// px now and then: the cursor takes steering back once it is this far (px) from where it was
// when the keys took over.
export const CURSOR_TAKEOVER_PX = 12;
// A touch that ends this quickly and this close to where it started is a tap (= a click).
const TOUCH_TAP_MAX_MOVE_PX = 18;
const TOUCH_TAP_MAX_DURATION_MS = 320;

function isFormControl(target) {
  const tag = target?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable === true;
}

function now() {
  return performance.now();
}

export const INPUT_MODES = Object.freeze(['mouse', 'keyboard', 'touch']);

/**
 * Mouse, keyboard and touch input.
 *
 * Three ways to steer the fairy, see `controlMode`:
 * - 'locked': the mouse is captured (pointer lock) and its movement turns the fairy.
 * - 'cursor': cursor-follow. The system cursor stays visible and its offset from the
 *   canvas centre is an analog steering command (`getAnalogSteer`). Used when mouse capture
 *   is off, when the browser or the embedding page refuses the pointer lock, and in the
 *   moments the lock is not held.
 * - 'touch': a relative virtual stick under the first finger, a second finger brakes.
 * The keyboard (arrows / WASD) works in all of them; the device used last steers.
 *
 * Touch mode is never guessed from feature detection (CrazyGames asks games not to decide
 * on mobile controls from ontouchstart / maxTouchPoints): it starts with the first real
 * touch and ends with the first real mouse move, click or key press. `setInputMode` is
 * the single entry point, so a platform layer can also set it from the portal's device info.
 */
export class Input {
  constructor(canvas) {
    this._canvas = canvas;
    this._pressed = false;
    this._clicked = false;
    this._rightClicked = false;
    this._released = false;
    this._pressTime = 0;
    this._clickTimes = [];
    this._mouseX = 0;
    this._mouseY = 0;
    this._ndcX = 0;
    this._ndcY = 0;
    this._lookDeltaX = 0;
    this._lookDeltaY = 0;
    this._pointerLocked = false;
    this._pointerLockRetryAfter = 0;
    this._anyClickEver = false;
    this._interactionCallbacks = [];
    this._pointerLockCallbacks = [];
    this._pointerLockRefusedCallbacks = [];
    this._keysPressed = new Set();
    this._steerAxes = { x: 0, y: 0 };
    this._analogSteer = { x: 0, y: 0, active: false };
    // 'pointer' (mouse / finger) or 'keys': whichever steered last owns the analog modes.
    this._lastSteerDevice = 'pointer';
    // Where the cursor rested when the keys last took the steering (see CURSOR_TAKEOVER_PX).
    this._keysAnchorX = null;
    this._keysAnchorY = null;
    // Brake: held right mouse button, or Space unless Space was just used for something else.
    this._rightHeld = false;
    this._brakeKeySwallowed = false;

    // Pointer-lock policy. The player can switch capture off; the browser can refuse it.
    this._captureEnabled = true;
    this._lockEverGranted = false;
    // Sticky for the session: a request failed before any lock was ever granted (no API,
    // an iframe without pointer-lock rights, a refusing browser). No more requests then.
    this._lockUnavailable = typeof canvas?.requestPointerLock !== 'function';
    this._lockRequestId = 0;
    this._lockRequestedAt = -Infinity;
    this._lockTimeout = null;

    // Cursor-follow state: canvas-relative cursor position and whether it may steer.
    this._cursorActive = false; // inside the canvas and moved since the last reset
    this._cursorHalfW = 0;
    this._cursorHalfH = 0;
    this._lastClientX = null;
    this._lastClientY = null;

    // 'mouse' | 'keyboard' | 'touch': the kind of device used last (see setInputMode).
    this._inputMode = 'mouse';
    // Touch state: the first finger is the stick, any further finger brakes.
    this._lastTouchAt = -Infinity;
    this._stickTouchId = null;
    this._stickOriginX = 0;
    this._stickOriginY = 0;
    this._stickDX = 0;
    this._stickDY = 0;
    this._stickRadius = 70;
    this._brakeTouchIds = new Set();
    this._touchTapCandidates = new Map();
    this._stickView = { active: false, originX: 0, originY: 0, knobX: 0, knobY: 0, radius: 70 };
    this._knobScratch = { x: 0, y: 0 };

    this._onDown = this._onDown.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onWindowUp = this._onWindowUp.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onWindowMouseOut = this._onWindowMouseOut.bind(this);
    this._onPointerLockChange = this._onPointerLockChange.bind(this);
    this._onPointerLockError = this._onPointerLockError.bind(this);
    this._onContext = (e) => e.preventDefault();
    this._onTouchStart = this._onTouchStart.bind(this);
    this._onTouchMove = this._onTouchMove.bind(this);
    this._onTouchEnd = this._onTouchEnd.bind(this);
    this._onTouchCancel = this._onTouchCancel.bind(this);
    this._onAnyTouch = this._onAnyTouch.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = this._onBlur.bind(this);

    canvas.addEventListener('mousedown', this._onDown);
    canvas.addEventListener('mouseup', this._onUp);
    canvas.addEventListener('contextmenu', this._onContext);
    canvas.addEventListener('touchstart', this._onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', this._onTouchMove, { passive: false });
    canvas.addEventListener('touchend', this._onTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', this._onTouchCancel);
    // Taps on the UI above the canvas (PLAY, the pause button, overlays) never reach the canvas
    // listeners, yet the browser follows them with emulated mouse events all the same.
    window.addEventListener('touchstart', this._onAnyTouch, { capture: true, passive: true });
    window.addEventListener('touchend', this._onAnyTouch, { capture: true, passive: true });
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    document.addEventListener('pointerlockerror', this._onPointerLockError);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    // The cursor is followed over HUD elements too, so the move listener sits on the window.
    window.addEventListener('mousemove', this._onMove);
    window.addEventListener('mouseout', this._onWindowMouseOut);
    // The right button can be released outside the canvas (a HUD button, another window).
    window.addEventListener('mouseup', this._onWindowUp);
  }

  _onKeyDown(e) {
    // Typing in a pause-menu field or dragging a slider with the arrows is not steering.
    if (isFormControl(e.target)) return;
    if (!e.repeat) this.setInputMode('keyboard');
    if (STEER_KEYS.has(e.code) && !this._keysPressed.has(e.code)) this._giveSteeringToKeys();
    this._keysPressed.add(e.code);
    // Arrow keys would otherwise scroll the page the game is embedded in.
    if (ARROW_KEYS.has(e.code)) e.preventDefault?.();
  }

  _onKeyUp(e) {
    this._keysPressed.delete(e.code);
    if (e.code === 'Space') this._brakeKeySwallowed = false;
  }

  _onBlur() {
    // keyup / mouseup / touchend never arrive for keys, buttons and fingers still held when
    // the window loses focus.
    this._keysPressed.clear();
    this._brakeKeySwallowed = false;
    this._rightHeld = false;
    this._cursorActive = false;
    this._releaseStick();
    this._brakeTouchIds.clear();
  }

  _onDown(e) {
    // Mouse events right after a touch are the browser's emulation of that touch.
    if (this._isEmulatedMouseEvent()) return;
    this.setInputMode('mouse');
    e.preventDefault?.();
    // Cancelling mousedown also cancels the browser's focus change: inside an iframe (portal
    // embeds) the frame would never get the keyboard (arrows, Space, P / Esc). Take it here.
    this._focusWindow();
    if (e.button === 2) {
      this._rightClicked = true;
      this._rightHeld = true;
      this._triggerFirstInteraction();
      return;
    }
    if (!this._pointerLocked) this.requestPointerLock();
    this._pressed = true;
    this._clicked = true;
    this._pressTime = now();
    this._triggerFirstInteraction();
  }

  _triggerFirstInteraction() {
    const t = now();
    this._clickTimes.push(t);
    if (this._clickTimes.length > 10) this._clickTimes.shift();
    if (!this._anyClickEver) {
      this._anyClickEver = true;
      for (const callback of this._interactionCallbacks) {
        callback();
      }
    }
  }

  _onUp(e) {
    if (e?.button === 2) {
      // Letting go of the brake must not also release the held fire button.
      this._rightHeld = false;
      return;
    }
    if (this._pressed) {
      this._pressed = false;
      this._released = true;
    }
  }

  _onWindowUp(e) {
    if (e?.button === 2) this._rightHeld = false;
  }

  // --- Touch: relative virtual stick + second-finger brake ---

  /**
   * Any touch anywhere on the page, including the UI above the canvas. It only notes that the
   * player is on a touch screen (touch controls and copy, no pointer lock) and when, so the
   * emulated mouse events that follow a tap are not taken for a real mouse.
   */
  _onAnyTouch() {
    this._lastTouchAt = now();
    this.setInputMode('touch');
  }

  _onTouchStart(e) {
    // No scrolling, zooming or long-press menu on the canvas.
    e.preventDefault?.();
    this._lastTouchAt = now();
    this.setInputMode('touch');
    this._triggerFirstInteraction();

    for (const touch of e.changedTouches ?? []) {
      if (this._stickTouchId === null) {
        // The first finger is the stick: where it lands is the centre, the drag steers.
        this._stickTouchId = touch.identifier;
        this._stickOriginX = touch.clientX;
        this._stickOriginY = touch.clientY;
        this._stickDX = 0;
        this._stickDY = 0;
        this._stickRadius = getTouchStickRadius(globalThis.window?.innerWidth, globalThis.window?.innerHeight);
        this._lastSteerDevice = 'pointer';
        // ...and, if it ends quickly without moving, it was a tap (start / continue).
        this._touchTapCandidates.set(touch.identifier, {
          startX: touch.clientX,
          startY: touch.clientY,
          startTime: this._lastTouchAt,
        });
      } else {
        // Any further finger held anywhere brakes.
        this._brakeTouchIds.add(touch.identifier);
      }
    }
  }

  _onTouchMove(e) {
    e.preventDefault?.();
    this._lastTouchAt = now();
    for (const touch of e.changedTouches ?? []) {
      const tapCandidate = this._touchTapCandidates.get(touch.identifier);
      if (tapCandidate) {
        const movedX = touch.clientX - tapCandidate.startX;
        const movedY = touch.clientY - tapCandidate.startY;
        if (Math.hypot(movedX, movedY) > TOUCH_TAP_MAX_MOVE_PX) {
          this._touchTapCandidates.delete(touch.identifier);
        }
      }
      if (touch.identifier === this._stickTouchId) {
        this._stickDX = touch.clientX - this._stickOriginX;
        this._stickDY = touch.clientY - this._stickOriginY;
        this._lastSteerDevice = 'pointer';
      }
    }
  }

  _onTouchEnd(e) {
    // A handled touch must not turn into emulated mouse events (and a click) afterwards.
    if (e?.cancelable !== false) e?.preventDefault?.();
    this._endTouches(e, true);
  }

  _onTouchCancel(e) {
    this._endTouches(e, false);
  }

  _endTouches(e, allowTap) {
    const t = now();
    this._lastTouchAt = t;
    for (const touch of e?.changedTouches ?? []) {
      const tapCandidate = this._touchTapCandidates.get(touch.identifier);
      if (tapCandidate) {
        const movedDistance = Math.hypot(touch.clientX - tapCandidate.startX, touch.clientY - tapCandidate.startY);
        if (allowTap && movedDistance <= TOUCH_TAP_MAX_MOVE_PX && (t - tapCandidate.startTime) <= TOUCH_TAP_MAX_DURATION_MS) {
          this._clicked = true;
          this._pressTime = t;
        }
        this._touchTapCandidates.delete(touch.identifier);
      }
      if (touch.identifier === this._stickTouchId) this._releaseStick();
      this._brakeTouchIds.delete(touch.identifier);
    }
  }

  _releaseStick() {
    this._stickTouchId = null;
    this._stickDX = 0;
    this._stickDY = 0;
  }

  // --- Mouse movement: relative under pointer lock, absolute (cursor-follow) otherwise ---

  _onMove(e) {
    if (this._pointerLocked) {
      this._lookDeltaX += e.movementX || 0;
      this._lookDeltaY += e.movementY || 0;
      return;
    }
    if (this._isEmulatedMouseEvent()) return;
    const clientX = Number(e.clientX);
    const clientY = Number(e.clientY);
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;

    const moved = this._lastClientX === null
      || Math.abs(clientX - this._lastClientX) >= CURSOR_MOVE_THRESHOLD_PX
      || Math.abs(clientY - this._lastClientY) >= CURSOR_MOVE_THRESHOLD_PX;
    if (!moved) return; // a synthetic move at the same spot changes nothing
    if (this._lastClientX !== null) this.setInputMode('mouse'); // a real move, not the first report
    this._lastClientX = clientX;
    this._lastClientY = clientY;
    // A nudge of a resting hand leaves the steering with the keys. The keys took over before
    // the cursor was ever reported: its first report is where it rests.
    if (this._lastSteerDevice === 'keys' && this._keysAnchorX == null) {
      this._keysAnchorX = clientX;
      this._keysAnchorY = clientY;
    }
    const keysKeepSteering = this._lastSteerDevice === 'keys'
      && Math.hypot(clientX - this._keysAnchorX, clientY - this._keysAnchorY) < CURSOR_TAKEOVER_PX;

    const rect = this._canvas.getBoundingClientRect?.() ?? { left: 0, top: 0, width: 0, height: 0 };
    const width = Math.max(0, rect.width || 0);
    const height = Math.max(0, rect.height || 0);
    this._mouseX = clientX - (rect.left || 0);
    this._mouseY = clientY - (rect.top || 0);
    this._cursorHalfW = width * 0.5;
    this._cursorHalfH = height * 0.5;
    this._ndcX = width > 0 ? (this._mouseX / width) * 2 - 1 : 0;
    this._ndcY = height > 0 ? -(this._mouseY / height) * 2 + 1 : 0;
    // Outside the canvas the cursor gives no command: the fairy flies level and straight.
    this._cursorActive = width > 0 && height > 0
      && this._mouseX >= 0 && this._mouseX <= width
      && this._mouseY >= 0 && this._mouseY <= height;
    if (!keysKeepSteering) this._lastSteerDevice = 'pointer';
  }

  /** A fresh steering key press (or a keyboard start): the keys steer until the cursor really moves. */
  _giveSteeringToKeys() {
    this._lastSteerDevice = 'keys';
    this._keysAnchorX = this._lastClientX ?? null;
    this._keysAnchorY = this._lastClientY ?? null;
  }

  _onWindowMouseOut(e) {
    // relatedTarget is null when the cursor leaves the window (or the iframe) altogether.
    if (e?.relatedTarget == null) this._cursorActive = false;
  }

  // --- Pointer lock ---

  _onPointerLockChange() {
    this._pointerLocked = document.pointerLockElement === this._canvas;
    // Gaining or losing the lock can swallow the mouseup / keyup of a held brake.
    this._rightHeld = false;
    this._keysPressed.delete('Space');
    // Where the cursor is after the switch is unknown until it moves again.
    this._cursorActive = false;
    this._lockRequestedAt = -Infinity;
    this._clearLockTimeout();
    if (this._pointerLocked) {
      this._lockEverGranted = true;
      this._lockUnavailable = false;
      this.resetPointerState({ recenter: true, clearClicks: true });
    }
    if (!this._pointerLocked) {
      this._pointerLockRetryAfter = Math.max(this._pointerLockRetryAfter, now() + 900);
    }
    for (const callback of this._pointerLockCallbacks) {
      callback(this._pointerLocked);
    }
  }

  _onPointerLockError() {
    this._handleLockRefused(this._lockRequestId);
  }

  _clearLockTimeout() {
    if (this._lockTimeout !== null) {
      clearTimeout(this._lockTimeout);
      this._lockTimeout = null;
    }
  }

  /** The request `requestId` failed (rejected, pointerlockerror, threw or timed out). */
  _handleLockRefused(requestId) {
    if (requestId !== this._lockRequestId || this._lockRequestedAt === -Infinity) return; // handled already
    if (this._pointerLocked) return;
    this._lockRequestedAt = -Infinity;
    this._clearLockTimeout();
    this._pointerLockRetryAfter = now() + 1100;
    // Never granted in this session: this browser / embed does not give it. Stop asking.
    if (!this._lockEverGranted) this._lockUnavailable = true;
    for (const callback of this._pointerLockRefusedCallbacks) {
      callback();
    }
  }

  /**
   * Asks for the pointer lock if the player wants mouse capture and this page can get it.
   * Must run inside a user gesture. Returns true when a request is (already) in flight.
   * A refusal, an error or no answer within LOCK_REQUEST_TIMEOUT_MS switches the game to
   * cursor-follow (see onPointerLockRefused).
   */
  requestPointerLock({ force = false } = {}) {
    if (this._pointerLocked || !this.wantsPointerLock) return false;
    if (this.isLockRequestPending) return true;
    const t = now();
    if (!force && t < this._pointerLockRetryAfter) return false;

    const requestId = ++this._lockRequestId;
    this._lockRequestedAt = t;
    this._clearLockTimeout();
    let result;
    try {
      result = this._canvas.requestPointerLock();
    } catch {
      this._handleLockRefused(requestId);
      return false;
    }
    if (result && typeof result.catch === 'function') {
      result.catch(() => this._handleLockRefused(requestId));
    }
    this._lockTimeout = setTimeout(() => this._onLockTimeout(requestId, false), LOCK_REQUEST_TIMEOUT_MS);
    return true;
  }

  _onLockTimeout(requestId, graceUsed) {
    this._lockTimeout = null;
    if (requestId !== this._lockRequestId || this._lockRequestedAt === -Infinity || this._pointerLocked) return;
    const lateMs = now() - this._lockRequestedAt - LOCK_REQUEST_TIMEOUT_MS;
    if (!graceUsed && lateMs > LOCK_TIMEOUT_STALL_MS) {
      this._lockTimeout = setTimeout(() => this._onLockTimeout(requestId, true), LOCK_TIMEOUT_GRACE_MS);
      return;
    }
    this._handleLockRefused(requestId);
  }

  /** Player preference "Mouse capture". Off: clicks never ask for the pointer lock. */
  setCaptureEnabled(enabled) {
    this._captureEnabled = enabled !== false;
    // Switching it (back) on is the player asking to try again.
    if (this._captureEnabled && typeof this._canvas?.requestPointerLock === 'function') {
      this._lockUnavailable = false;
    }
    if (!this._captureEnabled) {
      this._lockRequestedAt = -Infinity;
      this._clearLockTimeout();
    }
  }

  get captureEnabled() { return this._captureEnabled; }
  get isPointerLockUnavailable() { return this._lockUnavailable; }

  /** True when a click should ask for the pointer lock: capture on, mouse device, lock obtainable. */
  get wantsPointerLock() {
    return this._captureEnabled && this._inputMode !== 'touch' && !this._lockUnavailable;
  }

  get isLockRequestPending() {
    // _lockRequestedAt is reset as soon as the request is answered or given up on.
    return !this._pointerLocked && this._lockRequestedAt !== -Infinity;
  }

  /** 'touch' | 'locked' | 'cursor' (see the class comment). */
  get controlMode() {
    if (this._inputMode === 'touch') return 'touch';
    if (this._pointerLocked) return 'locked';
    return 'cursor';
  }

  /** 'pointer' or 'keys': the device that steered last (a fresh key press, or a real move). */
  get lastSteerDevice() { return this._lastSteerDevice; }

  /**
   * Analog steering command of the cursor-follow and touch modes, in -1..1 like
   * getSteerAxes (x = right, y = up). `active` is false under pointer lock, where the
   * relative mouse movement steers instead. Neutral (0, 0) while the cursor is outside the
   * canvas or has not moved since the last reset, while no finger is on the stick, and
   * while a pointer-lock request is still in flight. The returned object is reused.
   */
  getAnalogSteer() {
    const out = this._analogSteer;
    out.x = 0;
    out.y = 0;
    const mode = this.controlMode;
    out.active = mode !== 'locked';
    if (mode === 'touch') {
      if (this._stickTouchId !== null) stickSteer(this._stickDX, this._stickDY, this._stickRadius, out);
    } else if (mode === 'cursor' && this._cursorActive && !this.isLockRequestPending) {
      cursorSteer(
        this._mouseX - this._cursorHalfW,
        this._mouseY - this._cursorHalfH,
        this._cursorHalfW,
        this._cursorHalfH,
        out,
      );
    }
    return out;
  }

  /** What the on-screen stick should show (client px). The returned object is reused. */
  getTouchStickView() {
    const view = this._stickView;
    view.active = this._inputMode === 'touch' && this._stickTouchId !== null;
    view.originX = this._stickOriginX;
    view.originY = this._stickOriginY;
    view.radius = this._stickRadius;
    const knob = clampToRadius(this._stickDX, this._stickDY, this._stickRadius, this._knobScratch);
    view.knobX = knob.x;
    view.knobY = knob.y;
    return view;
  }

  get isPressed() { return this._pressed; }
  get wasClicked() { return this._clicked; }
  get wasRightClicked() { return this._rightClicked; }
  get wasReleased() { return this._released; }
  get anyClickEver() { return this._anyClickEver; }
  get isPointerLocked() { return this._pointerLocked; }
  /** True in touch mode (the last device used was a finger, or the platform said so). */
  get isTouchDevice() { return this._inputMode === 'touch'; }
  /** 'mouse' | 'keyboard' | 'touch' */
  get inputMode() { return this._inputMode; }

  /**
   * The single switch between touch and mouse / keyboard controls. Real input calls it (first
   * touch, first real mouse move or click, first key press); a platform layer may call it with
   * the portal's device info. Returns true when the mode changed. Leaving touch mode lets go
   * of the stick and the brake fingers; entering it drops a pending pointer-lock request.
   */
  setInputMode(mode) {
    if (!INPUT_MODES.includes(mode) || mode === this._inputMode) return false;
    const wasTouch = this._inputMode === 'touch';
    this._inputMode = mode;
    if (wasTouch && mode !== 'touch') {
      this._releaseStick();
      this._brakeTouchIds.clear();
      this._touchTapCandidates.clear();
    }
    if (mode === 'touch') {
      this._cursorActive = false;
      this._lockRequestedAt = -Infinity;
      this._clearLockTimeout();
    }
    return true;
  }

  _focusWindow() {
    try {
      if (globalThis.document?.hasFocus?.() === false) globalThis.window?.focus?.();
    } catch {
      // Focus is best effort.
    }
  }

  /** Mouse events within a moment of a touch are the browser emulating that touch. */
  _isEmulatedMouseEvent() {
    return now() - this._lastTouchAt < TOUCH_MOUSE_GRACE_MS;
  }
  get mouseNDC() { return { x: this._ndcX, y: this._ndcY }; }

  isKeyPressed(code) {
    return this._keysPressed.has(code);
  }

  /**
   * Keyboard steering as two axes in -1..1: x = right - left, y = up - down.
   * Arrow keys and WASD both count; opposite keys cancel, so holding two
   * neighbouring keys (e.g. Up + Right) steers diagonally.
   * The returned object is reused between calls.
   */
  getSteerAxes() {
    const keys = this._keysPressed;
    const right = keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0;
    const left = keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0;
    const up = keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0;
    const down = keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0;
    this._steerAxes.x = right - left;
    this._steerAxes.y = up - down;
    return this._steerAxes;
  }

  /**
   * True while the brake is held: Space, the right mouse button, or a second finger.
   * A Space press that was already used for something else (starting the round,
   * dismissing an overlay) does not count until it is released and pressed again.
   */
  isBrakeHeld() {
    return this._rightHeld
      || this._brakeTouchIds.size > 0
      || (this._keysPressed.has('Space') && !this._brakeKeySwallowed);
  }

  /** Marks a Space press that is currently held as "used up": it will not brake. */
  swallowBrakeKey() {
    if (this._keysPressed.has('Space')) this._brakeKeySwallowed = true;
  }

  /**
   * Keyboard stand-in for a left click on the attract screen. Raises the same
   * edge-triggered click and the same first-interaction callbacks (audio unlock)
   * as a mouse press. Unlike a click it does not ask for pointer lock, so
   * keyboard-only play stays possible. Space also starts the round, so that
   * press must not double as the brake. A keyboard start hands steering to the keys,
   * so a cursor resting off-centre does not steer a keyboard pilot.
   */
  registerKeyboardClick(code) {
    this._clicked = true;
    this._pressTime = now();
    this._giveSteeringToKeys();
    if (code === 'Space') this.swallowBrakeKey();
    this._triggerFirstInteraction();
  }

  getHoldDuration() {
    return this._pressed ? now() - this._pressTime : 0;
  }

  getClickRate() {
    const t = now();
    let count = 0;
    for (let i = this._clickTimes.length - 1; i >= 0; i--) {
      if (t - this._clickTimes[i] < 2000) count++;
      else break;
    }
    if (this._clickTimes.length > 50) {
      this._clickTimes = this._clickTimes.slice(-count);
    }
    return count / 2; // clicks per second
  }

  onFirstInteraction(callback) {
    this._interactionCallbacks.push(callback);
  }

  onPointerLockChange(callback) {
    this._pointerLockCallbacks.push(callback);
  }

  /** Called when a pointer-lock request fails: the game continues in cursor-follow. */
  onPointerLockRefused(callback) {
    this._pointerLockRefusedCallbacks.push(callback);
  }

  consumeLookDelta() {
    const delta = { x: this._lookDeltaX, y: this._lookDeltaY };
    this._lookDeltaX = 0;
    this._lookDeltaY = 0;
    return delta;
  }

  resetPointerState({ recenter = false, clearClicks = false } = {}) {
    this._lookDeltaX = 0;
    this._lookDeltaY = 0;

    if (recenter) {
      let halfWidth = 0;
      let halfHeight = 0;
      try {
        const rect = this._canvas?.getBoundingClientRect?.();
        halfWidth = Math.max(0, (rect?.width ?? 0) * 0.5);
        halfHeight = Math.max(0, (rect?.height ?? 0) * 0.5);
      } catch {
        halfWidth = 0;
        halfHeight = 0;
      }
      this._mouseX = halfWidth;
      this._mouseY = halfHeight;
      this._ndcX = 0;
      this._ndcY = 0;
      // Cursor-follow restarts neutral (straight, level) until the cursor really moves.
      this._cursorActive = false;
    }

    if (clearClicks) {
      this._pressed = false;
      this._clicked = false;
      this._rightClicked = false;
      this._released = false;
      this._touchTapCandidates.clear();
    }
  }

  endFrame() {
    this._clicked = false;
    this._rightClicked = false;
    this._released = false;
  }

  destroy() {
    this._clearLockTimeout();
    this._canvas.removeEventListener('mousedown', this._onDown);
    this._canvas.removeEventListener('mouseup', this._onUp);
    this._canvas.removeEventListener('contextmenu', this._onContext);
    this._canvas.removeEventListener('touchstart', this._onTouchStart);
    this._canvas.removeEventListener('touchmove', this._onTouchMove);
    this._canvas.removeEventListener('touchend', this._onTouchEnd);
    this._canvas.removeEventListener('touchcancel', this._onTouchCancel);
    window.removeEventListener('touchstart', this._onAnyTouch, { capture: true });
    window.removeEventListener('touchend', this._onAnyTouch, { capture: true });
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    document.removeEventListener('pointerlockerror', this._onPointerLockError);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('mousemove', this._onMove);
    window.removeEventListener('mouseout', this._onWindowMouseOut);
    window.removeEventListener('mouseup', this._onWindowUp);
  }
}
