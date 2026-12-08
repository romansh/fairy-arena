import { defineConfig, loadEnv } from 'vite';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const tuningFilePath = path.join(rootDir, 'public', 'game-tuning.json');
const arenaConfigFilePath = path.join(rootDir, 'public', 'arena-config.json');
const arenaMapsDir = path.join(rootDir, 'public', 'arena-maps');

async function loadJsonString(filePath, fallbackObject) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.stringify(JSON.parse(raw));
  } catch {
    return JSON.stringify(fallbackObject);
  }
}

export const CRAZYGAMES_SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';

const OFF_VALUES = new Set(['0', 'false', 'off', 'no']);

/**
 * Build switches behind src/buildFlags.js. The developer tools and the statistics are on in every
 * mode except the portal build (`--mode crazygames`), which ships without the developer / admin
 * code and without statistics. FA_DEV_TOOLS / FA_STATS (process environment or an `.env` file of
 * the mode) override either way, e.g. `FA_STATS=1 npm run build:crazygames` for a portal build
 * that keeps the funnel and the `?perf=1` monitor. Setting VITE_ANALYTICS_URL (the beacon) turns
 * statistics on as well.
 * Ads are on in every mode; FA_ADS=0 builds a game that never offers or requests one
 * (`npm run build:crazygames:basic`, the build for the portal's Basic Launch stage).
 */
export function resolveBuildFlags(mode, env = {}) {
  const portal = mode === 'crazygames';
  const flag = (name, fallback) => {
    const raw = env[name];
    if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
    return !OFF_VALUES.has(String(raw).trim().toLowerCase());
  };
  return {
    devTools: flag('FA_DEV_TOOLS', !portal),
    stats: flag('FA_STATS', !portal || String(env.VITE_ANALYTICS_URL ?? '').trim() !== ''),
    ads: flag('FA_ADS', true),
  };
}

/**
 * `--mode crazygames` builds / serves the portal flavour: the CrazyGames SDK script is added to
 * <head> (it must load before the game code) and the vibej.am jam widget is left out, because
 * the portal allows no external requests other than the SDK. Every other mode leaves the HTML
 * untouched, so the default build and dev server request nothing from the network.
 * The game finds the SDK at runtime through window.CrazyGames, so no other switch is needed.
 */
