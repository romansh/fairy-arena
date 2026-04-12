export class ObjectPool {
  constructor(factory, reset, initialSize = 20) {
    this._factory = factory;
    this._reset = reset;
    this._pool = [];
    this._active = [];
    for (let i = 0; i < initialSize; i++) {
      this._pool.push(factory());
    }
  }

  acquire() {
    const obj = this._pool.length > 0 ? this._pool.pop() : this._factory();
    this._active.push(obj);
    return obj;
  }

  release(obj) {
    const idx = this._active.indexOf(obj);
    if (idx !== -1) {
      this._active.splice(idx, 1);
      this._reset(obj);
      this._pool.push(obj);
    }
  }

  get active() {
    return this._active;
  }

  releaseAll() {
    while (this._active.length > 0) {
      const obj = this._active.pop();
      this._reset(obj);
      this._pool.push(obj);
    }
  }
}
