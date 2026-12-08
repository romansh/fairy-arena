// Runs inside the game page (evaluated by render.mjs after the game has loaded).
// A "photo studio" on top of the running game: it stops the game loop and then poses the game's
// own objects - fairies, the cloud, shots, particles - through the game object, so every pixel of a
// cover comes from the real renderer, models and effects. Nothing here creates new art.
//
// window.__cover:
//   begin(seed)                      stop the loop, hide the DOM (HUD, menus), clear the stage
//   fairy(who, { pos, yaw | faceTo, vel, wing, lean })   who: 'player' | bot index
//   cloud({ pos, yaw | faceTo, lookAt, riders: [bot index], tail: [[x,y,z], ...] })
//   cloudFace('full' | 'eyes')       the cloud's whole face, or the eyes alone (no smile, no blush)
//   shot({ from, to, hit, player })  the real beam slug + tracer + muzzle / impact particles
//   knock(who, { from, bend })       the streak the game draws behind a fairy that was hit
//   sparkle(who, n)                  the wing-trail dust behind a flying fairy
//   settle(seconds, { beam, tracer }) let the particles fly for that long; beam / tracer = age of the shot shown
//   camera({ pos, look, fov })       place the camera (also redraws the knock streaks for it)
//   at(depth, x, y)                  world point at that depth and frame position (-1..1) for the camera
//   mood('day' | 'dusk')             the room's light: the game's own, or a dark violet room where the glow carries the picture
//   render()                         draw one frame with the game's renderer (bloom and all)
//   renderSubjects({ cloud })        the same frame as a cut-out of the characters, white on black
//   renderEffects()                  the same frame with only the shots in it (beams, tracers, sparks), on black
(() => {
  const game = window.__game;
  if (!game) throw new Error('window.__game is missing: the game did not start');
  const camera = game.renderer.camera;
  const Vector3 = camera.position.constructor;
  const vec = (a) => (a instanceof Vector3 ? a.clone() : new Vector3(a[0], a[1], a[2]));
  const TEAM_COLORS = { ally: 0x00ffff, enemy: 0xff6600 };

  // Deterministic "randomness" for the particle spread, so a re-render gives the same picture.
  let seed = 1;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const entityOf = (who) => {
    if (who === 'player') return game.player;
    if (typeof who === 'number') return game.bots[who];
    return who;
  };
  const pointOf = (target) => {
    if (Array.isArray(target)) return vec(target);
    if (target === 'cloud') return game.cloud.position.clone();
    const entity = entityOf(target);
    return entity.position.clone().setY(entity.position.y + 0.45); // chest height
  };
  const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);

  const knocks = new Map();
  const shooters = new Set(); // fairies that fired in this scene: their firing flash fades with the shot
  let trailScale = 1;

  // How much of the cloud's face shows. With the smile and the blush the cloud is a friendly
  // mascot; with the eyes alone, in a dark room, it is the thing the fairies run from.
  const CLOUD_SOFT_PARTS = ['cloudSmile', 'cloudCheekL', 'cloudCheekR'];
  const setCloudFace = (mode) => {
    if (mode !== 'full' && mode !== 'eyes') throw new Error(`unknown cloud face ${mode}`);
    for (const name of CLOUD_SOFT_PARTS) {
      const part = game.cloud.mesh.getObjectByName(name);
      if (part) part.visible = mode === 'full';
    }
  };

  // The room's light for the shot. 'day' is the game's own. 'dusk' dims the room to deep violet,
  // so that what glows (the fairies, the shots, the balloons, the cloud's eyes) carries the picture.
  const MOODS = {
    dusk: { sky: 0x1d1140, fog: 0.011, ambient: { color: 0xb9a8ff, intensity: 0.16 }, hemisphere: 0.14, directional: 0.62 },
  };
  let daylight = null;
  const setMood = (name) => {
    const scene = game.renderer.scene;
    if (!daylight) {
      const lights = [];
      scene.traverse((object) => { if (object.isLight) lights.push({ light: object, intensity: object.intensity, color: object.color.getHex() }); });
      daylight = { sky: scene.background.getHex(), fogColor: scene.fog.color.getHex(), fogDensity: scene.fog.density, lights };
    }
    scene.background.setHex(daylight.sky);
    scene.fog.color.setHex(daylight.fogColor);
    scene.fog.density = daylight.fogDensity;
    for (const { light, intensity, color } of daylight.lights) { light.intensity = intensity; light.color.setHex(color); }
    const mood = MOODS[name];
    if (!mood) {
      if (name && name !== 'day') throw new Error(`unknown mood ${name}`);
      return;
    }
    scene.background.setHex(mood.sky);
    scene.fog.color.setHex(mood.sky);
    scene.fog.density = mood.fog;
    for (const { light, intensity } of daylight.lights) {
      if (light.isAmbientLight) { light.color.setHex(mood.ambient.color); light.intensity = mood.ambient.intensity; }
      else if (light.isHemisphereLight) light.intensity = mood.hemisphere;
      else if (light.isDirectionalLight) light.intensity = intensity * mood.directional;
    }
  };

  const cover = {
    /** Enemy (orange) bot indices and ally (cyan) bot indices, in game order. */
    roster() {
      const enemies = [];
      const allies = [];
      game.bots.forEach((bot, index) => (bot.teamId === 1 ? enemies : allies).push(index));
      return { enemies, allies };
    },

    begin(seedValue = 1, { supersample = 1 } = {}) {
      seed = seedValue | 0;
      Math.random = random;
      trailScale = supersample;
      game._running = false; // the loop stops after the frame in flight: nothing moves by itself now
      for (const el of document.body.children) {
        if (el.tagName !== 'CANVAS') el.style.setProperty('display', 'none', 'important');
      }
      // The streak canvas is the game's own effect layer (drawn over the 3D view): keep it.
      const trailCanvas = game.hud?._trailCanvas;
      if (trailCanvas) {
        for (let el = trailCanvas; el && el !== document.body; el = el.parentElement) {
          el.style.setProperty('display', el === trailCanvas ? 'block' : 'contents', 'important');
        }
        for (const sibling of trailCanvas.parentElement?.children ?? []) {
          if (sibling !== trailCanvas) sibling.style.setProperty('display', 'none', 'important');
        }
      }
      cover.clear();
    },

    cloudFace(mode = 'full') {
      setCloudFace(mode);
    },

    /** The room's light for the shot: 'day' (the game's own) or 'dusk'. */
    mood(name = 'day') {
      setMood(name);
    },

    clear() {
      game.cloud.reset(game.bots);
      setCloudFace('full');
      for (const fairy of [game.player, ...game.bots]) {
        if (!fairy?.mesh) continue;
        fairy.mesh.visible = false;
        fairy.mesh.scale.setScalar(1);
        fairy.gameState = 'active';
        fairy.isDead = false;
      }
      game.particles._count = 0;
      game.particles.update(0);
      game.tracers._count = 0;
      game.tracers.update(0);
      game.weapon._updateBeamLines(1e3);
      knocks.clear();
      shooters.clear();
      game.hud?.clearKnockbackTrails?.();
    },

    fairy(who, { pos, yaw, faceTo, vel = [0, 0, 0], wing = 1.2, lean = null, charge = 0.6, fire = 0 } = {}) {
      const entity = entityOf(who);
      entity.isDead = false;
      entity.gameState = 'active';
      entity.isInvulnerable = false;
      entity.position.copy(vec(pos));
      entity.previousPosition?.copy?.(entity.position);
      entity.facingYaw = faceTo != null ? yawTo(entity.position, pointOf(faceTo)) : (yaw ?? 0);
      entity.velocity.set(vel[0], vel[1], vel[2]);
      entity._wingTime = wing;
      entity.chargeLevel = charge;
      entity._fireVisual = fire;
      entity.mesh.visible = true;
      entity._animateWings(0);
      entity._updateVisuals();
      entity.syncMesh(); // the game's own banking / pitching from the velocity
      if (lean) {
        entity.mesh.rotation.x = lean[0];
        entity.mesh.rotation.z = lean[1];
      }
      entity.mesh.updateMatrixWorld(true);
      return entity;
    },

    cloud({ pos, yaw, faceTo, lookAt = null, riders = [], tail = [] } = {}) {
      const cloud = game.cloud;
      cloud.position.copy(vec(pos));
      cloud.velocity.set(0, 0, 0);
      cloud.mesh.rotation.set(0, faceTo != null ? yawTo(cloud.position, pointOf(faceTo)) : (yaw ?? 0), 0);
      // Captured fairies ride the tail puffs, exactly as after a scoop in a round.
      riders.forEach((who, index) => {
        const bot = entityOf(who);
        const at = vec(tail[index] ?? [cloud.position.x - (index + 1) * 2.4, cloud.position.y, cloud.position.z]);
        bot.isDead = false;
        bot.gameState = 'active';
        bot.position.copy(at);
        bot.facingYaw = yawTo(at, camera.position);
        cloud.captureBot(bot);
        cloud.tail[cloud.tail.length - 1].segmentPosition.copy(at);
      });
      cloud._updateTail(0);
      cloud._updateVisuals(0);
      for (const node of cloud.tail) {
        node.bot._animateWings(0);
        node.bot.mesh.rotation.set(0, node.bot.facingYaw, 0);
        node.bot.mesh.updateMatrixWorld(true);
      }
      // Eyes on `lookAt`: the game's own gaze code, run until it has settled.
      if (lookAt != null) {
        const target = pointOf(lookAt);
        const stand = { position: target };
        cloud._faceRelaxUntil = 0;
        for (let i = 0; i < 90; i++) cloud._updateFaceGaze([stand], 1 / 30);
      }
      for (const eye of cloud._faceEyes) eye.scale.y = eye.userData?.baseScaleY ?? eye.scale.y; // eyes open
      cloud.mesh.updateMatrixWorld(true);
      return cloud;
    },

    /** One shot as the game draws it: beam slug at the muzzle, tracer to the target, muzzle and impact particles. */
    shot({ from, to, hit = true, player = false, color = null } = {}) {
      const owner = entityOf(from);
      const end = pointOf(to);
      const barrel = owner.mesh.userData.launcherBarrel;
      const origin = new Vector3();
      barrel.getWorldPosition(origin);
      const direction = end.clone().sub(origin).normalize();
      origin.addScaledVector(direction, 0.28);
      const tint = color ?? owner.shotColor ?? owner.color ?? TEAM_COLORS.ally;
      const distance = origin.distanceTo(end);

      game.weapon._createBeamVisual(origin, end, 1, game.renderer.scene, tint);
      game.tracers.add(origin, direction, tint, player
        ? { thickness: 0.16, distance: Math.max(0.6, distance * 0.84), life: 0.075 }
        : { distance: Math.max(0.6, distance * 0.84), life: 0.08 });
      game.particles.emit('plasmaMuzzle', origin, { color: tint, direction, count: 7, scale: 1.05 });
      game.particles.emit('plasmaTrailBurst', origin, { color: tint, direction, count: 5, scale: 1.0 });
      if (hit) {
        const back = direction.clone().negate();
        game.particles.emit('laserImpact', end, { count: 3, scale: 0.72, color: tint, direction: back });
        game.particles.emit('laserHitMark', end, { count: 4, scale: 0.9, color: 0xff7662 });
        game.particles.emit('bulletSpark', end, { count: 8, scale: 1.05, direction: back });
        game.particles.emit('bulletDust', end, { count: 6, scale: 1.0 });
      }
      owner._fireVisual = 1;
      owner._updateVisuals();
      shooters.add(owner);
      return { origin: origin.toArray(), end: end.toArray() };
    },

    /** The streak behind a fairy that has just been knocked away: `from` = where it was hit. */
    knock(who, { from, bend = 0 } = {}) {
      const entity = entityOf(who);
      const start = vec(from);
      const end = entity.position.clone().setY(entity.position.y + (entity.radius ?? 0.45) * 0.58);
      const points = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const p = start.clone().lerp(end, t);
        p.y += Math.sin(t * Math.PI) * bend;
        points.push(p);
      }
      knocks.set(String(entity.id), { entity, points });
    },

    sparkle(who, bursts = 6) {
      const entity = entityOf(who);
      const back = entity.velocity.clone();
      if (back.lengthSq() < 0.01) return;
      back.normalize().multiplyScalar(-0.5);
      for (let i = 0; i < bursts; i++) {
        const at = entity.position.clone().addScaledVector(back, i * 0.9);
        game.particles.emit('wingTrail', at, { count: 2 });
      }
    },

    /**
     * Lets the effects live for a moment, the way they do in play: particles fly apart for
     * `seconds`, the beam slug and the tracer fade (`beam`, `tracer`: their age in seconds; a shot
     * is on screen for under 0.1 s, so these pick the frame of the shot that is shown).
     */
    settle(seconds = 0.03, { beam = seconds, tracer = seconds } = {}) {
      const steps = Math.max(1, Math.round(seconds / (1 / 120)));
      for (let i = 0; i < steps; i++) game.particles.update(seconds / steps);
      game.tracers.update(tracer);
      game.weapon._updateBeamLines(beam);
      for (const fairy of shooters) {
        fairy._fireVisual = Math.max(0, fairy._fireVisual - beam * 5.5); // the rate in Fairy.update
        fairy._updateVisuals();
        fairy.mesh.updateMatrixWorld(true);
      }
    },

    camera({ pos, look, fov = 50 } = {}) {
      cover.lastView = { pos, look, fov };
      camera.position.copy(vec(pos));
      camera.fov = fov;
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.up.set(0, 1, 0);
      camera.lookAt(vec(look));
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      // The knock streaks are projected by the game's HUD code for this camera.
      game.hud?._resizeTrailCanvas?.();
      for (const [id, knock] of knocks) {
        const palette = game._getTrailPalette(knock.entity);
        game.hud.upsertKnockbackTrail(id, knock.points, camera, {
          startColor: palette.startColor,
          midColor: palette.midColor,
          endColor: palette.endColor,
          glow: palette.glow,
          width: 3.1 * trailScale,
          burst: 1,
          opacity: 1,
        });
      }
      game.hud?._flushTrailCanvas?.(camera);
    },

    render() {
      // As in the game's frame: the floor shadows follow whatever has just been posed.
      game.blobShadows?.update(game.player, game.bots, game.cloud);
      game.renderer.render();
    },

    /**
     * The frame once more as a cut-out: the posed fairies (with `cloud: true` the cloud and its
     * tail too) in plain white on black, cut by whatever solid thing stands in front of them. The
     * compose step uses it as a mask to treat the characters and the room behind them differently.
     * White comes from the scene's own fog turned opaque white for this one frame, so the fairies
     * keep their real materials and with them their real outline (their parts move in the shader).
     */
    renderSubjects({ cloud: withCloud = false } = {}) {
      const three = game.renderer.renderer;
      const scene = game.renderer.scene;
      const subjects = new Set();
      const add = (root) => root?.traverse?.((object) => subjects.add(object));
      for (const fairy of [game.player, ...game.bots]) if (fairy?.mesh?.visible) add(fairy.mesh);
      if (withCloud) {
        add(game.cloud.mesh);
        for (const node of game.cloud.tail) add(node.segmentMesh);
      }

      const restore = [];
      const set = (object, key, value) => {
        const before = object[key];
        if (before === value) return;
        object[key] = value;
        restore.push(() => { object[key] = before; });
      };
      scene.traverse((object) => {
        if (!(object.isMesh || object.isPoints || object.isLine || object.isSprite) || subjects.has(object)) return;
        const materials = (Array.isArray(object.material) ? object.material : [object.material]).filter(Boolean);
        // Glass, glows, particles, shadows: they neither show in the cut-out nor cut it.
        if (materials.some((material) => material.transparent || material.depthWrite === false)) set(object, 'visible', false);
        // Everything solid stays as an invisible obstacle.
        else for (const material of materials) set(material, 'colorWrite', false);
      });
      const fog = scene.fog;
      const fogColor = fog?.color?.clone?.();
      const fogDensity = fog?.density;
      if (fog) {
        fog.color.set(0xffffff);
        if ('density' in fog) fog.density = 1e3;
      }
      const background = scene.background;
      scene.background = null;
      const trailCanvas = game.hud?._trailCanvas;
      const trailDisplay = trailCanvas?.style.getPropertyValue('display');
      trailCanvas?.style.setProperty('display', 'none', 'important');

      const target = three.getRenderTarget();
      const autoClear = three.autoClear;
      const toneMapping = three.toneMapping;
      three.setRenderTarget(null);
      three.autoClear = true;
      three.toneMapping = 0; // NoToneMapping: white stays white
      three.setClearColor(0x000000, 1);
      three.render(scene, camera);

      three.toneMapping = toneMapping;
      three.autoClear = autoClear;
      three.setRenderTarget(target);
      scene.background = background;
      if (fog) {
        fog.color.copy(fogColor);
        if ('density' in fog) fog.density = fogDensity;
      }
      for (let i = restore.length - 1; i >= 0; i--) restore[i]();
      // Left hidden on purpose until the next render(): the screenshot of the cut-out comes next.
      cover._afterSubjects = () => trailCanvas?.style.setProperty('display', trailDisplay || 'block', 'important');
    },

    /**
     * The frame once more with nothing but the shots in it: beams, tracers, sparks and the knock
     * streaks, on black, cut by whatever solid thing stands in front of them. The compose step
     * adds it back as light (screen), so that the shots burn in a room whose light was dimmed.
     */
    renderEffects() {
      const three = game.renderer.renderer;
      const scene = game.renderer.scene;
      const effects = new Set();
      const add = (root) => root?.traverse?.((object) => effects.add(object));
      add(game.particles._instancedMesh);
      add(game.tracers._mesh);
      for (const beam of game.weapon._beamLines) add(beam.beam);

      const restore = [];
      const set = (object, key, value) => {
        const before = object[key];
        if (before === value) return;
        object[key] = value;
        restore.push(() => { object[key] = before; });
      };
      scene.traverse((object) => {
        if (!(object.isMesh || object.isPoints || object.isLine || object.isSprite) || effects.has(object)) return;
        const materials = (Array.isArray(object.material) ? object.material : [object.material]).filter(Boolean);
        if (materials.some((material) => material.transparent || material.depthWrite === false)) set(object, 'visible', false);
        else for (const material of materials) set(material, 'colorWrite', false);
      });
      const fog = scene.fog;
      const fogColor = fog?.color?.clone?.();
      fog?.color?.set?.(0x000000); // far shots fade into the black, as they fade into the haze in the room
      const background = scene.background;
      scene.background = null;

      const target = three.getRenderTarget();
      const autoClear = three.autoClear;
      const toneMapping = three.toneMapping;
      three.setRenderTarget(null);
      three.autoClear = true;
      three.toneMapping = 0;
      three.setClearColor(0x000000, 1);
      three.render(scene, camera);

      three.toneMapping = toneMapping;
      three.autoClear = autoClear;
      three.setRenderTarget(target);
      scene.background = background;
      if (fogColor) fog.color.copy(fogColor);
      for (let i = restore.length - 1; i >= 0; i--) restore[i]();
    },

    /**
     * Screen-space placement for the camera set last: (depth along the view axis, x and y in
     * -1..1 of the frame, +y up) -> world [x, y, z]. Lets a scene be composed like a picture.
     */
    at(depth, sx = 0, sy = 0) {
      camera.updateMatrixWorld(true);
      const e = camera.matrixWorld.elements;
      const halfH = Math.tan((camera.fov * Math.PI) / 360) * depth;
      const halfW = halfH * camera.aspect;
      const right = new Vector3(e[0], e[1], e[2]);
      const up = new Vector3(e[4], e[5], e[6]);
      const forward = new Vector3(-e[8], -e[9], -e[10]);
      return camera.position.clone()
        .addScaledVector(forward, depth)
        .addScaledVector(right, sx * halfW)
        .addScaledVector(up, sy * halfH)
        .toArray();
    },
  };

  window.__cover = cover;
  return 'stage ready';
})();
