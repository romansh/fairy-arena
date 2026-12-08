// One take = one round started from the title screen and flown by the pilot (lib/take-page.js),
// captured frame by frame: every frame is exactly 1/60 s of game time after the previous one.
import { closeSync, openSync, writeSync } from 'node:fs';
import { sleep } from '../../covers/lib/cdp.mjs';
import { clockSource, initSource, takePageSource } from './page-init.mjs';

export const FPS = 60;

let installedScripts = [];

async function setInitScripts(browser, sources) {
  for (const identifier of installedScripts) {
    await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }).catch(() => {});
  }
  installedScripts = [];
  for (const source of sources) {
    const { identifier } = await browser.send('Page.addScriptToEvaluateOnNewDocument', { source });
    installedScripts.push(identifier);
  }
}

/** Removes the video init scripts again (before the browser is used for something else). */
export const clearInitScripts = (browser) => setInitScripts(browser, []);

async function click(browser, x, y) {
  for (const type of ['mousePressed', 'mouseReleased']) {
    await browser.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  }
}

async function loadOnce(browser, { url, seed, teamSize, timeoutMs }) {
  await setInitScripts(browser, [clockSource(), initSource({ seed, teamSize })]);
  await browser.send('Page.navigate', { url: 'about:blank' });
  await browser.send('Page.navigate', { url });

  // The clock freezes itself when the game loop starts (lib/page-init.mjs).
  const started = Date.now();
  for (;;) {
    const status = await browser.evaluate(`({ held: window.__vclock?.stepped === true && !!window.__game, hook: window.__gameHookError ?? null })`).catch(() => ({}));
    if (status.held) break;
    if (status.hook) throw new Error(`Could not hook the game object (${status.hook}): is ${url} a Vite dev server of this repository?`);
    if (Date.now() - started > timeoutMs) {
      throw new Error('The game did not finish loading (is the URL a Vite dev server of this repo, and does headless Chrome get a WebGL 2 context?)');
    }
    await sleep(100);
  }

  // The rest of the boot (fade of the loading screen) needs frames: give it some.
  let hidden = false;
  for (let i = 0; i < 900 && !hidden; i++) {
    hidden = await browser.evaluate(`(window.__vclock.step(${1000 / FPS}), document.getElementById('boot-screen')?.classList.contains('hidden') !== false)`);
    if (!hidden) await sleep(4);
  }
  if (!hidden) throw new Error('The loading screen did not go away');
  for (let i = 0; i < 45; i++) await browser.evaluate(`(window.__vclock.step(${1000 / FPS}), 0)`);

  await browser.evaluate(takePageSource());
  const missing = await browser.evaluate('window.__take.check()');
  if (missing.length) {
    throw new Error(`The game changed under the recorder. scripts/video/lib/take-page.js needs: ${missing.join(', ')}`);
  }
  return browser.evaluate('window.__take.state()');
}

/**
 * Loads the game at `round`, frozen on the title screen. The game derives the round from the
 * saved team size; if the first guess gives another round the page is loaded once more.
 */
export async function loadGame(browser, { url, seed, round, width, height, timeoutMs = 90000 }) {
  await browser.setViewport(width, height, 1);
  let teamSize = 3 + round; // round 1 = 4 fairies per team in the dev build
  let state = await loadOnce(browser, { url, seed, teamSize, timeoutMs });
  if (state.round !== round) {
    teamSize = state.teamSize + (round - state.round);
    state = await loadOnce(browser, { url, seed, teamSize, timeoutMs });
    if (state.round !== round) throw new Error(`The game starts at round ${state.round}, not at round ${round} (is the round within the game's round limit?)`);
  }
  const size = await browser.evaluate('[window.innerWidth, window.innerHeight, window.devicePixelRatio]');
  if (size[0] !== width || size[1] !== height || size[2] !== 1) throw new Error(`The page is ${size[0]}x${size[1]} @${size[2]}, expected ${width}x${height} @1`);
  await browser.evaluate('window.__take.prepare()');
  return state;
}

/**
 * Starts the round from the title screen and flies the hand-over (`warmupSec` of live play, not
 * recorded). Returns the page-side step function: one call = pilot input + one 1/60 s frame.
 */
