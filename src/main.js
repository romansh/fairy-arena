import { Game } from './core/Game.js';
import { loadRuntimeTuning } from './core/RuntimeTuning.js';
import { loadArenaConfig } from './core/ArenaConfig.js';
import { preloadModelLibrary } from './assets/ModelLibrary.js';

const canvas = document.getElementById('game-canvas');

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

async function bootstrap() {
  await preloadModelLibrary();
  const [runtimeTuning, arenaConfig] = await Promise.all([
    loadRuntimeTuning({ preferFile: true }),
    loadArenaConfig({ preferFile: true }),
  ]);
  game = new Game(canvas, { runtimeTuning, arenaConfig });
  game.start();
}

bootstrap();
