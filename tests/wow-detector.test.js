import { describe, it, expect } from 'vitest';
import { WowDetector } from '../src/replay/WowDetector.js';

describe('WowDetector', () => {
  it('does not trigger replay text for a single regular kill', () => {
    const detector = new WowDetector();
    const player = { health: 50 };
    const kill = { id: 1 };
    detector.onKill(player, kill, { x: 0, y: 0, z: 0 });

    expect(detector.check(player)).toBeNull();
  });

  it('still triggers for multikills', () => {
    const detector = new WowDetector();
    const player = { health: 50 };
    detector.onKill(player, { id: 1 }, { x: 0, y: 0, z: 0 });
    detector.onKill(player, { id: 2 }, { x: 1, y: 0, z: 0 });

    expect(detector.check(player)?.type).toBe('multikill');
  });
});