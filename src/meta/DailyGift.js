// The daily gift: the first round the player finishes on a calendar day (won or lost) pays extra
// Fairy Dust, more for every day in a row, so there is a reason to come back tomorrow (retention
// plan, 2026-12-08). The title screen says what today's gift is, or tomorrow's once it is taken.
//
// Days are the player's local calendar days ('YYYY-MM-DD'). Pure: the profile keeps the day the
// gift was last taken and the streak; MetaProgress claims the gift when it settles a round.

export const DAILY_GIFT = Object.freeze({ base: 20, perStreakDay: 10, maxStreakDays: 7 });

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86400000;

function pad(value) {
  return String(value).padStart(2, '0');
}

/** The local calendar day of `date` as 'YYYY-MM-DD'. */
export function localDayKey(date = new Date()) {
  const value = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

export function isDayKey(value) {
  if (typeof value !== 'string') return false;
  const match = DAY_PATTERN.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  const day = Number(match[3]);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

/** Whole calendar days from `fromKey` to `toKey` (negative when `toKey` is earlier), NaN for bad keys. */
export function daysBetween(fromKey, toKey) {
  if (!isDayKey(fromKey) || !isDayKey(toKey)) return NaN;
  const toUtc = (key) => {
    const [, y, m, d] = DAY_PATTERN.exec(key);
    return Date.UTC(Number(y), Number(m) - 1, Number(d));
  };
  return Math.round((toUtc(toKey) - toUtc(fromKey)) / MS_PER_DAY);
}

/** Fairy Dust of the gift on day `streakDay` of a streak (day 1, 2, ... ; flat from maxStreakDays on). */
export function getDailyGiftAmount(streakDay, gift = DAILY_GIFT) {
  const day = Math.min(gift.maxStreakDays, Math.max(1, Math.floor(Number(streakDay)) || 1));
  return gift.base + gift.perStreakDay * (day - 1);
}

/**
 * Where the player stands on `today`, from the profile's `dailyDay` / `dailyStreak`:
 *  - `ready`: today's gift is still to be taken, on streak day `streakDay`, worth `amount`;
 *  - otherwise it was taken today (`streakDay` is today's) and `tomorrowAmount` is the next one.
 */
export function getDailyGiftState(profile, today = localDayKey(), gift = DAILY_GIFT) {
  const lastDay = isDayKey(profile?.dailyDay) ? profile.dailyDay : '';
  const streak = Math.max(0, Math.floor(Number(profile?.dailyStreak)) || 0);
  const gap = lastDay ? daysBetween(lastDay, today) : NaN;
  if (gap === 0 && streak > 0) {
    return { ready: false, streakDay: streak, amount: getDailyGiftAmount(streak, gift), tomorrowAmount: getDailyGiftAmount(streak + 1, gift) };
  }
  // The day after the last gift continues the streak; a missed day (or a clock set back) starts over.
  const streakDay = gap === 1 ? streak + 1 : 1;
  return { ready: true, streakDay, amount: getDailyGiftAmount(streakDay, gift), tomorrowAmount: getDailyGiftAmount(streakDay + 1, gift) };
}
