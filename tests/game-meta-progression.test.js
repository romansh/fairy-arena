import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/core/Game.js';
import { PROFILE_STORAGE_KEY } from '../src/meta/Profile.js';
import { ROUND_PROGRESS_STORAGE_KEY } from '../src/meta/RoundProgress.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: vi.fn((key) => (data.has(key) ? data.get(key) : null)),
    setItem: vi.fn((key, value) => { data.set(key, String(value)); }),
    removeItem: vi.fn((key) => { data.delete(key); }),
  };
}

/** A Game with real round / meta methods over fake platform, HUD and start flow. */
function createGame({ storage = memoryStorage(), teamSize = 4, endlessRounds = 0, stats = {}, ...extra } = {}) {
  const game = Object.create(Game.prototype);
  Object.assign(game, {
    platform: { storage, gameplayStop: vi.fn(), happyTime: vi.fn(), reportProgress: vi.fn() },
    analytics: { track: vi.fn(), trackOnce: vi.fn() },
    runtimeTuning: { initialTeamSize: 4 },
    arenaConfig: { roundCount: 5 },
    hud: { updateRoundProgress: vi.fn(), showCaptureAlert: vi.fn(), showKillFeed: vi.fn(), playCoinAward: vi.fn() },
    startFlow: { setMeta: vi.fn(), setRoundIntro: vi.fn(), flashLook: vi.fn() },
    scoring: { score: 9 },
    _currentTeamSize: teamSize,
    _endlessRounds: endlessRounds,
    _roundClearCounts: [1, 1, 1, 1, 1],
    _getRoundStats: () => ({ snapshot: () => ({ pushes: 0, scoops: 0, survivedSec: 0, ...stats }) }),
    _getTeamColorHex: () => '#ffeeaa',
    _spawnTreeFireworks: vi.fn(),
    _startFinalVictoryCelebration: vi.fn(),
    _scheduleRoundReset: vi.fn(),
    ...extra,
  });
  return game;
}

let previousLocalStorage;

beforeEach(() => {
  previousLocalStorage = globalThis.localStorage;
  globalThis.localStorage = memoryStorage();
});

afterEach(() => {
  globalThis.localStorage = previousLocalStorage;
  vi.useRealTimers();
});

