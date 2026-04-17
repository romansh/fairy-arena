import { Game } from './core/Game.js';
import { loadRuntimeTuning } from './core/RuntimeTuning.js';
import { preloadModelLibrary } from './assets/ModelLibrary.js';

const canvas = document.getElementById('game-canvas');
canvas.width = window.innerWidth;
canvas.height = window.innerHeight;

let game;

async function bootstrap() {
  await preloadModelLibrary();
  const runtimeTuning = await loadRuntimeTuning();
  game = new Game(canvas, { runtimeTuning });
  game.start();
}

bootstrap();
