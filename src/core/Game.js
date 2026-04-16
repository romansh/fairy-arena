import * as THREE from 'three';
import { Renderer } from './Renderer.js';
import { Input } from './Input.js';
import { Physics } from './Physics.js';
import { Audio } from './Audio.js';
import { Fairy } from '../entities/Fairy.js';
import { Bot } from '../entities/Bot.js';
import { Greenhouse } from '../arena/Greenhouse.js';
import { CombatSystem } from '../systems/CombatSystem.js';
import { MomentumWeapon } from '../systems/MomentumWeapon.js';
import { NectarSystem } from '../systems/NectarSystem.js';
import { CloudMonster } from '../entities/CloudMonster.js';
import { ParticleSystem } from '../systems/ParticleSystem.js';
import { JuiceSystem } from '../systems/JuiceSystem.js';
import { emitRocketFlightEffects, emitLauncherBackblast } from '../systems/RocketEffects.js';
import { applyBalancedFlight } from '../systems/FlightModel.js';
import { emitFairyDeathEffects } from '../systems/DeathEffects.js';
import { WowDetector } from '../replay/WowDetector.js';
import { ReplayCamera } from '../replay/ReplayCamera.js';
import { HUD } from '../ui/HUD.js';
import { IntroFlow } from '../ui/IntroFlow.js';
import { ReplayOverlay } from '../ui/ReplayOverlay.js';
import { TuningPanel } from '../ui/TuningPanel.js';
import { ScreenEffects } from '../ui/ScreenEffects.js';
import { PauseMenu } from '../ui/PauseMenu.js';
import { ScoringSystem } from '../systems/ScoringSystem.js';
import { PerfMonitor } from '../debug/PerfMonitor.js';
import {
  BOT_COUNT, COLOR_BOTS, COLOR_PLAYER, THRUST_FORCE,
  RESPAWN_DELAY, STALL_SPEED, FORWARD_SPEED
} from '../constants.js';
import { normalizeRuntimeTuning } from './RuntimeTuning.js';
import { clamp } from '../utils/math.js';

const _playerLookDir = new THREE.Vector3();
const _playerMoveDir = new THREE.Vector3();

// --- Varied round-end phrases ---
const CLOUD_CATCH_TITLES = [
  'YOU WERE CAUGHT BY THE CLOUD',
  'THE CLOUD SWALLOWED YOU',
  'ENGULFED BY THE STORM',
  'THE MIST CLAIMED YOU',
  'SWIRLED INTO THE VOID',
  'CONSUMED BY DARKNESS',
  'THE FOG TOOK YOU',
];
const CLOUD_CATCH_SUBTITLES = [
  'The cloud swallowed you. Resetting the round...',
  'You flew too close to danger. Try again!',
  "The storm doesn't forgive carelessness.",
  'Even the bravest fairies fall. Rise again!',
  'Dodge faster next time...',
];
const WIN_TITLES = [
  'LAST FAIRY FLYING',
  'SOLE SURVIVOR',
  'ARENA CHAMPION',
  'UNMATCHED',
  'QUEEN OF THE SKIES',
  'LONE WING STANDING',
];
const WIN_SUBTITLES = [
  'You are the only fairy still in the greenhouse. Round resets!',
  'All rivals have fallen. You rule the arena!',
  'The greenhouse belongs to you — for now.',
  "No one left to challenge you. Let's go again!",
];
const BOT_CAPTURE_PHRASES = [
  '{name} was devoured by the cloud!',
  '{name} got swallowed by the mist!',
  'The storm consumed {name}!',
  '{name} vanished into the fog!',
  '{name} was pulled into the cloud!',
  'The cloud claimed {name}!',
  '{name} couldn\'t escape the storm!',
  '{name} was engulfed!',
];
const NEW_RIVAL_PHRASES = [
  'Fresh rivals flutter into the arena!',
  'New challengers drift in on the wind!',
  'The greenhouse admits a new wave of contenders!',
  'More fairies rush in to face the storm!',
  'New opponents sparkle into the fight!',
];

function _pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

export class Game {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.runtimeTuning = normalizeRuntimeTuning(options.runtimeTuning);

    // core
    this.renderer = new Renderer(canvas);
    this.input = new Input(canvas);
    this.physics = new Physics();
    this.audio = new Audio();

    // arena
    this.arena = new Greenhouse(this.renderer.scene);

    // systems
    this.combat = new CombatSystem();
    this.weapon = new MomentumWeapon();
    this.nectar = new NectarSystem();
    this.cloud = new CloudMonster(this.renderer.scene);
    this.cloud.setRuntimeTuning(this.runtimeTuning);
    this.particles = new ParticleSystem(this.renderer.scene);
    this.juice = new JuiceSystem(this.renderer);
    this.wowDetector = new WowDetector();
    this.replayCamera = new ReplayCamera(this.renderer);

