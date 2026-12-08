// Script that runs in the page before any game code (Page.addScriptToEvaluateOnNewDocument).
//  - Math.random becomes a seeded generator: the arena places its balloon trees at random on every
//    load, and the covers are composed against one particular layout, so the layout has to repeat.
//  - Game.prototype.startLoop is wrapped to publish the game object as window.__game (the dev
//    server serves /src/core/Game.js as the same module instance the game itself imports).
export function pageInitSource(arenaSeed = 20261206) {
  return `(() => {
    let s = ${Number(arenaSeed) | 0};
    Math.random = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    import('/src/core/Game.js').then((module) => {
      for (const name of ['start', 'startLoop']) {
        const original = module.Game.prototype[name];
        if (typeof original !== 'function') continue;
        module.Game.prototype[name] = function (...args) { window.__game = this; return original.apply(this, args); };
      }
    });
  })();`;
}

/** Resolves once the game is up and the loading screen has faded. */
export async function waitForGame(browser, { timeoutMs = 60000 } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const ready = await browser.evaluate(`!!window.__game && document.getElementById('boot-screen')?.classList.contains('hidden')`).catch(() => false);
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('The game did not finish loading (is the URL a Vite dev server of this repo, and does headless Chrome get a WebGL 2 context?)');
}
