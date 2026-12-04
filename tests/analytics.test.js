import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAnalytics,
  createBeaconSink,
  FunnelEvents,
  FUNNEL_STORAGE_KEY,
  MAX_FUNNEL_EVENTS,
} from '../src/platform/Analytics.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: vi.fn((key) => (map.has(key) ? map.get(key) : null)),
    setItem: vi.fn((key, value) => {
      map.set(key, String(value));
    }),
    removeItem: vi.fn((key) => {
      map.delete(key);
    }),
  };
}

/** A clock the test moves by hand (milliseconds). */
function createClock(start = 5000) {
  let value = start;
  const now = () => value;
  now.advance = (ms) => {
    value += ms;
  };
  return now;
}

/** Minimal EventTarget stand-ins for window / document. */
function createTargets() {
  const listeners = new Map();
  const make = (extra = {}) => ({
    ...extra,
    addEventListener: (type, fn) => {
      const key = `${extra.name}:${type}`;
      listeners.set(key, [...(listeners.get(key) ?? []), fn]);
    },
    removeEventListener: (type, fn) => {
      const key = `${extra.name}:${type}`;
      listeners.set(key, (listeners.get(key) ?? []).filter((candidate) => candidate !== fn));
    },
  });
  const win = make({ name: 'window' });
  const doc = make({ name: 'document', visibilityState: 'visible' });
  return {
    window: win,
    document: doc,
    fire(target, type) {
      for (const fn of listeners.get(`${target.name}:${type}`) ?? []) fn({ type });
    },
    listenerCount: () => [...listeners.values()].reduce((sum, list) => sum + list.length, 0),
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete globalThis.window;
});