    // ui
    this.hud = new HUD(this.renderer);
    this.introFlow = new IntroFlow();
    this.replayOverlay = new ReplayOverlay();
    this.screenEffects = new ScreenEffects();
    this.scoring = new ScoringSystem();
    this.pauseMenu = new PauseMenu();
    this.perf = new PerfMonitor();
    this.tuningPanel = new TuningPanel(this.runtimeTuning, (nextTuning) => {
      this.applyRuntimeTuning(nextTuning);
    });

    // entities
    this.player = null;
    this.bots = [];
    this.allFairies = [];
    this.allEntities = []; // fairies + rockets
    this._physicsEntities = []; // reusable array to avoid filter() per frame

    // state
    this._running = false;
    this._lastTime = 0;
    this._respawnTimers = new Map();
    this._stallBeepCooldown = 0;
    this._holdThrustCooldown = 0;
    this._hitStopTimer = 0; // Freeze frame timer
    this._musicStarted = false;
    this._lookSensitivity = 0.0032;
    this._roundResetPending = false;
    this._roundOverlay = null;
    this._cloudBeepCooldown = 0;
    this._capturedBotCount = 0; // track bots consumed by cloud for respawn wave

    this.input.onFirstInteraction(() => {
      this.audio.init();
      this.audio.resume();
    });

    this._update = this._update.bind(this);

    // Esc → pause menu (item 24)
    this._onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.pauseMenu.toggle(
          () => { /* resume — game loop continues automatically */ },
          () => { this._resetRound({ rebuildBots: true }); },
          () => { this._resetRound({ rebuildBots: true, toSpectator: true }); },
        );
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  start() {
    // build arena
    this.arena.create();
    this.arena.setRuntimeTuning(this.runtimeTuning);

    // player created but not spawned until first click
    this.player = new Fairy(COLOR_PLAYER);
    this.player.type = 'player';
    this.player.useVelocityFacing = false;
    this.player.position.set(0, -100, 0); // off-screen initially
    this.player.isDead = true;
    this.player.mesh.visible = false;

    this.allFairies.push(this.player);
    this.renderer.add(this.player.mesh);

    this._rebuildBotRoster();

    // start game loop
    this._running = true;
    this._lastTime = performance.now();
    this._update();
  }

  _getDesiredBotCount() {
    return this.runtimeTuning?.botCount ?? BOT_COUNT;
  }

  _getRespawnWaveSize() {
    return this.runtimeTuning?.capturedBotsForRespawn ?? 3;
  }

  _getActiveBotCount() {
    let count = 0;
    for (const bot of this.bots) {
      if (!bot.isDead && bot.gameState === 'active') count++;
    }
    return count;
  }

  _createBot(index = this.bots.length) {
    const botDifficulties = ['easy', 'medium', 'medium', 'hard'];
    const bot = new Bot(COLOR_BOTS[index % COLOR_BOTS.length], botDifficulties[index % botDifficulties.length]);
    this.renderer.add(bot.mesh);
    this.bots.push(bot);
    this.allFairies.push(bot);
    return bot;
  }

  _rebuildBotRoster() {
    for (const bot of this.bots) {
      this._respawnTimers.delete(bot.id);
      this.renderer.remove(bot.mesh);
    }
    this.allFairies = this.allFairies.filter((entity) => entity.type !== 'bot');
    this.bots = [];

    for (let i = 0; i < this._getDesiredBotCount(); i++) {
      const bot = this._createBot(i);
      const spawnPos = this.arena.spawnSystem.selectSpawn(this.allFairies.filter((entity) => entity !== this.player));
      bot.respawn(spawnPos);
    }
  }

  _spawnRivalWave(count) {
    const wasAlone = this._getActiveBotCount() === 0;
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const bot = this._createBot();
      const spawnPos = this.arena.spawnSystem.selectSpawn(this.allFairies.filter((entity) => entity !== bot), this.combat.recentExplosions);
      bot.respawn(spawnPos);
      this.particles.emit('spawnShimmer', bot.position, { count: 10, scale: 0.9 });
      spawned++;
    }

