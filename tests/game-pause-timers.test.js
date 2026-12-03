import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/Game.js';

function createGame(overrides = {}) {
  const game = Object.create(Game.prototype);
  return Object.assign(game, overrides);
}

describe('wall-clock timers across a pause', () => {
  it('moves spawn shields forward by the paused time', () => {
    const player = { isInvulnerable: true, invulnerableUntil: 5000 };
    const shieldedBot = { isInvulnerable: true, invulnerableUntil: 4200 };
    const plainBot = { isInvulnerable: false, invulnerableUntil: 100 };
    const game = createGame({ player, bots: [shieldedBot, plainBot] });

    game._shiftWallClockTimers(3000);

    expect(player.invulnerableUntil).toBe(8000);
    expect(shieldedBot.invulnerableUntil).toBe(7200);
    // An expired shield is not revived.
    expect(plainBot.invulnerableUntil).toBe(100);
  });

  it('moves the scoop-credit stamp forward and leaves missing stamps alone', () => {
    const tagged = { lastPlayerHitAt: 1000 };
    const untagged = { lastPlayerHitAt: null };
    const game = createGame({ player: null, bots: [tagged, untagged] });

    game._shiftWallClockTimers(2500);

    expect(tagged.lastPlayerHitAt).toBe(3500);
    expect(untagged.lastPlayerHitAt).toBeNull();
  });

  it('ignores zero, negative and non-numeric durations', () => {
    const player = { isInvulnerable: true, invulnerableUntil: 5000 };
    const game = createGame({ player, bots: [] });

    game._shiftWallClockTimers(0);
    game._shiftWallClockTimers(-40);
    game._shiftWallClockTimers(Number.NaN);

    expect(player.invulnerableUntil).toBe(5000);
  });

  it('works before any bots exist', () => {
    const player = { isInvulnerable: true, invulnerableUntil: 10 };
    const game = createGame({ player, bots: undefined });

    expect(() => game._shiftWallClockTimers(5)).not.toThrow();
    expect(player.invulnerableUntil).toBe(15);
  });
});
