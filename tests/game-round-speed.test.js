import { describe, it, expect, vi } from 'vitest';
import { Game } from '../src/core/Game.js';

describe('Game round speed scaling', () => {
  it('keeps round one at base speed and adds 10% each round after that', () => {
    const game = Object.create(Game.prototype);
    game._currentTeamSize = 3;
    game.runtimeTuning = { playerFlightSpeed: 1, botFlightSpeed: 1 };
    game._getInitialTeamSize = () => 3;

    expect(game._getRoundFlightSpeedMultiplier()).toBeCloseTo(1.0, 5);

    game._currentTeamSize = 4;
    expect(game._getRoundFlightSpeedMultiplier()).toBeCloseTo(1.1, 5);

    game._currentTeamSize = 5;
    expect(game._getRoundFlightSpeedMultiplier()).toBeCloseTo(1.2, 5);
  });

  it('keeps progressed team size above 10 when runtime tuning refreshes with same initial team size', () => {
    const game = Object.create(Game.prototype);
    game.runtimeTuning = { initialTeamSize: 3 };
    game._currentTeamSize = 11;
    game.cloud = { setRuntimeTuning: () => {} };
    game.arena = { setRuntimeTuning: () => {} };
    game.combat = { setLaserPushProfile: () => {}, setShotPower: () => {} };
    game.tuningPanel = { setValue: () => {} };
    game.player = { setSpeedMultiplier: () => {} };
    game.bots = [];
    game.hud = { showKillFeed: () => {} };
    game._persistRoundProgress = () => {};
    game._resetCombatLoop = () => {};
    game._running = false;

    game.applyRuntimeTuning({ initialTeamSize: 3, capturedBotsForRespawn: 3 });

    expect(game._currentTeamSize).toBe(11);
  });

  it('rebuilds the roster when arena reconfiguration lowers the progress max team size', () => {
    const game = Object.create(Game.prototype);
    game.arenaConfig = { width: 48, depth: 48, height: 25, roundCount: 8, shape: 'spherical' };
    game.runtimeTuning = { initialTeamSize: 3 };
    game._currentTeamSize = 8;
    game.environmentBuilder = { rebuild: vi.fn() };
    game.arenaEditor = { setValue: vi.fn() };
    game._ensureRoundClearCountsLength = vi.fn();
    game._persistRoundProgress = vi.fn();
    game._resetCombatLoop = vi.fn();
    game._running = true;

    game.applyArenaConfig({ ...game.arenaConfig, roundCount: 4 });

    expect(game._currentTeamSize).toBe(6);
    expect(game._resetCombatLoop).toHaveBeenCalledWith({ rebuildBots: true });
  });

  it('persists arena settings changes into local storage when applying pause settings', () => {
    const game = Object.create(Game.prototype);
    game.arenaConfig = { width: 48, depth: 48, height: 25, roundCount: 8, shape: 'spherical' };
    game.environmentBuilder = { rebuild: vi.fn() };
    game.arenaEditor = { setValue: vi.fn() };

    const originalStorage = globalThis.localStorage;
    const storage = {
      _writes: [],
      _store: new Map(),
      getItem(key) { return this._store.has(key) ? this._store.get(key) : null; },
      setItem(key, value) {
        this._writes.push([key, value]);
        this._store.set(key, value);
      },
      removeItem(key) { this._store.delete(key); },
    };

    try {
      globalThis.localStorage = storage;
      game.applyArenaConfig({ ...game.arenaConfig, height: 30 });
      expect(storage._writes.length).toBeGreaterThan(0);
      expect(storage._writes.some(([key]) => key === 'fairy-arena-editor-map')).toBe(true);
    } finally {
      globalThis.localStorage = originalStorage;
    }
  });

  it('persists initial team size changes made from pause settings', () => {
    const game = Object.create(Game.prototype);
    game.runtimeTuning = { initialTeamSize: 3, masterVolume: 1 };
    game.arenaConfig = { roundCount: 8, height: 25 };
    game._masterVolume = 1;
    game.applyRuntimeTuning = vi.fn();
    game._scheduleRuntimeTuningSave = vi.fn();
    game.applyArenaConfig = vi.fn();
    game._setMasterVolume = vi.fn();

    Game.prototype._applyPauseSettings.call(game, {
      initialTeamSize: 5,
      roundCount: 8,
      arenaHeight: 25,
      masterVolume: 1,
    });

    expect(game.applyRuntimeTuning).toHaveBeenCalledWith({ initialTeamSize: 5, masterVolume: 1 });
    expect(game._scheduleRuntimeTuningSave).toHaveBeenCalledWith({ initialTeamSize: 5 });
  });

  it('uses runtime tuning master volume when stored audio overrides are disabled', () => {
    const game = Object.create(Game.prototype);
    game.runtimeTuning = { masterVolume: 1.25 };
    game._allowStoredAudioOverrides = false;

    const originalStorage = globalThis.localStorage;
    const storage = {
      getItem() { return '0'; },
    };

    try {
      globalThis.localStorage = storage;
      const result = Game.prototype._loadMasterVolume.call(game);
      expect(result).toBe(1.25);
    } finally {
      globalThis.localStorage = originalStorage;
    }
  });
});