describe('funnel event names', () => {
  it('exposes the event names as constants', () => {
    expect(FunnelEvents).toEqual({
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
    expect(Object.isFrozen(FunnelEvents)).toBe(true);
  });
});

describe('track', () => {
  it('stamps events with a running index and seconds since the session started', () => {
    const now = createClock(5000);
    const analytics = createAnalytics({ now, storage: createMemoryStorage(), exposeGlobal: false });

    analytics.track(FunnelEvents.BOOT_LOADED);
    now.advance(1500);
    analytics.track(FunnelEvents.ROUND_START, { round: 1 });
    now.advance(250);
    analytics.track(FunnelEvents.FIRST_SHOT);

    const { events } = analytics.getFunnel();
    expect(events).toEqual([
      { i: 1, t: 0, name: 'boot_loaded' },
      { i: 2, t: 1.5, name: 'round_start', props: { round: 1 } },
      { i: 3, t: 1.75, name: 'first_shot' },
    ]);
  });

  it('summarises counts and first occurrence', () => {
    const now = createClock(0);
    const analytics = createAnalytics({ now, storage: createMemoryStorage(), exposeGlobal: false });

    analytics.track('round_start');
    now.advance(10_000);
    analytics.track('round_win');
    now.advance(5_000);
    analytics.track('round_start');

    const funnel = analytics.getFunnel();
    expect(funnel.counts).toEqual({ round_start: 2, round_win: 1 });
    expect(funnel.first).toEqual({ round_start: 0, round_win: 10 });
    expect(funnel.eventCount).toBe(3);
    expect(funnel.durationSec).toBe(15);
    expect(funnel.sessionId).toEqual(expect.any(String));
  });

  it('keeps only flat primitive props and bounds string length', () => {
    const analytics = createAnalytics({ now: createClock(), storage: createMemoryStorage(), exposeGlobal: false });

    analytics.track('x', {
      ok: 1,
      text: 'a'.repeat(500),
      flag: true,
      nothing: null,
      nested: { a: 1 },
      list: [1, 2],
      fn: () => {},
      nan: Number.NaN,
      inf: Infinity,
      undef: undefined,
    });

    const [event] = analytics.getFunnel().events;
    expect(Object.keys(event.props).sort()).toEqual(['flag', 'nothing', 'ok', 'text']);
    expect(event.props.text).toHaveLength(80);
  });

  it('does not alias caller props or the funnel snapshot', () => {
    const analytics = createAnalytics({ now: createClock(), storage: createMemoryStorage(), exposeGlobal: false });
    const props = { round: 1 };
    analytics.track('round_start', props);
    props.round = 99;

    const snapshot = analytics.getFunnel();
    snapshot.events[0].props.round = 42;
    snapshot.counts.round_start = 42;

    expect(analytics.getFunnel().events[0].props.round).toBe(1);
    expect(analytics.getFunnel().counts.round_start).toBe(1);
  });

  it('never throws: bad names, bad props, throwing clock, throwing sinks', () => {
    const goodSink = { handle: vi.fn() };
    const badClock = vi.fn(() => { throw new Error('clock'); });
    const analytics = createAnalytics({
      now: badClock,
      sinks: [{ handle: () => { throw new Error('sink'); } }, goodSink],
    });
    const exploding = { get boom() { throw new Error('getter'); } };

    expect(() => {
      analytics.track();
      analytics.track(null);
      analytics.track(42);
      analytics.track('');
      analytics.track('ok', exploding);
      analytics.track('ok', 'not an object');
      analytics.trackOnce();
      analytics.trackOnce(undefined, {});
      analytics.getFunnel();
      analytics.flush();
    }).not.toThrow();
    expect(goodSink.handle).toHaveBeenCalled();
  });

  it('bounds the number of distinct event names that are summarised', () => {
    const analytics = createAnalytics({ now: createClock(), storage: createMemoryStorage(), exposeGlobal: false });

    for (let n = 0; n < 500; n++) analytics.track(`dynamic_${n}`);

    expect(Object.keys(analytics.getFunnel().counts).length).toBeLessThanOrEqual(64);
  });
});

describe('trackOnce', () => {
  it('records an event once per session and returns whether it did', () => {
    const analytics = createAnalytics({ now: createClock(), storage: createMemoryStorage(), exposeGlobal: false });

    const first = analytics.trackOnce('first_shot', { n: 1 });
    const second = analytics.trackOnce('first_shot', { n: 2 });
    const other = analytics.trackOnce('first_hit');

    expect(first).toMatchObject({ name: 'first_shot', props: { n: 1 } });
    expect(second).toBeNull();
    expect(other).toMatchObject({ name: 'first_hit' });
    expect(analytics.getFunnel().events.map((event) => event.name)).toEqual(['first_shot', 'first_hit']);
  });

  it('is independent of track() and of other analytics instances', () => {
    const a = createAnalytics({ now: createClock(), storage: createMemoryStorage(), exposeGlobal: false });
    const b = createAnalytics({ now: createClock(), storage: createMemoryStorage(), exposeGlobal: false });

    a.track('play_clicked');
    a.trackOnce('play_clicked');
    b.trackOnce('play_clicked');
    b.trackOnce('play_clicked');

    expect(a.getFunnel().counts.play_clicked).toBe(2); // track() is never de-duplicated
    expect(b.getFunnel().counts.play_clicked).toBe(1);
  });
});

describe('default funnel sink', () => {
  it('persists the funnel under fairy-arena-funnel after every event', () => {
    const storage = createMemoryStorage();
    const now = createClock(0);
    const analytics = createAnalytics({ now, storage, exposeGlobal: false });

    analytics.track('boot_loaded');
    now.advance(2000);
    analytics.track('round_start', { round: 1 });

    expect(FUNNEL_STORAGE_KEY).toBe('fairy-arena-funnel');
    const persisted = JSON.parse(storage.map.get('fairy-arena-funnel'));
    expect(persisted.events.map((event) => event.name)).toEqual(['boot_loaded', 'round_start']);
    expect(persisted.counts).toEqual({ boot_loaded: 1, round_start: 1 });
    expect(persisted.sessionId).toBe(analytics.sessionId);
    expect(persisted.events[1]).toEqual({ i: 2, t: 2, name: 'round_start', props: { round: 1 } });
  });

  it('is bounded: only the last maxEvents events are kept in memory and in storage', () => {
    const storage = createMemoryStorage();
    const analytics = createAnalytics({ now: createClock(), storage, maxEvents: 5, exposeGlobal: false });

    for (let n = 1; n <= 12; n++) analytics.track('tick', { n });

    const funnel = analytics.getFunnel();
    expect(funnel.events.map((event) => event.props.n)).toEqual([8, 9, 10, 11, 12]);
    expect(funnel.events.map((event) => event.i)).toEqual([8, 9, 10, 11, 12]);
    expect(funnel.eventCount).toBe(12);
    expect(funnel.counts.tick).toBe(12);
    expect(JSON.parse(storage.map.get(FUNNEL_STORAGE_KEY)).events).toHaveLength(5);
  });

  it('keeps the last 200 events by default', () => {
    const storage = createMemoryStorage();
    const analytics = createAnalytics({ now: createClock(), storage, exposeGlobal: false });

    for (let n = 1; n <= 450; n++) analytics.track('tick', { n });

    expect(MAX_FUNNEL_EVENTS).toBe(200);
    expect(analytics.getFunnel().events).toHaveLength(200);
    expect(analytics.getFunnel().events[0].props.n).toBe(251);
    expect(storage.map.get(FUNNEL_STORAGE_KEY).length).toBeLessThan(50_000);
  });

  it('keeps working when the storage throws', () => {
    const storage = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('denied'); },
    };
    const analytics = createAnalytics({ now: createClock(), storage, exposeGlobal: false });

    expect(() => {
      analytics.track('boot_loaded');
      analytics.trackOnce('first_shot');
    }).not.toThrow();
    expect(analytics.getFunnel().events.map((event) => event.name)).toEqual(['boot_loaded', 'first_shot']);
  });

  it('keeps working when localStorage access itself throws (default storage)', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError');
      },
    });
    try {
      const analytics = createAnalytics({ now: createClock(), exposeGlobal: false });
      expect(() => analytics.track('boot_loaded')).not.toThrow();
      expect(analytics.getFunnel().eventCount).toBe(1);
    } finally {
      delete globalThis.localStorage;
    }
  });

  it('exposes the funnel as window.__fairyArenaFunnel()', () => {
    globalThis.window = {};
    const analytics = createAnalytics({ now: createClock(), storage: createMemoryStorage() });
    analytics.track('boot_loaded');

    expect(typeof window.__fairyArenaFunnel).toBe('function');
    expect(window.__fairyArenaFunnel().events.map((event) => event.name)).toEqual(['boot_loaded']);
  });

  it('does not define the global when exposeGlobal is false', () => {
    globalThis.window = {};
    createAnalytics({ now: createClock(), storage: createMemoryStorage(), exposeGlobal: false });

    expect(window.__fairyArenaFunnel).toBeUndefined();
  });

  it('replaces the default sinks when sinks are given', () => {
    const storage = createMemoryStorage();
    const sink = { handle: vi.fn() };
    const analytics = createAnalytics({ now: createClock(), storage, sinks: [sink], exposeGlobal: false });

    analytics.track('boot_loaded');

    expect(storage.setItem).not.toHaveBeenCalled();
    expect(sink.handle).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'boot_loaded', i: 1 }),
      expect.objectContaining({ sessionId: analytics.sessionId, getFunnel: expect.any(Function) }),
    );
  });
});

