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

    expect(hud._totalAttemptsBadge.textContent).toBe('Attempts: 6');
  });

  it('keeps the current round highlighted and visible even when attempts are zero', () => {
    const hud = Object.create(HUD.prototype);
    hud._syncCloudCounterHeight = () => {};
    hud._progressSlots = Array.from({ length: 4 }, () => ({ style: {} }));
    hud._progressCounts = Array.from({ length: 4 }, () => ({ style: {}, textContent: '' }));
    hud._totalAttemptsBadge = { textContent: '' };

    HUD.prototype.updateRoundProgress.call(hud, 0, 4, [0, 0, 0, 0]);

    expect(hud._progressCounts[0].style.display).toBe('flex');
    expect(hud._progressCounts[0].textContent).toBe('0');
    // current (not yet won) slot should be dark/empty, NOT golden
    expect(hud._progressSlots[0].style.background).not.toContain('#ffd54a');
  });

  it('does not fill the current slot from attempts alone', () => {
    const hud = Object.create(HUD.prototype);
    hud._syncCloudCounterHeight = () => {};
    hud._progressSlots = Array.from({ length: 4 }, () => ({ style: {} }));
    hud._progressCounts = Array.from({ length: 4 }, () => ({ style: {}, textContent: '' }));
    hud._totalAttemptsBadge = { textContent: '' };

    HUD.prototype.updateRoundProgress.call(hud, 0, 4, [1, 0, 0, 0]);

    expect(hud._progressSlots[0].style.background).not.toContain('#ffd54a');
    expect(hud._progressCounts[0].textContent).toBe('1');
  });

  it('moves highlight to the next round after a cleared round while keeping the cleared count', () => {
    const hud = Object.create(HUD.prototype);
    hud._syncCloudCounterHeight = () => {};
    hud._progressSlots = Array.from({ length: 4 }, () => ({ style: {} }));
    hud._progressCounts = Array.from({ length: 4 }, () => ({ style: {}, textContent: '' }));
    hud._totalAttemptsBadge = { textContent: '' };

    HUD.prototype.updateRoundProgress.call(hud, 3, 4, [1, 1, 1, 0]);

    expect(hud._progressCounts[2].textContent).toBe('1');
    expect(hud._progressCounts[3].style.display).toBe('flex');
    expect(hud._progressCounts[3].textContent).toBe('0');
    // current (not yet won) slot should be dark/empty, NOT golden
    expect(hud._progressSlots[3].style.background).not.toContain('#ffd54a');
  });

  it('reports remaining uncaptured fairies in the top-center score badge', () => {
    const hud = Object.create(HUD.prototype);
    hud._cloudEnemy = {};
    hud._cloudAlly = {};
    hud._syncTeamCounterRow = () => {};
    let payload = null;
    hud.updateTeamScoreDisplay = (next) => {
      payload = next;
    };

    HUD.prototype.updateCloudCatchSummary.call(hud, {
      playerTotal: 6,
      playerCaptured: 2,
      playerAlive: 4,
      playerColor: 0x00ffff,
      enemyTotal: 6,
      enemyCaptured: 5,
      enemyAlive: 1,
      enemyColor: 0xff6600,
    });

    expect(payload).toMatchObject({ allyScore: 4, enemyScore: 1 });
  });

  it('labels endless rounds with the real round and keeps it on refreshes without one', () => {
    const hud = Object.create(HUD.prototype);
    hud._syncCloudCounterHeight = () => {};
    hud._progressSlots = Array.from({ length: 5 }, () => ({ style: {} }));
    hud._progressCounts = Array.from({ length: 5 }, () => ({ style: {}, textContent: '' }));
    hud._totalAttemptsBadge = { textContent: '' };
    hud._roundLabelEl = { textContent: '' };

    HUD.prototype.updateRoundProgress.call(hud, 4, 5, [1, 1, 1, 1, 0], 5);
    expect(hud._roundLabelEl.textContent).toBe('Round 5 / 5');

    HUD.prototype.updateRoundProgress.call(hud, 5, 5, [1, 1, 1, 1, 1], 7);
    expect(hud._roundLabelEl.textContent).toBe('Round 7');
    expect(hud._progressSlots.every((slot) => slot.style.background?.includes('#ffd54a'))).toBe(true);

    HUD.prototype.updateRoundProgress.call(hud, 5, 5, [1, 1, 1, 1, 2]); // coin award refresh
    expect(hud._roundLabelEl.textContent).toBe('Round 7');
  });
});