    if (spawned > 0) {
      const phrase = wasAlone ? _pick(NEW_RIVAL_PHRASES) : `${spawned} new rivals join the arena!`;
      this.hud.showKillFeed('Arena', phrase);
      this.hud.showCaptureAlert(phrase);
    }
  }

  applyRuntimeTuning(nextTuning) {
    const prevBotCount = this._getDesiredBotCount();
    this.runtimeTuning = normalizeRuntimeTuning(nextTuning);
    this.cloud.setRuntimeTuning(this.runtimeTuning);
    this.arena.setRuntimeTuning(this.runtimeTuning);
    this.combat.setFreezeDuration(this.runtimeTuning.freezeDuration);
    this.arena.powerCrystals?.setRuntimeTuning(this.runtimeTuning);
    this.tuningPanel?.setValue(this.runtimeTuning);

    if (this._running && prevBotCount !== this._getDesiredBotCount()) {
      this._resetRound({ rebuildBots: true });
      this.hud.showKillFeed('Arena', `Roster restarted with ${this._getDesiredBotCount()} bots`);
    }
  }

  _update() {
    if (!this._running) return;
    requestAnimationFrame(this._update);

    // Skip game logic when paused
    if (this.pauseMenu.isPaused) return;

    const now = performance.now();
    let rawDt = (now - this._lastTime) / 1000;
    this._lastTime = now;
    rawDt = Math.min(rawDt, 0.05); // cap at 50ms
    this.perf.beginFrame();

    // replay slowmo
    let timeScale = 1;
    if (this._hitStopTimer > 0) {
      this._hitStopTimer -= rawDt;
      timeScale = 0.02; // slow motion freeze-frame effect
    } else if (this.replayCamera.isActive) {
      timeScale = this.replayCamera.update(rawDt);
    }
    const dt = Math.max(0.0001, rawDt * timeScale);

    // intro flow
    this.introFlow.update(rawDt, this.input);

    // scoring timer
    if (this.introFlow.isPlaying() && this.player && !this.player.isDead) {
      this.scoring.update(dt);
    }

    // handle player spawn on first click
    if (this.introFlow.isPlaying() && this.player.isDead && !this._respawnTimers.has(this.player.id)) {
      this._spawnPlayer();
    }

    // player aim assist from intro
    if (this.player) {
      this.player.aimAssist = this.introFlow.getAimAssist();
    }

    // handle player input
    if (this.introFlow.isPlaying() && !this.player.isDead && !this.player.isFrozen) {
      this._handlePlayerInput(dt);
    }

    // update camera mode
    if (this.introFlow.shouldSpectate()) {
      this.renderer.setCameraMode('spectator');
    } else if (!this.replayCamera.isActive) {
      this.renderer.setCameraMode('follow');
    }

    // update bots AI
    const gameState = {
      entities: this.allFairies,
      flowers: this.arena.flowers.getFlowers(),
      hazards: this.arena.getHazardZones(),
      cloud: this.cloud,
    };
    for (const bot of this.bots) {
      if (!bot.isDead && bot.gameState === 'active' && !bot.isFrozen) {
        bot.updateAI(dt, gameState);
      }
    }

    // update all fairies
    this._physicsEntities.length = 0;
    for (let i = 0; i < this.allFairies.length; i++) {
      if (!this.allFairies[i].isDead && this.allFairies[i].gameState === 'active') this._physicsEntities.push(this.allFairies[i]);
    }
    const physicsEntities = this._physicsEntities;
    let t0 = performance.now();
    this.physics.update(physicsEntities, dt);
    this.physics.handleStaticCollisions(physicsEntities, this.arena);
    for (const f of this.allFairies) {
      if (!f.isDead && f.gameState === 'active') f.update(dt);
    }
    this.perf.section('physics', performance.now() - t0);

    // momentum weapons
    t0 = performance.now();
    if (!this.player.isDead) {
      this.player.intentToFire = this.input.wasClicked;
    }
    const newShots = this.weapon.update(this.allFairies, dt, this.renderer.scene, this.arena, this.cloud, this.renderer.camera);
    this.perf.section('weapons', performance.now() - t0);
    this.perf.event('rocketFires', newShots.length);

    // weapon sound + particles
    for (const shot of newShots) {
      const shootVol = shot.type === 'plasma' ? 0.42 : 0.5;
      if (shot.owner === this.player) {
        this.audio.play('shoot', shootVol);
      } else {
        const d = this.player ? shot.origin.distanceTo(this.player.position) : 0;
        this.audio.playAtDistance('shoot', shootVol, d);
      }
      if (shot.type === 'plasma') this._onPlasmaFired(shot);
      else this._onRocketFired(shot);
    }

    const resolvedShots = this.weapon.collectResolvedShots();
    for (const shot of resolvedShots) {
      if (shot.type === 'plasma') this._onPlasmaImpact(shot);
    }

    // rocket trail particles
    let trailBursts = 0;
    for (const r of this.weapon.rockets) {
      if (emitRocketFlightEffects(this.particles, r, dt)) {
        trailBursts++;
      }
    }

    // check rocket hits (direct entity collisions)
    this.weapon.checkHits(this.allFairies, this.cloud);

    // GRAZE MECHANIC: Near misses give momentum & FX
    for (const r of this.weapon.rockets) {
      if (r.hasExploded) continue;
      for (const f of physicsEntities) {
        if (f === r.owner || f.isDead) continue;
        const dist = r.position.distanceTo(f.position);
        if (dist > f.radius * 2.0 && dist < f.radius * 6.0) {
          // Graze detected
          r._grazed = r._grazed || new Set();
          if (!r._grazed.has(f.id)) {
            r._grazed.add(f.id);
            f.momentum += 6.0; // reward with momentum
            this.particles.emit('chargeGlow', f.position); // instant visual feedback
            if (f === this.player) this.audio.play('hit', 0.2); // subtle ping
          }
        }
      }
    }

    // process ALL exploded rockets (from hits, ground, bounds, expiry)
    const allExploded = this.weapon.collectExploded();
    this.perf.event('explosions', allExploded.length);
    for (const rocket of allExploded) {
      this._onRocketExplode(rocket);
    }

    // clean up exploded rockets from scene/array
    this.weapon.removeExploded(this.renderer.scene);

    // entity collisions
    this.physics.checkEntityCollisions(physicsEntities);

    // hazard damage
    for (const f of this.allFairies) {
      if (f.isDead || f.gameState !== 'active') continue;
      const { damage, inHazard } = this.arena.hazards.checkDamage(f, dt);
      if (damage > 0) {
        const actual = f.takeDamage(damage);
        if (f === this.player && actual > 0) {
          this.audio.play('water', 0.3);
          this.particles.emit('waterSplash', f.position);
        }
        this._playLowHealthPain(f, actual);
        if (f.isDead) {
          this._onFairyDeath(f, null);
        }
      }
    }

    // nectar healing
    const activeFairies = this.allFairies.filter(f => !f.isDead && f.gameState === 'active');
    const healEvents = this.nectar.update(activeFairies, this.arena.flowers.getFlowers(), dt);
    if (healEvents) {
      for (const evt of healEvents) {
        if (evt.entity === this.player && evt.amount > 0.5) {
          this.particles.emit('nectarStream', evt.flower.position, {
            direction: new THREE.Vector3().subVectors(evt.entity.position, evt.flower.position).normalize()
          });
        }
      }
    }

    // cloud monster logic
    const cloudState = this.cloud.update(dt, this.player, this.bots);
    if (!this._roundResetPending && cloudState.consumedPlayer && !this.player.isDead) {
      this._onPlayerCaughtByCloud();
    }

    // Cloud proximity beeping — closer = faster beeps (item 3)
    this._cloudBeepCooldown -= dt;
    if (this.cloud.isActive() && this.player && !this.player.isDead) {
      const cloudDist = this.player.position.distanceTo(this.cloud.position);
      const dangerRadius = 18;
      if (cloudDist < dangerRadius) {
        const urgency = 1 - cloudDist / dangerRadius; // 0..1
        const beepInterval = 1.5 - urgency * 1.3; // 1.5s → 0.2s
        if (this._cloudBeepCooldown <= 0) {
          this.audio.play('cloudBeep', 0.15 + urgency * 0.4);
          this._cloudBeepCooldown = Math.max(0.15, beepInterval);
        }
      }
    }

    // Notify player when bots are captured by the cloud
    if (cloudState.capturedBotNames && cloudState.capturedBotNames.length > 0) {
      for (let ci = 0; ci < cloudState.capturedBotNames.length; ci++) {
        const botName = cloudState.capturedBotNames[ci];
        const botId = cloudState.capturedBotIds?.[ci];
        const msg = _pick(BOT_CAPTURE_PHRASES).replace('{name}', botName);
        this.hud.showKillFeed('Cloud', msg);
        this.hud.showCaptureAlert(`☁ ${msg}`);
        // Play capture "sh-sh-sh" sound at distance (item 6)
        const captureDist = this.player.position.distanceTo(this.cloud.position);
        this.audio.playAtDistance('capture', 0.6, captureDist);
        // Scoring: freeze-capture bonus
        if (botId != null) {
          const bonus = this.scoring.onBotCapturedByCloud(botId);
          if (bonus) this.hud.showKillFeed('⚡', `+50 Freeze Capture bonus!`);
        }
      }
      // Track captured count for respawn wave (item 10)
      this._capturedBotCount += cloudState.capturedBotNames.length;
      const waveSize = this._getRespawnWaveSize();
      while (this._capturedBotCount >= waveSize) {
        this._capturedBotCount -= waveSize;
        this._spawnRivalWave(waveSize);
      }
    }

    if (!this._roundResetPending && this._didPlayerWinRound()) {
      this._scheduleRoundReset(
        _pick(WIN_TITLES),
        _pick(WIN_SUBTITLES),
      );
    }
    
    // win condition check (kill the cloud?)
    if (this.cloud && this.cloud.health <= 0 && !this._won) {
      this._won = true;
      const winEl = document.createElement('div');
      winEl.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,40,0,0.8);color:#0f0;font-size:80px;display:flex;align-items:center;justify-content:center;z-index:9999;font-family:sans-serif;font-weight:900;letter-spacing:10px;text-shadow:0 0 30px #0f0;flex-direction:column;';
      winEl.innerHTML = '<div>CLOUD PURGED</div><div style="font-size:24px;margin-top:20px;color:#fff;">You cleared the arena!</div>';
      document.body.appendChild(winEl);

      for (const bot of this.bots) {
        bot.velocity.set(0, 0, 0);
        bot.gameState = 'inactive';
      }
      this.cloud.mesh.visible = false;
      this._running = false;
    }


    // stall warning for player
    this._stallBeepCooldown -= dt * 1000;
    if (this.player && !this.player.isDead && this.player.isStalling && this._stallBeepCooldown <= 0) {
      this.audio.play('stall', 0.3);
      this._stallBeepCooldown = 800;
    }

    // wing trail particles for all alive fairies
    for (const f of this.allFairies) {
      if (!f.isDead && f.gameState === 'active') {
        f._wingTrailCooldown = Math.max(0, (f._wingTrailCooldown ?? 0) - dt);
        f._chargeGlowCooldown = Math.max(0, (f._chargeGlowCooldown ?? 0) - dt);
        f._spawnShimmerCooldown = Math.max(0, (f._spawnShimmerCooldown ?? 0) - dt);

        if (f.speed > 3 && f._wingTrailCooldown <= 0) {
          this.particles.emit('wingTrail', f.position);
          f._wingTrailCooldown = 0.045;
        }

        if (f.chargeLevel > 0.5 && f._chargeGlowCooldown <= 0) {
          this.particles.emit('chargeGlow', f.position);
          f._chargeGlowCooldown = 0.07;
        }
      }

      // spawn shimmer
      if (!f.isDead && f.gameState === 'active' && f.isInvulnerable && f._spawnShimmerCooldown <= 0) {
        this.particles.emit('spawnShimmer', f.position);
        f._spawnShimmerCooldown = 0.08;
      }
    }

    // respawn timers
    for (const [id, info] of this._respawnTimers) {
      if (now >= info.time) {
        this._doRespawn(info.entity);
        this._respawnTimers.delete(id);
      }
    }

    // update arena
    t0 = performance.now();
    this.arena.update(dt);
    this.arena.updateWind(dt, physicsEntities, this.particles);
    this.perf.section('arena', performance.now() - t0);

    // update particles
    t0 = performance.now();
    this.particles.update(dt);
    this.perf.section('particles', performance.now() - t0);

    // update juice
    this.juice.update(rawDt);

    // update camera
    this.renderer.updateCamera(rawDt, this.player.isDead ? null : this.player, this.allFairies);

    // screen effects (crystal glow, freeze glow)
    this.screenEffects.update(this.player);

    // update HUD
    if (this.introFlow.isPlaying()) {
      this.hud.show();
      this.hud.update(this.player, this.renderer.camera, this.cloud, this.arena.wind, this.scoring);
    } else {
      this.hud.hide();
    }

    // render
    t0 = performance.now();
    this.renderer.render();
    this.perf.section('render', performance.now() - t0);
    this.perf.setMetric('rockets', this.weapon.rockets.length);
    this.perf.setMetric('particles', this.particles.activeCount);
    this.perf.setMetric('fairies', physicsEntities.length);
    this.perf.setMetric('trailBursts', trailBursts);
    this.perf.endFrame();

    // end frame input
    this.input.endFrame();
  }

  _handlePlayerInput(dt) {
    this._holdThrustCooldown -= dt;
    const lookDelta = this.input.consumeLookDelta();

    if (this.input.isPointerLocked || this.input.anyClickEver || this.input.isTouchDevice) {
      const touchSensitivity = this.input.isTouchDevice ? this._lookSensitivity * 0.7 : this._lookSensitivity;
      this.player.facingYaw -= lookDelta.x * touchSensitivity;
      this.player.lookPitch = clamp(this.player.lookPitch - lookDelta.y * touchSensitivity * 1.52, -1.02, 0.72);
    }

    this.player.getLookDirection(_playerLookDir);
    _playerMoveDir.copy(_playerLookDir);
    _playerMoveDir.y = clamp(_playerMoveDir.y * 1.24, -0.76, 0.86);
    _playerMoveDir.normalize();

    applyBalancedFlight(this.player, _playerMoveDir, dt, {
      thrust: THRUST_FORCE * 1.9,
      cruiseSpeed: FORWARD_SPEED + 3.8,
      response: 4.15,
      climbAssist: 0.42,
      diveAssist: 0.7,
    });
    
    // Constant momentum build-up for auto-fire
    this.player.momentum += 5.2 * dt;

    if (this.input.wasClicked) {
      // Click only logs interaction for the first time now, no longer thrusts.
      // But we can play a small sound if we want, or do nothing.
    }

    // slight forward drift in the viewed direction to keep third-person flight readable
    this.player.velocity.addScaledVector(_playerMoveDir, FORWARD_SPEED * dt * 0.08);
  }

  _spawnPlayer() {
    const spawnPos = this.arena.spawnSystem.selectSpawn(this.allFairies, this.combat.recentExplosions);
    this.player.respawn(spawnPos);
    this.player.facingYaw = Math.atan2(-spawnPos.x, -spawnPos.z);
    this.player.lookPitch = -0.12;
    this.renderer.setCameraMode('follow');
    this.renderer.startFlyIn(1.4);

    // start music on first spawn
    if (!this._musicStarted && this.audio.isReady) {
      this.audio.playLoop('music', 0.15);
      this._musicStarted = true;
    }
  }

  _onRocketFired(rocket) {
    // apply recoil to shooter
    if (rocket.owner) {
      this.combat.applyRecoil(rocket.owner, rocket.direction, rocket.power * 3);
      emitLauncherBackblast(this.particles, rocket.owner, rocket.direction);
    }
  }

  _onPlasmaFired(shot) {
    if (shot.owner) {
      this.combat.applyRecoil(shot.owner, shot.direction, shot.power * 2.8);
      emitLauncherBackblast(this.particles, shot.owner, shot.direction);
    }
  }

  _onPlasmaImpact(shot) {
    this.particles.emit('laserImpact', shot.endPoint, {
      count: shot.hitEntity || shot.hitCloud ? 12 : 6,
      scale: shot.hitEntity || shot.hitCloud ? 1.15 : 0.8,
      direction: new THREE.Vector3().copy(shot.direction).negate(),
    });

    // Red hit marker on entity hits
    if (shot.hitEntity || shot.hitCloud) {
      this.particles.emit('laserHitMark', shot.endPoint, {
        count: 10,
        scale: 1.4,
      });
    }

    const results = this.combat.processLaserHit(shot, this.allFairies, this.cloud);
    if (results.hitCloud || results.hits.length > 0) {
      if (shot.owner === this.player) {
        this.audio.play('hit', 0.48);
      } else {
        const d = this.player ? shot.endPoint.distanceTo(this.player.position) : 0;
        this.audio.playAtDistance('hit', 0.48, d);
      }
      this.juice.addScreenShake(0.18);
    }

    for (const hit of results.hits) {
      this.hud.showDamageNumber(hit.entity.position, hit.damage, 'direct', this.renderer.camera);
      if (hit.entity === this.player) this.juice.onPlayerHit(hit.damage);
      // Scoring: player hits bot
      if (shot.owner === this.player && hit.entity.type === 'bot') {
        this.scoring.onPlayerHitBot(hit.entity);
      }
      this._playLowHealthPain(hit.entity, hit.damage);
    }

    if (results.hitCloud) {
      this.hud.showDamageNumber(shot.endPoint, results.cloudDamage, 'direct', this.renderer.camera);
    }

    if (results.hits.length > 0 || results.kills.length > 0) {
      this._hitStopTimer = Math.max(this._hitStopTimer, 0.04);
    }

    for (const kill of results.kills) {
      this._onKill(kill.killer, kill.victim);
    }
  }

  _onRocketExplode(rocket) {
    const pos = rocket.position;

    // combat damage
    const results = this.combat.processRocketHit(rocket, this.allFairies, this.cloud);

    // effects
    if (rocket.owner === this.player) {
      this.audio.play('explosion', 0.6);
    } else {
      const d = this.player ? pos.distanceTo(this.player.position) : 0;
      this.audio.playAtDistance('explosion', 0.6, d);
    }
    this.particles.emit('explosion', pos, rocket.owner !== this.player ? { count: 36, scale: 1.45 } : { count: 28, scale: 1.12 });

    // shake flowers
    this.arena.flowers.shakeNearby(pos, 8, 1);

    // destructible petals
    this.arena.destructibles.handleExplosion(pos, 5, 1);

    // water ripple
    this.arena.hazards.addRipple(pos);

    // juice
    const distToPlayer = this.player ? pos.distanceTo(this.player.position) : 100;
    this.juice.onExplosion(distToPlayer);

    // damage feedback
    let isBigHit = false;
    for (const hit of results.directHits) {
      isBigHit = true;
      this.audio.play('hit', 0.6);
      this.hud.showDamageNumber(hit.entity.position, hit.damage, 'direct', this.renderer.camera);
      if (hit.entity === this.player) this.juice.onPlayerHit(hit.damage);
      this._playLowHealthPain(hit.entity, hit.damage);
    }
    for (const hit of results.splashHits) {
      this.hud.showDamageNumber(hit.entity.position, hit.damage, 'splash', this.renderer.camera);
      if (hit.entity === this.player) this.juice.onPlayerHit(hit.damage);
      this._playLowHealthPain(hit.entity, hit.damage);
    }
    if (results.selfDamage > 0 && rocket.owner === this.player) {
      this.hud.showDamageNumber(this.player.position, results.selfDamage, 'self', this.renderer.camera);
    }

    if (isBigHit || results.kills.length > 0) {
      this._hitStopTimer = Math.max(this._hitStopTimer, 0.08); // 80ms freeze on direct hit/kill for AAA feel
    }

    // kills
    for (const kill of results.kills) {
      this._onKill(kill.killer, kill.victim);
    }
  }

  _onKill(killer, victim) {
    const killerName = killer === null ? victim === this.player ? 'You' : (victim.name || `Bot ${victim.id}`)
      : killer === this.player ? 'You' : (killer.name || `Bot ${killer.id}`);
    const victimName = victim === this.player ? 'You' : (victim.name || `Bot ${victim.id}`);
    const isSelfKill = killer === null;

    this.hud.showKillFeed(isSelfKill ? victimName : killerName, victimName + (isSelfKill ? ' (self)' : ''));
    if (killer === this.player || victim === this.player) {
      this.audio.play('kill', 0.5);
    } else {
      const d = this.player ? victim.position.distanceTo(this.player.position) : 0;
      this.audio.playAtDistance('kill', 0.5, d);
    }
    this.particles.emit('deathPoof', victim.position);
    this.particles.emit('killFlash', victim.position);

    // juice
    this.juice.triggerKillFlash();

    // check multi-kill for extra juice
    if (killer === this.player && killer.killStreak >= 2) {
      this.juice.triggerMultiKill();
    }

    // wow detector for replay
    this.wowDetector.onKill(killer, victim, victim.position.clone());
    if (killer === this.player) {
      const wow = this.wowDetector.check(this.player);
      if (wow && wow.type === 'multikill' && !this.replayCamera.isActive) {
        this._startReplay(wow);
      }
    }

    // schedule respawn
    this._onFairyDeath(victim, killer);

    // difficulty scaling: after player gets kills, upgrade bot difficulty
    if (killer === this.player) {
      this._scaleBotDifficulty();
    }
  }

  _onFairyDeath(fairy, killer) {
    fairy.onDeath();
    emitFairyDeathEffects(this.particles, fairy);
    this.particles.emit('deathPoof', fairy.position, {
      count: 18,
      color: fairy.color,
      scale: 1.2,
    });
    this.audio.play('explosion', 0.8);
    this.juice.addScreenShake(0.45);
    if (fairy.mesh) fairy.mesh.visible = false;

    // schedule respawn
    const delay = fairy === this.player ? RESPAWN_DELAY : RESPAWN_DELAY * 0.7;
    this._respawnTimers.set(fairy.id, {
      entity: fairy,
      time: performance.now() + delay,
    });
  }

  _doRespawn(entity) {
    const spawnPos = this.arena.spawnSystem.selectSpawn(
      this.allFairies.filter(f => f !== entity),
      this.combat.recentExplosions,
    );
    entity.respawn(spawnPos);
    if (entity.type === 'bot' && entity.reassignName) entity.reassignName();
    this.particles.emit('spawnShimmer', entity.position, { count: 10 });
    if (entity === this.player) {
      this.renderer.setCameraMode('follow');
      this.renderer.startFlyIn(1.2);
    }
  }

  _didPlayerWinRound() {
    if (!this.player || this.player.isDead || this.player.gameState !== 'active') return false;
    for (const bot of this.bots) {
      if (!bot.isDead && bot.gameState === 'active') return false;
    }
    return true;
  }

  _onPlayerCaughtByCloud() {
    this.player.onDeath();
    emitFairyDeathEffects(this.particles, this.player);
    this.particles.emit('deathCloud', this.player.position, {
      count: 18,
      color: this.player.color,
      scale: 1.25,
    });
    this.audio.play('explosion', 0.75);
    this.juice.addScreenShake(0.5);
    if (this.player.mesh) this.player.mesh.visible = false;

    this._scheduleRoundReset(
      _pick(CLOUD_CATCH_TITLES),
      _pick(CLOUD_CATCH_SUBTITLES),
    );
  }

  _scheduleRoundReset(title, subtitle, delayMs = 2200) {
    if (this._roundResetPending) return;

    this._roundResetPending = true;
    this._respawnTimers.clear();
    for (const fairy of this.allFairies) {
      fairy.velocity.set(0, 0, 0);
      if (!fairy.isDead) fairy.gameState = 'inactive';
    }

    // Finish round scoring
    const roundResult = this.scoring.finishRound();
    const isRecord = this.scoring.isNewRecord();
    const scoreInfo = `Score: ${roundResult.score} | Time: ${roundResult.time}s${isRecord ? ' \u2605 NEW RECORD!' : ''}`;

    this._showRoundOverlay(title, subtitle + `<br><span style="color:#ffdd44;font-size:16px;margin-top:8px;display:inline-block">${scoreInfo}</span>`);
    setTimeout(() => {
      this._hideRoundOverlay();
      this._resetRound();
      this._roundResetPending = false;
    }, delayMs);
  }

  _resetRound(options = {}) {
    const { rebuildBots = false, toSpectator = false } = options;
    this.weapon.cleanup(this.renderer.scene);
    this.combat.recentExplosions.length = 0;
    this._respawnTimers.clear();
    this._capturedBotCount = 0;
    this.cloud.reset(this.bots);
    this.scoring.reset();

    if (rebuildBots || this.bots.length !== this._getDesiredBotCount()) {
      this._rebuildBotRoster();
    } else {
      for (const bot of this.bots) {
        this._doRespawn(bot);
      }
    }

    if (toSpectator) {
      this.introFlow.resetToSpectator();
      this.player.isDead = true;
      this.player.gameState = 'inactive';
      this.player.velocity.set(0, 0, 0);
      this.player.position.set(0, -100, 0);
      if (this.player.mesh) this.player.mesh.visible = false;
      this.renderer.setCameraMode('spectator');
      this._hitStopTimer = 0;
      return;
    }

    this._spawnPlayer();
    this.renderer.setCameraMode('follow');
    this._hitStopTimer = 0;
  }

  _showRoundOverlay(title, subtitle) {
    if (!this._roundOverlay) {
      const overlay = document.createElement('div');
      overlay.style.cssText = [
        'position:fixed',
        'inset:0',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'z-index:9999',
        'pointer-events:none',
        'background:rgba(6,8,16,0.28)',
        'font-family:system-ui,sans-serif',
        'text-align:center',
        'opacity:0',
        'transition:opacity 180ms ease',
      ].join(';');
      document.body.appendChild(overlay);
      this._roundOverlay = overlay;
    }

    this._roundOverlay.innerHTML = [
      '<div style="padding:24px 32px;border:1px solid rgba(255,255,255,0.18);border-radius:20px;background:rgba(8,12,20,0.74);box-shadow:0 18px 60px rgba(0,0,0,0.35)">',
      `<div style="color:#f4fbff;font-size:52px;font-weight:900;letter-spacing:3px;text-shadow:0 0 24px rgba(160,220,255,0.32)">${title}</div>`,
      `<div style="margin-top:14px;color:#c6d6e8;font-size:18px;max-width:720px;line-height:1.45">${subtitle}</div>`,
      '</div>',
    ].join('');

    requestAnimationFrame(() => {
      if (this._roundOverlay) this._roundOverlay.style.opacity = '1';
    });
  }

  _hideRoundOverlay() {
    if (!this._roundOverlay) return;
    this._roundOverlay.style.opacity = '0';
  }

  _startReplay(wow) {
    this.replayCamera.start(wow.position, wow.duration);
    this.replayOverlay.show(wow.text);

    setTimeout(() => {
      this.replayOverlay.hide();
    }, wow.duration);
  }

  _scaleBotDifficulty() {
    const kills = this.player.kills;
    for (const bot of this.bots) {
      if (kills >= 5) bot.difficulty = 'hard';
      else if (kills >= 2) bot.difficulty = 'medium';
    }
  }

  _playLowHealthPain(entity, damage) {
    if (!entity || damage <= 0 || entity.isDead) return;
    if (entity.health > entity.maxHealth * 0.28) return;
    const now = performance.now();
    entity._painAudioCooldown = entity._painAudioCooldown ?? 0;
    if (now < entity._painAudioCooldown) return;
    if (entity === this.player) {
      this.audio.play('pain', 0.34);
    } else {
      const d = this.player ? entity.position.distanceTo(this.player.position) : 0;
      this.audio.playAtDistance('pain', 0.2, d);
    }
    entity._painAudioCooldown = now + 550;
  }
}
