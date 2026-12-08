import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/core/Game.js';
import {
  COMBO,
  ComboTracker,
  ROUND_FEATURES,
  STAR_FAIRY_DUST,
  STAR_POWER,
  getComboDust,
  getNewRoundFeature,
  hasRoundFeature,
} from '../src/meta/RoundFeatures.js';
import { RoundStats } from '../src/systems/LivesSystem.js';
import { computeRoundReward } from '../src/meta/Rewards.js';
import { DUST_COLOR } from '../src/ui/roundReward.js';

describe('round features', () => {
  it('start one per early round and stay in every round after', () => {
    expect(ROUND_FEATURES.map((feature) => [feature.id, feature.round])).toEqual([['star-fairy', 2], ['combo', 3], ['star-power', 4]]);
    expect(hasRoundFeature(1, 'star-fairy')).toBe(false);
    expect(hasRoundFeature(2, 'star-fairy')).toBe(true);
    expect(hasRoundFeature(2, 'combo')).toBe(false);
    expect(hasRoundFeature(9, 'star-power')).toBe(true);
    expect(hasRoundFeature(9, 'nope')).toBe(false);
    expect(getNewRoundFeature(1)).toBe(null);
    expect(getNewRoundFeature(3)?.id).toBe('combo');
    expect(getNewRoundFeature(5)).toBe(null);
  });

  it('pays a combo from its second scoop on, more for longer chains, up to a cap', () => {
    expect([1, 2, 3, 4, 5, 6].map((chain) => getComboDust(chain))).toEqual([0, 2, 4, 6, 8, 8]);
    const combo = new ComboTracker();
    expect(combo.note(1000)).toBe(1);
    expect(combo.note(1000 + COMBO.windowMs)).toBe(2);
    expect(combo.note(1000 + COMBO.windowMs * 2 + 1)).toBe(1); // too late: a new chain
    combo.reset();
    expect(combo.note(50)).toBe(1);
  });

  it('adds the bonus Fairy Dust outside the round multiplier', () => {
    const stats = new RoundStats();
    stats.noteBonusDust(5);
    stats.noteBonusDust(-3);
    stats.noteBonusDust(2.7);
    expect(stats.snapshot().bonusDust).toBe(7);
    const plain = computeRoundReward({ roundNumber: 6 });
    const withBonus = computeRoundReward({ roundNumber: 6, bonusDust: 7 });
    expect(withBonus.total - plain.total).toBe(7);
    expect(withBonus.bonus).toBe(7);
  });
});

function createBot(id, teamId, extra = {}) {
  return { id, teamId, type: 'bot', gameState: 'active', isDead: false, isObjective: false, name: `Bot ${id}`, ...extra };
}

function createFeatureGame(round = 2) {
  const game = Object.create(Game.prototype);
  Object.assign(game, {
    round,
    _getRoundNumber() { return this.round; },
    startFlow: { isGameplayActive: () => true },
    bots: [createBot(1, 1), createBot(2, 1), createBot(3, 0)],
    combat: { setPlayerPushScale: vi.fn() },
    cloud: { setEnemyMagnet: vi.fn() },
    hud: { setBoostChip: vi.fn(), showCaptureAlert: vi.fn() },
    analytics: { track: vi.fn() },
  });
  return game;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the Star Fairy', () => {
  it('is one active enemy in rounds that have it, none otherwise', () => {
    const game = createFeatureGame(2);
    game._syncObjectiveFlags();
    const stars = () => game.bots.filter((bot) => bot.isObjective);
    expect(stars()).toHaveLength(1);
    expect(stars()[0].teamId).toBe(1);
    const star = stars()[0];
    game._syncObjectiveFlags();
    expect(stars()).toEqual([star]); // it stays put while it flies

    star.gameState = 'captured'; // scooped: the star passes on
    game._syncObjectiveFlags();
    expect(stars()).toHaveLength(1);
    expect(stars()[0]).not.toBe(star);

    game.round = 1;
    game._syncObjectiveFlags();
    expect(stars()).toHaveLength(0);

    game.round = 2;
    game.startFlow.isGameplayActive = () => false; // the title screen's demo battle
    game._syncObjectiveFlags();
    expect(stars()).toHaveLength(0);
  });

  it('pays Fairy Dust when the player scoops it, and only then', () => {
    const game = createFeatureGame(2);
    expect(game._applyScoopFeatures(true)).toEqual({ message: `Star Fairy! +${STAR_FAIRY_DUST} Fairy Dust` });
    expect(game._getRoundStats().bonusDust).toBe(STAR_FAIRY_DUST);
    expect(game._applyScoopFeatures(false)).toBe(null); // round 2 has no combos
    expect(game.analytics.track).toHaveBeenCalledWith('star_fairy_scoop', { round: 2 });

    game.round = 1;
    expect(game._applyScoopFeatures(true)).toBe(null);
  });

  it('shows the Fairy Dust in the scoop alert instead of the usual line', () => {
    const game = createFeatureGame(2);
    const star = game.bots[0];
    star.isObjective = true;
    Object.assign(game, {
      audio: { play: vi.fn(), playAtDistance: vi.fn() },
      player: null,
      scoring: { score: 0, onBotCapturedByCloud: () => false },
      _consumePlayerScoopCredit: () => true,
      _getTeamActiveCount: () => 1,
      _getTeamColorHex: () => '#ff9944',
      _addObjectiveScore: vi.fn(),
      _updateTeamObjectivesUI: vi.fn(),
      _isTeamFullyCaptured: () => false,
      _getCurrentTeamSize: () => 3,
      teamCloudCaptures: [0, 0],
    });
    game._registerCloudCapture(star.id);
    expect(star.isObjective).toBe(false);
    expect(game.hud.showCaptureAlert).toHaveBeenCalledWith(`Star Fairy! +${STAR_FAIRY_DUST} Fairy Dust`, DUST_COLOR, 'capture', { first: true });
    expect(game._getRoundStats().scoops).toBe(1);
  });
});

