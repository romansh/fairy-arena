import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LOOK_ID,
  PROFILE_STORAGE_KEY,
  PROFILE_VERSION,
  ProfileStore,
  createDefaultProfile,
  mergeProfiles,
  normalizeProfile,
  parseProfile,
  readWithLegacyCopy,
  serializeProfile,
} from '../src/meta/Profile.js';
import { ROUND_REWARD, computeRoundReward, getRoundRewardMultiplier } from '../src/meta/Rewards.js';
import {
  DEFAULT_STAR_EMISSIVE,
  FAIRY_LOOKS,
  applyLookToFairyMesh,
  buildLookStripModel,
  getFairyLook,
  getNextLookProgress,
  nextShotColor,
  nextTrailEmit,
  pickFairyLook,
} from '../src/meta/Cosmetics.js';
import { META_EVENTS, MetaProgress } from '../src/meta/MetaProgress.js';
import { getEndlessAdvanceCopy, parseRoundProgress, serializeRoundProgress } from '../src/meta/RoundProgress.js';
import { buildRoundRewardLine, formatRewardHint, formatRewardText } from '../src/ui/roundReward.js';
import { buildLossScreen } from '../src/ui/lossScreen.js';
import {
  ENDLESS_MAX_STEP,
  MAX_CLOUD_AGGRESSION,
  MAX_CLOUD_CAPTURE_DIAMETER,
  MAX_CLOUD_SPEED_PERCENT,
  computeCloudDifficulty,
  getEndlessStep,
  getRoundBotSpeedMultiplier,
} from '../src/core/Difficulty.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: vi.fn((key) => (data.has(key) ? data.get(key) : null)),
    setItem: vi.fn((key, value) => { data.set(key, String(value)); }),
  };
}

