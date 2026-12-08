// The "Fairy Arena" lettering for the covers, rebuilt crisp from the game's own logo art.
//
// assets/boot-splash.png holds the lettering only as a ~265 px wide raster (the old
// boot-splash.svg uses a plain system font, not this lettering). A cover needs it about four
// times larger, so the letter shapes are traced here: the cream/pink fill is segmented, scaled up
// and re-thresholded into smooth edges, and the outline, the dark "extrusion" under it, the white
// inner rim and the cream-to-pink gradient are drawn again on top of those shapes.
// The result is the same lettering as on the title screen, sharp at any cover size.

import sharp from 'sharp';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const LOGO_SOURCE = path.join(REPO_ROOT, 'assets', 'boot-splash.png');

// Where the lettering sits in boot-splash.png (736 x 491).
const LETTERING_BOX = { left: 225, top: 108, width: 285, height: 165 };
// Upscale factor of the traced shapes. 8 -> 2280 px wide master, enough for a 1920 px cover.
const SCALE = 8;
// Padding around the shapes (source px) for the outline, extrusion and shadow.
const PAD = 14;

const COLORS = {
  fillTop: [255, 250, 214],
  fillBottom: [255, 190, 232],
  rim: [255, 253, 246],
  outlineTop: [150, 92, 240],
  outlineBottom: [116, 62, 214],
  extrusion: [78, 34, 160],
  shadow: [40, 14, 92],
};

/** Letter shapes as { mask (0/1 per source px), words: [{ y0, y1, mask }] } from the logo art. */
async function traceLetterShapes() {
  const { data, info } = await sharp(LOGO_SOURCE).extract(LETTERING_BOX).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const isFill = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    // cream ... pink; the lavender background and the purple outline have more blue than red
    isFill[i] = r >= 228 && g >= 150 && b >= 150 && r >= b - 2 ? 1 : 0;
  }

  // Connected components: letters are the big blobs that do not touch the crop border
  // (that drops the sparkles and the balloon next to the "F").
  const label = new Int32Array(W * H);
  const components = [];
  for (let start = 0; start < W * H; start++) {
    if (!isFill[start] || label[start]) continue;
    const id = components.length + 1;
    const component = { id, area: 0, x0: W, y0: H, x1: 0, y1: 0 };
    const stack = [start];
    label[start] = id;
    while (stack.length) {
      const p = stack.pop();
      const x = p % W;
      const y = (p - x) / W;
      component.area++;
      component.x0 = Math.min(component.x0, x);
      component.x1 = Math.max(component.x1, x);
      component.y0 = Math.min(component.y0, y);
      component.y1 = Math.max(component.y1, y);
      if (x > 0 && isFill[p - 1] && !label[p - 1]) { label[p - 1] = id; stack.push(p - 1); }
      if (x < W - 1 && isFill[p + 1] && !label[p + 1]) { label[p + 1] = id; stack.push(p + 1); }
      if (y > 0 && isFill[p - W] && !label[p - W]) { label[p - W] = id; stack.push(p - W); }
      if (y < H - 1 && isFill[p + W] && !label[p + W]) { label[p + W] = id; stack.push(p + W); }
    }
    components.push(component);
  }
  const letters = components.filter((c) => c.area >= 200 && c.x0 > 0 && c.y0 > 0 && c.x1 < W - 1 && c.y1 < H - 1);
  if (letters.length !== 11) {
    throw new Error(`Expected the 11 shapes of "Fairy Arena" (10 letters and the dot) in ${LOGO_SOURCE}, found ${letters.length}: has the logo art changed?`);
  }

  // Two words, split by where a shape starts: "Fairy" is the upper line, "Arena" the lower one.
  const splitY = H * 0.5;
  const wordOf = new Map(letters.map((c) => [c.id, c.y0 < splitY ? 0 : 1]));
  const words = [0, 1].map(() => ({ y0: H, y1: 0, soft: new Uint8Array((W + PAD * 2) * (H + PAD * 2)) }));
  for (const c of letters) {
    const word = words[wordOf.get(c.id)];
    word.y0 = Math.min(word.y0, c.y0);
    word.y1 = Math.max(word.y1, c.y1);
  }
  const PW = W + PAD * 2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      // Soft coverage from the red channel (fill 254, outline about 120): keeps the sub-pixel
      // position of the edge. A pixel counts when it or a neighbour belongs to a letter.
      let id = label[p];
      if (!wordOf.has(id)) {
        id = 0;
        for (const q of [p - 1, p + 1, p - W, p + W]) {
          if (q >= 0 && q < W * H && wordOf.has(label[q])) { id = label[q]; break; }
        }
      }
      if (!id) continue;
      const coverage = Math.max(0, Math.min(1, (data[p * 4] - 150) / 90));
      words[wordOf.get(id)].soft[(y + PAD) * PW + (x + PAD)] = Math.round(coverage * 255);
    }
  }
  return { width: PW, height: H + PAD * 2, words: words.map((w) => ({ y0: w.y0 + PAD, y1: w.y1 + PAD, soft: w.soft })) };
}