describe('combo scoops', () => {
  it('pay from the second player scoop in a row, in round 3 and later', () => {
    const game = createFeatureGame(3);
    const now = vi.spyOn(performance, 'now');
    now.mockReturnValue(10000);
    expect(game._applyScoopFeatures(false)).toBe(null);
    now.mockReturnValue(15000);
    expect(game._applyScoopFeatures(false)).toEqual({ message: 'Combo x2! +2 Fairy Dust' });
    now.mockReturnValue(18000);
    expect(game._applyScoopFeatures(true)).toEqual({ message: `Star Fairy + Combo x3! +${STAR_FAIRY_DUST + 4} Fairy Dust` });
    expect(game._getRoundStats().bonusDust).toBe(2 + STAR_FAIRY_DUST + 4);
    expect(game.analytics.track).toHaveBeenCalledWith('combo_scoop', { round: 3, chain: 3 });
  });

  it('start over with every round', () => {
    const game = createFeatureGame(3);
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    game._applyScoopFeatures(false);
    game._beginRoundBoost({ playing: true });
    now.mockReturnValue(2000);
    expect(game._applyScoopFeatures(false)).toBe(null);
  });
});

describe('Star Power', () => {
  it('makes the player push harder for a while after a Star Fairy scoop, from round 4 on', () => {
    const game = createFeatureGame(4);
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const result = game._applyScoopFeatures(true);
    expect(result.message).toContain('Star Power!');
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(STAR_POWER.pushScale);
    expect(game.hud.setBoostChip.mock.calls.at(-1)[0]).toContain('Star Power');

    game._updateRoundFeatures(STAR_POWER.durationSec / 2, false); // not in play: the clock stops
    expect(game._starPowerSec).toBe(STAR_POWER.durationSec);
    game._updateRoundFeatures(STAR_POWER.durationSec - 0.1, true);
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(STAR_POWER.pushScale);
    game._updateRoundFeatures(0.2, true);
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(1);
    expect(game.hud.setBoostChip).toHaveBeenLastCalledWith('');
  });

  it('stacks with the Power Shot boost and ends with the round', () => {
    const game = createFeatureGame(4);
    game._getRoundBoosts().grant('power-shot', 4);
    game._beginRoundBoost({ playing: true });
    game._applyScoopFeatures(true);
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(1.5 * STAR_POWER.pushScale);
    game._beginRoundBoost({ playing: true }); // a retry
    expect(game.combat.setPlayerPushScale).toHaveBeenLastCalledWith(1.5);
    expect(game._starPowerSec).toBe(0);
  });

  it('is not given in round 3', () => {
    const game = createFeatureGame(3);
    game._applyScoopFeatures(true);
    expect(game._starPowerSec ?? 0).toBe(0);
  });
});

describe('the new feature of a round', () => {
  it('leads the round card and is announced once the player flies, on its first attempt only', () => {
    const game = createFeatureGame(2);
    expect(game._buildRoundAdvanceSubtitle(2)).toContain('New: Star Fairy');
    Object.assign(game, {
      player: { isDead: false },
      _roundResetPending: false,
      _freeSpectatorState: { active: false },
    });
    game._beginRoundBoost({ playing: true });
    game._maybeShowRoundCommentary();
    expect(game.hud.showCaptureAlert).toHaveBeenCalledWith(
      'New: Star Fairy! Push the glowing enemy into the cloud for bonus Fairy Dust',
      STAR_POWER.color,
      'commentary',
    );
    game.hud.showCaptureAlert.mockClear();
    game._beginRoundBoost({ playing: true }); // a retry of round 2
    expect(game._featureAnnouncement).toBe(null);
  });
});

describe('the Star Fairy for the HUD marker', () => {
  it('is the flying star, or none', () => {
    const game = createFeatureGame(2);
    expect(game._getStarFairy()).toBe(null);
    game.bots[1].isObjective = true;
    expect(game._getStarFairy()).toBe(game.bots[1]);
    game.bots[1].gameState = 'captured';
    expect(game._getStarFairy()).toBe(null);
  });
});
