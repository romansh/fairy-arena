import { defineConfig } from 'vite';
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

export default defineConfig(({ command }) => ({
  root: '.',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    target: 'es2020',
    minify: 'esbuild',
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
    headers: {
      'Content-Security-Policy': "frame-ancestors 'none'",
      'X-Frame-Options': 'DENY',
    },
  },
  preview: {
    headers: {
      'Content-Security-Policy': "frame-ancestors 'none'",
      'X-Frame-Options': 'DENY',
    },
  },
  plugins: [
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
}));
