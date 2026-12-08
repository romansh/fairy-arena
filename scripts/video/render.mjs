#!/usr/bin/env node
// Renders the two CrazyGames preview videos from real gameplay flown by a pilot script.
//
//   node scripts/video/render.mjs                     both videos
//   node scripts/video/render.mjs --only=portrait     one of them (landscape, portrait)
//   node scripts/video/render.mjs --dry-run           only look for the best stretch and report it
//
// Options:
//   --out=<dir>        where the videos go               (default marketing/crazygames/video)
//   --root=<dir>       serve the game from another checkout (default: this repository)
//   --url=<url>        use a Vite dev server that is already running instead of starting one
//   --cover=<id>       cover variant that opens the video (default B-hero)
//   --covers=<dir>     where the covers are              (default marketing/crazygames/covers)
//   --cover-landscape=<file>, --cover-portrait=<file>
//                      open that format's video with this image instead (any size of the right shape)
//   --round=<n>        round to play                     (default 3: six fairies per team)
//   --seed=<n>         first random seed                 (default 1)
//   --tries=<n>        seeds to try, <seed>, <seed>+1, ...: the best stretch of all wins (default 10)
//   --take=<sec>       longest flight per seed           (default 70)
//   --start=<sec>      with --seed: use the stretch that starts here instead of searching
//   --duration=<sec>   length of the video, 15..20       (default 18)
//   --hold=<sec>       how long the cover stands still   (default 0.45)
//   --fade=<sec>       cross-fade from the cover into the game (default 0.3)
//   --crf=<n>          H.264 quality, lower = better     (default 17)
//   --quality=<n>      JPEG quality of the captured frames, 95..100 (default 97)
//   --single-pass      capture the whole flight and choose afterwards (no second flight)
//   --work=<dir>       temporary files and the contact sheets (default <tmp>/fa-video)
//   --keep             keep the captured frames in the work folder
//   --port=<n>         port of the dev server started here (default 5192)
//   --cdp-port=<n>     Chrome debugging port             (default 9552)
//
// How it works: a Vite dev server serves the game, headless Chrome (with the GPU) loads it on a
// virtual clock (lib/clock-page.js), a pilot plays the round (lib/take-page.js), every frame is
// captured 1/60 s of game time apart and ffmpeg puts cover + gameplay together.
// See marketing/crazygames/video/README.md.

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { launch } from '../covers/lib/cdp.mjs';
import { coverFrame } from './lib/cover.mjs';
import { contactSheet, encodeVideo, frameAt, frameBrightness, probe } from './lib/encode.mjs';
import { bestWindow, isBetter, isGreat, isUsable, rateWindow } from './lib/select.mjs';
import { startDevServer } from './lib/server.mjs';
import { FPS, clearInitScripts, loadGame, recordTake } from './lib/take.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// What CrazyGames asks for (https://docs.crazygames.com/requirements/game-covers/): 1080p in 16:9
// and in 2:3, 15-20 s, at most 50 MB, no sound. The page gives no pixel size for 2:3.
const FORMATS = Object.freeze({
  landscape: { width: 1920, height: 1080 },
  portrait: { width: 1080, height: 1620 },
});
const MIN_SEC = 15;
const MAX_SEC = 20;
const MAX_BYTES = 50 * 1024 * 1024;
const TARGET_BYTES = 42 * 1024 * 1024; // above this the video is encoded again a little smaller
const MAX_BRIGHTNESS_JUMP = 20; // mean brightness (0..255) between two frames: a cut or a flash is far above it

const KNOWN_OPTIONS = new Set(['out', 'root', 'url', 'cover', 'covers', 'cover-landscape', 'cover-portrait', 'round', 'seed', 'tries', 'take', 'start', 'duration', 'hold', 'fade', 'crf', 'quality', 'single-pass', 'work', 'keep', 'port', 'cdp-port', 'only', 'dry-run']);

