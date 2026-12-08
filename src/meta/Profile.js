// The player's profile: the soft currency (Fairy Dust), best results, owned and selected fairy
// looks and a few counters. Pure state over a storage-like object (getItem / setItem): Game hands
// in platform.storage, which is the portal's data module on CrazyGames and localStorage elsewhere.
// Reading never throws and tolerates missing, corrupt, older and newer data.

export const PROFILE_STORAGE_KEY = 'fairy-arena-profile';
export const PROFILE_VERSION = 1;
export const DEFAULT_LOOK_ID = 'classic';

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/; // a local calendar day, see DailyGift.localDayKey
const MAX_STREAK = 100000;

const MAX_AMOUNT = 1e9;
const MAX_OWNED = 64;
const ID_PATTERN = /^[a-z0-9-]{1,32}$/;

function wholeNumber(value) {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) && number > 0 ? Math.min(number, MAX_AMOUNT) : 0;
}

function idList(value) {
  const list = [];
  if (!Array.isArray(value)) return list;
  for (const id of value) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || list.includes(id)) continue;
    list.push(id);
    if (list.length >= MAX_OWNED) break;
  }
  return list;
}

export function createDefaultProfile() {
  return {
    version: PROFILE_VERSION,
    balance: 0,
    earned: 0, // lifetime total, never decreases
    bestRound: 0,
    bestScore: 0,
    owned: [DEFAULT_LOOK_ID],
    selected: DEFAULT_LOOK_ID,
    roundsPlayed: 0,
    roundsWon: 0,
    dailyDay: '', // the day the daily gift was last taken ('' = never)
    dailyStreak: 0, // days in a row it was taken, up to dailyDay
  };
}

/**
 * Any value -> a valid profile. Unknown fields are dropped, bad ones fall back to the default,
 * the free look is always owned and the selection is always an owned look. Data written by a
 * newer version is read the same way (the fields it shares with this one survive).
 */
export function normalizeProfile(raw) {
  const profile = createDefaultProfile();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return profile;
  profile.balance = wholeNumber(raw.balance);
  profile.earned = Math.max(wholeNumber(raw.earned), profile.balance);
  profile.bestRound = wholeNumber(raw.bestRound);
  profile.bestScore = wholeNumber(raw.bestScore);
  profile.roundsWon = wholeNumber(raw.roundsWon);
  profile.roundsPlayed = Math.max(wholeNumber(raw.roundsPlayed), profile.roundsWon);
  const owned = idList(raw.owned);
  if (!owned.includes(DEFAULT_LOOK_ID)) owned.unshift(DEFAULT_LOOK_ID);
  profile.owned = owned;
  profile.selected = typeof raw.selected === 'string' && owned.includes(raw.selected) ? raw.selected : DEFAULT_LOOK_ID;
  if (typeof raw.dailyDay === 'string' && DAY_PATTERN.test(raw.dailyDay)) {
    profile.dailyDay = raw.dailyDay;
    profile.dailyStreak = Math.min(MAX_STREAK, wholeNumber(raw.dailyStreak));
  }
  return profile;
}

/** JSON text (or null) -> profile; corrupt text gives a fresh profile. */
export function parseProfile(text) {
  if (typeof text !== 'string' || text.length === 0) return createDefaultProfile();
  try {
    return normalizeProfile(JSON.parse(text));
  } catch {
    return createDefaultProfile();
  }
}

export function serializeProfile(profile) {
  return JSON.stringify({ ...normalizeProfile(profile), version: PROFILE_VERSION });
}

/**
 * Two copies of the same player's profile -> one that loses nothing: the larger of every
 * amount and counter, the union of owned looks, the later daily gift. `preferred` keeps its
 * selection.
 */
export function mergeProfiles(preferred, other) {
  const a = normalizeProfile(preferred);
  const b = normalizeProfile(other);
  const owned = [...a.owned];
  for (const id of b.owned) if (!owned.includes(id) && owned.length < MAX_OWNED) owned.push(id);
  // 'YYYY-MM-DD' compares as text; on the same day the longer streak wins.
  let daily = a.dailyDay >= b.dailyDay ? a : b;
  if (a.dailyDay === b.dailyDay) daily = a.dailyStreak >= b.dailyStreak ? a : b;
  return normalizeProfile({
    balance: Math.max(a.balance, b.balance),
    earned: Math.max(a.earned, b.earned),
    bestRound: Math.max(a.bestRound, b.bestRound),
    bestScore: Math.max(a.bestScore, b.bestScore),
    roundsPlayed: Math.max(a.roundsPlayed, b.roundsPlayed),
    roundsWon: Math.max(a.roundsWon, b.roundsWon),
    owned,
    selected: a.selected,
    dailyDay: daily.dailyDay,
    dailyStreak: daily.dailyStreak,
  });
}

