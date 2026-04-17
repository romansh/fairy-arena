import { describe, it, expect } from 'vitest';
import { ScoringSystem } from '../src/systems/ScoringSystem.js';

describe('ScoringSystem', () => {
  it('accumulates time-based score', () => {
    const scoring = new ScoringSystem();
    scoring.update(1.0); // 1 second
    scoring.update(1.0); // 2 seconds
    expect(scoring.score).toBe(2); // 1 pt/sec
  });

  it('awards points for hitting a bot', () => {
    const scoring = new ScoringSystem();
    const delta = scoring.onPlayerHitBot({ id: 1, teamId: 1 });
    expect(delta).toBe(3);
    expect(scoring.score).toBe(3);
  });

  it('subtracts points for hitting a friendly bot', () => {
    const scoring = new ScoringSystem();
    const delta = scoring.onPlayerHitBot({ id: 1, teamId: 0 });
    expect(delta).toBe(-5);
    expect(scoring.score).toBe(-5);
  });

  it('awards freeze-capture bonus only for frozen bots', () => {
    const scoring = new ScoringSystem();
    // Bot not frozen — no bonus
    const bonus1 = scoring.onBotCapturedByCloud(1);
    expect(bonus1).toBe(false);
    expect(scoring.score).toBe(0);
  });

  it('finishRound returns score and time', () => {
    const scoring = new ScoringSystem();
    scoring.update(5.0);
    scoring.onPlayerHitBot({ id: 1, teamId: 1 });
    const result = scoring.finishRound();
    expect(result.score).toBe(8); // 5 + 3
    expect(result.time).toBeCloseTo(5, 0);
  });

  it('reset clears score and time', () => {
    const scoring = new ScoringSystem();
    scoring.update(3.0);
    scoring.onPlayerHitBot({ id: 1, teamId: 1 });
    scoring.resetSession();
    expect(scoring.score).toBe(0);
    expect(scoring.roundTime).toBe(0);
  });

  it('keeps score when only resetting the round', () => {
    const scoring = new ScoringSystem();
    scoring.update(3.0);
    scoring.onPlayerHitBot({ id: 1, teamId: 1 });

    scoring.resetRound(true);

    expect(scoring.score).toBe(6);
    expect(scoring.roundTime).toBe(0);
  });

  it('returns the best stored score', () => {
    const scoring = new ScoringSystem();
    scoring.score = 25;
    scoring.finishRound();
    scoring.resetSession();
    scoring.score = 10;
    scoring.finishRound();

    expect(scoring.getBestScore()).toBe(25);
  });

  it('clears saved records without touching the current score', () => {
    const scoring = new ScoringSystem();
    scoring.score = 12;
    scoring.finishRound();
    scoring.score = 4;

    scoring.clearRecords();

    expect(scoring.records).toEqual([]);
    expect(scoring.score).toBe(4);
    expect(scoring.getBestScore()).toBe(0);
  });
});
