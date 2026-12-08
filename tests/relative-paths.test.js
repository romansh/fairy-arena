import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { build } from 'vite';
import { assetUrl } from '../src/utils/assetUrl.js';

const rootDir = fileURLToPath(new URL('..', import.meta.url));

describe('assetUrl', () => {
  it('builds the address on the base of the build', () => {
    expect(assetUrl('models/fairy.glb', './')).toBe('./models/fairy.glb');
    expect(assetUrl('audio/manifest.json', '/')).toBe('/audio/manifest.json');
    expect(assetUrl('game-tuning.json', '/games/fairy-arena/')).toBe('/games/fairy-arena/game-tuning.json');
  });

  it('drops a leading slash or "./", so a rooted path can not slip through', () => {
    expect(assetUrl('/models/fairy.glb', './')).toBe('./models/fairy.glb');
    expect(assetUrl('./models/fairy.glb', './')).toBe('./models/fairy.glb');
    expect(assetUrl('//models/fairy.glb', './')).toBe('./models/fairy.glb');
  });

  it('copes with a base that has no trailing slash or is missing', () => {
    expect(assetUrl('models/fan.glb', '/games/fairy-arena')).toBe('/games/fairy-arena/models/fan.glb');
    expect(assetUrl('models/fan.glb', '')).toBe('./models/fan.glb');
    expect(assetUrl('models/fan.glb', null)).toBe('./models/fan.glb');
  });

  it('uses the dev base under the test runner (Vite serves from "/" there)', () => {
    expect(assetUrl('models/fairy.glb')).toBe('/models/fairy.glb');
  });
});

// The portal serves the game from a sub-folder and forbids absolute paths ("Never use absolute
// paths, as they will fail to load"), so the built page and bundle must not contain one.
describe('the portal build uses relative paths only', () => {
  let html = '';
  let entry = '';
  let fileNames = [];

  beforeAll(async () => {
    vi.stubEnv('NODE_ENV', 'production'); // as `vite build` runs it; the test runner sets "test"
    const result = await build({
      root: rootDir,
      mode: 'crazygames',
      logLevel: 'silent',
      build: { write: false },
    });
    const output = (Array.isArray(result) ? result : [result]).flatMap((part) => part.output);
    fileNames = output.map((file) => file.fileName);
    html = String(output.find((file) => file.fileName === 'index.html')?.source ?? '');
    entry = String(output.find((file) => file.fileName === 'assets/index.js')?.code ?? '');
  }, 120000);

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it('builds the page and the bundle', () => {
    expect(html.length).toBeGreaterThan(1000);
    expect(entry.length).toBeGreaterThan(100000);
    expect(fileNames.some((name) => /^assets\/fredoka-latin-.*\.woff2$/.test(name))).toBe(true);
  });

  it('the page refers to its files relative to itself', () => {
    const attributes = [...html.matchAll(/\b(?:src|href|srcset|poster|action)\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]);
    const cssUrls = [...html.matchAll(/url\(\s*["']?([^"')\s]+)/gi)].map((match) => match[1]);
    const local = [...attributes, ...cssUrls].filter((value) => !/^(?:https?:)?\/\//i.test(value) && !/^(?:data|blob):/i.test(value));

    expect(local).toContain('./assets/index.js');
    expect(local).toContain('./favicon.svg');
    expect(local.some((value) => /^\.\/assets\/fredoka-latin-.*\.woff2$/.test(value))).toBe(true);
    expect(local.filter((value) => value.startsWith('/'))).toEqual([]);
    expect(local.filter((value) => !value.startsWith('./'))).toEqual([]);
  });

  it('the only external script is the portal SDK', () => {
    const external = [...html.matchAll(/\b(?:src|href)\s*=\s*["']((?:https?:)?\/\/[^"']+)["']/gi)].map((match) => match[1]);

    expect(external).toEqual(['https://sdk.crazygames.com/crazygames-sdk-v3.js']);
  });

  it('the bundle holds no rooted address of a game file', () => {
    const rooted = entry.match(/["'`]\/(?!\/)[\w.-]+(?:\/[\w.*-]+)*\.(?:glb|gltf|json|png|webp|jpg|svg|js|mjs|css|woff2?|ogg|mp3|wav|bin|ktx2)\b/g) ?? [];
    const rootedFolders = entry.match(/["'`]\/(?:models|audio|assets|arena-maps|concepts|__[\w-]+)(?:\/|["'`?])/g) ?? [];

    expect(rooted).toEqual([]);
    expect(rootedFolders).toEqual([]);
  });

  it('the game asks for its models and the audio manifest through the relative base', () => {
    for (const file of ['models/fairy.glb', 'models/cloud-head.glb', 'models/cloud-segment.glb', 'models/fan.glb', 'audio/manifest.json']) {
      expect(entry).toMatch(new RegExp(`\\w+\\(["']${file.replace(/[.]/g, '\\.')}["']\\)`));
    }
    // assetUrl's fallback and Vite's BASE_URL are both "./" in a build.
    expect(entry).not.toMatch(/BASE_URL\s*:\s*["']\/["']/);
  });

  it('the sound worker is found next to the bundle, not at the site root', () => {
    expect(entry).toMatch(/new URL\(["']SoundSynthesisWorker-[\w-]+\.js["'],\s*import\.meta\.url\)/);
    expect(entry).not.toMatch(/["']\/assets\/SoundSynthesisWorker/);
  });
});
