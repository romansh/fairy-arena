import { describe, expect, it, vi } from 'vitest';
import {
  DAILY_GIFT,
  daysBetween,
  getDailyGiftAmount,
  getDailyGiftState,
  isDayKey,
  localDayKey,
} from '../src/meta/DailyGift.js';
import { ProfileStore, createDefaultProfile, mergeProfiles, normalizeProfile, parseProfile, serializeProfile } from '../src/meta/Profile.js';
import { META_EVENTS, MetaProgress } from '../src/meta/MetaProgress.js';
import { formatDailyGiftHint, formatDailyGiftStatus } from '../src/ui/roundReward.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: vi.fn((key) => (data.has(key) ? data.get(key) : null)),
    setItem: vi.fn((key, value) => { data.set(key, String(value)); }),
  };
}

describe('daily gift days', () => {
  it('uses the local calendar day', () => {
    expect(localDayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDayKey(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31');
    expect(isDayKey(localDayKey())).toBe(true);
    expect(isDayKey(localDayKey(new Date(NaN)))).toBe(true); // a broken date falls back to now
  });

  it('counts whole days between two days, across months, years and clock changes', () => {
    expect(daysBetween('2026-12-08', '2026-12-09')).toBe(1);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-12-09', '2026-12-08')).toBe(-1);
    expect(daysBetween('2026-12-08', 'tomorrow')).toBeNaN();
    expect(isDayKey('2026-13-01')).toBe(false);
    expect(isDayKey('2026-1-5')).toBe(false);
  });
});

describe('daily gift amounts', () => {
  it('grow by a step every day in a row up to day 7', () => {
    expect([1, 2, 3, 7, 8, 30].map((day) => getDailyGiftAmount(day))).toEqual([20, 30, 40, 80, 80, 80]);
    expect(getDailyGiftAmount(0)).toBe(DAILY_GIFT.base);
    expect(getDailyGiftAmount('x')).toBe(DAILY_GIFT.base);
  });

  it('continue the streak the next day and start over after a missed day', () => {
    const today = '2026-12-08';
    expect(getDailyGiftState(createDefaultProfile(), today)).toEqual({ ready: true, streakDay: 1, amount: 20, tomorrowAmount: 30 });
    expect(getDailyGiftState({ dailyDay: '2026-12-07', dailyStreak: 3 }, today)).toEqual({ ready: true, streakDay: 4, amount: 50, tomorrowAmount: 60 });
    expect(getDailyGiftState({ dailyDay: '2026-12-08', dailyStreak: 3 }, today)).toEqual({ ready: false, streakDay: 3, amount: 40, tomorrowAmount: 50 });
    expect(getDailyGiftState({ dailyDay: '2026-12-06', dailyStreak: 6 }, today).streakDay).toBe(1);
    expect(getDailyGiftState({ dailyDay: '2026-12-10', dailyStreak: 6 }, today).streakDay).toBe(1); // clock set back
    expect(getDailyGiftState({ dailyDay: 'junk', dailyStreak: 6 }, today).streakDay).toBe(1);
  });

  it('read as short lines', () => {
    expect(formatDailyGiftStatus({ ready: true, streakDay: 1, amount: 20 })).toBe('Daily gift: +20 after a round');
    expect(formatDailyGiftStatus({ ready: true, streakDay: 3, amount: 40 })).toBe('Daily gift: +40 after a round · day 3');
    expect(formatDailyGiftStatus({ ready: false, streakDay: 3, tomorrowAmount: 50 })).toBe("Tomorrow's gift: +50");
    expect(formatDailyGiftStatus(null)).toBe('');
    expect(formatDailyGiftHint({ streak: 1, amount: 20 })).toBe('daily gift +20 included');
    expect(formatDailyGiftHint({ streak: 4, amount: 50 })).toBe('daily gift +50 included · day 4');
    expect(formatDailyGiftHint({ streak: 4, amount: 0 })).toBe('');
  });
});

describe('the profile keeps the daily gift', () => {
  it('loads valid days and drops broken ones', () => {
    expect(normalizeProfile({ dailyDay: '2026-12-08', dailyStreak: 4 })).toMatchObject({ dailyDay: '2026-12-08', dailyStreak: 4 });
    expect(normalizeProfile({ dailyDay: '8.12.2026', dailyStreak: 4 })).toMatchObject({ dailyDay: '', dailyStreak: 0 });
    expect(normalizeProfile({ dailyDay: '2026-12-08', dailyStreak: -3 })).toMatchObject({ dailyStreak: 0 });
    expect(normalizeProfile({ balance: 10 })).toMatchObject({ dailyDay: '', dailyStreak: 0 }); // old saves
    const text = serializeProfile(normalizeProfile({ dailyDay: '2026-12-08', dailyStreak: 2 }));
    expect(parseProfile(text)).toMatchObject({ dailyDay: '2026-12-08', dailyStreak: 2 });
  });

  it('merges to the later gift, on the same day to the longer streak', () => {
    const older = { dailyDay: '2026-12-07', dailyStreak: 9 };
    const newer = { dailyDay: '2026-12-08', dailyStreak: 1 };
    expect(mergeProfiles(older, newer)).toMatchObject({ dailyDay: '2026-12-08', dailyStreak: 1 });
    expect(mergeProfiles(newer, older)).toMatchObject({ dailyDay: '2026-12-08', dailyStreak: 1 });
    expect(mergeProfiles({ dailyDay: '2026-12-08', dailyStreak: 2 }, { dailyDay: '2026-12-08', dailyStreak: 5 })).toMatchObject({ dailyStreak: 5 });
    expect(mergeProfiles({}, newer)).toMatchObject({ dailyDay: '2026-12-08', dailyStreak: 1 });
  });

  it('records the gift with the round in the same write', () => {
    const storage = memoryStorage();
    const store = new ProfileStore(storage);
    storage.setItem.mockClear();
    const result = store.recordRound({ won: true, roundNumber: 1, reward: 62, daily: { day: '2026-12-08', streak: 1 } });
    expect(result.added).toBe(62);
    expect(store.data).toMatchObject({ dailyDay: '2026-12-08', dailyStreak: 1, balance: 62 });
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    store.recordRound({ roundNumber: 1, reward: 5, daily: { day: 'nope', streak: 9 } });
    expect(store.data).toMatchObject({ dailyDay: '2026-12-08', dailyStreak: 1 });
  });
});

describe('MetaProgress daily gift', () => {
  function create(initialDay = '2026-12-08') {
    const clock = { day: initialDay };
    const analytics = { track: vi.fn() };
    const storage = memoryStorage();
    const meta = new MetaProgress({ storage, analytics, today: () => clock.day });
    return { meta, analytics, clock, storage };
  }
  const lossStats = { pushes: 25, survivedSec: 60 }; // a 12 Fairy Dust round
  const winStats = { pushes: 60, scoops: 2, survivedSec: 120 }; // a 42 Fairy Dust round

  it('comes with the first round of the day, won or lost, and only once', () => {
    const { meta, analytics } = create();
    expect(meta.stripModel().daily).toBe('Daily gift: +20 after a round');
    meta.beginRound();
    const first = meta.settleRound({ won: false, roundNumber: 1, stats: lossStats });
    expect(first.amount).toBe(12 + 20);
    expect(first.daily).toEqual({ streak: 1, amount: 20 });
    expect(meta.rewardView()).toEqual({ amount: 32, hint: 'daily gift +20 included' });
    expect(analytics.track).toHaveBeenCalledWith(META_EVENTS.DAILY_GIFT, { streak: 1, amount: 20 });
    expect(meta.stripModel().daily).toBe("Tomorrow's gift: +30");

    meta.beginRound();
    const second = meta.settleRound({ won: false, roundNumber: 1, stats: lossStats });
    expect(second.amount).toBe(12);
    expect(second.daily).toBe(null);
    expect(meta.rewardView().hint).not.toContain('daily');
    expect(meta.profile.balance).toBe(32 + 12);
    expect(analytics.track.mock.calls.filter(([name]) => name === META_EVENTS.DAILY_GIFT)).toHaveLength(1);
  });

  it('is not taken twice by a round revived after a loss', () => {
    const { meta } = create();
    meta.beginRound();
    meta.settleRound({ won: false, roundNumber: 1, stats: lossStats });
    meta.resumeRound();
    const win = meta.settleRound({ won: true, roundNumber: 1, stats: winStats });
    expect(win.amount).toBe(42 + 20);
    expect(win.daily).toEqual({ streak: 1, amount: 20 });
    expect(meta.profile.balance).toBe(62);
    expect(meta.rewardView().hint).toBe('daily gift +20 included');
  });

  it('grows the next day and starts over after a missed day', () => {
    const { meta, clock } = create();
    meta.beginRound();
    meta.settleRound({ roundNumber: 1, stats: lossStats });
    clock.day = '2026-12-09';
    expect(meta.stripModel().daily).toBe('Daily gift: +30 after a round · day 2');
    meta.beginRound();
    expect(meta.settleRound({ roundNumber: 1, stats: lossStats }).daily).toEqual({ streak: 2, amount: 30 });
    expect(meta.rewardView().hint).toBe('daily gift +30 included · day 2');
    clock.day = '2026-12-11';
    meta.beginRound();
    expect(meta.settleRound({ roundNumber: 1, stats: lossStats }).daily).toEqual({ streak: 1, amount: 20 });
    expect(meta.profile.data).toMatchObject({ dailyDay: '2026-12-11', dailyStreak: 1 });
  });

  it('keeps its day in the saved profile', () => {
    const { meta, storage } = create();
    meta.beginRound();
    meta.settleRound({ roundNumber: 1, stats: lossStats });
    const reloaded = new MetaProgress({ storage, today: () => '2026-12-08' });
    expect(reloaded.dailyGiftState()).toMatchObject({ ready: false, tomorrowAmount: 30 });
  });

  it('is off without a day', () => {
    const { meta, clock } = create(null);
    expect(meta.stripModel().daily).toBe('');
    meta.beginRound();
    expect(meta.settleRound({ roundNumber: 1, stats: lossStats }).daily).toBe(null);
    clock.day = 'garbage';
    expect(meta.dailyGiftState()).toBe(null);
  });
});
