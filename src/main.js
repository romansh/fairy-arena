import { Game } from './core/Game.js';
import { loadRuntimeTuning } from './core/RuntimeTuning.js';
import { loadArenaConfig } from './core/ArenaConfig.js';
import { preloadModelLibrary } from './assets/ModelLibrary.js';

const canvas = document.getElementById('game-canvas');
canvas.width = window.innerWidth;
canvas.height = window.innerHeight;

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
