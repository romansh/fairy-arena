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

});