function parseArgs(argv) {
  const options = {};
  for (const arg of argv) {
    const match = /^--([a-z-]+)(?:=(.*))?$/.exec(arg);
    if (!match || !KNOWN_OPTIONS.has(match[1])) throw new Error(`Unknown argument: ${arg} (the options are listed at the top of scripts/video/render.mjs)`);
    options[match[1]] = match[2] ?? true;
  }
  return options;
}

function number(options, name, fallback, { min = -Infinity, max = Infinity, integer = false } = {}) {
  if (options[name] === undefined) return fallback;
  const value = Number(options[name]);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`--${name} must be ${integer ? 'a whole number' : 'a number'} between ${min} and ${max}`);
  }
  return value;
}

const seconds = (frames) => (frames / FPS).toFixed(1);
const megabytes = (bytes) => (bytes / 1024 / 1024).toFixed(1);

function describe(rating) {
  const parts = [
    `${rating.catchesShown} catch${rating.catchesShown === 1 ? '' : 'es'} in view${rating.firstCatchAt === null ? '' : `, the first at ${rating.firstCatchAt.toFixed(1)} s of the video`}`,
    `target ${Math.round(rating.lockShare * 100)} %`,
    `enemy in view ${Math.round(rating.enemyShare * 100)} %`,
    `at the wall ${Math.round(rating.wallShare * 100)} %`,
  ];
  if (rating.clipSec) parts.push(`${rating.clipSec} s with the camera inside a balloon crown, the cloud, a fairy or a fan`);
  if (rating.brushSec) parts.push(`${rating.brushSec} s with the fairy brushing the cloud or a crown`);
  if (rating.outSec) parts.push(`${rating.outSec} s with the fairy out of the picture`);
  if (rating.throughSec) parts.push(`${rating.throughSec} s with another fairy or a fan through the camera`);
  if (rating.snaps) parts.push(`${rating.snaps} snap${rating.snaps === 1 ? '' : 's'} of the view`);
  if (rating.backdropSec) parts.push(`${rating.backdropSec} s drawn over a crown or the cloud right behind it`);
  if (rating.allyCatches) parts.push(`${rating.allyCatches} of the own team scooped`);
  if (rating.livesLost) parts.push(`${rating.livesLost} life lost`);
  if (rating.badSec) parts.push(`${rating.badSec} s out of play`);
  if (rating.wonAt !== null) parts.push(`round won at ${rating.wonAt.toFixed(1)} s`);
  return `score ${rating.score.toFixed(1)} (${parts.join(', ')})`;
}

const grade = (rating) => (isGreat(rating) ? 'great' : isUsable(rating) ? 'usable' : 'weak');

/**
 * Flies each seed without capturing and returns the best stretch found: { seed, rating, frames }.
 * Each flight's frame log is kept as `logPrefix-seed<n>.json`, so the stretches can be rated again
 * offline (lib/select.mjs) after a change to the rating, without flying again.
 */
async function scout(browser, { gameUrl, size, seeds, round, takeSec, windowFrames, leadSec, logPrefix = null }) {
  let best = null;
  for (const seed of seeds) {
    await loadGame(browser, { url: gameUrl, seed, round, ...size });
    const take = await recordTake(browser, { seed, ...size, maxSec: takeSec });
    if (logPrefix) writeFileSync(`${logPrefix}-seed${seed}.json`, JSON.stringify(take.frames));
    const rating = bestWindow(take.frames, windowFrames, { fps: FPS, leadSec });
    if (!rating) {
      console.log(`    seed ${seed}: the flight ended after ${seconds(take.frames.length)} s (${take.ended})`);
      continue;
    }
    console.log(`    seed ${seed}: best stretch starts at ${seconds(rating.start)} s, ${grade(rating)}, ${describe(rating)}  [${take.msPerFrame.toFixed(1)} ms per frame]`);
    if (isBetter(rating, best?.rating)) best = { seed, rating, frames: take.frames };
  }
  return best;
}

