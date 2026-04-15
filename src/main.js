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

// Director mode: D key shows best replay
document.addEventListener('keydown', (e) => {
  if (!game) return;

  if (e.key === 'd' || e.key === 'D') {
    if (!game.replayCamera.isActive && game.player && !game.player.isDead) {
      // fake wow event at player position
      game.replayCamera.start(game.player.position.clone(), 3000);
      game.replayOverlay.show('DIRECTOR MODE');
      setTimeout(() => game.replayOverlay.hide(), 3000);
    }
  }
  // ESC for pause hint
  if (e.key === 'Escape') {
    // future: pause menu
  }
});
