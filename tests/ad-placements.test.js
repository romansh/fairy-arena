import { describe, expect, it } from 'vitest';
import {
  AdPlacements,
  MIDGAME_PLACEMENTS,
  MIN_SESSION_GAMEPLAY_SEC,
  REVIVE_OFFER_COUNTDOWN_SEC,
} from '../src/systems/AdPlacements.js';

/** A session that played `sec` seconds, then finished a round (kind) and is now in the break. */
function breakAfter({ sec = 60, kind = 'win', options } = {}) {
  const placements = new AdPlacements(options);
  placements.noteRoundStarted();
  placements.addGameplayTime(sec);
  placements.noteRoundEnded(kind);
  return placements;
}

const ads = { adsAvailable: true };

describe('midgame ad policy', () => {
  it('allows the break after a win once the session has 45 s of play, with the win placement', () => {
    const placements = breakAfter({ sec: MIN_SESSION_GAMEPLAY_SEC, kind: 'win' });

    expect(placements.canRequestMidgame(ads)).toEqual({ allowed: true, placement: MIDGAME_PLACEMENTS.WIN });
  });

  it('allows the retry of a lost round, with the retry placement', () => {
    const placements = breakAfter({ sec: 80, kind: 'loss' });

    expect(placements.canRequestMidgame(ads)).toEqual({ allowed: true, placement: MIDGAME_PLACEMENTS.RETRY });
  });

  it('never asks while a round is in play (the player is in control)', () => {
    const placements = new AdPlacements();
    placements.noteRoundStarted();
    placements.addGameplayTime(500);

    expect(placements.canRequestMidgame(ads)).toEqual({ allowed: false, reason: 'not-in-break' });
    expect(new AdPlacements().canRequestMidgame(ads).reason).toBe('not-in-break');
  });

  it('waits for 45 s of actual gameplay: 44.9 s is too little', () => {
    const placements = breakAfter({ sec: 44.9 });
    expect(placements.canRequestMidgame(ads)).toEqual({ allowed: false, reason: 'too-little-gameplay' });

    placements.addGameplayTime(0.1);
    expect(placements.canRequestMidgame(ads).allowed).toBe(true);
  });

  it('adds up gameplay across rounds and ignores nonsense durations', () => {
    const placements = new AdPlacements();
    placements.addGameplayTime(20);
    placements.addGameplayTime(-5);
    placements.addGameplayTime(Number.NaN);
    placements.addGameplayTime('x');
    placements.addGameplayTime(Infinity * 0);
    placements.noteRoundEnded('loss');
    expect(placements.gameplaySec).toBe(20);
    expect(placements.canRequestMidgame(ads).reason).toBe('too-little-gameplay');

    placements.noteRoundStarted();
    placements.addGameplayTime(26);
    placements.noteRoundEnded('loss');
    expect(placements.canRequestMidgame(ads).allowed).toBe(true);
  });

  it('needs a finished round: play time alone is not enough', () => {
    const placements = new AdPlacements();
    placements.noteRoundStarted();
    placements.addGameplayTime(300);
    // a break without a finished round cannot exist, but a stray ask must still be refused
    placements._breakKind = 'win';

    expect(placements.canRequestMidgame(ads)).toEqual({ allowed: false, reason: 'first-round-unfinished' });
  });

  it('counts a lost round as a finished round', () => {
    const placements = breakAfter({ sec: 60, kind: 'loss' });
    expect(placements.roundsFinished).toBe(1);
  });

  it('is never allowed in a break where a rewarded ad was shown', () => {
    const placements = breakAfter({ sec: 60, kind: 'loss' });
    placements.noteRewardedShown();

    expect(placements.canRequestMidgame(ads)).toEqual({ allowed: false, reason: 'rewarded-this-break' });
  });

  it('is allowed again at the next break (the rewarded flag belongs to one break)', () => {
    const placements = breakAfter({ sec: 60, kind: 'loss' });
    placements.noteRewardedShown();
    placements.noteRoundStarted();
    placements.noteRoundEnded('win');

    expect(placements.canRequestMidgame(ads).allowed).toBe(true);
  });

  it('asks at most once per break', () => {
    const placements = breakAfter({ sec: 60 });
    expect(placements.canRequestMidgame(ads).allowed).toBe(true);

    placements.noteMidgameRequested();
    expect(placements.canRequestMidgame(ads)).toEqual({ allowed: false, reason: 'already-requested' });

    placements.noteRoundStarted();
    placements.noteRoundEnded('win');
    expect(placements.canRequestMidgame(ads).allowed).toBe(true);
  });

  it('asks at every eligible break: no second timer on top of the portal cooldown', () => {
    const placements = breakAfter({ sec: 60 });
    for (let round = 0; round < 5; round++) {
      expect(placements.canRequestMidgame(ads).allowed).toBe(true);
      placements.noteMidgameRequested();
      placements.noteRoundStarted();
      placements.addGameplayTime(3); // a very short round
      placements.noteRoundEnded(round % 2 ? 'win' : 'loss');
    }
  });

  it('asks for nothing without ads or with an adblock', () => {
    const placements = breakAfter({ sec: 60 });
    expect(placements.canRequestMidgame({ adsAvailable: false })).toEqual({ allowed: false, reason: 'ads-unavailable' });
    expect(placements.canRequestMidgame()).toEqual({ allowed: false, reason: 'ads-unavailable' }); // nothing is assumed

    placements.setAdblock(true);
    expect(placements.canRequestMidgame(ads)).toEqual({ allowed: false, reason: 'adblock' });
  });

  it('the break that ends a round continued with a rewarded revive has no midgame; the one after it has', () => {
    const placements = breakAfter({ sec: 60, kind: 'loss' });
    placements.noteRewardedShown(); // the revive ad
    placements.noteRoundResumed(); // the same round goes on
    placements.addGameplayTime(5);
    placements.noteRoundEnded('loss'); // caught again a moment later

    expect(placements.canRequestMidgame(ads)).toEqual({ allowed: false, reason: 'rewarded-this-round' });

    placements.noteRoundStarted(); // the retry
    placements.noteRoundEnded('win');
    expect(placements.canRequestMidgame(ads).allowed).toBe(true);
  });

  it('a revive resumes the same round: no break, the round does not count as finished', () => {
    const placements = breakAfter({ sec: 60, kind: 'loss' });
    expect(placements.roundsFinished).toBe(1);

    placements.noteRoundResumed();

    expect(placements.inBreak).toBe(false);
    expect(placements.roundsFinished).toBe(0);
    expect(placements.canRequestMidgame(ads).reason).toBe('not-in-break');
    placements.noteRoundResumed(); // idempotent
    expect(placements.roundsFinished).toBe(0);
  });

  it('a first-round loss that is revived does not unlock the midgame by itself', () => {
    const placements = breakAfter({ sec: 60, kind: 'loss' });
    placements.noteRoundResumed();
    placements.addGameplayTime(30);
    placements.noteRoundEnded('win'); // the round is really over now

    expect(placements.roundsFinished).toBe(1);
    expect(placements.canRequestMidgame(ads).allowed).toBe(true);
  });

  it('exposes the break kind', () => {
    const placements = new AdPlacements();
    expect(placements.breakKind).toBeNull();
    placements.noteRoundEnded('win');
    expect(placements.breakKind).toBe('win');
    placements.noteRoundStarted();
    expect(placements.breakKind).toBeNull();
  });

  it('takes a different gameplay threshold', () => {
    const placements = breakAfter({ sec: 10, options: { minGameplaySec: 5 } });
    expect(placements.canRequestMidgame(ads).allowed).toBe(true);
    expect(new AdPlacements({ minGameplaySec: 'bad' }).minGameplaySec).toBe(MIN_SESSION_GAMEPLAY_SEC);
  });
});