const gray = (buffer, width, height) => sharp(buffer, { raw: { width, height, channels: 1 } });

/** Cuts a soft mask between `lo` and `hi` (0..255): a threshold with an anti-aliased edge. */
async function edge(image, lo, hi) {
  const gain = 255 / (hi - lo);
  return image.linear(gain, -lo * gain).toColourspace('b-w').raw().toBuffer();
}

/** RGBA layer: `rgbAt(y)` colour per row, alpha from `mask`, optionally shifted down by dy px. */
function paint(mask, width, height, rgbAt, { dy = 0, opacity = 1 } = {}) {
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = y - dy;
    if (sy < 0 || sy >= height) continue;
    const [r, g, b] = rgbAt(y);
    for (let x = 0; x < width; x++) {
      const a = mask[sy * width + x];
      if (!a) continue;
      const i = (y * width + x) * 4;
      out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = Math.round(a * opacity);
    }
  }
  return { input: out, raw: { width, height, channels: 4 } };
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * Math.max(0, Math.min(1, t))));
const maxInto = (target, source) => { for (let i = 0; i < target.length; i++) if (source[i] > target[i]) target[i] = source[i]; };

let cached = null;

/**
 * The lettering as a transparent PNG (about 2500 x 1540). `shadow: false` leaves out the soft drop
 * shadow (for light, calm backgrounds).
 * @returns {Promise<{ png: Buffer, width: number, height: number }>}
 */
export async function buildTitle({ shadow = true } = {}) {
  const key = shadow ? 'shadow' : 'plain';
  cached ??= {};
  if (cached[key]) return cached[key];

  const shapes = await traceLetterShapes();
  const width = shapes.width * SCALE;
  const height = shapes.height * SCALE;
  const s = SCALE; // one source pixel

  const fillAll = Buffer.alloc(width * height);
  const outlineAll = Buffer.alloc(width * height);
  const layers = [];
  const wordFills = [];
  for (const word of shapes.words) {
    // Smooth shape: scale the soft coverage up, blur the stair-steps away, cut at half coverage.
    const big = await gray(Buffer.from(word.soft), shapes.width, shapes.height)
      .resize(width, height, { kernel: 'cubic' })
      .blur(s * 1.15)
      .toColourspace('b-w').raw().toBuffer();
    const fill = await edge(gray(big, width, height), 108, 148);
    // Outline: the shape grown by about 3.4 source px (blur, then cut low).
    const grown = await gray(fill, width, height).blur(s * 2.3).toColourspace('b-w').raw().toBuffer();
    const outline = await edge(gray(grown, width, height), 12, 34);
    // Gradient part: the shape shrunk by about 0.9 source px, the rest of the fill is the white rim.
    const shrunk = await gray(fill, width, height).blur(s * 0.75).toColourspace('b-w').raw().toBuffer();
    const inner = await edge(gray(shrunk, width, height), 186, 226);
    maxInto(fillAll, fill);
    maxInto(outlineAll, outline);
    wordFills.push({ fill, inner, y0: word.y0 * s, y1: word.y1 * s });
  }

  const extrudeBy = Math.round(s * 2.6);
  if (shadow) {
    // Soft shadow under the whole lettering: separates it from a busy background.
    const shadowMask = await gray(outlineAll, width, height).blur(s * 2.4).toColourspace('b-w').raw().toBuffer();
    layers.push(paint(shadowMask, width, height, () => COLORS.shadow, { dy: Math.round(s * 4.2), opacity: 0.55 }));
  }
  // Extrusion: the outline repeated downwards in the dark purple.
  for (let dy = extrudeBy; dy >= 1; dy -= Math.max(1, Math.round(s * 0.5))) {
    layers.push(paint(outlineAll, width, height, () => COLORS.extrusion, { dy }));
  }
  layers.push(paint(outlineAll, width, height, (y) => mix(COLORS.outlineTop, COLORS.outlineBottom, y / height)));
  layers.push(paint(fillAll, width, height, () => COLORS.rim));
  for (const word of wordFills) {
    layers.push(paint(word.inner, width, height, (y) => mix(COLORS.fillTop, COLORS.fillBottom, ((y - word.y0) / (word.y1 - word.y0) - 0.12) / 0.8)));
  }

  const png = await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers)
    .png()
    .toBuffer();
  // Trim the empty margin, keep a little air for the shadow.
  const trimmed = await sharp(png).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
  cached[key] = { png: trimmed.data, width: trimmed.info.width, height: trimmed.info.height };
  return cached[key];
}