export async function startRound(browser, { seed, width, height, warmupSec = 2.2 }) {
  // First click: the browser grants the pointer lock (and the game drops that click).
  await click(browser, width / 2, height / 2);
  let locked = false;
  for (let i = 0; i < 40 && !locked; i++) {
    await sleep(75);
    locked = await browser.evaluate('document.pointerLockElement != null');
  }
  if (!locked) throw new Error('The browser did not grant the pointer lock: without it the game shows its cursor-follow mode');
  // Second click: PLAY. From here on the seeded random sequence decides the round.
  await browser.evaluate(`window.__take.reseed(${Number(seed) | 0})`);
  await click(browser, width / 2, height / 2);

  const step = () => browser.evaluate('window.__take.step()');
  let liveFrames = 0;
  for (let i = 0; liveFrames < warmupSec * FPS; i++) {
    const frame = await step();
    liveFrames = frame.live ? liveFrames + 1 : 0;
    if (i > 20 * FPS) throw new Error(`The round did not start (start flow: ${frame.state}, paused: ${frame.paused})`);
  }
  return step;
}

/** What two runs of the same seed must agree on, frame by frame, to count as the same flight. */
const fingerprint = (frame) => JSON.stringify([frame.live, frame.clock, frame.score, frame.enemies, frame.allies, frame.flying, frame.gap, frame.ahead, frame.lives, frame.catches]);

/**
 * Starts the round and flies it, logging every frame and capturing the ones asked for.
 *
 * A seed gives the same flight every time (the clock is virtual and Math.random is seeded), so a
 * take can first be flown without capturing ("scouting", several times faster than real time)
 * and then flown again with only the chosen stretch captured. `expect` is the log of the first
 * flight: if the second one ever differs from it, the plan is dropped and everything from that
 * frame on is captured instead, so a window can still be picked from what is on disk.
 *
 * @param {object} options
 * @param {string|null} options.file       where the frames go, one JPEG after another (null: log only)
 * @param {number} options.captureFrom     first frame to capture
 * @param {number} options.captureFrames   how many (Infinity: to the end of the take)
 * @param {object[]|null} options.expect   log of an earlier flight of this seed
 * @param {number} options.maxSec          longest take, seconds of game time
 * @param {number} options.warmupSec       flown but never logged: the hand-over from the title screen
 * @param {number} options.quality         JPEG quality of the captured frames
 * @param {(frames: object[], capturedFrom: number, diverged: number|null) => boolean} [options.shouldStop]  asked once a second of game time
 * @param {(frames: object[]) => void} [options.onProgress]
 * @returns {Promise<{ frames, offsets, capturedFrom, diverged, ended, msPerFrame, errors }>}
 *          frames[i]: log record of frame i. Frame i (i >= capturedFrom) is bytes
 *          offsets[i - capturedFrom] .. offsets[i - capturedFrom + 1] of `file`.
 */
export async function recordTake(browser, {
  file = null, seed, width, height, maxSec = 75, warmupSec = 2.2, quality = 97,
  captureFrom = 0, captureFrames = Infinity, expect = null, shouldStop = null, onProgress = null,
}) {
  const step = await startRound(browser, { seed, width, height, warmupSec });
  const fd = file ? openSync(file, 'w') : null;
  const frames = [];
  const offsets = [0];
  let capturedFrom = captureFrom;
  let captureEnd = captureFrom + captureFrames;
  let diverged = null;
  let ended = 'length';
  const startedAt = Date.now();
  try {
    let stuck = 0;
    for (let i = 0; i < maxSec * FPS; i++) {
      const frame = await step();
      if (expect && diverged === null && (i >= expect.length || fingerprint(frame) !== fingerprint(expect[i]))) {
        diverged = i;
        if (i < captureFrom) capturedFrom = i;
        captureEnd = Infinity;
      }
      if (fd !== null && i >= capturedFrom && i < captureEnd) {
        const shot = await browser.send('Page.captureScreenshot', { format: 'jpeg', quality, optimizeForSpeed: true });
        const bytes = Buffer.from(shot.data, 'base64');
        writeSync(fd, bytes);
        offsets.push(offsets[offsets.length - 1] + bytes.length);
      }
      frames.push(frame);
      if (i + 1 >= captureEnd) { ended = 'window'; break; }
      // A paused game or a lost pointer lock does not recover by itself.
      stuck = frame.paused || !frame.locked ? stuck + 1 : 0;
      if (stuck > FPS) { ended = frame.paused ? 'paused' : 'pointer lock lost'; break; }
      if (frames.length % FPS === 0) {
        onProgress?.(frames);
        if (shouldStop?.(frames, capturedFrom, diverged)) { ended = 'found'; break; }
      }
    }
  } finally {
    if (fd !== null) closeSync(fd);
  }
  const errors = await browser.evaluate('window.__vclock.errors.slice(0, 5)').catch(() => []);
  return { frames, offsets, capturedFrom, diverged, ended, msPerFrame: (Date.now() - startedAt) / Math.max(1, frames.length), errors };
}
