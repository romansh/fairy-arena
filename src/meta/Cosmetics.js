// Looks for the player's own fairy, bought with Fairy Dust on the title screen.
//
// A look only tints what the fairy already shows: the sparkle trail behind it (and the charge
// sparkles), the ring around its waist (the "back aura"), the star on its wand and its shots.
// Dress, wings and the big body glow keep the team colour, so the player's fairy still reads as
// the cyan team, and no look uses the enemy's orange / red hues. Applying a look only changes
// colours of materials and particle options the fairy already has: no draw calls, meshes or
// per-frame allocations are added (the merged fairy reads the stand-in materials every frame).

import { DEFAULT_LOOK_ID, normalizeProfile } from './Profile.js';

// Default emissive of the wand star (recolorFairyMesh sets the same value).
export const DEFAULT_STAR_EMISSIVE = 0xffcc55;
// Default colour of the sparkle trail (ParticleSystem's wingTrail preset): used for the swatch.
const CLASSIC_TRAIL_SWATCH = 0xffa9df;

// Pastel colours of the Prism look: pink to lime, nothing in the enemy's orange / red range.
const PRISM_COLORS = Object.freeze([0xff8fd8, 0xc79bff, 0x8fb8ff, 0x7fe8ff, 0x8dffc0, 0xf4ff9a]);

/**
 * `null` = the classic value (team colour / preset). Prices grow so the first look is one or two
 * rounds away and the whole set takes a few dozen rounds.
 */
export const FAIRY_LOOKS = Object.freeze([
  Object.freeze({ id: DEFAULT_LOOK_ID, name: 'Classic', price: 0, trail: null, ring: null, star: null, shot: null }),
  Object.freeze({ id: 'mint', name: 'Mint', price: 40, trail: 0x8dffc8, ring: 0x6dffb8, star: 0xb4ffd8, shot: 0x7dffc4 }),
  Object.freeze({ id: 'lilac', name: 'Lilac', price: 100, trail: 0xcfa8ff, ring: 0xb08cff, star: 0xe0c8ff, shot: 0xbc98ff }),
  Object.freeze({ id: 'starlight', name: 'Starlight', price: 180, trail: 0xfff6cc, ring: 0xfff1b8, star: 0xffffff, shot: 0xfff3c0 }),
  Object.freeze({ id: 'sapphire', name: 'Sapphire', price: 280, trail: 0x8cb8ff, ring: 0x5d96ff, star: 0xa8c8ff, shot: 0x6ea6ff }),
  Object.freeze({ id: 'rose', name: 'Rose', price: 420, trail: 0xff86cf, ring: 0xff66bd, star: 0xffa6dc, shot: 0xff7ccb }),
  Object.freeze({ id: 'prism', name: 'Prism', price: 650, trail: PRISM_COLORS[0], ring: 0xe8dcff, star: 0xffffff, shot: PRISM_COLORS[0], prism: PRISM_COLORS }),
]);

export function getLookDefinition(id, looks = FAIRY_LOOKS) {
  return looks.find((look) => look.id === id) ?? looks[0];
}

export function toCssHex(color) {
  return `#${(Math.max(0, Math.round(Number(color) || 0)) & 0xffffff).toString(16).padStart(6, '0')}`;
}

