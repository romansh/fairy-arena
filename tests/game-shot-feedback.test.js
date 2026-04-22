import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { Game } from '../src/core/Game.js';

describe('Game shot feedback', () => {
  it('emits plasma muzzle and trail bursts on shot fire', () => {
    const game = Object.create(Game.prototype);
    game.combat = { applyRecoil: vi.fn() };
    game.particles = { emit: vi.fn() };

    const owner = {
      color: 0x66ccff,
      mesh: null,
    };
    const direction = new THREE.Vector3(1, 0.1, 0).normalize();
    const position = new THREE.Vector3(2, 3, 4);

    game._onPlasmaFired({
      owner,
      direction,
      position,
      power: 1,
    });

    expect(game.combat.applyRecoil).toHaveBeenCalledWith(owner, direction, 2.8);
    expect(game.particles.emit).toHaveBeenCalledWith(
      'plasmaMuzzle',
      position,
      expect.objectContaining({ color: 0x66ccff }),
    );
    expect(game.particles.emit).toHaveBeenCalledWith(
      'plasmaTrailBurst',
      position,
      expect.objectContaining({ color: 0x66ccff }),
    );
  });

  it('triggers chromatic pulse when the player gets hit by plasma', () => {
    const game = Object.create(Game.prototype);
    game.player = {
      position: new THREE.Vector3(0, 0, 0),
      type: 'player',
    };
    game.allFairies = [];
    game.cloud = null;
    game.combat = {
      processLaserHit: vi.fn(() => ({
        hitCloud: false,
        cloudDamage: 0,
        hits: [{ entity: game.player, damage: 12 }],
        kills: [],
      })),
    };
    game.particles = { emit: vi.fn() };
    game.audio = { play: vi.fn(), playAtDistance: vi.fn() };
    game.juice = { addScreenShake: vi.fn(), onPlayerHit: vi.fn() };
    game.hud = { showDamageNumber: vi.fn() };
    game.renderer = {
      camera: new THREE.PerspectiveCamera(75, 1, 0.1, 200),
      triggerChromaticPulse: vi.fn(),
    };
    game.screenEffects = { triggerDamage: vi.fn() };
    game._applyPlayerHitScore = vi.fn();
    game._awardObjectiveHitBonus = vi.fn();
    game._playLowHealthPain = vi.fn();

    const shot = {
      owner: { position: new THREE.Vector3(-3, 0, 0) },
      direction: new THREE.Vector3(1, 0, 0),
      endPoint: new THREE.Vector3(0, 0, 0),
      hitEntity: game.player,
      hitCloud: false,
      power: 1,
    };

    game._onPlasmaImpact(shot);

    expect(game.screenEffects.triggerDamage).toHaveBeenCalled();
    expect(game.renderer.triggerChromaticPulse).toHaveBeenCalledWith(expect.any(Number));
  });
});
