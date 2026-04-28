import { Game } from './core/Game.js';
import { loadRuntimeTuning } from './core/RuntimeTuning.js';
import { loadArenaConfig } from './core/ArenaConfig.js';
import { preloadModelLibrary } from './assets/ModelLibrary.js';

const canvas = document.getElementById('game-canvas');
const bootScreen = document.getElementById('boot-screen');
const GAME_SINGLETON_KEY = '__fairyArenaGameActive__';

function syncCanvasViewport() {
  const viewport = window.visualViewport;
  const width = Math.max(1, Math.round(viewport?.width ?? window.innerWidth ?? 1));
  const height = Math.max(1, Math.round(viewport?.height ?? window.innerHeight ?? 1));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

syncCanvasViewport();
window.addEventListener('resize', syncCanvasViewport, { passive: true });
window.addEventListener('orientationchange', syncCanvasViewport, { passive: true });
window.visualViewport?.addEventListener?.('resize', syncCanvasViewport, { passive: true });
window.visualViewport?.addEventListener?.('scroll', syncCanvasViewport, { passive: true });

let game;

function hideBootScreen() {
  if (!bootScreen) return;
  bootScreen.classList.add('hidden');
  setTimeout(() => {
    bootScreen.remove();
  }, 320);
}

async function bootstrap() {
  if (globalThis[GAME_SINGLETON_KEY]) return;
  globalThis[GAME_SINGLETON_KEY] = true;
  await preloadModelLibrary();
  const [runtimeTuning, arenaConfig] = await Promise.all([
    loadRuntimeTuning({ preferFile: true }),
    loadArenaConfig({ preferFile: true }),
  ]);
  game = new Game(canvas, { runtimeTuning, arenaConfig });
  game.start();
  hideBootScreen();
}

bootstrap().catch((error) => {
  globalThis[GAME_SINGLETON_KEY] = false;
  if (bootScreen) {
    bootScreen.textContent = 'The Fairy Arena failed to prepare for battle';
  }
  console.error(error);
});

if (import.meta.hot) {
  import.meta.hot.accept();
}
