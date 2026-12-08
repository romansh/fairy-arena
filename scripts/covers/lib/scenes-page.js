// Runs inside the game page after stage-page.js. The four cover scenes, each staged for one of the
// three formats ('landscape' 16:9, 'portrait' 2:3, 'square' 1:1). A scene is composed in screen
// space - C.at(depth, x, y) with x / y in -1..1 of the frame - so every format gets its own framing
// of the same moment instead of a crop.
(() => {
  const C = window.__cover;

  const pick = (table, format) => table[format];
  // The frame of a shot that is shown: late enough for the tracer to have its colour (a fresh one is
  // white-hot against the light arena), early enough for the muzzle flash and the sparks to be there.
  const SHOT_FRAME = [0.05, { beam: 0.062, tracer: 0.058 }];
  // The same for a shot fired right in front of the camera: its glow fills more of the frame, so a
  // slightly later frame is taken, where it has thinned into a shaft.
  const CLOSE_SHOT_FRAME = [0.07, { beam: 0.0815, tracer: 0.058 }];
  const on = (spec) => C.at(...spec);
  const rim = (degrees, radius, height) => [Math.sin((degrees * Math.PI) / 180) * radius, height, Math.cos((degrees * Math.PI) / 180) * radius];

  /** Scene 1: the cloud. The mascot up close, an enemy knocked into it, one already riding its tail. */
  function cloud(format) {
    const { enemies } = C.roster();
    const view = pick({
      landscape: { pos: rim(90, 33, 9.2), look: [0, 12.2, 0], fov: 40 },
      portrait: { pos: rim(90, 33, 9.2), look: [0, 12.8, 0], fov: 52 },
      square: { pos: rim(90, 33, 9.2), look: [0, 12.4, 0], fov: 46 },
    }, format);
    const L = pick({
      landscape: { cloud: [10.5, 0.42, -0.1], cloudFace: [3, -0.2, -0.1], tail: [[12.6, 0.82, 0.14]], enemy: [9.4, -0.03, -0.3], knockFrom: [7.4, -0.24, -0.56], player: [6.4, -0.52, -0.97] },
      portrait: { cloud: [14, 0.14, -0.12], cloudFace: [3, -0.3, -0.3], tail: [[16.4, 0.74, 0.02]], enemy: [11.5, -0.08, -0.5], knockFrom: [9.0, -0.38, -0.7], player: [5.6, -0.52, -0.95] },
      square: { cloud: [12, 0.32, -0.3], cloudFace: [3, -0.25, -0.3], tail: [[14.4, -0.3, 0.16]], enemy: [10.4, -0.2, -0.54], knockFrom: [8.0, -0.48, -0.72], player: [5.0, -0.6, -0.95] },
    }, format);
    C.camera(view);
    const cloudPos = on(L.cloud);
    C.cloud({ pos: cloudPos, faceTo: on(L.cloudFace), riders: L.tail.map((_, i) => enemies[1 + i]), tail: L.tail.map(on) });
    const enemyPos = on(L.enemy);
    C.fairy(enemies[0], { pos: enemyPos, faceTo: on(L.knockFrom), vel: [cloudPos[0] - enemyPos[0], 0.6, cloudPos[2] - enemyPos[2]].map((v) => v * 2.4), wing: 2.4 });
    C.knock(enemies[0], { from: on(L.knockFrom), bend: 0.2 });
    C.fairy('player', { pos: on(L.player), faceTo: enemies[0], vel: [-2, 0.6, -2.4], wing: 1.0 });
    C.cloud({ pos: cloudPos, faceTo: on(L.cloudFace), lookAt: enemies[0] });
    C.shot({ from: 'player', to: enemies[0], player: true });
    C.settle(...CLOSE_SHOT_FRAME);
    C.camera(view);
  }

  /** Scene 2: the hero. Over the shoulder of the player's fairy, as in play: enemies ahead, one just hit and flying off towards the cloud. */
  function hero(format) {
    const { enemies, allies } = C.roster();
    const view = pick({
      landscape: { pos: rim(60, 33, 10.5), look: [0, 11.8, 0], fov: 48 },
      portrait: { pos: rim(60, 33, 10.5), look: [0, 12.8, 0], fov: 58 },
      square: { pos: rim(60, 33, 10.5), look: [0, 12.2, 0], fov: 52 },
    }, format);
    const L = pick({
      landscape: { player: [5.0, -0.52, -0.84], enemy: [9.0, 0.16, -0.16], knockFrom: [8.2, -0.08, -0.3], cloud: [15, 0.6, 0.06], enemy2: [12, 0.3, -0.62], ally: [9, -0.86, -0.56] },
      portrait: { player: [5.2, -0.2, -0.84], enemy: [9.5, 0.3, -0.24], knockFrom: [8.6, -0.06, -0.36], cloud: [17, 0.3, 0.08], enemy2: [12.5, 0.62, -0.5], ally: [11, -0.7, -0.42] },
      square: { player: [5.1, -0.28, -0.84], enemy: [9.5, 0.22, -0.14], knockFrom: [8.6, -0.04, -0.28], cloud: [17, 0.5, 0.12], enemy2: [12, 0.68, -0.54], ally: [10.5, -0.78, -0.46] },
    }, format);
    C.camera(view);
    const cloudPos = on(L.cloud);
    C.cloud({ pos: cloudPos, faceTo: on(L.player) });
    const enemyPos = on(L.enemy);
    C.fairy(enemies[0], { pos: enemyPos, faceTo: on(L.player), vel: [cloudPos[0] - enemyPos[0], 1.2, cloudPos[2] - enemyPos[2]].map((v) => v * 1.6), wing: 2.4 });
    C.knock(enemies[0], { from: on(L.knockFrom), bend: 0.1 });
    C.fairy('player', { pos: on(L.player), faceTo: enemies[0], vel: [0, 0.5, 0], wing: 0.6 });
    C.fairy(enemies[1], { pos: on(L.enemy2), faceTo: 'player', vel: [0, 0.4, 0], wing: 0.3 });
    C.fairy(allies[0], { pos: on(L.ally), faceTo: enemies[1], vel: [0, 0.5, 0], wing: 1.9 });
    C.cloud({ pos: cloudPos, faceTo: on(L.player), lookAt: enemies[0] });
    C.shot({ from: 'player', to: enemies[0], player: true });
    C.settle(...CLOSE_SHOT_FRAME);
    C.camera(view);
  }

  /** Scene 3: versus. Cyan against orange, face to face, the cloud waiting between them for whoever gets pushed in. */
  function versus(format) {
    const { enemies, allies } = C.roster();
    const view = pick({
      landscape: { pos: rim(300, 33, 9.6), look: [0, 11.8, 0], fov: 44 },
      portrait: { pos: rim(300, 33, 9.6), look: [0, 12.8, 0], fov: 56 },
      square: { pos: rim(300, 33, 9.6), look: [0, 12.2, 0], fov: 50 },
    }, format);
    const L = pick({
      landscape: { cloud: [18, 0.0, -0.04], miss: [4.2, -0.97, -0.4], left: [[5.2, -0.58, -0.88], [9.5, -0.86, -0.2]], right: [[5.2, 0.58, -0.76], [9.5, 0.86, -0.26]] },
      portrait: { cloud: [15, 0.0, 0.0], miss: [4.4, -0.97, -0.5], left: [[5.6, -0.5, -0.9], [10, -0.72, -0.44]], right: [[5.6, 0.5, -0.9], [10, 0.72, -0.44]] },
      square: { cloud: [18, 0.0, -0.2], miss: [4.3, -0.97, -0.4], left: [[5.4, -0.54, -0.88], [9.8, -0.8, -0.36]], right: [[5.4, 0.54, -0.82], [9.8, 0.8, -0.36]] },
    }, format);
    C.camera(view);
    const cloudPos = on(L.cloud);
    C.cloud({ pos: cloudPos, faceTo: C.at(0.5, 0, 0) });
    const lefts = ['player', allies[0]];
    const rights = [enemies[0], enemies[1]];
    L.left.forEach((spec, i) => C.fairy(lefts[i], { pos: on(spec), faceTo: on(L.right[i]), vel: [0, 0.6, 0], wing: 0.8 + i }));
    L.right.forEach((spec, i) => C.fairy(rights[i], { pos: on(spec), faceTo: on(L.left[i]), vel: [0, 0.6, 0], wing: 2.0 + i }));
    C.cloud({ pos: cloudPos, faceTo: C.at(0.5, 0, 0), lookAt: C.at(0.5, 0, 0) });
    C.shot({ from: 'player', to: enemies[0], player: true });
    // The answering shot goes wide, over the player's head: two separate beams, not one smear.
    C.shot({ from: enemies[0], to: on(L.miss), hit: false });
    C.settle(...SHOT_FRAME);
    C.camera(view);
  }

  /** Scene 4: the chase. The player's fairy darts away, the cloud right behind it with captured fairies riding its tail. */
  function chase(format) {
    const { enemies, allies } = C.roster();
    const view = pick({
      landscape: { pos: rim(150, 33, 9.4), look: [0, 11.6, 0], fov: 44 },
      portrait: { pos: rim(150, 33, 9.4), look: [0, 12.6, 0], fov: 56 },
      square: { pos: rim(150, 33, 9.4), look: [0, 12, 0], fov: 50 },
    }, format);
    const L = pick({
      landscape: { player: [4.6, 0.5, -0.92], fleeTo: [2.0, 1.4, -0.9], cloud: [10.5, -0.16, -0.1], tail: [[12.2, -0.6, 0.14], [13.6, -0.82, -0.04], [14.8, -0.95, -0.26]] },
      portrait: { player: [4.8, 0.3, -0.9], fleeTo: [2.2, 1.4, -0.9], cloud: [11, -0.04, -0.12], tail: [[13.6, -0.62, -0.1], [15.6, -0.86, 0.02], [17.4, -0.5, 0.12]] },
      square: { player: [4.7, 0.44, -0.92], fleeTo: [2.1, 1.4, -0.9], cloud: [10.8, -0.12, -0.1], tail: [[13.4, -0.66, 0.1], [15.2, -0.86, 0.3], [17, -0.56, 0.46]] },
    }, format);
    C.camera(view);
    const cloudPos = on(L.cloud);
    const playerPos = on(L.player);
    const fleeTo = on(L.fleeTo);
    const riders = [allies[0], enemies[0], enemies[1]];
    C.cloud({ pos: cloudPos, faceTo: C.at(1.5, 0.5, -0.2), riders, tail: L.tail.map(on) });
    C.fairy('player', { pos: playerPos, faceTo: fleeTo, vel: [fleeTo[0] - playerPos[0], 0.2, fleeTo[2] - playerPos[2]].map((v) => v * 3.2), wing: 1.1 });
    C.sparkle('player', 10);
    C.cloud({ pos: cloudPos, faceTo: C.at(1.5, 0.5, -0.2), lookAt: 'player' });
    C.settle(0.12);
    C.camera(view);
  }

  window.__coverScenes = { cloud, hero, versus, chase };
  return Object.keys(window.__coverScenes);
})();
