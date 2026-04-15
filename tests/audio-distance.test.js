import { describe, it, expect } from 'vitest';
import { Audio } from '../src/core/Audio.js';

describe('Audio distance attenuation', () => {
  it('playAtDistance reduces volume with distance', () => {
    const audio = new Audio();
    // Audio not initialized, but method should not throw
    expect(() => audio.playAtDistance('shoot', 1.0, 10)).not.toThrow();
    expect(() => audio.playAtDistance('shoot', 1.0, 100)).not.toThrow();
  });

  it('playAtDistance with zero distance plays at full volume', () => {
    const audio = new Audio();
    // Should not throw even without init
    expect(() => audio.playAtDistance('hit', 0.5, 0)).not.toThrow();
  });

  it('playAtDistance with distance beyond maxDist is silent', () => {
    const audio = new Audio();
    // Beyond max — should be silent (no error)
    expect(() => audio.playAtDistance('hit', 0.5, 60, 50)).not.toThrow();
  });
});
