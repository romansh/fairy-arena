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
import { CloudMonster } from '../entities/CloudMonster.js';
import { ParticleSystem } from '../systems/ParticleSystem.js';
import { TracerSystem } from '../systems/TracerSystem.js';
import { BlobShadows } from '../systems/BlobShadows.js';
import { JuiceSystem } from '../systems/JuiceSystem.js';
import { emitRocketFlightEffects, emitLauncherBackblast } from '../systems/RocketEffects.js';
import { applyBalancedFlight } from '../systems/FlightModel.js';
import { emitFairyDeathEffects } from '../systems/DeathEffects.js';
import { HUD } from '../ui/HUD.js';
import { StartFlowController } from '../ui/StartFlowController.js';
import { TuningPanel } from '../ui/TuningPanel.js';
import { ArenaEditorPanel } from '../ui/ArenaEditorPanel.js';
import { ArenaPreview } from '../ui/ArenaPreview.js';
import { ScreenEffects } from '../ui/ScreenEffects.js';
import { PauseMenu } from '../ui/PauseMenu.js';
import { ScoringSystem } from '../systems/ScoringSystem.js';
import { createPerfMonitor } from '../debug/PerfMonitor.js';
import { DEV_TOOLS, STATS } from '../buildFlags.js';
import { assetUrl } from '../utils/assetUrl.js';
import { RespawnController } from '../ui/RespawnController.js';
import { TouchStickView } from '../ui/TouchStickView.js';
import { getControlCopy, getOnboardingHint } from '../ui/controlCopy.js';
import { Onboarding, markOnboarded, parseOnboardingOverride, shouldRunOnboarding } from '../ui/Onboarding.js';
import { EnvironmentBuilder } from '../arena/EnvironmentBuilder.js';
import {
  TEAM_COLORS, THRUST_FORCE, GRAVITY,
  STALL_SPEED, FORWARD_SPEED,
} from '../constants.js';
import { FIXED_TEAM_COUNT, normalizeRuntimeTuning, loadRuntimeTuning, saveRuntimeTuning, getBotCountForTeamSize, getFileRuntimeTuningDefaults } from './RuntimeTuning.js';
import { loadArenaConfigFromStorage, normalizeArenaConfig, saveArenaConfigToStorage, getFileArenaConfigDefaults } from './ArenaConfig.js';
import { clamp } from '../utils/math.js';
import { getArenaFloorY, applyWallSteerAssist } from './Physics.js';
import { createKeyRamp, updateKeyRamp, createMouseTakeover, updateMouseTakeover } from './steering.js';
import { computeCloudDifficulty, applyCloudDifficulty, getRoundBotSpeedMultiplier } from './Difficulty.js';
import { chooseSpawnHeading } from '../arena/SpawnSystem.js';
import { PLAYER_SPAWN_PROTECTION_DURATION } from '../constants.js';
import { recolorFairyMesh } from '../utils/ProceduralModels.js';
import { SpatialGrid } from '../utils/SpatialGrid.js';
import { PLAYER_SCOOP_BONUS, PLAYER_SCOOP_CREDIT_WINDOW_MS } from '../constants.js';
import { getPlatform, getAnalytics } from '../platform/index.js';
import {
  PLAYER_DEATH_BEAT_SEC,
  LOSS_SCREEN_AUTO_CONTINUE_SEC,
  LOSS_SCREEN_MIN_SHOW_SEC,
} from '../constants.js';
import { LivesSystem, RoundStats, formatLifeLostMessage } from '../systems/LivesSystem.js';
import { buildLossScreen, pickLossTip, formatLossCountdown, LOSS_COUNTDOWN_ROLE } from '../ui/lossScreen.js';
import { createAdBreaks } from '../systems/AdBreaks.js';
import { ContinuePrompt, buildContinuePromptCopy, getControlWait } from '../ui/ContinuePrompt.js';
import { OverlayCursor, findRectAt } from '../ui/OverlayCursor.js';

// After the free boost pick a click or key ends the round-clear overlay, but not the second click
// of a double click on the card.
const ROUND_CLEAR_SKIP_DELAY_MS = 400;
import { buildRoundOverlay } from '../ui/roundOverlay.js';
import { ensureInternalUiTheme } from '../ui/InternalUiTheme.js';
import {
  REWARDED_PLACEMENTS,
  REVIVE_OFFER_COUNTDOWN_SEC,
  REVIVE_DECLINED_MIN_COUNTDOWN_SEC,
  ROUND_BOOST_OFFER_SHOW_MS,
  ROUND_BOOST_RESULT_SHOW_MS,
  ROUND_BOOST_SECOND_SHOW_MS,
} from '../systems/AdPlacements.js';
import {
  buildAdBreakLine,
  buildRewardedOfferButton,
  buildRewardedOfferNote,
  buildRewardedOfferSlot,
  REWARDED_OFFER_BUTTON_ROLE,
  REWARDED_OFFER_SLOT_ROLE,
  REVIVE_OFFER_ID,
  REVIVE_OFFER_LABEL,
} from '../ui/rewardedOffer.js';
import { getSafeLocalStorage } from '../utils/safeStorage.js';
import { createSettings, DEFAULT_SETTINGS } from './Settings.js';
import { QualityManager, QUALITY_TIERS, getQualityTierSettings } from './QualityManager.js';
import { MetaProgress } from '../meta/MetaProgress.js';
import { DEFAULT_FREE_BOOST_ID, RoundBoostState, getRoundBoostEffects } from '../meta/RoundBoosts.js';
import {
  buildBoostOffer,
  buildBoostGrantedNote,
  buildBoostChipInner,
  buildBoostSkipHint,
  stackOfferLines,
  formatBoostStartMessage,
  parseBoostOfferId,
} from '../ui/boostOffer.js';
import { readWithLegacyCopy } from '../meta/Profile.js';
import { applyLookToFairyMesh, nextShotColor, nextTrailEmit } from '../meta/Cosmetics.js';
import { ROUND_PROGRESS_STORAGE_KEY, parseRoundProgress, serializeRoundProgress, getEndlessAdvanceCopy } from '../meta/RoundProgress.js';
import { DUST_COLOR, buildRoundRewardLine } from '../ui/roundReward.js';
import { ComboTracker, STAR_FAIRY_DUST, STAR_POWER, getComboDust, getNewRoundFeature, hasRoundFeature } from '../meta/RoundFeatures.js';
import { updateNearCameraFade } from '../systems/NearCameraFade.js';

const _playerLookDir = new THREE.Vector3();
const _playerMoveDir = new THREE.Vector3();
const _playerDebugBox = new THREE.Box3();
const _trajectoryStart = new THREE.Vector3();
const _trajectoryEnd = new THREE.Vector3();
const _trailSamplePoint = new THREE.Vector3();
const _trailTrimPoint = new THREE.Vector3();
const _trailSegment = new THREE.Vector3();
const _closestPointOnSegment = new THREE.Vector3();
const _playerCapturePoint = new THREE.Vector3();
const _hitDirectionWorld = new THREE.Vector3();
const _hitDirectionCamera = new THREE.Vector3();
const _cameraInverseQuat = new THREE.Quaternion();
const _hitSourceFallback = new THREE.Vector3();
const _impactReverseDir = new THREE.Vector3();
const _celebrationCenter = new THREE.Vector3();
const _segmentToPoint = new THREE.Vector3();
const _objectiveGlowPos = new THREE.Vector3();
const _muzzleSide = new THREE.Vector3();
const _muzzleAuxPosA = new THREE.Vector3();
const _muzzleAuxPosB = new THREE.Vector3();
const _tracerPos = new THREE.Vector3();
const _crosshairTargetNdc = new THREE.Vector3();
const _noSteer = { x: 0, y: 0 };

// Analog steering (cursor-follow, touch stick): rates and angles at full deflection, scaled by
// the -1..1 command.
const KEY_STEER_YAW_RATE = 2.3; // rad/s at full left / right
const KEY_STEER_PITCH_RATE = 2.4; // rad/s the nose moves towards the pitch below
const KEY_STEER_CLIMB_PITCH = 0.36; // nose-up angle at full up
const KEY_STEER_DIVE_PITCH = -0.5; // nose-down angle at full down
// Keyboard steering (arrow keys / WASD), on top of the mouse. A key press ramps up (steering.js):
// a tap is a small correction, a held key turns faster than the analog modes do. The keys move
// the heading directly, without the look smoothing, so the turn stops where the key is released.
const KEY_YAW_RATE = 3.3; // rad/s once left or right has been held for the ramp time
const KEY_PITCH_RATE = 2.4; // rad/s the nose rises or drops once up / down has been held that long
const KEY_CLIMB_PITCH = 0.5; // nose-up limit of the keys
const KEY_DIVE_PITCH = -0.62; // nose-down limit of the keys
const KEY_PITCH_HOLD_SEC = 0.12; // after up / down is released the nose stays put this long (taps add up)...
const KEY_PITCH_RETURN_RATE = 3; // ...then comes back to level at this rate (rad/s)
// Up / down move the fairy up and down the way left / right turn it: the altitude changes while
// the key is held and stops where it is released. Before, the vertical speed built up slowly
// and coasted on for ~1.5 s, so most of the change came after the release (a 0.4 s press:
// 0.5 m while held, 3-5 m after) and the view overshot the enemy it was brought to.
// Held: the vertical speed follows the nose, up to these speeds (m/s) at the nose limits, at
// this rate (1/s)... Up is the whole climb (the flight model flies level meanwhile): at the
// limit ~4.6 m/s against the ~9.4 m/s forward, a ~26 deg climb at an 18 deg view, about what
// a small mouse move gives. 9 m/s here (plus the free-flight lift) climbed at 43 deg and read
// as being pulled up instead of flying forward (play-test 2026-12-05).
const KEY_CLIMB_SPEED = 6;
const KEY_DIVE_SPEED = 11;
const KEY_CLIMB_RESPONSE = 9;
// ...released: the keys fly level at once (the nose follows) and the vertical speed left over
// decays at this rate (1/s) for this long (s).
const KEY_CLIMB_STOP_RATE = 8;
const KEY_CLIMB_STOP_SEC = 0.6;
// Lift share of the thrust in free (not level) flight, see applyBalancedFlight's climbAssist.
const FREE_FLIGHT_CLIMB_ASSIST = 0.42;

// "Mouse capture" preference: '1' = pointer lock (default on desktop), '0' = cursor-follow.
const MOUSE_CAPTURE_STORAGE_KEY = 'fairy-arena-mouse-capture';

/** `?capture=0|off|false` or `?capture=1|on|true` in the page URL; null when absent. */
export function parseMouseCaptureOverride(search) {
  if (!DEV_TOOLS) return null; // a test switch: not in the portal build
  if (typeof search !== 'string' || search.length === 0) return null;
  let value = null;
  try {
    value = new URLSearchParams(search).get('capture');
  } catch {
    return null;
  }
  if (value === null) return null;
  const normalized = value.trim().toLowerCase();
  if (['0', 'off', 'false', 'no'].includes(normalized)) return false;
  if (['1', 'on', 'true', 'yes'].includes(normalized)) return true;
  return null;
}

/**
 * Developer controls (arena tuning, free-fly spectator, the F8 shoot-sound switch) exist in dev
 * builds and in any build opened with `?dev=1`. Players never see them, and the portal build
 * (buildFlags.js: DEV_TOOLS off) does not contain them at all.
 */
export function isDevToolsEnabled(search = globalThis?.location?.search, buildIsDev = Boolean(import.meta.env?.DEV)) {
  if (!DEV_TOOLS) return false;
  if (buildIsDev) return true;
  if (typeof search !== 'string' || search.length === 0) return false;
  try {
    const value = new URLSearchParams(search).get('dev');
    return value !== null && ['1', 'true', 'on', 'yes'].includes(value.trim().toLowerCase());
  } catch {
    return false;
  }
}

// Captured-mouse look: radians per pixel at sensitivity 1.0 (the player setting multiplies it).
const BASE_LOOK_SENSITIVITY = 0.0032;

// Cloud warning beep: a danger cue, not a machine gun. Interval from the edge of the warning
// range (urgency 0) to touching distance (urgency 1), and a gentler level than before.
const CLOUD_BEEP_INTERVAL_FAR_MS = 1600;
const CLOUD_BEEP_INTERVAL_NEAR_MS = 700;
const CLOUD_BEEP_VOLUME_SCALE = 0.8;

const ROUND_PROGRESS_MAX_WINS = 10;
const ROUND_RESET_DELAY_MS = 2800;
const FINAL_CYCLE_DELAY_MS = 7600;
const FINAL_CYCLE_MESSAGE_SWAP_MS = 3600;
const KNOCKBACK_TRAIL_LIFETIME_MS = 1500;
const KNOCKBACK_TRAIL_MAX_POINTS = 52;
const KNOCKBACK_TRAIL_DEFAULT_LENGTH_METERS = 10;
const KNOCKBACK_TRAIL_MIN_LENGTH_METERS = 3;
const KNOCKBACK_TRAIL_MAX_LENGTH_METERS = 30;
const SHOOT_AUDIO_STYLE_STORAGE_KEY = 'fairy-arena-shoot-audio-style';

const ROUND_ADVANCE_COPY = {
  2: { line1: '+1 Fairy per team', line2: 'Speed increased', line3: '' },
  3: { line1: '+1 Fairy per team', line2: 'Speed increased', line3: 'Match intensity rising' },
  4: { line1: '+1 Fairy per team', line2: 'Speed increased', line3: 'Chaos level: higher' },
  5: { line1: '+1 Fairy per team', line2: 'Speed increased', line3: 'Field pressure increasing' },
  6: { line1: '+1 Fairy per team', line2: 'Speed increased', line3: 'Fairies becoming harder to control' },
  7: { line1: '+1 Fairy per team', line2: 'Speed increased', line3: 'High chaos state' },
  8: { line1: '+1 Fairy per team', line2: 'Speed increased', line3: 'Critical intensity reached' },
  9: { line1: '+1 Fairy per team', line2: 'Speed increased', line3: 'Near maximum chaos' },
  10: { line1: '+1 Fairy per team', line2: 'Maximum speed', line3: 'Final chaos state' },
};

// Star Power in the HUD boost chip (same shape as a round boost for buildBoostChipInner).
const STAR_POWER_CHIP = Object.freeze({ id: 'star-power', title: 'Star Power', color: STAR_POWER.color });

function _pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function getShotPowerMultiplier(setting = 5) {
  const normalized = THREE.MathUtils.clamp((setting - 1) / 39, 0, 1);
  return THREE.MathUtils.lerp(0.5, 20, normalized);
}

function clampFinite(value, min, max, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return clamp(numeric, min, max);
}

export function getAvailableObjectiveTeams(bots) {
  const teams = new Set();
  for (const bot of bots) {
    if (!bot || bot.teamId == null || bot.teamId === 0) continue;
    if (bot.isDead || bot.gameState !== 'active') continue;
    teams.add(bot.teamId);
  }
  return [...teams];
}

export function pickObjectiveTeams(availableTeams, desiredCount = 3) {
  const pool = [...availableTeams];
  const selected = [];
  const count = Math.min(desiredCount, pool.length);
  for (let i = 0; i < count; i++) {
    const index = Math.floor(Math.random() * pool.length);
    selected.push(pool.splice(index, 1)[0]);
  }
  return selected;
}

export function getDesiredBotCountFromTeamSize(teamSize) {
  return getBotCountForTeamSize(teamSize);
}

export function getBotTeamForIndex(index, teamSize) {
  const allyBotCount = Math.max(0, Math.round(teamSize) - 1);
  return index < allyBotCount ? 0 : 1;
}

export class Game {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    // Player settings (sound, music, volume, sensitivity) and the developer-controls switch.
    this.settings = options.settings ?? createSettings();
    this._devTools = options.devTools ?? isDevToolsEnabled();
    this._settingsListenerOff = this.settings.subscribe((next, changed) => this._handleSettingsChanged(next, changed));
    // Portal SDK facade + funnel analytics: shared with main.js, injectable for tests, no-ops without the SDK.
    this.platform = options.platform ?? getPlatform();
    this.analytics = options.analytics ?? getAnalytics();
    this._platformReady = this.platform.init?.();
    this.analytics.attachLifecycle?.();
    this._getAdBreaks(); // ad policy; resolves the adblock check once, early
    this.runtimeTuning = normalizeRuntimeTuning(options.runtimeTuning);
    this.arenaConfig = normalizeArenaConfig(options.arenaConfig ?? (DEV_TOOLS ? loadArenaConfigFromStorage() : getFileArenaConfigDefaults()));
    this._defaultRuntimeTuning = normalizeRuntimeTuning(getFileRuntimeTuningDefaults());
    this._defaultArenaConfig = normalizeArenaConfig(getFileArenaConfigDefaults());

    // Optional WebGL context requested early by the loader (see requestWebGLContext).
    this._webglContext = options.webglContext ?? null;

