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
import { ParticleSystem } from '../systems/ParticleSystem.js';
import { JuiceSystem } from '../systems/JuiceSystem.js';
import { WowDetector } from '../replay/WowDetector.js';
import { ReplayCamera } from '../replay/ReplayCamera.js';
import { HUD } from '../ui/HUD.js';
import { IntroFlow } from '../ui/IntroFlow.js';
import { ReplayOverlay } from '../ui/ReplayOverlay.js';
import {
  BOT_COUNT, COLOR_BOTS, COLOR_PLAYER, THRUST_FORCE,
  RESPAWN_DELAY, STALL_SPEED, FORWARD_SPEED
} from '../constants.js';
import { clamp } from '../utils/math.js';

export class Game {
  constructor(canvas) {
    this.canvas = canvas;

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
    this.particles = new ParticleSystem(this.renderer.scene);
    this.juice = new JuiceSystem(this.renderer);
    this.wowDetector = new WowDetector();
    this.replayCamera = new ReplayCamera(this.renderer);

    // ui
    this.hud = new HUD(this.renderer);
    this.introFlow = new IntroFlow();
    this.replayOverlay = new ReplayOverlay();

    // entities
    this.player = null;
    this.bots = [];
    this.allFairies = [];
    this.allEntities = []; // fairies + rockets

    // state
    this._running = false;
    this._lastTime = 0;
    this._respawnTimers = new Map();
    this._stallBeepCooldown = 0;

    this._update = this._update.bind(this);
  }

  start() {
    // build arena
    this.arena.create();

    // create bots first (they fight during spectator mode)
    for (let i = 0; i < BOT_COUNT; i++) {
      const bot = new Bot(COLOR_BOTS[i % COLOR_BOTS.length], 'easy');
      const spawnPos = this.arena.spawnSystem.selectSpawn(this.allFairies);
      bot.respawn(spawnPos);
      this.renderer.add(bot.mesh);
      this.bots.push(bot);
      this.allFairies.push(bot);
    }

    // player created but not spawned until first click
    this.player = new Fairy(COLOR_PLAYER);
    this.player.position.set(0, -100, 0); // off-screen initially
    this.player.isDead = true;
    this.player.mesh.visible = false;

    this.allFairies.push(this.player);
    this.renderer.add(this.player.mesh);

    // start game loop
    this._running = true;
    this._lastTime = performance.now();
    this._update();
  }

