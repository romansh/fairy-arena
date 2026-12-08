// Runs inside the game page (evaluated by lib/take.mjs once the game is up and the clock is held).
// Two things live here:
//   - the pilot: it plays the round the way a mouse player does. It looks at where the enemies and
//     the cloud are, picks an enemy that a push would send towards the cloud, and turns the view
//     onto it with mouse movement. Shooting is the game's own auto-fire. Nothing is posed and no
//     rule is changed: the fairy can be caught, lose lives and lose the round.
//   - the frame log: what happened in each frame (shots, catches, enemies in view, facing a wall),
//     which lib/select.mjs uses to pick the stretch of the take that goes into the video.
//
// window.__take:
//   check()      names of the game internals this script relies on that are missing ([] = fine)
//   prepare()    hide what must not be in the video (key hint, pointer-lock hint)
//   reseed(n)    restart the seeded Math.random (lib/page-init.mjs)
//   state()      { state, locked, round, teamSize, tier, paused }
//   step()       pilot input, one 1/60 s frame of the game, then the log record of that frame
(() => {
  const game = window.__game;
  const clock = window.__vclock;
  if (!game) throw new Error('window.__game is missing: the game did not start');
  if (!clock) throw new Error('window.__vclock is missing: the virtual clock was not installed');

  const FRAME_MS = 1000 / 60;
  const DT = 1 / 60;
  const camera = game.renderer.camera;
  const Vector3 = camera.position.constructor;
  const scratch = new Vector3();
  const scratchB = new Vector3();
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  // Arena size: read from the game where it says so, otherwise the constants of src/constants.js.
  const bounds = game.arena?.getBounds?.() ?? {};
  const ARENA_RADIUS = Number(bounds.radius) > 0 ? Number(bounds.radius) : 31.25;
  const ARENA_HEIGHT = Number(bounds.height) > 0 ? Number(bounds.height) : 25;

  const isEnemy = (fairy) => fairy.teamId === 1;
  const isFlying = (fairy) => !fairy.isDead && fairy.gameState === 'active';
  const onCloud = (fairy) => fairy.gameState === 'cloud-tail';
  const playing = () => game.startFlow?.state === 'playing'
    && !game.player.isDead
    && game._roundResetPending !== true
    && game.respawnFlow?.isBlockingGameplay?.() !== true;

  /** Distance from `position` to the surface of the nearest part of the cloud, and that part's centre. */
  const cloudGap = (position) => {
    let best = Infinity;
    let at = game.cloud.position;
    if (game.cloud.isActive?.() === false) return { gap: Infinity, at };
    // The drawn puffs, as a player sees the cloud (and as it catches), where the game has them.
    if (typeof game.cloud.getNearestSurface === 'function') {
      const surface = game.cloud.getNearestSurface(position, -1, 40);
      return { gap: surface.gap, at: surface.node?.position ?? at };
    }
    for (const node of game.cloud.getDangerNodes()) {
      const gap = node.position.distanceTo(position) - (node.radius ?? 0);
      if (gap < best) {
        best = gap;
        at = node.position;
      }
    }
    return { gap: best, at };
  };

  /** Where a world point is for the camera: x, y in -1..1 of the frame, depth along the view axis. */
  const inView = (position) => {
    scratch.copy(position).applyMatrix4(camera.matrixWorldInverse);
    const depth = -scratch.z;
    if (depth <= 0.1) return { x: 0, y: 0, depth, visible: false };
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * depth;
    const x = scratch.x / (halfH * camera.aspect);
    const y = scratch.y / halfH;
    return { x, y, depth, visible: Math.abs(x) < 0.94 && Math.abs(y) < 0.94 };
  };

  /** How far the view axis runs from the camera before it meets the arena wall, the floor or the ceiling. */
  const clearAhead = () => {
    camera.getWorldDirection(scratch);
    const p = camera.position;
    let reach = 200;
    const a = scratch.x * scratch.x + scratch.z * scratch.z;
    if (a > 1e-6) {
      const b = 2 * (p.x * scratch.x + p.z * scratch.z);
      const c = p.x * p.x + p.z * p.z - ARENA_RADIUS * ARENA_RADIUS;
      const disc = b * b - 4 * a * c;
      if (disc > 0) reach = Math.min(reach, Math.max(0, (-b + Math.sqrt(disc)) / (2 * a)));
    }
    if (scratch.y > 1e-3) reach = Math.min(reach, Math.max(0, (ARENA_HEIGHT - p.y) / scratch.y));
    if (scratch.y < -1e-3) reach = Math.min(reach, Math.max(0, p.y / -scratch.y));
    return reach;
  };

  /**
   * How far the camera is from the nearest glass tree (the balloon crowns): negative inside it.
   * A camera inside a crown fills the frame with one blown-out balloon, which no video wants
   * (the same goes for the camera inside the cloud: `cloudCam` in the log).
   */
  const treeClearance = () => {
    let best = 99;
    const obstacles = game.arena?.getStaticObstacles?.() ?? [];
    const p = camera.position;
    for (const obstacle of obstacles) {
      const nodes = obstacle.userData?.collisionNodes;
      if (!nodes) continue;
      obstacle.updateWorldMatrix(true, false);
      for (const node of nodes) {
        scratch.set(node.offsetX ?? 0, 0, node.offsetZ ?? 0).applyMatrix4(obstacle.matrixWorld);
        const planar = Math.hypot(p.x - scratch.x, p.z - scratch.z) - node.radius;
        const clearance = Math.max(planar, (node.bottom ?? 0) - p.y, p.y - node.top);
        if (clearance < best) best = clearance;
      }
    }
    return best;
  };

  // --- the player's fairy against the cloud and the balloon crowns ------------------------------
  // The drawn fairy (wings included) is the sphere the game catches it by (getCloudCapturePoint /
  // getCloudCaptureRadius). A fairy brushing the cloud without being caught, or pressed against a
  // crown, reads in the video as "it went through it", so lib/select.mjs keeps such frames out.
  const Matrix4 = camera.matrixWorld.constructor;
  const inverse = new Matrix4();
  const heroCenter = new Vector3();
  const local = new Vector3();
  const surface = new Vector3();
  const toHero = new Vector3();
  const toPart = new Vector3();

  /** The cloud's drawn puffs (head and the visible tail segments). */
  const cloudPuffs = () => {
    const puffs = [...(game.cloud.mesh?.userData?.puffs ?? [])];
    for (const node of game.cloud.tail ?? []) {
      if (node.segmentMesh?.visible) puffs.push(...(node.segmentMesh.userData?.puffs ?? []));
    }
    return puffs;
  };

  /** The world distance from `point` to a puff's surface along the line to its middle (negative inside). */
  const puffGap = (mesh, point) => {
    const geometry = mesh.geometry;
    if (!geometry) return Infinity;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const sphere = geometry.boundingSphere;
    inverse.copy(mesh.matrixWorld).invert();
    local.copy(point).applyMatrix4(inverse).sub(sphere.center);
    const d = local.length();
    if (d < 1e-6) return -Infinity;
    surface.copy(local).multiplyScalar(sphere.radius / d).add(sphere.center).applyMatrix4(mesh.matrixWorld);
    const gap = surface.distanceTo(point);
    return d < sphere.radius ? -gap : gap;
  };

  /** The same for a crown balloon (an upright ellipsoid: horizontal radius rh, vertical rv). */
  const orbGap = (orb, point) => {
    const dx = point.x - orb.x;
    const dy = point.y - orb.y;
    const dz = point.z - orb.z;
    const squashed = Math.hypot(dx, dy * (orb.rh / orb.rv), dz);
    if (squashed < 1e-6) return -orb.rv;
    return (squashed - orb.rh) * (Math.hypot(dx, dy, dz) / squashed);
  };

  /** The balloons of every glass tree crown. */
  const crownOrbs = () => {
    const orbs = [];
    for (const obstacle of game.arena?.getStaticObstacles?.() ?? []) {
      const crown = obstacle.userData?.crown;
      if (crown?.orbs) orbs.push(...crown.orbs);
    }
    return orbs;
  };

  /**
   * The gaps between the drawn player fairy and the drawn cloud / the nearest crown balloon, and
   * how a balloon or a puff overlaps the fairy's body on the screen:
   *   hidden    one closer to the camera covers it;
   *   backdrop  one right behind it (within BACKDROP_GAP of the fairy) has the fairy drawn over it,
   *             which at video size reads as touching even with metres between them.
   */
  const BACKDROP_GAP = 4;
  const heroSurroundings = (player) => {
    if (typeof player.getCloudCapturePoint !== 'function') return { cloud: 99, tree: 99, hidden: 0, backdrop: 0, out: 0 };
    player.getCloudCapturePoint(heroCenter);
    const view = inView(heroCenter);
    // Out of the picture: knocked aside faster than the camera follows (the frame shows no hero).
    const out = view.depth <= 0.1 || Math.abs(view.x) > 0.97 || Math.abs(view.y) > 0.97 ? 1 : 0;
    const heroRadius = player.getCloudCaptureRadius?.() ?? 0.96;
    toHero.copy(heroCenter).sub(camera.position);
    const heroDistance = Math.max(toHero.length(), 1e-3);
    // Covering the body (60 % of the radius) hides the fairy; anything over the wing tips touches it.
    const bodyAngle = Math.asin(clamp((heroRadius * 0.6) / heroDistance, 0, 1));
    const heroAngle = Math.asin(clamp(heroRadius / heroDistance, 0, 1));
    let hidden = 0;
    let backdrop = 0;
    /** null: apart on the screen; 'front' / 'behind': overlapping, closer to / farther from the camera. */
    const onScreen = (x, y, z, radius) => {
      toPart.set(x, y, z).sub(camera.position);
      const distance = toPart.length();
      if (distance <= radius) return 'front';
      const angle = Math.acos(clamp(toPart.dot(toHero) / (distance * heroDistance), -1, 1));
      const partAngle = Math.asin(radius / distance);
      if (distance - radius < heroDistance - heroRadius * 0.5) return angle < partAngle + bodyAngle ? 'front' : null;
      return angle < partAngle + heroAngle ? 'behind' : null;
    };
    const note = (where, gap) => {
      if (where === 'front') hidden = 1;
      else if (where === 'behind' && gap < BACKDROP_GAP) backdrop = 1;
    };

    let cloud = 99;
    if (game.cloud.isActive?.() !== false) {
      for (const puff of cloudPuffs()) {
        const gap = puffGap(puff, heroCenter) - heroRadius;
        cloud = Math.min(cloud, gap);
        if (!puff.geometry?.boundingSphere) continue;
        const e = puff.matrixWorld.elements;
        const scale = Math.cbrt(Math.hypot(e[0], e[1], e[2]) * Math.hypot(e[4], e[5], e[6]) * Math.hypot(e[8], e[9], e[10]));
        note(onScreen(e[12], e[13], e[14], puff.geometry.boundingSphere.radius * scale), gap);
      }
    }
    let tree = 99;
    for (const orb of crownOrbs()) {
      const gap = orbGap(orb, heroCenter) - heroRadius;
      tree = Math.min(tree, gap);
      note(onScreen(orb.x, orb.y, orb.z, Math.min(orb.rh, orb.rv)), gap);
    }
    return { cloud, tree, hidden, backdrop, out };
  };

  /**
   * How close another drawn fairy (wings included: the sphere the game catches it by) comes to the
   * camera, in metres from its surface. One passing through the camera sweeps a wing over the frame.
   */
  const botCenter = new Vector3();
  const nearestFairyToCamera = () => {
    let best = 99;
    for (const bot of game.bots) {
      if (bot.isDead || bot.mesh?.visible === false) continue;
      const center = bot.getCloudCapturePoint?.(botCenter) ?? bot.position;
      const radius = bot.getCloudCaptureRadius?.() ?? 0.96;
      best = Math.min(best, center.distanceTo(camera.position) - radius);
    }
    return best;
  };

  /**
   * How far the camera is from the nearest drawn fan (the cylinders of WindSystem's fan.solids):
   * negative inside one. A camera passing a ceiling fan sweeps a blade over the whole frame.
   */
  const fanClearance = () => {
    let best = 99;
    const p = camera.position;
    for (const fan of game.arena?.wind?.fans ?? []) {
      for (const solid of fan.solids ?? []) {
        const clearance = Math.max(Math.hypot(p.x - solid.x, p.z - solid.z) - solid.r, solid.y0 - p.y, p.y - solid.y1);
        if (clearance < best) best = clearance;
      }
    }
    return best;
  };

  /** How close the camera comes to a drawn crown balloon (metres from its surface; negative inside). */
  const crownClearance = () => {
    let best = 99;
    for (const orb of crownOrbs()) best = Math.min(best, orbGap(orb, camera.position));
    return best;
  };

  /** The most faded other fairy this frame (NearCameraFade: 1 drawn whole, 0 not drawn). */
  const strongestFairyFade = () => {
    let fade = 1;
    for (const bot of game.bots) {
      const value = bot.mesh?.userData?.fairyMergedRuntime?.fade?.value;
      if (!bot.isDead && Number.isFinite(value)) fade = Math.min(fade, value);
    }
    return fade;
  };

  /** How far the view turned (degrees) and the camera moved (metres) since the last frame: a snap reads as a cut. */
  const viewDirection = new Vector3();
  const lastViewDirection = new Vector3();
  const lastCameraPosition = new Vector3();
  let haveLastView = false;
  const cameraStep = () => {
    camera.getWorldDirection(viewDirection);
    const turn = haveLastView ? (Math.acos(clamp(viewDirection.dot(lastViewDirection), -1, 1)) * 180) / Math.PI : 0;
    const move = haveLastView ? camera.position.distanceTo(lastCameraPosition) : 0;
    lastViewDirection.copy(viewDirection);
    lastCameraPosition.copy(camera.position);
    haveLastView = true;
    return { turn, move };
  };

  // --- the pilot ------------------------------------------------------------------------------
  // Tuning. Distances in metres (the arena is about 62 across and 25 high), angles in radians.
  const PILOT = {
    turnGain: 5.2, // 1/s: how eagerly the view closes the angle to the aim point
    maxYawRate: 3.0, // rad/s
    maxPitchRate: 1.7, // rad/s
    smoothingSec: 0.11, // the hand does not change speed instantly
    targetHoldSec: 1.1, // stay on an enemy at least this long
    targetStickiness: 0.9, // how much better another enemy has to be to switch to it
    comfortRange: 11, // enemies farther than this lose appeal (auto-fire reaches 24)
    maxClimb: 0.45, // the view is not tilted further than this slope up or down to follow a target
    evadeGap: 7.5, // closer than this to the cloud: turn away
    evadeUntilGap: 11.5, // ...and keep away until this far
    brakeNearTarget: 6.5, // do not overfly the enemy
    brakeNearCloud: 12, // chasing towards the cloud: slow down this close to it
    wallMargin: 6, // enemies and aim points this close to the wall are avoided
    cruiseAltitude: 9,
  };
  const pilot = { target: null, since: 0, evading: false, yawRate: 0, pitchRate: 0, carryX: 0, carryY: 0, braking: false, aim: new Vector3() };

  /** How good a target `enemy` is: near, level with the player, in front, and a push sends it to the cloud. */
  const rateTarget = (enemy, player, forward) => {
    scratchB.copy(enemy.position).sub(player.position);
    const distance = Math.max(0.01, scratchB.length());
    const climb = Math.abs(scratchB.y) / Math.max(1, Math.hypot(scratchB.x, scratchB.z));
    scratchB.multiplyScalar(1 / distance);
    const offAxis = Math.acos(clamp(scratchB.dot(forward), -1, 1));
    const cloud = cloudGap(enemy.position);
    let push = 0;
    if (Number.isFinite(cloud.gap)) {
      // A hit pushes the enemy away from the shooter: good when the cloud is behind it.
      const dx = cloud.at.x - enemy.position.x;
      const dy = cloud.at.y - enemy.position.y;
      const dz = cloud.at.z - enemy.position.z;
      const length = Math.max(0.01, Math.hypot(dx, dy, dz));
      push = (scratchB.x * dx + scratchB.y * dy + scratchB.z * dz) / length;
    }
    const radial = Math.hypot(enemy.position.x, enemy.position.z);
    const nearWall = Math.max(0, radial - (ARENA_RADIUS - PILOT.wallMargin)) / PILOT.wallMargin;
    const nearLid = Math.max(0, enemy.position.y - (ARENA_HEIGHT - 4)) / 4 + Math.max(0, 2.5 - enemy.position.y) / 2.5;
    return 1.6 * push
      - Math.max(0, distance - PILOT.comfortRange) / 7
      - Math.min(cloud.gap, 30) / 22
      - 0.7 * offAxis
      - 1.6 * Math.max(0, climb - 0.25)
      - 1.6 * nearWall
      - 0.8 * nearLid;
  };

  const pickTarget = (player, forward, nowSec) => {
    const current = pilot.target && isFlying(pilot.target) && isEnemy(pilot.target) ? pilot.target : null;
    if (current && nowSec - pilot.since < PILOT.targetHoldSec) return current;
    let best = null;
    let bestScore = -Infinity;
    for (const bot of game.bots) {
      if (!isEnemy(bot) || !isFlying(bot)) continue;
      const score = rateTarget(bot, player, forward) + (bot === current ? PILOT.targetStickiness : 0);
      if (score > bestScore) {
        bestScore = score;
        best = bot;
      }
    }
    if (best !== current) pilot.since = nowSec;
    return best;
  };

  const setBrake = (held) => {
    if (pilot.braking === held) return;
    pilot.braking = held;
    // The right mouse button is the game's brake.
    game.renderer.renderer.domElement.dispatchEvent(new MouseEvent(held ? 'mousedown' : 'mouseup', { button: 2, bubbles: true, cancelable: true }));
  };

  const moveMouse = (dx, dy) => {
    pilot.carryX += dx;
    pilot.carryY += dy;
    const stepX = Math.trunc(pilot.carryX);
    const stepY = Math.trunc(pilot.carryY);
    pilot.carryX -= stepX;
    pilot.carryY -= stepY;
    if (stepX === 0 && stepY === 0) return;
    window.dispatchEvent(new MouseEvent('mousemove', { movementX: stepX, movementY: stepY, bubbles: true }));
  };

  const fly = () => {
    const player = game.player;
    if (!playing() && game.startFlow?.state !== 'handoff') {
      pilot.yawRate = 0;
      pilot.pitchRate = 0;
      pilot.target = null;
      pilot.evading = false;
      setBrake(false);
      return;
    }
    if (player.isDead) return;
    const nowSec = clock.now() / 1000;
    const forward = camera.getWorldDirection(new Vector3());
    const cloud = cloudGap(player.position);

    pilot.target = pickTarget(player, forward, nowSec);
    if (cloud.gap < PILOT.evadeGap) pilot.evading = true;
    else if (cloud.gap > PILOT.evadeUntilGap) pilot.evading = false;

    let brake = false;
    if (pilot.evading) {
      // Away from the cloud, towards the open middle of the arena.
      pilot.aim.copy(player.position).sub(cloud.at).setY(0);
      if (pilot.aim.lengthSq() < 0.01) pilot.aim.set(1, 0, 0);
      pilot.aim.normalize().multiplyScalar(12).add(player.position);
      pilot.aim.x *= 0.7;
      pilot.aim.z *= 0.7;
      pilot.aim.y = clamp(player.position.y + (player.position.y > cloud.at.y ? 3 : -3), 4, ARENA_HEIGHT - 6);
    } else if (pilot.target) {
      const target = pilot.target;
      const distance = target.position.distanceTo(player.position);
      // A little lead, and the chest rather than the feet.
      pilot.aim.copy(target.position).addScaledVector(target.velocity, 0.12);
      pilot.aim.y += 0.35;
      const targetCloud = cloudGap(target.position);
      brake = distance < PILOT.brakeNearTarget || (cloud.gap < PILOT.brakeNearCloud && targetCloud.gap < cloud.gap);
    } else {
      // Nobody left to chase: a wide turn around the middle.
      const angle = Math.atan2(player.position.z, player.position.x) + 0.9;
      pilot.aim.set(Math.cos(angle) * ARENA_RADIUS * 0.45, PILOT.cruiseAltitude, Math.sin(angle) * ARENA_RADIUS * 0.45);
    }
    setBrake(brake);

    // Keep the view roughly level: a target far above or below is followed only part of the way.
    const flat = Math.hypot(pilot.aim.x - camera.position.x, pilot.aim.z - camera.position.z);
    pilot.aim.y = clamp(pilot.aim.y, camera.position.y - flat * PILOT.maxClimb, camera.position.y + flat * PILOT.maxClimb);

    scratch.copy(pilot.aim).applyMatrix4(camera.matrixWorldInverse);
    const yawError = Math.atan2(scratch.x, -scratch.z); // + = the aim point is to the right
    let pitchError = Math.atan2(scratch.y, Math.hypot(scratch.x, scratch.z)); // + = above
    if (-scratch.z < 0) pitchError *= 0.3; // behind: turn round first, then look up or down
    // The floor and the ceiling are not places to be.
    if (player.position.y < 3 && pitchError < 0.15) pitchError = 0.15;
    if (player.position.y > ARENA_HEIGHT - 4.5 && pitchError > -0.15) pitchError = -0.15;

    const wantYaw = clamp(yawError * PILOT.turnGain, -PILOT.maxYawRate, PILOT.maxYawRate);
    const wantPitch = clamp(pitchError * PILOT.turnGain, -PILOT.maxPitchRate, PILOT.maxPitchRate);
    const blend = 1 - Math.exp(-DT / PILOT.smoothingSec);
    pilot.yawRate += (wantYaw - pilot.yawRate) * blend;
    pilot.pitchRate += (wantPitch - pilot.pitchRate) * blend;

    const sensitivity = Number(game._lookSensitivity) > 0 ? Number(game._lookSensitivity) : 0.0032;
    // Game._handlePlayerInput: yaw -= dx * sensitivity, pitch -= dy * sensitivity * 1.52.
    moveMouse((pilot.yawRate * DT) / sensitivity, (-pilot.pitchRate * DT) / (sensitivity * 1.52));
  };

  // --- the frame log --------------------------------------------------------------------------
  let frame = 0;
  let lastFireTime = null;
  let lastScoops = 0;
  let lastLives = null;
  let ridersBefore = new Set();

  const record = () => {
    const player = game.player;
    const live = playing();
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

    // A burst of the player's own shots started in this frame.
    const fireTime = player.lastFireTime ?? null;
    const fired = live && lastFireTime !== null && fireTime !== lastFireTime ? 1 : 0;
    lastFireTime = fireTime;

    let enemiesInView = 0;
    let nearestInView = 0;
    let alliesInView = 0;
    let enemiesFlying = 0;
    const riders = new Set();
    const catches = [];
    const stats = game._getRoundStats?.().snapshot?.() ?? {};
    const scoops = Number(stats.scoops) || 0;
    const byPlayer = scoops > lastScoops;
    for (const bot of game.bots) {
      if (onCloud(bot)) {
        riders.add(bot);
        if (!ridersBefore.has(bot)) {
          const view = inView(bot.position);
          catches.push([isEnemy(bot) ? 1 : 0, isEnemy(bot) && byPlayer ? 1 : 0, view.visible ? 1 : 0, +view.depth.toFixed(1), +view.x.toFixed(2), +view.y.toFixed(2)]);
        }
        continue;
      }
      if (!isFlying(bot)) continue;
      if (isEnemy(bot)) enemiesFlying++;
      const view = inView(bot.position);
      if (!view.visible || view.depth > 34) continue;
      if (isEnemy(bot)) {
        enemiesInView++;
        if (!nearestInView || view.depth < nearestInView) nearestInView = view.depth;
      } else {
        alliesInView++;
      }
    }
    ridersBefore = riders;
    lastScoops = scoops;

    const lives = game._getLives?.().lives ?? null;
    const lifeLost = lastLives !== null && lives !== null && lives < lastLives ? 1 : 0;
    lastLives = lives;

    const cloudView = inView(game.cloud.position);
    const cloud = cloudGap(player.position);
    const cloudCam = cloudGap(camera.position);
    const hero = heroSurroundings(player);
    const step = cameraStep();
    return {
      f: frame,
      live: live ? 1 : 0,
      state: game.startFlow?.state ?? '',
      clock: +(game._roundTimeRemainingSec ?? 0).toFixed(4),
      round: game._getRoundNumber?.() ?? 0,
      fired,
      lock: live && game.weapon?.getAutoFireTarget?.() ? 1 : 0,
      enemies: enemiesInView,
      near: +nearestInView.toFixed(1),
      allies: alliesInView,
      flying: enemiesFlying,
      catches,
      cloud: cloudView.visible && cloudView.depth < 45 ? +cloudView.depth.toFixed(1) : 0,
      gap: Number.isFinite(cloud.gap) ? +cloud.gap.toFixed(1) : 99,
      ahead: +clearAhead().toFixed(1),
      tree: +treeClearance().toFixed(1),
      cloudCam: Number.isFinite(cloudCam.gap) ? +cloudCam.gap.toFixed(1) : 99,
      heroCloud: Number.isFinite(hero.cloud) ? +hero.cloud.toFixed(2) : -9,
      heroTree: Number.isFinite(hero.tree) ? +hero.tree.toFixed(2) : -9,
      heroHidden: hero.hidden,
      heroBackdrop: hero.backdrop,
      heroOut: hero.out,
      fairyCam: +nearestFairyToCamera().toFixed(2),
      fanCam: +fanClearance().toFixed(2),
      crownCam: +crownClearance().toFixed(2),
      fairyFade: +strongestFairyFade().toFixed(2),
      heroFade: +(player.mesh?.userData?.fairyMergedRuntime?.fade?.value ?? 1).toFixed(2),
      turn: +step.turn.toFixed(1),
      camMove: +step.move.toFixed(2),
      dead: player.isDead ? 1 : 0,
      lifeLost,
      lives,
      overlay: game._roundResetPending === true ? 1 : 0,
      paused: game._isGamePaused?.() === true ? 1 : 0,
      locked: game.input?.isPointerLocked === true ? 1 : 0,
      score: game.scoring?.score ?? 0,
      tier: game.getActiveQualityTier?.() ?? '',
      evade: pilot.evading ? 1 : 0,
      aim: pilot.target && isFlying(pilot.target) ? [+pilot.target.position.distanceTo(player.position).toFixed(1), +inView(pilot.target.position).x.toFixed(2), +inView(pilot.target.position).y.toFixed(2)] : null,
    };
  };

  window.__take = {
    check() {
      const missing = [];
      const need = (ok, name) => { if (!ok) missing.push(name); };
      need(game.player?.position && game.player?.velocity, 'game.player.position / velocity');
      need(Array.isArray(game.bots), 'game.bots');
      need(typeof game.cloud?.getDangerNodes === 'function' && game.cloud?.position, 'game.cloud.getDangerNodes() / position');
      need(game.renderer?.camera?.isPerspectiveCamera, 'game.renderer.camera');
      need(game.renderer?.renderer?.domElement, 'game.renderer.renderer.domElement');
      need(typeof game.startFlow?.state === 'string', 'game.startFlow.state');
      need(Number.isFinite(game._roundTimeRemainingSec), 'game._roundTimeRemainingSec');
      need(typeof game._getRoundNumber === 'function', 'game._getRoundNumber()');
      need(typeof game.input?.isPointerLocked === 'boolean', 'game.input.isPointerLocked');
      need(game.bots.length === 0 || typeof game.bots[0].teamId === 'number', 'bot.teamId');
      need(game.bots.length === 0 || typeof game.bots[0].gameState === 'string', 'bot.gameState');
      return missing;
    },

    prepare() {
      const style = document.createElement('style');
      // The corner key hint is help text for a new player, not part of the HUD a round shows.
      style.textContent = '#menu-hint { display: none !important; } html, body, canvas { cursor: none !important; }';
      document.head.appendChild(style);
      const hint = game.hud?._pointerLockHint;
      if (hint?.style) hint.style.setProperty('display', 'none', 'important');
      return true;
    },

    reseed(seed) {
      window.__reseed(seed);
      return true;
    },

    /** The pilot's tuning (the PILOT table above), for experiments from the console. */
    tuning: PILOT,

    state() {
      return {
        state: game.startFlow?.state ?? '',
        locked: game.input?.isPointerLocked === true,
        round: game._getRoundNumber?.() ?? 0,
        teamSize: game._getCurrentTeamSize?.() ?? 0,
        tier: game.getActiveQualityTier?.() ?? '',
        paused: game._isGamePaused?.() === true,
        playing: playing(),
        errors: clock.errors.slice(-5),
      };
    },

    step() {
      fly();
      clock.step(FRAME_MS);
      frame++;
      return record();
    },
  };
  return 'take ready';
})();
