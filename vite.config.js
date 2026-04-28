import { defineConfig } from 'vite';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const tuningFilePath = path.join(rootDir, 'public', 'game-tuning.json');
const arenaConfigFilePath = path.join(rootDir, 'public', 'arena-config.json');
const arenaMapsDir = path.join(rootDir, 'public', 'arena-maps');

// Unique hash baked into every production build so browsers always re-fetch
// public/ model assets after a deploy, regardless of CDN cache-control headers.
const MODEL_BUILD_HASH = crypto.randomBytes(4).toString('hex');

export default defineConfig({
  root: '.',
  publicDir: 'public',
  define: {
    // Injected at build time; allows ModelLibrary to cache-bust GLB requests.
    __MODEL_BUILD_HASH__: JSON.stringify(MODEL_BUILD_HASH),
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
    minify: 'esbuild',
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Keep chunk boundaries on external modules only so internal cyclic
          // imports cannot produce circular chunk warnings.
          const moduleId = id.replace(/\\/g, '/');
          if (
            moduleId.includes('/node_modules/three/examples/jsm/postprocessing/')
            || moduleId.includes('/node_modules/three/examples/jsm/shaders/')
          ) {
            return 'three-fx';
          }
          if (
            moduleId.includes('/node_modules/three/examples/jsm/loaders/')
            || moduleId.includes('/node_modules/three/examples/jsm/libs/')
            || moduleId.includes('/node_modules/three/examples/jsm/utils/')
          ) {
            return 'three-extras';
          }
          if (moduleId.includes('/node_modules/three/')) return 'three-core';
          if (moduleId.includes('/node_modules/')) return 'vendor';
          return undefined;
        },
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
});
