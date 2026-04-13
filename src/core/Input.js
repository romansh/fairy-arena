export class Input {
  constructor(canvas) {
    this._canvas = canvas;
    this._pressed = false;
    this._clicked = false;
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
    this._anyClickEver = false;
    this._interactionCallbacks = [];

    this._onDown = this._onDown.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onPointerLockChange = this._onPointerLockChange.bind(this);
    this._onContext = (e) => e.preventDefault();

    canvas.addEventListener('mousedown', this._onDown);
    canvas.addEventListener('mouseup', this._onUp);
    canvas.addEventListener('mousemove', this._onMove);
    canvas.addEventListener('contextmenu', this._onContext);
    canvas.addEventListener('touchstart', this._onDown, { passive: false });
    canvas.addEventListener('touchend', this._onUp);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
  }

  _onDown(e) {
    e.preventDefault();
    if (!this._pointerLocked && this._canvas.requestPointerLock) {
      this._canvas.requestPointerLock();
    }
    this._pressed = true;
    this._clicked = true;
    this._pressTime = performance.now();
    const isFirstInteraction = !this._anyClickEver;
    this._anyClickEver = true;
    const now = performance.now();
    this._clickTimes.push(now);
    // keep last 10 clicks
    if (this._clickTimes.length > 10) this._clickTimes.shift();

    if (isFirstInteraction) {
      for (const callback of this._interactionCallbacks) {
        callback();
      }
    }
  }

  _onUp(e) {
    if (this._pressed) {
      this._pressed = false;
      this._released = true;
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
  }

  get isPressed() { return this._pressed; }
  get wasClicked() { return this._clicked; }
  get wasReleased() { return this._released; }
  get anyClickEver() { return this._anyClickEver; }
  get isPointerLocked() { return this._pointerLocked; }
  get mouseNDC() { return { x: this._ndcX, y: this._ndcY }; }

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

  consumeLookDelta() {
    const delta = { x: this._lookDeltaX, y: this._lookDeltaY };
    this._lookDeltaX = 0;
    this._lookDeltaY = 0;
    return delta;
  }

  endFrame() {
    this._clicked = false;
    this._released = false;
  }

  destroy() {
    this._canvas.removeEventListener('mousedown', this._onDown);
    this._canvas.removeEventListener('mouseup', this._onUp);
    this._canvas.removeEventListener('mousemove', this._onMove);
    this._canvas.removeEventListener('contextmenu', this._onContext);
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
  }
}