describe('endless rounds', () => {
  it('continues past the last scripted round with the team size capped', () => {
    const game = createGame({ teamSize: 8 });
    expect(game._getRoundNumber()).toBe(5);

    game._advanceRoundProgress();
    expect(game._getCurrentTeamSize()).toBe(8);
    expect(game._getRoundNumber()).toBe(6);
    expect(game._getRoundIndex()).toBe(5);
    expect(game._getCompletedRoundCount()).toBe(5);
    expect(game.analytics.track).toHaveBeenCalledWith('endless_round', { round: 6 });
    expect(game.hud.updateRoundProgress).toHaveBeenLastCalledWith(5, 5, [1, 1, 1, 1, 1], 6);

    const saved = JSON.parse(game.platform.storage.data.get(ROUND_PROGRESS_STORAGE_KEY));
    expect(saved).toMatchObject({ currentTeamSize: 8, endlessRounds: 1, roundNumber: 6, roundClearCounts: [1, 1, 1, 1, 1] });

    // An endless clear has no slot of its own: the coin row stays as it is.
    game._recordRoundClear(game._getRoundIndex());
    expect(game._roundClearCounts).toEqual([1, 1, 1, 1, 1]);
  });

  it('reads the endless round back, and an old save without it as round 5', () => {
    const storage = memoryStorage({
      [ROUND_PROGRESS_STORAGE_KEY]: JSON.stringify({ currentTeamSize: 8, roundClearCounts: [1, 2, 1, 3, 1], endlessRounds: 3 }),
    });
    const game = createGame({ storage });
    game._currentTeamSize = game._loadPersistedCurrentTeamSize();
    game._endlessRounds = game._loadPersistedEndlessRounds();
    expect(game._getRoundNumber()).toBe(8);

    storage.data.set(ROUND_PROGRESS_STORAGE_KEY, JSON.stringify({ currentTeamSize: 8, completedRounds: 4, roundLimit: 5 }));
    game._currentTeamSize = game._loadPersistedCurrentTeamSize();
    game._endlessRounds = game._loadPersistedEndlessRounds();
    expect(game._getRoundNumber()).toBe(5);
  });

  it('restarting from scratch goes back to round 1', () => {
    const game = createGame({ teamSize: 8, endlessRounds: 4 });
    game._resetRoundProgress();
    expect(game._getRoundNumber()).toBe(1);
    expect(JSON.parse(game.platform.storage.data.get(ROUND_PROGRESS_STORAGE_KEY))).toMatchObject({ endlessRounds: 0, roundNumber: 1 });
  });

  it('keeps the round number when the round limit changes', () => {
    const game = createGame({ teamSize: 8, endlessRounds: 2 }); // round 7 of a 5-round game
    game.arenaConfig.roundCount = 10;
    game._setRoundNumber(7);
    expect(game._getCurrentTeamSize()).toBe(10);
    expect(game._getRoundNumber()).toBe(7);
    game.arenaConfig.roundCount = 3;
    game._setRoundNumber(7);
    expect(game._getCurrentTeamSize()).toBe(6);
    expect(game._getRoundNumber()).toBe(7);
  });

  it('wins an endless round: no second celebration, progress stays at 100, next round follows', () => {
    vi.useFakeTimers();
    const game = createGame({ teamSize: 8, endlessRounds: 1, stats: { pushes: 20 } });

    game._handleFullTeamCapture(1);

    expect(game._startFinalVictoryCelebration).not.toHaveBeenCalled();
    expect(game.platform.happyTime).not.toHaveBeenCalled();
    expect(game.platform.reportProgress).toHaveBeenCalledWith(100);
    expect(game._roundClearCounts).toEqual([1, 1, 1, 1, 1]);
    const [title, subtitle, , options, onReset] = game._scheduleRoundReset.mock.calls[0];
    expect(title).toBe('ROUND 7');
    expect(subtitle).toContain('Fairy Dust');
    expect(subtitle).toContain('Endless round');
    expect(subtitle).not.toContain('+1 Fairy per team');
    expect(options).toMatchObject({ resetTeamSize: false, autoStartRound: true });

    onReset();
    expect(game._getRoundNumber()).toBe(7);
    expect(game.startFlow.setRoundIntro).toHaveBeenCalledWith(7);
  });

  it('a lost endless round is played again', () => {
    const game = createGame({ teamSize: 8, endlessRounds: 2 });
    game._scheduleRoundLoss('cloud');
    const [, subtitle, , options, onReset] = game._scheduleRoundReset.mock.calls[0];
    expect(onReset).toBeNull();
    expect(options).not.toHaveProperty('resetTeamSize');
    expect(subtitle).toContain('New best: Round 7!');
    expect(game._getRoundNumber()).toBe(7);
  });

  it('shows the real round in the HUD', () => {
    const game = createGame({ teamSize: 8, endlessRounds: 3 });
    game._syncRoundProgressHud();
    expect(game.hud.updateRoundProgress).toHaveBeenLastCalledWith(5, 5, [1, 1, 1, 1, 1], 8);
  });
});