describe('beacon sink', () => {
  it('is off by default: nothing is sent anywhere', () => {
    const sendBeacon = vi.fn(() => true);
    const fetchSpy = vi.fn();
    vi.stubGlobal('navigator', { sendBeacon });
    vi.stubGlobal('fetch', fetchSpy);
    const targets = createTargets();
    const analytics = createAnalytics({ now: createClock(), storage: createMemoryStorage(), exposeGlobal: false });
    analytics.attachLifecycle({ window: targets.window, document: targets.document });

    for (let n = 0; n < 100; n++) analytics.track('tick', { n });
    targets.document.visibilityState = 'hidden';
    targets.fire(targets.document, 'visibilitychange');
    targets.fire(targets.window, 'pagehide');
    analytics.flush();

    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('is created when VITE_ANALYTICS_URL is set at build time', () => {
    vi.stubEnv('VITE_ANALYTICS_URL', 'https://example.test/collect');
    const sendBeacon = vi.fn(() => true);
    vi.stubGlobal('navigator', { sendBeacon });
    const analytics = createAnalytics({ now: createClock(), storage: createMemoryStorage(), exposeGlobal: false });

    analytics.track('boot_loaded');
    expect(sendBeacon).not.toHaveBeenCalled(); // batched
    analytics.flush();

    expect(sendBeacon).toHaveBeenCalledTimes(1);
    expect(sendBeacon.mock.calls[0][0]).toBe('https://example.test/collect');
  });

  it('is not created for a blank VITE_ANALYTICS_URL or beaconUrl: ""', () => {
    vi.stubEnv('VITE_ANALYTICS_URL', '   ');
    const sendBeacon = vi.fn(() => true);
    vi.stubGlobal('navigator', { sendBeacon });

    const blank = createAnalytics({ now: createClock(), storage: createMemoryStorage(), exposeGlobal: false });
    blank.track('boot_loaded');
    blank.flush();

    vi.stubEnv('VITE_ANALYTICS_URL', 'https://example.test/collect');
    const disabled = createAnalytics({ now: createClock(), storage: createMemoryStorage(), beaconUrl: '', exposeGlobal: false });
    disabled.track('boot_loaded');
    disabled.flush();

    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it('batches events and sends them in one payload', () => {
    const sender = vi.fn(() => true);
    const targets = createTargets();
    const sink = createBeaconSink({ url: 'https://example.test/c', sender, batchSize: 3, target: targets });
    const analytics = createAnalytics({ now: createClock(), sinks: [sink], exposeGlobal: false });

    analytics.track('a');
    analytics.track('b');
    expect(sender).not.toHaveBeenCalled();
    analytics.track('c');

    expect(sender).toHaveBeenCalledTimes(1);
    const [url, body] = sender.mock.calls[0];
    expect(url).toBe('https://example.test/c');
    const payload = JSON.parse(body);
    expect(payload).toMatchObject({ v: 1, game: 'fairy-arena', session: analytics.sessionId });
    expect(payload.events.map((event) => event.name)).toEqual(['a', 'b', 'c']);
    expect(sink.pending()).toBe(0);

    analytics.track('d');
    expect(sender).toHaveBeenCalledTimes(1);
    expect(sink.pending()).toBe(1);
  });

  it('flushes on visibilitychange to hidden and on pagehide, not when visible', () => {
    const sender = vi.fn(() => true);
    const targets = createTargets();
    const sink = createBeaconSink({ url: 'https://example.test/c', sender, batchSize: 50, target: targets });
    const analytics = createAnalytics({ now: createClock(), sinks: [sink], exposeGlobal: false });

    analytics.track('a');
    targets.fire(targets.document, 'visibilitychange'); // still visible
    expect(sender).not.toHaveBeenCalled();

    targets.document.visibilityState = 'hidden';
    targets.fire(targets.document, 'visibilitychange');
    expect(sender).toHaveBeenCalledTimes(1);

    analytics.track('b');
    targets.fire(targets.window, 'pagehide');
    expect(sender).toHaveBeenCalledTimes(2);
    expect(JSON.parse(sender.mock.calls[1][1]).events.map((event) => event.name)).toEqual(['b']);

    targets.fire(targets.window, 'pagehide'); // nothing queued: nothing sent
    expect(sender).toHaveBeenCalledTimes(2);
  });

  it('drops a batch whose send fails or throws instead of retrying forever', () => {
    const sender = vi.fn()
      .mockImplementationOnce(() => false)
      .mockImplementationOnce(() => { throw new Error('blocked'); })
      .mockImplementation(() => true);
    const sink = createBeaconSink({ url: 'https://example.test/c', sender, batchSize: 1, target: createTargets() });
    const analytics = createAnalytics({ now: createClock(), sinks: [sink], exposeGlobal: false });

    expect(() => {
      analytics.track('a');
      analytics.track('b');
      analytics.track('c');
    }).not.toThrow();

    expect(sender).toHaveBeenCalledTimes(3);
    expect(JSON.parse(sender.mock.calls[2][1]).events.map((event) => event.name)).toEqual(['c']);
    expect(sink.pending()).toBe(0);
  });

  it('bounds its queue', () => {
    const sink = createBeaconSink({ url: 'https://example.test/c', sender: () => true, batchSize: 1000, maxQueue: 10, target: createTargets() });
    const analytics = createAnalytics({ now: createClock(), sinks: [sink], exposeGlobal: false });

    for (let n = 0; n < 50; n++) analytics.track('tick');

    expect(sink.pending()).toBe(10);
  });

  it('survives a missing navigator.sendBeacon', () => {
    vi.stubGlobal('navigator', {});
    const sink = createBeaconSink({ url: 'https://example.test/c', batchSize: 1, target: createTargets() });
    const analytics = createAnalytics({ now: createClock(), sinks: [sink], exposeGlobal: false });

    expect(() => analytics.track('a')).not.toThrow();
    expect(sink.pending()).toBe(0);
  });

  it('removes its listeners on dispose', () => {
    const targets = createTargets();
    const sink = createBeaconSink({ url: 'https://example.test/c', sender: () => true, target: targets });
    expect(targets.listenerCount()).toBe(2);

    sink.dispose();

    expect(targets.listenerCount()).toBe(0);
  });
});

describe('lifecycle', () => {
  it('emits session_end once per hide and flushes the sinks', () => {
    const targets = createTargets();
    const sink = { handle: vi.fn(), flush: vi.fn() };
    const analytics = createAnalytics({ now: createClock(), sinks: [sink], exposeGlobal: false });
    analytics.attachLifecycle({ window: targets.window, document: targets.document });

    analytics.track('round_start');
    targets.document.visibilityState = 'hidden';
    targets.fire(targets.document, 'visibilitychange');
    targets.fire(targets.window, 'pagehide'); // fires right after: must not duplicate session_end

    const names = analytics.getFunnel().events.map((event) => event.name);
    expect(names).toEqual(['round_start', 'session_end']);
    expect(analytics.getFunnel().events[1].props).toEqual({ reason: 'hidden' });
    expect(sink.flush).toHaveBeenCalledTimes(2);

    analytics.track('round_start'); // the player came back
    targets.fire(targets.window, 'pagehide');
    expect(analytics.getFunnel().events.map((event) => event.name)).toEqual(['round_start', 'session_end', 'round_start', 'session_end']);
  });

  it('attaches once and detaches cleanly', () => {
    const targets = createTargets();
    const analytics = createAnalytics({ now: createClock(), sinks: [], exposeGlobal: false });

    const detach = analytics.attachLifecycle({ window: targets.window, document: targets.document });
    expect(analytics.attachLifecycle({ window: targets.window, document: targets.document })).toBe(detach);
    expect(targets.listenerCount()).toBe(2);

    detach();

    expect(targets.listenerCount()).toBe(0);
  });

  it('is harmless without window / document', () => {
    const analytics = createAnalytics({ now: createClock(), sinks: [], exposeGlobal: false });

    expect(() => analytics.attachLifecycle({})()).not.toThrow();
  });
});
