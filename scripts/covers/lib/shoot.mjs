// One cover = one staged frame of the running game, captured and composed.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sleep } from './cdp.mjs';
import { composeCover, FORMATS } from './compose.mjs';

const read = (name) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');

/** Loads the staging helpers and the scenes into the page (again after every page load). */
export async function installStage(browser) {
  await browser.evaluate(read('./stage-page.js'));
  await browser.evaluate(read('./scenes-page.js'));
}

/**
 * Stages `variant.scene` for `format`, renders it `supersample` times larger than the cover and
 * returns { render, cover, passes } as PNG buffers (render = the untouched game frame, passes =
 * the extra frames a look needs: subjects, figures, effects).
 */
export async function shootCover(browser, variant, format, { supersample = 2 } = {}) {
  const { width, height } = FORMATS[format];
  await browser.setViewport(width * supersample, height * supersample, 1);
  await sleep(250); // the page resizes its canvas on the resize event
  const stage = `(() => {
    const C = window.__cover;
    if (!window.__coverScenes?.[${JSON.stringify(variant.scene)}]) throw new Error('unknown scene ${variant.scene}');
    C.begin(${Number(variant.seed) | 0}, { supersample: ${supersample} });
    C.mood(${JSON.stringify(variant.mood ?? 'day')});
    window.__coverScenes[${JSON.stringify(variant.scene)}](${JSON.stringify(format)});
    C.cloudFace(${JSON.stringify(variant.cloudFace ?? 'full')});
    C.render();
    return [window.innerWidth, window.innerHeight];
  })()`;
  const size = await browser.evaluate(stage);
  if (size[0] !== width * supersample || size[1] !== height * supersample) {
    throw new Error(`The page is ${size.join('x')}, expected ${width * supersample}x${height * supersample}`);
  }
  await sleep(150);
  // Second pass: the first render after a resize has only just re-created the bloom buffers.
  await browser.evaluate(`(() => { window.__cover.camera(window.__cover.lastView); window.__cover.render(); return true; })()`);
  await sleep(120);
  const render = await browser.screenshot();
  const layout = variant.layout?.[format] ?? {};
  // Extra passes of the same frame for covers whose look treats the characters apart from the room.
  const look = variant.look ?? null;
  const passes = {};
  if (look) {
    const evaluate = (body) => browser.evaluate(`(() => { const C = window.__cover; ${body}; return true; })()`);
    // The characters in the game's own light, when the room was shot in another one.
    if (look.figures === 'day' && (variant.mood ?? 'day') !== 'day') {
      await evaluate(`C.mood('day'); C.camera(C.lastView); C.render()`);
      await sleep(150);
      passes.figures = await browser.screenshot();
    }
    // The characters as a cut-out (white on black).
    await evaluate(`C.renderSubjects(${JSON.stringify({ cloud: look.cloudIsSubject === true })})`);
    await sleep(150);
    passes.subjects = await browser.screenshot();
    await evaluate(`C._afterSubjects?.()`);
    // The shots alone on black.
    if (look.effects) {
      await evaluate(`C.renderEffects()`);
      await sleep(150);
      passes.effects = await browser.screenshot();
    }
  }
  const cover = await composeCover(render, format, { ...layout, look }, undefined, passes);
  return { render, cover, passes };
}
