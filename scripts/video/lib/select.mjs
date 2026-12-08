// Picks the stretch of a take that goes into the video, from the frame log of lib/take-page.js.
//
// What a good stretch is, in the order the score weighs it:
//   - enemies get caught by the cloud in front of the camera, the first one early in the video;
//   - the player's fairy is alive and playing all the way (no lost life, no round restart);
//   - there is nearly always an enemy in view and the weapon has a target much of the time;
//   - the view is not pressed against the arena wall, and the camera is never inside a balloon crown, the cloud
//     or another fairy, nor next to a fan (another fairy or a fan blade through the camera, or a snap of
//     the view, rules the stretch out);
//   - the player's fairy never brushes the cloud without being caught, nor presses against a crown or
//     hides behind one (it reads as flying through them); it is seldom out of the picture or drawn
//     over a crown or the cloud right behind it;
//   - few of the player's own team get scooped;
//   - a round won right at the end is a small bonus (the reward card after it stays out).

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** How long each catch needs before / after it inside the window to read (seconds). */
const CATCH_LEAD_IN_SEC = 0.9;
const CATCH_LEAD_OUT_SEC = 1.1;
const WALL_AHEAD = 7; // the view axis meets the wall closer than this: "facing the wall"
// The camera closer than this to a glass tree's collision cylinder or to the cloud's surface: the
// crown / the cloud fills the frame (and its bloom blows the picture out).
const TREE_CLIP = 1.2;
const CLOUD_CLIP = 1.5;
// Another drawn fairy (lib/take-page.js fairyCam: metres from its surface to the camera) this close
// fills a good part of the frame; closer than FAIRY_THROUGH a wing sweeps over the picture.
const FAIRY_CLIP = 1.0;
const FAIRY_THROUGH = 0.35;
// The camera this close to a drawn fan (fanCam, metres; negative inside) has a blade over the frame.
const FAN_CLIP = 0.6;
const FAN_THROUGH = 0.05;
// The view turning or the camera moving this much in one frame is a snap that reads as a cut.
const SNAP_TURN_DEG = 20;
const SNAP_MOVE = 1.5;
// The drawn player fairy (lib/take-page.js heroCloud / heroTree: gaps in metres) closer than this
// to the drawn cloud or a crown balloon, or covered by one (heroHidden): the stretch is out.
// Drawn over one right behind it (heroBackdrop), or out of the picture (heroOut: knocked aside
// faster than the camera follows, or below the frame while the view looks up): minuses.
const HERO_CLOUD_NEAR = 0.6;
const HERO_TREE_NEAR = 0.3;
// A round won: the "WIN" coin and the confetti are the pay-off, but the "ROUND CLEAR!" card with
// the reward text (Fairy Dust, "new look ready"...) comes up about 0.25 s later. A window may end
// at the win, never inside the card.
const WIN_TAIL_MAX_SEC = 0.25;

/**
 * @param {object[]} frames  the take's log, one record per frame
 * @param {number} start     first frame of the window
 * @param {number} length    frames in the window
 * @param {object} options   fps; leadSec: video time before the window's first frame (the cover hold)
 */