  _update() {
    if (!this._running) return;
    requestAnimationFrame(this._update);

    const now = performance.now();
    let rawDt = (now - this._lastTime) / 1000;
    this._lastTime = now;
    rawDt = Math.min(rawDt, 0.05); // cap at 50ms

    // replay slowmo
    let timeScale = 1;
    if (this.replayCamera.isActive) {
      timeScale = this.replayCamera.update(rawDt);
    }
    const dt = rawDt * timeScale;

    // intro flow
    this.introFlow.update(rawDt, this.input);

    // handle player spawn on first click
    if (this.introFlow.isPlaying() && this.player.isDead && !this._respawnTimers.has(this.player.id)) {
      this._spawnPlayer();
    }

    // player aim assist from intro
    if (this.player) {
      this.player.aimAssist = this.introFlow.getAimAssist();
    }

    // handle player input
    if (this.introFlow.isPlaying() && !this.player.isDead) {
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
    };
    for (const bot of this.bots) {
      if (!bot.isDead) {
        bot.updateAI(dt, gameState);
      }
    }

    // update all fairies
    const physicsEntities = this.allFairies.filter(f => !f.isDead);
    this.physics.update(physicsEntities, dt);
    for (const f of this.allFairies) {
      if (!f.isDead) f.update(dt);
    }

    // momentum weapons
    const newRockets = this.weapon.update(this.allFairies, dt, this.renderer.scene);

    // rocket sound + particles
    for (const r of newRockets) {
      this.audio.play('shoot', 0.5);
      this._onRocketFired(r);
    }

    // rocket trail particles
    for (const r of this.weapon.rockets) {
      if (!r.hasExploded) {
        this.particles.emit('rocketTrail', r.position);
      }
    }

    // check rocket hits (direct entity collisions)
    this.weapon.checkHits(this.allFairies);

    // process ALL exploded rockets (from hits, ground, bounds, expiry)
    const allExploded = this.weapon.collectExploded();
    for (const rocket of allExploded) {
      this._onRocketExplode(rocket);
    }

    // clean up exploded rockets from scene/array
    this.weapon.removeExploded(this.renderer.scene);

    // entity collisions
    this.physics.checkEntityCollisions(physicsEntities);

    // hazard damage
    for (const f of this.allFairies) {
      if (f.isDead) continue;
      const { damage, inHazard } = this.arena.hazards.checkDamage(f, dt);
      if (damage > 0) {
        const actual = f.takeDamage(damage);
        if (f === this.player && actual > 0) {
          this.audio.play('water', 0.3);
          this.particles.emit('waterSplash', f.position);
        }
        if (f.isDead) {
          this._onFairyDeath(f, null);
        }
      }
    }

    // nectar healing
    const healEvents = this.nectar.update(this.allFairies, this.arena.flowers.getFlowers(), dt);
    if (healEvents) {
      for (const evt of healEvents) {
        if (evt.entity === this.player && evt.amount > 0.5) {
          this.particles.emit('nectarStream', evt.flower.position, {
            direction: new THREE.Vector3().subVectors(evt.entity.position, evt.flower.position).normalize()
          });
        }
      }
    }

    // stall warning for player
    this._stallBeepCooldown -= dt * 1000;
    if (this.player && !this.player.isDead && this.player.isStalling && this._stallBeepCooldown <= 0) {
      this.audio.play('stall', 0.3);
      this._stallBeepCooldown = 800;
    }

    // wing trail particles for all alive fairies
    for (const f of this.allFairies) {
      if (!f.isDead && f.speed > 3) {
        this.particles.emit('wingTrail', f.position);
        if (f.chargeLevel > 0.5) {
          this.particles.emit('chargeGlow', f.position);
        }
      }
      // spawn shimmer
      if (!f.isDead && f.isInvulnerable) {
        this.particles.emit('spawnShimmer', f.position);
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
    this.arena.update(dt);

    // update particles
    this.particles.update(dt);

    // update juice
    this.juice.update(rawDt);

    // update camera
    this.renderer.updateCamera(rawDt, this.player.isDead ? null : this.player, this.allFairies);

    // update HUD
    if (this.introFlow.isPlaying()) {
      this.hud.show();
      this.hud.update(this.player, this.renderer.camera);
    } else {
      this.hud.hide();
    }

    // render
    this.renderer.render();

    // end frame input
    this.input.endFrame();
  }

  _handlePlayerInput(dt) {
    if (this.input.wasClicked) {
      // thrust on click
      this.audio.init(); // ensure audio context started on user gesture
      this.audio.resume();
      this.physics.applyThrust(this.player, THRUST_FORCE * 0.5);
      this.audio.play('thrust', 0.3);

      // also add directional thrust if mouse is on the side
      const ndc = this.input.mouseNDC;
      this.player.velocity.x += ndc.x * THRUST_FORCE * 0.3;
      this.player.velocity.z -= ndc.y * THRUST_FORCE * 0.15;

      // boost momentum on click (player input contributes to momentum)
      this.player.momentum += 3;
    }

    // rapid clicks = maintain altitude (flappy-like)
    if (this.input.getClickRate() > 3) {
      this.player.momentum += 1 * dt;
    }

    // constant slight forward drift
    this.player.velocity.z -= FORWARD_SPEED * dt * 0.1;
  }

  _spawnPlayer() {
    const spawnPos = this.arena.spawnSystem.selectSpawn(this.allFairies, this.combat.recentExplosions);
    this.player.respawn(spawnPos);
    this.renderer.setCameraMode('follow');

    // start music on first spawn
    this.audio.init();
    this.audio.resume();
    this.audio.playLoop('music', 0.15);
  }

  _onRocketFired(rocket) {
    // apply recoil to shooter
    if (rocket.owner) {
      this.combat.applyRecoil(rocket.owner, rocket.direction, rocket.power * 3);
    }
  }

  _onRocketExplode(rocket) {
    const pos = rocket.position;

    // combat damage
    const results = this.combat.processRocketHit(rocket, this.allFairies);

    // effects
    this.audio.play('explosion', 0.6);
    this.particles.emit('explosion', pos);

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
    for (const hit of results.directHits) {
      this.audio.play('hit', 0.6);
      this.hud.showDamageNumber(hit.entity.position, hit.damage, 'direct', this.renderer.camera);
      if (hit.entity === this.player) this.juice.onPlayerHit(hit.damage);
    }
    for (const hit of results.splashHits) {
      this.hud.showDamageNumber(hit.entity.position, hit.damage, 'splash', this.renderer.camera);
      if (hit.entity === this.player) this.juice.onPlayerHit(hit.damage);
    }
    if (results.selfDamage > 0 && rocket.owner === this.player) {
      this.hud.showDamageNumber(this.player.position, results.selfDamage, 'self', this.renderer.camera);
    }

    // kills
    for (const kill of results.kills) {
      this._onKill(kill.killer, kill.victim);
    }
  }

  _onKill(killer, victim) {
    const killerName = killer === null ? victim === this.player ? 'You' : `Bot ${victim.id}`
      : killer === this.player ? 'You' : `Bot ${killer.id}`;
    const victimName = victim === this.player ? 'You' : `Bot ${victim.id}`;
    const isSelfKill = killer === null;

    this.hud.showKillFeed(isSelfKill ? victimName : killerName, victimName + (isSelfKill ? ' (self)' : ''));
    this.audio.play('kill', 0.5);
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
      if (wow && !this.replayCamera.isActive) {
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
    if (!fairy.isDead) {
      fairy.onDeath();
    }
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
    this.particles.emit('spawnShimmer', entity.position, { count: 10 });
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
}