describe('rewarded revive policy', () => {
  it('is offered when ads are available and not blocked', () => {
    const placements = new AdPlacements();
    placements.setAdblock(false);

    expect(placements.canOfferRevive(ads)).toEqual({ allowed: true });
  });

  it('needs ads: no SDK / disabled environment means no offer', () => {
    const placements = new AdPlacements();
    placements.setAdblock(false);

    expect(placements.canOfferRevive({ adsAvailable: false })).toEqual({ allowed: false, reason: 'ads-unavailable' });
    expect(placements.canOfferRevive({})).toEqual({ allowed: false, reason: 'ads-unavailable' });
  });

  it('is not offered with an adblock, nor before the one-time adblock check came back', () => {
    const placements = new AdPlacements();
    expect(placements.adblock).toBeNull();
    expect(placements.canOfferRevive(ads)).toEqual({ allowed: false, reason: 'adblock-unknown' });

    placements.setAdblock(true);
    expect(placements.canOfferRevive(ads)).toEqual({ allowed: false, reason: 'adblock' });
  });

  it('treats a non-true adblock answer as "no adblock"', () => {
    const placements = new AdPlacements();
    placements.setAdblock(undefined);
    expect(placements.adblock).toBe(false);
    expect(placements.canOfferRevive(ads).allowed).toBe(true);
  });

  it('is offered at most once per round and again in the next round', () => {
    const placements = new AdPlacements();
    placements.setAdblock(false);
    placements.noteRoundStarted();

    expect(placements.canOfferRevive(ads).allowed).toBe(true);
    placements.noteReviveOffered();
    expect(placements.canOfferRevive(ads)).toEqual({ allowed: false, reason: 'already-offered' });

    placements.noteRoundEnded('loss');
    placements.noteRoundResumed(); // a revive does not start a new round
    expect(placements.canOfferRevive(ads).reason).toBe('already-offered');

    placements.noteRoundEnded('loss');
    placements.noteRoundStarted(); // the retry
    expect(placements.canOfferRevive(ads).allowed).toBe(true);
  });
});

describe('midgame after a revive offer', () => {
  it('is denied in the break of a round that offered the revive, watched or not, and allowed again after the retry', () => {
    const placements = new AdPlacements({ minGameplaySec: 0 });
    placements.setAdblock(false);
    placements.noteRoundEnded('win'); // one finished round
    placements.noteRoundStarted();

    placements.noteRoundEnded('loss');
    placements.noteReviveOffered(); // shown on the loss screen, declined
    expect(placements.canRequestMidgame(ads)).toEqual({ allowed: false, reason: 'revive-offered' });

    placements.noteRoundStarted(); // the retry
    placements.noteRoundEnded('loss'); // lost again: this time no offer (adblock answer, say)
    expect(placements.canRequestMidgame(ads)).toEqual({ allowed: true, placement: MIDGAME_PLACEMENTS.RETRY });
  });
});

describe('constants', () => {
  it('keeps the loss countdown with an offer longer than the plain one (2.5 s) but short', () => {
    expect(REVIVE_OFFER_COUNTDOWN_SEC).toBeGreaterThan(2.5);
    expect(REVIVE_OFFER_COUNTDOWN_SEC).toBeLessThanOrEqual(6);
    expect(MIN_SESSION_GAMEPLAY_SEC).toBe(45);
  });
});