describe('Fairy Dust wiring', () => {
  it('stores the profile in platform.storage and copies an old localStorage profile once', () => {
    globalThis.localStorage = memoryStorage({ [PROFILE_STORAGE_KEY]: JSON.stringify({ balance: 33 }) });
    const game = createGame();
    expect(game._getMeta().profile.balance).toBe(33);
    expect(JSON.parse(game.platform.storage.data.get(PROFILE_STORAGE_KEY)).balance).toBe(33);
  });

  it('falls back to localStorage without a platform store', () => {
    const game = createGame();
    game.platform = null;
    game._advanceRoundProgress();
    expect(globalThis.localStorage.data.get(ROUND_PROGRESS_STORAGE_KEY)).toContain('"currentTeamSize":5');
  });

  it('pays the round once and shows it on the round-clear overlay and the title', () => {
    vi.useFakeTimers();
    const game = createGame({ stats: { pushes: 60, scoops: 2, survivedSec: 120 } });
    game._getMeta().beginRound();

    game._handleFullTeamCapture(1);

    const subtitle = game._scheduleRoundReset.mock.calls[0][1];
    expect(subtitle).toContain('+42 Fairy Dust');
    expect(game._getMeta().profile.balance).toBe(42);
    expect(game.startFlow.setMeta).toHaveBeenLastCalledWith(expect.objectContaining({ visible: true, balance: 42 }));
    expect(game.analytics.track).toHaveBeenCalledWith('round_reward', { round: 1, won: true, amount: 42, balance: 42 });

    // A second settle in the same round (e.g. the player's own loss right after) pays nothing more.
    game._settleRoundMeta(false);
    expect(game._getMeta().profile.balance).toBe(42);
  });

  it('doubles the last reward once and rewrites the line on screen', () => {
    const line = { innerHTML: 'old' };
    const game = createGame({ stats: { pushes: 25, survivedSec: 60 }, _roundOverlay: { querySelector: vi.fn(() => line) } });
    expect(game.doubleLastRoundReward()).toBe(0);
    game._getMeta().beginRound();
    game._settleRoundMeta(false);

    expect(game.doubleLastRoundReward()).toBe(12);
    expect(game._roundOverlay.querySelector).toHaveBeenCalledWith('[data-role="round-reward"]');
    expect(line.innerHTML).toContain('+24 Fairy Dust (x2)');
    expect(game.getLastRoundReward()).toMatchObject({ amount: 12, bonus: 12, doubled: true, total: 24 });
    expect(game.startFlow.setMeta).toHaveBeenLastCalledWith(expect.objectContaining({ balance: 24 }));

    line.innerHTML = 'kept';
    expect(game.doubleLastRoundReward()).toBe(0);
    expect(line.innerHTML).toBe('kept');
    expect(game._getMeta().profile.balance).toBe(24);
  });

  it('buys and selects a look from the title strip and puts it on the player', () => {
    const storage = memoryStorage({ [PROFILE_STORAGE_KEY]: JSON.stringify({ balance: 50, roundsPlayed: 2 }) });
    const backAura = { material: { color: { setHex: vi.fn() } } };
    const star = { material: { emissive: { setHex: vi.fn() } } };
    const game = createGame({ storage, player: { mesh: { userData: { backAura, star } }, shotColor: null }, audio: { play: vi.fn() } });

    expect(game._handleLookPick('lilac').action).toBe('locked');
    expect(game.startFlow.flashLook).toHaveBeenLastCalledWith('lilac', 'locked');
    expect(game.player.shotColor).toBeNull();

    expect(game._handleLookPick('mint').action).toBe('bought');
    expect(game.player.shotColor).toBe(0x7dffc4);
    expect(backAura.material.color.setHex).toHaveBeenLastCalledWith(0x6dffb8);
    expect(game.startFlow.setMeta).toHaveBeenLastCalledWith(expect.objectContaining({ balance: 10 }));
    expect(JSON.parse(storage.data.get(PROFILE_STORAGE_KEY))).toMatchObject({ selected: 'mint', balance: 10 });
    expect(game.analytics.track).toHaveBeenCalledWith('cosmetic_unlock', { id: 'mint', price: 40, balance: 10 });
  });

  it('re-reads both saves once the platform store is ready, before anything was played', () => {
    const storage = memoryStorage();
    const game = createGame({ storage, startFlow: { setMeta: vi.fn(), shouldSpectate: () => true } });
    game._getMeta();
    storage.data.set(PROFILE_STORAGE_KEY, JSON.stringify({ balance: 70, bestRound: 6 }));
    storage.data.set(ROUND_PROGRESS_STORAGE_KEY, JSON.stringify({ currentTeamSize: 8, endlessRounds: 1 }));

    game._reconcileStoredProgress();

    expect(game._getMeta().profile.balance).toBe(70);
    expect(game._getRoundNumber()).toBe(6);
    expect(game.startFlow.setMeta).toHaveBeenLastCalledWith(expect.objectContaining({ balance: 70, bestRound: 6 }));
  });
});
