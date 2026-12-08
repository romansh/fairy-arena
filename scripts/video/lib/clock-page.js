// Runs in the page before any game code (Page.addScriptToEvaluateOnNewDocument).
// A virtual clock: the page's time (performance.now, Date, requestAnimationFrame, setTimeout,
// setInterval, CSS animations and transitions) no longer follows the wall clock once the recorder
// calls hold(). From then on time moves only in step(ms), so every captured frame is exactly one
// 1/60 s of game time apart, however long the capture itself takes.
//
//   free run (while the game loads): virtual time = real time, frames come from the real rAF
//   hold(at)                         freeze (at the clock value `at`): nothing moves until step()
//   step(ms)                         run the timers due in the next `ms`, then one animation frame
//
// window.__vclock = { hold, step, now, stepped, stepping, errors }
(() => {
  if (window.__vclock) return;

  const perf = window.performance;
  const realNow = perf.now.bind(perf);
  const realRaf = window.requestAnimationFrame.bind(window);
  const realSetTimeout = window.setTimeout.bind(window);
  const RealDate = Date;
  const wallOrigin = RealDate.now() - realNow(); // epoch ms of this page's time origin

  let stepped = false;
  let stepping = false; // inside step()
  let virtualNow = 0; // ms since the time origin
  let nextId = 1;
  const timers = new Map(); // id -> { id, at, callback, args, every }
  let frameCallbacks = new Map(); // id -> callback
  let realFramePending = false;
  const errors = [];

  const now = () => {
    if (!stepped) virtualNow = Math.max(virtualNow, realNow());
    return virtualNow;
  };

  const run = (callback, args) => {
    try {
      if (typeof callback === 'function') callback(...args);
      else (0, eval)(String(callback)); // setTimeout('code'): legacy form
    } catch (error) {
      errors.push(String(error?.stack ?? error).slice(0, 600));
      console.error(error);
    }
  };

  // --- timers ---------------------------------------------------------------------------------
  const nextDueTimer = (limit) => {
    let next = null;
    for (const timer of timers.values()) {
      if (timer.at > limit) continue;
      if (!next || timer.at < next.at || (timer.at === next.at && timer.id < next.id)) next = timer;
    }
    return next;
  };

  const fire = (timer) => {
    if (timer.every == null) {
      timers.delete(timer.id);
    } else {
      // An interval that fell behind (a long task, the jump in hold) does not fire in a burst.
      timer.at += timer.every;
      if (timer.at <= virtualNow) timer.at = virtualNow + timer.every;
    }
    run(timer.callback, timer.args);
  };

  const pumpTimers = () => {
    if (stepped) return; // a real timeout left over from before hold()
    for (let guard = 0; guard < 1000; guard++) {
      const timer = nextDueTimer(now());
      if (!timer) break;
      fire(timer);
      if (timer.every != null && timers.has(timer.id)) realSetTimeout(pumpTimers, timer.every);
    }
  };

  const addTimer = (callback, delay, args, repeat) => {
    const id = nextId++;
    // At least 1 ms: a timer that re-arms itself with 0 must not spin inside one step.
    const wait = Math.max(repeat ? 1 : 0, Number(delay) || 0);
    timers.set(id, { id, at: now() + (stepped ? Math.max(1, wait) : wait), callback, args, every: repeat ? wait : null });
    if (!stepped) realSetTimeout(pumpTimers, wait);
    return id;
  };

  window.setTimeout = (callback, delay, ...args) => addTimer(callback, delay, args, false);
  window.setInterval = (callback, delay, ...args) => addTimer(callback, delay, args, true);
  window.clearTimeout = (id) => { timers.delete(id); };
  window.clearInterval = (id) => { timers.delete(id); };

  // --- animation frames -----------------------------------------------------------------------
  const runFrame = () => {
    const batch = frameCallbacks;
    frameCallbacks = new Map();
    const stamp = now();
    for (const callback of batch.values()) run(callback, [stamp]);
  };

  const onRealFrame = () => {
    realFramePending = false;
    if (stepped) return;
    pumpTimers();
    runFrame();
  };

  window.requestAnimationFrame = (callback) => {
    const id = nextId++;
    frameCallbacks.set(id, callback);
    if (!stepped && !realFramePending) {
      realFramePending = true;
      realRaf(onRealFrame);
    }
    return id;
  };
  window.cancelAnimationFrame = (id) => { frameCallbacks.delete(id); };

  // --- clocks ---------------------------------------------------------------------------------
  perf.now = () => now();
  const dateNow = () => Math.round(wallOrigin + now());
  window.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [dateNow()], newTarget === window.Date ? target : newTarget),
    apply: (target) => new target(dateNow()).toString(),
    get: (target, key) => (key === 'now' ? dateNow : Reflect.get(target, key)),
  });

  // --- CSS animations and transitions ---------------------------------------------------------
  // They run on the document timeline, which follows the wall clock. Each one is paused when it
  // is first seen and then moved by hand to where the virtual clock says it should be.
  let tracked = new Map(); // Animation -> { base, since }

  const stepAnimations = () => {
    const stamp = virtualNow;
    const next = new Map();
    let list = [];
    try {
      list = document.getAnimations(); // also flushes style, so animations started in this step are here
    } catch { /* no document yet */ }
    for (const animation of list) {
      try {
        let entry = tracked.get(animation);
        if (!entry) {
          entry = { base: Number(animation.currentTime) || 0, since: stamp };
          animation.pause();
        }
        const at = entry.base + (stamp - entry.since);
        const end = animation.effect?.getComputedTiming?.().endTime;
        if (Number.isFinite(end) && at >= end) {
          animation.finish(); // fires its end events and leaves the list
          continue;
        }
        animation.currentTime = at;
        next.set(animation, entry);
      } catch { /* an animation that went away mid-step */ }
    }
    tracked = next;
  };

  window.__vclock = {
    errors,
    get stepped() { return stepped; },
    get stepping() { return stepping; },
    now,
    /**
     * Freezes the page's time. Idempotent. `at`: the clock value to freeze at (never earlier than
     * now), so the value does not depend on how long the page took to load.
     */
    hold(at = 0) {
      if (stepped) return virtualNow;
      virtualNow = Math.max(now(), Number(at) || 0);
      stepped = true;
      stepAnimations();
      return virtualNow;
    },
    /** Advances the page by `ms`: due timers in order, then one animation frame at the new time. */
    step(ms) {
      if (!stepped) throw new Error('step() before hold()');
      const target = virtualNow + ms;
      stepping = true;
      try {
        for (let guard = 0; guard < 10000; guard++) {
          const timer = nextDueTimer(target);
          if (!timer) break;
          if (timer.at > virtualNow) virtualNow = timer.at;
          fire(timer);
        }
        virtualNow = target;
        runFrame();
      } finally {
        stepping = false;
      }
      stepAnimations();
      return virtualNow;
    },
  };
})();
