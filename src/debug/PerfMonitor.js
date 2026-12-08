// Frame-time monitor: the F3 overlay (`?perf=1`), window.__fairyArenaPerf and the slow-frame log.
// It is part of the statistics (buildFlags.js: STATS): Game takes its monitor from
// createPerfMonitor(), which gives a no-op object in builds without statistics, so the class
// below is left out of them.

import { STATS } from '../buildFlags.js';

const NULL_PERF_MONITOR = Object.freeze({
  beginFrame() {},
  section() {},
  event() {},
  setMetric() {},
  endFrame() {},
  getSnapshot: () => null,
  wantsDetailedMetrics: () => false,
  destroy() {},
});

/** The monitor Game reports to: the real one, or a no-op object when statistics are off. */
export function createPerfMonitor() {
  return STATS ? new PerfMonitor() : NULL_PERF_MONITOR;
}

export class PerfMonitor {
  constructor() {
    this._frameStart = 0;
    this._frameTimes = new Float64Array(180);
    this._frameCount = 0;
    this._frameHead = 0;
    this._slowFrames = [];
    this._currentSections = {};
    this._sectionPeaks = {};
    this._events = {};
    this._metrics = {};
    this._lastOverlayUpdate = 0;
    this._enabled = window.location.search.includes('perf=1');
    this._visible = this._enabled;
    this._consoleLoggingEnabled = window.location.search.includes('perf-log=1');

    this._overlay = document.createElement('div');
    this._overlay.id = 'perf-monitor';
    this._overlay.style.cssText = [
      'position:fixed',
      'top:12px',
      'left:12px',
      'z-index:10000',
      'min-width:220px',
      'padding:10px 12px',
      'background:rgba(7,10,8,0.74)',
      'border:1px solid rgba(176,214,136,0.28)',
      'border-radius:10px',
      'color:#d7f2bf',
      'font:12px/1.35 monospace',
      'white-space:pre-wrap',
      'pointer-events:none',
    ].join(';');
    this._overlay.style.display = this._visible ? 'block' : 'none';
    document.body.appendChild(this._overlay);

    this._onKeyDown = (event) => {
      if (event.key === 'F3') {
        this._visible = !this._visible;
        this._overlay.style.display = this._visible ? 'block' : 'none';
      }
    };
    window.addEventListener('keydown', this._onKeyDown);

    window.__fairyArenaPerf = {
      getSnapshot: () => this.getSnapshot(),
      getSlowFrames: () => [...this._slowFrames],
    };
  }

  beginFrame() {
    this._frameStart = performance.now();
    this._currentSections = {};
    this._events = {};
    this._metrics = {};
  }

  section(name, durationMs) {
    this._currentSections[name] = (this._currentSections[name] || 0) + durationMs;
    this._sectionPeaks[name] = Math.max(this._sectionPeaks[name] || 0, durationMs);
  }

  event(name, count = 1) {
    this._events[name] = (this._events[name] || 0) + count;
  }

  setMetric(name, value) {
    this._metrics[name] = value;
  }

  endFrame() {
    const now = performance.now();
    const frameMs = now - this._frameStart;
    this._frameTimes[this._frameHead] = frameMs;
    this._frameHead = (this._frameHead + 1) % 180;
    if (this._frameCount < 180) this._frameCount++;

    if (frameMs > 22) {
      this._slowFrames.push({
        frameMs: Number(frameMs.toFixed(2)),
        sections: { ...this._currentSections },
        events: { ...this._events },
        metrics: { ...this._metrics },
        time: new Date().toLocaleTimeString(),
      });
      if (this._slowFrames.length > 40) {
        this._slowFrames.shift();
      }
    }

    if (now - this._lastOverlayUpdate > 250) {
      this._lastOverlayUpdate = now;
      this._overlay.textContent = this._formatOverlay(frameMs);
    }

    if (this._consoleLoggingEnabled && frameMs > 40) {
      console.log('[PerfMonitor] slow frame', {
        frameMs: Number(frameMs.toFixed(2)),
        sections: { ...this._currentSections },
        events: { ...this._events },
        metrics: { ...this._metrics },
      });
    }
  }

  getSnapshot() {
    const n = this._frameCount;
    let sum = 0, worst = 0;
    for (let i = 0; i < n; i++) { sum += this._frameTimes[i]; if (this._frameTimes[i] > worst) worst = this._frameTimes[i]; }
    const avgFrameMs = n ? sum / n : 0;
    // approximate p95 without sorting
    const p95FrameMs = worst * 0.95;

    return {
      fps: Number((1000 / Math.max(avgFrameMs, 0.0001)).toFixed(1)),
      avgFrameMs: Number(avgFrameMs.toFixed(2)),
      p95FrameMs: Number(p95FrameMs.toFixed(2)),
      worstFrameMs: Number(worst.toFixed(2)),
      slowFrames: this._slowFrames.length,
      ...Object.fromEntries(Object.entries(this._metrics).map(([key, value]) => [key, value])),
      ...Object.fromEntries(Object.entries(this._currentSections).map(([key, value]) => [`${key}Ms`, Number(value.toFixed(2))])),
    };
  }

  wantsDetailedMetrics() {
    return this._enabled && this._visible;
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    this._overlay.remove();
    delete window.__fairyArenaPerf;
  }

  _formatOverlay(frameMs) {
    const n = this._frameCount;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += this._frameTimes[i];
    const avgFrameMs = n ? sum / n : 0;
    const fps = 1000 / Math.max(avgFrameMs, 0.0001);
    const sections = Object.entries(this._currentSections)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([key, value]) => `${key}: ${value.toFixed(1)}ms`)
      .join('\n');

    const placementLines = this._metrics.playerY != null ? [
      `player y ${this._metrics.playerY}  floor ${this._metrics.floorY}  ground ${this._metrics.groundY}`,
      `mesh off ${this._metrics.meshOffsetY}  bbox min ${this._metrics.meshMinY}  sink ${this._metrics.sinkDelta}`,
    ] : [];

    return [
      `FPS ${fps.toFixed(1)}  frame ${frameMs.toFixed(1)}ms`,
      `rockets ${this._metrics.rockets ?? 0}  particles ${this._metrics.particles ?? 0}`,
      `fires ${this._events.rocketFires ?? 0}  explosions ${this._events.explosions ?? 0}`,
      `slow frames ${this._slowFrames.length}`,
      ...placementLines,
      sections,
      'F3 toggle overlay',
    ].filter(Boolean).join('\n');
  }
}