function safeGet(storage, key) {
  try {
    const value = storage?.getItem?.(key);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

function safeSet(storage, key, value) {
  try {
    storage?.setItem?.(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads `key` from `store`. When the store has nothing but `legacy` (the page's localStorage)
 * still holds an older value, that value is copied into the store once and returned.
 */
export function readWithLegacyCopy(store, legacy, key) {
  const value = safeGet(store, key);
  if (value !== null || !legacy || legacy === store) return value;
  const old = safeGet(legacy, key);
  if (old !== null) safeSet(store, key, old);
  return old;
}

export class ProfileStore {
  /**
   * @param {{getItem: Function, setItem: Function}|null} storage  null keeps the profile in memory only
   * @param {object} [options]
   * @param {object} [options.legacyStorage] older store to copy the profile from when `storage` has none
   */
  constructor(storage = null, { key = PROFILE_STORAGE_KEY, legacyStorage = null } = {}) {
    this._storage = storage;
    this._legacy = legacyStorage;
    this._key = key;
    this._touched = false; // changed in this session
    this.data = this._read();
  }

  _read() {
    return parseProfile(readWithLegacyCopy(this._storage, this._legacy, this._key));
  }

  get balance() { return this.data.balance; }
  get selected() { return this.data.selected; }
  get bestRound() { return this.data.bestRound; }

  /** True once the player has finished a round or owns anything worth showing. */
  hasProgress() {
    const d = this.data;
    return d.roundsPlayed > 0 || d.balance > 0 || d.owned.length > 1;
  }

  owns(id) {
    return this.data.owned.includes(id);
  }

  save() {
    return safeSet(this._storage, this._key, serializeProfile(this.data));
  }

  /**
   * The store became authoritative later (the portal SDK finished starting after the profile was
   * read): take its copy when nothing changed this session, otherwise merge so neither side loses
   * anything. Writes the result back, which also moves a fallback-only profile into the store.
   */
  reconcile() {
    const stored = this._read();
    this.data = this._touched ? mergeProfiles(this.data, stored) : stored;
    this.save();
    return this.data;
  }

  _commit() {
    this._touched = true;
    this.save();
  }

  /** Adds currency; returns the amount actually added. */
  earn(amount) {
    const add = Math.min(wholeNumber(amount), MAX_AMOUNT - this.data.balance);
    if (add <= 0) return 0;
    this.data.balance += add;
    this.data.earned = Math.min(MAX_AMOUNT, this.data.earned + add);
    this._commit();
    return add;
  }

  /** Spends `amount` when the balance covers it; false (nothing changes) otherwise. */
  spend(amount) {
    const cost = wholeNumber(amount);
    if (cost > this.data.balance) return false;
    this.data.balance -= cost;
    this._commit();
    return true;
  }

  unlock(id) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || this.owns(id) || this.data.owned.length >= MAX_OWNED) return false;
    this.data.owned.push(id);
    this._commit();
    return true;
  }

  /** Spends `price`, unlocks and selects `id` in one write; false (nothing changes) when unaffordable or owned. */
  buy(id, price) {
    const cost = wholeNumber(price);
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || this.owns(id)) return false;
    if (cost > this.data.balance || this.data.owned.length >= MAX_OWNED) return false;
    this.data.balance -= cost;
    this.data.owned.push(id);
    this.data.selected = id;
    this._commit();
    return true;
  }

  select(id) {
    if (!this.owns(id)) return false;
    if (this.data.selected !== id) {
      this.data.selected = id;
      this._commit();
    }
    return true;
  }

  /**
   * One finished round (won or lost): counters, records and the reward, saved in one write.
   * `repeat`: the same round again after a revive (not counted as another round played).
   * `daily` ({ day, streak }): the daily gift is taken with this round (its Fairy Dust is part of
   * `reward`). Returns what changed, for the round-end screens.
   */
  recordRound({ won = false, roundNumber = 1, score = 0, reward = 0, repeat = false, daily = null } = {}) {
    const d = this.data;
    const round = Math.max(1, wholeNumber(roundNumber));
    const previousBestRound = d.bestRound;
    const previousBestScore = d.bestScore;
    if (!repeat || d.roundsPlayed === 0) d.roundsPlayed = Math.min(MAX_AMOUNT, d.roundsPlayed + 1);
    if (won) d.roundsWon = Math.min(d.roundsPlayed, d.roundsWon + 1);
    d.bestRound = Math.max(d.bestRound, round);
    d.bestScore = Math.max(d.bestScore, wholeNumber(score));
    if (daily && typeof daily.day === 'string' && DAY_PATTERN.test(daily.day)) {
      d.dailyDay = daily.day;
      d.dailyStreak = Math.min(MAX_STREAK, Math.max(1, wholeNumber(daily.streak)));
    }
    const added = Math.min(wholeNumber(reward), MAX_AMOUNT - d.balance);
    d.balance += added;
    d.earned = Math.min(MAX_AMOUNT, d.earned + added);
    this._commit();
    return {
      added,
      balance: d.balance,
      previousBestRound,
      newBestRound: round > previousBestRound,
      newBestScore: d.bestScore > previousBestScore,
    };
  }
}
