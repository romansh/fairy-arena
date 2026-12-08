import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { ROUND_BOOSTS, CLOUD_MAGNET, DEFAULT_FREE_BOOST_ID, RoundBoostState, getRoundBoost, getRoundBoostEffects } from '../src/meta/RoundBoosts.js';
import {
  buildBoostOffer,
  buildBoostGrantedNote,
  buildBoostChipInner,
  formatBoostStartMessage,
  boostOfferId,
  parseBoostOfferId,
} from '../src/ui/boostOffer.js';
import { LivesSystem } from '../src/systems/LivesSystem.js';
import { CombatSystem } from '../src/systems/CombatSystem.js';
import { CloudMonster } from '../src/entities/CloudMonster.js';
import { Fairy } from '../src/entities/Fairy.js';

describe('round boosts', () => {
  it('has three boosts with what each one changes', () => {
    expect(ROUND_BOOSTS.map((boost) => boost.id)).toEqual(['power-shot', 'extra-life', 'cloud-magnet']);
    expect(getRoundBoostEffects(getRoundBoost('power-shot'))).toEqual({ pushScale: 1.5, extraLives: 0, cloudMagnet: false });
    expect(getRoundBoostEffects(getRoundBoost('extra-life'))).toEqual({ pushScale: 1, extraLives: 1, cloudMagnet: false });
    expect(getRoundBoostEffects(getRoundBoost('cloud-magnet'))).toEqual({ pushScale: 1, extraLives: 0, cloudMagnet: true });
    expect(getRoundBoostEffects(null)).toEqual({ pushScale: 1, extraLives: 0, cloudMagnet: false });
    expect(getRoundBoost('nope')).toBe(null);
    expect(getRoundBoostEffects([getRoundBoost('power-shot'), getRoundBoost('extra-life')])).toEqual({ pushScale: 1.5, extraLives: 1, cloudMagnet: false });
    expect(getRoundBoostEffects([])).toEqual({ pushScale: 1, extraLives: 0, cloudMagnet: false });
    expect(getRoundBoost(DEFAULT_FREE_BOOST_ID)?.id).toBe('extra-life');
  });

  it('boosts granted for a round are active in every attempt at it and end with another round', () => {
    const state = new RoundBoostState();
    const ids = (boosts) => boosts.map((boost) => boost.id);
    expect(state.grant('nope', 2)).toBe(null);
    expect(state.grant('extra-life', 2)?.id).toBe('extra-life');
    expect(state.grant('power-shot', 2)?.id).toBe('power-shot');
    expect(state.grant('power-shot', 2)?.id).toBe('power-shot'); // once only
    expect(state.active).toEqual([]);
    expect(ids(state.beginRound(2))).toEqual(['extra-life', 'power-shot']);
    expect(ids(state.beginRound(2))).toEqual(['extra-life', 'power-shot']); // a retry
    state.clearActive(); // title screen
    expect(state.active).toEqual([]);
    expect(ids(state.beginRound(2))).toEqual(['extra-life', 'power-shot']);
    expect(state.beginRound(3)).toEqual([]);
    expect(state.granted).toEqual([]);

    state.grant('extra-life', 3);
    state.grant('cloud-magnet', 4); // a pick for another round replaces the earlier one
    expect(ids(state.granted)).toEqual(['cloud-magnet']);
  });

  it('a boost granted without a round is active once, in the next round', () => {
    const state = new RoundBoostState();
    state.grant('extra-life');
    expect(state.beginRound(5).map((boost) => boost.id)).toEqual(['extra-life']);
    expect(state.beginRound(5)).toEqual([]);
  });

  it('builds the free cards, the second offer, the busy state, the granted note and the HUD chip', () => {
    expect(parseBoostOfferId(boostOfferId('power-shot'))).toBe('power-shot');
    expect(parseBoostOfferId('revive')).toBe(null);
    expect(parseBoostOfferId('boost:')).toBe(null);

    const cards = buildBoostOffer(ROUND_BOOSTS, { roundNumber: 3, showMs: 6000 });
    expect(cards).toContain('Pick a boost for round 3');
    expect(cards.match(/data-role="rewarded-offer"/g)).toHaveLength(3);
    expect(cards.match(/>Free</g)).toHaveLength(3);
    expect(cards).not.toContain('Watch ad');
    expect(cards).not.toContain(' disabled');
    expect(cards).toContain('boostOfferCountdown 6000ms');

    const second = buildBoostOffer(ROUND_BOOSTS, { roundNumber: 3, showMs: 4500, picked: getRoundBoost('extra-life') });
    expect(second).toContain('Add a second boost?');
    expect(second.match(/▶ Watch ad/g)).toHaveLength(2);
    expect(second).toMatch(/data-offer="boost:extra-life" disabled class="fa-boost-card"/); // shown, not dimmed
    expect(second).toContain('✓ Yours');
    expect(second).toContain('boostOfferCountdown 4500ms');

    const busy = buildBoostOffer(ROUND_BOOSTS, { roundNumber: 3, busyId: 'power-shot', picked: getRoundBoost('extra-life') });
    expect(busy).toContain('Loading ad');
    expect(busy).toContain('✓ Yours');
    expect(busy).not.toContain('boostOfferCountdown');
    expect(busy.match(/ disabled/g)).toHaveLength(3);

    expect(buildBoostGrantedNote(getRoundBoost('extra-life'), 3)).toContain('Extra Life: on for round 3');
    expect(buildBoostGrantedNote([getRoundBoost('extra-life'), getRoundBoost('power-shot')], 3)).toContain('Extra Life + Power Shot: on for round 3');
    expect(buildBoostGrantedNote([], 3)).toBe('');
    expect(buildBoostChipInner(getRoundBoost('cloud-magnet'))).toContain('Cloud Magnet');
    const chip = buildBoostChipInner([getRoundBoost('cloud-magnet'), getRoundBoost('extra-life')]);
    expect(chip).toContain('Cloud Magnet');
    expect(chip).toContain('Extra Life');
    expect(buildBoostChipInner(null)).toBe('');
    expect(buildBoostChipInner([])).toBe('');
    expect(formatBoostStartMessage(getRoundBoost('extra-life'))).toBe('Extra Life: start with +1 life');
    expect(formatBoostStartMessage([getRoundBoost('extra-life')])).toBe('Extra Life: start with +1 life');
    expect(formatBoostStartMessage([getRoundBoost('power-shot'), getRoundBoost('extra-life')])).toBe('Boosts on: Power Shot + Extra Life');
    expect(formatBoostStartMessage([])).toBe('');
  });
});