/** Flies `seed` again and captures the stretch (or, without a plan, the whole flight). */
async function capture(browser, { gameUrl, size, seed, round, takeSec, windowFrames, leadSec, start, expect, file, quality }) {
  await loadGame(browser, { url: gameUrl, seed, round, ...size });
  const planned = start !== null;
  let lastNote = 0;
  const take = await recordTake(browser, {
    file,
    seed,
    ...size,
    quality,
    expect,
    captureFrom: planned ? start : 0,
    captureFrames: planned ? windowFrames : Infinity,
    maxSec: planned ? Math.max(takeSec, (start + windowFrames) / FPS + 1) : takeSec,
    // Only without a plan (or once the plan fell through): stop when a great stretch is on disk.
    shouldStop: (frames, capturedFrom, diverged) => {
      if (planned && diverged === null) return false;
      const found = bestWindow(frames, windowFrames, { fps: FPS, leadSec, from: capturedFrom });
      return found !== null && isGreat(found);
    },
    onProgress: (frames) => {
      if (Date.now() - lastNote < 20000) return;
      lastNote = Date.now();
      console.log(`    ... ${seconds(frames.length)} s of the flight`);
    },
  });
  if (take.errors.length) console.warn(`    page errors during the flight:\n      ${take.errors.join('\n      ')}`);
  if (planned && take.diverged === null) {
    if (take.frames.length < start + windowFrames) throw new Error(`The flight ended (${take.ended}) before the stretch was complete`);
    return { take, rating: rateWindow(take.frames, start, windowFrames, { fps: FPS, leadSec }) };
  }
  if (take.diverged !== null) {
    console.warn(`    the second flight of seed ${seed} differed from the first at ${seconds(take.diverged)} s: captured the rest and choosing from that`);
  }
  const rating = bestWindow(take.frames, windowFrames, { fps: FPS, leadSec, from: take.capturedFrom });
  if (!rating) throw new Error(`The flight ended (${take.ended}) after ${seconds(take.frames.length)} s: too short for the video`);
  return { take, rating };
}

