import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Audio } from '../src/core/Audio.js';

// A fake AudioContext that records the graph: which node feeds which, and every gain automation.
function createGraph() {
  const nodes = [];
  const sources = [];
  class FakeAudioContext {
    constructor() {
      this.sampleRate = 48000;
      this.state = 'running';
      this.currentTime = 10;
      this.destination = { kind: 'destination' };
    }

    createGain() {
      const param = {
        value: 1,
        ramps: [],
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        // The fake jumps straight to the end of a ramp: tests read the level the fade ends at.
        linearRampToValueAtTime: vi.fn((v, t) => { param.ramps.push([v, t]); param.value = v; }),
      };
      const node = { kind: 'gain', gain: param, to: null, connect(target) { node.to = target; return target; } };
      nodes.push(node);
      return node;
    }

    createBufferSource() {
      const source = { kind: 'source', loop: false, started: 0, stopped: [], buffer: null, connect(target) { source.to = target; return target; }, start() { source.started++; }, stop(when) { source.stopped.push(when ?? 0); } };
      sources.push(source);
      return source;
    }

    createBuffer() { return {}; }

    async resume() { this.state = 'running'; }

    async suspend() { this.state = 'suspended'; }
  }
  return { FakeAudioContext, nodes, sources };
}

const originalWindow = globalThis.window;
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function useFakeContext(graph) {
  globalThis.window = { AudioContext: graph.FakeAudioContext };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
}

function restoreGlobals() {
  globalThis.window = originalWindow;
  if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  else delete globalThis.localStorage;
}

function createAudio() {
  const graph = createGraph();
  useFakeContext(graph);
  const audio = new Audio();
  // Synthesis is not under test: pretend it is done so init() starts no worker or idle jobs.
  audio._synthesisStarted = true;
  audio._synthesisSampleRate = 48000;
  audio.init();
  for (const id of ['hit', 'cloudBeep', 'cloudDrone', 'musicVictory', 'musicGameplay']) audio._proceduralBuffers[id] = { id };
  return { audio, ...graph, restore: restoreGlobals };
}

