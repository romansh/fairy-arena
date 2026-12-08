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

  it('emits tracer for bot shots too, with per-shooter throttling', () => {
    const game = Object.create(Game.prototype);
    game.combat = { applyRecoil: vi.fn() };
    game.particles = { emit: vi.fn() };
    game.tracers = { add: vi.fn() };
    game.player = { id: 1, type: 'player', color: 0x66ccff };

    const bot = { id: 2, type: 'bot', color: 0xff6677, mesh: null };
    const direction = new THREE.Vector3(1, 0.1, 0).normalize();
    const position = new THREE.Vector3(2, 3, 4);
    const endPoint = new THREE.Vector3(9, 3.7, 4);
    const perfNow = vi.spyOn(performance, 'now');

    // Player emits once, second shot throttled; bot shot still emits independently.
    perfNow.mockReturnValueOnce(1000);
    game._onPlasmaFired({ owner: game.player, direction, position, endPoint, power: 1 });
    perfNow.mockReturnValueOnce(1050);
    game._onPlasmaFired({ owner: game.player, direction, position, endPoint, power: 1 });
    perfNow.mockReturnValueOnce(1060);
    game._onPlasmaFired({ owner: bot, direction, position, endPoint, power: 1 });

    expect(game.tracers.add).toHaveBeenCalledTimes(2);
    expect(game.tracers.add).toHaveBeenNthCalledWith(1, position, direction, 0x66ccff, expect.objectContaining({ thickness: 0.16, distance: expect.any(Number) }));
    expect(game.tracers.add).toHaveBeenNthCalledWith(2, position, direction, 0xff6677, expect.objectContaining({ distance: expect.any(Number) }));

    perfNow.mockRestore();
  });

  it('plays shoot audio only on the first shot of a burst', () => {
    const game = Object.create(Game.prototype);
    game.player = { id: 1, type: 'player' };
    game.audio = { playShootStyle: vi.fn() };
    game._shootAudioStyle = 'classic';

    game._playShootSound({ owner: game.player, burstIndex: 0 }, 0);
    game._playShootSound({ owner: game.player, burstIndex: 1 }, 0);

    expect(game.audio.playShootStyle).toHaveBeenCalledTimes(1);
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
    game.hud = {};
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
  describe('hit sounds', () => {
    function createImpactGame(hitEntity) {
      const game = Object.create(Game.prototype);
      game.player = { position: new THREE.Vector3(0, 0, 0), type: 'player' };
      game.allFairies = [];
      game.cloud = null;
      game.combat = {
        processLaserHit: vi.fn(() => ({ hitCloud: false, cloudDamage: 0, hits: [{ entity: hitEntity ?? game.player, damage: 0 }], kills: [] })),
      };
      game.particles = { emit: vi.fn() };
      game.audio = { play: vi.fn(), playAtDistance: vi.fn() };
      game.juice = { addScreenShake: vi.fn(), onPlayerHit: vi.fn() };
      game.hud = {};
      game.renderer = { camera: new THREE.PerspectiveCamera(75, 1, 0.1, 200), triggerChromaticPulse: vi.fn() };
      game.screenEffects = { triggerDamage: vi.fn() };
      game._applyPlayerHitScore = vi.fn();
      game._awardObjectiveHitBonus = vi.fn();
      game._playLowHealthPain = vi.fn();
      return game;
    }

    function shotFrom(owner, hitEntity) {
      return {
        owner,
        direction: new THREE.Vector3(1, 0, 0),
        endPoint: hitEntity.position.clone(),
        hitEntity,
        hitCloud: false,
        power: 1,
      };
    }

    it('plays a different, lower sound when the player is the one who gets hit', () => {
      const game = createImpactGame();
      const bot = { type: 'bot', position: new THREE.Vector3(-3, 0, 0) };

      game._onPlasmaImpact(shotFrom(bot, game.player));

      expect(game.audio.play).toHaveBeenCalledWith('damage', expect.any(Number));
      expect(game.audio.playAtDistance).not.toHaveBeenCalled();
    });

    it('keeps the ping for the player landing a hit on an enemy', () => {
      const bot = { type: 'bot', position: new THREE.Vector3(10, 0, 0) };
      const game = createImpactGame(bot);

      game._onPlasmaImpact(shotFrom(game.player, bot));

      expect(game.audio.playAtDistance).toHaveBeenCalledWith('hit', expect.any(Number), expect.any(Number), 55);
      expect(game.audio.play).not.toHaveBeenCalledWith('damage', expect.anything());
    });
  });
});
