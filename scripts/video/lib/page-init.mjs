// What runs in the page before any game code (Page.addScriptToEvaluateOnNewDocument), in this order:
//   1. lib/clock-page.js   the virtual clock
//   2. initSource()        seeded Math.random, the round to play, and a hook on the game object
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (name) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');

export const clockSource = () => read('./clock-page.js');
export const takePageSource = () => read('./take-page.js');

// The game's clock is frozen at this value the moment its loop starts, however long the page took
// to load: time stamps taken while loading are then "long ago" in every run alike.
export const HOLD_AT_MS = 60000;

/**
 * @param {object} options
 * @param {number} options.seed      seed of Math.random (arena layout, spawn points, bot decisions)
 * @param {number} options.teamSize  fairies per team: the game derives the round number from it
 */
export function initSource({ seed, teamSize }) {
  return `(() => {
    const generator = (seed) => {
      let s = seed | 0;
      return () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    // Two sequences. The game's frames (and, before the clock is held, the loading code) draw from
    // "play": that is what makes a seed give the same round again. Whatever runs between frames on
    // the wall clock (a sound being synthesised in an idle moment, a late network callback) draws
    // from "aside", so it cannot shift the round's sequence.
    let play = generator(${Number(seed) | 0});
    const aside = generator(${(Number(seed) | 0) ^ 0x5bd1e995});
    Math.random = () => (window.__vclock.stepped && !window.__vclock.stepping ? aside() : play());
    window.__reseed = (seed) => { play = generator(seed); };
    try {
      localStorage.setItem('fairy-arena-round-progress', JSON.stringify({ currentTeamSize: ${Number(teamSize) | 0} }));
    } catch { /* about:blank has no storage */ }
    if (!/^https?:$/.test(location.protocol)) return;
    // The dev server serves /src/core/Game.js as the same module instance the game imports.
    import('/src/core/Game.js').then((module) => {
      for (const name of ['start', 'startLoop']) {
        const original = module.Game.prototype[name];
        if (typeof original !== 'function') continue;
        module.Game.prototype[name] = function (...args) {
          window.__game = this;
          // From the very first frame the game runs on the stepped clock.
          window.__vclock.hold(${HOLD_AT_MS});
          return original.apply(this, args);
        };
      }
    }).catch((error) => { window.__gameHookError = String(error); });
  })();`;
}
