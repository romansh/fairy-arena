// Staged start-up: runs loading stages one after another, yields to the
// browser between them (so the loading bar can repaint and input is handled)
// and turns per-stage progress into one overall progress value.

/**
 * @typedef {object} BootStage
 * @property {string} id
 * @property {string} label Short text shown under the loading bar
 * @property {number} [weight=1] Share of the bar this stage fills (roughly its duration)
 * @property {(ctx: { report: (fraction: number) => void, yieldToBrowser: () => Promise<void> }) => any} run
 */

/**
 * Resolves in a new task. Unlike setTimeout(0) it is not clamped or throttled
 * in background tabs, and the browser can render before the next task runs.
 */
export function yieldToEventLoop() {
  return new Promise((resolve) => {
    if (typeof MessageChannel === 'function') {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.onmessage = null;
        resolve();
      };
      channel.port2.postMessage(null);
      return;
    }
    setTimeout(resolve, 0);
  });
}

/**
 * Resolves after the next frame has been rendered, or after timeoutMs when no
 * frame comes (background tab, where requestAnimationFrame is paused).
 */
export function waitForNextFrame(timeoutMs = 120) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    if (typeof requestAnimationFrame === 'function') {
      // rAF runs right before the paint; the follow-up task runs after it.
      requestAnimationFrame(() => {
        yieldToEventLoop().then(finish);
      });
    }
    setTimeout(finish, timeoutMs);
  });
}

/**
 * Resolves once the page has been painted for the first time (paint timing),
 * or after timeoutMs when paint timing is unsupported or no paint comes.
 * Chrome connects the page to the GPU process around its first paint; a WebGL
 * context requested before that blocks the main thread until it is done.
 */
export function waitForFirstPaint(timeoutMs = 500) {
  return new Promise((resolve) => {
    let observer = null;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      observer?.disconnect?.();
      resolve();
    };
    try {
      if (globalThis.performance?.getEntriesByType?.('paint')?.length > 0) {
        finish();
        return;
      }
      if (typeof PerformanceObserver === 'function') {
        observer = new PerformanceObserver((list) => {
          if (list.getEntries().length > 0) finish();
        });
        observer.observe({ type: 'paint', buffered: true });
      }
    } catch {
      // Paint timing unavailable: rely on the timeout.
    }
    setTimeout(finish, timeoutMs);
  });
}

/** Maps stage-local progress to one monotonic overall fraction in [0, 1]. */
export class BootProgress {
  constructor(stages = []) {
    this._stages = stages.map((stage) => ({
      id: stage.id,
      label: stage.label ?? '',
      weight: Number.isFinite(stage.weight) ? Math.max(0, stage.weight) : 1,
    }));
    this._totalWeight = this._stages.reduce((sum, stage) => sum + stage.weight, 0);
    this._index = -1;
    this._weightBefore = 0; // weights of all stages before the current one
    this._stageFraction = 0;
    this._value = 0;
  }

  get value() {
    return this._value;
  }

  get stage() {
    return this._stages[this._index] ?? null;
  }

  get label() {
    return this.stage?.label ?? '';
  }

  /** Starts a stage; every earlier stage (finished or skipped) counts as done. */
  begin(id) {
    const index = this._stages.findIndex((stage, i) => i > this._index && stage.id === id);
    if (index < 0) throw new Error(`Unknown or repeated boot stage: ${id}`);
    this._index = index;
    this._weightBefore = this._stages.slice(0, index).reduce((sum, stage) => sum + stage.weight, 0);
    this._stageFraction = 0;
    return this._refresh();
  }

  /** Progress inside the current stage, 0..1; never moves backwards. */
  update(fraction) {
    if (this._index < 0) return this._value;
    const clamped = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
    this._stageFraction = Math.max(this._stageFraction, clamped);
    return this._refresh();
  }

  complete() {
    return this.update(1);
  }

  _refresh() {
    const weight = this._stages[this._index]?.weight ?? 0;
    const next = this._totalWeight > 0
      ? (this._weightBefore + weight * this._stageFraction) / this._totalWeight
      : (this._index === this._stages.length - 1 ? this._stageFraction : 0);
    this._value = Math.max(this._value, Math.min(1, next));
    return this._value;
  }
}

/**
 * Runs the stages in order. Each stage may report its own progress and yield
 * inside long work; the sequence yields between stages. An error thrown by a
 * stage stops the sequence and is rethrown with `bootStage` set to the stage id.
 *
 * @param {BootStage[]} stages
 * @param {{ onUpdate?: (state: { stageId: string, label: string, progress: number }) => void, yieldToBrowser?: () => Promise<void> }} [options]
 */
export async function runBootSequence(stages, { onUpdate = null, yieldToBrowser = yieldToEventLoop } = {}) {
  const progress = new BootProgress(stages);
  const emit = (stage) => {
    onUpdate?.({ stageId: stage.id, label: stage.label ?? '', progress: progress.value });
  };

  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i];
    progress.begin(stage.id);
    emit(stage);
    const report = (fraction) => {
      const before = progress.value;
      progress.update(fraction);
      if (progress.value !== before) emit(stage);
    };
    try {
      await stage.run({ report, yieldToBrowser });
    } catch (error) {
      if (error && typeof error === 'object' && !error.bootStage) {
        try {
          error.bootStage = stage.id;
        } catch {
          // frozen error object: rethrow as is
        }
      }
      throw error;
    }
    progress.complete();
    emit(stage);
    if (i < stages.length - 1) await yieldToBrowser();
  }
  return progress.value;
}
