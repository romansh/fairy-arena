import { describe, it, expect } from 'vitest';
import { LivesSystem, RoundStats, formatLifeLostMessage } from '../src/systems/LivesSystem.js';
import {
  LOSS_TIPS,
  LOSS_COUNTDOWN_ROLE,
  buildLossScreen,
  formatDuration,
  formatLossCountdown,
  formatLossStats,
  getCountdownSeconds,
  getLossTitle,
  pickLossTip,
} from '../src/ui/lossScreen.js';
import { PLAYER_LIVES_PER_ROUND, PLAYER_RESPAWN_DELAY_SEC } from '../src/constants.js';

describe('LivesSystem', () => {
  it('starts with three lives and the default respawn delay', () => {
    expect(PLAYER_LIVES_PER_ROUND).toBe(3);
    const lives = new LivesSystem();
    expect(lives.lives).toBe(3);
    expect(lives.maxLives).toBe(3);
    expect(lives.respawnDelaySec).toBe(PLAYER_RESPAWN_DELAY_SEC);
    expect(lives.isRespawnPending()).toBe(false);
  });

  it('a lost life schedules a respawn; the last one loses the round without a respawn', () => {
    const lives = new LivesSystem({ maxLives: 3, respawnDelaySec: 1 });
    expect(lives.loseLife()).toEqual({ livesLeft: 2, roundLost: false });
    expect(lives.isRespawnPending()).toBe(true);
    lives.cancelRespawn();
    expect(lives.loseLife()).toEqual({ livesLeft: 1, roundLost: false });
    lives.cancelRespawn();
    expect(lives.loseLife()).toEqual({ livesLeft: 0, roundLost: true });
    expect(lives.isRespawnPending()).toBe(false);
    // never below zero
    expect(lives.loseLife()).toEqual({ livesLeft: 0, roundLost: true });
  });

  it('fires the respawn exactly once, after the delay has passed in game time', () => {
    const lives = new LivesSystem({ respawnDelaySec: 1 });
    lives.loseLife();
    expect(lives.update(0.4)).toBe(false);
    expect(lives.update(0.4)).toBe(false);
    expect(lives.update(0.25)).toBe(true);
    expect(lives.isRespawnPending()).toBe(false);
    expect(lives.update(1)).toBe(false);
  });

  it('does not advance on bad or negative dt (a paused frame never ticks)', () => {
    const lives = new LivesSystem({ respawnDelaySec: 1 });
    lives.loseLife();
    for (const dt of [NaN, -5, 0, undefined, Infinity]) expect(lives.update(dt)).toBe(false);
    expect(lives.isRespawnPending()).toBe(true);
    expect(lives.update(1)).toBe(true);
  });

  it('reset refills the lives and drops a pending respawn', () => {
    const lives = new LivesSystem();
    lives.loseLife();
    lives.loseLife();
    lives.reset();
    expect(lives.lives).toBe(3);
    expect(lives.isRespawnPending()).toBe(false);
    expect(lives.update(5)).toBe(false);
  });

  it('sanitises its options', () => {
    const lives = new LivesSystem({ maxLives: 0, respawnDelaySec: -2 });
    expect(lives.maxLives).toBe(1);
    expect(lives.respawnDelaySec).toBe(0);
    lives.maxLives = 2;
    lives.reset();
    lives.loseLife();
    expect(lives.update(0.0001)).toBe(true); // zero delay: back on the next frame
  });
});

describe('life-lost message', () => {
  it('says how many lives are left', () => {
    expect(formatLifeLostMessage(2)).toEqual({ title: 'Life lost', sub: '2 lives left' });
    expect(formatLifeLostMessage(1)).toEqual({ title: 'Life lost', sub: '1 life left' });
    expect(formatLifeLostMessage(NaN).sub).toBe('0 lives left');
  });
});