export function crazyGamesSdkPlugin(mode) {
  return {
    name: 'crazygames-sdk',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (mode !== 'crazygames') return html;
        const withoutJamWidget = html.replace(/[ \t]*<script\b[^>]*\bsrc=["']https?:\/\/vibej\.am\/[^"']*["'][^>]*>\s*<\/script>[ \t]*\r?\n?/gi, '');
        return {
          html: withoutJamWidget,
          // 'head-prepend': a classic blocking script in <head>, before the module script of the game
          tags: [{ tag: 'script', attrs: { src: CRAZYGAMES_SDK_URL }, injectTo: 'head-prepend' }],
        };
      },
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const buildFlags = resolveBuildFlags(mode, { ...loadEnv(mode, rootDir, ['FA_', 'VITE_']), ...process.env });
  return {
  root: '.',
  // Relative addresses in every build: a portal serves the game from a sub-folder and allows no
  // absolute paths ("/assets/index.js" would point at the portal's root). The dev server ignores
  // a relative base and serves from "/". The game's own requests follow it through
  // src/utils/assetUrl.js.
  base: './',
  publicDir: 'public',
  define: {
    __FA_DEV_TOOLS__: JSON.stringify(buildFlags.devTools),
    __FA_STATS__: JSON.stringify(buildFlags.stats),
    __FA_ADS__: JSON.stringify(buildFlags.ads),
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
    minify: 'esbuild',
    // One bundle on purpose (below): about 1.27 MB, 350 KB gzip, half of it three.js. Split into a
    // three.js chunk and a game chunk it loaded no faster (headless Chrome, 10 and 3 Mbit/s, cold
    // cache, 2026-12-08: the start-up time goes to building the scene and warming up the shaders,
    // not to the download), so the default 500 KB warning only adds noise to every build.
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        entryFileNames: 'assets/index.js',
      },
    },
  },
    server: {
      port: 3000,
      open: true,
      headers: {},
    },
    preview: {
      headers: {},
    },
  plugins: [
    crazyGamesSdkPlugin(mode),
    {
      name: 'inline-startup-config',
      transformIndexHtml: {
        order: 'pre',
        async handler(html) {
          const [runtimeTuningJson, arenaConfigJson] = await Promise.all([
            loadJsonString(tuningFilePath, {}),
            loadJsonString(arenaConfigFilePath, {}),
          ]);
          const modelCacheTag = command === 'serve' ? `${Date.now()}` : '';
          const modelCacheQuerySuffix = modelCacheTag ? `?v=${encodeURIComponent(modelCacheTag)}` : '';

          return html
            .replaceAll('__FAIRY_ARENA_RUNTIME_TUNING_JSON__', runtimeTuningJson)
            .replaceAll('__FAIRY_ARENA_ARENA_CONFIG_JSON__', arenaConfigJson)
            .replaceAll('__FAIRY_MODEL_CACHE_TAG_JSON__', JSON.stringify(modelCacheTag))
            .replaceAll('__FAIRY_MODEL_CACHE_QUERY_SUFFIX__', modelCacheQuerySuffix);
        },
      },
    },
    {
      name: 'runtime-tuning-save',
      configureServer(server) {
        server.middlewares.use('/__runtime-tuning', async (req, res) => {
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.end('Method Not Allowed');
            return;
          }

          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });

          req.on('end', async () => {
            try {
              const parsed = JSON.parse(body || '{}');
              await fs.writeFile(tuningFilePath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
              res.setHeader('Content-Type', 'application/json');
              res.end('{"ok":true}');
            } catch (error) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: error.message }));
            }
          });
        });

        server.middlewares.use('/__arena-map', async (req, res) => {
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.end('Method Not Allowed');
            return;
          }

          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });

          req.on('end', async () => {
            try {
              const parsed = JSON.parse(body || '{}');
              const filename = String(parsed.filename || '').replace(/[^a-z0-9._-]/gi, '-').replace(/-+/g, '-');
              if (!filename.endsWith('.json')) {
                throw new Error('filename must end with .json');
              }
              await fs.mkdir(arenaMapsDir, { recursive: true });
              const outputPath = path.join(arenaMapsDir, path.basename(filename));
              await fs.writeFile(outputPath, `${JSON.stringify(parsed.payload ?? {}, null, 2)}\n`, 'utf8');
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: true, file: `/arena-maps/${path.basename(filename)}` }));
            } catch (error) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: error.message }));
            }
          });
        });

        server.middlewares.use('/__arena-config', async (req, res) => {
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.end('Method Not Allowed');
            return;
          }

          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });

          req.on('end', async () => {
            try {
              const parsed = JSON.parse(body || '{}');
              await fs.writeFile(arenaConfigFilePath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
              res.setHeader('Content-Type', 'application/json');
              res.end('{"ok":true}');
            } catch (error) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: error.message }));
            }
          });
        });

        server.middlewares.use('/__arena-maps', async (_req, res) => {
          try {
            await fs.mkdir(arenaMapsDir, { recursive: true });
            const entries = await fs.readdir(arenaMapsDir, { withFileTypes: true });
            const maps = await Promise.all(entries
              .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
              .map(async (entry) => {
                const stats = await fs.stat(path.join(arenaMapsDir, entry.name));
                return {
                  file: entry.name,
                  label: `${entry.name.replace(/\.json$/i, '')} (${new Date(stats.mtimeMs).toLocaleString('sv-SE').replace(' ', ' ')})`,
                  updatedAt: new Date(stats.mtimeMs).toISOString(),
                };
              }));
            maps.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, maps }));
          } catch (error) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: error.message, maps: [] }));
          }
        });
      },
    },
  ],
};
});
