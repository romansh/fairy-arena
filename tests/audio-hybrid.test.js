import { describe, it, expect } from 'vitest';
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
});