describe('Audio output: sound off, music off, volume, pause', () => {
  let env;
  beforeEach(() => { env = createAudio(); });
  afterEach(() => env.restore());

  it('puts the music on its own bus in front of the master gain', () => {
    const { audio } = env;
    expect(audio._master.to).toBe(audio._ctx.destination);
    expect(audio._musicBus.to).toBe(audio._master);

    audio.playLoop('musicVictory', 0.18);
    audio.playLoop('cloudDrone', 0.1);
    expect(audio._loops.musicVictory.gain.to).toBe(audio._musicBus);
    expect(audio._loops.cloudDrone.gain.to).toBe(audio._master);
  });

  it('sound off silences the master and plays nothing; sound on restores the volume', () => {
    const { audio, sources } = env;
    audio.setMasterVolume(0.7);
    expect(audio.getMixState().masterGain).toBe(0.7);

    audio.setMuted(true);
    expect(audio.getMixState()).toMatchObject({ masterGain: 0, muted: true });
    const before = sources.length;
    audio.play('hit', 0.5);
    vi.useFakeTimers();
    try {
      audio.playShootStyle('classic', 1);
      expect(vi.getTimerCount()).toBe(0); // the burst's delayed shots are not even scheduled
    } finally {
      vi.useRealTimers();
    }
    expect(sources.length).toBe(before); // nothing is even scheduled

    audio.setMuted(false);
    expect(audio.getMixState()).toMatchObject({ masterGain: 0.7, muted: false });
    audio.play('hit', 0.5);
    expect(sources.length).toBe(before + 1);
  });

  it('volume changes while muted stay silent and show up after unmuting', () => {
    const { audio } = env;
    audio.setMuted(true);
    audio.setMasterVolume(0.3);
    expect(audio.getMixState().masterGain).toBe(0);
    audio.setMuted(false);
    expect(audio.getMixState().masterGain).toBe(0.3);
  });

  it('a mute set before the first click applies when the context is created', () => {
    const graph = createGraph();
    useFakeContext(graph);
    const audio = new Audio();
    audio._synthesisStarted = true;
    audio._synthesisSampleRate = 48000;

    audio.setMuted(true);
    audio.setMasterVolume(0.8);
    audio.setMusicEnabled(false);
    expect(() => audio.play('hit', 1)).not.toThrow(); // before init: no context, nothing plays
    expect(graph.sources.length).toBe(0);

    audio.init();
    expect(audio.getMixState()).toMatchObject({ masterGain: 0, musicGain: 0, contextState: 'running' });
  });

  it('music off silences the music bus only', () => {
    const { audio, sources } = env;
    audio.setMasterVolume(1);
    audio.setMusicEnabled(false);
    expect(audio.getMixState()).toMatchObject({ musicGain: 0, masterGain: 1, musicEnabled: false });

    const before = sources.length;
    audio.play('hit', 0.5); // effects are unaffected
    expect(sources.length).toBe(before + 1);

    audio.setMusicEnabled(true);
    expect(audio.getMixState().musicGain).toBe(1);
  });

  it('pausing ducks the music to a third with a short fade and stops the cloud drone', () => {
    const { audio, sources } = env;
    audio.playLoop('cloudDrone', 0.1);
    const drone = audio._loops.cloudDrone;
    expect(audio.getMixState().cloudDroneActive).toBe(true);

    audio.setGameplayPaused(true);

    const ramp = audio._musicBus.gain.ramps.at(-1);
    expect(ramp[0]).toBeCloseTo(1 / 3, 10);
    expect(ramp[1] - audio._ctx.currentTime).toBeGreaterThan(0.05);
    expect(ramp[1] - audio._ctx.currentTime).toBeLessThan(0.3); // a short fade
    expect(audio.getMixState()).toMatchObject({ gameplayPaused: true, cloudDroneActive: false });
    expect(drone.src.stopped.length).toBe(1); // stopped after its own short fade, not left running
    expect(drone.src.stopped[0]).toBeGreaterThan(audio._ctx.currentTime);
    expect(drone.gain.gain.ramps.at(-1)[0]).toBe(0);

    // the drone does not come back while paused, even if asked
    audio.updateCloudDrone(2, 0.5, true);
    expect(audio.getMixState().cloudDroneActive).toBe(false);
    expect(sources.filter((s) => s.loop).length).toBe(1);

    audio.setGameplayPaused(false);
    expect(audio.getMixState().musicGain).toBe(1);
    audio.updateCloudDrone(2, 0.5, true);
    expect(audio.getMixState().cloudDroneActive).toBe(true);
  });

  it('pause ducking and the music switch combine: off stays off, on returns to full', () => {
    const { audio } = env;
    audio.setMusicEnabled(false);
    audio.setGameplayPaused(true);
    expect(audio.getMixState().musicGain).toBe(0);
    audio.setGameplayPaused(false);
    expect(audio.getMixState().musicGain).toBe(0);
    audio.setMusicEnabled(true);
    audio.setGameplayPaused(true);
    expect(audio.getMixState().musicGain).toBeCloseTo(1 / 3, 10);
  });

  it('menu sounds still play while paused (only music and the drone are affected)', () => {
    const { audio, sources } = env;
    audio.setGameplayPaused(true);
    const before = sources.length;
    audio.play('hit', 0.2);
    expect(sources.length).toBe(before + 1);
  });

  it('stopLoop with a fade ramps the gain to zero and stops the source a moment later', () => {
    const { audio } = env;
    audio.playLoop('cloudDrone', 0.1);
    const loop = audio._loops.cloudDrone;
    audio.stopLoop('cloudDrone', 0.05);
    expect(audio._loops.cloudDrone).toBeUndefined();
    expect(loop.gain.gain.ramps.at(-1)).toEqual([0, audio._ctx.currentTime + 0.05]);
    expect(loop.src.stopped[0]).toBeGreaterThan(audio._ctx.currentTime + 0.05);

    audio.playLoop('cloudDrone', 0.1);
    const next = audio._loops.cloudDrone;
    audio.stopLoop('cloudDrone');
    expect(next.src.stopped).toEqual([0]); // without a fade: stopped at once
  });

  it('a suspended context sets levels outright (a ramp would not advance)', () => {
    const { audio } = env;
    audio._ctx.state = 'suspended';
    audio.setMuted(true);
    expect(audio._master.gain.ramps.length).toBe(0);
    expect(audio._master.gain.value).toBe(0);
  });
});
