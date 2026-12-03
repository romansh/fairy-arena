const ARROW_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

function isFormControl(target) {
  const tag = target?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable === true;
}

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
    this._keysPressed = new Set();
    this._steerAxes = { x: 0, y: 0 };
    // Brake: held right mouse button, or Space unless Space was just used for something else.
    this._rightHeld = false;
    this._brakeKeySwallowed = false;

    // Touch state
    this._isTouchDevice = false;
    this._lookTouchId = null;
    this._lookTouchPrevX = 0;
    this._lookTouchPrevY = 0;
    this._fireTouchId = null;
    this._touchTapCandidates = new Map();
    this._touchLookDeadzonePx = 1.5;
    this._touchTapMaxMovePx = 16;
    this._touchTapMaxDurationMs = 260;
    this._touchLookDeltaScale = 0.72;

    this._onDown = this._onDown.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onWindowUp = this._onWindowUp.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onPointerLockChange = this._onPointerLockChange.bind(this);
    this._onContext = (e) => e.preventDefault();
    this._onTouchStart = this._onTouchStart.bind(this);
    this._onTouchMove = this._onTouchMove.bind(this);
    this._onTouchEnd = this._onTouchEnd.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = this._onBlur.bind(this);

    canvas.addEventListener('mousedown', this._onDown);
    canvas.addEventListener('mouseup', this._onUp);
    canvas.addEventListener('mousemove', this._onMove);
    canvas.addEventListener('contextmenu', this._onContext);
    canvas.addEventListener('touchstart', this._onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', this._onTouchMove, { passive: false });
    canvas.addEventListener('touchend', this._onTouchEnd);
    canvas.addEventListener('touchcancel', this._onTouchEnd);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    // The right button can be released outside the canvas (a HUD button, another window).
    window.addEventListener('mouseup', this._onWindowUp);
  }

  _onKeyDown(e) {
    // Typing in a pause-menu field or dragging a slider with the arrows is not steering.
    if (isFormControl(e.target)) return;
    this._keysPressed.add(e.code);
    // Arrow keys would otherwise scroll the page the game is embedded in.
    if (ARROW_KEYS.has(e.code)) e.preventDefault?.();
  }

  _onKeyUp(e) {
    this._keysPressed.delete(e.code);
    if (e.code === 'Space') this._brakeKeySwallowed = false;
  }

  _onBlur() {
    // keyup / mouseup never arrive for keys and buttons still held when the window loses focus.
    this._keysPressed.clear();
    this._brakeKeySwallowed = false;
    this._rightHeld = false;
  }

  _onDown(e) {
    e.preventDefault();
    if (e.button === 2) {
      this._rightClicked = true;
      this._rightHeld = true;
      this._triggerFirstInteraction();
      return;
    }
    if (!this._pointerLocked && this._canvas.requestPointerLock) {
      const now = performance.now();
      if (now >= this._pointerLockRetryAfter) {
        try {
          const maybePromise = this._canvas.requestPointerLock();
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(() => {
              this._pointerLockRetryAfter = performance.now() + 1100;
            });
          }
        } catch {
          this._pointerLockRetryAfter = performance.now() + 1100;
        }
      }
    }
    this._pressed = true;
    this._clicked = true;
    this._pressTime = performance.now();
    this._triggerFirstInteraction();
  }

  _triggerFirstInteraction() {
    const now = performance.now();
    this._clickTimes.push(now);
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

  // --- Touch controls (item 15) ---
  _onTouchStart(e) {
    e.preventDefault();
    this._isTouchDevice = true;
    this._triggerFirstInteraction();

    const rect = this._canvas.getBoundingClientRect();
    const halfW = rect.width / 2;
    const now = performance.now();
    for (const touch of e.changedTouches) {
      const x = touch.clientX - rect.left;

      // The first finger always controls look so mobile aim can start anywhere.
      if (this._lookTouchId === null) {
        this._lookTouchId = touch.identifier;
        this._lookTouchPrevX = touch.clientX;
        this._lookTouchPrevY = touch.clientY;
      }

      // A touch that began on the right half may become a tap-to-fire gesture
      // if it stays mostly still and ends quickly.
      if (x > halfW) {
        this._touchTapCandidates.set(touch.identifier, {
          startX: touch.clientX,
          startY: touch.clientY,
          startTime: now,
        });
      }
    }
  }

  _onTouchMove(e) {
    e.preventDefault();
    for (const touch of e.changedTouches) {
      const tapCandidate = this._touchTapCandidates.get(touch.identifier);
      if (tapCandidate) {
        const movedX = touch.clientX - tapCandidate.startX;
        const movedY = touch.clientY - tapCandidate.startY;
        if (Math.hypot(movedX, movedY) > this._touchTapMaxMovePx) {
          this._touchTapCandidates.delete(touch.identifier);
        }
      }

      if (touch.identifier === this._lookTouchId) {
        const dx = touch.clientX - this._lookTouchPrevX;
        const dy = touch.clientY - this._lookTouchPrevY;
        const filteredDx = Math.abs(dx) >= this._touchLookDeadzonePx ? dx * this._touchLookDeltaScale : 0;
        const filteredDy = Math.abs(dy) >= this._touchLookDeadzonePx ? dy * this._touchLookDeltaScale : 0;
        this._lookDeltaX += filteredDx;
        this._lookDeltaY += filteredDy;
        this._lookTouchPrevX = touch.clientX;
        this._lookTouchPrevY = touch.clientY;
      }
    }
  }

  _onTouchEnd(e) {
    const now = performance.now();
    for (const touch of e.changedTouches) {
      if (touch.identifier === this._fireTouchId) {
        this._fireTouchId = null;
        this._pressed = false;
        this._released = true;
      }

      const tapCandidate = this._touchTapCandidates.get(touch.identifier);
      if (tapCandidate) {
        const movedX = touch.clientX - tapCandidate.startX;
        const movedY = touch.clientY - tapCandidate.startY;
        const movedDistance = Math.hypot(movedX, movedY);
        if (movedDistance <= this._touchTapMaxMovePx && (now - tapCandidate.startTime) <= this._touchTapMaxDurationMs) {
          this._clicked = true;
          this._pressTime = now;
        }
        this._touchTapCandidates.delete(touch.identifier);
      }

      if (touch.identifier === this._lookTouchId) {
        this._lookTouchId = null;
      }
    }
  }

  _onMove(e) {
    if (this._pointerLocked) {
      this._lookDeltaX += e.movementX || 0;
      this._lookDeltaY += e.movementY || 0;
      return;
    }
    const rect = this._canvas.getBoundingClientRect();
    this._mouseX = e.clientX - rect.left;
    this._mouseY = e.clientY - rect.top;
    this._ndcX = (this._mouseX / rect.width) * 2 - 1;
    this._ndcY = -(this._mouseY / rect.height) * 2 + 1;
  }

  _onPointerLockChange() {
    this._pointerLocked = document.pointerLockElement === this._canvas;
    // Gaining or losing the lock can swallow the mouseup / keyup of a held brake.
    this._rightHeld = false;
    this._keysPressed.delete('Space');
    if (this._pointerLocked) {
      this.resetPointerState({ recenter: true, clearClicks: true });
    }
    if (!this._pointerLocked) {
      this._pointerLockRetryAfter = Math.max(this._pointerLockRetryAfter, performance.now() + 900);
    }
    for (const callback of this._pointerLockCallbacks) {
      callback(this._pointerLocked);
    }
  }

  get isPressed() { return this._pressed; }
  get wasClicked() { return this._clicked; }
  get wasRightClicked() { return this._rightClicked; }
  get wasReleased() { return this._released; }
  get anyClickEver() { return this._anyClickEver; }
  get isPointerLocked() { return this._pointerLocked; }
  get isTouchDevice() { return this._isTouchDevice; }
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
   * True while the brake is held: Space or the right mouse button.
   * A Space press that was already used for something else (starting the round,
   * dismissing an overlay) does not count until it is released and pressed again.
   */
  isBrakeHeld() {
    return this._rightHeld || (this._keysPressed.has('Space') && !this._brakeKeySwallowed);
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
   * press must not double as the brake.
   */
  registerKeyboardClick(code) {
    this._clicked = true;
    this._pressTime = performance.now();
    if (code === 'Space') this.swallowBrakeKey();
    this._triggerFirstInteraction();
  }

  getHoldDuration() {
    return this._pressed ? performance.now() - this._pressTime : 0;
  }

  getClickRate() {
    const now = performance.now();
    let count = 0;
    for (let i = this._clickTimes.length - 1; i >= 0; i--) {
      if (now - this._clickTimes[i] < 2000) count++;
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
    this._canvas.removeEventListener('mousedown', this._onDown);
    this._canvas.removeEventListener('mouseup', this._onUp);
    this._canvas.removeEventListener('mousemove', this._onMove);
    this._canvas.removeEventListener('contextmenu', this._onContext);
    this._canvas.removeEventListener('touchstart', this._onTouchStart);
    this._canvas.removeEventListener('touchmove', this._onTouchMove);
    this._canvas.removeEventListener('touchend', this._onTouchEnd);
    this._canvas.removeEventListener('touchcancel', this._onTouchEnd);
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('mouseup', this._onWindowUp);
  }
}
