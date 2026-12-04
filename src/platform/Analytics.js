// Funnel analytics: a handful of named events stamped with seconds since session start and a
// running index. Nothing leaves the page by default.
//
//  - Default sink: the current session's funnel (last 200 events, per-event counts and first
//    timestamps) kept in memory and persisted under `fairy-arena-funnel`. Read it with
//    analytics.getFunnel() or, from the browser console, window.__fairyArenaFunnel().
//  - Optional beacon sink: only created when VITE_ANALYTICS_URL is set at build time. Batches
//    events and sends them with navigator.sendBeacon (on a full batch, when the page is hidden
//    and on pagehide).
//
// track() / trackOnce() never throw.

import { createSafeStorage, getDefaultStorage } from './storage.js';

export const FunnelEvents = Object.freeze({
  BOOT_LOADED: 'boot_loaded',
  PLAY_CLICKED: 'play_clicked',
  ROUND_START: 'round_start',
  FIRST_SHOT: 'first_shot',
  FIRST_HIT: 'first_hit',
  FIRST_DEATH: 'first_death',
  LIFE_LOST: 'life_lost',
  ROUND_WIN: 'round_win',
  ROUND_LOST: 'round_lost',
  GAME_COMPLETE: 'game_complete',
  PAUSE_OPENED: 'pause_opened',
  AD_REQUESTED: 'ad_requested',
  AD_RESULT: 'ad_result',
  REVIVE_OFFERED: 'revive_offered',
  REVIVE_USED: 'revive_used',
  SESSION_END: 'session_end',
});

export const FUNNEL_STORAGE_KEY = 'fairy-arena-funnel';
export const MAX_FUNNEL_EVENTS = 200;
const MAX_DISTINCT_EVENT_NAMES = 64;
const MAX_NAME_LENGTH = 48;
const MAX_PROP_KEYS = 12;
const MAX_PROP_STRING = 80;

function defaultNow() {
  try {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
  } catch {
    // fall through
  }
  return Date.now();
}

function randomSessionId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** Only flat primitives survive: the events are persisted and (optionally) sent over the network. */
function sanitizeProps(props) {
  if (!props || typeof props !== 'object') return undefined;
  const out = {};
  let kept = 0;
  for (const key of Object.keys(props)) {
    if (kept >= MAX_PROP_KEYS) break;
    const value = props[key];
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) continue;
      out[key] = Math.round(value * 1000) / 1000;
    } else if (typeof value === 'string') {
      out[key] = value.slice(0, MAX_PROP_STRING);
    } else if (typeof value === 'boolean' || value === null) {
      out[key] = value;
    } else {
      continue;
    }
    kept++;
  }
  return kept > 0 ? out : undefined;
}

/** Persists the current funnel snapshot after every event. Bounded: the snapshot holds at most maxEvents events. */
export function createFunnelStoreSink({ storage, key = FUNNEL_STORAGE_KEY } = {}) {
  const store = storage ?? createSafeStorage(getDefaultStorage());
  return {
    name: 'funnel-store',
    handle(_event, context) {
      store.setItem(key, JSON.stringify(context.getFunnel()));
    },
  };
}

function defaultBeaconSender(url, body) {
  const nav = globalThis.navigator;
  if (!nav || typeof nav.sendBeacon !== 'function') return false;
  // text/plain keeps it a "simple" request: no CORS preflight for a fire-and-forget beacon
  const payload = typeof Blob === 'function' ? new Blob([body], { type: 'text/plain;charset=UTF-8' }) : body;
  return nav.sendBeacon(url, payload);
}

/**
 * Batches events and posts them to `url`. A failed send drops the batch (an ad blocker or an
 * offline tab must not make the queue grow or retry forever).
 */
export function createBeaconSink({ url, sender, batchSize = 20, maxQueue = 200, target } = {}) {
  const send = typeof sender === 'function' ? sender : defaultBeaconSender;
  const queue = [];
  let sessionId = null;
  let sessionStartedAt = null;

  function flush() {
    if (!queue.length || !url) return false;
    const events = queue.splice(0, queue.length);
    try {
      const body = JSON.stringify({ v: 1, game: 'fairy-arena', session: sessionId, startedAt: sessionStartedAt, events });
      return send(url, body) !== false;
    } catch {
      return false;
    }
  }

  const win = target?.window ?? globalThis.window;
  const doc = target?.document ?? globalThis.document;
  const onVisibility = () => {
    if (doc?.visibilityState === 'hidden') flush();
  };
  win?.addEventListener?.('pagehide', flush);
  doc?.addEventListener?.('visibilitychange', onVisibility);

  return {
    name: 'beacon',
    handle(event, context) {
      sessionId = context.sessionId;
      sessionStartedAt = context.startedAt;
      queue.push(event);
      if (queue.length > maxQueue) queue.splice(0, queue.length - maxQueue);
      if (queue.length >= batchSize) flush();
    },
    flush,
    pending: () => queue.length,
    dispose() {
      win?.removeEventListener?.('pagehide', flush);
      doc?.removeEventListener?.('visibilitychange', onVisibility);
    },
  };
}