function hue(color) {
  const r = ((color >> 16) & 255) / 255;
  const g = ((color >> 8) & 255) / 255;
  const b = (color & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return null; // grey / white
  let h;
  if (max === r) h = ((g - b) / (max - min)) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  return (h * 60 + 360) % 360;
}

function saturation(color) {
  const channels = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
  const max = Math.max(...channels);
  return max === 0 ? 0 : (max - Math.min(...channels)) / max;
}

describe('profile data', () => {
  it('reads missing, corrupt and non-object data as a fresh profile', () => {
    expect(parseProfile(null)).toEqual(createDefaultProfile());
    expect(parseProfile('')).toEqual(createDefaultProfile());
    expect(parseProfile('{not json')).toEqual(createDefaultProfile());
    expect(parseProfile('[1,2]')).toEqual(createDefaultProfile());
    expect(parseProfile('42')).toEqual(createDefaultProfile());
  });

  it('cleans bad values and keeps the free look owned and the selection valid', () => {
    const profile = normalizeProfile({
      balance: -5,
      earned: 'lots',
      bestRound: 7.9,
      owned: ['mint', 'mint', 42, 'BAD ID', 'lilac'],
      selected: 'rose',
      roundsPlayed: 2,
      roundsWon: 5,
    });
    expect(profile.balance).toBe(0);
    expect(profile.earned).toBe(0);
    expect(profile.bestRound).toBe(7);
    expect(profile.owned).toEqual([DEFAULT_LOOK_ID, 'mint', 'lilac']);
    expect(profile.selected).toBe(DEFAULT_LOOK_ID); // rose is not owned
    expect(profile.roundsPlayed).toBe(5); // never fewer played than won
  });

  it('keeps the shared fields of data written by a newer version', () => {
    const text = JSON.stringify({ version: 9, balance: 120, owned: ['classic', 'mint'], selected: 'mint', hats: ['crown'] });
    const profile = parseProfile(text);
    expect(profile).toMatchObject({ version: PROFILE_VERSION, balance: 120, earned: 120, owned: ['classic', 'mint'], selected: 'mint' });
    expect(profile.hats).toBeUndefined();
    expect(JSON.parse(serializeProfile(profile)).version).toBe(PROFILE_VERSION);
  });

  it('merges two copies without losing anything and keeps the preferred selection', () => {
    const merged = mergeProfiles(
      { balance: 10, earned: 200, bestRound: 3, owned: ['classic', 'mint'], selected: 'mint', roundsPlayed: 9 },
      { balance: 80, earned: 90, bestRound: 6, owned: ['classic', 'lilac'], selected: 'lilac', roundsPlayed: 4 },
    );
    expect(merged).toMatchObject({ balance: 80, earned: 200, bestRound: 6, roundsPlayed: 9, selected: 'mint' });
    expect(merged.owned).toEqual(['classic', 'mint', 'lilac']);
  });

  it('copies an older value from the legacy store once', () => {
    const store = memoryStorage();
    const legacy = memoryStorage({ k: 'old' });
    expect(readWithLegacyCopy(store, legacy, 'k')).toBe('old');
    expect(store.data.get('k')).toBe('old');
    legacy.data.set('k', 'newer-legacy');
    expect(readWithLegacyCopy(store, legacy, 'k')).toBe('old'); // the store wins once it has a value
    expect(readWithLegacyCopy(memoryStorage(), memoryStorage(), 'k')).toBeNull();
  });

  it('survives a storage that throws', () => {
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
    const store = new ProfileStore(broken);
    expect(store.data).toEqual(createDefaultProfile());
    expect(store.earn(5)).toBe(5);
    expect(store.save()).toBe(false);
  });
});

describe('ProfileStore', () => {
  it('earns, spends and buys with one write each and persists under the profile key', () => {
    const storage = memoryStorage();
    const store = new ProfileStore(storage);
    expect(store.hasProgress()).toBe(false);
    expect(store.earn(50)).toBe(50);
    expect(store.earn(-3)).toBe(0);
    expect(store.buy('mint', 60)).toBe(false); // not enough
    storage.setItem.mockClear();
    expect(store.buy('mint', 40)).toBe(true);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(store.buy('mint', 40)).toBe(false); // owned already
    expect(store.data).toMatchObject({ balance: 10, earned: 50, owned: ['classic', 'mint'], selected: 'mint' });
    expect(store.spend(11)).toBe(false);
    expect(store.select('lilac')).toBe(false);
    expect(store.select('classic')).toBe(true);

    const reloaded = new ProfileStore(storage);
    expect(reloaded.data).toMatchObject({ balance: 10, owned: ['classic', 'mint'], selected: 'classic' });
    expect(JSON.parse(storage.data.get(PROFILE_STORAGE_KEY)).version).toBe(PROFILE_VERSION);
  });

  it('records a round: counters, best round, best score and the reward', () => {
    const store = new ProfileStore(memoryStorage());
    const first = store.recordRound({ won: true, roundNumber: 3, score: 40, reward: 25 });
    expect(first).toEqual({ added: 25, balance: 25, previousBestRound: 0, newBestRound: true, newBestScore: true });
    const second = store.recordRound({ won: false, roundNumber: 2, score: 10, reward: 6 });
    expect(second).toMatchObject({ added: 6, balance: 31, previousBestRound: 3, newBestRound: false, newBestScore: false });
    expect(store.data).toMatchObject({ roundsPlayed: 2, roundsWon: 1, bestRound: 3, bestScore: 40 });
  });

  it('reconciles with the store: takes it when untouched, merges after changes', () => {
    const storage = memoryStorage();
    const store = new ProfileStore(storage);
    storage.data.set(PROFILE_STORAGE_KEY, JSON.stringify({ balance: 70, owned: ['classic', 'lilac'], selected: 'lilac' }));
    expect(store.reconcile()).toMatchObject({ balance: 70, selected: 'lilac' });

    const touched = new ProfileStore(memoryStorage());
    touched.earn(90);
    touched._storage = memoryStorage({ [PROFILE_STORAGE_KEY]: JSON.stringify({ balance: 30, bestRound: 8 }) });
    expect(touched.reconcile()).toMatchObject({ balance: 90, bestRound: 8 });
    expect(JSON.parse(touched._storage.data.get(PROFILE_STORAGE_KEY))).toMatchObject({ balance: 90, bestRound: 8 });
  });

  it('copies a localStorage profile into the platform store', () => {
    const legacy = memoryStorage({ [PROFILE_STORAGE_KEY]: JSON.stringify({ balance: 44 }) });
    const storage = memoryStorage();
    const store = new ProfileStore(storage, { legacyStorage: legacy });
    expect(store.balance).toBe(44);
    expect(JSON.parse(storage.data.get(PROFILE_STORAGE_KEY)).balance).toBe(44);
  });
});

describe('round reward', () => {
  it('matches the documented worked example', () => {
    const win = computeRoundReward({ won: true, roundNumber: 1, pushes: 60, scoops: 2, survivedSec: 120 });
    expect(win).toMatchObject({ total: 42, base: 5, pushes: 12, scoops: 6, time: 4, win: 15, multiplier: 1 });
    expect(computeRoundReward({ won: false, roundNumber: 1, pushes: 25, survivedSec: 60 }).total).toBe(12);
  });

  it('caps every part and the round multiplier', () => {
    const huge = computeRoundReward({ won: true, roundNumber: 99, pushes: 1e6, scoops: 1e6, survivedSec: 1e6 });
    expect(huge.pushes).toBe(ROUND_REWARD.maxPushDust);
    expect(huge.scoops).toBe(ROUND_REWARD.maxScoopDust);
    expect(huge.time).toBe(ROUND_REWARD.maxTimeDust);
    expect(huge.multiplier).toBe(ROUND_REWARD.maxMultiplier);
    expect(huge.total).toBe((5 + 20 + 30 + 6 + 15) * 2);
    expect(getRoundRewardMultiplier(1)).toBe(1);
    expect(getRoundRewardMultiplier(6)).toBeCloseTo(1.4);
  });

  it('always pays something, even for bad input', () => {
    expect(computeRoundReward({ pushes: NaN, scoops: -4, survivedSec: 'x', roundNumber: 'y' }).total).toBe(5);
    expect(computeRoundReward(undefined).total).toBeGreaterThanOrEqual(1);
  });
});

describe('fairy looks', () => {
  it('has 5 to 7 looks with a free classic one and rising prices', () => {
    expect(FAIRY_LOOKS.length).toBeGreaterThanOrEqual(5);
    expect(FAIRY_LOOKS.length).toBeLessThanOrEqual(7);
    expect(FAIRY_LOOKS[0]).toMatchObject({ id: DEFAULT_LOOK_ID, price: 0 });
    for (let index = 1; index < FAIRY_LOOKS.length; index++) {
      expect(FAIRY_LOOKS[index].price).toBeGreaterThan(FAIRY_LOOKS[index - 1].price);
    }
  });

  it('never uses the enemy team orange / red hues', () => {
    for (const look of FAIRY_LOOKS) {
      const colors = [look.trail, look.ring, look.star, look.shot, ...(look.prism ?? [])].filter((c) => c != null);
      for (const color of colors) {
        const h = hue(color);
        if (h === null || saturation(color) < 0.3) continue; // white / cream reads as neither team
        expect(h > 45 && h < 345, `${look.id} ${color.toString(16)} hue ${h}`).toBe(true);
      }
    }
  });

  it('hides the strip for a brand-new player and shows states once there is progress', () => {
    expect(buildLookStripModel(createDefaultProfile()).visible).toBe(false);
    const model = buildLookStripModel({ balance: 120, owned: ['classic', 'mint'], selected: 'mint', roundsPlayed: 3, bestRound: 4 });
    expect(model).toMatchObject({ visible: true, balance: 120, bestRound: 4 });
    const states = Object.fromEntries(model.items.map((item) => [item.id, item.state]));
    expect(states).toMatchObject({ classic: 'owned', mint: 'selected', lilac: 'affordable', starlight: 'locked' });
    expect(model.items.find((item) => item.id === 'prism').prism.length).toBeGreaterThan(1);
  });

  it('tells how much is missing for the next look', () => {
    expect(getNextLookProgress({ balance: 15 })).toEqual({ id: 'mint', name: 'Mint', price: 40, missing: 25 });
    const all = FAIRY_LOOKS.map((look) => look.id);
    expect(getNextLookProgress({ owned: all })).toBeNull();
  });

  it('picks with one click: select owned, buy affordable, refuse locked', () => {
    const store = new ProfileStore(memoryStorage());
    store.earn(50);
    expect(pickFairyLook(store, 'lilac')).toEqual({ action: 'locked', id: 'lilac', price: 100, missing: 50 });
    expect(pickFairyLook(store, 'mint')).toEqual({ action: 'bought', id: 'mint', price: 40, changed: true });
    expect(store.data).toMatchObject({ balance: 10, selected: 'mint' });
    expect(pickFairyLook(store, 'classic')).toEqual({ action: 'selected', id: 'classic', changed: true });
    expect(pickFairyLook(store, 'classic')).toEqual({ action: 'selected', id: 'classic', changed: false });
    expect(pickFairyLook(store, 'nope')).toEqual({ action: 'none', id: 'nope' });
  });

  it('builds the runtime look once and reuses its particle options', () => {
    const mint = getFairyLook('mint');
    expect(getFairyLook('mint')).toBe(mint);
    expect(nextTrailEmit(mint)).toBe(mint.trailEmit);
    expect(mint.trailEmit.color).toBe(0x8dffc8);
    expect(nextShotColor(mint)).toBe(0x7dffc4);
    const classic = getFairyLook('classic');
    expect(nextTrailEmit(classic)).toBeUndefined();
    expect(nextShotColor(classic)).toBeNull();
    expect(getFairyLook('unknown')).toBe(classic);
  });

  it('cycles the prism colours in place', () => {
    const prism = getFairyLook('prism');
    const first = nextTrailEmit(prism);
    const firstColor = first.color;
    const second = nextTrailEmit(prism);
    expect(second).toBe(first);
    expect(second.color).not.toBe(firstColor);
    expect(prism.prism).toContain(nextShotColor(prism));
  });

  it('tints only the waist ring and the wand star, and restores the classic values', () => {
    const backAura = { material: { color: { setHex: vi.fn() } } };
    const star = { material: { emissive: { setHex: vi.fn() } } };
    const mesh = { userData: { backAura, star } };
    applyLookToFairyMesh(mesh, getFairyLook('rose'), 0x22ddff);
    expect(backAura.material.color.setHex).toHaveBeenLastCalledWith(0xff66bd);
    expect(star.material.emissive.setHex).toHaveBeenLastCalledWith(0xffa6dc);
    applyLookToFairyMesh(mesh, getFairyLook('classic'), 0x22ddff);
    expect(backAura.material.color.setHex).toHaveBeenLastCalledWith(0x22ddff);
    expect(star.material.emissive.setHex).toHaveBeenLastCalledWith(DEFAULT_STAR_EMISSIVE);
    expect(applyLookToFairyMesh(null, getFairyLook('rose'), 0)).toBe(false);
  });
});

describe('MetaProgress', () => {
  function create(initial = {}) {
    const analytics = { track: vi.fn() };
    const meta = new MetaProgress({ storage: memoryStorage(initial), analytics });
    return { meta, analytics };
  }

  it('pays once per round attempt and tracks it', () => {
    const { meta, analytics } = create();
    meta.beginRound();
    const stats = { pushes: 60, scoops: 2, survivedSec: 120 };
    const first = meta.settleRound({ won: true, roundNumber: 1, stats, score: 12 });
    expect(first.amount).toBe(42);
    expect(meta.settleRound({ won: true, roundNumber: 1, stats })).toBe(first);
    expect(meta.profile.balance).toBe(42);
    expect(analytics.track).toHaveBeenCalledTimes(1);
    expect(analytics.track).toHaveBeenCalledWith(META_EVENTS.ROUND_REWARD, { round: 1, won: true, amount: 42, balance: 42 });

    meta.beginRound();
    meta.settleRound({ won: false, roundNumber: 2, stats: {} });
    expect(meta.profile.balance).toBe(42 + Math.round(5 * 1.08));
  });

  it('doubles the last reward once and reports the bonus', () => {
    const { meta, analytics } = create();
    expect(meta.doubleLastReward()).toBe(0); // nothing to double yet
    meta.beginRound();
    meta.settleRound({ won: false, roundNumber: 1, stats: { pushes: 25, survivedSec: 60 } });
    expect(meta.doubleLastReward()).toBe(12);
    expect(meta.doubleLastReward()).toBe(0);
    expect(meta.profile.balance).toBe(24);
    expect(meta.getLastReward()).toEqual({ round: 1, won: false, amount: 12, bonus: 12, doubled: true, total: 24 });
    expect(meta.rewardView()).toMatchObject({ amount: 12, doubled: true });
    expect(analytics.track).toHaveBeenCalledWith(META_EVENTS.REWARD_DOUBLED, { round: 1, bonus: 12, balance: 24 });

    meta.beginRound();
    meta.settleRound({ won: false, roundNumber: 1, stats: {} });
    expect(meta.getLastReward().doubled).toBe(false); // the next round can be doubled again
  });

  it('after a revive, pays only the rest of the round and counts it once', () => {
    const { meta } = create();
    meta.beginRound();
    const loss = meta.settleRound({ won: false, roundNumber: 1, stats: { pushes: 25, survivedSec: 60 } });
    expect(loss.amount).toBe(12);
    meta.resumeRound(); // rewarded revive: the same round goes on
    const win = meta.settleRound({ won: true, roundNumber: 1, stats: { pushes: 60, scoops: 2, survivedSec: 120 } });
    expect(win.amount).toBe(42); // what the whole round is worth, not 12 + 42
    expect(meta.profile.balance).toBe(42);
    expect(meta.profile.data).toMatchObject({ roundsPlayed: 1, roundsWon: 1 });
    expect(meta.settleRound({ won: true, roundNumber: 1, stats: {} })).toBe(win);
  });

  it('celebrates a new best round only past round 1', () => {
    const { meta } = create();
    meta.beginRound();
    expect(meta.newBestRoundOf(meta.settleRound({ roundNumber: 1 }))).toBe(0);
    meta.beginRound();
    expect(meta.newBestRoundOf(meta.settleRound({ roundNumber: 3 }))).toBe(3);
    meta.beginRound();
    expect(meta.newBestRoundOf(meta.settleRound({ roundNumber: 2 }))).toBe(0);
  });

  it('tracks unlocks and selections in snake_case', () => {
    const { meta, analytics } = create({ [`fairy-arena-profile`]: JSON.stringify({ balance: 45 }) });
    meta.pickLook('mint');
    meta.pickLook('mint'); // already selected: no event
    meta.pickLook('classic');
    meta.noteEndlessRound(7);
    const names = analytics.track.mock.calls.map(([name]) => name);
    expect(names).toEqual(['cosmetic_unlock', 'cosmetic_select', 'cosmetic_select', 'endless_round']);
    expect(analytics.track).toHaveBeenCalledWith('cosmetic_unlock', { id: 'mint', price: 40, balance: 5 });
    expect(analytics.track).toHaveBeenCalledWith('endless_round', { round: 7 });
    expect(meta.look.id).toBe('classic');
  });
});

describe('round progress save', () => {
  const options = { initialTeamSize: 4, roundLimit: 5 };

  it('loads saves written before endless rounds existed', () => {
    const old = JSON.stringify({ currentTeamSize: 8, completedRounds: 4, roundLimit: 5, roundClearCounts: [1, 2, 1, 3] });
    expect(parseRoundProgress(old, options)).toEqual({ teamSize: 8, clearCounts: [1, 2, 1, 3, 0], endlessRounds: 0 });
  });

  it('falls back to round 1 and clamps bad values', () => {
    expect(parseRoundProgress('{bad', options)).toEqual({ teamSize: 4, clearCounts: [0, 0, 0, 0, 0], endlessRounds: 0 });
    expect(parseRoundProgress(JSON.stringify({ currentTeamSize: 99, endlessRounds: 3 }), options)).toMatchObject({ teamSize: 8, endlessRounds: 3 });
    // endless rounds only count at the team-size cap
    expect(parseRoundProgress(JSON.stringify({ currentTeamSize: 6, endlessRounds: 3 }), options).endlessRounds).toBe(0);
  });

  it('round-trips and keeps the old fields', () => {
    const text = serializeRoundProgress({ teamSize: 8, completedRounds: 5, roundLimit: 5, clearCounts: [1, 1, 1, 1, 1], endlessRounds: 2, roundNumber: 8 });
    expect(JSON.parse(text)).toEqual({ currentTeamSize: 8, completedRounds: 5, roundLimit: 5, roundClearCounts: [1, 1, 1, 1, 1], endlessRounds: 2, roundNumber: 8 });
    expect(parseRoundProgress(text, options)).toEqual({ teamSize: 8, clearCounts: [1, 1, 1, 1, 1], endlessRounds: 2 });
  });

  it('announces endless rounds, then speed steps, then the plateau', () => {
    expect(getEndlessAdvanceCopy(6, 5).line1).toBe('Endless rounds');
    expect(getEndlessAdvanceCopy(8, 5)).toEqual({ line1: 'Endless round', line2: 'Cloud speed increased', line3: '' });
    expect(getEndlessAdvanceCopy(5 + ENDLESS_MAX_STEP, 5).line2).toBe('Top speed');
  });
});

describe('endless difficulty', () => {
  const base = { roundLimit: 5, tuning: { cloudAggression: 0.75, cloudSpeedPercent: 50, cloudCaptureDiameter: 3.2 } };

  it('steps up after the last scripted round and plateaus', () => {
    expect(getEndlessStep(4, 5)).toBe(0);
    expect(getEndlessStep(5, 5)).toBe(1);
    expect(getEndlessStep(50, 5)).toBe(ENDLESS_MAX_STEP);
    expect(getRoundBotSpeedMultiplier(0, 5)).toBe(1);
    expect(getRoundBotSpeedMultiplier(4, 5)).toBeCloseTo(1.4);
    expect(getRoundBotSpeedMultiplier(5, 5)).toBeCloseTo(1.42);
    expect(getRoundBotSpeedMultiplier(99, 5)).toBeCloseTo(1.4 + ENDLESS_MAX_STEP * 0.02);
  });

  it('makes the cloud a little harder each endless round, within the caps', () => {
    const last = computeCloudDifficulty({ ...base, roundIndex: 4 });
    const endless = computeCloudDifficulty({ ...base, roundIndex: 6 });
    const far = computeCloudDifficulty({ ...base, roundIndex: 40 });
    expect(last.endlessStep).toBe(0);
    expect(endless.endlessStep).toBe(2);
    expect(endless.cloudSpeedPercent).toBeGreaterThan(last.cloudSpeedPercent);
    expect(endless.cloudCaptureDiameter).toBeGreaterThan(last.cloudCaptureDiameter);
    expect(endless.cloudAggression).toBeGreaterThan(last.cloudAggression);
    expect(far.cloudSpeedPercent).toBeLessThanOrEqual(MAX_CLOUD_SPEED_PERCENT);
    expect(far.cloudCaptureDiameter).toBeLessThanOrEqual(MAX_CLOUD_CAPTURE_DIAMETER);
    expect(far.cloudAggression).toBeLessThanOrEqual(MAX_CLOUD_AGGRESSION);
    expect({ ...far, roundIndex: 0 }).toEqual({ ...computeCloudDifficulty({ ...base, roundIndex: 41 }), roundIndex: 0 }); // plateau
  });

  it('never lowers values that are already tuned above a cap', () => {
    const tuned = { ...base, tuning: { cloudAggression: 0.75, cloudSpeedPercent: 120, cloudCaptureDiameter: 5 } };
    const last = computeCloudDifficulty({ ...tuned, roundIndex: 4 });
    const endless = computeCloudDifficulty({ ...tuned, roundIndex: 8 });
    expect(endless.cloudSpeedPercent).toBe(last.cloudSpeedPercent);
    expect(endless.cloudCaptureDiameter).toBe(last.cloudCaptureDiameter);
  });
});

describe('reward lines', () => {
  it('formats the reward, the doubled reward and the hint', () => {
    expect(formatRewardText({ amount: 42 })).toBe('+42 Fairy Dust');
    expect(formatRewardText({ amount: 42, doubled: true })).toBe('+84 Fairy Dust (x2)');
    expect(formatRewardHint({ missing: 14 })).toBe('14 more for a new look');
    expect(formatRewardHint({ missing: 0 })).toBe('New look ready on the title screen');
    expect(formatRewardHint(null)).toBe('');
    expect(buildRoundRewardLine({ amount: 7, hint: '' })).toContain('data-role="round-reward"');
  });

  it('adds the reward and the new best round to the loss screen', () => {
    const plain = buildLossScreen({ stats: {} });
    expect(plain.subtitle).not.toContain('Fairy Dust');
    const { subtitle } = buildLossScreen({ stats: {}, reward: { amount: 9, hint: '31 more for a new look' }, newBestRound: 4 });
    expect(subtitle).toContain('+9 Fairy Dust');
    expect(subtitle).toContain('New best: Round 4!');
    expect(subtitle.indexOf('New best')).toBeLessThan(subtitle.indexOf('Fairy Dust'));
  });
});