describe('Extra Life', () => {
  it('starts the round with one more life, which a revive may refill', () => {
    const lives = new LivesSystem({ maxLives: 3 });
    lives.reset({ bonusLives: 1 });
    expect(lives.lives).toBe(4);
    expect(lives.roundMaxLives).toBe(4);
    lives.loseLife();
    lives.loseLife();
    expect(lives.grantLife(5)).toBe(4);
    lives.reset();
    expect(lives.lives).toBe(3);
    expect(lives.roundMaxLives).toBe(3);
  });
});

describe('Power Shot', () => {
  function hit(combat, owner) {
    const victim = {
      isDead: false, isInvulnerable: false, type: 'bot', teamId: 1, radius: 0.42,
      position: new THREE.Vector3(), velocity: new THREE.Vector3(),
    };
    combat.processLaserHit({
      owner, power: 1, distance: 6,
      endPoint: new THREE.Vector3(-0.3, 0, 0), direction: new THREE.Vector3(1, 0, 0),
      hitEntity: victim, sideSign: 1,
    }, [victim]);
    return victim.velocity.length();
  }

  it("pushes 1.5x harder with the player's own shots only", () => {
    const combat = new CombatSystem();
    const player = { type: 'player' };
    const ally = { type: 'bot', teamId: 0 };
    const normal = hit(combat, player);
    const allyNormal = hit(combat, ally);
    combat.setPlayerPushScale(1.5);
    expect(hit(combat, player)).toBeCloseTo(normal * 1.5, 5);
    expect(hit(combat, ally)).toBeCloseTo(allyNormal, 5);
    combat.setPlayerPushScale(1);
    expect(hit(combat, player)).toBeCloseTo(normal, 5);
  });
});

describe('Cloud Magnet', () => {
  const scene = { add() {}, remove() {} };

  function makeFairy(type, teamId, position) {
    const fairy = new Fairy(0xffffff);
    fairy.type = type;
    fairy.teamId = teamId;
    fairy.isDead = false;
    fairy.gameState = 'active';
    fairy.position.copy(position);
    return fairy;
  }

  it('reaches enemies the cloud would not pull otherwise', () => {
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    const reach = (shellScale, pullScale) => {
      // 2.5 m beyond the catch beside the head's side puff: past the normal pull shell (1.38).
      const enemy = makeFairy('bot', 1, new THREE.Vector3(6.6, 10, 0));
      expect(cloud.getCatchGap(enemy)).toBeGreaterThan(1.38 + 0.5);
      cloud._pullEntityTowardDanger(enemy, 1 / 60, 1, pullScale, shellScale);
      return enemy.velocity.x;
    };
    expect(reach(1, 1)).toBe(0);
    expect(reach(CLOUD_MAGNET.shellScale, CLOUD_MAGNET.pullScale)).toBeLessThan(-0.1);
  });

  it('applies only to the enemy team while it is on', () => {
    const cloud = new CloudMonster(scene);
    const pull = vi.spyOn(cloud, '_pullEntityTowardDanger');
    const player = makeFairy('player', 0, new THREE.Vector3(20, 10, 0));
    const ally = makeFairy('bot', 0, new THREE.Vector3(-20, 10, 0));
    const enemy = makeFairy('bot', 1, new THREE.Vector3(0, 10, 20));

    cloud.setEnemyMagnet(true);
    cloud.update(1 / 60, player, [ally, enemy]);
    const shellFor = (entity) => pull.mock.calls.filter((call) => call[0] === entity).map((call) => call[4] ?? 1);
    expect(shellFor(enemy)).toEqual([CLOUD_MAGNET.shellScale]);
    expect(shellFor(ally)).toEqual([1]);
    expect(shellFor(player)).toEqual([1]);

    pull.mockClear();
    cloud.setEnemyMagnet(false);
    cloud.update(1 / 60, player, [ally, enemy]);
    expect(shellFor(enemy)).toEqual([1]);
  });
});