    // A loader passes stagedSetup and runs getSetupSteps() itself, yielding
    // to the browser between steps; otherwise construction is synchronous.
    if (options.stagedSetup === true) return;
    for (const step of this.getSetupSteps()) step.run();
  }

  /**
   * Construction in its original order, split into steps that each fit in one
   * main-thread task. Steps marked needsModels create model instances, so the
   * model library must be loaded before they run.
   * @returns {{ id: string, needsModels: boolean, run: () => void }[]}
   */
  getSetupSteps() {
    return [
      { id: 'core', needsModels: false, run: () => this._setupCore() },
      { id: 'arena', needsModels: true, run: () => this._setupArena() },
      { id: 'systems', needsModels: true, run: () => this._setupSystems() },
      { id: 'ui', needsModels: false, run: () => this._setupUi() },
      { id: 'state', needsModels: false, run: () => this._setupState() },
    ];
  }

  _setupCore() {
    const canvas = this.canvas;
    // core (audio first: its worker synthesises the sounds while the rest loads)
    this.audio = new Audio();
    this.audio.prepare();
    this.renderer = new Renderer(canvas, { context: this._webglContext });
    this.renderer.setArenaConfig(this.arenaConfig);
    this.renderer.onContextLost?.(() => this._handleContextLost());
    this._setupQuality();
    this.input = new Input(canvas);
    // Mouse capture (pointer lock) or cursor-follow; see setMouseCaptureEnabled.
    this._mouseCaptureEnabled = this._loadMouseCapturePreference();
    this.input.setCaptureEnabled(this._mouseCaptureEnabled);
    this.physics = new Physics(this.arenaConfig);
    this._masterVolume = this._loadMasterVolume();
    // Sound state before anything can play: settings, the portal's mute switch and ads.
    this._attachPlatformAudioHooks();
    this._syncAudioOutput();
    // Registered with the input itself so no first click is missed while the
    // remaining steps are still pending. Nothing plays before it: the Audio object has no
    // AudioContext until init() runs here, and a game that is muted keeps the context asleep.
    this.input.onFirstInteraction(() => {
      this.audio.init();
      this._syncAudioOutput({ resume: true });
    });
  }

  // The arena editor's preview owns a second WebGL context (about 250 ms to create and one
  // more context on weak devices). Players never open the editor, so it is created on first use.
  _getArenaPreview() {
    if (!DEV_TOOLS) return null;
    if (!this.arenaPreview) this.arenaPreview = new ArenaPreview(this.renderer.scene);
    return this.arenaPreview;
  }

  _setupArena() {
    // arena
    this.arena = new Greenhouse(this.renderer.scene, this.arenaConfig);
    // The demo-battle camera keeps clear of the trees (their crowns would fill the screen).
    this.renderer.setSpectatorObstacleSource?.(() => this.arena?.getStaticObstacles?.() ?? []);
  }

  _setupSystems() {
    // systems
    this.combat = new CombatSystem();
    this.combat.setLaserPushProfile(this.runtimeTuning.pointBlankPushRadii);
    this.combat.setShotPower(getShotPowerMultiplier(this.runtimeTuning.shotPower));
    this.weapon = new MomentumWeapon();
    this.weapon.setAutoFireFilter((entity) => this._isEnemyForCrosshair(entity));
    this.cloud = new CloudMonster(this.renderer.scene);
    // Enemies knocked into a wall or the ceiling rebound toward the cloud (Physics WALL_RICOCHET).
    this.physics.setWallRicochetTarget((entity) => this._getWallRicochetTarget(entity));
    // ...and a shot on an enemy already at the wall turns that way at once instead of pressing it in.
    this.combat.setPushFilter((target, push) => this.physics.deflectPushOffWalls(target, push));
    this.cloud.setRuntimeTuning(this.runtimeTuning);
    this.particles = new ParticleSystem(this.renderer.scene);
    this.tracers = new TracerSystem(this.renderer.scene);
    this.juice = new JuiceSystem(this.renderer);
    this.environmentBuilder = new EnvironmentBuilder({
      arena: this.arena,
      physics: this.physics,
      renderer: this.renderer,
      cloud: this.cloud,
      onApplied: (config) => {
        this.arenaConfig = config;
        this._knockbackTrailLengthMeters = clamp(
          Number(config?.trailLengthMeters ?? KNOCKBACK_TRAIL_DEFAULT_LENGTH_METERS),
          KNOCKBACK_TRAIL_MIN_LENGTH_METERS,
          KNOCKBACK_TRAIL_MAX_LENGTH_METERS,
        );
        this.arenaEditor?.setValue(config);
      },
    });
  }

  _setupUi() {
    // ui
    this.hud = new HUD(this.renderer);
    this.hud.setCoinAwardAnchor?.(() => this._getCoinAwardAnchor());
    this.startFlow = new StartFlowController({
      onPlayActivated: () => this._startRoundFromTitleActivation(),
      onLookPicked: (id) => this._handleLookPick(id),
    });
    this.respawnFlow = new RespawnController();
    this.screenEffects = new ScreenEffects();
    this.scoring = new ScoringSystem();
    this.pauseMenu = new PauseMenu();
    this.touchStick = new TouchStickView();
    this._controlCopyMode = null; // input mode the control hints were last written for
    this.pauseMenu?.setSoundCallbacks?.({
      onOpen: () => this.audio?.play?.('uiWhoosh', 0.22),
      onClose: () => this.audio?.play?.('uiWhoosh', 0.18),
      onNavigate: () => this.audio?.play?.('uiWhoosh', 0.1),
      onConfirm: () => this.audio?.play?.('uiClick', 0.18),
      onVolumePreview: (_volume, commit = false) => {
        this.audio?.play?.('uiPop', commit ? 0.22 : 0.14);
      },
    });
    this.perf = createPerfMonitor(); // a no-op object in builds without statistics
    // The tuning panel and the arena editor are developer tools: the portal build has neither.
    this.tuningPanel = null;
    this.arenaEditor = null;
    if (DEV_TOOLS) {
      this.tuningPanel = new TuningPanel(
        this.runtimeTuning,
        (nextTuning) => {
          this.applyRuntimeTuning(nextTuning);
        },
        async () => {
          await this.refreshRuntimeTuningFromFile();
        },
      );
      this.arenaEditor = new ArenaEditorPanel(this.arenaConfig, {
        onChange: (nextConfig) => {
          this.applyArenaConfig(nextConfig);
        },
        onToggle: (isOpen) => {
          if (isOpen || this.arenaPreview) this._getArenaPreview().toggle(isOpen);
          if (isOpen && document.pointerLockElement && document.exitPointerLock) {
            document.exitPointerLock();
          }
        },
      });
    }
  }

  _setupState() {
    // entities
    this.player = null;
    this.bots = [];
    this.allFairies = [];
    this.allEntities = []; // fairies + rockets
    this._physicsEntities = []; // reusable array to avoid filter() per frame
    this._spatialGrid = new SpatialGrid(4.5); // rebuilt each frame for O(1) neighbour lookups
    this._cloudFrame = 0;
    
    // deferred bot creation to avoid frame stalls during intro
    this._botCreationQueue = []; // array of bot indices to create
    this._expectedBotCount = 0; // how many bots we should have total

    // state
    this._running = false;
    this._lastTime = 0;
    this._respawnTimers = new Map();
    this._stallBeepCooldown = 0;
    this._holdThrustCooldown = 0;
    this._hitStopTimer = 0;
    this._activeMusicState = 'none';
    this.teamCloudCaptures = { 0: 0, 1: 0 };
    this._countedCloudCaptureBotIds = new Set();
    this._lookSensitivity = BASE_LOOK_SENSITIVITY * (this.settings?.get?.('sensitivity') ?? 1);
    this._lookSmoothingFactor = 0.22; // 0.18-0.28 for responsive yet smooth control
    this._targetFacingYaw = 0;
    this._targetLookPitch = 0;
    this._keySteering = false; // true while the keyboard, not the mouse, was the last to steer
    this._keyRamp = createKeyRamp(); // how long each steering key has been held (see steering.js)
    this._keyPitchIdleSec = KEY_PITCH_HOLD_SEC; // seconds since up / down was released
    this._keyLevelSec = 0; // seconds the keys have flown level (see KEY_CLIMB_STOP_SEC)
    this._mouseTakeover = createMouseTakeover(); // captured-mouse travel: a real move or a stray count
    this._shootAudioStyle = this._loadShootAudioStyle();
    this._cloudBeepCooldown = 0;
    this._cloudBreathCooldown = 0;
    this._capturedBotCount = 0; // track bots consumed by cloud for respawn wave
    this._runtimeTuningReloadPromise = null;
    this._runtimeTuningSaveTimer = null;
    this._runtimeTuningSavePromise = null;
    this._currentTeamSize = this._loadPersistedCurrentTeamSize();
    this._endlessRounds = this._loadPersistedEndlessRounds(); // rounds played past the last scripted one
    this._pointerUnlockGraceUntil = 0;
    this._pointerRelockAfter = 0;
    this._pauseResumePending = false;
    this._photoPauseActive = false;
    this._lastPauseToggleAt = 0;
    this._pointerLockHintMessage = 'Click to continue flying';
    this._intentionalPointerUnlockUntil = 0;
    this._roundDurationSec = 180;
    this._roundTimeRemainingSec = this._roundDurationSec;
    this._overtimeTriggered = false;
    this._roundResetTimer = null;
    this._roundResetPending = false;
    this._roundResetAutoContinue = null; // { remainingSec, elapsedSec, minShowSec } while the loss screen counts down
    this._lives = new LivesSystem(); // the player's lives in this round; refilled at every round start / retry
    this._roundStats = new RoundStats(); // survival time, pushes and scoops of this attempt (loss screen)
    this._lastLossTip = null;
    this._autoPausePending = false; // focus was lost while a pause was not possible (death beat, round overlay)
    this._roundCommentary = { shown: new Set() };
    this._finalVictoryCelebration = {
      active: false,
      time: 0,
      duration: 0,
      center: new THREE.Vector3(),
    };
    this._cycleMessageTimer = null;
    this._overlayQueue = []; // queued { title, subtitle, overlayOptions, onShown }
    this._overlayShownAt = 0; // performance.now() when current overlay was shown
    this._overlayMinShowMs = 420; // default minimum ms before click can skip current overlay
    this._overlayCurrentMinShowMs = 420; // per-overlay minimum (can be lowered for urgent messages)
    this._overlayClickHandlerBound = null; // current click-skip handler
    this._overlayGlobalPointerDownHandlerBound = null;
    this._overlayPointerEventsBeforePause = null;
    this._pendingResetCallback = null; // reset callback for click-skip to invoke
    this._roundResetClickOnly = false;
    this._freeSpectatorState = {
      active: false,
      savedPlayerState: null,
    };
    this._roundClearCounts = this._loadRoundClearCounts();
    this._ensureRoundClearCountsLength();
    this._knockbackTrails = new Map();
    this._knockbackTrailLengthMeters = clamp(
      Number(this.arenaConfig?.trailLengthMeters ?? KNOCKBACK_TRAIL_DEFAULT_LENGTH_METERS),
      KNOCKBACK_TRAIL_MIN_LENGTH_METERS,
      KNOCKBACK_TRAIL_MAX_LENGTH_METERS,
    );
    this._syncAudioPreferencesToRuntimeTuning();
    this._syncRoundProgressHud();
    this.startFlow?.setRoundIntro?.(this._getRoundNumber());
    this.hud?.setIntroHintsVisible?.(this.startFlow?.shouldSpectate?.() === true);
    this._setupOnboarding();
    this._setupMetaProgress();

    this.input.onPointerLockChange((isLocked) => {
      this._handlePointerLockChange(isLocked);
    });
    this.input.onPointerLockRefused(() => {
      this._handlePointerLockRefused();
    });
    this._syncControlModeUi();
    this._applyPlatformDeviceType();

    this._update = this._update.bind(this);

    this._openPauseMenu = this._openPauseMenu.bind(this);
    this._enterFreeSpectatorMode = this._enterFreeSpectatorMode.bind(this);
    this._restorePlayerFromFreeSpectator = this._restorePlayerFromFreeSpectator.bind(this);
    this._updateFreeSpectator = this._updateFreeSpectator.bind(this);
    this._requestPauseResume = this._requestPauseResume.bind(this);
    this._finalizePauseResume = this._finalizePauseResume.bind(this);
    this._handlePauseToggleKeyDown = this._handlePauseToggleKeyDown.bind(this);
    this._handlePauseContextMenu = this._handlePauseContextMenu.bind(this);
    this._handleWindowBlur = this._handleWindowBlur.bind(this);
    this._handlePauseButtonClick = this._handlePauseButtonClick.bind(this);
    this._handlePointerLockChange = this._handlePointerLockChange.bind(this);
    this._requestPointerLockSafely = this._requestPointerLockSafely.bind(this);
    this._requestPointerLockFromUserGesture = this._requestPointerLockFromUserGesture.bind(this);

    // Pause / brake state. The key listeners themselves are attached in _attachPauseListeners().
    this._pointerLockHeldThisRound = false; // pointer lock was held since the round started
    this._pointerLockLostPending = false; // lock lost while a pause was not allowed yet
    this._keyboardRound = false; // round started from the keyboard and no lock gained since
    this._awaitingRelockClick = false; // menu closed with Esc: frozen until a click re-locks the mouse
    this._controlWait = null; // after an ad / offer: { kind: 'lock' | 'focus', revive } (see _holdForControl)
    this._brakeFactor = 1; // 1 = full speed, eased towards the brake factor while braking
    this._pauseListenersAttached = false;

    // Losing the window (alt-tab, an ad, a click outside the embed) pauses an active round.
    window.addEventListener('blur', this._handleWindowBlur);

    // The game's own cursor for the buttons of a round overlay while the mouse is captured
    // (_syncOverlayCursor). The press is taken in the capture phase, ahead of Input's mousedown
    // on the canvas: a press on a button must not also count as a click into the game.
    this._overlayCursor = null;
    this._canvasCursor = '';
    this._handleOverlayCursorMove = this._handleOverlayCursorMove.bind(this);
    this._handleOverlayCursorDown = this._handleOverlayCursorDown.bind(this);
    window.addEventListener('mousemove', this._handleOverlayCursorMove);
    window.addEventListener('mousedown', this._handleOverlayCursorDown, { capture: true });

    // On-screen pause button (mouse and touch). Its visibility follows the game state.
    this._pauseButton = document.getElementById('pause-button');
    this._pauseButtonShown = false;
    this._pauseButton?.addEventListener('click', this._handlePauseButtonClick);
    this._pauseButtonTimer = setInterval(() => this._syncPauseButton(), 150);

    // On-screen sound button, to the left of the pause button. It shares the pause button's
    // visibility and shows the effective state: off while the portal or an ad has muted the game.
    this._soundButton = document.getElementById('sound-button');
    this._soundButtonShown = false;
    this._handleSoundButtonClick = this._handleSoundButtonClick.bind(this);
    this._soundButton?.addEventListener('click', this._handleSoundButtonClick);
    this._syncSoundButton();

    // Page Visibility API: reset frame timer when tab returns to foreground so
    // the first frame after hiding (e.g. screen recording, alt-tab) doesn't
    // produce a huge dt spike that causes a visible stutter / audio hitch.
    // A tab that goes to the background pauses an active round.
    this._onVisibilityChange = this._handleVisibilityChange.bind(this);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
  }

  _handleVisibilityChange() {
    if (document.hidden) {
      // A background tab makes no sound: the audio context sleeps until the tab is back.
      this.audio?.suspend?.();
      if (!this._autoPause()) this._deferAutoPause();
      return;
    }
    this._lastTime = performance.now();
    this.renderer?.refreshAfterVisibilityReturn?.();
    // Back in the tab: sound returns unless the game is muted (it wakes on unmute then).
    this._syncAudioOutput({ resume: true });
  }

  _openPauseMenu({ toggle = false, releasePointerLock = true, defaultView = 'main', auto = false } = {}) {
    if (this._photoPauseActive) return;
    // An ad owns the screen (and the freeze): no menu opens over it, the game resumes by itself afterwards.
    if (this._adPaused === true) return;
    // prevent rapid open/close loops by debouncing pause toggles
    // (an automatic pause must never be swallowed by the debounce: the player lost control)
    const _now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (!auto && this._lastPauseToggleAt && (_now - this._lastPauseToggleAt) < 600) return;
    this.hud?.show?.();
    this._updateTeamObjectivesUI();
    this._syncRoundProgressHud();
    this.hud?.setIntroHintsVisible?.(this.startFlow?.shouldSpectate?.() === true);
    this._setPointerLockHintMessage();
    const wasFreeSpectator = this._freeSpectatorState?.active === true;
    if (releasePointerLock && globalThis?.document?.pointerLockElement) {
      this._intentionalPointerUnlockUntil = performance.now() + 750;
    }
    const onResume = () => {
      this._requestPauseResume();
    };
    // RESTART and MAIN MENU close the menu themselves afterwards, and a closed menu no longer
    // runs the resume path: undo here what opening it changed (pause HUD, hidden title screen
    // and round overlay), or the title screen would stay hidden with no PLAY button.
    // The pause menu asks "Restart from round 1?" before it calls this.
    const onRestart = () => {
      this._finalizePauseResume();
      this._resetRound({ rebuildBots: true, resetScore: true, resetTeamSize: true });
    };
    // Back to the title screen: the round in play is dropped, the round progress and score stay.
    const onMainMenu = () => {
      this.hud?.clearAlerts?.();
      this._finalizePauseResume();
      this._resetRound({ rebuildBots: true });
    };
    const onExit = () => {
      this.hud?.setPauseMode?.(false);
      this.startFlow?.setOverlaySuppressed?.(false);
      this._setRoundOverlaySuppressedForPause(false);
      this._enterFreeSpectatorMode();
    };
    const pauseOptions = {
      defaultView,
      roundLabel: `ROUND ${this._getRoundNumber()}  |  ${this._getCurrentTeamSize()} PER TEAM`,
      devTools: this._areDevToolsEnabled(),
      settings: this._buildPauseSettingsState(),
      onMainMenu,
      onSettingsChange: (nextSettings) => {
        this._applyPauseSettings(nextSettings);
      },
      onResetDefaults: () => {
        this._resetPauseSettingsToDefaults();
        return this._buildPauseSettingsState();
      },
      onResumeRequest: () => {
        this._requestPauseResume();
      },
      releasePointerLock,
      onDismiss: () => {
        this.pauseMenu?.close?.({ invokeResume: false });
        this._pauseResumePending = false;
        this.hud?.setPauseMode?.(false);
        this.startFlow?.setOverlaySuppressed?.(false);
        this._setRoundOverlaySuppressedForPause(false);
        this._lastPauseToggleAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (!wasFreeSpectator && this._freeSpectatorState.active) {
          this._restorePlayerFromFreeSpectator();
        }
        this._reacquirePointerLockAfterPause();
      },
    };
    if (toggle) {
      if (this.pauseMenu?.isPaused) {
        this._requestPauseResume();
      } else {
        this.startFlow?.setOverlaySuppressed?.(true);
        this._setRoundOverlaySuppressedForPause(true);
        this.pauseMenu.toggle(onResume, onRestart, onExit, pauseOptions);
        this.hud?.setPauseMode?.(this.pauseMenu?.isPaused === true);
        this._lastPauseToggleAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      }
      return;
    }

    this.startFlow?.setOverlaySuppressed?.(true);
    this._setRoundOverlaySuppressedForPause(true);
    this.pauseMenu.pause(onResume, onRestart, onExit, pauseOptions);
    this.hud?.setPauseMode?.(true);
    this._lastPauseToggleAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    this._syncPauseButton();
  }

  _isTextEntryTarget(target) {
    const tag = target?.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable === true) return true;
    if (tag !== 'INPUT') return false;
    const type = String(target?.type ?? 'text').toLowerCase();
    return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image'].includes(type);
  }

  _handlePauseToggleKeyDown(e) {
    let defaultPrevented = false;
    const preventOnce = () => {
      if (defaultPrevented) return;
      defaultPrevented = true;
      e.preventDefault();
    };

    // While the game is running Tab and Space are game keys (Space brakes): they must neither
    // scroll the page nor move focus. Auto-repeat is included. Open menus keep both keys
    // (focus navigation, buttons), and text fields keep them for typing.
    const isTabOrSpace = e.code === 'Tab' || e.code === 'Space';
    if (isTabOrSpace && !this.pauseMenu?.isPaused && !this._photoPauseActive && !this._isTextEntryTarget(e.target)) {
      preventOnce();
    }

    if (e.repeat) return;
    if (DEV_TOOLS && (e.code === 'F4' || e.key === 'F4')) {
      // Photo / debug pause (F4) should be available only in dev mode.
      if (!import.meta.env.DEV) return;
      e.preventDefault();
      this._togglePhotoPause();
      return;
    }
    if (DEV_TOOLS && e.code === 'F8') {
      if (!this._areDevToolsEnabled()) return;
      e.preventDefault();
      this._toggleShootAudioStyle();
      return;
    }
    // M: sound on / off, in play and in the menu (not while typing, not as a browser shortcut).
    if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (this._isTextEntryTarget(e.target)) return;
      e.preventDefault();
      this._toggleSound();
      return;
    }

    if (this._photoPauseActive) return;

    // The "PLAY" prompt after an ad: Enter / Space answer it like the click (a key press is a user
    // activation, so the pointer lock can be asked for right here).
    if (this._controlWait?.kind === 'lock' && this._awaitingRelockClick === true && !this.pauseMenu?.isPaused) {
      if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
        preventOnce();
        this.input?.swallowBrakeKey?.(); // the Space that answers the prompt must not brake
        this._requestPointerLockSafely({ force: true });
        return;
      }
    }

    if (this._roundResetClickOnly && !this.pauseMenu?.isPaused) {
      const isContinueKey = e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Tab';
      if (isContinueKey) {
        preventOnce();
        // The Space that dismisses the overlay must not also brake the next round.
        this.input?.swallowBrakeKey?.();
        const continued = this._completeRoundResetClickToContinue();
        // The overlay may have given the cursor back for a click; a key press can take it again.
        if (continued && this._pointerLockHeldThisRound === true) this._requestPointerLockSafely({ force: true });
        return;
      }
      // The loss screen counts down by itself, so P / Esc pause it like normal play
      // (the countdown runs on game time and waits under the menu).
      const isPauseKey = e.code === 'KeyP' || e.code === 'Escape';
      if (!this._roundResetAutoContinue || !isPauseKey) return;
    }

    if (this._tryStartRoundFromKey(e)) {
      preventOnce();
      return;
    }

    if (this._tryRejoinFromKey(e)) {
      preventOnce();
      return;
    }

    const isPauseKey = e.code === 'KeyP' || e.code === 'Escape';
    if (!isPauseKey) return;
    if (e.code === 'KeyP') {
      if (e.ctrlKey || e.metaKey || e.altKey) return; // browser shortcuts such as Ctrl+P
      if (this._isTextEntryTarget(e.target)) return;
    }

    if (this.pauseMenu?.isPaused) {
      // Some browsers deliver the Esc that dropped the pointer lock as well: it must not
      // close the menu that this very unlock just opened.
      if (e.code === 'Escape') {
        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (now - (this._lastPauseToggleAt ?? 0) < 350) return;
      }
      // With the restart question open, Esc / P answer "Cancel": they close the question, not the menu.
      if (this.pauseMenu.dismissConfirm?.() === true) return;
      if (e.code === 'Escape') this._requestPauseResume({ userGesture: false });
      else this._requestPauseResume();
      return;
    }

    this._openPauseMenu({ toggle: false, releasePointerLock: true, defaultView: 'main' });
  }

  /**
   * Enter / NumpadEnter / Space on the attract screen start the round like a click:
   * the Input registers the same click (and the same first-interaction audio unlock),
   * and the normal start flow reacts to it. Returns true when the key was consumed.
   */
  _tryStartRoundFromKey(e) {
    if (e.code !== 'Enter' && e.code !== 'NumpadEnter' && e.code !== 'Space') return false;
    if (!this._running || this.pauseMenu?.isPaused || this._photoPauseActive) return false;
    if (this._freeSpectatorState?.active) return false;
    if (this.startFlow?.shouldSpectate?.() !== true) return false;
    if (this._isTextEntryTarget(e.target)) return false;
    if (typeof this.input?.registerKeyboardClick !== 'function') return false;

    this.input.registerKeyboardClick(e.code);
    // A keyboard start does not ask for the pointer lock: this round counts as lock-free
    // until the player clicks and gets one.
    this._pointerLockHeldThisRound = this.input.isPointerLocked === true;
    this._keyboardRound = !this._pointerLockHeldThisRound;
    this._pointerLockLostPending = false;
    return true;
  }

  /**
   * PLAY was activated without a pointer (assistive tech, a script): there is no mousedown for the
   * canvas to see, so it starts the round the way the Enter key does. Real clicks and taps never
   * get here: the title screen ignores the pointer and they reach the canvas.
   */
  _startRoundFromTitleActivation() {
    return this._tryStartRoundFromKey({ code: 'Enter', target: null });
  }

  /** Enter / NumpadEnter / Space answer the legacy "Click to rejoin" prompt like a click. */
  _tryRejoinFromKey(e) {
    if (e.code !== 'Enter' && e.code !== 'NumpadEnter' && e.code !== 'Space') return false;
    if (this.pauseMenu?.isPaused || this._isTextEntryTarget(e.target)) return false;
    if (this.respawnFlow?.isAwaitingRejoin?.() !== true) return false;
    this.input?.swallowBrakeKey?.();
    return this.respawnFlow.requestRejoin?.() === true;
  }

  _handlePauseButtonClick(e) {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    // A pressed button keeps focus, and Space on a focused button would click it again.
    this._pauseButton?.blur?.();
    if (!this._isAutoPauseEligible()) return;
    this._openPauseMenu({ toggle: false, releasePointerLock: true, defaultView: 'main' });
  }

  _handleWindowBlur() {
    if (!this._autoPause()) this._deferAutoPause();
  }

  /**
   * Focus went away while a pause was not possible yet (death beat, respawn delay, loss
   * screen, round overlays): remember it, and pause once play resumes if focus is still gone.
   */
  _deferAutoPause() {
    if (!this._running || this._isGamePaused()) return;
    if (this.startFlow?.isGameplayActive?.() !== true) return;
    if (this._freeSpectatorState?.active) return;
    this._autoPausePending = true;
  }

  /** Called every playable frame: carries out a deferred focus-loss pause. */
  _consumeDeferredAutoPause() {
    if (this._autoPausePending !== true) return false;
    const doc = globalThis.document;
    const focused = doc?.hidden !== true && (typeof doc?.hasFocus !== 'function' || doc.hasFocus() === true);
    if (focused) {
      // The player came back before play resumed: nothing to do.
      this._autoPausePending = false;
      return false;
    }
    if (!this._isAutoPauseEligible()) return false;
    this._autoPausePending = false;
    return this._autoPause();
  }

  /** True while a round is being played and losing control of the fairy would cost the player. */
  _isAutoPauseEligible() {
    if (!this._running) return false;
    if (this._isGamePaused()) return false;
    if (this.startFlow?.isGameplayActive?.() !== true) return false; // attract screen
    if (this._freeSpectatorState?.active) return false;
    if (this._roundResetPending || this._roundResetClickOnly) return false; // round overlays
    if (this._finalVictoryCelebration?.active) return false;
    if (this._roundOverlay && parseFloat(this._roundOverlay.style?.opacity ?? '0') > 0.3) return false;
    if (this.respawnFlow?.isBlockingGameplay?.()) return false; // death beat / rejoin prompt
    if (this.tuningPanel?._isOpen || this.arenaEditor?.isOpen) return false;
    return true;
  }

  /** Opens the pause menu because the player lost control (window, tab or pointer lock). */
  _autoPause() {
    if (!this._isAutoPauseEligible()) return false;
    this._pointerLockLostPending = false;
    this._autoPausePending = false;
    this._openPauseMenu({ toggle: false, releasePointerLock: true, defaultView: 'main', auto: true });
    return this.pauseMenu?.isPaused === true;
  }

  // --- portal SDK / funnel hooks (no-ops while this.platform / this.analytics are missing) ---

  /**
   * Called every frame with the frozen state. A pause that interrupts a live round is a gameplay
   * break for the portal; the matching resume starts gameplay again. A pause over the attract
   * screen or a round overlay is not (the round was not live). `_platformLive` is the live state
   * of the last running frame.
   */
  _notePlatformPause(paused) {
    if (paused) {
      // An ad freeze is not a pause of the player's: the platform facade already stops and restarts
      // gameplay around ads, and no menu was opened, so there is nothing to report here.
      if (this._adPaused === true) return;
      if (this._platformPaused) return;
      this._platformPaused = true;
      if (!this._platformLive) return;
      this.platform?.gameplayStop?.();
      this.analytics?.track?.('pause_opened', { round: this._getRoundNumber() });
      return;
    }
    const wasPaused = this._platformPaused === true;
    this._platformPaused = false;
    this._platformLive = this.platform ? this._isAutoPauseEligible() : false;
    if (wasPaused && this._platformLive) this.platform?.gameplayStart?.();
  }

  /**
   * A round becomes interactive when the start flow enters its handoff: the attract-screen click,
   * the automatic start of the next round and the rejoin after a death all go through it.
   */
  _notePlatformRoundStart() {
    const handoff = this.startFlow?.isHandoff?.() === true;
    const started = handoff && this._platformHandoffSeen !== true;
    this._platformHandoffSeen = handoff;
    if (!started) return;
    this._adBreaks?.placements.noteRoundStarted();
    this._platformLive = true;
    this.platform?.gameplayStart?.();
    this.analytics?.trackOnce?.('play_clicked');
    this.analytics?.track?.('round_start', { round: this._getRoundNumber() });
  }

  /** The player's team won the round. `completedRounds` already counts this win. */
  _notePlatformRoundWin(completedRounds, roundLimit, reachedMastery) {
    this._adBreaks?.placements.noteRoundEnded('win');
    this._platformLive = false;
    this.platform?.gameplayStop?.();
    const seconds = Math.max(0, (this._roundDurationSec ?? 0) - (this._roundTimeRemainingSec ?? 0));
    this.analytics?.track?.('round_win', { round: this._getRoundNumber(), seconds: Math.round(seconds), overtime: this._overtimeTriggered === true });
    if (roundLimit > 0) this.platform?.reportProgress?.((completedRounds / roundLimit) * 100);
    if (!reachedMastery) return;
    this.platform?.happyTime?.();
    this.analytics?.track?.('game_complete');
  }

  // --- meta progression: Fairy Dust, fairy looks, best round (logic in src/meta) ---

  _getMeta() {
    this._meta ??= new MetaProgress({
      storage: this._getMetaStorage(),
      legacyStorage: getSafeLocalStorage(),
      analytics: this.analytics,
    });
    return this._meta;
  }

  _setupMetaProgress() {
    this._getMeta();
    this._syncTitleMeta();
    // On CrazyGames the data module only answers once the SDK has started; until then the
    // platform store reads the page's localStorage. Re-read both saves once it is ready.
    Promise.resolve(this._platformReady)
      .then(() => this._reconcileStoredProgress())
      .catch(() => {});
  }

  /**
   * The platform store became authoritative: the profile is merged (see ProfileStore.reconcile),
   * the round progress is re-read while nothing has been played yet, and both are written back,
   * which also copies a save that only exists in the fallback into the store.
   */
  _reconcileStoredProgress() {
    this._getMeta().reconcile();
    const untouched = this._roundOutcomeSeen !== true && this.startFlow?.shouldSpectate?.() !== false;
    if (untouched) {
      const teamSizeBefore = this._getCurrentTeamSize();
      const saved = this._readRoundProgress();
      this._currentTeamSize = saved.teamSize;
      this._endlessRounds = saved.endlessRounds;
      this._roundClearCounts = saved.clearCounts;
      // A roster already built (or queued) for the old team size is rebuilt on the title screen.
      const rosterBuilt = (this.bots?.length ?? 0) > 0 || (this._botCreationQueue?.length ?? 0) > 0;
      if (rosterBuilt && this._getCurrentTeamSize() !== teamSizeBefore) this._resetCombatLoop({ rebuildBots: true });
    }
    this._persistRoundProgress();
    this._refreshPlayerLook();
    this._syncTitleMeta();
  }

  /** Balance, best round and the looks on the title screen. */
  _syncTitleMeta() {
    this.startFlow?.setMeta?.(this._getMeta().stripModel());
  }

  /** The round ended (won or lost): pays its Fairy Dust once and records the best round. */
  _settleRoundMeta(won) {
    this._roundOutcomeSeen = true;
    const record = this._getMeta().settleRound({
      won,
      roundNumber: this._getRoundNumber(),
      stats: this._getRoundStats().snapshot(),
      score: this.scoring?.score ?? 0,
    });
    this._syncTitleMeta();
    return record;
  }

  _buildRoundRewardMarkup(record) {
    const view = this._getMeta().rewardView(record);
    return view ? buildRoundRewardLine(view) : '';
  }

  /**
   * The reward of the round that ended last: { round, won, amount, total }, or null before the
   * first round ended.
   */
  getLastRoundReward() {
    return this._getMeta().getLastReward();
  }

  /** A click on a look in the title-screen strip: select it, buy it, or shake it when locked. */
  _handleLookPick(id) {
    const result = this._getMeta().pickLook(id);
    if (result.action === 'bought' || result.changed) {
      this._refreshPlayerLook();
      this.audio?.play?.(result.action === 'bought' ? 'uiPop' : 'uiClick', 0.2);
    }
    this.startFlow?.flashLook?.(id, result.action);
    this._syncTitleMeta();
    return result;
  }

  /** Puts the selected look on the player's fairy: waist ring, wand star and shot colour. */
  _refreshPlayerLook() {
    const player = this.player;
    if (!player) return;
    const look = this._getMeta().look;
    player.shotColor = nextShotColor(look);
    applyLookToFairyMesh(player.mesh, look, TEAM_COLORS[0]);
  }

  /** Shows the on-screen pause button only while a pause is possible (not in attract / overlays). */
  _syncPauseButton() {
    const button = this._pauseButton;
    if (!button) return;
    const shown = this._isAutoPauseEligible();
    if (shown === this._pauseButtonShown) return;
    this._pauseButtonShown = shown;
    button.classList?.toggle?.('visible', shown);
    // The sound button sits next to it and comes and goes with it.
    this._soundButton?.classList?.toggle?.('visible', shown);
  }

  /**
   * Brake (Space / right mouse): flight speed eases to 45% while it is held and back to
   * full speed once released, linearly over 0.15 s. Returns the factor for this frame.
   */
  _updateBrakeFactor(dt) {
    const BRAKE_SPEED_FACTOR = 0.45;
    const BRAKE_EASE_SECONDS = 0.15;
    const target = this.input?.isBrakeHeld?.() === true ? BRAKE_SPEED_FACTOR : 1;
    const current = Number.isFinite(this._brakeFactor) ? this._brakeFactor : 1;
    const maxStep = ((1 - BRAKE_SPEED_FACTOR) / BRAKE_EASE_SECONDS) * Math.max(0, dt);
    this._brakeFactor = current + clamp(target - current, -maxStep, maxStep);
    return this._brakeFactor;
  }

  _handlePauseContextMenu(e) {
    if (!this.pauseMenu?.isPaused) return;
    e.preventDefault();
    e.stopPropagation?.();
  }

  _requestPauseResume({ allowPointerLockFallback = false, userGesture = true } = {}) {
    if (!this.pauseMenu?.isPaused) return;

    // Touch, a lock that is already back, and cursor-follow (mouse capture off, or the browser
    // refuses the lock): there is no lock to wait for, so the game resumes straight away.
    if (this.input?.isTouchDevice || this.input?.isPointerLocked || !this._expectsPointerLock()) {
      this._setPointerLockHintMessage();
      this._finalizePauseResume();
      return;
    }

    if (allowPointerLockFallback) {
      this._setPointerLockHintMessage('Pointer unlocked. Click to continue');
      this._finalizePauseResume();
      this.hud?.showPointerLockHint?.(this._getPointerLockHintMessage());
      return;
    }

    // Keyboard-only play never had the pointer lock, so resuming must not depend on getting
    // one (some embeds and browsers refuse it, which would leave the menu stuck open).
    if (this._pointerLockHeldThisRound !== true) {
      this._setPointerLockHintMessage();
      this._finalizePauseResume();
      return;
    }

    if (userGesture === false) {
      // Esc is not a user activation, so the browser refuses a pointer lock request made from
      // it. Close the menu but keep a running round frozen until a click takes the lock back;
      // flying on without it would just crash the fairy. (On the attract screen there is
      // nothing to control yet.)
      this._setPointerLockHintMessage();
      this._finalizePauseResume();
      if (this.startFlow?.isGameplayActive?.() === true) {
        this._awaitingRelockClick = true;
        this.hud?.showPointerLockHint?.(this._getPointerLockHintMessage());
        this._syncPauseButton();
      }
      return;
    }

    this._setPointerLockHintMessage();
    this._pauseResumePending = true;
    this._setPointerUnlockGrace(1200);
    const didRequest = this._requestPointerLockFromUserGesture();
    if (!didRequest) {
      this._pauseResumePending = false;
      this.hud?.showPointerLockHint?.(this._getPointerLockHintMessage());
    }
  }

  _isGamePaused() {
    // _awaitingRelockClick: the menu is closed but the game waits for the click that re-locks the mouse.
    // _adPaused: an ad is on screen (no menu, the game resumes by itself when it ends).
    return this.pauseMenu?.isPaused || this._photoPauseActive || this._awaitingRelockClick === true || this._adPaused === true;
  }

  // --- sound: settings, portal mute, ads, pause ---------------------------------------------------
  //
  // The game is silent when ANY of these holds: the in-game Sound setting is off, the portal's own
  // mute switch is on, an ad is showing. The portal switch and ads win over the setting: while they
  // hold, flipping the setting only changes what comes back afterwards. Music has its own switch
  // (Audio.setMusicEnabled); Volume scales everything.

  _isAudioMuted() {
    return this.settings?.get?.('soundOn') === false || this._portalMuted === true || this._adActive === true;
  }

  /** The audio context may only be woken in a visible tab. */
  _isDocumentHidden() {
    return globalThis.document?.hidden === true;
  }

  /**
   * Pushes the settings and the mute sources to the audio output. `resume`: also wake the audio
   * context (first click, tab back, sound switched on) unless the game is muted or the tab hidden.
   */
  _syncAudioOutput({ resume = false } = {}) {
    const audio = this.audio;
    if (!audio) return;
    const settings = this.settings?.getAll?.() ?? DEFAULT_SETTINGS;
    const muted = this._isAudioMuted();
    audio.setMasterVolume?.((this._masterVolume ?? 1) * settings.volume);
    audio.setMuted?.(muted);
    audio.setMusicEnabled?.(settings.musicOn);
    if (resume && !muted && !this._isDocumentHidden()) audio.resume?.();
    this._syncSoundButton();
  }

  /** The store changed a player setting (menu, M key, reset). */
  _handleSettingsChanged(next, changedKeys = []) {
    if (changedKeys.includes('sensitivity')) {
      this._lookSensitivity = BASE_LOOK_SENSITIVITY * next.sensitivity;
    }
    this._syncAudioOutput({ resume: changedKeys.includes('soundOn') && next.soundOn });
    this._refreshPauseMenuSettings();
  }

  /** Subscribes (once) to the portal's mute switch and to ads; reads the state the portal is in right now. */
  _attachPlatformAudioHooks() {
    const platform = this.platform;
    this._portalMuted = platform?.isMuted?.() === true;
    this._adActive = platform?.isAdActive?.() === true;
    this._adPaused = false;
    this._portalMuteOff?.();
    this._adStateOff?.();
    this._portalMuteOff = platform?.onMuteChange?.((muted) => this._handlePortalMute(muted === true));
    this._adStateOff = platform?.onAdStateChange?.((state) => this._handleAdState(state?.active === true));
    if (this._adActive) this._handleAdState(true);
  }

  _handlePortalMute(muted) {
    if (muted === this._portalMuted) return;
    this._portalMuted = muted;
    this._syncAudioOutput({ resume: !muted });
    this._refreshPauseMenuSettings();
  }

  /**
   * An ad starts: the game freezes (no menu opens) and goes silent, and a captured mouse is given
   * back, because the ad's own buttons (skip, close) need the real cursor. It ends: freeze and
   * silence are undone, unless the pause menu was open already, which then simply stays. The
   * pointer lock is never asked for here (that needs a click): the wait for it is handled below.
   */
  _handleAdState(active) {
    if (active === this._adActive && active === (this._adPaused === true)) return;
    this._adActive = active;
    this._adPaused = active;
    this._syncAudioOutput({ resume: !active });
    if (active) {
      this._autoPausePending = false; // the ad's focus grab is not the player leaving
      this._releasePointerLockForOverlayClick();
      this._syncPauseButton();
      return;
    }

    this._lastTime = performance.now();
    this.input?.resetPointerState?.({ recenter: true, clearClicks: true });
    this._pauseResumePending = false;
    this._pointerLockLostPending = false;
    // The captured mouse was given back for the ad (and keyboard play may have lost the focus).
    // Only a click can take them back, so a live round waits for one behind the big PLAY prompt
    // (_holdForControl). An ad in a break (the midgame ad before the next round, a rewarded offer
    // on a round overlay) has no live round to hold: the wait comes with the round start or the
    // revive (_resetAfterAdBreak, _reviveInPlace), so the round-clear overlay is not frozen under
    // it. Cursor-follow and touch have nothing to wait for and simply play on.
    if (this._roundResetPending !== true) this._holdForControl();
    this._syncPauseButton();
    this._refreshPauseMenuSettings();
  }

  /**
   * A round starts or goes on after a break, an ad or a rewarded offer. When the player cannot
   * steer yet (see getControlWait: the captured mouse lost its lock, keyboard play lost the focus)
   * the game stays frozen behind the "ROUND N / PLAY" prompt until one click (or Enter / Space)
   * gives control back; otherwise nothing happens. `revive`: the round goes on after the rewarded
   * revive (the prompt says "+1 LIFE"). Returns true when the game now waits.
   */
  _holdForControl({ revive = false } = {}) {
    const input = this.input;
    if (!input || this._running === false) return false;
    if (this.pauseMenu?.isPaused === true) return false; // resuming from the menu takes the lock
    if (this.startFlow?.isGameplayActive?.() !== true) return false; // title screen: PLAY is the click
    const kind = getControlWait({
      touch: input.isTouchDevice === true,
      expectsLock: this._expectsPointerLock(),
      capturedThisRound: this._pointerLockHeldThisRound === true,
      locked: input.isPointerLocked === true,
      lockRequestPending: input.isLockRequestPending === true,
      keyboardRound: this._keyboardRound === true,
      hasFocus: this._documentHasFocus(),
    });
    if (!kind) return false;
    this._awaitingRelockClick = true;
    this._controlWait = { kind, revive: revive === true || this._controlWait?.revive === true };
    this._updateControlWait();
    this._syncPauseButton?.();
    return true;
  }

  /** document.hasFocus(); true where it cannot be asked (no document). */
  _documentHasFocus() {
    const doc = globalThis.document;
    if (typeof doc?.hasFocus !== 'function') return true;
    try {
      return doc.hasFocus() === true;
    } catch {
      return true;
    }
  }

  /**
   * Every frame, frozen or not: shows the PLAY prompt while _holdForControl's wait lasts and drops
   * it once anything ended the wait (lock gained or refused, capture switched off, a menu resume).
   * The click on the prompt lands on the canvas, where Input asks for the lock; a click inside
   * Input's re-request window after the lock was lost is asked for again here.
   */
  _updateControlWait() {
    const wait = this._controlWait;
    if (!wait) return;
    if (this._awaitingRelockClick !== true) {
      this._controlWait = null;
      this._continuePrompt?.hide();
      return;
    }
    if (this.pauseMenu?.isPaused === true) {
      this._continuePrompt?.hide(); // the menu is on top; its resume decides what comes next
      return;
    }
    if (wait.kind === 'focus' && this._documentHasFocus()) {
      // The click into the frame (or the portal) gave the keyboard back: play on.
      this._awaitingRelockClick = false;
      this._controlWait = null;
      this._continuePrompt?.hide();
      this._lastTime = performance.now();
      this._syncPauseButton?.();
      return;
    }
    if (wait.kind === 'lock' && this.input?.wasClicked === true && this.input?.isPointerLocked !== true) {
      this._requestPointerLockSafely({ force: true });
    }
    this._continuePrompt ??= new ContinuePrompt();
    this._continuePrompt.show(buildContinuePromptCopy({ roundNumber: this._getRoundNumber?.(), revive: wait.revive, kind: wait.kind }));
    this.hud?.hidePointerLockHint?.(); // the small "Click to continue flying" pill says less
  }

  /** M key and the speaker button: flips the Sound setting and says so. */
  _toggleSound() {
    const next = this.settings?.get?.('soundOn') === false;
    this.settings?.set?.({ soundOn: next });
    // Sound can still be held off by the portal: say what the player will actually get.
    const text = !next ? 'Sound off' : (this._isAudioMuted() ? 'Muted by the site' : 'Sound on');
    this.hud?.showCaptureAlert?.(text, '#bde9ff', 'commentary');
    return next;
  }

  _handleSoundButtonClick(e) {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    // A pressed button keeps focus, and Space on a focused button would click it again.
    this._soundButton?.blur?.();
    this._toggleSound();
  }

  /** The speaker button shows what the player hears: off while the setting, the portal or an ad mutes. */
  _syncSoundButton() {
    const button = this._soundButton;
    if (!button) return;
    const muted = this._isAudioMuted();
    button.classList?.toggle?.('muted', muted);
    const label = this._portalMuted === true
      ? 'Sound is muted by the site (M)'
      : (muted ? 'Turn sound on (M)' : 'Turn sound off (M)');
    button.setAttribute?.('aria-label', label);
    button.setAttribute?.('title', label);
  }

  /** While the game is frozen (menu, waiting for a click, an ad) the music is ducked and the cloud drone stops. */
  _syncPauseAudio(paused) {
    if (paused === this._pauseAudioState) return;
    this._pauseAudioState = paused;
    this.audio?.setGameplayPaused?.(paused);
  }

  _togglePhotoPause() {
    if (!DEV_TOOLS) return;
    this._photoPauseActive = !this._photoPauseActive;
    if (this._photoPauseActive) {
      this.audio?.suspend?.();
      return;
    }

    this._lastTime = performance.now();
    this.audio?.resume?.();
  }

  _finalizePauseResume() {
    this._lastPauseToggleAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    this._pauseResumePending = false;
    this._awaitingRelockClick = false;
    this.input?.resetPointerState?.({ recenter: true, clearClicks: true });
    this.pauseMenu?.close?.({ invokeResume: false });
    this.hud?.setPauseMode?.(false);
    this.startFlow?.setOverlaySuppressed?.(false);
    this._setRoundOverlaySuppressedForPause(false);
    this.hud?.setIntroHintsVisible?.(this.startFlow?.shouldSpectate?.() === true);
    if (this._freeSpectatorState.active) {
      this._restorePlayerFromFreeSpectator();
    }
    this._setPointerUnlockGrace(1200);
    this._syncPauseButton();
  }

  _areDevToolsEnabled() {
    return DEV_TOOLS && (this._devTools ?? isDevToolsEnabled());
  }

  /** The graphics-quality API arrives separately: without it the menu has no Graphics row. */
  _getGraphicsMenuState() {
    if (typeof this.setQualityPreference !== 'function') {
      return { available: false, preference: 'auto', activeTier: null };
    }
    const tier = this.getActiveQualityTier?.();
    return {
      available: true,
      preference: this.getQualityPreference?.() ?? 'auto',
      activeTier: typeof tier === 'string' ? tier : (tier?.tier ?? tier?.name ?? null),
    };
  }

  _buildPauseSettingsState() {
    const width = Number(this.arenaConfig?.width ?? 48);
    const depth = Number(this.arenaConfig?.depth ?? 48);
    const player = this.settings?.getAll?.() ?? DEFAULT_SETTINGS;
    return {
      shape: this.arenaConfig?.shape ?? 'spherical',
      arenaRadius: Math.min(width, depth) * 0.5,
      arenaHeight: Number(this.arenaConfig?.height ?? 25),
      roundCount: Math.round(this.arenaConfig?.roundCount ?? ROUND_PROGRESS_MAX_WINS),
      initialTeamSize: Math.round(this.runtimeTuning?.initialTeamSize ?? 3),
      soundOn: player.soundOn,
      musicOn: player.musicOn,
      volume: player.volume,
      sensitivity: player.sensitivity,
      soundMutedByPortal: this._portalMuted === true,
      graphics: this._getGraphicsMenuState(),
      mouseCapture: this.isMouseCaptureEnabled(),
      // A finger has no mouse to capture or aim with: those rows are hidden in touch mode.
      showMouseCapture: !this._isTouchControlMode(),
    };
  }

  /**
   * Touch players are on the touch copy. Tapping the HTML pause button makes the browser send
   * emulated mouse events that can flip the input mode to 'mouse' just before the menu opens, so the
   * mode the control hints were last written for counts as well.
   */
  _isTouchControlMode() {
    return this.input?.isTouchDevice === true || this._controlCopyMode === 'touch';
  }

  /** Pushes state that changed outside the menu (M key, portal mute, quality tier) into an open menu. */
  _refreshPauseMenuSettings() {
    if (this.pauseMenu?.isPaused !== true || this._applyingMenuSettings === true) return;
    this.pauseMenu.refreshSettings?.(this._buildPauseSettingsState());
  }

  _applyPauseSettings(nextSettings = {}) {
    if (!nextSettings || typeof nextSettings !== 'object') return;

    // The menu is the one that changed these: do not push them back into it while applying.
    this._applyingMenuSettings = true;
    try {
      this._applyPlayerPauseSettings(nextSettings);
    } finally {
      this._applyingMenuSettings = false;
    }
    if (DEV_TOOLS && this._areDevToolsEnabled()) this._applyDeveloperPauseSettings(nextSettings);
  }

  _applyPlayerPauseSettings(nextSettings) {
    // Sound, music, volume and sensitivity: the store applies the difference and calls _handleSettingsChanged.
    const patch = {};
    for (const key of ['soundOn', 'musicOn', 'volume', 'sensitivity']) {
      if (nextSettings[key] !== undefined) patch[key] = nextSettings[key];
    }
    this.settings?.set?.(patch);

    if (typeof nextSettings.mouseCapture === 'boolean' && nextSettings.mouseCapture !== this.isMouseCaptureEnabled()) {
      this.setMouseCaptureEnabled(nextSettings.mouseCapture);
    }

    const wanted = nextSettings.graphics?.preference;
    if (typeof wanted === 'string' && typeof this.setQualityPreference === 'function' && wanted !== this.getQualityPreference?.()) {
      this.setQualityPreference(wanted);
      // "Auto (Medium)" names the tier in use: show the one the new preference gave.
      this.pauseMenu?.refreshSettings?.({ graphics: this._getGraphicsMenuState() });
    }
  }

  _applyDeveloperPauseSettings(nextSettings) {
    if (!DEV_TOOLS) return;
    const currentTeamSize = Math.round(this.runtimeTuning?.initialTeamSize ?? 3);
    const desiredTeamSize = Math.round(clampFinite(nextSettings.initialTeamSize, 1, 10, currentTeamSize));
    if (desiredTeamSize !== currentTeamSize) {
      this.applyRuntimeTuning({
        ...this.runtimeTuning,
        initialTeamSize: desiredTeamSize,
      });
      this._scheduleRuntimeTuningSave({ initialTeamSize: desiredTeamSize });
    }

    const currentHeight = Number(this.arenaConfig?.height ?? 25);
    const currentRoundCount = Math.round(this.arenaConfig?.roundCount ?? ROUND_PROGRESS_MAX_WINS);
    const desiredHeight = clampFinite(nextSettings.arenaHeight, 8, 120, currentHeight);
    const desiredRoundCount = Math.round(clampFinite(nextSettings.roundCount, 1, 20, currentRoundCount));

    let nextArenaConfig = this.arenaConfig;
    let arenaChanged = false;

    if (Math.abs(desiredHeight - currentHeight) > 0.0001) {
      nextArenaConfig = { ...nextArenaConfig, height: desiredHeight };
      arenaChanged = true;
    }
    if (desiredRoundCount !== currentRoundCount) {
      nextArenaConfig = { ...nextArenaConfig, roundCount: desiredRoundCount };
      arenaChanged = true;
    }

    const shape = this.arenaConfig?.shape;
    if (shape === 'spherical' || shape === 'cylindrical') {
      const currentRadius = Math.min(
        Number(this.arenaConfig?.width ?? 48),
        Number(this.arenaConfig?.depth ?? 48),
      ) * 0.5;
      const desiredRadius = clampFinite(nextSettings.arenaRadius, 6, 110, currentRadius);
      if (Math.abs(desiredRadius - currentRadius) > 0.0001) {
        const diameter = desiredRadius * 2;
        nextArenaConfig = {
          ...nextArenaConfig,
          width: diameter,
          depth: diameter,
        };
        arenaChanged = true;
      }
    }

    if (arenaChanged) {
      this.applyArenaConfig(nextArenaConfig);
    }
  }

  _resetPauseSettingsToDefaults() {
    if (!DEV_TOOLS) return;
    const defaultRuntime = normalizeRuntimeTuning(this._defaultRuntimeTuning ?? getFileRuntimeTuningDefaults());
    const defaultArena = normalizeArenaConfig(this._defaultArenaConfig ?? getFileArenaConfigDefaults());

    this.applyRuntimeTuning(defaultRuntime);
    this.applyArenaConfig(defaultArena);

    this._shootAudioStyle = defaultRuntime?.shootAudioStyle === 'flak' ? 'flak' : 'classic';
    this._persistShootAudioStyle(this._shootAudioStyle);
    this._setMasterVolume(defaultRuntime?.masterVolume ?? 1);
    this._scheduleRuntimeTuningSave({
      ...defaultRuntime,
      shootAudioStyle: this._shootAudioStyle,
      masterVolume: this._masterVolume,
    });
    this.settings?.reset?.(); // sound, music, volume, sensitivity
    if (!this.isMouseCaptureEnabled()) this.setMouseCaptureEnabled(true);

    this.hud?.showCaptureAlert?.('Settings reset to defaults', '#bde9ff', 'commentary');
  }

  _handlePointerLockChange(isLocked) {
    if (isLocked) {
      this._pointerLockHeldThisRound = true;
      this._pointerLockLostPending = false;
      this._keyboardRound = false;
      this._awaitingRelockClick = false; // the click that took the lock back resumes the game
      this._setPointerLockHintMessage();
      if (this._pauseResumePending && this.pauseMenu?.isPaused) {
        this._finalizePauseResume();
        return;
      }
      this._pointerRelockAfter = 0;
      this.hud?.hidePointerLockHint?.();
      return;
    }

    if (this._pauseResumePending) {
      this.hud?.showPointerLockHint?.(this._getPointerLockHintMessage());
      return;
    }

    if (this._photoPauseActive) return;

    this._pointerRelockAfter = performance.now() + 1100;
    if (!this.input?.anyClickEver || this.input?.isTouchDevice) return;
    // Cursor-follow (capture off, or the browser refuses the lock): the fairy follows the
    // visible cursor, so a lock that goes away is not control that goes away.
    if (!this._expectsPointerLock()) return;
    if (this.pauseMenu?.isPaused) return;
    if (this.tuningPanel?._isOpen) return;
    if (this.arenaEditor?.isOpen) return;
    // (A lock lost during the death beat is no longer ignored: the round goes on after a lost
    // life, so it is remembered below and turns into a pause once the player is back.)
    if (!this._running) return;

    // The pointer lock was lost. If the player had it and the game did not release it on
    // purpose (overlay click, pause menu), the fairy is flying uncontrolled: pause. Inside the
    // grace window (spawn, resume) or while a round overlay is up the pause is only deferred.
    const now = performance.now();
    if (this._pointerLockHeldThisRound === true && now >= (this._intentionalPointerUnlockUntil ?? 0)) {
      const inGraceWindow = now < (this._pointerUnlockGraceUntil ?? 0);
      if (!inGraceWindow && this._autoPause()) return;
      this._pointerLockLostPending = true;
    }
    this.hud?.showPointerLockHint?.(this._getPointerLockHintMessage());
  }

  _setPointerLockHintMessage(message = 'Click to continue flying') {
    if (typeof message === 'string' && message.trim().length > 0) {
      this._pointerLockHintMessage = message;
      return;
    }
    this._pointerLockHintMessage = 'Click to continue flying';
  }

  _getPointerLockHintMessage() {
    if (typeof this._pointerLockHintMessage === 'string' && this._pointerLockHintMessage.trim().length > 0) {
      return this._pointerLockHintMessage;
    }
    return 'Click to continue flying';
  }

  /** Gives a captured mouse back on purpose (an ad starts): no lost-lock pause follows. */
  _releasePointerLockForOverlayClick() {
    const doc = globalThis?.document;
    if (!doc?.pointerLockElement || typeof doc.exitPointerLock !== 'function') return;
    this._intentionalPointerUnlockUntil = performance.now() + 900;
    try {
      doc.exitPointerLock();
    } catch {
      // Ignore pointer lock release failures; overlay click can still proceed.
    }
  }

  /** A pointer-lock request makes sense: mouse device, no lock yet, capture on and obtainable. */
  _canRequestPointerLock() {
    if (this.input?.isTouchDevice || this.input?.isPointerLocked || !this.canvas?.requestPointerLock) return false;
    return this.input?.wantsPointerLock !== false;
  }

  /**
   * Asks for the lock through Input, which tracks the request: a refusal, an error or no
   * answer in time ends up in _handlePointerLockRefused (cursor-follow from then on).
   */
  _issuePointerLockRequest() {
    try {
      this.canvas.focus?.({ preventScroll: true });
    } catch {
      // Ignore focus errors on unsupported canvas implementations.
    }
    if (typeof this.input?.requestPointerLock === 'function') {
      return this.input.requestPointerLock({ force: true });
    }
    try {
      this.canvas.requestPointerLock()?.catch?.(() => {});
      return true;
    } catch {
      return false;
    }
  }

  _requestPointerLockFromUserGesture() {
    if (!this._canRequestPointerLock()) return false;
    this._pointerRelockAfter = 0;
    return this._issuePointerLockRequest();
  }

  _requestPointerLockSafely({ force = false } = {}) {
    if (this.pauseMenu?.isPaused) return false;
    if (!this._canRequestPointerLock()) return false;
    if (!force && performance.now() < this._pointerRelockAfter) {
      this._setPointerUnlockGrace(1200);
      return false;
    }
    return this._issuePointerLockRequest();
  }

  /**
   * The browser or the embedding page refused the pointer lock (or never answered). The
   * fairy follows the visible cursor instead, so nothing may wait for the lock any more: a
   * resume waiting for it goes ahead, a game frozen until a re-lock click carries on.
   */
  _handlePointerLockRefused() {
    this._pointerRelockAfter = performance.now() + 900;
    this._pointerLockHeldThisRound = false;
    this._pointerLockLostPending = false;
    this._setPointerLockHintMessage();
    this.hud?.hidePointerLockHint?.();
    if (this._pauseResumePending && this.pauseMenu?.isPaused) {
      this._finalizePauseResume();
      return;
    }
    this._pauseResumePending = false;
    if (this._awaitingRelockClick) {
      this._awaitingRelockClick = false;
      this._lastTime = performance.now();
      this._syncPauseButton();
    }
  }

  /**
   * True when play relies on the captured mouse: a mouse (not touch), "Mouse capture" on, and
   * a pointer lock this page can get. False means cursor-follow or touch: no lost-lock pause,
   * no "click to continue" hint, no waiting for a re-lock on resume.
   */
  _expectsPointerLock() {
    if (this.input?.isTouchDevice) return false;
    return this.input?.wantsPointerLock !== false;
  }

  /** 'locked' (captured mouse), 'cursor' (cursor-follow) or 'touch'. */
  _getControlMode() {
    const mode = this.input?.controlMode;
    if (mode === 'locked' || mode === 'cursor' || mode === 'touch') return mode;
    if (this.input?.isTouchDevice) return 'touch';
    return this.input?.isPointerLocked ? 'locked' : 'cursor';
  }

  /** Player preference "Mouse capture" (pointer lock). Off = the fairy follows the cursor. */
  isMouseCaptureEnabled() {
    return this._mouseCaptureEnabled !== false;
  }

  get mouseCaptureEnabled() {
    return this.isMouseCaptureEnabled();
  }

  /**
   * Turns mouse capture on or off and remembers the choice. Off releases a held lock on
   * purpose (no lost-lock pause) and nothing waits for a lock any more. On while paused in a
   * round: Resume takes the mouse the way it does after a lost lock.
   */
  setMouseCaptureEnabled(enabled, { persist = true } = {}) {
    const next = enabled !== false;
    this._mouseCaptureEnabled = next;
    this.input?.setCaptureEnabled?.(next);
    if (persist) this._persistMouseCapturePreference(next);

    if (!next) {
      this._pointerLockHeldThisRound = false;
      this._pointerLockLostPending = false;
      this._awaitingRelockClick = false;
      const doc = globalThis?.document;
      if (doc?.pointerLockElement && typeof doc.exitPointerLock === 'function') {
        this._intentionalPointerUnlockUntil = performance.now() + 900;
        try {
          doc.exitPointerLock();
        } catch {
          // The lock goes away with the next pause anyway.
        }
      }
      this.hud?.hidePointerLockHint?.();
    } else if (
      this.pauseMenu?.isPaused
      && this.startFlow?.isGameplayActive?.() === true
      && !this.input?.isPointerLocked
      && this._expectsPointerLock()
    ) {
      this._pointerLockHeldThisRound = true;
    }
    return next;
  }

  _loadMouseCapturePreference() {
    const override = parseMouseCaptureOverride(globalThis?.location?.search);
    if (override !== null) return override; // ?capture=0 for testing; not stored
    try {
      const stored = globalThis?.localStorage?.getItem?.(MOUSE_CAPTURE_STORAGE_KEY);
      if (stored === '0') return false;
      if (stored === '1') return true;
    } catch {
      // Storage blocked (private mode, sandboxed iframe): use the default.
    }
    return true;
  }

  _persistMouseCapturePreference(enabled) {
    try {
      globalThis?.localStorage?.setItem?.(MOUSE_CAPTURE_STORAGE_KEY, enabled ? '1' : '0');
    } catch {
      // Ignore storage failures (private mode/quota).
    }
  }

  /**
   * Single entry point to force the input mode ('mouse' | 'keyboard' | 'touch'), e.g. from
   * the portal's device info. Real input switches it too (first touch, first real mouse
   * move, first key press). Updates the control hints straight away.
   */
  setInputMode(mode) {
    const changed = this.input?.setInputMode?.(mode) === true;
    this._syncControlModeUi();
    return changed;
  }

  /**
   * The portal reports the device once its SDK is ready: a phone or tablet starts in touch
   * mode. Desktop, unknown or no portal: no guess (no touch feature detection), the first
   * real touch switches the mode.
   */
  _applyPlatformDeviceType() {
    const apply = () => {
      try {
        const type = this.platform?.getDeviceType?.();
        if (type === 'mobile' || type === 'tablet') this.setInputMode('touch');
      } catch {
        // Device info is a hint only.
      }
    };
    const ready = this._platformReady;
    if (ready && typeof ready.then === 'function') ready.then(apply, () => {});
    else apply();
  }

  /** Control hints (attract copy, corner hint) follow the input mode: touch or mouse/keys. */
  _syncControlModeUi() {
    const copyMode = this.input?.isTouchDevice === true ? 'touch' : 'mouse';
    if (copyMode === this._controlCopyMode) return;
    this._controlCopyMode = copyMode;
    const copy = getControlCopy(copyMode, { lives: this._getLives().maxLives });
    this.startFlow?.setControlCopy?.(copy);
    this.hud?.setMenuHintText?.(copy.menuHint);
    this.pauseMenu?.setMouseCaptureVisible?.(copyMode !== 'touch');
  }

  /** The touch stick ring is drawn only while a finger steers a live fairy. */
  _syncTouchStickView(visible) {
    if (!this.touchStick) return;
    if (!visible) {
      this.touchStick.hide();
      return;
    }
    this.touchStick.update(this.input?.getTouchStickView?.(), true);
  }

  _reacquirePointerLockAfterPause() {
    // Pause closes can race with async pointerlockchange; retry once on the
    // next frame and once shortly after to recover without requiring a click.
    this._requestPointerLockSafely({ force: true });
    const raf = globalThis?.requestAnimationFrame;
    const defer = typeof raf === 'function' ? raf : (cb) => setTimeout(cb, 0);
    defer(() => {
      this._requestPointerLockSafely({ force: true });
      setTimeout(() => {
        this._requestPointerLockSafely({ force: true });
      }, 90);
    });
  }

  _setPointerUnlockGrace(durationMs = 1400) {
    this._pointerUnlockGraceUntil = performance.now() + durationMs;
    // A round started from the keyboard has no lock to ask the player to restore, and
    // cursor-follow never asks for one.
    if (!this.input?.isPointerLocked && this.input?.anyClickEver && this._expectsPointerLock() && this._keyboardRound !== true) {
      this.hud?.showPointerLockHint?.(this._getPointerLockHintMessage());
    }
  }

  _refreshPointerLockHint() {
    // Control was lost while a pause was not allowed (grace window, round overlay): pause
    // as soon as the game is playable again. Regaining the lock cancels the pending pause.
    if (this._pointerLockLostPending === true) {
      const now = performance.now();
      if (this.input?.isPointerLocked || !this._expectsPointerLock()) {
        this._pointerLockLostPending = false;
      } else if (now >= (this._pointerUnlockGraceUntil ?? 0) && now >= (this._intentionalPointerUnlockUntil ?? 0)) {
        if (this._autoPause()) return;
      }
    }
    if (!this.hud) return;
    if (this._isGamePaused() || !this._expectsPointerLock() || this._freeSpectatorState.active || !this._running) {
      this.hud.hidePointerLockHint?.();
      return;
    }
    const showHint = !this.input?.isPointerLocked
      && this.input?.anyClickEver
      && this._keyboardRound !== true
      && performance.now() < this._pointerUnlockGraceUntil;
    if (showHint) this.hud.showPointerLockHint?.(this._getPointerLockHintMessage());
    else this.hud.hidePointerLockHint?.();
  }

  /**
   * The runtime-tuning master level (1 by default). The player's Volume setting (0..1) scales it:
   * the level that reaches the audio output is `_masterVolume * settings.volume`. The player's
   * choice lives in Settings (an older stored master volume is migrated there).
   */
  _loadMasterVolume() {
    return clampFinite(this.runtimeTuning?.masterVolume, 0, 2, 1);
  }

  _setMasterVolume(volume = this._masterVolume) {
    this._masterVolume = clampFinite(volume, 0, 2, this._masterVolume ?? 1);
    this._syncAudioOutput();
    this._scheduleRuntimeTuningSave({ masterVolume: this._masterVolume });
  }

  _loadShootAudioStyle() {
    const fallback = this.runtimeTuning?.shootAudioStyle === 'flak' ? 'flak' : 'classic';
    if (!DEV_TOOLS) return fallback; // the stored style is the F8 developer switch
    const storage = getSafeLocalStorage();
    if (!storage?.getItem) return fallback;
    try {
      const value = storage.getItem(SHOOT_AUDIO_STYLE_STORAGE_KEY);
      return value === 'flak' ? 'flak' : fallback;
    } catch {
      return fallback;
    }
  }

  _persistShootAudioStyle(style) {
    if (!DEV_TOOLS) return;
    const storage = getSafeLocalStorage();
    if (!storage?.setItem) return;
    try {
      storage.setItem(SHOOT_AUDIO_STYLE_STORAGE_KEY, style);
    } catch {
      // Ignore storage failures (private mode/quota).
    }
  }

  _toggleShootAudioStyle() {
    if (!DEV_TOOLS) return;
    this._shootAudioStyle = this._shootAudioStyle === 'classic' ? 'flak' : 'classic';
    this._persistShootAudioStyle(this._shootAudioStyle);
    this._scheduleRuntimeTuningSave({ shootAudioStyle: this._shootAudioStyle });
    const label = this._shootAudioStyle === 'classic' ? 'Classic' : 'Flak Burst';
    this.hud?.showCaptureAlert?.(`Shoot SFX: ${label}`, '#bde9ff', 'commentary');
  }

  _syncAudioPreferencesToRuntimeTuning() {
    const runtimeVolume = clampFinite(this.runtimeTuning?.masterVolume, 0, 2, 1);
    const runtimeShootAudioStyle = this.runtimeTuning?.shootAudioStyle === 'flak' ? 'flak' : 'classic';
    if (Math.abs(runtimeVolume - this._masterVolume) <= 0.0001 && runtimeShootAudioStyle === this._shootAudioStyle) {
      return;
    }
    this._scheduleRuntimeTuningSave({
      masterVolume: this._masterVolume,
      shootAudioStyle: this._shootAudioStyle,
    });
  }

  _scheduleRuntimeTuningSave(patch = {}) {
    this.runtimeTuning = normalizeRuntimeTuning({ ...this.runtimeTuning, ...patch });
    if (!DEV_TOOLS) return; // nothing to save: stored tuning is a developer override
    clearTimeout(this._runtimeTuningSaveTimer);
    this._runtimeTuningSaveTimer = setTimeout(() => {
      const valueToSave = this.runtimeTuning;
      this._runtimeTuningSavePromise = saveRuntimeTuning(valueToSave)
        .then((savedTuning) => {
          this.runtimeTuning = savedTuning;
          this.tuningPanel?.setValue(this.runtimeTuning);
          return savedTuning;
        })
        .finally(() => {
          this._runtimeTuningSavePromise = null;
        });
    }, 180);
  }

  _playShootSound(shot, distanceToPlayer = 0) {
    if (!shot || (shot.burstIndex ?? 0) !== 0) return;
    const owner = shot.owner;
    const style = this._shootAudioStyle === 'flak' ? 'flak' : 'classic';
    if (owner === this.player) {
      this.audio.playShootStyle?.(style, 1.0);
      return;
    }
    if (!this.player) return;
    const attenuation = Math.max(0, 1 - distanceToPlayer / 55);
    const scaledVolume = 0.26 * attenuation * attenuation;
    if (scaledVolume <= 0.01) return;
    // Stagger simultaneous bot shots so they don't merge into noise.
    const now = performance.now();
    this._lastBotShootSoundMs = this._lastBotShootSoundMs ?? 0;
    const elapsed = now - this._lastBotShootSoundMs;
    const minSpacing = 90;
    const delay = elapsed < minSpacing ? minSpacing - elapsed : 0;
    this._lastBotShootSoundMs = now + delay;
    if (delay > 0) {
      setTimeout(() => { this.audio.playShootStyle?.(style, scaledVolume / 0.34); }, delay);
    } else {
      this.audio.playShootStyle?.(style, scaledVolume / 0.34);
    }
  }

  applyArenaConfig(nextConfig) {
    const previousRoundLimit = this._getRoundLimit();
    const previousTeamSize = this._getCurrentTeamSize();
    const previousRoundNumber = this._getRoundNumber();
    this.arenaConfig = normalizeArenaConfig(nextConfig);
    if (DEV_TOOLS) saveArenaConfigToStorage(this.arenaConfig);
    this.environmentBuilder.rebuild(this.arenaConfig);
    this.arenaEditor?.setValue(this.arenaConfig);

    if (previousRoundLimit !== this._getRoundLimit()) {
      this._ensureRoundClearCountsLength();
      // Same round as before under the new limit (it may now be an endless round, or a scripted one again).
      this._setRoundNumber(previousRoundNumber);
      this._persistRoundProgress();
      if (this._running && this._getCurrentTeamSize() !== previousTeamSize) {
        this._resetCombatLoop({ rebuildBots: true });
      }
    }
  }

  async refreshArenaMapList() {
    if (!DEV_TOOLS) return [];
    try {
      const response = await fetch(`${assetUrl('__arena-maps')}?t=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      this._savedArenaMaps = Array.isArray(payload.maps) ? payload.maps : [];
      this.arenaEditor?.setSavedMaps(this._savedArenaMaps);
      return this._savedArenaMaps;
    } catch {
      this._savedArenaMaps = [];
      this.arenaEditor?.setSavedMaps([]);
      return [];
    }
  }

  async loadArenaMap(file) {
    if (!DEV_TOOLS) return null;
    const response = await fetch(`${assetUrl('arena-maps')}/${encodeURIComponent(file)}?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    this.applyArenaConfig(payload);
    return payload;
  }

  async _saveArenaMap(payload, filename) {
    if (!DEV_TOOLS) return null;
    const response = await fetch(assetUrl('__arena-map'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, payload }),
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(body || `HTTP ${response.status}`);
    }
    const result = await response.json();
    await this.refreshArenaMapList();
    return result;
  }

  _enterFreeSpectatorMode() {
    if (!DEV_TOOLS) return;
    if (!this.player || this._freeSpectatorState.active) return;

    this._freeSpectatorState.active = true;
    this._freeSpectatorState.savedPlayerState = {
      position: this.player.position.clone(),
      velocity: this.player.velocity.clone(),
      facingYaw: this.player.facingYaw,
      lookPitch: this.player.lookPitch,
      isDead: this.player.isDead,
      gameState: this.player.gameState,
      meshVisible: this.player.mesh?.visible ?? false,
    };

    this.player.gameState = 'inactive';
    this.player.intentToFire = false;
    this.player.autoFire = false;
    this.player.velocity.set(0, 0, 0);
    if (this.player.mesh) this.player.mesh.visible = false;
    this.renderer.setCameraMode('spectator-free');
    this.renderer.prepareFreeSpectatorStart?.();
  }

  _restorePlayerFromFreeSpectator() {
    if (!DEV_TOOLS) return;
    if (!this._freeSpectatorState.active || !this.player || !this._freeSpectatorState.savedPlayerState) return;

    const saved = this._freeSpectatorState.savedPlayerState;
    this.player.position.copy(saved.position);
    this.player.velocity.copy(saved.velocity);
    this.player.facingYaw = saved.facingYaw;
    this.player.lookPitch = saved.lookPitch;
    this._targetFacingYaw = saved.facingYaw;
    this._targetLookPitch = saved.lookPitch;
    this.player.isDead = saved.isDead;
    this.player.gameState = saved.gameState;
    if (this.player.mesh) this.player.mesh.visible = saved.meshVisible;

    this._freeSpectatorState.active = false;
    this._freeSpectatorState.savedPlayerState = null;
    this.renderer.setCameraMode('follow');
  }

  _updateFreeSpectator(dt) {
    if (!DEV_TOOLS) return;
    if (!this._freeSpectatorState.active) return;

    const lookDelta = this.input.consumeLookDelta();
    const forward = (this.input.isKeyPressed('KeyW') ? 1 : 0) - (this.input.isKeyPressed('KeyS') ? 1 : 0);
    const strafe = (this.input.isKeyPressed('KeyD') ? 1 : 0) - (this.input.isKeyPressed('KeyA') ? 1 : 0);
    const rise = (this.input.isKeyPressed('Space') ? 1 : 0) - ((this.input.isKeyPressed('ShiftLeft') || this.input.isKeyPressed('ControlLeft')) ? 1 : 0);
    const boost = this.input.isKeyPressed('ShiftLeft');
    // Cursor-follow / touch: the analog command turns the camera at the steering rates.
    const analog = this.input.getAnalogSteer?.();
    const analogYaw = analog?.active ? analog.x * KEY_STEER_YAW_RATE * dt : 0;
    const analogPitch = analog?.active ? -analog.y * KEY_STEER_PITCH_RATE * dt : 0;

    this.renderer.updateFreeSpectator(dt, {
      yawDelta: lookDelta.x * this._lookSensitivity + analogYaw,
      pitchDelta: lookDelta.y * this._lookSensitivity + analogPitch,
      forward,
      strafe,
      rise,
      boost,
    });
  }

  start() {
    this.buildArena();
    this.createActors();
    this.startLoop();
  }

  buildArena() {
    // build arena
    this.arena.create();
    this.applyArenaConfig(this.arenaConfig);
    this.arena.setRuntimeTuning(this.runtimeTuning);
  }

  createActors() {
    // player created but not spawned until first click
    this.player = new Fairy(TEAM_COLORS[0]);
    this.player.type = 'player';
    this.player.useVelocityFacing = false;
    this.player.position.set(0, -100, 0); // off-screen initially
    this.player.isDead = true;
    this.player.mesh.visible = false;

    this.allFairies.push(this.player);
    this.renderer.add(this.player.mesh);
    this._refreshPlayerLook();

    // Queue bot creation instead of creating immediately to avoid frame stalls.
    // A loader drains the queue with createQueuedBots() before the first frame;
    // otherwise the game loop creates one bot per frame.
    const desiredBotCount = this._getDesiredBotCount();
    this._expectedBotCount = desiredBotCount;
    this._botCreationQueue = Array.from({ length: desiredBotCount }, (_, i) => i);
    this._resetCloudCatchSummary();
    this._syncLivesHud();

    // Floor shadows under the fairies and the cloud. Created here, after the arena, on purpose:
    // three.js draws object ids from Math.random(), and the cover and video tools seed it to get
    // the same arena every time, so nothing new may be created before the arena is laid out.
    this.blobShadows ??= new BlobShadows(this.renderer.scene);
  }

  /**
   * Creates up to maxCount queued bots right away (same path as the per-frame
   * deferred creation). Returns how many are still queued.
   */
  createQueuedBots(maxCount = Infinity) {
    let created = 0;
    while (created < maxCount && this._botCreationQueue.length > 0) {
      this._processDeferredBotCreation();
      created++;
    }
    return this._botCreationQueue.length;
  }

  getQueuedBotCount() {
    return this._botCreationQueue?.length ?? 0;
  }

  /**
   * Compiles every shader the scene needs without blocking the main thread
   * (see Renderer.warmUpShaders). Call before startLoop() so the first frame
   * does not stall on shader compilation.
   */
  warmUpRendering(options = {}) {
    // The arena exists now: it gets the tier's trunk material before the shaders compile.
    this.renderer.syncSceneQuality?.();
    this._qualitySceneSynced = true;
    // From HIGH the first automatic step goes to MEDIUM, which only needs the trunk look-alike:
    // compile it now as well (one program), so that step costs no compile.
    const extraQualities = this._qualityManager?.getActiveTier?.() === 'high' ? [QUALITY_TIERS.medium] : [];
    return this.renderer.warmUpShaders({ ...options, extraQualities });
  }

  startLoop() {
    if (this._running) return;
    this._attachPauseListeners();
    // start game loop
    this._running = true;
    this._lastTime = performance.now();
    // The first frame on screen is already the wide demo-battle view, not the camera's loading pose.
    if (this.startFlow?.shouldSpectate?.() === true) {
      this.renderer?.resetCameraState?.({ mode: 'spectator', allEntities: this.allFairies });
    }
    this._update();
  }

  _attachPauseListeners() {
    if (this._pauseListenersAttached) return;
    this._pauseListenersAttached = true;
    // P / Esc -> pause menu; Space (brake) and Tab are claimed by the game while it runs.
    // Attached with the game loop so nothing opens over the loading screen.
    window.addEventListener('keydown', this._handlePauseToggleKeyDown);
    window.addEventListener('contextmenu', this._handlePauseContextMenu, { capture: true });
  }

  _handleContextLost() {
    // Stop the loop (the pending frame returns early) and silence the game;
    // the loader shows the message and offers a reload.
    this._running = false;
    this.audio?.suspend?.();
    if (globalThis.document?.pointerLockElement) {
      globalThis.document.exitPointerLock?.();
    }
  }

  _processDeferredBotCreation() {
    // Create at most 1 bot per frame to spread out expensive mesh cloning operations
    if (this._botCreationQueue.length > 0) {
      const index = this._botCreationQueue.shift();
      const bot = this._createBot(index);
      // Respawn the bot immediately after creation
      bot.teamId = this._getBotTeam(index);
      bot.setSpeedMultiplier?.(this._getBotFlightSpeed());
      const spawnPos = this.arena.spawnSystem.selectSpawn(
        this.allFairies.filter((entity) => entity !== this.player),
        [],
        this.arena,
      );
      bot.respawn(spawnPos);
      if (bot.reassignName) bot.reassignName();
      
      // If all bots are now created, apply team colors and sync objective flags
      if (this._botCreationQueue.length === 0 && this.bots.length === this._expectedBotCount) {
        this._applyTeamColors();
        this._syncObjectiveFlags();
      }
    }
  }

  _getInitialTeamSize() {
    return this.runtimeTuning?.initialTeamSize ?? 3;
  }

  /**
   * Store of the round progress and the profile: platform.storage (the portal's data module on
   * CrazyGames, localStorage elsewhere), or the page's localStorage without a platform.
   */
  _getMetaStorage() {
    const storage = this.platform?.storage;
    if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') return storage;
    return getSafeLocalStorage();
  }

  /** The saved round progress (see RoundProgress.parseRoundProgress); an old localStorage save is copied over once. */
  _readRoundProgress() {
    const text = readWithLegacyCopy(this._getMetaStorage(), getSafeLocalStorage(), ROUND_PROGRESS_STORAGE_KEY);
    return parseRoundProgress(text, { initialTeamSize: this._getInitialTeamSize(), roundLimit: this._getRoundLimit() });
  }

  _loadPersistedCurrentTeamSize() {
    return this._readRoundProgress().teamSize;
  }

  _loadPersistedEndlessRounds() {
    return this._readRoundProgress().endlessRounds;
  }

  _loadRoundClearCounts() {
    return this._readRoundProgress().clearCounts;
  }

  _getRoundLimit() {
    return clamp(Math.round(this.arenaConfig?.roundCount ?? ROUND_PROGRESS_MAX_WINS), 1, 20);
  }

  _ensureRoundClearCountsLength() {
    const roundLimit = this._getRoundLimit();
    if (!Array.isArray(this._roundClearCounts)) {
      this._roundClearCounts = Array.from({ length: roundLimit }, () => 0);
      return;
    }
    if (this._roundClearCounts.length === roundLimit) return;
    if (this._roundClearCounts.length > roundLimit) {
      this._roundClearCounts = this._roundClearCounts.slice(0, roundLimit);
      return;
    }
    while (this._roundClearCounts.length < roundLimit) {
      this._roundClearCounts.push(0);
    }
  }

  _recordRoundClear(roundIndex) {
    this._ensureRoundClearCountsLength();
    const safeIndex = clamp(roundIndex, 0, this._getRoundLimit() - 1);
    // Endless rounds have no slot of their own: the row stays as the scripted rounds left it.
    if (roundIndex > safeIndex) return safeIndex;
    this._roundClearCounts[safeIndex] = Math.max(0, Math.round(this._roundClearCounts[safeIndex] ?? 0)) + 1;
    return safeIndex;
  }

  _persistRoundProgress() {
    this._ensureRoundClearCountsLength();
    const storage = this._getMetaStorage();
    if (storage?.setItem) {
      storage.setItem(ROUND_PROGRESS_STORAGE_KEY, serializeRoundProgress({
        teamSize: this._getCurrentTeamSize(),
        completedRounds: this._getCompletedRoundCount(),
        roundLimit: this._getRoundLimit(),
        clearCounts: this._roundClearCounts,
        endlessRounds: this._getEndlessRounds(),
        roundNumber: this._getRoundNumber(),
      }));
    }
    this._syncRoundProgressHud();
  }

  /** The HUD's round chip: one slot per scripted round, the real round number past them. */
  _syncRoundProgressHud() {
    this.hud?.updateRoundProgress?.(this._getCompletedRoundCount(), this._getRoundLimit(), this._roundClearCounts, this._getRoundNumber());
  }

  _resetRoundProgress() {
    this._currentTeamSize = this._getInitialTeamSize();
    this._endlessRounds = 0;
    this._roundClearCounts = Array.from({ length: this._getRoundLimit() }, () => 0);
    this._persistRoundProgress();
  }

  /** Next round: one more fairy per team up to the cap, then endless rounds at the cap. */
  _advanceRoundProgress() {
    if (this._getCurrentTeamSize() < this._getProgressMaxTeamSize()) {
      this._currentTeamSize = this._getCurrentTeamSize() + 1;
    } else {
      this._currentTeamSize = this._getProgressMaxTeamSize();
      this._endlessRounds = this._getEndlessRounds() + 1;
      this._getMeta().noteEndlessRound(this._getRoundNumber());
    }
    this._persistRoundProgress();
  }

  /**
   * Sets the round progress to `roundNumber` for the current round limit (team size up to the
   * cap, endless rounds past it). Used when the round limit changes under a running game.
   */
  _setRoundNumber(roundNumber) {
    const round = Math.max(1, Math.round(roundNumber) || 1);
    const limit = this._getRoundLimit();
    this._currentTeamSize = this._getInitialTeamSize() + Math.min(round, limit) - 1;
    this._endlessRounds = Math.max(0, round - limit);
  }

  _getEndlessRounds() {
    const value = Math.round(this._endlessRounds ?? 0);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  _getDesiredTeamCount() {
    return FIXED_TEAM_COUNT;
  }

  _getCurrentTeamSize() {
    return this._currentTeamSize ?? this._getInitialTeamSize();
  }

  _getRoundIndex() {
    return Math.max(0, this._getCurrentTeamSize() - this._getInitialTeamSize()) + this._getEndlessRounds();
  }

  _getCompletedRoundCount() {
    return clamp(this._getRoundIndex(), 0, this._getRoundLimit());
  }

  _getProgressMaxTeamSize() {
    return this._getInitialTeamSize() + this._getRoundLimit() - 1;
  }

  _getRoundNumber() {
    return this._getRoundIndex() + 1;
  }

  _getRoundIntroHeadline(roundNumber = this._getRoundNumber()) {
    const safeRound = Math.max(1, Math.round(roundNumber) || 1);
    if (safeRound <= 1) return 'Push Enemies Onto The Cloud';
    return `ROUND ${safeRound}`;
  }

  _getRoundAdvanceCopy(roundNumber = this._getRoundNumber()) {
    const safeRound = Math.max(2, Math.round(roundNumber) || 2);
    // Past the last scripted round the team size stays: no "+1 Fairy per team".
    if (safeRound > this._getRoundLimit()) return getEndlessAdvanceCopy(safeRound, this._getRoundLimit());
    const scripted = ROUND_ADVANCE_COPY[safeRound];
    if (scripted) return scripted;
    return {
      line1: '+1 Fairy per team',
      line2: 'Maximum speed',
      line3: 'Chaos state sustained',
    };
  }

  /**
   * `rewardLine`: the Fairy Dust line of the round just won. It goes first and replaces the
   * optional third line, so the overlay is never taller than before (it shares the screen with
   * the round-win alert below it).
   */
  _buildRoundAdvanceSubtitle(roundNumber = this._getRoundNumber(), rewardLine = '') {
    const copy = this._getRoundAdvanceCopy(roundNumber);
    // What changes in the round that follows, as chips (look: InternalUiTheme.js, .fa-ov-perk).
    // A round that brings a new feature (src/meta/RoundFeatures.js) leads with it instead.
    const feature = getNewRoundFeature(roundNumber);
    const perks = feature
      ? [`<span class="fa-ov-perk fa-ov-perk--lead">New: ${feature.title}</span>`, `<span class="fa-ov-perk">${copy.line1}</span>`]
      : [`<span class="fa-ov-perk fa-ov-perk--lead">${copy.line1}</span>`, `<span class="fa-ov-perk">${copy.line2}</span>`];
    if (copy.line3 && !rewardLine && !feature) perks.push(`<span class="fa-ov-perk">${copy.line3}</span>`);
    return `${rewardLine}<span class="fa-ov-perks">${perks.join('')}</span>`;
  }

  _getCelebrationCenter(target = _celebrationCenter) {
    const offset = this.arenaConfig?.collisionOffset ?? { x: 0, y: 0, z: 0 };
    const height = this.arenaConfig?.height ?? 25;
    target.set(
      offset.x,
      offset.y + Math.max(7.4, height * 0.44),
      offset.z,
    );
    return target;
  }

  _spawnTreeFireworks() {
    const trees = this.arena?._glassTrees ?? [];
    if (!this.particles) return;

    // Fallback: if no trees, emit from a ring around the arena centre.
    const sources = trees.length > 0
      ? trees.map((t) => ({
          x: t.group.position.x,
          // Emit from ABOVE the glass crown (treeHeight ≈ full height + group y=0.02)
          y: (t.group.position.y ?? 0) + (t.group.userData?.glassTreeHeight ?? 5) + 2.0,
          z: t.group.position.z,
        }))
      : [0, 1, 2, 3, 4].map((i) => ({
          x: Math.cos((i / 5) * Math.PI * 2) * 8,
          y: 6,
          z: Math.sin((i / 5) * Math.PI * 2) * 8,
        }));

    const burstColors = [0xffd766, 0x00ffee, 0xff88ff, 0xaaff88, 0xff9944, 0xffffa0, 0xff66aa];
    for (let si = 0; si < sources.length; si++) {
      const src = sources[si];
      const treeDelay = si * 80;
      for (let burst = 0; burst < 3; burst++) {
        const delay = treeDelay + burst * 340;
        const burstColor = burstColors[(si + burst) % burstColors.length];
        // Each successive burst shoots higher above the previous one
        const burstX = src.x;
        const burstY = src.y + burst * 3.2;
        const burstZ = src.z;
        setTimeout(() => {
          if (!this._running) return;
          const pos = new THREE.Vector3(burstX, burstY, burstZ);
          // Fast upward sparks
          this.particles.emit('deathShard', pos, {
            count: 22,
            color: burstColor,
            scale: 1.2,
            upward: 12 + burst * 3,
            speed: 7 + burst * 2,
            gravity: -10,
            spread: 0.5,
            life: 1.1,
          });
          // Large bright flash at launch point
          this.particles.emit('killFlash', pos, {
            count: 12,
            color: burstColor,
            scale: 1.1,
            upward: 4,
            gravity: -4,
            life: 0.55,
          });
        }, delay);
      }
    }
  }

  _startFinalVictoryCelebration(durationMs = 4200) {
    const state = this._finalVictoryCelebration;
    state.active = true;
    state.time = 0;
    state.duration = Math.max(1200, durationMs) / 1000;
    this._getCelebrationCenter(state.center);

    this.weapon?.cleanup?.(this.renderer?.scene);
    this._clearKnockbackTrails();
    this.cloud?.setCelebrationMode?.(true, state.center);

    for (const fairy of this.allFairies) {
      if (!fairy) continue;
      if (fairy.isDead) {
        const angle = (Math.random() * Math.PI * 2);
        const radius = 4.2 + Math.random() * 2.4;
        fairy.respawn?.(new THREE.Vector3(
          state.center.x + Math.cos(angle) * radius,
          state.center.y + (Math.random() - 0.5) * 1.6,
          state.center.z + Math.sin(angle) * radius,
        ));
      }
      fairy.gameState = 'active';
      fairy.isObjective = false;
      if (fairy.mesh) fairy.mesh.visible = true;
    }
  }

  _stopFinalVictoryCelebration() {
    if (!this._finalVictoryCelebration?.active) return;
    this._finalVictoryCelebration.active = false;
    this._finalVictoryCelebration.time = 0;
    this._finalVictoryCelebration.duration = 0;
    this.cloud?.setCelebrationMode?.(false);
  }

  _updateFinalVictoryCelebration(dt) {
    const state = this._finalVictoryCelebration;
    if (!state?.active) return;
    state.time = Math.min(state.duration, state.time + dt);
    this.cloud?.setCelebrationMode?.(true, state.center);

    // Collect active fairies once so phase is evenly distributed around the ring.
    const active = [];
    for (const fairy of this.allFairies) {
      if (fairy && !fairy.isDead && fairy.gameState === 'active') active.push(fairy);
    }
    const total = Math.max(1, active.length);
    const ORBIT_SPEED = 2.33; // rad/s → ~2.7 s per full orbit
    const phaseStep = (Math.PI * 2) / total;

    for (let i = 0; i < active.length; i++) {
      const fairy = active[i];
      const startPhase = phaseStep * i;
      const angle = state.time * ORBIT_SPEED + startPhase;
      const radius = 4.6 + (i % 3) * 0.5;
      const bob = Math.sin(state.time * 0.9 + startPhase) * 0.22;
      fairy.position.set(
        state.center.x + Math.cos(angle) * radius,
        state.center.y + bob,
        state.center.z + Math.sin(angle) * radius,
      );
      fairy.velocity.set(0, 0, 0);
      // Face toward cloud center smoothly — no wiggle.
      fairy.facingYaw = Math.atan2(
        state.center.x - fairy.position.x,
        state.center.z - fairy.position.z,
      );
      fairy.lookPitch = 0;
      fairy.syncMesh?.();
    }
  }

  // Per-round flight speed growth. Applies to bots only (see _getBotFlightSpeed); capped in endless rounds.
  _getRoundFlightSpeedMultiplier() {
    return getRoundBotSpeedMultiplier(this._getRoundIndex(), this._getRoundLimit());
  }

  // Player flight speed: the tuning value as is. It no longer grows per round;
  // the difficulty curve comes from the cloud (Difficulty.js) and faster bots.
  _getEffectiveFlightSpeed(baseMultiplier = 1) {
    return baseMultiplier;
  }

  _getBotFlightSpeed() {
    return (this.runtimeTuning?.botFlightSpeed ?? 1) * this._getRoundFlightSpeedMultiplier();
  }

  // Pushes this round's cloud values (round curve, mercy rule, overtime) to the cloud.
  // runtimeTuning keeps the file values, which describe the final round; nothing is persisted.
  _applyRoundDifficulty() {
    const difficulty = computeCloudDifficulty({
      roundIndex: this._getRoundIndex(),
      roundLimit: this._getRoundLimit(),
      consecutiveLosses: this._consecutiveRoundLosses ?? 0,
      tuning: this.runtimeTuning,
      overtime: this._overtimeTriggered === true,
    });
    this._roundDifficulty = difficulty;
    this.cloud?.setRuntimeTuning?.(applyCloudDifficulty(this.runtimeTuning, difficulty));
    return difficulty;
  }

  // The round timer ran out: the cloud gets more aggressive for the rest of this round only
  // (Difficulty.js adds the bonus). runtimeTuning is not touched, so nothing leaks into later rounds.
  _triggerOvertime() {
    this._overtimeTriggered = true;
    this._applyRoundDifficulty();
    this.hud?.showCaptureAlert?.('OVERTIME: cloud aggression increased', '#ffc790', 'commentary');
    this.audio?.play?.('stall', 0.24);
  }

  // Spawn shields and the scoop-credit window run on the wall clock. After a pause they are
  // moved forward by the paused time, so a pause right after a respawn does not eat the shield.
  _shiftWallClockTimers(ms) {
    if (!(ms > 0)) return;
    const fairies = [this.player, ...(Array.isArray(this.bots) ? this.bots : [])];
    for (const fairy of fairies) {
      if (!fairy) continue;
      if (fairy.isInvulnerable && Number.isFinite(fairy.invulnerableUntil)) fairy.invulnerableUntil += ms;
      if (Number.isFinite(fairy.lastPlayerHitAt)) fairy.lastPlayerHitAt += ms;
    }
  }

  // Called at every round (re)start.
  _startRoundDifficulty() {
    this._roundOutcomeNoted = false;
    return this._applyRoundDifficulty();
  }

  // Counts consecutive lost rounds for the mercy rule. Only the first outcome of a round counts.
  _noteRoundOutcome(playerWon) {
    if (this._roundOutcomeNoted) return;
    this._roundOutcomeNoted = true;
    this._consecutiveRoundLosses = playerWon ? 0 : (this._consecutiveRoundLosses ?? 0) + 1;
  }

  _getDesiredBotCount() {
    return getDesiredBotCountFromTeamSize(this._getCurrentTeamSize());
  }

  _getRespawnWaveSize() {
    return this.runtimeTuning?.capturedBotsForRespawn ?? 3;
  }

  _getNearestCloudWarning() {
    if (!this.cloud?.isActive() || !this.player) return Infinity;

    let bestWarning = null;
    // Measured like the catch itself: how far the fairy's body is from being caught by the drawn
    // head and by the nearest tail segment (CloudMonster.getCatchGapsByPart).
    const partGaps = this.cloud.getCatchGapsByPart?.(this.player);
    const nodes = partGaps ? null : this.cloud.getDangerNodes(this._cloudFrame);
    const playerCaptureRadius = this.player.getCloudCaptureRadius?.() ?? this.player.cloudCaptureRadius ?? this.player.radius;
    const playerPoint = this.player.getCloudCapturePoint?.(_playerCapturePoint) ?? this.player.position;
    const count = partGaps ? 2 : nodes.length;
    for (let index = 0; index < count; index++) {
      const gap = partGaps
        ? (index === 0 ? partGaps.head : partGaps.tail)
        : nodes[index].position.distanceTo(playerPoint) - (nodes[index].radius + playerCaptureRadius);
      const warningDistance = index === 0 ? 8.0 : 2.35;
      if (gap > warningDistance) continue;

      const urgency = THREE.MathUtils.clamp(1 - gap / warningDistance, 0, 1);
      const level = gap < 2 ? 'CRITICAL' : gap < 5 ? 'DANGER' : 'CAUTION';
      const levelRank = level === 'CRITICAL' ? 3 : level === 'DANGER' ? 2 : 1;
      if (
        !bestWarning
        || levelRank > bestWarning.levelRank
        || (levelRank === bestWarning.levelRank && urgency > bestWarning.urgency)
      ) {
        bestWarning = { gap, urgency, warningDistance, isHead: index === 0, level, levelRank };
      }
    }
    return bestWarning ?? Infinity;
  }

  _updateCloudWarning(dt) {
    this._cloudBeepCooldown = Math.max(0, this._cloudBeepCooldown - dt * 1000);
    if (!this.cloud?.isActive() || !this.player || this.player.isDead || this.player.gameState !== 'active') {
      this.hud?.hideCloudDanger?.();
      return;
    }

    const warning = this._getNearestCloudWarning();
    if (warning === Infinity) {
      this.hud?.hideCloudDanger?.();
      return;
    }
    this.hud?.updateCloudDanger?.(warning.level, warning.urgency, warning.gap);
    if (this._cloudBeepCooldown > 0) return;

    const baseVolume = warning.level === 'CRITICAL'
      ? 0.24
      : warning.level === 'DANGER'
        ? 0.2
        : (warning.isHead ? 0.16 : 0.14);
    const beepVolume = (baseVolume + warning.urgency * 0.24) * CLOUD_BEEP_VOLUME_SCALE;
    this.audio.play('cloudBeep', beepVolume);
    // The beat quickens with the danger (the louder, the closer) but never below the near limit:
    // 1.6 s at the edge of the warning range, 0.7 s when the cloud is about to touch the player.
    this._cloudBeepCooldown = THREE.MathUtils.lerp(
      CLOUD_BEEP_INTERVAL_FAR_MS,
      CLOUD_BEEP_INTERVAL_NEAR_MS,
      warning.urgency,
    );
  }

  _getNearestCloudAudioDistance() {
    if (!this.cloud?.isActive?.() || !this.player) return Infinity;
    let best = Infinity;
    for (const node of this.cloud.getDangerNodes?.(this._cloudFrame) ?? []) {
      best = Math.min(best, node.position.distanceTo(this.player.position));
    }
    return best;
  }

  _updateCloudAudio(dt) {
    this._cloudBreathCooldown = Math.max(0, this._cloudBreathCooldown - dt * 1000);
    if (!this.cloud?.isActive?.() || !this.player || this.player.isDead || this.player.gameState !== 'active') {
      this.audio?.stopCloudDrone?.();
      return;
    }

    const distance = this._getNearestCloudAudioDistance();
    const aggression = THREE.MathUtils.clamp(this.cloud?._currentAggression ?? 0, 0, 1);
    const cloudHumActive = Number.isFinite(distance) && distance <= 5;
    this.audio?.updateCloudDrone?.(distance, aggression, cloudHumActive);
    if (aggression < 0.18 || this._cloudBreathCooldown > 0) return;

    const volume = THREE.MathUtils.clamp(1 / (distance + 1), 0.1, 0.7) * (0.28 + aggression * 0.34);
    this.audio.play?.('cloudBreath', volume);
    this._cloudBreathCooldown = 1440;
  }

  _resolveMusicState() {
    if (!this.audio?.isReady) return 'none';
    if (this._finalVictoryCelebration?.active) return 'victory';
    if (this.pauseMenu?.isPaused) return 'pause';
    if (
      this.startFlow?.isGameplayActive?.()
      && !this._freeSpectatorState?.active
      && !this.respawnFlow?.isBlockingGameplay?.()
    ) {
      return 'gameplay';
    }
    return 'none';
  }

  _updateMusicState() {
    const nextState = this._resolveMusicState();
    if (nextState === this._activeMusicState) return;
    const fadeTime = (nextState === 'pause' || this._activeMusicState === 'pause') ? 0.15 : 0.22;
    this.audio?.setMusicState?.(nextState, { fadeTime });
    this._activeMusicState = nextState;
  }

  // --- Rendering quality (tiers and auto selection: see QualityManager.js) ---

  _setupQuality() {
    this._qualityManager = new QualityManager();
    this._qualityApplyToken = 0;
    this._qualityPauseMark = 0;
    this._qualitySceneSynced = false;
    // Scene-side settings: the glass tree trunks belong to the arena.
    this.renderer.onSceneQualityChange?.((state) => {
      this.arena?.setGlassTransmissionEnabled?.(state.glassTransmission);
    });
    // Before the shader warm-up everything applies at once; the warm-up compiles this tier.
    this.renderer.setQuality?.(this._qualityManager.getActiveSettings(), { deferPrograms: false });
  }

  /**
   * Quality preference for a settings UI: 'auto' (default: picks the tier from frame times)
   * or a fixed 'high' | 'medium' | 'low'. Stored for later sessions; ends a ?quality= override.
   * @returns {string} the tier in use afterwards
   */
  setQualityPreference(preference) {
    if (!this._qualityManager) return null;
    const before = this._qualityManager.getActiveTier();
    const tier = this._qualityManager.setPreference(preference);
    if (tier !== before) this._applyQualityTier(tier, 'preference');
    return tier;
  }

  /** 'auto' | 'high' | 'medium' | 'low' */
  getQualityPreference() {
    return this._qualityManager?.getPreference() ?? 'auto';
  }

  /** The tier in use: 'high' | 'medium' | 'low' (in auto mode the one it picked). */
  getActiveQualityTier() {
    return this._qualityManager?.getActiveTier() ?? 'high';
  }

  _applyQualityTier(tier, reason) {
    const settings = getQualityTierSettings(tier);
    const manager = this._qualityManager;
    this.particles?.setEmissionScale?.(settings.particleEmissionScale);
    const token = ++this._qualityApplyToken;
    // Pixel ratio and bloom size change now; program changes after a background compile.
    const applied = this.renderer?.setQuality?.(settings) ?? Promise.resolve(true);
    manager?.noteTierApplied(performance.now());
    Promise.resolve(applied).then((ok) => {
      if (ok && token === this._qualityApplyToken) manager?.noteTierApplied(performance.now());
    }).catch((error) => console.error(error));
    this.analytics?.track?.('quality_changed', { tier, reason });
  }

  // Frame times count only while a round is really being played.
  _isQualitySampleEligible() {
    return Boolean(
      this.startFlow?.isGameplayActive?.()
      && !this._freeSpectatorState?.active
      && !this.respawnFlow?.isBlockingGameplay?.()
      && this.player && !this.player.isDead
      && !this._finalVictoryCelebration?.active
      && !this._roundResetPending
      && !this._isGamePaused?.()
      && !this.arenaEditor?.isOpen
      && !globalThis.document?.hidden
      && !this.renderer?.isQualityTransitionPending?.(),
    );
  }

  // The quality tier replaces the former frame-time EMA "FX budget": particles follow the tier,
  // and in auto mode the tier follows the measured frame times (QualityManager).
  _updateRuntimePerformanceBudget() {
    const manager = this._qualityManager;
    if (!manager) return;
    this.particles?.setEmissionScale?.(manager.getActiveSettings().particleEmissionScale);
    if (!this._qualitySceneSynced) {
      this.renderer?.syncSceneQuality?.();
      this._qualitySceneSynced = true;
    }
    const now = performance.now();
    // A pause opened or closed since the last frame (paused frames never get here).
    if (this._lastPauseToggleAt !== this._qualityPauseMark) {
      this._qualityPauseMark = this._lastPauseToggleAt;
      manager.noteDiscontinuity(now);
    }
    // An earned step up waits for a round boundary (between rounds or on the title screen).
    if (manager.hasPendingStepUp() && (this._roundResetPending || this.startFlow?.shouldSpectate?.())) {
      const stepUp = manager.takeStepUpAtRoundBoundary(now);
      if (stepUp) this._applyQualityTier(stepUp.tier, stepUp.reason);
    }
    const change = manager.sampleFrame(now, this._isQualitySampleEligible());
    if (change) this._applyQualityTier(change.tier, change.reason);
  }

  _getTrailPalette(entity) {
    const teamId = entity === this.player ? 0 : (entity?.teamId ?? null);
    if (entity === this.player && this._meta?.look?.trailPalette) return this._meta.look.trailPalette;
    if (teamId === 0) {
      return {
        startColor: '#f4ffff',
        midColor: '#00ffff',
        endColor: '#88ccff',
        glow: 'rgba(136,204,255,0.72)',
      };
    }
    if (teamId === 1) {
      return {
        startColor: '#ffd8a8',
        midColor: '#ff8844',
        endColor: '#ff4f22',
        glow: 'rgba(255,136,68,0.72)',
      };
    }
    const fallback = `#${(entity?.color ?? 0xffffff).toString(16).padStart(6, '0')}`;
    return {
      startColor: '#ffffff',
      midColor: fallback,
      endColor: fallback,
      glow: 'rgba(255,255,255,0.6)',
    };
  }

  _distancePointToSegment(point, start, end) {
    _closestPointOnSegment.subVectors(end, start);
    const segmentLengthSq = _closestPointOnSegment.lengthSq();
    if (segmentLengthSq <= 1e-6) return point.distanceTo(start);
    const t = THREE.MathUtils.clamp(_segmentToPoint.copy(point).sub(start).dot(_closestPointOnSegment) / segmentLengthSq, 0, 1);
    _closestPointOnSegment.multiplyScalar(t).add(start);
    return point.distanceTo(_closestPointOnSegment);
  }

  _isProjectedPathDangerous(pathStart, pathEnd, extraRadius = 0) {
    if (!this.cloud?.isActive() || !this.player) return false;
    const nodes = this.cloud.getDangerNodes?.(this._cloudFrame) ?? [];
    const playerRadius = this.player.getCloudCaptureRadius?.() ?? this.player.cloudCaptureRadius ?? this.player.radius ?? 0;
    const threatRadius = playerRadius + extraRadius;
    for (const node of nodes) {
      const distance = this._distancePointToSegment(node.position, pathStart, pathEnd);
      if (distance <= node.radius + threatRadius) {
        return true;
      }
    }
    return false;
  }

  _updatePushTrajectoryPreview() {
    if (
      !this.hud
      || !this.player
      || this.player.isDead
      || this.player.gameState !== 'active'
      || !this.renderer?.camera
      || !this.cloud?.isActive?.()
    ) {
      this.hud?.hidePushTrajectory?.();
      return;
    }

    const velocity = this.player.velocity;
    const knockbackTime = this.player.knockbackTimer ?? 0;
    const speedSq = velocity?.lengthSq?.() ?? 0;
    if (knockbackTime <= 0.02 || speedSq < 5.5) {
      this.hud.hidePushTrajectory?.();
      return;
    }

    const previewTime = THREE.MathUtils.clamp(0.26 + knockbackTime * 0.38 + Math.sqrt(speedSq) * 0.012, 0.35, 1.25);
    const floorY = getArenaFloorY(this.player.radius);

    _trajectoryStart.copy(this.player.position).setY(this.player.position.y + this.player.radius * 0.58);
    _trajectoryEnd.copy(this.player.position).addScaledVector(this.player.velocity, previewTime * 0.42);
    _trajectoryEnd.y += this.player.velocity.y * previewTime * 0.14 - 1.45 * previewTime * previewTime;
    _trajectoryEnd.y = Math.max(floorY + this.player.radius * 0.5, _trajectoryEnd.y);

    const danger = this._isProjectedPathDangerous(_trajectoryStart, _trajectoryEnd, this.player.radius * 0.18);
    this.hud.showPushTrajectory(_trajectoryStart, _trajectoryEnd, this.renderer.camera, { danger });
  }

  _registerKnockbackTrail(entity, sourcePosition = null) {
    if (!entity || entity.isDead || entity.gameState !== 'active') return;
    if (!this.hud || !this.renderer?.camera) return;

    const id = String(entity.id ?? `${entity.type ?? 'entity'}-${Math.random().toString(16).slice(2)}`);
    const yOffset = (entity.radius ?? 0.45) * 0.58;
    const points = [];

    if (entity.previousPosition) {
      points.push(entity.previousPosition.clone().setY(entity.previousPosition.y + yOffset));
    }
    points.push(entity.position.clone().setY(entity.position.y + yOffset));

    if (sourcePosition) {
      points.unshift(sourcePosition.clone());
    }

    const maxDistance = clamp(
      Number(this._knockbackTrailLengthMeters ?? KNOCKBACK_TRAIL_DEFAULT_LENGTH_METERS),
      KNOCKBACK_TRAIL_MIN_LENGTH_METERS,
      KNOCKBACK_TRAIL_MAX_LENGTH_METERS,
    );
    const initial = this._clipTrailFromStart(points, maxDistance);
    const now = performance.now();
    this._knockbackTrails.set(id, {
      id,
      entity,
      points: initial.points,
      yOffset,
      maxDistance,
      distanceTravelled: initial.distanceTravelled,
      completed: initial.completed,
      lastCollisionAt: entity._lastStaticCollisionTime ?? -Infinity,
      burstUntil: now,
      expiresAt: now + KNOCKBACK_TRAIL_LIFETIME_MS,
      color: entity.color ?? 0x8de7ff,
    });
  }

  _updateKnockbackTrails() {
    if (!this.hud || !this.renderer?.camera || !this._knockbackTrails?.size) return;
    const now = performance.now();

    for (const [id, trail] of this._knockbackTrails) {
      const entity = trail.entity;
      if (!entity || entity.isDead || entity.gameState !== 'active') {
        this.hud.clearKnockbackTrail?.(id);
        this._knockbackTrails.delete(id);
        continue;
      }

      const knockbackActive = (entity.knockbackTimer ?? 0) > 0.02;
      if (knockbackActive && !trail.completed) {
        trail.expiresAt = Math.max(trail.expiresAt, now + 480);
      }
      if (now > trail.expiresAt) {
        this.hud.clearKnockbackTrail?.(id);
        this._knockbackTrails.delete(id);
        continue;
      }

      const maxDistance = clamp(
        Number(trail.maxDistance ?? this._knockbackTrailLengthMeters ?? KNOCKBACK_TRAIL_DEFAULT_LENGTH_METERS),
        KNOCKBACK_TRAIL_MIN_LENGTH_METERS,
        KNOCKBACK_TRAIL_MAX_LENGTH_METERS,
      );
      if (!Number.isFinite(trail.distanceTravelled)) {
        const clipped = this._clipTrailFromStart(trail.points, maxDistance);
        trail.points = clipped.points;
        trail.distanceTravelled = clipped.distanceTravelled;
        trail.completed = clipped.completed;
      }

      _trailSamplePoint.copy(entity.position).setY(entity.position.y + trail.yOffset);
      const lastPoint = trail.points[trail.points.length - 1] ?? null;
      const staticCollisionAt = entity._lastStaticCollisionTime ?? -Infinity;
      const bounced = staticCollisionAt > (trail.lastCollisionAt ?? -Infinity);
      if (bounced) {
        trail.burstUntil = now + 180;
      }
      if (!trail.completed && (bounced || !lastPoint || lastPoint.distanceToSquared(_trailSamplePoint) > 0.1)) {
        if (!lastPoint) {
          trail.points.push(_trailSamplePoint.clone());
        } else {
          const segmentLength = lastPoint.distanceTo(_trailSamplePoint);
          const remaining = Math.max(0, maxDistance - trail.distanceTravelled);
          if (segmentLength <= remaining + 0.0001) {
            trail.points.push(_trailSamplePoint.clone());
            trail.distanceTravelled += segmentLength;
          } else if (remaining > 0.0001) {
            const t = remaining / Math.max(0.0001, segmentLength);
            trail.points.push(_trailTrimPoint.copy(lastPoint).lerp(_trailSamplePoint, THREE.MathUtils.clamp(t, 0, 1)).clone());
            trail.distanceTravelled = maxDistance;
            trail.completed = true;
          } else {
            trail.completed = true;
          }
        }
      }

      if (trail.completed) {
        trail.expiresAt = Math.min(trail.expiresAt, now + 220);
      }
      if (trail.points.length > KNOCKBACK_TRAIL_MAX_POINTS) {
        trail.points.splice(0, trail.points.length - KNOCKBACK_TRAIL_MAX_POINTS);
      }
      trail.lastCollisionAt = Math.max(trail.lastCollisionAt ?? -Infinity, staticCollisionAt);

      const opacity = THREE.MathUtils.clamp((trail.expiresAt - now) / KNOCKBACK_TRAIL_LIFETIME_MS, 0.08, 1);
      const palette = this._getTrailPalette(entity);
      this.hud.upsertKnockbackTrail?.(id, trail.points, this.renderer.camera, {
        startColor: palette.startColor,
        midColor: palette.midColor,
        endColor: palette.endColor,
        glow: palette.glow,
        width: 3.1,
        burst: now < (trail.burstUntil ?? 0) ? 1.18 : 1,
        opacity,
      });
    }
  }

  _clipTrailFromStart(points = [], maxDistance = KNOCKBACK_TRAIL_DEFAULT_LENGTH_METERS) {
    if (!Array.isArray(points) || points.length < 2) {
      return {
        points: Array.isArray(points) ? points : [],
        distanceTravelled: 0,
        completed: false,
      };
    }
    const limit = clamp(
      Number(maxDistance ?? KNOCKBACK_TRAIL_DEFAULT_LENGTH_METERS),
      KNOCKBACK_TRAIL_MIN_LENGTH_METERS,
      KNOCKBACK_TRAIL_MAX_LENGTH_METERS,
    );
    const result = [points[0].clone()];
    let travelled = 0;

    for (let i = 1; i < points.length; i++) {
      const prev = result[result.length - 1];
      const current = points[i];
      _trailSegment.subVectors(current, prev);
      const segmentLength = _trailSegment.length();
      if (segmentLength <= 0.0001) continue;

      const remaining = limit - travelled;
      if (segmentLength <= remaining + 0.0001) {
        result.push(current.clone());
        travelled += segmentLength;
      } else {
        const t = remaining / Math.max(0.0001, segmentLength);
        result.push(_trailTrimPoint.copy(prev).lerp(current, THREE.MathUtils.clamp(t, 0, 1)).clone());
        travelled = limit;
        break;
      }
    }

    return {
      points: result,
      distanceTravelled: travelled,
      completed: travelled >= limit - 0.0001,
    };
  }

  _clearKnockbackTrails() {
    if (!this._knockbackTrails?.size) {
      this.hud?.clearKnockbackTrails?.();
      return;
    }
    for (const id of this._knockbackTrails.keys()) {
      this.hud?.clearKnockbackTrail?.(id);
    }
    this._knockbackTrails.clear();
  }

  _getDamageFlashDirection(sourcePosition = null) {
    if (!sourcePosition || !this.player || !this.renderer?.camera) return 'center';
    _hitDirectionWorld.subVectors(sourcePosition, this.player.position);
    if (_hitDirectionWorld.lengthSq() <= 1e-6) return 'center';

    _cameraInverseQuat.copy(this.renderer.camera.quaternion).invert();
    _hitDirectionCamera.copy(_hitDirectionWorld).applyQuaternion(_cameraInverseQuat);
    const absX = Math.abs(_hitDirectionCamera.x);
    const absY = Math.abs(_hitDirectionCamera.y);
    if (absX > absY) {
      return _hitDirectionCamera.x >= 0 ? 'right' : 'left';
    }
    return _hitDirectionCamera.y >= 0 ? 'top' : 'bottom';
  }

  _shouldPlayStallWarning(now = performance.now()) {
    if (!this.player || this.player.isDead || !this.player.isStalling) return false;
    if (this._stallBeepCooldown > 0) return false;
    return now - (this.player._lastStaticCollisionTime ?? -Infinity) >= 650;
  }

  _getActiveBotCount() {
    let count = 0;
    for (const bot of this.bots) {
      if (!bot.isDead && bot.gameState === 'active') count++;
    }
    return count;
  }

  _resetCloudCatchSummary() {
    this.teamCloudCaptures = { 0: 0, 1: 0 };
    this._countedCloudCaptureBotIds = new Set();
    this._roundCommentary = { shown: new Set() };
    this._updateTeamObjectivesUI();
  }

  // Team members still in play. For team 0 that is the ally bots not yet scooped plus the
  // player, who counts until the last life is gone: a lost life is not a team capture (see
  // _onPlayerCaughtByCloud), so "ALLIES n" only drops for scooped allies and the final loss.
  _getTeamActiveCount(teamId) {
    return Math.max(0, this._getCurrentTeamSize() - this._getTeamCapturedCount(teamId));
  }

  _getLives() {
    this._lives ??= new LivesSystem();
    return this._lives;
  }

  _getRoundStats() {
    this._roundStats ??= new RoundStats();
    return this._roundStats;
  }

  _syncLivesHud() {
    const lives = this._getLives();
    this.hud?.setLives?.(lives.lives, lives.roundMaxLives ?? lives.maxLives);
  }

  _getTeamCapturedCount(teamId) {
    return Math.max(0, Math.round(this.teamCloudCaptures?.[teamId] ?? 0));
  }

  _registerTeamCloudCapture(teamId, count = 1) {
    if (teamId !== 0 && teamId !== 1) return;
    const safeCount = Math.max(0, Math.round(count));
    this.teamCloudCaptures[teamId] = Math.min(
      this._getCurrentTeamSize(),
      this._getTeamCapturedCount(teamId) + safeCount,
    );
  }

  _updateTeamObjectivesUI() {
    this.hud?.updateCloudCatchSummary?.({
      enemyCaptured: this._getTeamCapturedCount(1),
      enemyTotal: this._getCurrentTeamSize(),
      enemyAlive: this._getTeamActiveCount(1),
      playerCaptured: this._getTeamCapturedCount(0),
      playerTotal: this._getCurrentTeamSize(),
      playerAlive: this._getTeamActiveCount(0),
      enemyColor: TEAM_COLORS[1],
      playerColor: TEAM_COLORS[0],
    });
  }

  /** Active enemies for the HUD's off-screen arrow; the array is reused every frame. */
  _collectHudEnemies() {
    const list = this._hudEnemyList ?? (this._hudEnemyList = []);
    list.length = 0;
    for (const bot of this.bots) {
      if (this._isEnemyForCrosshair(bot)) list.push(bot);
    }
    return list;
  }

  /**
   * The Star Fairy (src/meta/RoundFeatures.js): in a played round that has it, exactly one active
   * enemy carries the star (the bot "objective" glow); otherwise none does. Runs when bots are
   * created and twice a second in play (_updateRoundFeatures), so a scooped star passes on.
   */
  _syncObjectiveFlags() {
    const starRound = this.startFlow?.isGameplayActive?.() === true && hasRoundFeature(this._getRoundNumber(), 'star-fairy');
    let star = null;
    for (const bot of this.bots) {
      if (starRound && !star && bot.isObjective && this._isStarCandidate(bot)) star = bot;
      else bot.isObjective = false;
    }
    if (!starRound || star) return;
    const candidates = this.bots.filter((bot) => this._isStarCandidate(bot));
    if (candidates.length > 0) candidates[Math.floor(Math.random() * candidates.length)].isObjective = true;
  }

  /** The Star Fairy still flying, or null. */
  _getStarFairy() {
    for (const bot of this.bots ?? []) {
      if (bot.isObjective === true && bot.gameState === 'active' && !bot.isDead) return bot;
    }
    return null;
  }

  _isStarCandidate(bot) {
    return Boolean(bot) && !bot.isDead && bot.gameState === 'active' && !this._isPlayerTeam(bot);
  }

  _isPlayerTeam(entity) {
    return entity === this.player || entity?.teamId === 0;
  }

  _getTeamColorHex(entity) {
    if (typeof entity?.color === 'number') {
      return `#${entity.color.toString(16).padStart(6, '0')}`;
    }
    const teamId = entity?.teamId;
    if (teamId != null && TEAM_COLORS[teamId] != null) {
      return `#${TEAM_COLORS[teamId].toString(16).padStart(6, '0')}`;
    }
    return '#ffd978';
  }

  _applyTeamColors() {
    if (this.player) {
      this.player.color = TEAM_COLORS[0];
      if (this.player.mesh) recolorFairyMesh(this.player.mesh, TEAM_COLORS[0]);
      this._refreshPlayerLook();
    }

    for (const bot of this.bots) {
      if (TEAM_COLORS[bot.teamId] == null) continue;
      bot.color = TEAM_COLORS[bot.teamId];
      if (bot.mesh) recolorFairyMesh(bot.mesh, bot.color);
    }

    this._updateTeamObjectivesUI();
  }

  _isEnemyForCrosshair(entity) {
    if (!entity || entity === this.player) return false;
    if (entity.isDead || entity.gameState !== 'active') return false;
    return !this._isPlayerTeam(entity);
  }

  /**
   * The crosshair shows who auto-fire is shooting at: it sits on the locked
   * enemy as four corner brackets (index.html, #crosshair.targeting), and rests as a
   * ring in the centre when nobody is in frame. It stays white either way: an orange
   * mark disappeared on the orange enemy it was meant to point out.
   */
  _updateAutoFireCrosshair(active) {
    const camera = this.renderer?.camera;
    const target = active ? this.weapon.getAutoFireTarget?.() : null;
    this._crosshairOnTarget = Boolean(target && camera);
    if (!target || !camera) {
      this.hud?.setCrosshairTargeting?.(false);
      this.hud?.setCrosshairOffset?.(0, 0);
      return;
    }
    _crosshairTargetNdc.copy(target.position).project(camera);
    this.hud?.setCrosshairTargeting?.(true);
    this.hud?.setCrosshairOffset?.(
      _crosshairTargetNdc.x * 0.5 * window.innerWidth,
      -_crosshairTargetNdc.y * 0.5 * window.innerHeight,
    );
  }

  /** `creditedToPlayer`: the player pushed this enemy into the cloud (see `_consumePlayerScoopCredit`). */
  _showCloudCaptureAlert(bot, creditedToPlayer = false, featureBonus = null) {
    if (!bot || !this.hud) return;
    // Fairy Dust from a round feature (Star Fairy, combo) is the news of this scoop, shown next.
    if (featureBonus?.message) {
      this.hud.showCaptureAlert(featureBonus.message, DUST_COLOR, 'capture', { first: true });
      return;
    }
    const isPlayerTeam = bot.teamId === 0;
    const label = bot.name || (isPlayerTeam ? 'Teammate' : 'Enemy');
    const remaining = this._getTeamActiveCount(bot.teamId);
    let message;
    if (creditedToPlayer && !isPlayerTeam) {
      message = `You scooped ${label}! ${remaining} ${remaining === 1 ? 'enemy' : 'enemies'} left.`;
    } else {
      const remainingLabel = isPlayerTeam
        ? (remaining === 1 ? 'ally still in' : 'allies still in')
        : (remaining === 1 ? 'enemy still flying' : 'enemies still flying');
      message = `${label} got scooped. ${remaining} ${remainingLabel}.`;
    }
    this.hud.showCaptureAlert(message, this._getTeamColorHex(bot), 'capture');
  }

  _showRoundCommentary(key, message, color = '#dfe9ff') {
    this._roundCommentary ??= { shown: new Set() };
    if (this._onboarding?.active === true) {
      // The first-round hints own the top-centre slot. "Feed the cloud" repeats the cloud hint,
      // so it is dropped; the other lines come back once the hints are over if they still apply.
      if (key === 'warmup') this._roundCommentary.shown.add(key);
      return;
    }
    if (this._roundCommentary.shown.has(key)) return;
    this._roundCommentary.shown.add(key);
    this.hud?.showCaptureAlert?.(message, color, 'commentary');
  }

  _maybeShowRoundCommentary() {
    if (!this.startFlow?.isGameplayActive?.()) return;
    if (!this.player || this.player.isDead || this._roundResetPending || this._freeSpectatorState.active) return;

    // The round's new feature and its boosts, first thing once the player flies.
    const feature = this._featureAnnouncement;
    const boosts = this._boostAnnouncement;
    if (feature || boosts?.length) {
      this._featureAnnouncement = null;
      this._boostAnnouncement = null;
      if (feature) this.hud?.showCaptureAlert?.(`New: ${feature.title}! ${feature.text}`, STAR_POWER.color, 'commentary');
      if (boosts?.length) this.hud?.showCaptureAlert?.(formatBoostStartMessage(boosts), boosts[0].color, 'commentary');
      return;
    }

    const elapsed = this.scoring?.roundTime ?? 0;
    const enemyRemaining = this._getTeamActiveCount(1);
    const allyRemaining = this._getTeamActiveCount(0);
    const halfThreshold = Math.ceil(this._getCurrentTeamSize() * 0.5);

    if (elapsed >= 8) {
      this._showRoundCommentary('warmup', 'Keep the pressure on. Feed the cloud their side first.', '#bde9ff');
    }
    if (enemyRemaining <= halfThreshold) {
      this._showRoundCommentary('enemy-half', 'Their squad is thinning out. Stay on them.', '#ffd69a');
    }
    if (enemyRemaining === 1) {
      this._showRoundCommentary('enemy-one', 'One rival left. Finish the round.', '#ffe082');
    }
    // allyRemaining counts the player too: 2 = one ally bot left, 1 = only the player.
    const teamSize = this._getCurrentTeamSize();
    if (allyRemaining === 2 && teamSize > 2) {
      this._showRoundCommentary('ally-one', 'Last ally standing with you. Hold it together.', '#ffafc0');
    }
    if (allyRemaining === 1 && teamSize > 1) {
      this._showRoundCommentary('ally-none', 'All allies scooped. It is up to you now.', '#ffafc0');
    }
    if ((this.player.killStreak ?? 0) >= 2) {
      this._showRoundCommentary('kill-streak', 'You are cooking. Keep the tempo high.', '#b8ffcf');
    }
  }

  // --- first-round hints (Onboarding.js has the sequence, HUD.showHint the slot) ---

  _setupOnboarding() {
    const search = globalThis.location?.search ?? '';
    this._onboardingOverride = parseOnboardingOverride(search);
    this._onboardingEnabled = shouldRunOnboarding({ search, storage: getSafeLocalStorage() });
    this._onboarding = new Onboarding({
      startDelaySec: 1.2,
      onStep: (step) => this.analytics?.track?.('onboarding_step', { step }),
      onDone: (result) => this._handleOnboardingDone(result),
    });
  }

  /** The player starts a round from the title screen: first-time players get the hints. */
  _beginOnboardingIfDue() {
    if (this._onboardingEnabled !== true || !this._onboarding || this._onboarding.active) return;
    this._onboarding.start();
  }

  _handleOnboardingDone(result = {}) {
    markOnboarded(getSafeLocalStorage());
    // `?onboarding=1` keeps showing them; otherwise this player has seen them once.
    if (this._onboardingOverride !== true) this._onboardingEnabled = false;
    this.hud?.hideHint?.();
    this.analytics?.track?.('onboarding_done', { reason: result.reason, shown: result.shown, timedOut: result.timedOut });
  }

  _updateOnboarding(dt, roundInteractive) {
    const onboarding = this._onboarding;
    if (!onboarding?.active) return;
    // Back on the title screen, free-fly, or a round overlay (win / loss): the round is over.
    if (this.startFlow?.shouldSpectate?.() === true || this._freeSpectatorState?.active || this._roundResetPending) {
      onboarding.finish('round_end');
      return;
    }
    if (!roundInteractive) {
      // Dead, respawning or between rounds: no hint, and the clock waits.
      this.hud?.hideHint?.();
      return;
    }
    const step = onboarding.update(dt);
    if (step) this.hud?.showHint?.(getOnboardingHint(step, this.input?.inputMode, { lives: this._getLives().maxLives }));
    else this.hud?.hideHint?.();
  }

  _isTeamFullyCaptured(teamId) {
    return this._getTeamCapturedCount(teamId) >= this._getCurrentTeamSize();
  }

  _handleFullTeamCapture(teamId) {
    if (this._roundResetPending) return;

    // Prevent double-firing if a round reset is already in progress for the same team
    const captureKey = `_teamCaptureFired_${teamId}`;
    if (this[captureKey]) return;
    this[captureKey] = true;
    setTimeout(() => { this[captureKey] = false; }, 600);

    const teamLabel = teamId === 0 ? 'Your team' : 'Enemy team';
    const teamColor = teamId === 0 ? this._getTeamColorHex({ teamId: 0 }) : this._getTeamColorHex({ teamId: 1 });

    if (this.startFlow?.isGameplayActive?.() === false) {
      this._scheduleRoundReset('', '', 900, { rebuildBots: true }, null, { showOverlay: false });
      return;
    }

    this.hud?.showKillFeed?.('Arena', `${teamLabel} fully on the cloud`);
    const roundLimit = this._getRoundLimit();
    const clearCountsBeforeWin = Array.isArray(this._roundClearCounts)
      ? this._roundClearCounts
      : Array.from({ length: roundLimit }, () => 0);
    const firstEmptySlotBeforeWin = clearCountsBeforeWin.findIndex((count) => Math.max(0, Math.round(count ?? 0)) === 0);
    const awardedRoundIndex = this._recordRoundClear(this._getRoundIndex());
    this._persistRoundProgress();
    this._noteRoundOutcome(teamId === 1); // mercy rule: enemy team captured = player won
    if (teamId === 1) {
      const completedAfterWin = clamp(this._getCompletedRoundCount() + 1, 0, roundLimit);
      // The final celebration marks clearing the last scripted round; endless rounds follow it.
      const endlessRound = this._getRoundNumber() > roundLimit;
      const reachedMastery = !endlessRound && completedAfterWin >= roundLimit;
      const nextRound = this._getRoundNumber() + 1;
      const rewardLine = this._buildRoundRewardMarkup(this._settleRoundMeta(true));
      const enterNextRound = () => {
        this._advanceRoundProgress();
        this.startFlow?.setRoundIntro?.(this._getRoundNumber());
      };
      // The round overlay below says it ("ROUND CLEAR!" above the reward): a separate alert on
      // top of it duplicated the message and, in small portal frames, sat on the reward line and
      // the offer button. Older alerts still go, as the high-priority alert used to do.
      this.hud?.clearAlerts?.();
      this._notePlatformRoundWin(completedAfterWin, roundLimit, reachedMastery);
      this._spawnTreeFireworks();
      const fallbackSlot = Math.max(0, completedAfterWin - 1);
      const awardSlot = Number.isFinite(awardedRoundIndex) ? awardedRoundIndex : (firstEmptySlotBeforeWin >= 0 ? firstEmptySlotBeforeWin : fallbackSlot);
      this.hud?.playCoinAward?.(awardSlot, roundLimit, reachedMastery, this._roundClearCounts);
      if (reachedMastery) {
        this._startFinalVictoryCelebration(FINAL_CYCLE_DELAY_MS);
        this._scheduleRoundReset(
          'All rounds completed!',
          `Your team wins!${rewardLine}`,
          FINAL_CYCLE_DELAY_MS,
          { rebuildBots: true, resetScore: false, resetTeamSize: false, autoStartRound: true },
          enterNextRound,
          { overlayOptions: { tone: 'final', transparentBackdrop: true, disableBlur: true, showClickHint: false, allowClickSkip: false } },
        );
        this._cycleMessageTimer = setTimeout(() => {
          if (!this._roundResetPending) return;
          if (this._roundResetTimer) {
            clearTimeout(this._roundResetTimer);
            this._roundResetTimer = null;
          }
          this._roundResetClickOnly = true;
          this._showRoundOverlay(
            `ROUND ${nextRound}`,
            this._buildRoundAdvanceSubtitle(nextRound, rewardLine),
            null,
            {
              tone: 'win',
              transparentBackdrop: true,
              disableBlur: true,
              showClickHint: true,
              allowClickSkip: true,
              clickHintFirst: true,
              minShowMs: 80,
            },
          );
        }, FINAL_CYCLE_MESSAGE_SWAP_MS);
        return;
      }
      // The free round-boost cards under the reward line (and, where ads are allowed, a second
      // boost for an ad once the free one is picked). Unanswered, the pick gives the default boost.
      const boostOffer = this._createBoostOffer(nextRound);
      this._scheduleRoundReset(
        `ROUND ${nextRound}`,
        this._buildRoundAdvanceSubtitle(nextRound, rewardLine) + this._buildBoostOfferSlot(boostOffer),
        boostOffer ? ROUND_BOOST_OFFER_SHOW_MS : ROUND_RESET_DELAY_MS,
        { rebuildBots: true, resetScore: false, resetTeamSize: false, autoStartRound: true },
        boostOffer
          ? () => { this._settleUnansweredBoostOffer(boostOffer); enterNextRound(); }
          : enterNextRound,
        // "ROUND CLEAR!" is the headline; the title names the round that follows.
        { overlayOptions: { tone: 'win', kicker: 'ROUND CLEAR!', showClickHint: false, allowClickSkip: false } },
      );
      if (boostOffer) this._openBoostOffer(boostOffer);
      return;
    }

    // The player counts as a team-0 member until the last life is gone, so in play this is
    // reached only together with the player's own final loss (which already scheduled the
    // loss screen). Kept as a safety net with the same loss screen.
    this._scheduleRoundLoss('team');
  }

  /**
   * The round is lost: loss screen with the cause, a tip and this attempt's stats, then the
   * same round again after a short countdown (or at once on click / Enter / Space). The score
   * is kept; only the pause menu's RESTART starts over from scratch. The pointer lock stays.
   */
  _scheduleRoundLoss(cause = 'cloud') {
    if (this._roundResetPending) return;
    // A lost round is a gameplay break for the portal; the retry's handoff starts it again.
    this._platformLive = false;
    this.platform?.gameplayStop?.();
    const roundStats = this._getRoundStats().snapshot();
    this.analytics?.track?.('round_lost', {
      round: this._getRoundNumber(),
      seconds: Math.round(roundStats?.survivedSec ?? 0),
      cause,
    });
    this._adBreaks?.placements.noteRoundEnded('loss');
    const touch = this.input?.isTouchDevice === true;
    const tip = pickLossTip({ previous: this._lastLossTip ?? null, touch });
    this._lastLossTip = tip;
    const offer = this._createReviveOffer(cause);
    const countdownSec = offer ? REVIVE_OFFER_COUNTDOWN_SEC : LOSS_SCREEN_AUTO_CONTINUE_SEC;
    const reward = this._settleRoundMeta(false);
    const { title, subtitle } = buildLossScreen({
      cause,
      stats: this._getRoundStats().snapshot(),
      tip,
      remainingSec: countdownSec,
      touch,
      offer,
      reward: this._getMeta().rewardView(reward),
      newBestRound: this._getMeta().newBestRoundOf(reward),
    });
    this._scheduleRoundReset(
      title,
      subtitle,
      0,
      { rebuildBots: true, resetScore: false, autoStartRound: true },
      null,
      {
        autoContinueSec: countdownSec,
        overlayOptions: { tone: 'loss', showClickHint: false, minShowMs: 140, titleFontSize: 'clamp(26px, min(6.4vw, 7vh), 50px)' },
      },
    );
    if (offer) this._openReviveOffer(offer);
  }

  // --- rewarded ads: the revive offer on the loss screen -----------------------------------------
  //
  // The round state (bots, captured fairies, score, timers) is NOT torn down when the loss screen
  // appears: only the reset that follows the countdown / click rebuilds it (_resetCombatLoop). While
  // the screen is up the world stands still (the dead player is not "interactive", so the bots, the
  // weapons and the round clock are idle). A revive therefore just takes the loss back and
  // respawns the player: see _reviveInPlace. The policy (when to offer) is src/systems/AdPlacements.js.

  /** The offer descriptor for this loss, or null when no offer is allowed (no ads, adblock, already offered). */
  _createReviveOffer(cause) {
    const ads = this._getAdBreaks();
    if (!ads || cause !== 'cloud') return null;
    const decision = ads.placements.canOfferRevive({ adsAvailable: this.platform?.adsAvailable?.() === true });
    if (!decision.allowed) return null;
    ads.placements.noteReviveOffered();
    this.analytics?.track?.('revive_offered', { round: this._getRoundNumber() });
    return { id: REVIVE_OFFER_ID, label: REVIVE_OFFER_LABEL, state: 'ready' };
  }

  /**
   * The offer is on screen. A captured mouse stays captured: the game draws its own cursor for the
   * button (_syncOverlayCursor). Only the ad itself takes the lock away (_handleAdState).
   */
  _openReviveOffer(offer) {
    this._reviveOffer = offer;
  }

  /** Click on a rewarded-offer button inside the round overlay (one listener for every offer). */
  _handleRoundOverlayClick(e) {
    const button = e?.target?.closest?.(`[data-role="${REWARDED_OFFER_BUTTON_ROLE}"]`);
    if (!button) return;
    e.preventDefault?.();
    e.stopPropagation?.();
    button.blur?.(); // a focused button would be clicked again by Space
    if (button.disabled) return;
    const offerId = button.dataset?.offer;
    if (offerId === REVIVE_OFFER_ID) this._startReviveOffer();
    else if (parseBoostOfferId(offerId)) this._handleBoostCardClick(parseBoostOfferId(offerId));
  }

  // --- the game's cursor on a round overlay (captured mouse) -------------------------------------
  //
  // The offer buttons of a round overlay (boost cards, the revive pill) are DOM buttons. A player
  // without the pointer lock clicks them with the system cursor. A player with the captured mouse
  // keeps it captured and gets the game's own cursor, which starts in the middle of the screen
  // (src/ui/OverlayCursor.js): a lock given back would put the system cursor wherever the lock was
  // taken, and a stray click next to a card would hide it again.

  /** The offer buttons of the round overlay on screen, enabled or not. */
  _getOverlayOfferButtons() {
    if (this._roundResetPending !== true) return [];
    const found = this._roundOverlay?.querySelectorAll?.(`[data-role="${REWARDED_OFFER_BUTTON_ROLE}"]`);
    return found ? Array.from(found) : [];
  }

  /** The cursor is drawn: the mouse is captured and something can be clicked with it. */
  _overlayCursorWanted(buttons) {
    return this.input?.isPointerLocked === true
      && this.pauseMenu?.isPaused !== true
      && this._adActive !== true
      && buttons.some((button) => button.disabled !== true);
  }

  /** The button under the game's cursor (null for none), out of `buttons`. */
  _overlayCursorButton(buttons) {
    const cursor = this._overlayCursor;
    if (!cursor?.visible) return null;
    const index = findRectAt(cursor.x, cursor.y, buttons.map((button) => button.getBoundingClientRect()));
    return index < 0 ? null : buttons[index];
  }

  /**
   * Every frame, frozen or not: shows, hides and places the game's cursor, marks the button under
   * it and sets the system cursor's shape for the moments it is the one on screen.
   */
  _syncOverlayCursor() {
    const buttons = this._getOverlayOfferButtons();
    if (this._overlayCursorWanted(buttons)) {
      this._overlayCursor ??= new OverlayCursor();
      this._overlayCursor.show(buttons.map((button) => button.getBoundingClientRect()));
      const button = this._overlayCursorButton(buttons);
      this._overlayCursor.setHover(button && button.disabled !== true ? button : null);
      this.input?.consumeLookDelta?.(); // moving the cursor is not a look turn in the next round
    } else if (this._overlayCursor) {
      this._overlayCursor.hide();
      if (this._roundResetPending !== true) this._overlayCursor.forget();
    }
    this._syncCanvasCursor();
  }

  /**
   * The system cursor over the game while it is the one to click with: the hand for the PLAY
   * prompt (a click anywhere), the arrow for a round overlay. In play it stays the stylesheet's
   * crosshair (cursor-follow aims with it), which is too thin to find on an overlay.
   */
  _syncCanvasCursor() {
    const style = this.canvas?.style;
    if (!style) return;
    let cursor = '';
    if (this._continuePrompt?.visible === true) cursor = 'pointer';
    else if (this._roundResetPending === true && this.startFlow?.isGameplayActive?.() === true) cursor = 'default';
    if (cursor === this._canvasCursor) return;
    this._canvasCursor = cursor;
    style.cursor = cursor;
  }

  /** Mouse movement of the captured mouse moves the game's cursor while it is shown. */
  _handleOverlayCursorMove(e) {
    const cursor = this._overlayCursor;
    if (!cursor?.visible || this.input?.isPointerLocked !== true) return;
    cursor.moveBy(e?.movementX, e?.movementY);
    const button = this._overlayCursorButton(this._getOverlayOfferButtons());
    cursor.setHover(button && button.disabled !== true ? button : null);
  }

  /**
   * A left press while the game's cursor is shown. Over a button it is that button's click and
   * nothing else (it does not reach Input, so it is not also the loss screen's "click to retry").
   * Next to the buttons it stays an ordinary click into the game. A cursor the player has not
   * moved yet presses nothing: that click is left over from the round.
   */
  _handleOverlayCursorDown(e) {
    if (e?.button !== 0) return;
    const buttons = this._getOverlayOfferButtons();
    if (!this._overlayCursorWanted(buttons)) return;
    const button = this._overlayCursorButton(buttons);
    if (!button) return;
    e.preventDefault?.();
    e.stopImmediatePropagation?.();
    if (button.disabled === true || this._overlayCursor.moved !== true) return;
    this._handleRoundOverlayClick({ target: button });
  }

  /** Replaces the content of the offer slot in the round overlay (button -> loading button -> note). */
  _setRewardedOfferSlot(html) {
    const slot = this._roundOverlay?.querySelector?.(`[data-role="${REWARDED_OFFER_SLOT_ROLE}"]`);
    if (slot) slot.innerHTML = html;
  }

  /**
   * Reusable rewarded offer: asks the platform for ONE rewarded ad for `placement` (an analytics
   * label such as 'revive'). `onRewarded()` runs only when the ad was watched to the end;
   * `onDeclined(reason)` for everything else (error, closed, no fill, adblock, no ads at all).
   * Exactly one of them runs, never both. The game is paused and muted for the whole ad by the
   * platform hooks (_handleAdState). Resolves { rewarded, reason? } after the callback ran.
   */
  _requestRewardedOffer(placement, onRewarded, onDeclined) {
    const ads = this._getAdBreaks();
    const request = ads ? ads.requestRewarded(placement) : Promise.resolve({ rewarded: false, reason: 'unavailable' });
    return request.then((result) => {
      try {
        if (result.rewarded) onRewarded?.();
        else onDeclined?.(result.reason);
      } catch (error) {
        globalThis.console?.error?.(error);
      }
      return result;
    });
  }

  /** The revive button was clicked: stop the countdown (see _tickRoundResetAutoContinue), ask for the ad. */
  _startReviveOffer() {
    const offer = this._reviveOffer;
    if (!offer || offer.state !== 'ready' || this._roundResetPending !== true) return;
    offer.state = 'busy';
    this._setRewardedOfferSlot(buildRewardedOfferButton({ offer: offer.id, label: offer.label, busy: true }));
    this._requestRewardedOffer(
      REWARDED_PLACEMENTS.REVIVE,
      () => this._reviveInPlace(offer),
      () => this._declineRevive(offer),
    );
  }

  /** No reward: the button goes, a neutral note takes its place and the countdown carries on. */
  _declineRevive(offer) {
    if (this._reviveOffer !== offer) return; // the round was reset meanwhile
    offer.state = 'done';
    this._setRewardedOfferSlot(buildRewardedOfferNote());
    const countdown = this._roundResetAutoContinue;
    if (countdown) countdown.remainingSec = Math.max(countdown.remainingSec, REVIVE_DECLINED_MIN_COUNTDOWN_SEC);
  }

  /**
   * The ad was watched: the SAME round goes on in place. The loss is taken back, the player comes
   * back at a safe spot with 1 life and the usual spawn shield; bots, captured fairies, score and
   * the round clock stay as they were.
   */
  _reviveInPlace(offer) {
    if (this._reviveOffer !== offer || this._roundResetPending !== true || this._adBreakToken) return;
    this._reviveOffer = null;

    this._getLives().grantLife(1);
    this._undoCloudLossBookkeeping();
    this._meta?.resumeRound(); // the round's end pays the rest of its Fairy Dust

    // Leave the break: nothing of the retry reset runs.
    this._roundResetPending = false;
    this._roundResetClickOnly = false;
    this._roundResetAutoContinue = null;
    this._pendingResetCallback = null;
    this._overlayQueue.length = 0;
    this._hideRoundOverlay();
    this._adBreaks?.placements.noteRoundResumed();

    this._syncLivesHud();
    this._updateTeamObjectivesUI();
    this._respawnPlayerAfterLifeLoss(); // safe spawn, spawn shield, camera fly-in
    this._lastTime = performance.now();
    // The ad took the captured mouse: "+1 LIFE / PLAY" until a click.
    this._holdForControl({ revive: true });

    // Gameplay is live again. If the game waits for a click first (see above), the pause hook
    // reports the start when that click comes.
    const frozen = this._isGamePaused() === true;
    this._platformLive = !frozen;
    if (!frozen) this.platform?.gameplayStart?.();
    this.analytics?.track?.('revive_used', { round: this._getRoundNumber() });
  }

  /** Takes back what the final loss recorded (see _onPlayerCaughtByCloud): the round was not lost. */
  _undoCloudLossBookkeeping() {
    if (this.teamCloudCaptures) this.teamCloudCaptures[0] = Math.max(0, this._getTeamCapturedCount(0) - 1);
    this._ensureRoundClearCountsLength();
    const index = clamp(this._getRoundIndex(), 0, this._getRoundLimit() - 1);
    this._roundClearCounts[index] = Math.max(0, Math.round(this._roundClearCounts[index] ?? 0) - 1);
    this._persistRoundProgress();
    if (this._roundOutcomeNoted) {
      this._consecutiveRoundLosses = Math.max(0, (this._consecutiveRoundLosses ?? 0) - 1);
      this._roundOutcomeNoted = false;
    }
  }

  // --- round boosts: one free, a second one for an ad, picked on the round-clear overlay ----------
  //
  // After every won round (except the final celebration) the overlay shows the three boost cards;
  // a captured mouse stays captured and gets the game's own cursor for them (_syncOverlayCursor).
  // A click on a card grants it for the next round at once. Where the ad policy allows a rewarded
  // offer, the two cards left are then offered for an ad (same flow as the revive: the overlay
  // waits while the ad is requested and watched); otherwise the overlay moves on shortly. Unanswered, the
  // free pick gives DEFAULT_FREE_BOOST_ID when the overlay ends. The boosts start with the next round
  // and stay for its retries (_beginRoundBoost). Boosts: src/meta/RoundBoosts.js, cards:
  // src/ui/boostOffer.js.

  /** The free pick for this round clear (null only when there are no boosts at all). */
  _createBoostOffer(nextRound) {
    const boosts = this._getRoundBoosts().boosts;
    if (!boosts?.length) return null;
    this.analytics?.track?.('round_boost_offered', { round: nextRound, paid: false });
    return { id: 'round-boost', round: nextRound, boosts, state: 'free', picked: null, extra: null };
  }

  _buildBoostOfferSlot(offer) {
    if (!offer) return '';
    return buildRewardedOfferSlot(buildBoostOffer(offer.boosts, { roundNumber: offer.round, showMs: ROUND_BOOST_OFFER_SHOW_MS }), { marginTop: 10 });
  }

  /** The cards are on screen (a captured mouse stays captured, see _openReviveOffer). */
  _openBoostOffer(offer) {
    this._boostOffer = offer;
  }

  /** A boost card was clicked: the free pick first, then (if offered) the second boost for an ad. */
  _handleBoostCardClick(boostId) {
    if (this._boostOffer?.state === 'free') this._pickFreeBoost(boostId);
    else this._startBoostOffer(boostId);
  }

  /** A free card: its boost is granted at once, then the second boost for an ad or the note. */
  _pickFreeBoost(boostId) {
    const offer = this._boostOffer;
    if (!offer || offer.state !== 'free' || this._roundResetPending !== true || !this._roundResetTimer) return;
    const boost = offer.boosts.find((candidate) => candidate.id === boostId);
    if (!boost) return;
    this._grantFreeBoost(offer, boost);
    this._allowRoundClearSkip();
    if (this._openSecondBoostOffer(offer)) return;
    offer.state = 'done';
    this._setRewardedOfferSlot(stackOfferLines(buildBoostGrantedNote(boost, offer.round), this._buildBoostSkipHint()));
    // Nothing is left to click. A player whose captured mouse got away while the cards were up
    // (Esc) takes it back with this click, so the next round needs no PLAY click (_holdForControl
    // sees the lock, or the request in flight).
    if (this._pointerLockHeldThisRound === true) this._requestPointerLockFromUserGesture();
    this._continueRoundResetAfter(ROUND_BOOST_RESULT_SHOW_MS);
  }

  _grantFreeBoost(offer, boost, { auto = false } = {}) {
    offer.picked = boost;
    this._getRoundBoosts().grant(boost.id, offer.round);
    this.analytics?.track?.('round_boost_picked', { round: offer.round, boost: boost.id, paid: false, ...(auto ? { auto: true } : {}) });
  }

  /** The overlay ended before the free pick: the default boost (announced at round start like any other). */
  _settleUnansweredBoostOffer(offer) {
    if (!offer) return;
    if (!offer.picked) {
      const boost = offer.boosts.find((candidate) => candidate.id === DEFAULT_FREE_BOOST_ID) ?? offer.boosts[0];
      if (boost) this._grantFreeBoost(offer, boost, { auto: true });
    }
    if (offer.state === 'free' || offer.state === 'ready') offer.state = 'done';
  }

  /** Where the ad policy allows it, the two cards left are offered for an ad. Returns whether they are. */
  _openSecondBoostOffer(offer) {
    const ads = this._getAdBreaks();
    if (!ads) return false;
    const decision = ads.placements.canOfferRoundBoost({ adsAvailable: this.platform?.adsAvailable?.() === true });
    if (!decision.allowed) return false;
    ads.placements.noteRoundBoostOffered();
    offer.state = 'ready';
    this.analytics?.track?.('round_boost_offered', { round: offer.round, paid: true });
    this._setRewardedOfferSlot(stackOfferLines(
      buildBoostOffer(offer.boosts, { roundNumber: offer.round, showMs: ROUND_BOOST_SECOND_SHOW_MS, picked: offer.picked }),
      this._buildBoostSkipHint({ second: true }),
    ));
    this._continueRoundResetAfter(ROUND_BOOST_SECOND_SHOW_MS);
    return true;
  }

  /**
   * From the free pick on, a click next to the cards (or Space / Enter) ends the round-clear
   * overlay at once, like the loss screen; its timer still ends it by itself. Before the pick it
   * cannot be skipped: a click left over from the round must not throw the free pick away.
   */
  _allowRoundClearSkip() {
    this._roundResetClickOnly = true;
    this._roundResetSkipAfter = performance.now() + ROUND_CLEAR_SKIP_DELAY_MS;
  }

  _buildBoostSkipHint({ second = false } = {}) {
    return buildBoostSkipHint({ touch: this.input?.isTouchDevice === true, second });
  }

  /** A card offered for an ad was clicked: the overlay timer stops until the request settled, then the ad is asked for. */
  _startBoostOffer(boostId) {
    const offer = this._boostOffer;
    if (!offer || offer.state !== 'ready' || this._roundResetPending !== true || !this._roundResetTimer) return;
    const boost = offer.boosts.find((candidate) => candidate.id === boostId);
    if (!boost || boost === offer.picked) return;
    offer.state = 'busy';
    offer.extra = boost;
    clearTimeout(this._roundResetTimer);
    this._roundResetTimer = null;
    this._setRewardedOfferSlot(buildBoostOffer(offer.boosts, { roundNumber: offer.round, busyId: boost.id, picked: offer.picked }));
    this.analytics?.track?.('round_boost_picked', { round: offer.round, boost: boost.id, paid: true });
    this._requestRewardedOffer(
      REWARDED_PLACEMENTS.ROUND_BOOST,
      () => this._finishBoostOffer(offer, true),
      () => this._finishBoostOffer(offer, false),
    );
  }

  /** Grants the second boost on a watched ad only; the cards go either way and the overlay moves on by itself. */
  _finishBoostOffer(offer, rewarded) {
    // Granted also if the round moved on meanwhile: the ad was watched.
    if (rewarded && offer.extra) {
      this._getRoundBoosts().grant(offer.extra.id, offer.round);
      this.analytics?.track?.('round_boost_granted', { round: offer.round, boost: offer.extra.id, paid: true });
    }
    if (this._boostOffer !== offer) return;
    offer.state = 'done';
    const granted = [offer.picked, rewarded ? offer.extra : null].filter(Boolean);
    const note = buildBoostGrantedNote(granted, offer.round);
    // No reward: say so, above the free boost the player keeps.
    this._setRewardedOfferSlot(rewarded
      ? stackOfferLines(note, this._buildBoostSkipHint())
      : stackOfferLines(`<span style="display:flex;flex-direction:column;align-items:center;gap:8px">${buildRewardedOfferNote()}${note}</span>`, this._buildBoostSkipHint()));
    if (this._roundResetTimer) return;
    this._continueRoundResetAfter(ROUND_BOOST_RESULT_SHOW_MS);
  }

  /** The round-clear overlay goes on by itself after `ms` (a boost card stopped or replaced its timer). */
  _continueRoundResetAfter(ms) {
    const proceed = this._pendingResetCallback;
    if (this._roundResetPending !== true || !proceed) return;
    clearTimeout(this._roundResetTimer);
    this._roundResetTimer = setTimeout(() => {
      this._roundResetTimer = null;
      if (this._pendingResetCallback === proceed) proceed();
    }, ms);
  }

  _getRoundBoosts() {
    this._roundBoosts ??= new RoundBoostState();
    return this._roundBoosts;
  }

  /**
   * A round starts (or a retry): the boosts granted for this round are active in it, any others
   * end. `playing` false (title screen, spectating): nothing is active and granted boosts keep
   * waiting for their round. Applies the effects and the HUD chip; returns the active boosts.
   */
  _beginRoundBoost({ playing = true } = {}) {
    const state = this._getRoundBoosts();
    if (playing) state.beginRound(this._getRoundNumber());
    else state.clearActive();
    const boosts = state.active;
    const effects = getRoundBoostEffects(boosts);
    this._beginRoundFeatures({ playing });
    this._applyPlayerPushScale();
    this.cloud?.setEnemyMagnet?.(effects.cloudMagnet);
    this._syncBoostChip();
    // Said once the player is flying (after the fly-in and any PLAY prompt): _maybeShowRoundCommentary.
    this._boostAnnouncement = boosts.length ? boosts : null;
    return boosts;
  }

  /** The player's push: the round's boosts times Star Power while it lasts. */
  _applyPlayerPushScale() {
    const boostScale = getRoundBoostEffects(this._getRoundBoosts().active).pushScale;
    this.combat?.setPlayerPushScale?.(boostScale * (this._starPowerSec > 0 ? STAR_POWER.pushScale : 1));
  }

  /** The HUD chip: the round's boosts, and Star Power while it lasts. */
  _syncBoostChip() {
    const shown = [...this._getRoundBoosts().active];
    if (this._starPowerSec > 0) shown.push(STAR_POWER_CHIP);
    this.hud?.setBoostChip?.(buildBoostChipInner(shown));
  }

  // --- round features: Star Fairy, combo scoops, Star Power (src/meta/RoundFeatures.js) ----------

  /**
   * A round starts (or a retry): no star, combo or Star Power carried over. The feature this round
   * brings is announced once the player flies, on its first attempt in this session only.
   */
  _beginRoundFeatures({ playing = true } = {}) {
    this._getComboTracker().reset();
    this._starPowerSec = 0;
    this._starCheckSec = 0;
    for (const bot of this.bots ?? []) bot.isObjective = false;
    this._featureAnnouncement = null;
    if (!playing) return;
    const feature = getNewRoundFeature(this._getRoundNumber());
    this._announcedFeatures ??= new Set();
    if (feature && !this._announcedFeatures.has(feature.id)) {
      this._announcedFeatures.add(feature.id);
      this._featureAnnouncement = feature;
    }
  }

  _getComboTracker() {
    this._comboTracker ??= new ComboTracker();
    return this._comboTracker;
  }

  /** Twice a second while the round is played: the star passes on, Star Power runs out. */
  _updateRoundFeatures(dt, roundInteractive) {
    if (!roundInteractive) return;
    this._starCheckSec = (this._starCheckSec ?? 0) - dt;
    if (this._starCheckSec <= 0) {
      this._starCheckSec = 0.5;
      this._syncObjectiveFlags();
    }
    if (this._starPowerSec > 0) {
      this._starPowerSec = Math.max(0, this._starPowerSec - dt);
      if (this._starPowerSec === 0) {
        this._applyPlayerPushScale();
        this._syncBoostChip();
      }
    }
  }

  /**
   * The player pushed `bot` into the cloud: Fairy Dust for a Star Fairy and for a combo, and Star
   * Power, in the rounds that have them. Returns the line the scoop alert shows instead of the
   * usual one, or null when nothing extra was earned.
   */
  _applyScoopFeatures(wasStar) {
    const round = this._getRoundNumber();
    const stats = this._getRoundStats();
    const parts = [];
    let dust = 0;
    let starPower = false;
    if (wasStar && hasRoundFeature(round, 'star-fairy')) {
      dust += STAR_FAIRY_DUST;
      parts.push('Star Fairy');
      this.analytics?.track?.('star_fairy_scoop', { round });
      if (hasRoundFeature(round, 'star-power')) {
        starPower = true;
        this._starPowerSec = STAR_POWER.durationSec;
        this._applyPlayerPushScale();
        this._syncBoostChip();
      }
    }
    if (hasRoundFeature(round, 'combo')) {
      const chain = this._getComboTracker().note(performance.now());
      const comboDust = getComboDust(chain);
      if (comboDust > 0) {
        dust += comboDust;
        parts.push(`Combo x${chain}`);
        this.analytics?.track?.('combo_scoop', { round, chain });
      }
    }
    if (dust <= 0) return null;
    stats.noteBonusDust(dust);
    return { message: `${parts.join(' + ')}! +${dust} Fairy Dust${starPower ? ' · Star Power!' : ''}` };
  }

  /** Ad policy and runner (src/systems/AdBreaks.js). null without a platform. Created on first use. */
  _getAdBreaks() {
    if (!this._adBreaks && this.platform) {
      this._adBreaks = createAdBreaks({ platform: this.platform, analytics: this.analytics, ready: this._platformReady });
    }
    return this._adBreaks ?? null;
  }

  _applyPlayerHitScore(target, worldPos = null) {
    if (!target || target.type !== 'bot') return 0;
    // Shots pass through teammates, so there is no friendly-fire penalty any more.
    if (this._isPlayerTeam(target)) return 0;
    this.analytics?.trackOnce?.('first_hit');
    this._onboarding?.notify('enemyHit');
    this._getRoundStats().notePush();
    const delta = this.scoring.onPlayerHitBot(target, 0);
    this.hud.updateObjectiveScore(this.scoring.score, this.scoring.getBestScore(), true);
    this.hud.showScorePopup?.(delta, worldPos ?? target.position);
    return delta;
  }

  _addObjectiveScore(points, worldPos, label = null) {
    this.scoring.score += points;
    this.hud.updateObjectiveScore(this.scoring.score, this.scoring.getBestScore(), true);
    this.hud.showScorePopup?.(points, worldPos);
    if (worldPos) {
      this.particles.emit('chargeGlow', worldPos, { count: 8, scale: 1.2, color: 0xffd766 });
    }
    if (label) {
      this.hud.showKillFeed('Objective', label);
    }
  }

  // The Star Fairy pays when it is scooped (_applyScoopFeatures), not per hit: a kill-feed line for
  // every shot of every burst would bury the feed.
  _awardObjectiveHitBonus(target, shooter) {
    if (!target?.isObjective || !this._isPlayerTeam(shooter)) return;
    this._addObjectiveScore(5, target.position);
  }

  /**
   * Did the player push this enemy into the cloud? True when the player hit it within the
   * last PLAYER_SCOOP_CREDIT_WINDOW_MS (stamped in `_onPlasmaImpact`). The stamp is spent either way.
   */
  _consumePlayerScoopCredit(bot) {
    const stamp = bot?.lastPlayerHitAt;
    if (bot) bot.lastPlayerHitAt = null;
    if (!Number.isFinite(stamp) || this._isPlayerTeam(bot)) return false;
    return performance.now() - stamp <= PLAYER_SCOOP_CREDIT_WINDOW_MS;
  }

  _registerCloudCapture(botId) {
    const bot = this.bots.find((entity) => entity.id === botId);
    if (!bot) return;

    // The same capture can be reported via forced hit-capture and cloud.update
    // in one frame. Count each bot once until respawn or round reset.
    this._countedCloudCaptureBotIds ??= new Set();
    if (this._countedCloudCaptureBotIds.has(bot.id)) return;
    this._countedCloudCaptureBotIds.add(bot.id);
    if (!this._isPlayerTeam(bot)) this._onboarding?.notify('enemyScooped');

    if (bot.teamId === 0 || bot.teamId === 1) {
      this._registerTeamCloudCapture(bot.teamId);
    }
    if (this.player && !this.player.isDead) {
      const distanceToPlayer = bot.position.distanceTo(this.player.position);
      this.audio.playAtDistance('capture', 0.72, distanceToPlayer, 34);
    } else {
      this.audio.play('capture', 0.45);
    }
    const wasStar = bot.isObjective === true;
    bot.isObjective = false;
    const creditedToPlayer = this._consumePlayerScoopCredit(bot);
    const featureBonus = creditedToPlayer ? this._applyScoopFeatures(wasStar) : null;
    this._showCloudCaptureAlert(bot, creditedToPlayer, featureBonus);
    const scoreBeforeScoop = this.scoring.score;
    if (this.scoring.onBotCapturedByCloud(botId)) {
      this.hud?.showScorePopup?.(this.scoring.score - scoreBeforeScoop, bot.position);
    }
    if (creditedToPlayer) {
      this._getRoundStats().noteScoop();
      this._addObjectiveScore(PLAYER_SCOOP_BONUS, bot.position, `Scoop +${PLAYER_SCOOP_BONUS}`);
    }
    this._updateTeamObjectivesUI();
    if (this._isTeamFullyCaptured(bot.teamId)) {
      this._handleFullTeamCapture(bot.teamId);
    }
  }

  /**
   * Where an enemy knocked into the side wall or the ceiling bounces to: the nearest part of the
   * cloud. Pressed straight back at the shooter, the next burst pinned it to the same wall: no
   * closer to the cloud and the chase stalled. The player and allies keep the plain bounce.
   */
  _getWallRicochetTarget(entity) {
    if (entity?.type !== 'bot' || this._isPlayerTeam(entity)) return null;
    if (!this.cloud?.isActive?.()) return null;
    return this.cloud.getNearestBodyPoint(entity.position);
  }

  _forceCloudCaptureAfterHit(entity) {
    if (!entity || entity.isDead || entity.gameState !== 'active') return;
    if (!this.cloud?.isActive?.() || !this.cloud?.touchesEntity?.(entity, 1, 1 / 60)) return;

    if (entity === this.player) {
      this._onPlayerCaughtByCloud();
      return;
    }

    if (entity.type === 'bot') {
      this.cloud.captureBot?.(entity);
      this._registerCloudCapture(entity.id);
    }
  }

  _getBotTeam(index) {
    return getBotTeamForIndex(index, this._getCurrentTeamSize());
  }

  _createBot(index = this.bots.length) {
    const botDifficulties = ['easy', 'medium', 'medium', 'hard'];
    const teamIdx = this._getBotTeam(index);
    const bot = new Bot(TEAM_COLORS[teamIdx], botDifficulties[index % botDifficulties.length]);
    bot.teamId = teamIdx;
    bot.setSpeedMultiplier(this._getBotFlightSpeed());
    this.renderer.add(bot.mesh);
    this.bots.push(bot);
    this.allFairies.push(bot);
    return bot;
  }

  _rebuildBotRoster() {
    const desiredCount = this._getDesiredBotCount();

    // Trim extras first.
    while (this.bots.length > desiredCount) {
      const bot = this.bots.pop();
      if (!bot) break;
      this._respawnTimers.delete(bot.id);
      this.renderer.remove(bot.mesh);
      const idx = this.allFairies.indexOf(bot);
      if (idx >= 0) this.allFairies.splice(idx, 1);
    }

    // Grow roster only when needed.
    for (let i = this.bots.length; i < desiredCount; i++) {
      this._createBot(i);
    }

    // Re-seat all active bots without re-allocating their meshes.
    for (let i = 0; i < this.bots.length; i++) {
      const bot = this.bots[i];
      this._respawnTimers.delete(bot.id);
      bot.teamId = this._getBotTeam(i);
      bot.setSpeedMultiplier?.(this._getBotFlightSpeed());
      const spawnPos = this.arena.spawnSystem.selectSpawn(
        this.allFairies.filter((entity) => entity !== this.player),
        [],
        this.arena,
      );
      bot.respawn(spawnPos);
      if (bot.reassignName) bot.reassignName();
    }

    this._applyTeamColors();
    this._syncObjectiveFlags();
  }

  _spawnRivalWave(count) {
    const wasAlone = this._getActiveBotCount() === 0;
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const bot = this._createBot();
      const spawnPos = this.arena.spawnSystem.selectSpawn(this.allFairies.filter((entity) => entity !== bot), this.combat.recentExplosions, this.arena);
      bot.respawn(spawnPos); // Initial spawn
      this.particles.emit('spawnShimmer', bot.position, { count: 10, scale: 0.9 });
      spawned++;
    }
    this._syncObjectiveFlags();

    if (spawned > 0) {
      const phrase = wasAlone ? _pick(NEW_RIVAL_PHRASES) : `${spawned} new rivals join the arena!`;
      this.hud.showKillFeed('Arena', phrase);
      this.hud.showCaptureAlert(phrase, '#dbe9ff', 'commentary');
    }
  }

  applyRuntimeTuning(nextTuning) {
    const prevBotCount = this._getDesiredBotCount();
    const prevInitialTeamSize = this._getInitialTeamSize();
    this.runtimeTuning = normalizeRuntimeTuning(nextTuning);
    if (prevInitialTeamSize !== this._getInitialTeamSize()) {
      this._currentTeamSize = this._getInitialTeamSize();
      this._endlessRounds = 0;
    } else {
      this._currentTeamSize = clamp(this._getCurrentTeamSize(), 1, this._getProgressMaxTeamSize());
    }
    // The cloud gets this round's values; runtimeTuning (and the TuningPanel) keep the file values.
    this._applyRoundDifficulty();
    this.arena.setRuntimeTuning(this.runtimeTuning);
    this.combat.setLaserPushProfile(this.runtimeTuning.pointBlankPushRadii);
    this.combat.setShotPower(getShotPowerMultiplier(this.runtimeTuning.shotPower));
    this.tuningPanel?.setValue(this.runtimeTuning);
    this.player?.setSpeedMultiplier?.(this._getEffectiveFlightSpeed(this.runtimeTuning.playerFlightSpeed ?? 1));
    for (const bot of this.bots) {
      bot.setSpeedMultiplier?.(this._getBotFlightSpeed());
    }
    this._persistRoundProgress();

    if (this._running && (prevInitialTeamSize !== this._getInitialTeamSize() || prevBotCount !== this._getDesiredBotCount())) {
      this._resetCombatLoop({ rebuildBots: true, resetTeamSize: true });
      this.hud.showKillFeed('Arena', `Roster restarted: 2 teams, ${this._getInitialTeamSize()} per team`);
    }
  }

  async refreshRuntimeTuningFromFile() {
    if (!DEV_TOOLS) return this.runtimeTuning;
    if (this._runtimeTuningReloadPromise) return this._runtimeTuningReloadPromise;
    this._runtimeTuningReloadPromise = loadRuntimeTuning({ preferFile: true })
      .then((nextTuning) => {
        this.applyRuntimeTuning(nextTuning);
        return nextTuning;
      })
      .finally(() => {
        this._runtimeTuningReloadPromise = null;
      });
    return this._runtimeTuningReloadPromise;
  }

  _update() {
    if (!this._running) return;
    requestAnimationFrame(this._update);

    const frozen = this._isGamePaused() === true;
    this._notePlatformPause(frozen);
    this._syncPauseAudio(frozen);

    // Skip game logic when paused
    if (frozen) {
      if (this._frozenSince == null) this._frozenSince = performance.now();
      this.hud?.show?.();
      this._updateTeamObjectivesUI();
      this._syncRoundProgressHud();
      this.hud?.setCrosshairVisible?.(false);
      this.touchStick?.hide?.();
      this._updateControlWait(); // the PLAY prompt after an ad (may end the wait)
      this._syncOverlayCursor();
      this.input.consumeLookDelta();
      this.input.endFrame();
      return;
    }
    this._updateControlWait(); // drops the prompt once the wait is over
    this._syncOverlayCursor();

    if (this._frozenSince != null) {
      this._shiftWallClockTimers(performance.now() - this._frozenSince);
      this._frozenSince = null;
    }

    if (this._consumeRoundResetClickToContinue()) {
      this.touchStick?.hide?.();
      this.input.consumeLookDelta();
      this.input.endFrame();
      return;
    }

    const now = performance.now();
    let rawDt = (now - this._lastTime) / 1000;
    this._lastTime = now;
    rawDt = Math.min(rawDt, 0.05); // cap at 50ms

    // The loss screen counts down on game time (it waits under the pause menu), then retries.
    if (this._tickRoundResetAutoContinue(rawDt)) {
      this.input.consumeLookDelta();
      this.input.endFrame();
      return;
    }

    this.perf.beginFrame();
    
    // Process deferred bot creation (max 1 per frame)
    this._processDeferredBotCreation();
    
    this._updateRuntimePerformanceBudget(rawDt);
    this._updateMusicState();

    // time scale
    const dt = Math.max(0.0001, rawDt);

    this._updateFinalVictoryCelebration(dt);
    const celebrationActive = this._finalVictoryCelebration?.active === true;

    if (this.startFlow?.shouldSpectate?.() && this.input.wasClicked) {
      // The player's round starts here: demo-battle alerts must not leak into it.
      this.hud?.clearAlerts?.();
      this._beginOnboardingIfDue();
      this._resetCombatLoop({ rebuildBots: true });
    }
    this.startFlow.update(rawDt, this.input);
    this._notePlatformRoundStart();
    this.respawnFlow.update(rawDt, this.input);
    // After a lost life the player comes back by itself once the respawn delay is over.
    this._updateLifeLossRespawn(dt, celebrationActive);
    const roundInteractive = this.startFlow.isGameplayActive()
      && !this._freeSpectatorState.active
      && !this.respawnFlow.isBlockingGameplay()
      && !this.player.isDead
      && !celebrationActive;
    this._updateOnboarding(dt, roundInteractive);
    this._updateRoundFeatures(dt, roundInteractive);
    const attractBattle = this.startFlow.shouldSpectate()
      && !this._freeSpectatorState.active
      && !this.respawnFlow.isBlockingGameplay()
      && !this._roundResetPending
      && !celebrationActive;
    const freeSpectatorBattle = this._freeSpectatorState.active
      && !this.respawnFlow.isBlockingGameplay()
      && !this._roundResetPending
      && !celebrationActive
      && (this.startFlow.isGameplayActive() || this.startFlow.shouldSpectate());
    const battleActive = roundInteractive || attractBattle || freeSpectatorBattle;

    if ((roundInteractive || freeSpectatorBattle) && !this._roundResetPending) {
      this._roundTimeRemainingSec = Math.max(0, this._roundTimeRemainingSec - dt);
      if (this._roundTimeRemainingSec <= 0 && !this._overtimeTriggered) this._triggerOvertime();
    }
    this.hud?.updateMatchTimer?.(this._roundTimeRemainingSec, this._roundDurationSec, this._overtimeTriggered);

    if (this.startFlow.isGameplayActive() && this.player && !this.player.isDead && !this._freeSpectatorState.active) {
      this.scoring.update(dt);
      this._getRoundStats().addSurvivalTime(dt);
    }
    if (roundInteractive && !this._roundResetPending) this._adBreaks?.placements.addGameplayTime(dt);

    const requestedRejoin = this.respawnFlow.consumePendingRejoin();
    if (requestedRejoin) {
      this._handleRejoinRequest();
    }

    if (
      this.startFlow.isGameplayActive()
      && this.player.isDead
      && !this._respawnTimers.has(this.player.id)
      && !this._freeSpectatorState.active
      && !this.respawnFlow.isBlockingGameplay()
    ) {
      this._spawnPlayer();
    }

    if (this.player) {
      this.player.aimAssist = 0;
    }

    if (
      this.startFlow.isGameplayActive()
      && !this.respawnFlow.isBlockingGameplay()
      && !this.player.isDead
      && !this.player.isFrozen
      && !this._freeSpectatorState.active
      && !this.arenaEditor?.isOpen
    ) {
      this._handlePlayerInput(dt);
    }

    if (this._freeSpectatorState.active) {
      this._updateFreeSpectator(rawDt);
    }

    // update camera mode
    if (this._freeSpectatorState.active) {
      this.renderer.setCameraMode('spectator-free');
    } else if (celebrationActive) {
      this.renderer.setCameraMode('spectator');
    } else if (this.startFlow.shouldSpectate() || this.respawnFlow.isBlockingGameplay()) {
      this.renderer.setCameraMode('spectator');
    } else {
      this.renderer.setCameraMode('follow');
    }

    // update bots AI
    const cloudFrame = ++this._cloudFrame;

    // Rebuild spatial grid once per frame — bots and weapons read from it
    this._spatialGrid.clear();
    for (const f of this.allFairies) {
      if (!f.isDead && f.gameState === 'active') this._spatialGrid.insert(f);
    }

    const gameState = {
      entities: this.allFairies,
      flowers: [],
      hazards: this.arena.getHazardZones(),
      cloud: this.cloud,
      cloudFrame,
      arenaBounds: this.arena.getBounds?.(),
      teamCloudCaptures: this.teamCloudCaptures,
      roundTimeRemainingSec: this._roundTimeRemainingSec,
      playerKillStreak: this.player?.killStreak ?? 0,
      spatialGrid: this._spatialGrid,
    };
    for (const bot of this.bots) {
      if (battleActive && !bot.isDead && bot.gameState === 'active' && !bot.isFrozen) {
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

    const activeCameraTarget = (this.player.isDead || this.respawnFlow.isBlockingGameplay() || celebrationActive) ? null : this.player;
    this.renderer.updateCamera(rawDt, activeCameraTarget, this.allFairies, this.cloud);
    // Fairies right at the camera thin out instead of filling the screen (NearCameraFade.js).
    updateNearCameraFade(this.renderer.camera, this.allFairies);
    this._updateKnockbackTrails();

    // momentum weapons
    t0 = performance.now();
    if (roundInteractive) {
      // Shooting needs no click: the weapon fires by itself at an enemy inside the frame.
      // A click still fires a burst along the crosshair when nobody is in view.
      this.player.autoFire = true;
      this.player.intentToFire = this.input.wasClicked || this.startFlow.consumeQueuedShot();
    } else if (this.player) {
      this.player.autoFire = false;
      this.player.intentToFire = false;
    }
    const shotCamera = this.renderer.camera;
    const newShots = battleActive
      ? this.weapon.update(this.allFairies, dt, this.renderer.scene, this.arena, this.cloud, shotCamera, this._spatialGrid)
      : [];
    this._updateAutoFireCrosshair(roundInteractive && battleActive);
    for (const shot of newShots) {
      this._onPlasmaFired(shot);
      if (shot.hitObstacle && !shot.hitEntity && !shot.hitCloud) {
        this._onPlasmaImpact(shot);
      }
      if (shot.owner === this.player) {
        this._playShootSound(shot);
      } else if (this.player) {
        const shooter = this.allFairies.find((entity) => entity.id === shot.shooterId);
        const distance = shooter ? shooter.position.distanceTo(this.player.position) : 0;
        this._playShootSound(shot, distance);
      }
    }

    const hitTargets = battleActive && this.weapon.collectHitscanShots ? this.weapon.collectHitscanShots() : [];
    for (const shot of hitTargets) {
      if (shot) this._onPlasmaImpact(shot);
    }
    
    let trailBursts = 0;
    for (const r of this.weapon.rockets) {
      if ((roundInteractive || attractBattle) && emitRocketFlightEffects(this.particles, r, dt)) {
        trailBursts++;
      }
    }

    // check rocket hits (direct entity collisions)
    if (battleActive) {
      this.weapon.checkHits(this.allFairies, this.cloud);
    }

    // GRAZE MECHANIC: Near misses give momentum & FX
    for (const r of this.weapon.rockets) {
      if (r.hasExploded) continue;
      for (const f of physicsEntities) {
        if (f === r.owner || f.isDead) continue;
        const distSq = r.position.distanceToSquared(f.position);
        const minDistSq = (f.radius * 2.0) * (f.radius * 2.0);
        const maxDistSq = (f.radius * 6.0) * (f.radius * 6.0);
        if (distSq > minDistSq && distSq < maxDistSq) {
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

    // cloud monster logic
    const cloudState = this.cloud.update(dt, roundInteractive ? this.player : null, battleActive ? this.bots : [], this.arena);
    this.renderer.updateThreatLighting(rawDt, this.cloud);
    this._updateCloudWarning(dt);
    this._updateCloudAudio(dt);
    if (cloudState.consumedPlayer && !this.player.isDead) {
      this._onPlayerCaughtByCloud();
    }
    if (cloudState.capturedBotIds?.length) {
      for (const botId of cloudState.capturedBotIds) {
        this._registerCloudCapture(botId);
      }
    }
    if (roundInteractive) {
      this._maybeShowRoundCommentary();
    }


    // stall warning for player
    this._stallBeepCooldown -= dt * 1000;
    if (this._shouldPlayStallWarning()) {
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
          const isBotFairy = f.type === 'bot';
          // The player's sparkles take the colour of the selected look (undefined = classic).
          this.particles.emit('wingTrail', f.position, isBotFairy ? { count: 1 } : nextTrailEmit(this._meta?.look));
          f._wingTrailCooldown = isBotFairy ? 0.14 : 0.065;
        }

        if (f.chargeLevel > 0.5 && f._chargeGlowCooldown <= 0) {
          this.particles.emit('chargeGlow', f.position, f === this.player ? (this._meta?.look?.sparkEmit ?? undefined) : undefined);
          f._chargeGlowCooldown = 0.1;
        }

        if (f.type === 'bot' && f.isObjective && f._objectiveGlowCooldown <= 0) {
          _objectiveGlowPos.copy(f.position).setY(f.position.y + 0.8);
          this.particles.emit('spawnShimmer', _objectiveGlowPos, {
            count: 3,
            scale: 1.1,
            color: f.color,
          });
          this.particles.emit('chargeGlow', _objectiveGlowPos, {
            count: 2,
            scale: 1.2,
            color: f.color,
          });
          f._objectiveGlowCooldown = 0.18;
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
    this.arena.updateWallProximity?.(roundInteractive ? this.player.position : null, rawDt);
    this.arena.updateWind(dt, physicsEntities, this.particles);
    this.perf.section('arena', performance.now() - t0);

    // update particles
    t0 = performance.now();
    this.particles.update(dt);
    this.tracers.update(dt);
    this.perf.section('particles', performance.now() - t0);

    // update juice
    this.juice.update(rawDt);

    // screen effects (crystal glow, freeze glow)
    this.screenEffects.update();

    const infoPanelFocusMode = this.respawnFlow.isBlockingGameplay();
    this.hud.setInfoPanelFocusMode?.(infoPanelFocusMode);
    this.hud.setIntroHintsVisible?.(this.startFlow.shouldSpectate());

    const gameplayView = this.startFlow.isGameplayActive()
      && !this._freeSpectatorState.active
      && !this.respawnFlow.isBlockingGameplay()
      && !this.pauseMenu?.isPaused;
    // Cursor-follow: the visible system cursor is the steering point, so a second crosshair
    // resting in the middle would only compete with it. The crosshair shows up there only
    // while it marks the enemy auto-fire has locked on to.
    const controlMode = this._getControlMode();
    const crosshairVisible = gameplayView && (controlMode !== 'cursor' || this._crosshairOnTarget === true);
    this.hud.setCrosshairVisible?.(crosshairVisible);
    this._syncControlModeUi();
    this._syncTouchStickView(gameplayView && controlMode === 'touch' && !this.player?.isDead);

    if ((this.startFlow.isGameplayActive() || this.startFlow.shouldSpectate()) && !this._freeSpectatorState.active && !this.respawnFlow.isBlockingGameplay()) {
      this.hud.show();
      this.hud.update(this.player, this.renderer.camera, this.cloud, this.arena.wind, this.scoring, this._collectHudEnemies());
      if (this.startFlow.isGameplayActive() && !this._consumeDeferredAutoPause()) this._refreshPointerLockHint();
      else this.hud.hidePointerLockHint?.();
    } else {
      this.hud.hidePointerLockHint?.();
      this.hud.hide();
    }
    this.hud.updateStarMarker?.(gameplayView && !this._roundResetPending ? this._getStarFairy() : null, this.renderer.camera);

    // Everything has moved for this frame: put the floor shadows under the fairies and the cloud.
    this.blobShadows?.update(this.player, this.bots, this.cloud);

    // render
    t0 = performance.now();
    this.renderer.render();
    this.arenaPreview?.update(rawDt);
    this.perf.section('render', performance.now() - t0);
    if (STATS) {
      this.perf.setMetric('rockets', this.weapon.rockets.length);
      this.perf.setMetric('particles', this.particles.activeCount);
      this.perf.setMetric('fairies', physicsEntities.length);
      this.perf.setMetric('trailBursts', trailBursts);
      if (this.player && this.player.mesh && !this.player.isDead) {
        const floorY = getArenaFloorY(this.player.radius);
        this.perf.setMetric('playerY', this.player.position.y.toFixed(3));
        this.perf.setMetric('floorY', floorY.toFixed(3));
        this.perf.setMetric('groundY', '0.020');
        if (this.perf.wantsDetailedMetrics()) {
          _playerDebugBox.setFromObject(this.player.mesh);
          const meshMinY = _playerDebugBox.min.y;
          this.perf.setMetric('meshOffsetY', Number(this.player.mesh.userData.groundOffsetY ?? 0).toFixed(3));
          this.perf.setMetric('meshMinY', Number.isFinite(meshMinY) ? meshMinY.toFixed(3) : 'n/a');
          this.perf.setMetric('sinkDelta', Number.isFinite(meshMinY) ? (floorY - meshMinY).toFixed(3) : 'n/a');
        }
      }
    }
    this.perf.endFrame();

    // end frame input
    this.input.endFrame();
  }

  /**
   * Up / down keys: while one is held the nose rises or drops at the ramped rate, up to the key
   * limits, so the length of the press sets the angle. Released, the nose stays for a moment
   * (taps add up) and then comes back to level. `command` is the ramped key command (-1..1).
   */
  _applyKeyPitch(command, dt) {
    let pitch = this._targetLookPitch;
    if (command !== 0) {
      this._keyPitchIdleSec = 0;
      // A pitch the mouse left outside the key limits is not snapped back, only not pushed further.
      pitch = clamp(pitch + command * KEY_PITCH_RATE * dt, Math.min(pitch, KEY_DIVE_PITCH), Math.max(pitch, KEY_CLIMB_PITCH));
    } else {
      this._keyPitchIdleSec = (this._keyPitchIdleSec ?? KEY_PITCH_HOLD_SEC) + dt;
      if (this._keyPitchIdleSec >= KEY_PITCH_HOLD_SEC) {
        const step = KEY_PITCH_RETURN_RATE * dt;
        pitch -= clamp(pitch, -step, step);
      }
    }
    const delta = pitch - this._targetLookPitch;
    if (delta === 0) return;
    this._targetLookPitch = pitch;
    this.player.lookPitch += delta;
  }

  /**
   * Up / down held: pulls the vertical speed towards the climb (or dive) speed of the current
   * nose angle, up to KEY_CLIMB_SPEED / KEY_DIVE_SPEED (times the flight speed multiplier) at
   * the key limits. Only speeds the climb up, never holds back a faster one (the flight model,
   * wind, a fan).
   */
  _followKeyClimb(dt, speedMul = 1) {
    const pitch = this.player.lookPitch;
    const target = speedMul * (pitch >= 0
      ? Math.min(1, pitch / KEY_CLIMB_PITCH) * KEY_CLIMB_SPEED
      : -Math.min(1, pitch / KEY_DIVE_PITCH) * KEY_DIVE_SPEED);
    const vy = this.player.velocity.y;
    if (target > 0 ? vy >= target : vy <= target) return;
    this.player.velocity.y = vy + (target - vy) * (1 - Math.exp(-KEY_CLIMB_RESPONSE * dt));
  }

  _handlePlayerInput(dt) {
    this._holdThrustCooldown -= dt;
    const lookDelta = this.input.consumeLookDelta();
    const keys = this.input.getSteerAxes?.() ?? _noSteer;
    // Cursor-follow and the touch stick give an analog -1..1 command instead of mouse movement.
    const analog = this.input.getAnalogSteer?.();
    const analogMode = analog?.active === true;

    // Whoever steered last owns the pitch: the captured mouse keeps the angle it was left at,
    // the keyboard only tilts while up/down is held and flies level otherwise. The cursor and
    // the finger always hold a command, so there the device used last owns the steering: a
    // fresh key press hands it to the keys, a real cursor move or drag hands it back. The
    // captured mouse takes it back only when it really moves, not on a stray count from a hand
    // resting on it (steering.js, updateMouseTakeover).
    const mouseMoving = updateMouseTakeover(this._mouseTakeover ??= createMouseTakeover(), lookDelta.x, lookDelta.y, dt);
    if (analogMode) this._keySteering = this.input.lastSteerDevice === 'keys';
    else if (mouseMoving) this._keySteering = false;
    else if (keys.x !== 0 || keys.y !== 0) this._keySteering = true;
    const analogSteering = analogMode && !this._keySteering;
    // The keys ramp up while held (a tap is a fine correction, a hold a fast turn).
    const keyRamp = updateKeyRamp(this._keyRamp ??= createKeyRamp(), analogSteering ? _noSteer : keys, dt);
    const steer = analogSteering ? analog : keys;
    const keyYaw = keyRamp.x * KEY_YAW_RATE * dt;
    const analogYaw = analogSteering ? analog.x * KEY_STEER_YAW_RATE * dt : 0;
    // First-round hint "steer": the heading change the player asked for (not the wall assist's).
    this._onboarding?.addTurn(Math.abs(lookDelta.x) * this._lookSensitivity + Math.abs(keyYaw) + Math.abs(analogYaw));

    // Wall assist: near the arena wall the heading eases along it instead of into it.
    this._targetFacingYaw = applyWallSteerAssist(this.player, this._targetFacingYaw, dt, lookDelta.x !== 0 || steer.x !== 0);

    if (this.input.isPointerLocked || this.input.anyClickEver || this.input.isTouchDevice) {
      // Update target angles from raw mouse delta (pointer lock only; zero otherwise)
      this._targetFacingYaw -= lookDelta.x * this._lookSensitivity;
      this._targetLookPitch = clamp(this._targetLookPitch - lookDelta.y * this._lookSensitivity * 1.52, -0.86, 0.56);

      // Cursor, stick: left/right turn at a rate scaled by the command, up/down tilt the nose
      // towards a goal angle; both go through the look smoothing below.
      this._targetFacingYaw -= analogYaw;
      if (analogSteering) {
        const pitchGoal = steer.y >= 0 ? steer.y * KEY_STEER_CLIMB_PITCH : -steer.y * KEY_STEER_DIVE_PITCH;
        const pitchStep = KEY_STEER_PITCH_RATE * dt;
        this._targetLookPitch += clamp(pitchGoal - this._targetLookPitch, -pitchStep, pitchStep);
      }

      // Apply smoothing to reduce inertia and jerky movement
      // Use lerp-based easing for frame-time-independent smoothing
      const smoothingAlpha = Math.min(1, this._lookSmoothingFactor * dt * 60); // normalize to 60fps
      this.player.facingYaw += (this._targetFacingYaw - this.player.facingYaw) * smoothingAlpha;
      this.player.lookPitch += (this._targetLookPitch - this.player.lookPitch) * smoothingAlpha;

      // Keys: the ramp already is the smoothing, so they move the goal and the fairy together.
      // Smoothed again, the view would lag behind and keep turning after the key is released.
      if (keyYaw !== 0) {
        this._targetFacingYaw -= keyYaw;
        this.player.facingYaw -= keyYaw;
      }
      if (this._keySteering) this._applyKeyPitch(keyRamp.y, dt);
    }

    // With up / down released a keyboard pilot holds altitude: digital keys cannot make the
    // constant small corrections a mouse does to keep from climbing or sinking. The keys fly
    // level from the release on (the nose follows a moment later) and the climb or dive left
    // over is stopped below (KEY_CLIMB_STOP_RATE).
    const handoff = this.startFlow?.isHandoff?.() === true;
    const keyLevel = this._keySteering && steer.y === 0 && !handoff ? 1 : 0;
    this._keyLevelSec = keyLevel ? (this._keyLevelSec ?? 0) + dt : 0;
    // Up held: the flight model flies level here too, and the whole climb is the key climb
    // below (_followKeyClimb, KEY_CLIMB_SPEED). With the free-flight lift on top the fairy rose
    // far steeper than the view tilted (43 deg at an 18 deg view): up read as being pulled up
    // rather than flying forward the way the mouse does.
    const keyClimb = this._keySteering && steer.y > 0 && !handoff ? 1 : 0;
    // Analog: centred holds altitude like released keys, and that hold fades out as the
    // command grows (0 = level, 1 = free flight), so a small offset gives a small climb or
    // dive instead of a jump from "level" to the free-flight lift.
    const analogLevel = analogSteering && !handoff ? 1 - Math.min(1, Math.abs(steer.y)) : 0;
    const levelShare = Math.max(keyLevel, keyClimb, analogLevel);

    this.player.getLookDirection(_playerLookDir);
    _playerMoveDir.copy(_playerLookDir);
    _playerMoveDir.y = clamp(_playerMoveDir.y * 1.24, -0.76, 0.86);
    if (keyLevel || keyClimb) {
      _playerMoveDir.y = 0;
    }
    if (this.startFlow?.isHandoff?.()) {
      _playerMoveDir.y = Math.max(_playerMoveDir.y, 0.12);
    }
    _playerMoveDir.normalize();

    const playerSpeedMul = this._getEffectiveFlightSpeed(this.runtimeTuning?.playerFlightSpeed ?? 1);
    const brake = this._updateBrakeFactor(dt); // Space / right mouse: 0.45 while held, eased
    const playerThrust = THRUST_FORCE * 1.9 * playerSpeedMul * brake;
    // Level flight: lift exactly cancels gravity, drag then bleeds off the vertical speed.
    const levelClimbAssist = -GRAVITY / playerThrust;
    let climbAssist = FREE_FLIGHT_CLIMB_ASSIST;
    if (levelShare >= 1) climbAssist = levelClimbAssist;
    else if (levelShare > 0) climbAssist += (levelClimbAssist - FREE_FLIGHT_CLIMB_ASSIST) * levelShare;

    applyBalancedFlight(this.player, _playerMoveDir, dt, {
      thrust: playerThrust,
      cruiseSpeed: (FORWARD_SPEED + 3.8) * playerSpeedMul * brake,
      response: 4.15,
      climbAssist,
      diveAssist: 0.7,
    });
    if (levelShare > 0 && levelShare < 1 && _playerMoveDir.y < 0) {
      // Nose down gets no lift from climbAssist: cancel gravity by the same share there, so
      // a small downward command sinks gently instead of dropping at full gravity.
      this.player.velocity.y -= GRAVITY * dt * levelShare;
    }
    // Keys: the climb or dive follows up / down without the lag of the flight model, and stops
    // once they are released and the keys fly level. A hit (knockback) keeps its push, the
    // same as for the mouse.
    if (this._keySteering && !handoff && !(this.player.knockbackTimer > 0)) {
      if (steer.y !== 0) this._followKeyClimb(dt, playerSpeedMul);
      else if (keyLevel && this._keyLevelSec <= KEY_CLIMB_STOP_SEC) {
        this.player.velocity.y *= Math.exp(-KEY_CLIMB_STOP_RATE * dt);
      }
    }

    if (this.startFlow?.isHandoff?.()) {
      this.player.velocity.y = Math.max(this.player.velocity.y, 2.2 * playerSpeedMul);
    }

    const floorY = getArenaFloorY(this.player.radius);
    if (this.player.position.y <= floorY + 0.06) {
      this.player.velocity.y = Math.max(this.player.velocity.y, 5.8 * playerSpeedMul);
    }
    
    // Constant momentum build-up for auto-fire
    this.player.momentum += 5.2 * dt;

    if (this.input.wasClicked) {
      // Click only logs interaction for the first time now, no longer thrusts.
      // But we can play a small sound if we want, or do nothing.
    }

    // slight forward drift in the viewed direction to keep third-person flight readable
    this.player.velocity.addScaledVector(_playerMoveDir, FORWARD_SPEED * dt * 0.08 * playerSpeedMul);
  }

  _spawnPlayer() {
    const spawnOptions = this._getPlayerSpawnOptions();
    const spawnPos = this.arena.spawnSystem.selectSpawn(this.allFairies, this.combat.recentExplosions, this.arena, spawnOptions);
    this.player.respawn(spawnPos);
    this._applyPlayerSpawnState(spawnPos, spawnOptions);
    this.renderer.setCameraMode('follow');
    this.renderer.startFlyIn(1.4);
    this._setPointerUnlockGrace(1600);
  }

  // Cloud head + tail, so the player spawns away from them and flies off sideways.
  _getPlayerSpawnOptions() {
    const cloudActive = this.cloud?.isActive?.() === true;
    return {
      dangerNodes: cloudActive ? (this.cloud.getDangerNodes?.() ?? []) : [],
      dangerVelocity: cloudActive ? (this.cloud.velocity ?? null) : null,
    };
  }

  // Shared by first spawn and respawn: long shield, heading along the arena tangent
  // (the side that stays clear of the cloud), level flight.
  _applyPlayerSpawnState(spawnPos, spawnOptions = {}) {
    const player = this.player;
    const speedMul = this._getEffectiveFlightSpeed(this.runtimeTuning?.playerFlightSpeed ?? 1);
    player.setInvulnerable?.(PLAYER_SPAWN_PROTECTION_DURATION);
    player.setSpeedMultiplier?.(speedMul);
    player.facingYaw = chooseSpawnHeading(spawnPos, {
      dangerNodes: spawnOptions.dangerNodes ?? [],
      dangerVelocity: spawnOptions.dangerVelocity ?? null,
      speed: (FORWARD_SPEED + 3.8) * speedMul,
    });
    player.lookPitch = 0;
    // Steering continues from the spawn heading; without this the fairy swings back
    // to wherever the previous life was pointing, often straight into the wall.
    this._targetFacingYaw = player.facingYaw;
    this._targetLookPitch = 0;
  }

  _handleRejoinRequest() {
    this._resetCombatLoop();
    this.startFlow?.beginHandoff?.({ duration: 0.52, queueShot: true });
  }

  _onRocketFired(rocket) {
    // apply recoil to shooter
    if (rocket.owner) {
      this.combat.applyRecoil(rocket.owner, rocket.direction, rocket.power * 3);
      emitLauncherBackblast(this.particles, rocket.owner, rocket.direction);
      if (rocket.owner === this.player) {
        this.juice?.addScreenShake?.(0.045);
      }
    }
  }

  _onPlasmaFired(shot) {
    if (shot.owner) {
      this.combat.applyRecoil(shot.owner, shot.direction, shot.power * 2.8);
      emitLauncherBackblast(this.particles, shot.owner, shot.direction);
      if (shot.owner === this.player) {
        this.analytics?.trackOnce?.('first_shot');
        this.juice?.addScreenShake?.(0.03);
        this.hud?.pulseCrosshairFire?.(120);
      }
    }
    if (shot.position && shot.direction) {
      const color = shot.owner?.shotColor ?? shot.owner?.color ?? 0x88eeff;
      // Prism look: the next burst takes the next colour.
      if (shot.owner === this.player && this._meta?.look?.prism) this.player.shotColor = nextShotColor(this._meta.look);
      const baseScale = 0.85 + shot.power * 0.2;
      this.particles.emit('plasmaMuzzle', shot.position, {
        color,
        direction: shot.direction,
        count: 7,
        scale: baseScale,
      });
      this.particles.emit('plasmaTrailBurst', shot.position, {
        color,
        direction: shot.direction,
        count: 5,
        scale: 0.8 + shot.power * 0.2,
      });
      // Tracer rounds — emit for all shooters (player + bots) with per-shooter
      // throttling so total load stays bounded.
      const _now = performance.now();
      const _shooterId = shot.owner?.id ?? -1;
      this._tracerLastEmit ??= new Map();
      const _cadenceMs = shot.owner === this.player ? 80 : 95;
      const _lastEmit = this._tracerLastEmit.get(_shooterId) ?? -Infinity;
      if (_now - _lastEmit >= _cadenceMs) {
        this._tracerLastEmit.set(_shooterId, _now);
        const tracerDistance = Math.max(0.6, shot.position.distanceTo(shot.endPoint ?? shot.position) * 0.84);
        if (shot.owner === this.player) {
          this.tracers?.add(shot.position, shot.direction, color, { thickness: 0.16, distance: tracerDistance, life: 0.075 });
        } else {
          this.tracers?.add(shot.position, shot.direction, color, { distance: tracerDistance, life: 0.08 });
        }
      }
      if (this._tracerLastEmit.size > 48) {
        for (const [_id, _time] of this._tracerLastEmit) {
          if (_now - _time > 1200) this._tracerLastEmit.delete(_id);
        }
      }
      if (this._shootAudioStyle === 'flak') {
        _muzzleSide.copy(shot.direction).cross(new THREE.Vector3(0, 1, 0));
        if (_muzzleSide.lengthSq() < 1e-6) {
          _muzzleSide.copy(shot.direction).cross(new THREE.Vector3(1, 0, 0));
        }
        _muzzleSide.normalize();
        _muzzleAuxPosA.copy(shot.position).addScaledVector(_muzzleSide, 0.16).addScaledVector(shot.direction, 0.12);
        _muzzleAuxPosB.copy(shot.position).addScaledVector(_muzzleSide, -0.16).addScaledVector(shot.direction, 0.12);
        this.particles.emit('plasmaMuzzle', _muzzleAuxPosA, {
          color,
          direction: shot.direction,
          count: 4,
          scale: baseScale * 0.62,
        });
        this.particles.emit('plasmaMuzzle', _muzzleAuxPosB, {
          color,
          direction: shot.direction,
          count: 4,
          scale: baseScale * 0.62,
        });
      }
    }
  }

  _onPlasmaImpact(shot) {
    const hitObstacle = shot?.hitObstacle ?? null;
    const hitGlass = (hitObstacle?.name === 'shell-glass-column-collider')
      || hitObstacle?.userData?.isGlass === true;
    const impactDir = _impactReverseDir.copy(shot.direction).negate();
    const wallImpactColor = hitGlass ? 0xff748f : 0xff5a48;

    this.particles.emit('laserImpact', shot.endPoint, {
      count: shot.hitEntity || shot.hitCloud ? 3 : hitObstacle ? 5 : 3,
      scale: shot.hitEntity || shot.hitCloud ? 0.72 : hitObstacle ? 0.84 : 0.72,
      color: hitObstacle ? wallImpactColor : (shot.owner?.shotColor ?? shot.owner?.color ?? 0x88eeff),
      direction: impactDir,
    });

    // Red hit marker on entity hits
    if (shot.hitEntity || shot.hitCloud) {
      this.particles.emit('laserHitMark', shot.endPoint, {
        count: 4,
        scale: 0.9,
        color: 0xff7662,
      });
      this.particles.emit('bulletSpark', shot.endPoint, {
        count: 8,
        scale: 1.05,
        direction: impactDir,
      });
      this.particles.emit('bulletDust', shot.endPoint, {
        count: 6,
        scale: 1.0,
      });
      this._emitQueuedImpactTrace(shot.endPoint, {
        burstCount: 3,
        count: 3,
        scale: 1.35,
        color: 0xff8d7a,
      });
    } else if (hitObstacle) {
      this.particles.emit('laserHitMark', shot.endPoint, {
        count: hitGlass ? 8 : 7,
        scale: hitGlass ? 1.25 : 1.18,
        color: hitGlass ? 0xff869f : 0xff614d,
      });
      this.particles.emit('bulletSpark', shot.endPoint, {
        count: hitGlass ? 11 : 8,
        scale: hitGlass ? 1.3 : 1.12,
        color: hitGlass ? 0xffa6bd : 0xff8d70,
        direction: impactDir,
      });
      this.particles.emit(hitGlass ? 'glassPing' : 'bulletDust', shot.endPoint, {
        count: hitGlass ? 12 : 10,
        scale: hitGlass ? 1.22 : 1.15,
        color: hitGlass ? 0xff91af : 0xff7560,
      });
      {
        const _ringBase = hitGlass ? 0.11 : 0.07;
        const _ringDist = this.player ? shot.endPoint.distanceTo(this.player.position) : 0;
        this._glassImpactSoundAt ??= 0;
        const _now = performance.now();
        const _glassCooldownMs = hitGlass ? 90 : 120;
        if (_now - this._glassImpactSoundAt >= _glassCooldownMs) {
          this._glassImpactSoundAt = _now;
          this.audio.playAtDistance('glassRing', _ringBase, _ringDist, 58);
        }
      }
      this._emitQueuedImpactTrace(shot.endPoint, {
        burstCount: hitGlass ? 4 : 3,
        count: hitGlass ? 4 : 3,
        scale: hitGlass ? 1.45 : 1.38,
        color: hitGlass ? 0xff7f9e : 0xff5e4b,
      });
    }

    const results = this.combat.processLaserHit(shot, this.allFairies, this.cloud);
    if (results.hitCloud || results.hits.length > 0) {
      const d = this.player ? shot.endPoint.distanceTo(this.player.position) : 0;
      const playerWasHit = results.hits.some((hit) => hit.entity === this.player);
      if (playerWasHit) {
        // Taking a hit is a lower, heavier thump than the ping for landing one on an enemy.
        this.audio.play('damage', 0.6);
      } else if (shot.owner === this.player) {
        this.audio.playAtDistance('hit', 0.48, d, 55);
      } else {
        this.audio.playAtDistance('hit', 0.48, d);
      }
      const playerInvolved = shot.owner === this.player || playerWasHit;
      if (playerInvolved) {
        this.juice.addScreenShake(0.12);
      }
    }

    for (const hit of results.hits) {
      this._registerKnockbackTrail(hit.entity, shot.endPoint);
      if (hit.entity === this.player) {
        const sourcePos = shot.owner?.position
          ?? _hitSourceFallback.copy(shot.endPoint).addScaledVector(shot.direction, -2.2);
        const flashDirection = this._getDamageFlashDirection(sourcePos);
        this.juice.onPlayerHit(hit.damage);
        this.screenEffects.triggerDamage(clamp(hit.damage / 18, 0.35, 1), flashDirection);
        this.renderer?.triggerChromaticPulse?.(clamp(hit.damage / 24, 0.3, 1));
      }
      // Scoring: player hits bot
      if (shot.owner === this.player && hit.entity.type === 'bot') {
        this._applyPlayerHitScore(hit.entity, hit.entity.position);
        // Remember who pushed it: a cloud capture soon after counts as the player's scoop.
        if (!this._isPlayerTeam(hit.entity)) hit.entity.lastPlayerHitAt = performance.now();
      }
      this._awardObjectiveHitBonus(hit.entity, shot.owner);
      this._playLowHealthPain(hit.entity, hit.damage);
    }



    for (const kill of results.kills) {
      this._onKill(kill.killer, kill.victim);
    }

    for (const hit of results.hits) {
      this._forceCloudCaptureAfterHit(hit.entity);
    }
  }

  _emitQueuedImpactTrace(point, options = {}) {
    if (!point || !this.particles) return;
    const basePoint = point.clone ? point.clone() : point;
    const burstCount = Math.max(1, Math.round(options.burstCount ?? 3));
    const count = Math.max(1, Math.round(options.count ?? 3));
    const scale = Math.max(0.2, Number.isFinite(options.scale) ? options.scale : 1);
    const color = options.color;
    // Pre-compute radial offsets so each burst lands at a visibly distinct position.
    // Burst 0 stays at impact center; burst i >= 1 is i * 0.11 units away at a spread angle.
    const angleStep = (Math.PI * 2) / Math.max(1, burstCount - 1);
    const angleBase = Math.random() * Math.PI * 2;
    for (let i = 0; i < burstCount; i++) {
      const radius = i * 0.11;
      const angle = angleBase + i * angleStep;
      const offsetX = Math.cos(angle) * radius;
      const offsetZ = Math.sin(angle) * radius;
      const delayMs = i * 28;
      setTimeout(() => {
        if (!this.particles) return;
        const burstPoint = { x: basePoint.x + offsetX, y: basePoint.y + (Math.random() - 0.5) * 0.04, z: basePoint.z + offsetZ };
        this.particles.emit('bulletHitTrace', burstPoint, {
          count,
          scale: Math.max(0.2, scale * (1 - i * 0.08)),
          color,
          spread: 0.06 + i * 0.015,
          upward: 0.02 + i * 0.006,
        });
      }, delayMs);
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
    this.particles.emit('explosion', pos, rocket.owner !== this.player ? { count: 20, scale: 1.15 } : { count: 16, scale: 0.96 });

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
      this._registerKnockbackTrail(hit.entity, pos);
      isBigHit = true;
      this.audio.play(hit.entity === this.player ? 'damage' : 'hit', 0.6);
      if (rocket.owner === this.player && hit.entity.type === 'bot') {
        this._applyPlayerHitScore(hit.entity, hit.entity.position);
      }
      if (hit.entity === this.player) {
        const flashDirection = this._getDamageFlashDirection(pos);
        this.juice.onPlayerHit(hit.damage);
        this.screenEffects.triggerDamage(clamp(hit.damage / 24, 0.35, 1), flashDirection);
        this.renderer?.triggerChromaticPulse?.(clamp(hit.damage / 28, 0.35, 1));
      }
      this._awardObjectiveHitBonus(hit.entity, rocket.owner);
      this._playLowHealthPain(hit.entity, hit.damage);
    }
    for (const hit of results.splashHits) {
      this._registerKnockbackTrail(hit.entity, pos);
      if (rocket.owner === this.player && hit.entity.type === 'bot') {
        this._applyPlayerHitScore(hit.entity, hit.entity.position);
      }
      if (hit.entity === this.player) {
        const flashDirection = this._getDamageFlashDirection(pos);
        this.juice.onPlayerHit(hit.damage);
        this.screenEffects.triggerDamage(clamp(hit.damage / 24, 0.3, 0.8), flashDirection);
        this.renderer?.triggerChromaticPulse?.(clamp(hit.damage / 30, 0.25, 0.85));
      }
      this._awardObjectiveHitBonus(hit.entity, rocket.owner);
      this._playLowHealthPain(hit.entity, hit.damage);
    }
    if (results.selfDamage > 0 && rocket.owner === this.player) {
      this.screenEffects.triggerDamage(clamp(results.selfDamage / 24, 0.35, 0.9));
      this.renderer?.triggerChromaticPulse?.(clamp(results.selfDamage / 28, 0.3, 0.9));
    }

    // kills
    for (const kill of results.kills) {
      this._onKill(kill.killer, kill.victim);
    }

    const cloudCaptureCandidates = new Set();
    for (const hit of results.directHits) {
      if (hit?.entity) cloudCaptureCandidates.add(hit.entity);
    }
    for (const hit of results.splashHits) {
      if (hit?.entity) cloudCaptureCandidates.add(hit.entity);
    }
    for (const entity of cloudCaptureCandidates) {
      this._forceCloudCaptureAfterHit(entity);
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

    // schedule respawn
    this._onFairyDeath(victim, killer);

    // difficulty scaling: after player gets kills, upgrade bot difficulty
    if (killer === this.player) {
      this._scaleBotDifficulty();
    }
  }

  _dealDamage(entity, amount, shooter) {
    if (entity.isDead) return;
    const actual = entity.takeDamage(amount, shooter);
    
    // Play hit sound
    if (shooter === this.player) {
      this.audio.play('hit', 0.48);
      if (entity.type === 'bot') this._applyPlayerHitScore(entity, entity.position);
    } else {
      const d = (this.player && shooter) ? shooter.position.distanceTo(this.player.position) : 0;
      this.audio.playAtDistance('hit', 0.48, d);
    }
    this.juice.addScreenShake(0.18);
    if (entity === this.player) this.juice.onPlayerHit(actual);
    this._playLowHealthPain(entity, actual);
    
    if (entity.isDead) {
      if (shooter && shooter.type !== 'bot') {
        const killMsg = entity === this.player ? 'You were eliminated!' : 
          `${shooter.name || 'Player'} eliminated ${entity.name || 'Bot'}`;
        this.hud.showKillFeed(shooter.name || 'Player', entity.name || 'Bot');
      }
      this._onFairyDeath(entity, shooter);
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

    if (fairy === this.player) {
      this.weapon?.cleanup?.(this.renderer?.scene);
      this.renderer?.startDeathBeat?.(fairy.position, killer?.position ?? null, 0.45);
      this.respawnFlow?.beginDeathBeat?.({
        kind: killer ? 'pushed' : 'caught',
        duration: 0.45,
        position: fairy.position,
        sourcePosition: killer?.position ?? null,
      });
      return;
    }

    this._respawnTimers.set(fairy.id, {
      entity: fairy,
      time: performance.now() + 1200,
    });
  }

  _doRespawn(entity, options = {}) {
    const { spawnFx = true } = options;
    const isPlayer = entity === this.player;
    // Only the player avoids the cloud when spawning; bots keep the plain selection.
    const spawnOptions = isPlayer ? this._getPlayerSpawnOptions() : undefined;
    const spawnPos = this.arena.spawnSystem.selectSpawn(
      this.allFairies.filter(f => f !== entity),
      this.combat.recentExplosions,
      this.arena,
      spawnOptions,
    );
    entity.isObjective = false;
    entity.respawn(spawnPos);
    this._countedCloudCaptureBotIds?.delete?.(entity.id);
    entity.setSpeedMultiplier?.(entity.type === 'bot'
      ? this._getBotFlightSpeed()
      : this._getEffectiveFlightSpeed(this.runtimeTuning?.playerFlightSpeed ?? 1));
    if (isPlayer) this._applyPlayerSpawnState(spawnPos, spawnOptions);
    if (entity.type === 'bot' && entity.reassignName) entity.reassignName();
    if (spawnFx) this.particles.emit('spawnShimmer', entity.position, { count: 10 });
    if (entity === this.player) {
      this.renderer.setCameraMode('follow');
      this.renderer.startFlyIn(1.2);
      this._setPointerUnlockGrace(1600);
    }
  }

  _didPlayerWinRound() {
    return true;
  }

  /**
   * The cloud touched the player. With lives left that costs one life: a short death beat,
   * then an automatic respawn through the safe-spawn path (see _updateLifeLossRespawn). The
   * round keeps running, bots stay, the score stays, and it is neither a team capture nor a
   * lost round. The last life loses the round: loss screen, then the same round again.
   */
  _onPlayerCaughtByCloud() {
    const player = this.player;
    if (!player || player.isDead) return;
    // The spawn shield protects from the forced capture after a hit too (the cloud itself
    // already skips shielded fairies).
    if (player.isInvulnerable === true) return;

    this.cloud?.setFaceCalm?.(3.6);
    player.onDeath();
    this.weapon?.cleanup?.(this.renderer?.scene);
    emitFairyDeathEffects(this.particles, player);
    this.particles.emit('deathCloud', player.position, {
      count: 18,
      color: player.color,
      scale: 1.25,
    });
    this.audio.play('capture', 0.9);
    this.audio.play('explosion', 0.28);
    this.juice.addScreenShake(0.5);
    if (player.mesh) player.mesh.visible = false;

    // The round is already decided (e.g. the enemy team was cleared this frame): only the
    // death beat, no life lost and no second overlay.
    if (this._roundResetPending) {
      this._playPlayerDeathBeat();
      return;
    }

    const { livesLeft, roundLost } = this._getLives().loseLife();
    this.analytics?.trackOnce?.('first_death');
    this.analytics?.track?.('life_lost', { round: this._getRoundNumber(), livesLeft });
    this._syncLivesHud();
    this.hud?.pulseLives?.();

    if (!roundLost) {
      this._playPlayerDeathBeat({ message: formatLifeLostMessage(livesLeft) });
      return;
    }

    this._noteRoundOutcome(false); // mercy rule: a lost round, not a lost life
    this._registerTeamCloudCapture(0); // out of lives: the player leaves the ALLIES count
    this._updateTeamObjectivesUI();
    this._recordRoundClear(this._getRoundIndex()); // attempt counter of this round
    this._persistRoundProgress();
    this._playPlayerDeathBeat();
    this._scheduleRoundLoss('cloud');
  }

  _playPlayerDeathBeat({ message = null } = {}) {
    const sourcePosition = this.cloud?.position ?? null;
    this.renderer?.startDeathBeat?.(this.player.position, sourcePosition, PLAYER_DEATH_BEAT_SEC);
    this.respawnFlow?.beginDeathBeat?.({
      kind: 'caught',
      duration: PLAYER_DEATH_BEAT_SEC,
      position: this.player.position,
      sourcePosition,
      message,
    });
  }

  /**
   * Runs the respawn delay after a lost life on game time: nothing advances while the game
   * is paused (or in free spectator), so the player never comes back under the menu.
   */
  _updateLifeLossRespawn(dt, celebrationActive = false) {
    const lives = this._lives;
    if (!lives?.isRespawnPending?.()) return false;
    if (this._roundResetPending || celebrationActive) {
      // The round ended meanwhile; the next round start brings the player back.
      lives.cancelRespawn();
      return false;
    }
    if (this.startFlow?.isGameplayActive?.() !== true || this._freeSpectatorState?.active) return false;
    if (!lives.update(dt)) return false;
    this._respawnPlayerAfterLifeLoss();
    return true;
  }

  _respawnPlayerAfterLifeLoss() {
    if (!this.player) return;
    this.respawnFlow?.reset?.();
    // Safe spawn away from the cloud, the long spawn shield, level flight, camera fly-in.
    this._doRespawn(this.player);
  }

  _resetCombatLoop(options = {}) {
    const {
      rebuildBots = false,
      toSpectator = false,
      resetScore = false,
      resetTeamSize = false,
      autoStartRound = false,
    } = options;
    if (this._roundResetTimer) {
      clearTimeout(this._roundResetTimer);
      this._roundResetTimer = null;
    }
    if (this._cycleMessageTimer) {
      clearTimeout(this._cycleMessageTimer);
      this._cycleMessageTimer = null;
    }
    this._stopFinalVictoryCelebration();
    this._roundResetPending = false;
    this._pendingResetCallback = null;
    this._roundResetClickOnly = false;
    this._roundResetAutoContinue = null;
    this._reviveOffer = null;
    this._boostOffer = null;
    this._adBreakToken = null; // a midgame request still open must not start a second reset
    this._adBreaks?.placements.noteRoundStarted(); // whatever comes next (retry, next round, title screen), the break is over
    // Every round start and retry: the boosts picked for this round (if any), full lives (one more
    // with Extra Life), fresh stats for the loss screen, a new reward.
    const boosts = this._beginRoundBoost({ playing: !toSpectator });
    this._getLives().reset({ bonusLives: getRoundBoostEffects(boosts).extraLives });
    this._meta?.beginRound();
    this._syncLivesHud();
    this._getRoundStats().reset();
    this._hideRoundOverlay();
    this.audio?.setMusicState?.('none', { fadeTime: 0.1 });
    this._activeMusicState = 'none';
    this.weapon?.cleanup?.(this.renderer?.scene);
    this._clearKnockbackTrails();
    if (this.combat?.recentExplosions) {
      this.combat.recentExplosions.length = 0;
    }
    this._respawnTimers?.clear?.();
    this._capturedBotCount = 0;
    this._tracerLastEmit = new Map();
    this._roundTimeRemainingSec = this._roundDurationSec;
    this._overtimeTriggered = false;
    this.cloud?.reset?.(this.bots);

    if (resetTeamSize) {
      this._resetRoundProgress();
    } else if (rebuildBots || toSpectator) {
      this._currentTeamSize = this._getCurrentTeamSize();
      this._persistRoundProgress();
    }

    this._startRoundDifficulty();

    if (resetScore) {
      this.scoring?.resetSession?.();
    } else {
      this.scoring?.resetRound?.(true);
    }
    this._resetCloudCatchSummary();
    this.startFlow?.setRoundIntro?.(this._getRoundNumber());
    if (autoStartRound) {
      this.startFlow?.beginHandoff?.({ duration: 0.52, queueShot: false });
    } else {
      this.startFlow?.resetToAttract?.();
    }
    this.respawnFlow?.reset?.();
    this._freeSpectatorState ??= { active: false, savedPlayerState: null };
    this._freeSpectatorState.active = false;
    this._freeSpectatorState.savedPlayerState = null;

    if (!Array.isArray(this.bots)) {
      this.renderer?.setCameraMode?.('spectator');
      this._hitStopTimer = 0;
      return;
    }

    if (rebuildBots) {
      // Queue bots for deferred creation instead of creating immediately
      const desiredCount = this._getDesiredBotCount();
      while (this.bots.length > desiredCount) {
        const bot = this.bots.pop();
        if (!bot) break;
        this._respawnTimers.delete(bot.id);
        this.renderer.remove(bot.mesh);
        const idx = this.allFairies.indexOf(bot);
        if (idx >= 0) this.allFairies.splice(idx, 1);
      }
      // Re-seat surviving bots so their teamId reflects the new round's distribution.
      // This must happen before queueing new bots so indices 0..existing-1 are correct.
      for (let _i = 0; _i < this.bots.length; _i++) {
        const _bot = this.bots[_i];
        this._respawnTimers.delete(_bot.id);
        _bot.teamId = this._getBotTeam(_i);
        _bot.setSpeedMultiplier?.(this._getBotFlightSpeed());
        const _sp = this.arena?.spawnSystem?.selectSpawn(
          this.allFairies.filter((f) => f !== _bot),
          [],
          this.arena,
        );
        if (_sp) _bot.respawn(_sp);
        if (_bot.reassignName) _bot.reassignName();
      }
      this._applyTeamColors();
      // Queue remaining bots for creation
      this._expectedBotCount = desiredCount;
      this._botCreationQueue = Array.from({ length: desiredCount - this.bots.length }, (_, i) => this.bots.length + i);
    } else if (this.bots.length !== this._getDesiredBotCount()) {
      this._rebuildBotRoster();
    } else {
      for (const bot of this.bots) {
        this._doRespawn(bot, { spawnFx: false });
      }
    }

    if (this.player) {
      this.player.isDead = true;
      this.player.gameState = 'inactive';
      this.player.velocity?.set?.(0, 0, 0);
      this.player.position?.set?.(0, -100, 0);
      if (this.player.mesh) this.player.mesh.visible = false;
    }

    if (toSpectator) {
      this.renderer?.setCameraMode?.('spectator');
      this.renderer?.resetCameraState?.({ mode: 'spectator', allEntities: this.allFairies });
      this._hitStopTimer = 0;
      return;
    }

    this.renderer?.setCameraMode?.('spectator');
    this.renderer?.resetCameraState?.({ mode: 'spectator', allEntities: this.allFairies });
    this._hitStopTimer = 0;
    this._setPointerUnlockGrace(1800);
  }

  /**
   * Shows a round overlay and resets the round afterwards: after `delayMs` (wall clock), on a
   * click / continue key (`requireClickToContinue`), or after `autoContinueSec` of game time
   * with a click / continue key skipping ahead (the loss screen).
   */
  _scheduleRoundReset(title, subtitle, delayMs = ROUND_RESET_DELAY_MS, resetOptions = {}, beforeReset = null, options = {}) {
    if (this._roundResetTimer) {
      clearTimeout(this._roundResetTimer);
    }
    this._roundResetClickOnly = false;
    this._roundResetAutoContinue = null;
    this._roundResetSkipAfter = 0;
    if (this._cycleMessageTimer) {
      clearTimeout(this._cycleMessageTimer);
      this._cycleMessageTimer = null;
    }
    this._roundResetPending = true;

    const runReset = () => {
      this._roundResetPending = false;
      this._pendingResetCallback = null;
      beforeReset?.();
      this._resetCombatLoop(resetOptions);
    };
    // The timer, the loss-screen countdown and every click / key skip end up here: between two
    // rounds a midgame ad may be requested first, the next round then waits for the request.
    const doReset = () => this._resetAfterAdBreak(runReset);

    // Store the reset callback so click-skip can invoke it immediately
    this._pendingResetCallback = doReset;

    if (options.showOverlay !== false) {
      const isRoundAdvance = resetOptions?.resetScore === false && resetOptions?.resetTeamSize === false;
      const overlayOptions = {
        ...(isRoundAdvance ? { disableBlur: true } : {}),
        ...(options.overlayOptions ?? {}),
      };
      const overlayAcceptsClick = overlayOptions.showClickHint !== false && overlayOptions.allowClickSkip !== false;
      const shouldReleasePointerLockForClick = options.releasePointerLockForClick === true;
      if (shouldReleasePointerLockForClick && (options.requireClickToContinue === true || overlayAcceptsClick)) {
        this._releasePointerLockForOverlayClick();
      }
      this._showRoundOverlay(title, subtitle, null, overlayOptions);
    }
    else this._hideRoundOverlay();

    const autoContinueSec = Number(options.autoContinueSec);
    if (Number.isFinite(autoContinueSec) && autoContinueSec > 0) {
      // Continue keys and clicks work as for click-only overlays; _update counts down.
      this._roundResetTimer = null;
      this._roundResetClickOnly = true;
      this._roundResetAutoContinue = {
        remainingSec: autoContinueSec,
        elapsedSec: 0,
        minShowSec: Math.min(autoContinueSec, LOSS_SCREEN_MIN_SHOW_SEC),
        label: null,
      };
      return;
    }

    if (options.requireClickToContinue === true) {
      this._roundResetTimer = null;
      this._roundResetClickOnly = true;
      return;
    }

    this._roundResetTimer = setTimeout(() => {
      this._roundResetTimer = null;
      this._roundResetClickOnly = false;
      doReset();
    }, delayMs);
  }

  _resetRound(options = {}) {
    this._resetCombatLoop(options);
  }

  /**
   * The break between two rounds is over and `runReset` would start the next one (after a win, or
   * the retry of a lost round). If the ad policy allows, a midgame ad is requested first and the
   * reset waits until the request settled, shown or not; the game is paused and muted for the ad
   * by _handleAdState. Without ads (or when no ad is allowed) `runReset` runs at once.
   * The timer path never stops for a pause, so the wait is held here and nothing else can restart
   * the round meanwhile (_resetCombatLoop drops the token if something else does).
   */
  _resetAfterAdBreak(runReset) {
    // An ad in the break (midgame, or a rewarded offer) took the captured mouse: the new round
    // then waits behind the PLAY prompt (_holdForControl).
    const startRound = () => {
      runReset();
      this._holdForControl();
    };
    const ads = this._getAdBreaks();
    if (!ads || this._adBreakToken) {
      startRound();
      return;
    }
    const token = {};
    this._adBreakToken = token;
    const deferred = ads.runMidgameBreak(() => {
      if (this._adBreakToken !== token) return; // the round was reset some other way meanwhile
      this._adBreakToken = null;
      startRound();
      this._lastTime = performance.now();
    });
    if (!deferred || this._adBreakToken !== token) return;
    // Callers clear the pending state before they call the reset: put it back, the round stays over.
    this._roundResetPending = true;
    this._roundResetClickOnly = false;
    this._roundResetAutoContinue = null;
    this._pendingResetCallback = null;
    this._showAdBreakNotice();
  }

  /**
   * The midgame ad is being requested (the auctions take a moment). The overlay must not keep
   * offers that can no longer be taken, and the ad must not come as a surprise: the boost offer is
   * settled (an unanswered pick gets the default boost) and the card shows the next round, the
   * boost and "Short ad break…", with nothing to click until the ad starts or the round does.
   */
  _showAdBreakNotice() {
    const offer = this._boostOffer;
    let note = '';
    if (offer) {
      this._settleUnansweredBoostOffer(offer);
      note = buildBoostGrantedNote(offer.picked, offer.round);
    }
    const win = this._adBreaks?.placements?.breakKind === 'win';
    const round = (this._getRoundNumber?.() ?? 1) + (win ? 1 : 0);
    this._overlayQueue.length = 0;
    this._showRoundOverlay(`ROUND ${round}`, stackOfferLines(note, buildAdBreakLine()), null, {
      tone: win ? 'win' : 'neutral',
      showClickHint: false,
      allowClickSkip: false,
      minShowMs: 0,
    });
  }

  /** `auto`: the loss-screen countdown ran out (no minimum display time then). */
  _completeRoundResetClickToContinue({ auto = false } = {}) {
    if (!this._roundResetClickOnly || !this._pendingResetCallback) return false;
    if (this.pauseMenu?.isPaused || this._photoPauseActive) return false;
    if (this._reviveOffer?.state === 'busy') return false; // no retry while the rewarded ad is being requested
    if (this._boostOffer?.state === 'busy') return false; // nor a skip while the boost's ad is
    // A click or key from the last moment of play must not skip the loss screen unread.
    const autoContinue = this._roundResetAutoContinue;
    if (!auto && autoContinue && autoContinue.elapsedSec < autoContinue.minShowSec) return false;
    if (!auto && performance.now() < (this._roundResetSkipAfter ?? 0)) return false;

    if (this._roundResetTimer) {
      clearTimeout(this._roundResetTimer);
      this._roundResetTimer = null;
    }

    const callback = this._pendingResetCallback;
    this._pendingResetCallback = null;
    this._roundResetPending = false;
    this._roundResetClickOnly = false;
    this._roundResetAutoContinue = null;
    this._overlayQueue.length = 0;
    this._hideRoundOverlay();
    callback();
    this._lastTime = performance.now();
    return true;
  }

  _consumeRoundResetClickToContinue() {
    if (!this._roundResetClickOnly || !this._pendingResetCallback) return false;
    if (!this.input?.wasClicked) return false;
    return this._completeRoundResetClickToContinue();
  }

  /**
   * Loss-screen countdown, on game time (_update does not run while paused). Refreshes the
   * "Next try in N" line and retries the round when it runs out. True when it did.
   */
  _tickRoundResetAutoContinue(dt) {
    const state = this._roundResetAutoContinue;
    if (!state) return false;
    if (!this._roundResetClickOnly || !this._pendingResetCallback) {
      this._roundResetAutoContinue = null;
      return false;
    }
    if (this._reviveOffer?.state === 'busy') return false; // the rewarded ad is being requested: the countdown waits
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    state.elapsedSec += step;
    state.remainingSec = Math.max(0, state.remainingSec - step);
    if (state.remainingSec > 0) {
      this._renderLossCountdown(state);
      return false;
    }
    return this._completeRoundResetClickToContinue({ auto: true });
  }

  _renderLossCountdown(state) {
    const label = formatLossCountdown(state.remainingSec, { touch: this.input?.isTouchDevice === true });
    if (label === state.label) return;
    const el = this._roundOverlay?.querySelector?.(`[data-role="${LOSS_COUNTDOWN_ROLE}"]`);
    if (!el) return; // overlay still queued: try again next frame
    el.textContent = label;
    state.label = label;
  }

  /**
   * Where the round-win coin pops up: the middle of the round overlay card's top edge, like a
   * medal pinned to it. The card is centred in the frame, so its laid-out height is enough (its
   * rect would still be mid pop-in). Null without a card on screen.
   */
  _getCoinAwardAnchor() {
    const card = this._roundOverlay?.querySelector?.('.fa-ov-card');
    const height = card?.offsetHeight;
    if (!(height > 0)) return null;
    const viewW = globalThis.innerWidth;
    const viewH = globalThis.innerHeight;
    if (!(viewW > 0) || !(viewH > 0)) return null;
    return { x: viewW * 0.5, y: Math.max(0, (viewH - height) * 0.5) };
  }

  // ── Overlay queue helpers ──────────────────────────────────────────────────

  /** Show a round overlay, queuing it if one is already displayed and within
   *  the minimum show window. Pass `skipQueue:true` to force-replace immediately. */
  _showRoundOverlay(title, subtitle, stats = null, overlayOptions = {}) {
    const now = performance.now();
    const elapsed = now - this._overlayShownAt;
    const currentlyVisible = this._roundOverlay
      && parseFloat(this._roundOverlay.style.opacity ?? '0') > 0.3;
    const minShowMs = Math.max(0, Math.round(overlayOptions?.minShowMs ?? this._overlayMinShowMs));

    // If an overlay is already showing and we're within the min-display window,
    // queue this one to appear after the current one has had enough time.
    if (currentlyVisible && elapsed < this._overlayCurrentMinShowMs) {
      this._overlayQueue.push({ title, subtitle, stats, overlayOptions: { ...overlayOptions, minShowMs } });
      return;
    }

    this._doShowRoundOverlay(title, subtitle, stats, { ...overlayOptions, minShowMs });
  }

  _doShowRoundOverlay(title, subtitle, stats = null, overlayOptions = {}) {
    this._overlayCurrentMinShowMs = Math.max(0, Math.round(overlayOptions?.minShowMs ?? this._overlayMinShowMs));

    if (!this._roundOverlay) {
      ensureInternalUiTheme();
      const overlay = document.createElement('div');
      // Layout and state only: the look comes from the theme classes (see buildRoundOverlay).
      overlay.style.cssText = [
        'position:fixed',
        'inset:0',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'z-index:9999',
        'pointer-events:none',
        'text-align:center',
        'opacity:0',
        'transition:opacity 180ms ease',
      ].join(';');
      document.body.appendChild(overlay);
      this._roundOverlay = overlay;
      // Rewarded-offer buttons inside the overlay (the overlay itself ignores the pointer).
      this._boundRoundOverlayClick ??= (e) => this._handleRoundOverlayClick(e);
      overlay.addEventListener('click', this._boundRoundOverlayClick);
    }

    // Remove previous click-skip handler
    this._removeOverlayClickSkip();

    const showClickHint = overlayOptions?.showClickHint !== false;
    const view = buildRoundOverlay({
      title,
      subtitle,
      stats,
      options: overlayOptions,
      touch: this.input?.isTouchDevice === true,
    });
    this._roundOverlay.className = view.className;
    this._roundOverlay.innerHTML = view.html;
    this._setRoundOverlaySuppressedForPause(this.pauseMenu?.isPaused === true);

    this._overlayShownAt = performance.now();

    requestAnimationFrame(() => {
      if (this._roundOverlay) this._roundOverlay.style.opacity = '1';
    });

    // Install click-skip after min display window
    if (overlayOptions?.allowClickSkip === false || !showClickHint) {
      this._removeOverlayClickSkip();
    } else {
      this._installOverlayClickSkip();
    }
  }

  /** Install a click handler on the overlay that triggers after _overlayMinShowMs.
   *  On click: immediately fire the pending round reset, then drain the queue. */
  _installOverlayClickSkip() {
    if (!this._roundOverlay) return;
    // Remove any previous handler first
    this._removeOverlayClickSkip();

    const minMs = this._overlayCurrentMinShowMs;
    const shownAt = this._overlayShownAt;

    const triggerSkip = () => {
      if (this._overlayClickHandlerBound == null) return;
      this._overlayClickHandlerBound = null;
      this._overlayGlobalPointerDownHandlerBound = null;
      this._roundOverlay.style.pointerEvents = 'none';
      // Fire the pending reset timer immediately
      if (this._roundResetTimer || this._roundResetClickOnly) {
        if (this._roundResetTimer) {
          clearTimeout(this._roundResetTimer);
          this._roundResetTimer = null;
        }
        this._roundResetPending = false;
        this._roundResetClickOnly = false;
        this._roundResetAutoContinue = null;
        if (this._pendingResetCallback) {
          const cb = this._pendingResetCallback;
          this._pendingResetCallback = null;
          cb();
        }
      }
      // Drain queue
      this._drainOverlayQueue();
    };

    const handler = () => {
      const age = performance.now() - shownAt;
      if (age < minMs) {
        // User clicked early: keep minimum display duration, then continue automatically.
        const remaining = minMs - age;
        setTimeout(() => {
          if (this._overlayClickHandlerBound === handler) {
            triggerSkip();
          }
        }, remaining + 20);
        return;
      }
      triggerSkip();
    };

    this._overlayClickHandlerBound = handler;
    this._overlayGlobalPointerDownHandlerBound = handler;
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pointerdown', handler, { once: true, capture: true });
    }
    // Make clickable after a tiny delay (allow any pending click from gameplay to pass)
    setTimeout(() => {
      if (this._roundOverlay && this._overlayClickHandlerBound === handler) {
        this._roundOverlay.style.pointerEvents = 'auto';
        this._roundOverlay.addEventListener('click', handler, { once: true });
      }
    }, minMs);
  }

  _removeOverlayClickSkip() {
    if (this._overlayClickHandlerBound && this._roundOverlay) {
      this._roundOverlay.removeEventListener('click', this._overlayClickHandlerBound);
    }
    if (this._overlayGlobalPointerDownHandlerBound && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pointerdown', this._overlayGlobalPointerDownHandlerBound, true);
    }
    this._overlayClickHandlerBound = null;
    this._overlayGlobalPointerDownHandlerBound = null;
    if (this._roundOverlay) this._roundOverlay.style.pointerEvents = 'none';
  }

  _drainOverlayQueue() {
    if (this._overlayQueue.length === 0) return;
    const next = this._overlayQueue.shift();
    // Small gap between messages
    setTimeout(() => {
      this._doShowRoundOverlay(next.title, next.subtitle, next.stats, next.overlayOptions ?? {});
      next.onShown?.();
    }, 160);
  }

  _hideRoundOverlay() {
    if (!this._roundOverlay) return;
    this._removeOverlayClickSkip();
    this._overlayQueue.length = 0;
    this._overlayPointerEventsBeforePause = null;
    this._roundOverlay.style.visibility = 'visible';
    this._roundOverlay.style.opacity = '0';
    // A faded-out offer button would still catch clicks (it takes the pointer on its own).
    this._setRewardedOfferSlot('');
  }

  _setRoundOverlaySuppressedForPause(active = false) {
    if (!this._roundOverlay) return;
    if (active) {
      if (this._overlayPointerEventsBeforePause == null) {
        this._overlayPointerEventsBeforePause = this._roundOverlay.style.pointerEvents ?? '';
      }
      this._roundOverlay.style.pointerEvents = 'none';
      this._roundOverlay.style.visibility = 'hidden';
      return;
    }

    if (this._overlayPointerEventsBeforePause != null) {
      this._roundOverlay.style.pointerEvents = this._overlayPointerEventsBeforePause;
      this._overlayPointerEventsBeforePause = null;
    }
    this._roundOverlay.style.visibility = 'visible';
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
