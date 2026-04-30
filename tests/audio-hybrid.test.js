import { describe, it, expect, vi } from 'vitest';
import { Audio } from '../src/core/Audio.js';

describe('Audio hybrid pipeline', () => {
  it('prefers external asset buffer over procedural buffer when both exist', () => {
    const audio = new Audio();
    audio._proceduralBuffers.hit = { id: 'proc-hit' };
    audio._assetBuffers.hit = { id: 'asset-hit' };

    expect(audio._resolveBuffer('hit')).toEqual({ id: 'asset-hit' });
  });

  it('falls back to procedural buffer when asset is unavailable', () => {
    const audio = new Audio();
    audio._proceduralBuffers.capture = { id: 'proc-capture' };

    expect(audio._resolveBuffer('capture')).toEqual({ id: 'proc-capture' });
  });

  it('returns empty load stats when context is not initialized', async () => {
    const audio = new Audio();

    await expect(audio.loadAssetManifest('/audio/manifest.json')).resolves.toEqual({ loaded: 0, failed: 0 });
  });

  it('resolves relative manifest asset URLs against manifest path', () => {
    const audio = new Audio();

    const resolved = audio._resolveAssetUrl('./shots/plasma.mp3', '/audio/manifest.json');

    expect(resolved).toBe('/audio/shots/plasma.mp3');
  });

  it('normalizes localhost absolute URLs to root-relative paths', () => {
    const audio = new Audio();

    const resolved = audio._resolveAssetUrl('http://localhost:3000/audio/hit.mp3?v=2', '/audio/manifest.json');

    expect(resolved).toBe('/audio/hit.mp3?v=2');
  });

  it('maps music states to dedicated loop ids', () => {
    const audio = new Audio();

    expect(audio._resolveMusicLoopId('gameplay')).toBe('musicGameplay');
    expect(audio._resolveMusicLoopId('pause')).toBe('musicPause');
    expect(audio._resolveMusicLoopId('victory')).toBe('musicVictory');
    expect(audio._resolveMusicLoopId('none')).toBe(null);
  });

  it('lazily generates gameplay music when switching music state', () => {
    const audio = new Audio();
    audio._ctx = { state: 'running', currentTime: 1 };
    const makeGameplaySpy = vi.spyOn(audio, '_makeGameplayMusic').mockReturnValue({ id: 'gameplay-loop' });

    audio.playLoop = vi.fn((id, volume) => {
      audio._loops[id] = {
        gain: {
          gain: {
            value: volume,
            cancelScheduledValues: vi.fn(),
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
          },
        },
      };
    });

    audio.setMusicState('gameplay', { fadeTime: 0.01 });

    expect(makeGameplaySpy).toHaveBeenCalledTimes(1);
    expect(audio._proceduralBuffers.musicGameplay).toEqual({ id: 'gameplay-loop' });
    expect(audio.playLoop).toHaveBeenCalledWith('musicGameplay', 0.0001);
    expect(audio._musicState).toBe('gameplay');
  });

  it('queues playback until the audio context is running', async () => {
    const audio = new Audio();
    const start = vi.fn();
    const gainNode = {
      gain: { value: 0 },
      connect: vi.fn(() => null),
    };
    const sourceNode = {
      buffer: null,
      connect: vi.fn(() => gainNode),
      start,
    };

    audio._ctx = {
      state: 'suspended',
      resume: vi.fn(async () => {
        audio._ctx.state = 'running';
      }),
      createBufferSource: vi.fn(() => sourceNode),
      createGain: vi.fn(() => gainNode),
    };
    audio._master = {};
    audio._proceduralBuffers.hit = { id: 'proc-hit' };

    audio.play('hit', 0.5);
    expect(start).not.toHaveBeenCalled();

    await audio.resume();

    expect(start).toHaveBeenCalledTimes(1);
  });

});