describe('RoundStats', () => {
  it('sums survival time, pushes and scoops, and resets', () => {
    const stats = new RoundStats();
    stats.addSurvivalTime(0.5);
    stats.addSurvivalTime(-1);
    stats.addSurvivalTime(NaN);
    stats.addSurvivalTime(41.7);
    stats.notePush();
    stats.notePush();
    stats.noteScoop();
    const snap = stats.snapshot();
    expect(snap.survivedSec).toBeCloseTo(42.2, 9);
    expect(snap.pushes).toBe(2);
    expect(snap.scoops).toBe(1);
    stats.reset();
    expect(stats.snapshot()).toEqual({ survivedSec: 0, pushes: 0, scoops: 0, bonusDust: 0 });
  });
});

describe('loss screen copy', () => {
  it('formats durations as m:ss', () => {
    expect(formatDuration(42.7)).toBe('0:42');
    expect(formatDuration(125)).toBe('2:05');
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(-3)).toBe('0:00');
    expect(formatDuration(NaN)).toBe('0:00');
  });

  it('builds the stats line', () => {
    expect(formatLossStats({ survivedSec: 42.4, pushes: 17, scoops: 2 })).toBe('Survived 0:42 · Pushed 17 · Scooped 2');
    expect(formatLossStats()).toBe('Survived 0:00 · Pushed 0 · Scooped 0');
  });

  it('counts down in whole seconds and never shows 0', () => {
    expect(getCountdownSeconds(2.5)).toBe(3);
    expect(getCountdownSeconds(2)).toBe(2);
    expect(getCountdownSeconds(1.01)).toBe(2);
    expect(getCountdownSeconds(0.2)).toBe(1);
    expect(getCountdownSeconds(0)).toBe(1);
    expect(formatLossCountdown(1.6)).toBe('Next try in 2 · Click or press Space');
    expect(formatLossCountdown(0.4, { touch: true })).toBe('Next try in 1 · Tap to play now');
  });

  it('names the cause', () => {
    expect(getLossTitle('cloud')).toBe('The cloud caught you');
    expect(getLossTitle('team')).toBe('Your team got scooped');
    expect(getLossTitle('unknown')).toBe('The cloud caught you');
  });

  it('picks a tip from the pool and does not repeat the previous one', () => {
    const texts = LOSS_TIPS.map((tip) => tip.text);
    for (let i = 0; i < 40; i++) {
      const previous = texts[i % texts.length];
      const tip = pickLossTip({ previous, random: () => (i * 0.137) % 1 });
      expect(texts).toContain(tip);
      expect(tip).not.toBe(previous);
    }
    expect(pickLossTip({ random: () => 0.9999 })).toBe(texts[texts.length - 1]);
    expect(pickLossTip({ random: () => NaN })).toBe(texts[0]);
  });

  it('leaves keyboard-only tips out on touch devices', () => {
    const keyboardTips = LOSS_TIPS.filter((tip) => tip.keyboard).map((tip) => tip.text);
    expect(keyboardTips.length).toBeGreaterThan(0);
    for (let i = 0; i < 20; i++) {
      expect(keyboardTips).not.toContain(pickLossTip({ touch: true, random: () => i / 20 }));
    }
  });

  it('builds title and markup with stats, tip and an addressable countdown line', () => {
    const { title, subtitle } = buildLossScreen({
      cause: 'cloud',
      stats: { survivedSec: 42, pushes: 17, scoops: 2 },
      tip: 'Push enemies toward the cloud to scoop them.',
      remainingSec: 2.5,
    });
    expect(title).toBe('The cloud caught you');
    expect(subtitle).toContain('Survived 0:42 · Pushed 17 · Scooped 2');
    expect(subtitle).toContain('Tip: Push enemies toward the cloud to scoop them.');
    expect(subtitle).toContain(`data-role="${LOSS_COUNTDOWN_ROLE}"`);
    expect(subtitle).toContain('Next try in 3');
    // stats, then tip, then countdown
    expect(subtitle.indexOf('Survived')).toBeLessThan(subtitle.indexOf('Tip:'));
    expect(subtitle.indexOf('Tip:')).toBeLessThan(subtitle.indexOf('Next try'));
  });

  it('escapes text it puts into the markup', () => {
    const { subtitle } = buildLossScreen({ tip: '<b>"x" & y</b>' });
    expect(subtitle).toContain('&lt;b&gt;&quot;x&quot; &amp; y&lt;/b&gt;');
    expect(subtitle).not.toContain('<b>');
  });
});
