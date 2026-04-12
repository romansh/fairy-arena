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
    this._anyClickEver = false;

    this._onDown = this._onDown.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onContext = (e) => e.preventDefault();

    canvas.addEventListener('mousedown', this._onDown);
    canvas.addEventListener('mouseup', this._onUp);
    canvas.addEventListener('mousemove', this._onMove);
    canvas.addEventListener('contextmenu', this._onContext);
    canvas.addEventListener('touchstart', this._onDown, { passive: false });
    canvas.addEventListener('touchend', this._onUp);
  }

  _onDown(e) {
    e.preventDefault();
    this._pressed = true;
    this._clicked = true;
    this._pressTime = performance.now();
    this._anyClickEver = true;
    const now = performance.now();
    this._clickTimes.push(now);
    // keep last 10 clicks
    if (this._clickTimes.length > 10) this._clickTimes.shift();
  }

  _onUp(e) {
    if (this._pressed) {
      this._pressed = false;
      this._released = true;
    }
  }

  _onMove(e) {
    const rect = this._canvas.getBoundingClientRect();
    this._mouseX = e.clientX - rect.left;
    this._mouseY = e.clientY - rect.top;
    this._ndcX = (this._mouseX / rect.width) * 2 - 1;
    this._ndcY = -(this._mouseY / rect.height) * 2 + 1;
  }

  get isPressed() { return this._pressed; }
  get wasClicked() { return this._clicked; }
  get wasReleased() { return this._released; }
  get anyClickEver() { return this._anyClickEver; }
  get mouseNDC() { return { x: this._ndcX, y: this._ndcY }; }

  getHoldDuration() {
    return this._pressed ? performance.now() - this._pressTime : 0;
  }

  getClickRate() {
    const now = performance.now();
    const recent = this._clickTimes.filter(t => now - t < 2000);
    return recent.length / 2; // clicks per second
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
  }
}