function toCssRgba(color, alpha) {
  const value = Math.max(0, Math.round(Number(color) || 0)) & 0xffffff;
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

const _runtimeLooks = new Map();

/**
 * The runtime form of a look, built once per id and reused: particle option objects for
 * ParticleSystem.emit (null = the preset colour), the knockback-trail palette for the HUD, and
 * the colours Game puts on the player's fairy. Prism looks cycle their colours in place.
 */
export function getFairyLook(id, looks = FAIRY_LOOKS) {
  const definition = getLookDefinition(id, looks);
  const cached = _runtimeLooks.get(definition);
  if (cached) return cached;
  const trail = definition.trail;
  const look = {
    id: definition.id,
    name: definition.name,
    ring: definition.ring,
    star: definition.star,
    shot: definition.shot,
    prism: definition.prism ?? null,
    trailEmit: trail == null ? null : { color: trail },
    sparkEmit: trail == null ? null : { color: trail },
    trailPalette: trail == null ? null : {
      startColor: '#ffffff',
      midColor: toCssHex(trail),
      endColor: toCssHex(definition.ring ?? trail),
      glow: toCssRgba(trail, 0.72),
    },
    _trailIndex: 0,
    _shotIndex: 0,
  };
  _runtimeLooks.set(definition, look);
  return look;
}

/**
 * Particle options for the next trail emission of the player; undefined = the preset look
 * (ParticleSystem.emit's own default).
 */
export function nextTrailEmit(look) {
  if (!look?.trailEmit) return undefined;
  if (look.prism) {
    look._trailIndex = (look._trailIndex + 1) % look.prism.length;
    look.trailEmit.color = look.prism[look._trailIndex];
    look.sparkEmit.color = look.trailEmit.color;
  }
  return look.trailEmit;
}

/** Colour of the player's next shot (null = the team colour). */
export function nextShotColor(look) {
  if (!look) return null;
  if (look.prism) {
    look._shotIndex = (look._shotIndex + 1) % look.prism.length;
    return look.prism[look._shotIndex];
  }
  return look.shot ?? null;
}

/**
 * Tints the waist ring and the wand star of a fairy mesh built by createFairyMesh (merged or
 * not). Classic restores the values recolorFairyMesh gives a fairy of `teamColor`.
 */
export function applyLookToFairyMesh(mesh, look, teamColor) {
  const data = mesh?.userData;
  if (!data) return false;
  const ring = look?.ring ?? teamColor;
  if (Number.isFinite(ring)) data.backAura?.material?.color?.setHex?.(ring);
  data.star?.material?.emissive?.setHex?.(look?.star ?? DEFAULT_STAR_EMISSIVE);
  return true;
}

/** The cheapest look the player does not own yet, and how much Fairy Dust is still missing. */
export function getNextLookProgress(profileData, looks = FAIRY_LOOKS) {
  const profile = normalizeProfile(profileData);
  let next = null;
  for (const look of looks) {
    if (profile.owned.includes(look.id)) continue;
    if (!next || look.price < next.price) next = look;
  }
  if (!next) return null;
  return { id: next.id, name: next.name, price: next.price, missing: Math.max(0, next.price - profile.balance) };
}

/**
 * What the title-screen strip shows. `visible` stays false for a brand-new player (clean title
 * screen) until a round was finished or anything is owned.
 */
export function buildLookStripModel(profileData, looks = FAIRY_LOOKS) {
  const profile = normalizeProfile(profileData);
  const visible = profile.roundsPlayed > 0 || profile.balance > 0 || profile.owned.length > 1;
  return {
    visible,
    balance: profile.balance,
    bestRound: profile.bestRound,
    items: looks.map((look) => {
      const owned = profile.owned.includes(look.id);
      let state = 'locked';
      if (profile.selected === look.id) state = 'selected';
      else if (owned) state = 'owned';
      else if (profile.balance >= look.price) state = 'affordable';
      return {
        id: look.id,
        name: look.name,
        price: look.price,
        trail: toCssHex(look.trail ?? CLASSIC_TRAIL_SWATCH),
        ring: look.ring == null ? null : toCssHex(look.ring),
        prism: look.prism ? look.prism.map(toCssHex) : null,
        state,
      };
    }),
  };
}

/**
 * One click on a look: select it when owned, buy and select it when affordable, otherwise
 * nothing changes. No confirmation step.
 * @returns {{ action: 'selected'|'bought'|'locked'|'none', id: string, price?: number, missing?: number, changed?: boolean }}
 */
export function pickFairyLook(profileStore, id, looks = FAIRY_LOOKS) {
  const look = looks.find((entry) => entry.id === id);
  if (!look || !profileStore) return { action: 'none', id };
  if (profileStore.owns(id)) {
    const changed = profileStore.selected !== id;
    profileStore.select(id);
    return { action: 'selected', id, changed };
  }
  if (!profileStore.buy(id, look.price)) {
    return { action: 'locked', id, price: look.price, missing: Math.max(0, look.price - profileStore.balance) };
  }
  return { action: 'bought', id, price: look.price, changed: true };
}
