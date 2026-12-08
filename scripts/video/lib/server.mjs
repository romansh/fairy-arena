// The Vite dev server the game is recorded from (the game's default, non-portal mode).
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * @param {object} options
 * @param {string} options.root  the checkout to serve (its own vite.config.js is used)
 * @param {number} options.port
 */
export async function startDevServer({ root, port }) {
  const configFile = path.join(root, 'vite.config.js');
  if (!existsSync(configFile)) throw new Error(`No vite.config.js in ${root}: --root must point at a checkout of the game`);
  // Vite from the served checkout when it has one (its config was written for that version).
  const local = path.join(root, 'node_modules/vite/dist/node/index.js');
  const { createServer } = await import(existsSync(local) ? pathToFileURL(local).href : 'vite');
  const server = await createServer({
    root,
    configFile,
    // Its own dependency cache: a second server on the project's default cache would fight with
    // a dev server the developer has open.
    cacheDir: path.join(os.tmpdir(), 'fairy-arena-video-vite-cache'),
    logLevel: 'warn',
    clearScreen: false,
    // No hot reload: a source file saved in the checkout during a take would reload the page
    // in the middle of the flight.
    server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false },
  });
  await server.listen();
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}
