#!/usr/bin/env node
// Renders the CrazyGames cover variants from the running game.
//
//   node scripts/covers/render.mjs                    all variants, all three sizes
//   node scripts/covers/render.mjs --only=A-cloud     one variant (comma-separated ids)
//   node scripts/covers/render.mjs --formats=portrait one size (landscape, portrait, square)
//
// Options:
//   --out=<dir>        where the covers go              (default marketing/crazygames/covers)
//   --ss=<n>           supersampling: the game is rendered n times larger than the cover (default 2)
//   --jpeg[=<quality>] write JPEG instead of PNG        (quality default 94)
//   --renders          also keep the untouched game frames (<name>.render.png)
//   --no-overview      skip overview.jpg (all covers on one sheet)
//   --title            also write the lettering alone, on a transparent background
//   --url=<url>        use a Vite dev server that is already running instead of starting one
//   --root=<dir>       serve the game from another checkout (default: this repository)
//   --port=<n>         port of the dev server started here (default 5190)
//   --cdp-port=<n>     Chrome debugging port            (default 9551)
//
// How it works: a Vite dev server serves the game, headless Chrome (with the GPU) loads it,
// lib/stage-page.js freezes the game and poses its own objects, the frame is captured and
// lib/compose.mjs adds the grade, the vignette and the title. See marketing/crazygames/covers/README.md.

import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ARENA_SEED, FIRST_SET, VARIANTS } from './covers.config.mjs';
import { launch } from './lib/cdp.mjs';
import { FORMATS } from './lib/compose.mjs';
import { pageInitSource, waitForGame } from './lib/page-init.mjs';
import { installStage, shootCover } from './lib/shoot.mjs';
import { buildTitle } from './lib/title.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function parseArgs(argv) {
  const options = {};
  for (const arg of argv) {
    const match = /^--([a-z-]+)(?:=(.*))?$/.exec(arg);
    if (!match) throw new Error(`Unknown argument: ${arg}`);
    options[match[1]] = match[2] ?? true;
  }
  return options;
}

const list = (value) => String(value).split(',').map((item) => item.trim()).filter(Boolean);

async function startDevServer({ root, port }) {
  const { createServer } = await import('vite');
  const server = await createServer({
    root,
    configFile: path.join(root, 'vite.config.js'),
    // Its own dependency cache: a second server on the project's default cache would fight with
    // a dev server the developer has open.
    cacheDir: path.join(os.tmpdir(), 'fairy-arena-covers-vite-cache'),
    logLevel: 'warn',
    clearScreen: false,
    server: { host: '127.0.0.1', port, strictPort: true, open: false },
  });
  await server.listen();
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}