async function checkVideo(file, { size, totalFrames, holdFrames, fadeFrames, coverPng }) {
  const info = await probe(file);
  const problems = [];
  const expect = (ok, text) => { if (!ok) problems.push(text); };
  expect(info.width === size.width && info.height === size.height, `size is ${info.width}x${info.height}, not ${size.width}x${size.height}`);
  expect(info.duration >= MIN_SEC && info.duration <= MAX_SEC, `duration ${info.duration.toFixed(2)} s is outside ${MIN_SEC}-${MAX_SEC} s`);
  expect(Math.abs(info.fps - FPS) < 0.01, `frame rate is ${info.fps}`);
  expect(info.frames === totalFrames, `${info.frames} frames instead of ${totalFrames}`);
  expect(info.audioStreams === 0, 'there is an audio stream');
  expect(info.bytes < MAX_BYTES, `${megabytes(info.bytes)} MB is over the 50 MB limit`);
  expect(info.codec === 'h264' && info.pixelFormat === 'yuv420p', `codec ${info.codec} / ${info.pixelFormat}`);
  expect(info.faststart, 'the index is not at the start of the file (+faststart)');

  // Frame 0 is the cover.
  const [first, cover] = await Promise.all([await frameAt(file, 0), coverPng].map((png) => sharp(png).resize(160, 160, { fit: 'fill' }).removeAlpha().raw().toBuffer()));
  let difference = 0;
  for (let i = 0; i < first.length; i++) difference += Math.abs(first[i] - cover[i]);
  info.coverDifference = difference / first.length;
  expect(info.coverDifference < 6, `frame 0 differs from the cover (mean difference ${info.coverDifference.toFixed(1)} of 255)`);

  // No black or blank frame from the cover through the cross-fade into the game.
  const brightness = await frameBrightness(file, holdFrames + fadeFrames + FPS);
  info.darkestOpeningFrame = Math.min(...brightness);
  const floor = Math.min(brightness[0], brightness[brightness.length - 1]) * 0.6;
  expect(info.darkestOpeningFrame >= floor && info.darkestOpeningFrame > 24, `a dark frame in the opening (brightness ${info.darkestOpeningFrame.toFixed(0)} of 255)`);

  // The whole video: no black frame and no flash (the camera inside a balloon crown, a bloom
  // blow-out) between one frame and the next.
  const all = await frameBrightness(file, totalFrames);
  info.darkestFrame = Math.min(...all);
  info.brightestFrame = Math.max(...all);
  info.largestJump = all.reduce((largest, value, index) => (index ? Math.max(largest, Math.abs(value - all[index - 1])) : 0), 0);
  expect(info.darkestFrame > 24, `a black frame (brightness ${info.darkestFrame.toFixed(0)} of 255)`);
  expect(info.largestJump < MAX_BRIGHTNESS_JUMP, `the picture jumps in brightness by ${info.largestJump.toFixed(0)} between two frames (a flash?)`);
  return { info, problems };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(options.out ?? path.join(REPO_ROOT, 'marketing/crazygames/video'));
  const workDir = path.resolve(options.work ?? path.join(os.tmpdir(), 'fa-video'));
  const coversDir = path.resolve(options.covers ?? path.join(REPO_ROOT, 'marketing/crazygames/covers'));
  const coverId = options.cover === undefined || options.cover === true ? 'B-hero' : String(options.cover);
  const formats = options.only ? String(options.only).split(',').map((item) => item.trim()).filter(Boolean) : Object.keys(FORMATS);
  for (const format of formats) if (!FORMATS[format]) throw new Error(`No format "${format}". Known: ${Object.keys(FORMATS).join(', ')}`);

  const round = number(options, 'round', 3, { min: 1, max: 99, integer: true });
  const firstSeed = number(options, 'seed', 1, { min: 0, max: 2 ** 31 - 1, integer: true });
  const tries = number(options, 'tries', options.start === undefined ? 10 : 1, { min: 1, max: 50, integer: true });
  const takeSec = number(options, 'take', 70, { min: 20, max: 600 });
  const duration = number(options, 'duration', 18, { min: MIN_SEC, max: MAX_SEC });
  const holdFrames = Math.round(number(options, 'hold', 0.45, { min: 0.1, max: 2 }) * FPS);
  const fadeFrames = Math.round(number(options, 'fade', 0.3, { min: 0.05, max: 1 }) * FPS);
  const crf = number(options, 'crf', 17, { min: 10, max: 30 });
  const quality = number(options, 'quality', 97, { min: 95, max: 100, integer: true });
  const startSec = options.start === undefined ? null : number(options, 'start', 0, { min: 0, max: 600 });
  if (startSec !== null && options.seed === undefined) throw new Error('--start needs --seed: a stretch is a place in the flight of one seed');
  if (startSec !== null && formats.length > 1) throw new Error('--start needs --only: the two videos are separate flights');
  const totalFrames = Math.round(duration * FPS);
  const windowFrames = totalFrames - holdFrames; // gameplay frames; the first `fadeFrames` of them are under the cross-fade
  const leadSec = holdFrames / FPS;
  const seeds = Array.from({ length: tries }, (_, index) => firstSeed + index);
  const dryRun = options['dry-run'] === true;

  mkdirSync(workDir, { recursive: true });
  if (!dryRun) mkdirSync(outDir, { recursive: true });

  let devServer = null;
  let browser = null;
  const report = { videos: [] };
  const failures = [];
  const startedAt = Date.now();
  try {
    let url = options.url === undefined ? null : String(options.url);
    if (!url) {
      devServer = await startDevServer({ root: path.resolve(options.root ?? REPO_ROOT), port: number(options, 'port', 5192, { min: 1, max: 65535, integer: true }) });
      url = devServer.url;
    }
    // Developer switches of the default (non-portal) build: no first-round hints, the top
    // quality tier fixed (the automatic quality manager never steps down), the mouse captured.
    const gameUrl = `${url}${url.includes('?') ? '&' : '?'}onboarding=0&quality=high&capture=1`;
    console.log(`game: ${url}`);

    browser = await launch({ port: number(options, 'cdp-port', 9552, { min: 1, max: 65535, integer: true }) });
    const pageErrors = [];
    browser.onEvent((message) => {
      if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params.exceptionDetails;
        pageErrors.push(details?.exception?.description?.split('\n')[0] ?? details?.text ?? 'unknown page error');
      }
    });

    // The opening frames first: rendering a cover again uses the covers script's own page setup.
    const covers = {};
    if (!dryRun) {
      for (const format of formats) {
        const coverFile = options[`cover-${format}`];
        covers[format] = await coverFrame(browser, { coversDir, id: coverId, format, ...FORMATS[format], url, file: typeof coverFile === 'string' ? path.resolve(coverFile) : null });
        covers[format].path = path.join(workDir, `cover-${format}.png`);
        writeFileSync(covers[format].path, covers[format].png);
        console.log(`cover ${format}: ${path.relative(process.cwd(), covers[format].file)}, ${covers[format].how}`);
      }
    }

    for (const format of formats) {
      const size = FORMATS[format];
      const name = `preview-${format}-${size.width}x${size.height}.mp4`;
      console.log(`\n${name}`);
      const formatStartedAt = Date.now();

      let plan = null; // { seed, start (frame), expect (log of the scouting flight) }
      if (startSec !== null) {
        plan = { seed: firstSeed, start: Math.round(startSec * FPS), expect: null };
      } else if (options['single-pass'] !== true || dryRun) {
        console.log(`  looking for the best ${seconds(windowFrames)} s in ${seeds.length} flight${seeds.length === 1 ? '' : 's'} of up to ${takeSec} s (round ${round})`);
        const best = await scout(browser, { gameUrl, size, seeds, round, takeSec, windowFrames, leadSec, logPrefix: path.join(workDir, `scout-${format}`) });
        if (!best) throw new Error('No flight was long enough for the video');
        if (!isUsable(best.rating)) console.warn('  warning: no stretch with a clear catch by the cloud was found; try more seeds (--tries) or longer flights (--take)');
        plan = { seed: best.seed, start: best.rating.start, expect: best.frames };
        console.log(`  chosen: seed ${best.seed}, from ${seconds(best.rating.start)} s`);
      }
      if (dryRun) {
        const rating = plan.expect ? rateWindow(plan.expect, plan.start, windowFrames, { fps: FPS, leadSec }) : null;
        report.videos.push({ format, seed: plan.seed, round, startSec: plan.start / FPS, rating });
        continue;
      }

      const framesFile = path.join(workDir, `take-${format}.mjpeg`);
      // Without a plan every flight is captured whole, seed after seed, until one is usable.
      const captureSeeds = plan ? [plan.seed] : seeds;
      let result = null;
      for (const seed of captureSeeds) {
        console.log(`  capturing seed ${seed}${plan ? `: ${windowFrames} frames from ${seconds(plan.start)} s` : ' (whole flight)'}`);
        const attempt = await capture(browser, {
          gameUrl, size, seed, round, takeSec, windowFrames, leadSec, file: framesFile, quality,
          start: plan ? plan.start : null,
          expect: plan ? plan.expect : null,
        });
        attempt.seed = seed;
        console.log(`    ${grade(attempt.rating)}, ${describe(attempt.rating)}  [${attempt.take.msPerFrame.toFixed(0)} ms per frame]`);
        result = attempt;
        if (plan || isUsable(attempt.rating)) break;
      }
      if (!isUsable(result.rating)) console.warn('  warning: the captured stretch has no clear catch by the cloud');
      const { take, rating } = result;

      // The round clock of the game's HUD must have run at the video's own speed.
      const first = take.frames[rating.start];
      const last = take.frames[rating.start + windowFrames - 1];
      const liveFrames = take.frames.slice(rating.start + 1, rating.start + windowFrames).filter((frame) => frame.live).length;
      const clockRan = first.clock - last.clock;
      const cadenceOk = first.round === last.round && Math.abs(clockRan - liveFrames / FPS) < 0.05;

      const out = path.join(outDir, name);
      const index = rating.start - take.capturedFrom;
      let usedCrf = crf;
      let check = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        await encodeVideo({
          coverFile: covers[format].path,
          framesFile,
          byteStart: take.offsets[index],
          byteEnd: take.offsets[index + windowFrames],
          frames: windowFrames,
          holdFrames,
          fadeFrames,
          ...size,
          fps: FPS,
          crf: usedCrf,
          out,
        });
        check = await checkVideo(out, { size, totalFrames, holdFrames, fadeFrames, coverPng: covers[format].png });
        if (check.info.bytes <= TARGET_BYTES) break;
        usedCrf += 2; // still fine to look at, and well clear of the limit
      }
      if (!cadenceOk) check.problems.push(`the round clock ran ${clockRan.toFixed(2)} s over ${liveFrames} frames of play (expected ${(liveFrames / FPS).toFixed(2)} s)`);
      const tiers = new Set(take.frames.slice(rating.start, rating.start + windowFrames).map((frame) => frame.tier));
      if (tiers.size !== 1 || !tiers.has('high')) check.problems.push(`the quality tier was ${[...tiers].join(', ')} instead of high`);

      const sheet = path.join(workDir, `contact-${format}.jpg`);
      await contactSheet(out, sheet, { ...size, fps: FPS, frames: totalFrames });
      if (options.keep !== true) rmSync(framesFile, { force: true });

      const { info } = check;
      console.log(`  ${path.relative(process.cwd(), out)}`);
      console.log(`    ${info.width}x${info.height}, ${info.duration.toFixed(2)} s, ${info.frames} frames at ${info.fps} fps, ${info.codec} ${info.pixelFormat}, ${megabytes(info.bytes)} MB, audio streams: ${info.audioStreams}, crf ${usedCrf}`);
      console.log(`    round ${first.round}, seed ${result.seed}, flight ${seconds(rating.start)}-${seconds(rating.start + windowFrames)} s: ${describe(rating)}`);
      console.log(`    brightness ${info.darkestFrame.toFixed(0)}..${info.brightestFrame.toFixed(0)} of 255, largest jump between two frames ${info.largestJump.toFixed(1)}`);
      console.log(`    round clock: ${clockRan.toFixed(2)} s over ${liveFrames} frames of play (${(liveFrames / FPS).toFixed(2)} s of video)`);
      console.log(`    contact sheet: ${sheet}`);
      for (const problem of check.problems) console.error(`    PROBLEM: ${problem}`);
      failures.push(...check.problems.map((problem) => `${name}: ${problem}`));
      report.videos.push({
        format, file: out, ...info, crf: usedCrf, seed: result.seed, round: first.round, startSec: rating.start / FPS,
        rating, roundClockSec: clockRan, liveFrames, cover: covers[format].how, contactSheet: sheet,
        renderSec: Math.round((Date.now() - formatStartedAt) / 1000), problems: check.problems,
      });
    }

    if (pageErrors.length) console.warn(`\npage errors:\n  ${[...new Set(pageErrors)].slice(0, 10).join('\n  ')}`);
  } finally {
    if (browser) await clearInitScripts(browser).catch(() => {});
    await browser?.close().catch(() => {});
    await devServer?.close().catch(() => {});
  }

  report.totalSec = Math.round((Date.now() - startedAt) / 1000);
  writeFileSync(path.join(workDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`\ndone in ${Math.floor(report.totalSec / 60)} min ${report.totalSec % 60} s${dryRun ? ' (dry run: nothing was captured)' : ''}`);
  if (failures.length) throw new Error(`${failures.length} check${failures.length === 1 ? '' : 's'} failed:\n  ${failures.join('\n  ')}`);
}

main().then(() => process.exit(0), (error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
