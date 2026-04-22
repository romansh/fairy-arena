import { describe, it, expect } from 'vitest';
import { HUD } from '../src/ui/HUD.js';

describe('HUD round attempts', () => {
  it('updates total attempts badge from per-round counters', () => {
    const hud = Object.create(HUD.prototype);
    hud._syncCloudCounterHeight = () => {};
    hud._progressSlots = Array.from({ length: 4 }, () => ({ style: {} }));
    hud._progressCounts = Array.from({ length: 4 }, () => ({ style: {}, textContent: '' }));
    hud._totalAttemptsBadge = { textContent: '' };

    HUD.prototype.updateRoundProgress.call(hud, 2, 4, [3, 2, 1, 0]);

    expect(hud._totalAttemptsBadge.textContent).toBe('Total: 6');
  });
});
