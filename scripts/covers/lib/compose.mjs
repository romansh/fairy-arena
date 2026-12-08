// Turns a raw in-game render into a finished cover: downscale (the render is supersampled), a mild
// colour grade, a soft vignette, a light haze behind the title, and the title lettering.
// Nothing is painted in: every object on the cover comes from the render.

import sharp from 'sharp';
import { buildTitle } from './title.mjs';

export const FORMATS = Object.freeze({
  landscape: { width: 1920, height: 1080 },
  portrait: { width: 800, height: 1200 },
  square: { width: 800, height: 800 },
});

// CrazyGames draws its "New" / "Hot" / "Updated" label over the top-left corner of a cover, and
// asks to keep anything important out of that corner. The portal shows the exact zone when a
// cover is uploaded ("Show label zone"); these are estimates from the site's own tile styles
// (a label about 16 px high and 50 px wide on the smallest tiles), as shares of the cover.
export const LABEL_ZONE = Object.freeze({
  landscape: { width: 0.32, height: 0.17 },
  portrait: { width: 0.32, height: 0.07 },
  square: { width: 0.42, height: 0.12 },
});

function svgBuffer(width, height, body) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`);
}

/** Soft dark corners: pulls the eye to the middle. Drawn as an overlay, the picture is not cropped. */
function vignette(width, height, strength) {
  return svgBuffer(width, height, `
    <defs><radialGradient id="v" cx="50%" cy="48%" r="75%">
      <stop offset="55%" stop-color="#2a1050" stop-opacity="0"/>
      <stop offset="100%" stop-color="#2a1050" stop-opacity="${strength}"/>
    </radialGradient></defs>
    <rect width="${width}" height="${height}" fill="url(#v)"/>`);
}

/**
 * A soft haze under the lettering so it stays readable over balloons and neon: light on a cover
 * shot in daylight, dark (`dark: true`) on one shot in a dim room.
 */
function titleHaze(width, height, box, strength, dark = false) {
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  const [core, mid, rim] = dark ? ['#0d0624', '#120830', '#160a38'] : ['#f3e6ff', '#e2ccff', '#d8c0ff'];
  return svgBuffer(width, height, `
    <defs><radialGradient id="h" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${core}" stop-opacity="${strength}"/>
      <stop offset="60%" stop-color="${mid}" stop-opacity="${strength * 0.55}"/>
      <stop offset="100%" stop-color="${rim}" stop-opacity="0"/>
    </radialGradient></defs>
    <ellipse cx="${cx}" cy="${cy}" rx="${box.width * 0.72}" ry="${box.height * 0.82}" fill="url(#h)"/>`);
}

/**
 * Sets the characters apart from the room: the room behind them goes slightly out of focus and
 * darker (anchored at white, so beams and sparks keep their heat), every character keeps its full
 * sharpness and gets a glow in its own colour. Still nothing painted in: the glow is the
 * character's own cut-out, blurred, and the shots are the game's own, added back as light.
 * @param {Buffer} base      the graded frame, opaque RGB PNG at the cover's size
 * @param {object} passes    frames of the same shot from stage-page.js:
 *                           subjects - renderSubjects(): the characters, white on black
 *                           figures  - optional: the frame in the light the characters are taken from
 *                           effects  - optional: renderEffects(): the shots alone on black
 * @param {(frame: Buffer) => Promise<Buffer>} fit  resizes / mirrors / grades a pass like the base
 */
async function setSubjectsApart(base, passes, { width, height, flip }, look, fit) {
  const room = { blur: 2.2, darken: 1.22, brightness: 0.94, saturation: 0.96, ...(look.room ?? {}) };
  const glow = { radius: 0.014, strength: 0.7, ...(look.glow ?? {}) };
  const figure = { saturation: 1.04, contrast: 1.06, ...(look.figure ?? {}) };
  const shots = { gain: 1.0, glow: 0.8, radius: 0.008, ...(typeof look.effects === 'object' ? look.effects : {}) };

  // Coverage of the characters, one channel. Wings and glow shells are see-through and come out
  // grey in the cut-out: the gain brings them close to full, so they stay with their character.
  const mask = await sharp(passes.subjects)
    .resize(width, height, { fit: 'cover', kernel: 'lanczos3' })
    .flop(flip === true)
    .greyscale()
    .linear(look.maskGain ?? 2.4, look.maskOffset ?? -14)
    .blur(0.6)
    .toColourspace('b-w')
    .raw()
    .toBuffer();

  const background = await sharp(base)
    .blur(Math.max(0.3, room.blur))
    .modulate({ brightness: room.brightness, saturation: room.saturation })
    .linear(room.darken, 255 * (1 - room.darken))
    .png()
    .toBuffer();

  const figures = await sharp(passes.figures ? await fit(passes.figures) : base)
    .modulate({ saturation: figure.saturation })
    .linear(figure.contrast, 128 * (1 - figure.contrast))
    .joinChannel(mask, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();

  // The characters alone on black, blurred wide: screened over the room it is light in each
  // character's own colour, strongest at its outline.
  const light = await sharp({ create: { width, height, channels: 3, background: '#000000' } })
    .composite([{ input: figures }])
    .png()
    .toBuffer()
    .then((alone) => sharp(alone).blur(Math.max(1, width * glow.radius)).linear(glow.strength, 0).png().toBuffer());

  const layers = [{ input: light, blend: 'screen' }, { input: figures }];
  if (passes.effects) {
    const fire = await sharp(passes.effects)
      .resize(width, height, { fit: 'cover', kernel: 'lanczos3' })
      .flop(flip === true)
      .removeAlpha()
      .png()
      .toBuffer();
    layers.push({ input: await sharp(fire).blur(Math.max(1, width * shots.radius)).linear(shots.glow, 0).png().toBuffer(), blend: 'screen' });
    layers.push({ input: await sharp(fire).linear(shots.gain, 0).png().toBuffer(), blend: 'screen' });
  }

  return sharp(background).composite(layers).removeAlpha().png().toBuffer();
}

/**
 * @param {Buffer} render  PNG of the game view, same aspect as the format (any larger size)
 * @param {'landscape'|'portrait'|'square'} format
 * @param {object} layout  title: { x, y, width } as shares of the cover (x, y = centre of the lettering);
 *                         haze, vignette: 0..1 (the haze is dark when look.darkHaze is set);
 *                         grade: { saturation, brightness, contrast };
 *                         flip: true mirrors the frame left to right (the arena has no lettering
 *                         and the models are symmetric, so a mirrored frame is as real as the original)
 * @param {{ width: number, height: number }} [size]  another pixel size of the same shape than the
 *                         format's own (the preview video opens with the portrait cover at 1080x1620)
 * @param {object|null} [passes]  extra frames of the same shot, used when layout.look is set:
 *                         { subjects, figures, effects } (see setSubjectsApart)
 * @returns {Promise<Buffer>} the cover as PNG
 */
export async function composeCover(render, format, layout = {}, size = FORMATS[format], passes = null) {
  const { width, height } = size ?? FORMATS[format];
  const look = layout.look ?? null;
  const grade = { saturation: 1.24, brightness: 1.0, contrast: 1.12, ...(look?.grade ?? {}), ...(layout.grade ?? {}) };
  const contrastOffset = 128 * (1 - grade.contrast);

  const fit = (frame) => sharp(frame)
    .resize(width, height, { fit: 'cover', kernel: 'lanczos3' })
    .flop(layout.flip === true)
    .modulate({ saturation: grade.saturation, brightness: grade.brightness })
    .linear(grade.contrast, contrastOffset)
    .removeAlpha()
    .png()
    .toBuffer();
  let base = await fit(render);
  if (look && passes?.subjects) base = await setSubjectsApart(base, passes, { width, height, flip: layout.flip }, look, fit);

  const layers = [{ input: vignette(width, height, layout.vignette ?? look?.vignette ?? 0.3) }];

  if (layout.title !== false) {
    const title = await buildTitle();
    const spec = { x: 0.5, y: 0.2, width: 0.5, ...(layout.title ?? {}) };
    const titleWidth = Math.round(width * spec.width);
    const titleHeight = Math.round(titleWidth * title.height / title.width);
    const box = {
      left: Math.round(width * spec.x - titleWidth / 2),
      top: Math.round(height * spec.y - titleHeight / 2),
      width: titleWidth,
      height: titleHeight,
    };
    if (box.left < 0 || box.top < 0 || box.left + box.width > width || box.top + box.height > height) {
      throw new Error(`The title does not fit the ${format} cover: ${JSON.stringify(box)}`);
    }
    const zone = LABEL_ZONE[format];
    if (box.left < width * zone.width && box.top < height * zone.height) {
      console.warn(`  warning: the title of a ${format} cover reaches into the top-left corner where CrazyGames puts its label`);
    }
    const lettering = await sharp(title.png).resize(titleWidth, titleHeight, { kernel: 'lanczos3' }).png().toBuffer();
    const haze = layout.haze ?? 0.5;
    if (haze > 0) layers.push({ input: titleHaze(width, height, box, haze, look?.darkHaze === true) });
    layers.push({ input: lettering, left: box.left, top: box.top });
  }

  // Opaque RGB: a cover has no transparency, and an alpha channel only makes the file larger.
  const composed = await sharp(base).composite(layers).png().toBuffer();
  return sharp(composed).removeAlpha().png({ compressionLevel: 9 }).toBuffer();
}
