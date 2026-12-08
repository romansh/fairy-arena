// The opening frame of a video: the cover of the same orientation from marketing/crazygames/covers.
//
// The landscape cover already has the video's size. The portrait cover is 800x1200 and the video
// is 1080x1620: instead of blowing the file up, the cover is rendered again by the covers script's
// own code (the same staged scene, the same grade and lettering) at the video's size. That render
// is used only if it shows the same picture as the file in the covers folder; otherwise the file
// itself is enlarged (Lanczos).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { ARENA_SEED, VARIANTS } from '../../covers/covers.config.mjs';
import { composeCover } from '../../covers/lib/compose.mjs';
import { pageInitSource, waitForGame } from '../../covers/lib/page-init.mjs';
import { installStage, shootCover } from '../../covers/lib/shoot.mjs';

// Mean difference per channel (0..255) up to which two renders count as the same picture.
// Re-rendering the same scene gives about 1-2 (dust and sparkles differ); another scene, 15 and more.
const SAME_PICTURE_LIMIT = 4;

function findCoverFile(coversDir, id, format) {
  if (!existsSync(coversDir)) throw new Error(`No covers folder: ${coversDir} (render the covers first: node scripts/covers/render.mjs)`);
  const prefix = `${id}-${format}-`;
  const file = readdirSync(coversDir).filter((name) => name.startsWith(prefix) && /\.(png|jpe?g)$/i.test(name) && !name.includes('.render.')).sort()[0];
  if (!file) {
    const known = [...new Set(readdirSync(coversDir).map((name) => /^(.+)-(?:landscape|portrait|square)-/.exec(name)?.[1]).filter(Boolean))];
    throw new Error(`No ${format} cover "${id}" in ${coversDir}. Covers there: ${known.join(', ') || 'none'}`);
  }
  return path.join(coversDir, file);
}

async function meanDifference(a, b) {
  const size = { width: 200, height: 300 };
  const [left, right] = await Promise.all([a, b].map((image) => sharp(image).resize(size.width, size.height, { fit: 'fill' }).removeAlpha().raw().toBuffer()));
  let sum = 0;
  for (let i = 0; i < left.length; i++) sum += Math.abs(left[i] - right[i]);
  return sum / left.length;
}

/** The cover rendered again at `width` x `height` by the covers script's code, or null with the reason. */
async function renderAgain(browser, { url, id, format, width, height, file }) {
  const variant = VARIANTS.find((candidate) => candidate.id === id);
  if (!variant) return { png: null, reason: `scripts/covers/covers.config.mjs has no variant "${id}"` };
  // The blank page comes first: the covers script's init code imports the game module and would
  // fail (a page error in the log) on about:blank, which has no server to import from.
  await browser.send('Page.navigate', { url: 'about:blank' });
  const { identifier } = await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: pageInitSource(ARENA_SEED) });
  try {
    await browser.send('Page.navigate', { url });
    await waitForGame(browser);
    await installStage(browser);
    const { render, cover, passes } = await shootCover(browser, variant, format, { supersample: 2 });
    const difference = await meanDifference(cover, readFileSync(file));
    if (difference > SAME_PICTURE_LIMIT) {
      return { png: null, reason: `a fresh render differs from ${path.basename(file)} (mean difference ${difference.toFixed(1)}): the cover was made from another build or scene` };
    }
    const meta = await sharp(render).metadata();
    if (meta.width < width || meta.height < height) return { png: null, reason: `the render is only ${meta.width}x${meta.height}` };
    const layout = { ...(variant.layout?.[format] ?? {}), look: variant.look ?? null };
    return { png: await composeCover(render, format, layout, { width, height }, passes), difference };
  } catch (error) {
    return { png: null, reason: String(error.message ?? error).split('\n')[0] };
  } finally {
    await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }).catch(() => {});
  }
}

/**
 * `file`: an image to use instead of the cover variant `id` from `coversDir` (it is not a render of
 * scripts/covers, so a smaller one is only enlarged).
 * @returns {Promise<{ png: Buffer, file: string, how: string }>} the cover as an opaque PNG of exactly `width` x `height`
 */
export async function coverFrame(browser, { coversDir, id, format, width, height, url, file: given = null }) {
  if (given && !existsSync(given)) throw new Error(`No cover file ${given}`);
  const file = given ?? findCoverFile(coversDir, id, format);
  const meta = await sharp(file).metadata();
  const ratio = meta.width / meta.height;
  if (Math.abs(ratio - width / height) > 0.01) throw new Error(`${file} is ${meta.width}x${meta.height}: not the shape of a ${width}x${height} video`);
  if (meta.width === width && meta.height === height) {
    return { png: await sharp(file).removeAlpha().png().toBuffer(), file, how: 'the cover file as it is' };
  }
  if (meta.width > width) {
    return { png: await sharp(file).resize(width, height, { kernel: 'lanczos3' }).removeAlpha().png().toBuffer(), file, how: `the cover file reduced from ${meta.width}x${meta.height}` };
  }
  const again = given ? { png: null, reason: 'it is not a render of scripts/covers' }
    : url ? await renderAgain(browser, { url, id, format, width, height, file }) : { png: null, reason: 'no dev server' };
  if (again.png) {
    return { png: again.png, file, how: `rendered again at ${width}x${height} by scripts/covers (same picture as the ${meta.width}x${meta.height} file, mean difference ${again.difference.toFixed(1)} of 255)` };
  }
  return {
    png: await sharp(file).resize(width, height, { kernel: 'lanczos3' }).removeAlpha().png().toBuffer(),
    file,
    how: `the cover file enlarged from ${meta.width}x${meta.height} (Lanczos), because ${again.reason}`,
  };
}
