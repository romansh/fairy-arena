import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Audio } from '../src/core/Audio.js';
import { ALL_SOUND_IDS, synthesizeSound } from '../src/core/SoundSynthesis.js';

// Fakes for the browser pieces the background pipeline talks to.
class FakeWorker {
  static instances = [];

  constructor(url, options) {
    this.url = String(url);
    this.options = options;
    this.messages = [];
    this.terminated = false;
    this.onmessage = null;
    this.onerror = null;
    FakeWorker.instances.push(this);
  }

  postMessage(message) {
    this.messages.push(message);
  }

  terminate() {
    this.terminated = true;
  }

  deliver(message) {
    this.onmessage?.({ data: message });
  }
}

function createFakeParam(value = 1) {
  return {
    value,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  };
}

function createFakeAudioContextClass(sampleRate) {
  return class FakeAudioContext {
    constructor() {
      this.sampleRate = sampleRate;
      this.state = 'running';
      this.currentTime = 0;
      this.destination = {};
      this.createdBuffers = [];
      this.startedSources = [];
    }

    createGain() {
      const node = { gain: createFakeParam(1), connect: (target) => target };
      return node;
    }

    createBuffer(channels, length, rate) {
      const data = new Float32Array(length);
      const buffer = {
        numberOfChannels: channels,
        length,
        sampleRate: rate,
        data,
        copyToChannel: (source) => data.set(source),
        getChannelData: () => data,
      };
      this.createdBuffers.push(buffer);
      return buffer;
    }

    createBufferSource() {
      const source = {
        buffer: null,
        loop: false,
        connect: (target) => target,
        start: () => this.startedSources.push(source),
        stop: vi.fn(),
      };
      return source;
    }
  };
}

const originalWorker = globalThis.Worker;
const originalWindow = globalThis.window;
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function useDeviceSampleRate(sampleRate) {
  globalThis.window = { AudioContext: createFakeAudioContextClass(sampleRate) };
}

beforeEach(() => {
  FakeWorker.instances = [];
  globalThis.Worker = FakeWorker;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
});

afterEach(() => {
  globalThis.Worker = originalWorker;
  globalThis.window = originalWindow;
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  } else {
    delete globalThis.localStorage;
  }
});

