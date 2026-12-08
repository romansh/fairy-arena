// Addresses of the game's own files (models, audio, JSON). A portal serves the game from a
// sub-folder and allows no absolute paths: "/models/fairy.glb" would point at the portal's own
// root and fail to load. So every address is built on Vite's base (vite.config.js: base './'):
// "./" in a build, i.e. relative to index.html wherever it is hosted, and "/" on the dev server.

const BASE_URL = readBaseUrl();

function readBaseUrl() {
  try {
    const base = import.meta.env.BASE_URL;
    if (typeof base === 'string' && base !== '') return base;
  } catch {
    // Not under Vite (a Node script importing a module): relative addresses.
  }
  return './';
}

/**
 * The address of a file of the game: `assetUrl('models/fairy.glb')` is './models/fairy.glb' in a
 * build. A leading "/" or "./" of the path is dropped, so a rooted path can not slip through.
 * @param {string} path  path from the game's root folder (where index.html is)
 * @param {string} [base]  for tests; the build's base otherwise
 */
export function assetUrl(path, base = BASE_URL) {
  const cleanPath = String(path ?? '').replace(/^(?:\.?\/)+/, '');
  const prefix = typeof base === 'string' && base !== '' ? base : './';
  return `${prefix.endsWith('/') ? prefix : `${prefix}/`}${cleanPath}`;
}