/** All covers on one sheet: a row per variant, the three sizes at the same height. */
async function writeOverview(files, target) {
  const rowHeight = 300;
  const gap = 14;
  const order = ['landscape', 'portrait', 'square'];
  const rows = [...new Set(files.map((file) => file.id))];
  const widthOf = (format) => Math.round((rowHeight * FORMATS[format].width) / FORMATS[format].height);
  const formats = order.filter((format) => files.some((file) => file.format === format));
  const sheetWidth = formats.reduce((sum, format) => sum + widthOf(format) + gap, gap);
  const sheetHeight = rows.length * (rowHeight + gap) + gap;
  const layers = [];
  for (const file of files) {
    let left = gap;
    for (const format of formats) {
      if (format === file.format) break;
      left += widthOf(format) + gap;
    }
    layers.push({
      input: await sharp(file.buffer).resize(widthOf(file.format), rowHeight).toBuffer(),
      left,
      top: gap + rows.indexOf(file.id) * (rowHeight + gap),
    });
  }
  await sharp({ create: { width: sheetWidth, height: sheetHeight, channels: 3, background: '#1b1230' } })
    .composite(layers)
    .jpeg({ quality: 90 })
    .toFile(target);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(options.out ?? path.join(REPO_ROOT, 'marketing/crazygames/covers'));
  const supersample = Number(options.ss ?? 2);
  if (!(supersample >= 1 && supersample <= 3)) throw new Error('--ss must be between 1 and 3');
  const jpegQuality = options.jpeg === true ? 94 : Number(options.jpeg ?? 0);
  if (options.jpeg && !(jpegQuality >= 92 && jpegQuality <= 100)) throw new Error('--jpeg quality must be 92..100 (CrazyGames wants covers without compression artefacts)');

  const variants = options.only ? list(options.only).map((id) => {
    const known = [...VARIANTS, ...FIRST_SET];
    const variant = known.find((candidate) => candidate.id === id || candidate.scene === id);
    if (!variant) throw new Error(`No variant "${id}". Known: ${known.map((candidate) => candidate.id).join(', ')}`);
    return variant;
  }) : VARIANTS;
  const formats = options.formats ? list(options.formats) : Object.keys(FORMATS);
  for (const format of formats) if (!FORMATS[format]) throw new Error(`No format "${format}". Known: ${Object.keys(FORMATS).join(', ')}`);

  mkdirSync(outDir, { recursive: true });
  let devServer = null;
  let browser = null;
  try {
    let url = options.url;
    if (!url) {
      devServer = await startDevServer({ root: path.resolve(options.root ?? REPO_ROOT), port: Number(options.port ?? 5190) });
      url = devServer.url;
    }
    console.log(`game: ${url}`);

    browser = await launch({ port: Number(options['cdp-port'] ?? 9551) });
    const pageErrors = [];
    browser.onEvent((message) => {
      if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params.exceptionDetails;
        pageErrors.push(details?.exception?.description?.split('\n')[0] ?? details?.text ?? 'unknown page error');
      }
    });
    await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: pageInitSource(ARENA_SEED) });
    await browser.send('Page.navigate', { url });
    await waitForGame(browser);
    const gpu = await browser.evaluate(`(() => {
      const gl = window.__game.renderer.renderer?.getContext?.() ?? document.querySelector('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown';
    })()`).catch(() => 'unknown');
    console.log(`WebGL: ${gpu}`);
    if (/swiftshader|llvmpipe|software/i.test(gpu)) console.warn('  software rendering: the covers will be slow to render (set COVER_CHROME_GL_ARGS for this machine)');
    await installStage(browser);

    const written = [];
    for (const variant of variants) {
      for (const format of formats) {
        const { width, height } = FORMATS[format];
        const { render, cover, passes } = await shootCover(browser, variant, format, { supersample });
        const base = `${variant.id}-${format}-${width}x${height}`;
        const file = path.join(outDir, jpegQuality ? `${base}.jpg` : `${base}.png`);
        const buffer = jpegQuality ? await sharp(cover).jpeg({ quality: jpegQuality, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer() : cover;
        writeFileSync(file, buffer);
        if (options.renders) writeFileSync(path.join(outDir, `${base}.render.png`), render);
        if (options.renders) for (const [name, frame] of Object.entries(passes)) writeFileSync(path.join(outDir, `${base}.${name}.png`), frame);
        written.push({ id: variant.id, format, buffer: cover });
        console.log(`  ${path.relative(process.cwd(), file)}  ${(buffer.length / 1024).toFixed(0)} kB`);
      }
    }

    if (!options['no-overview'] && written.length > 1) {
      const overview = path.join(outDir, 'overview.jpg');
      await writeOverview(written, overview);
      console.log(`  ${path.relative(process.cwd(), overview)}`);
    }
    if (options.title) {
      const title = await buildTitle();
      const file = path.join(outDir, 'fairy-arena-title.png');
      writeFileSync(file, title.png);
      console.log(`  ${path.relative(process.cwd(), file)}  ${title.width}x${title.height}`);
    }
    if (pageErrors.length) console.warn(`page errors while rendering:\n  ${[...new Set(pageErrors)].join('\n  ')}`);
  } finally {
    await browser?.close().catch(() => {});
    await devServer?.close().catch(() => {});
  }
}

main().then(() => process.exit(0), (error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
