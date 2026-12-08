import { preloadModelLibrary } from './assets/ModelLibrary.js';
import { Game } from './core/Game.js';
import { isWebGLUnavailableError, requestWebGLContext } from './core/Renderer.js';
import { loadRuntimeTuning } from './core/RuntimeTuning.js';
import { loadArenaConfig } from './core/ArenaConfig.js';
import { runBootSequence, waitForFirstPaint, waitForNextFrame } from './core/BootSequence.js';
import { BootScreen, BOOT_MESSAGES } from './ui/BootScreen.js';
import { getPlatform, getAnalytics } from './platform/index.js';
import { DEV_TOOLS, STATS } from './buildFlags.js';

const canvas = document.getElementById('game-canvas');
const bootScreen = new BootScreen(document.getElementById('boot-screen'));
const GAME_SINGLETON_KEY = '__fairyArenaGameActive__';

// Share of the loading bar per stage, roughly proportional to its duration.
const STAGE_WEIGHTS = {
  'setup-core': 6,
  models: 10,
  'setup-arena': 3,
  'setup-systems': 6,
  'setup-ui': 4,
  'setup-state': 2,
  world: 8,
  fairies: 6,
  shaders: 45,
  'first-frame': 4,
};
const BOTS_PER_TASK = 2;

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
let contextLost = false;

function watchGraphicsContext(renderer) {
  renderer.onContextLost(() => {
    contextLost = true;
    bootScreen.showMessage(BOOT_MESSAGES.contextLost);
  });
  renderer.onContextRestored(() => {
    bootScreen.showMessage(BOOT_MESSAGES.contextRestored);
  });
}

// Models download while the graphics start; the stage that needs them waits.
function startModelLoad() {
  const state = { fraction: 0, listener: null, promise: null };
  state.promise = preloadModelLibrary(undefined, {
    onProgress: (fraction) => {
      state.fraction = fraction;
      state.listener?.(fraction);
    },
  });
  return state;
}

function buildStages(setupSteps, modelLoad) {
  // The graphics start first, then wait for the models: the post-processing
  // shaders (9 of the 37 programs) compile while the models download and parse,
  // which takes that much off the shader warm-up after the arena is built.
  // The core step creates no arena objects, so the arena of a seeded run
  // (cover and video tools) stays the same.
  const coreStep = setupSteps.find((step) => step.id === 'core');
  const stages = [];
  if (coreStep) {
    stages.push({
      id: 'setup-core',
      label: 'Starting the graphics',
      run: () => {
        coreStep.run();
        watchGraphicsContext(game.renderer);
        game.renderer.precompilePostProcessing();
      },
    });
  }
  stages.push({
    id: 'models',
    label: 'Loading models',
    run: async ({ report }) => {
      report(modelLoad.fraction);
      modelLoad.listener = report;
      await modelLoad.promise;
      modelLoad.listener = null;
    },
  });

  for (const step of setupSteps) {
    if (step === coreStep) continue;
    stages.push({
      id: `setup-${step.id}`,
      label: 'Building the arena',
      run: () => step.run(),
    });
  }

  stages.push(
    {
      id: 'world',
      label: 'Building the arena',
      run: () => game.buildArena(),
    },
    {
      id: 'fairies',
      label: 'Summoning the fairies',
      run: async ({ report, yieldToBrowser }) => {
        game.createActors();
        const total = Math.max(1, game.getQueuedBotCount());
        while (game.createQueuedBots(BOTS_PER_TASK) > 0) {
          report(1 - game.getQueuedBotCount() / total);
          await yieldToBrowser();
        }
      },
    },
    {
      id: 'shaders',
      label: 'Warming up shaders',
      run: async ({ report, yieldToBrowser }) => {
        const ready = await game.warmUpRendering({ onProgress: report, yieldToBrowser });
        if (!ready) throw new Error('The WebGL context was lost while loading');
      },
    },
    {
      id: 'first-frame',
      label: 'Ready for battle',
      run: async () => {
        game.startLoop();
        // Wait until that first frame is on screen before fading out.
        await waitForNextFrame();
      },
    },
  );

  return stages.map((stage) => ({ ...stage, weight: STAGE_WEIGHTS[stage.id] ?? 2 }));
}

async function bootstrap() {
  if (globalThis[GAME_SINGLETON_KEY]) return;
  globalThis[GAME_SINGLETON_KEY] = true;

  mark('boot:start');
  // Portal SDK (a no-op outside the portal): loading starts now; init runs in the
  // background and the facade replays these calls once the SDK is ready.
  const platform = getPlatform();
  platform.loadingStart();
  platform.init();
  // Models download (and parse) while the loading screen gets painted.
  const modelLoad = startModelLoad();
  // Requesting the WebGL context before the first paint would block until the
  // page is connected to the GPU process; after it, getContext() is quick.
  await waitForFirstPaint(500);
  mark('boot:painted');

  // Fails fast (with advice on screen) when WebGL 2 is unavailable.
  const webglContext = requestWebGLContext(canvas);

  const [runtimeTuning, arenaConfig] = await Promise.all([
    loadRuntimeTuning({
      preferFile: false,
      allowStoredOverrides: DEV_TOOLS && Boolean(import.meta.env?.DEV),
    }),
    loadArenaConfig({
      preferFile: false,
      allowStoredOverrides: DEV_TOOLS && Boolean(import.meta.env?.DEV),
    }),
  ]);

  game = new Game(canvas, {
    runtimeTuning,
    arenaConfig,
    webglContext,
    stagedSetup: true,
  });

  let lastStageId = null;
  await runBootSequence(buildStages(game.getSetupSteps(), modelLoad), {
    onUpdate: ({ stageId, label, progress }) => {
      if (stageId !== lastStageId) {
        lastStageId = stageId;
        mark(`boot:${stageId}`);
      }
      bootScreen.update(label, progress);
    },
  });
  bootScreen.hide();
  mark('boot:done');
  platform.loadingStop();
  getAnalytics().track('boot_loaded', { ms: Math.round(performance.now()) });
}

// User-timing marks for load profiling (visible in DevTools > Performance); part of the statistics.
function mark(name) {
  if (!STATS) return;
  try {
    performance.mark(name);
  } catch {
    // Ignore: marks are diagnostics only.
  }
}

bootstrap().catch((error) => {
  globalThis[GAME_SINGLETON_KEY] = false;
  console.error(error);
  getPlatform().loadingStop();
  const webglUnavailable = isWebGLUnavailableError(error);
  getAnalytics().track('boot_failed', { reason: contextLost ? 'context-lost' : (webglUnavailable ? 'no-webgl' : 'error') });
  if (contextLost) return; // the context-loss message is already showing
  bootScreen.showMessage(webglUnavailable ? BOOT_MESSAGES.webglUnavailable : BOOT_MESSAGES.loadFailed);
});

if (import.meta.hot) {
  import.meta.hot.accept();
}