function readBeaconUrl() {
  try {
    const url = import.meta.env?.VITE_ANALYTICS_URL;
    return typeof url === 'string' ? url.trim() : '';
  } catch {
    return '';
  }
}

/**
 * @param {object} [options]
 * @param {Array}  [options.sinks]       Replaces the default sinks. A sink is { handle(event, context), flush?() }.
 * @param {() => number} [options.now]   Monotonic clock in ms (default performance.now). Tests inject one.
 * @param {Storage-like} [options.storage]  Where the funnel is persisted (default: guarded localStorage).
 * @param {string} [options.beaconUrl]   Overrides import.meta.env.VITE_ANALYTICS_URL ('' disables).
 * @param {number} [options.maxEvents]   Size bound of the persisted / in-memory event list (default 200).
 * @param {boolean} [options.exposeGlobal]  false: do not define window.__fairyArenaFunnel.
 */
export function createAnalytics(options = {}) {
  const now = typeof options.now === 'function' ? options.now : defaultNow;
  const maxEvents = Math.max(1, Math.floor(options.maxEvents ?? MAX_FUNNEL_EVENTS));
  const sessionId = options.sessionId ?? randomSessionId();
  const startedAt = Date.now();
  const startMs = (() => {
    try {
      const value = Number(now());
      return Number.isFinite(value) ? value : 0;
    } catch {
      return 0;
    }
  })();

  const events = [];
  const counts = {};
  const first = {};
  const seenOnce = new Set();
  let index = 0;
  let lastWasSessionEnd = false;

  function secondsSinceStart() {
    try {
      const value = Number(now());
      if (!Number.isFinite(value)) return 0;
      return Math.max(0, Math.round(((value - startMs) / 1000) * 1000) / 1000);
    } catch {
      return 0;
    }
  }

  function getFunnel() {
    return {
      version: 1,
      sessionId,
      startedAt,
      durationSec: secondsSinceStart(),
      eventCount: index,
      events: events.map((event) => (event.props ? { ...event, props: { ...event.props } } : { ...event })),
      counts: { ...counts },
      first: { ...first },
    };
  }

  let sinks;
  if (Array.isArray(options.sinks)) {
    sinks = options.sinks;
  } else {
    const storage = options.storage ?? createSafeStorage(getDefaultStorage());
    sinks = [createFunnelStoreSink({ storage })];
    const url = options.beaconUrl !== undefined ? String(options.beaconUrl || '') : readBeaconUrl();
    if (url) sinks.push(createBeaconSink({ url }));
  }
  const context = { sessionId, startedAt, getFunnel };

  function track(name, props) {
    try {
      if (typeof name !== 'string' || !name) return null;
      const eventName = name.slice(0, MAX_NAME_LENGTH);
      const t = secondsSinceStart();
      index += 1;
      const event = { i: index, t, name: eventName };
      const cleanProps = sanitizeProps(props);
      if (cleanProps) event.props = cleanProps;

      events.push(event);
      if (events.length > maxEvents) events.splice(0, events.length - maxEvents);
      if (eventName in counts || Object.keys(counts).length < MAX_DISTINCT_EVENT_NAMES) {
        counts[eventName] = (counts[eventName] ?? 0) + 1;
        if (!(eventName in first)) first[eventName] = t;
      }
      lastWasSessionEnd = eventName === FunnelEvents.SESSION_END;

      for (const sink of sinks) {
        try {
          sink?.handle?.(event, context);
        } catch {
          // a broken sink must not break the others or the game
        }
      }
      return event;
    } catch {
      return null;
    }
  }

  function trackOnce(name, props) {
    try {
      if (typeof name !== 'string' || !name || seenOnce.has(name)) return null;
      seenOnce.add(name);
      return track(name, props);
    } catch {
      return null;
    }
  }

  function flush() {
    for (const sink of sinks) {
      try {
        sink?.flush?.();
      } catch {
        // ignore
      }
    }
  }

  let detachLifecycle = null;
  /**
   * Emits `session_end` (once per visible->hidden transition) and flushes the sinks when the page
   * is hidden or unloaded. Idempotent; returns a detach function.
   */
  function attachLifecycle(env = {}) {
    if (detachLifecycle) return detachLifecycle;
    const win = env.window ?? globalThis.window;
    const doc = env.document ?? globalThis.document;
    const end = (reason) => {
      if (!lastWasSessionEnd) track(FunnelEvents.SESSION_END, { reason });
      flush();
    };
    const onPageHide = () => end('pagehide');
    const onVisibility = () => {
      if (doc?.visibilityState === 'hidden') end('hidden');
    };
    win?.addEventListener?.('pagehide', onPageHide);
    doc?.addEventListener?.('visibilitychange', onVisibility);
    detachLifecycle = () => {
      win?.removeEventListener?.('pagehide', onPageHide);
      doc?.removeEventListener?.('visibilitychange', onVisibility);
      detachLifecycle = null;
    };
    return detachLifecycle;
  }

  const api = { track, trackOnce, getFunnel, flush, attachLifecycle, sessionId };

  if (options.exposeGlobal !== false) {
    try {
      if (typeof window !== 'undefined' && window) window.__fairyArenaFunnel = getFunnel;
    } catch {
      // read-only window in an exotic embed: debugging aid only
    }
  }

  return api;
}
