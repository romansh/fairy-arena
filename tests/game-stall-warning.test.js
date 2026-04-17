import { describe, it, expect } from 'vitest';
import { Game } from '../src/core/Game.js';

describe('Game stall warning', () => {
  it('suppresses the stall beep briefly after static collisions', () => {
    const game = Object.create(Game.prototype);
    game._stallBeepCooldown = 0;
    game.player = {
      isDead: false,
      isStalling: true,
      _lastStaticCollisionTime: 1000,
    };

    expect(game._shouldPlayStallWarning(1400)).toBe(false);
    expect(game._shouldPlayStallWarning(1650)).toBe(true);
  });

  it('does not play stall beep when cooldown is active or the player is not stalling', () => {
    const game = Object.create(Game.prototype);
    game._stallBeepCooldown = 120;
    game.player = {
      isDead: false,
      isStalling: true,
      _lastStaticCollisionTime: 0,
    };

    expect(game._shouldPlayStallWarning(5000)).toBe(false);

    game._stallBeepCooldown = 0;
    game.player.isStalling = false;
    expect(game._shouldPlayStallWarning(5000)).toBe(false);
  });
});