describe('Audio background synthesis', () => {
  it('sends every procedural sound to one worker job during loading', () => {
    const audio = new Audio();
    audio.prepare();

    expect(FakeWorker.instances).toHaveLength(1);
    const [worker] = FakeWorker.instances;
    expect(worker.url).toMatch(/SoundSynthesisWorker\.js/);
    expect(worker.messages).toEqual([{ jobId: 1, ids: ALL_SOUND_IDS, sampleRate: 48000 }]);

    audio.prepare(); // idempotent
    expect(worker.messages).toHaveLength(1);
  });

  it('uses the sample rate remembered from the last session', () => {
    const values = new Map([['fairy-arena-audio-sample-rate', '44100']]);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    });
    const audio = new Audio();
    audio.prepare();
    expect(FakeWorker.instances[0].messages[0].sampleRate).toBe(44100);
  });

  it('turns worker samples into AudioBuffers once the first gesture creates the context', () => {
    useDeviceSampleRate(48000);
    const audio = new Audio();
    audio.prepare();
    const [worker] = FakeWorker.instances;
    const samples = synthesizeSound('hit', 48000);
    worker.deliver({ type: 'sound', jobId: 1, id: 'hit', sampleRate: 48000, data: samples });

    const makeMusic = vi.spyOn(audio, '_makeGameplayMusic');
    audio.init();

    // Same rate as predicted: no second job, nothing synthesised in the gesture.
    expect(worker.messages).toHaveLength(1);
    expect(makeMusic).not.toHaveBeenCalled();
    expect(audio._ctx.createdBuffers).toHaveLength(0);

    audio.play('hit', 0.5);
    const buffer = audio._resolveBuffer('hit');
    expect(buffer.sampleRate).toBe(48000);
    expect(Array.from(buffer.data)).toEqual(Array.from(samples));
    expect(audio._ctx.startedSources).toHaveLength(1);

    worker.deliver({ type: 'done', jobId: 1, sampleRate: 48000 });
    expect(worker.terminated).toBe(true);
  });

  it('re-synthesises at the device rate when it differs from the prediction', () => {
    useDeviceSampleRate(44100);
    const audio = new Audio();
    audio.prepare();
    const [worker] = FakeWorker.instances;
    worker.deliver({ type: 'sound', jobId: 1, id: 'hit', sampleRate: 48000, data: synthesizeSound('hit', 48000) });

    audio.init();
    expect(worker.messages[1]).toEqual({ jobId: 2, ids: ALL_SOUND_IDS, sampleRate: 44100 });

    // The 48 kHz copy plays (resampled by the browser) until the exact one arrives.
    expect(audio._resolveBuffer('hit').sampleRate).toBe(48000);
    worker.deliver({ type: 'sound', jobId: 2, id: 'hit', sampleRate: 44100, data: synthesizeSound('hit', 44100) });
    expect(audio._resolveBuffer('hit').sampleRate).toBe(44100);

    // A late 48 kHz copy does not replace the exact one.
    worker.deliver({ type: 'sound', jobId: 1, id: 'hit', sampleRate: 48000, data: synthesizeSound('hit', 48000) });
    expect(audio._resolveBuffer('hit').sampleRate).toBe(44100);
  });

  it('synthesises a short effect on demand when it is played before the worker delivered it', () => {
    useDeviceSampleRate(48000);
    const audio = new Audio();
    audio.prepare();
    audio.init();

    audio.play('shoot', 0.3);

    const buffer = audio._resolveBuffer('shoot');
    expect(buffer).not.toBeNull();
    expect(buffer.length).toBe(synthesizeSound('shoot', 48000).length);
    expect(audio._ctx.startedSources).toHaveLength(1);
  });

  it('does not synthesise music in the gesture and starts the loop when it arrives', () => {
    useDeviceSampleRate(48000);
    const audio = new Audio();
    audio.prepare();
    const [worker] = FakeWorker.instances;
    audio.init();
    const makeMusic = vi.spyOn(audio, '_makeVictoryMarch');

    audio.setMusicState('victory', { fadeTime: 0.01 });
    expect(makeMusic).not.toHaveBeenCalled();
    expect(audio._loops.musicVictory).toBeUndefined();

    const samples = new Float32Array(480);
    worker.deliver({ type: 'sound', jobId: 1, id: 'musicVictory', sampleRate: 48000, data: samples });

    const loop = audio._loops.musicVictory;
    expect(loop).toBeDefined();
    expect(loop.src.loop).toBe(true);
    expect(loop.gain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(expect.closeTo(0.18, 5), expect.any(Number));
  });

  it('falls back to idle-time synthesis on the main thread when the worker fails', () => {
    vi.useFakeTimers();
    try {
      const audio = new Audio();
      audio.prepare();
      const [worker] = FakeWorker.instances;
      worker.onerror?.({ preventDefault() {} });

      expect(worker.terminated).toBe(true);
      expect(audio._idleSynthesisQueue.length + (audio._idleSynthesisHandle ? 1 : 0)).toBeGreaterThan(0);
      vi.runAllTimers();
      for (const id of ALL_SOUND_IDS) {
        expect(audio._hasSoundData(id), id).toBe(true);
      }
      expect(audio._synthesisPending.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back to idle-time synthesis when workers are unavailable', () => {
    globalThis.Worker = undefined;
    vi.useFakeTimers();
    try {
      const audio = new Audio();
      audio.prepare();
      expect(audio._synthesisWorkerFailed).toBe(true);
      vi.runAllTimers();
      expect(audio._hasSoundData('hit')).toBe(true);
      expect(audio._hasSoundData('musicGameplay')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
