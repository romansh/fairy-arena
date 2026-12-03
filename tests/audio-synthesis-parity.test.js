import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_SOUND_IDS,
  EFFECT_SOUND_IDS,
  MUSIC_SOUND_IDS,
  runSynthesisJob,
  synthesizeSound,
} from '../src/core/SoundSynthesis.js';
import { LegacyAudioSynthesis } from './fixtures/legacy-audio-synthesis.js';

// How each sound id was produced by the old Audio._generateCoreSounds() /
// Audio._ensureSoundBuffer().
const LEGACY_RECIPES = {
  thrust: (legacy) => legacy._makeNoiseBurst(0.08, 2000, 4000),
  charge: (legacy) => legacy._makeSineSweep(0.3, 220, 880),
  shoot: (legacy) => legacy._makeShoot(),
  shootSupport: (legacy) => legacy._makeShootSupport(),
  shootFlak: (legacy) => legacy._makeShootFlak(),
  glassRing: (legacy) => legacy._makeGlassRing(),
  explosion: (legacy) => legacy._makeExplosion(),
  hit: (legacy) => legacy._makeImpact(0.1, 800),
  damage: (legacy) => legacy._makeImpact(0.15, 300),
  pain: (legacy) => legacy._makePain(),
  water: (legacy) => legacy._makeSizzle(),
  nectar: (legacy) => legacy._makeChime(),
  stall: (legacy) => legacy._makeStallBeep(),
  kill: (legacy) => legacy._makeKillFanfare(),
  cloudBeep: (legacy) => legacy._makeCloudBeep(),
  cloudDrone: (legacy) => legacy._makeCloudDrone(),
  cloudBreath: (legacy) => legacy._makeCloudBreath(),
  capture: (legacy) => legacy._makeCaptureSound(),
  uiWhoosh: (legacy) => legacy._makeUiWhoosh(),
  uiClick: (legacy) => legacy._makeUiClick(),
  uiPop: (legacy) => legacy._makeUiPop(),
  musicGameplay: (legacy) => legacy._makeGameplayMusic(),
  musicPause: (legacy) => legacy._makePauseMusic(),
  musicVictory: (legacy) => legacy._makeVictoryMarch(),
};

// Deterministic Math.random so the noise-based sounds are comparable.
function seedRandom(seed) {
  let state = seed >>> 0;
  return vi.spyOn(Math, 'random').mockImplementation(() => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  });
}

function firstMismatch(a, b) {
  if (a.length !== b.length) return { index: -1, reason: `length ${a.length} vs ${b.length}` };
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return { index: i, reason: `${a[i]} vs ${b[i]}` };
  }
  return null;
}

describe('sound synthesis parity with the previous Audio.js generators', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('covers every legacy sound id and nothing else', () => {
    expect([...ALL_SOUND_IDS].sort()).toEqual(Object.keys(LEGACY_RECIPES).sort());
    expect(new Set(ALL_SOUND_IDS).size).toBe(ALL_SOUND_IDS.length);
    expect(ALL_SOUND_IDS.length).toBe(EFFECT_SOUND_IDS.length + MUSIC_SOUND_IDS.length);
  });

  for (const sampleRate of [48000, 44100]) {
    for (const id of Object.keys(LEGACY_RECIPES)) {
      it(`${id} is sample-for-sample identical at ${sampleRate} Hz`, () => {
        seedRandom(1234);
        const legacyBuffer = LEGACY_RECIPES[id](new LegacyAudioSynthesis(sampleRate));
        vi.restoreAllMocks();

        seedRandom(1234);
        const samples = synthesizeSound(id, sampleRate);

        expect(samples).toBeInstanceOf(Float32Array);
        expect(legacyBuffer.sampleRate).toBe(sampleRate);
        expect(firstMismatch(samples, legacyBuffer.getChannelData(0))).toBeNull();
      });
    }
  }

  it('returns null for unknown sounds', () => {
    expect(synthesizeSound('does-not-exist', 48000)).toBeNull();
  });

  it('worker jobs post every sound with its buffer marked for transfer, then a done message', () => {
    const posts = [];
    runSynthesisJob({ jobId: 7, ids: ['uiClick', 'hit', 'nope'], sampleRate: 22050 }, (message, transfer) => {
      posts.push({ message, transfer });
    });

    expect(posts.map((p) => p.message.type)).toEqual(['sound', 'sound', 'done']);
    expect(posts[0].message).toMatchObject({ jobId: 7, id: 'uiClick', sampleRate: 22050 });
    expect(posts[0].transfer).toEqual([posts[0].message.data.buffer]);
    expect(posts[1].message.id).toBe('hit');
    expect(posts[1].message.data.length).toBe(Math.floor(22050 * 0.1));
    expect(posts[2].message).toEqual({ type: 'done', jobId: 7, sampleRate: 22050 });
  });

  it('worker jobs produce the same samples as direct synthesis', () => {
    seedRandom(99);
    const direct = synthesizeSound('shoot', 48000);
    vi.restoreAllMocks();

    seedRandom(99);
    let fromJob = null;
    runSynthesisJob({ ids: ['shoot'], sampleRate: 48000 }, (message) => {
      if (message.type === 'sound') fromJob = message.data;
    });

    expect(firstMismatch(fromJob, direct)).toBeNull();
  });
});