export function rateWindow(frames, start, length, { fps = 60, leadSec = 0.45 } = {}) {
  const seconds = length / fps;
  let live = 0;
  let lock = 0;
  let bursts = 0;
  let withEnemy = 0;
  let wall = 0;
  let badFrames = 0;
  let wonFrames = 0;
  let livesLost = 0;
  let noEnemyRun = 0;
  let longestNoEnemy = 0;
  let wallRun = 0;
  let longestWall = 0;
  let clipFrames = 0;
  let brushFrames = 0;
  let backdropFrames = 0;
  let outFrames = 0;
  let throughFrames = 0;
  let snaps = 0;
  let allyCatches = 0;
  let winAt = null;
  let openingEnemy = 0;
  let openingLock = 0;
  const openingFrames = Math.min(length, Math.round(1.2 * fps));
  const catches = [];

  for (let i = 0; i < length; i++) {
    const frame = frames[start + i];
    const t = i / fps;
    if (frame.lifeLost) livesLost++;
    for (const [enemy, byPlayer, visible, depth] of frame.catches) {
      if (enemy) catches.push({ t, byPlayer: byPlayer === 1, visible: visible === 1, depth });
      else allyCatches++;
    }
    if (frame.tree < TREE_CLIP || frame.cloudCam < CLOUD_CLIP || frame.fairyCam < FAIRY_CLIP || frame.fanCam < FAN_CLIP) clipFrames++;
    if (frame.heroCloud < HERO_CLOUD_NEAR || frame.heroTree < HERO_TREE_NEAR || frame.heroHidden) brushFrames++;
    if (frame.fairyCam < FAIRY_THROUGH || frame.fanCam < FAN_THROUGH) throughFrames++;
    if (i > 0 && (frame.turn > SNAP_TURN_DEG || frame.camMove > SNAP_MOVE)) snaps++;
    else if (frame.heroBackdrop) backdropFrames++;
    if (frame.heroOut) outFrames++;
    if (!frame.live) {
      // Round won: the overlay is up and no enemy is left flying. The window may end inside that
      // overlay; anything after it is the next round starting.
      const won = frame.overlay === 1 && frame.flying === 0 && !frame.dead;
      if (won) {
        winAt ??= t;
        wonFrames++;
        if (wonFrames > WIN_TAIL_MAX_SEC * fps) badFrames++;
      } else {
        badFrames++;
      }
      continue;
    }
    if (winAt !== null) {
      badFrames++; // live play of the next round
      continue;
    }
    live++;
    if (frame.lock) lock++;
    if (frame.fired) bursts++;
    if (frame.enemies > 0) {
      withEnemy++;
      noEnemyRun = 0;
    } else {
      noEnemyRun++;
      longestNoEnemy = Math.max(longestNoEnemy, noEnemyRun);
    }
    if (frame.ahead < WALL_AHEAD) {
      wall++;
      wallRun++;
      longestWall = Math.max(longestWall, wallRun);
    } else {
      wallRun = 0;
    }
    if (i < openingFrames) {
      if (frame.enemies > 0) openingEnemy++;
      if (frame.lock) openingLock++;
    }
  }
  const liveFrames = Math.max(1, live);
  const lockShare = lock / liveFrames;
  const enemyShare = withEnemy / liveFrames;
  const wallShare = wall / liveFrames;

  // Catches: the ones in front of the camera carry the video.
  let score = 0;
  let shown = 0; // catches that read: in view, with time around them
  let firstShownAt = null; // video time of the first of them
  const weights = [1, 0.85, 0.6, 0.35, 0.2];
  for (const item of catches) {
    const reads = item.visible && item.t >= CATCH_LEAD_IN_SEC && seconds - item.t >= CATCH_LEAD_OUT_SEC;
    let value = item.visible ? (item.byPlayer ? 10 : 6) : (item.byPlayer ? 2 : 0);
    if (item.visible) value *= clamp(1.25 - item.depth / 50, 0.6, 1.1);
    if (item.visible && !reads) value *= 0.35;
    if (reads) {
      value *= weights[Math.min(shown, weights.length - 1)];
      shown++;
      firstShownAt ??= item.t + leadSec;
    }
    score += value;
  }
  if (firstShownAt === null) score -= 12;
  else score += Math.max(0, 8 - Math.max(0, firstShownAt - 6) * 2);

  score += 8 * lockShare + 0.12 * Math.min(bursts, 35);
  score += 6 * enemyShare - 2.5 * Math.max(0, longestNoEnemy / fps - 1.5);
  score -= 14 * wallShare + 2 * Math.max(0, longestWall / fps - 0.7);
  score -= 12 * (clipFrames / fps) + 1.5 * allyCatches;
  score -= 30 * (brushFrames / fps) + 6 * (backdropFrames / fps) + 15 * (outFrames / fps);
  score -= 30 * (throughFrames / fps) + 20 * snaps;
  score += 3 * (openingEnemy / openingFrames) + 2 * (openingLock / openingFrames);
  score -= 25 * livesLost + 30 * (badFrames / fps);
  if (winAt !== null) score += 1;

  const round2 = (value) => Math.round(value * 100) / 100;
  return {
    start,
    length,
    score: round2(score),
    catches: catches.length,
    catchesShown: shown,
    firstCatchAt: firstShownAt === null ? null : round2(firstShownAt),
    lockShare: round2(lockShare),
    enemyShare: round2(enemyShare),
    wallShare: round2(wallShare),
    clipSec: round2(clipFrames / fps),
    brushSec: round2(brushFrames / fps),
    backdropSec: round2(backdropFrames / fps),
    outSec: round2(outFrames / fps),
    throughSec: round2(throughFrames / fps),
    snaps,
    allyCatches,
    longestNoEnemySec: round2(longestNoEnemy / fps),
    bursts,
    livesLost,
    badSec: round2(badFrames / fps),
    wonAt: winAt === null ? null : round2(winAt + leadSec),
    round: frames[start].round,
  };
}

/**
 * Nothing in it that must not be in the video: the fairy is alive and playing from start to end,
 * never seems to fly through the cloud or a crown, no other fairy flies through the camera and the
 * view never snaps.
 */
export const isClean = (rating) => rating.livesLost === 0 && rating.badSec === 0 && rating.brushSec === 0
  && rating.throughSec === 0 && rating.snaps === 0;

/** Good enough to stop looking: two catches in view, the first one early, hardly any wall. */
export const isGreat = (rating) => isClean(rating)
  && rating.catchesShown >= 2
  && rating.firstCatchAt !== null && rating.firstCatchAt <= 6
  && rating.wallShare <= 0.04
  && rating.clipSec <= 0.3
  && rating.enemyShare >= 0.7
  && rating.lockShare >= 0.3;

/** Fit to publish: at least one catch in view in the first part of the video. */
export const isUsable = (rating) => isClean(rating)
  && rating.catchesShown >= 1
  && rating.firstCatchAt !== null && rating.firstCatchAt <= 9
  && rating.wallShare <= 0.1;

/** Whether window rating `a` beats `b`: fit to publish first, then clean, then the score. */
export function isBetter(a, b) {
  if (!b) return true;
  if (isUsable(a) !== isUsable(b)) return isUsable(a);
  if (isClean(a) !== isClean(b)) return isClean(a);
  return a.score > b.score;
}

/**
 * The best window of `length` frames in the take (see isBetter), or null when the take is shorter
 * than that. `from` / `to`: only windows inside frames[from..to) (default: the whole take).
 */
export function bestWindow(frames, length, { fps = 60, leadSec = 0.45, from = 0, to = frames.length, stride = 6 } = {}) {
  let best = null;
  for (let start = from; start + length <= to; start += stride) {
    const rating = rateWindow(frames, start, length, { fps, leadSec });
    if (isBetter(rating, best)) best = rating;
  }
  return best;
}
