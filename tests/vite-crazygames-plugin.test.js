import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createServer } from 'vite';
import { CRAZYGAMES_SDK_URL, crazyGamesSdkPlugin } from '../vite.config.js';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const indexHtml = readFileSync(path.join(rootDir, 'index.html'), 'utf8');

const EXTERNAL_SCRIPT = /<script\b[^>]*\bsrc\s*=\s*["']?(?:https?:)?\/\/[^"'\s>]*/gi;
const externalScripts = (html) => [...html.matchAll(EXTERNAL_SCRIPT)].map((match) => match[0]);

describe('crazygames SDK vite plugin', () => {
  it('points at the CrazyGames SDK v3 script', () => {
    expect(CRAZYGAMES_SDK_URL).toBe('https://sdk.crazygames.com/crazygames-sdk-v3.js');
  });

  for (const mode of ['development', 'production', 'test', undefined]) {
    it(`leaves the HTML untouched in mode ${String(mode)}`, () => {
      const plugin = crazyGamesSdkPlugin(mode);

      expect(plugin.transformIndexHtml.handler(indexHtml)).toBe(indexHtml);
    });
  }

  it('the default index.html pulls in no portal SDK and no new external script', () => {
    expect(indexHtml).not.toContain('sdk.crazygames.com');
    // The only external script of the plain page is the pre-existing vibej.am jam widget.
    expect(externalScripts(indexHtml).map((tag) => tag.match(/https?:\/\/[^"'\s>]+|\/\/[^"'\s>]+/)[0])).toEqual([
      'https://vibej.am/2026/widget.js',
    ]);
  });

  it('injects the SDK script tag into <head> (prepended) in crazygames mode', () => {
    const plugin = crazyGamesSdkPlugin('crazygames');

    const result = plugin.transformIndexHtml.handler(indexHtml);

    expect(result.tags).toEqual([
      { tag: 'script', attrs: { src: CRAZYGAMES_SDK_URL }, injectTo: 'head-prepend' },
    ]);
  });

  it('removes the vibej.am widget in crazygames mode so the SDK is the only external script', () => {
    const plugin = crazyGamesSdkPlugin('crazygames');

    const { html, tags } = plugin.transformIndexHtml.handler(indexHtml);

    expect(html).not.toContain('vibej.am');
    expect(externalScripts(html)).toEqual([]);
    expect(tags).toHaveLength(1);
    // nothing else in the page was lost
    expect(html).toContain('/src/main.js');
    expect(html).toContain('id="game-canvas"');
    expect(html.length).toBeGreaterThan(indexHtml.length - 200);
  });

  it('runs before the other HTML plugins so their placeholders are still replaced', () => {
    expect(crazyGamesSdkPlugin('crazygames').transformIndexHtml.order).toBe('pre');
  });

  it('works through a real Vite server: SDK script in <head> before the game module, only in crazygames mode', async () => {
    const renderPage = async (mode) => {
      const server = await createServer({
        configFile: path.join(rootDir, 'vite.config.js'),
        root: rootDir,
        mode,
        logLevel: 'silent',
        cacheDir: path.join(os.tmpdir(), `fairy-arena-vite-test-${process.pid}-${mode}`),
        optimizeDeps: { noDiscovery: true, include: [] },
        server: { middlewareMode: true, open: false, hmr: false, watch: null },
        appType: 'custom',
      });
      try {
        return await server.transformIndexHtml('/', indexHtml);
      } finally {
        await server.close();
      }
    };

    const defaultPage = await renderPage('development');
    const portalPage = await renderPage('crazygames');

    expect(defaultPage).not.toContain('sdk.crazygames.com');
    expect(portalPage).toContain(`<script src="${CRAZYGAMES_SDK_URL}"></script>`);
    expect(portalPage).not.toContain('vibej.am');
    const head = portalPage.slice(portalPage.indexOf('<head>'), portalPage.indexOf('</head>'));
    expect(head.indexOf('sdk.crazygames.com')).toBeGreaterThan(-1);
    expect(head.indexOf('sdk.crazygames.com')).toBeLessThan(head.indexOf('/src/main.js'));
    // the startup placeholders are still substituted by the other plugin
    expect(portalPage).not.toContain('__FAIRY_ARENA_RUNTIME_TUNING_JSON__');
  }, 30_000);
});
