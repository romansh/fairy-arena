// === PHYSICS ===
export const GRAVITY = -4;
export const THRUST_FORCE = 12;
export const AIR_RESISTANCE = 0.04;
export const MAX_SPEED = 20;
export const STALL_SPEED = 2;
export const MOMENTUM_DECAY = 0.95;
export const FORWARD_SPEED = 6;
export const BOUNCE_FACTOR = 0.4;

// === COMBAT ===
export const MAX_HEALTH = 100;
export const ROCKET_SPEED = 14;
export const ROCKET_DIRECT_DAMAGE = 35;
export const ROCKET_SPLASH_DAMAGE_MIN = 10;
export const ROCKET_SPLASH_RADIUS = 3.6;
export const SELF_DAMAGE_MIN = 5;
export const SELF_DAMAGE_MAX = 15;
export const RECOIL_FORCE_MULTIPLIER = 1.35;
export const ROCKET_LIFETIME = 2.4;
export const ROCKET_BOUNCE_RESTITUTION = 0.62;
export const ROCKET_SURFACE_FRICTION = 0.68;
export const ROCKET_BOUNCE_GRACE = 0.06;
export const ROCKET_MAX_BOUNCES = 6;
export const LASER_RANGE = 48;
export const LASER_DAMAGE = 9;
export const LASER_CLOUD_DAMAGE = 5;
export const LASER_PUSH_FORCE = 26;
export const LASER_SIDE_FORCE = 10;
export const LASER_BEAM_TIME = 0.09;
export const LASER_PROJECTILE_SPEED = 52;
export const LASER_PROJECTILE_LIFE = 0.42;

// === CORE GAMEPLAY (SWARM MECHANIC) ===
export const SWARM_WIN_SCORE = 10;
export const SWARM_TETHER_RADIUS = 3.5;
export const DROPOFF_RADIUS = 5.0; // Base/flower dropoff area
// Player auto-fire: a burst starts by itself while an enemy is inside the camera frame.
export const AUTO_FIRE_RANGE = 46; // just inside LASER_RANGE so the aimed shot always reaches
export const AUTO_FIRE_FRAME_MARGIN = 0.92; // share of the half-screen that counts as "in frame"
export const AUTO_FIRE_BURST_COOLDOWN = 420; // ms between burst starts while auto-fire is on
export const AUTO_FIRE_SCAN_INTERVAL = 80; // ms between target searches

// === MOMENTUM WEAPON === // Momentum is now mostly for boost and defense
export const MOMENTUM_FIRE_THRESHOLD = 5; // Reduced since it's just cooldown now
export const MOMENTUM_CHARGE_RATE = 1.0;
export const MOMENTUM_COOLDOWN = 180; // short hitscan cadence without frame-by-frame spam

// === NECTAR ===
export const NECTAR_HEAL_RATE = 10;
export const NECTAR_HEAL_BONUS = 15;
export const NECTAR_HEAL_PENALTY = 5;
export const NECTAR_MAX_RESERVE = 50;
export const NECTAR_RECHARGE_TIME = 30000;
export const LANDING_SPEED_THRESHOLD = 5;
export const NECTAR_HEAL_RADIUS = 3.5;

// === HAZARDS ===
export const WATER_DAMAGE_PER_SEC = 5;
export const DEW_DAMAGE_PER_SEC = 3;

// === SPAWN ===
export const SPAWN_PROTECTION_DURATION = 1500;
// The player gets a longer shield than bots so a newcomer can orient before the cloud matters.
export const PLAYER_SPAWN_PROTECTION_DURATION = 4000;
// Preferred minimum distance (units) between a player spawn point and the cloud head/tail.
export const PLAYER_SAFE_SPAWN_DISTANCE = 18;
export const RESPAWN_DELAY = 2000;
export const SPAWN_POINTS_COUNT = 8;

// === LIVES ===
// A cloud touch costs the player one life; the round is lost only with the last one.
export const PLAYER_LIVES_PER_ROUND = 3;
export const PLAYER_RESPAWN_DELAY_SEC = 1.0; // game time from the touch to the automatic respawn
export const PLAYER_DEATH_BEAT_SEC = 0.5; // camera beat on the spot where the cloud caught the player
export const LOSS_SCREEN_AUTO_CONTINUE_SEC = 2.5; // the loss screen retries the round by itself after this
export const LOSS_SCREEN_MIN_SHOW_SEC = 0.7; // a click / Enter / Space skips the loss screen only after this

// === BOTS ===
export const BOT_COUNT = 28;
export const BOT_EASY_REACTION = 800;
export const BOT_MEDIUM_REACTION = 400;
export const BOT_HARD_REACTION = 200;
export const BOT_DIFFICULTY_KILLS_MEDIUM = 2;
export const BOT_DIFFICULTY_KILLS_HARD = 5;

// === INTRO FLOW ===
export const SPECTATOR_DURATION = 3000;
export const ASSISTED_PHASE_1_DURATION = 2000;
export const ASSISTED_PHASE_2_DURATION = 5000;
export const AIM_ASSIST_FADE_DURATION = 5000;

// === VISUAL / JUICE ===
export const MAX_PARTICLES = 700;
export const SCREEN_SHAKE_DECAY = 0.9;
export const CHAOS_ESCALATION_RATE = 0.15;
export const CHAOS_DECAY_RATE = 0.008;
export const BLOOM_INTENSITY_BASE = 0.3;
export const BLOOM_INTENSITY_CHAOS = 1.5;

// === ARENA ===
export const ARENA_RADIUS = 31.25;
export const ARENA_HEIGHT = 25;
export const FLOWER_COUNT = 8;
export const WATER_PUDDLE_COUNT = 4;
export const DEW_DROP_COUNT = 15;
export const DOME_SEGMENTS = 3;

// === PERFORMANCE ===
export const PHYSICS_STEP = 1 / 60;
export const TARGET_FPS = 60;

// === ENTITY SIZES ===
export const FAIRY_RADIUS = 0.42;
export const FAIRY_CLOUD_CAPTURE_RADIUS = 0.68;
export const FAIRY_AIM_COLLISION_RADIUS = Math.max(FAIRY_CLOUD_CAPTURE_RADIUS, FAIRY_RADIUS * 2.35);
export const ARENA_GROUND_Y = 0.02;
export const FAIRY_VISUAL_GROUND_OFFSET = 0.28;
export const FAIRY_FLOOR_HEIGHT = 0.64;
export const HIT_EFFECT_RADIUS = FAIRY_RADIUS * 5;
export const ROCKET_RADIUS = 0.12;
export const FLOWER_HEAL_HEIGHT = 1.5;

// === COLORS (Team Palette Refresh) ===
export const COLOR_PLAYER = 0x00ffff; // Team 0 color
export const COLOR_BOTS = [
  0xff00ff, 0x00ffaa, 0xffaa00, 0xaa00ff, 0xff3344,
  0x44bbff, 0xff8844, 0x88ff44, 0xff44aa, 0x44ffdd,
];
export const COLOR_ROCKET = 0xff6600;
export const COLOR_EXPLOSION = 0xffd3a8;
export const COLOR_NECTAR = 0xffff00;
export const COLOR_WATER = 0x1100aa;
export const COLOR_DAMAGE_SELF = '#ff8844';
export const COLOR_DAMAGE_SPLASH = '#ffaa00';
export const COLOR_DAMAGE_DIRECT = '#ffffff';
export const COLOR_HEAL = '#00ffff';
// (COLOR_HEAL is also referenced by HUD.js)
export const DEFAULT_TEAM_COLORS = [
  0x00ffff,
  0xff6600,
];
export const TEAM_COLORS = [
  ...DEFAULT_TEAM_COLORS,
  0x88ccff,
  0xff8844,
  0xffa84c,
  0x5ef0ff,
  0xffc65e,
];

// === TEAM BALANCE (allies assist, the player carries the round) ===
export const PLAYER_KNOCKBACK_MAX_TIME = 0.6; // s, cap on the player's loss of control after a push (bots keep 1.45-1.9 s)
export const ALLY_BOT_PUSH_FACTOR = 0.5; // share of the normal push strength that allied bots (team 0) apply
export const ALLY_BOT_FIRE_RATE_FACTOR = 0.6; // share of the normal fire rate of allied bots (about 40% fewer bursts)
export const PLAYER_SCOOP_CREDIT_WINDOW_MS = 6000; // a cloud capture this soon after a player hit counts as the player's scoop
export const PLAYER_SCOOP_BONUS = 10; // objective score for an enemy the player pushed into the cloud
