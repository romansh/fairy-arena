import * as THREE from 'three';
import { Fairy } from './Fairy.js';
import {
  BOT_EASY_REACTION, BOT_MEDIUM_REACTION, BOT_HARD_REACTION,
  BOT_DIFFICULTY_KILLS_MEDIUM, BOT_DIFFICULTY_KILLS_HARD,
  THRUST_FORCE, STALL_SPEED, ALLY_BOT_FIRE_RATE_FACTOR,
  PLAYER_AIM_MAX_CROSSING_RATE, PLAYER_AIM_SETTLE_SEC, PLAYER_AIM_UNSETTLE_RATE, PLAYER_INCOMING_BURST_GAP_MS,
} from '../constants.js';
import { randRange, dist } from '../utils/math.js';

const _tmpDir = new THREE.Vector3();
const _separationDir = new THREE.Vector3();
const _spatialCandidates = []; // reusable buffer for grid queries
const _desiredAttackPoint = new THREE.Vector3();
const _defaultAimDirection = new THREE.Vector3(0, -0.2, -1).normalize();
const _botAimDirection = new THREE.Vector3();
const _botTargetVelocity = new THREE.Vector3();
const _botAimPoint = new THREE.Vector3();
const _tmpAltBounds = { minY: 1.9, maxY: 16.8 };
const _playerLine = new THREE.Vector3();
// When the next enemy burst at the player may start: one clock for all bots (see PLAYER_INCOMING_BURST_GAP_MS).
const _playerPressure = { nextBurstAt: 0 };
const PLAYER_BURST_GAP_MAX_MS = Math.max(...Object.values(PLAYER_INCOMING_BURST_GAP_MS));

/** Opens the shared pause between enemy bursts at the player (a new round, tests). */
export function resetPlayerPressure() {
  _playerPressure.nextBurstAt = 0;
}
const ALTITUDE_LANES = [-4.2, -2.1, 0, 2.4, 4.6];
const BOT_PERSONALITY_PROFILES = Object.freeze([
  { name: 'aggressive', weight: 0.3, accuracyTier: 'hard', safeCloudDistance: 4.8, fireCooldownMul: 0.9 },
  { name: 'defensive', weight: 0.3, accuracyTier: 'medium', safeCloudDistance: 6.2, fireCooldownMul: 1.05 },
  { name: 'reckless', weight: 0.2, accuracyTier: 'easy', safeCloudDistance: 4.2, fireCooldownMul: 0.82 },
  { name: 'support', weight: 0.2, accuracyTier: 'medium', safeCloudDistance: 5.8, fireCooldownMul: 0.96 },
]);

function pickBotPersonality() {
  const roll = Math.random();
  let cumulative = 0;
  for (const profile of BOT_PERSONALITY_PROFILES) {
    cumulative += profile.weight;
    if (roll <= cumulative) return profile;
  }
  return BOT_PERSONALITY_PROFILES[0];
}

function getCloudDangerNodes(cloud, frame = -1) {
  if (!cloud) return [];
  if (typeof cloud.getDangerNodes === 'function') return cloud.getDangerNodes(frame);
  const nodes = [];
  if (cloud.position) {
    nodes.push({ position: cloud.position, radius: cloud.radius ?? 1.8, isHead: true });
  }
  for (const node of cloud.tail ?? []) {
    nodes.push({ position: node.segmentPosition ?? node.position, radius: node.radius ?? cloud.segmentRadius ?? 1.2, isHead: false });
  }
  return nodes.filter((node) => node.position);
}

function getNearestCloudThreat(position, cloud, frame = -1) {
  // The cloud as drawn (and as it catches): the distance to its puffs, not to a round zone.
  if (typeof cloud?.getNearestSurface === 'function') {
    const surface = cloud.getNearestSurface(position, frame);
    return surface.node ? { gap: surface.gap, node: surface.node } : null;
  }
  let bestGap = Infinity;
  let bestNode = null;
  for (const node of getCloudDangerNodes(cloud, frame)) {
    const radius = Math.max(0.5, node.radius ?? 1);
    const gap = position.distanceTo(node.position) - radius;
    if (gap < bestGap) {
      bestGap = gap;
      bestNode = node;
    }
  }
  return bestNode ? { gap: bestGap, node: bestNode } : null;
}

function isAttackableTarget(bot, entity) {
  return !!entity
    && entity !== bot
    && !entity.isDead
    && entity.type !== 'rocket'
    && entity.gameState === 'active';
}

function inferTeamId(entity) {
  if (Number.isFinite(entity?.teamId)) return entity.teamId;
  if (entity?.type === 'player') return 0;
  return null;
}

function isEnemyTarget(bot, entity) {
  if (!isAttackableTarget(bot, entity)) return false;
  const botTeam = inferTeamId(bot);
  const targetTeam = inferTeamId(entity);
  if (botTeam == null || targetTeam == null) return true;
  return botTeam !== targetTeam;
}

function isSupportableTarget(bot, entity) {
  if (!isAttackableTarget(bot, entity)) return false;
  if (entity.type !== 'bot' && entity.type !== 'player' && entity.type !== 'fairy') return false;
  const botTeam = inferTeamId(bot);
  const targetTeam = inferTeamId(entity);
  if (botTeam == null || targetTeam == null) return false;
  return botTeam === targetTeam;
}

const BOT_NAMES = [
  'Luna', 'Zephyr', 'Petal', 'Ivy', 'Bramble', 'Fern', 'Clover', 'Thistle',
  'Moth', 'Dusk', 'Briar', 'Sorrel', 'Aster', 'Maple', 'Willow', 'Sage',
  'Foxglove', 'Wren', 'Juniper', 'Ember', 'Alder', 'Rue', 'Tansy', 'Lark',
  'Dewdrop', 'Hazel', 'Marigold', 'Snapdragon', 'Bluebell', 'Thorn',
];
const _usedNames = new Set();

function pickBotName() {
  const available = BOT_NAMES.filter(n => !_usedNames.has(n));
  const name = available.length > 0
    ? available[Math.floor(Math.random() * available.length)]
    : BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];
  _usedNames.add(name);
  return name;
}

export class Bot extends Fairy {
  constructor(color, difficulty = 'easy') {
    super(color);
    this.type = 'bot';
    this.name = pickBotName();
    this.difficulty = difficulty;
    this.personality = pickBotPersonality();
    this.accuracyTier = this.personality.accuracyTier;
    this.aiState = 'roam';
    this.targetEntity = null;
    this.reactionTimer = 0;
    this.nextDecisionTime = 0;
    this._roamTarget = new THREE.Vector3(randRange(-18, 18), randRange(2, 16), randRange(-18, 18));
    this._thrustCooldown = 0;
    this._mistakeChance = difficulty === 'easy' ? 0.2 : difficulty === 'medium' ? 0.11 : 0.06;
    this._botFireCooldown = (difficulty === 'hard' ? 2000 : difficulty === 'medium' ? 2800 : 3500) * this.personality.fireCooldownMul;
    this._engageRange = difficulty === 'hard' ? 13.5 : difficulty === 'medium' ? 12 : 10.5;
    this._supportRange = this._engageRange + 1.4;
    this._speedMultiplier = 1;
    this._altitudeBias = ALTITUDE_LANES[this.id % ALTITUDE_LANES.length] + randRange(-0.45, 0.45);
    this._preferredAltitude = THREE.MathUtils.clamp(8.4 + this._altitudeBias, 2.4, 16.4);
    this._aimError = new THREE.Vector3();
    this._aimProfileTimer = 0;
    this._aimTargetId = null;
    this._strafeSign = Math.random() < 0.5 ? -1 : 1;
    this._verticalDirection = Math.random() < 0.5 ? -1 : 1;
    this._altitudePhase = Math.random() * Math.PI * 2;
    this._nextAltitudeRetargetAt = 0;
    this._supportThreatGap = Infinity;
    this._playerAimSettle = 0; // seconds of steady line on the player (see _updatePlayerAim)
    this._supportCloudPosition = null;
    this._lastGameState = null;
    this._contextAggression = 1;
    this._refreshAimProfile(true);
  }

  setSpeedMultiplier(multiplier = 1) {
    this._speedMultiplier = Number.isFinite(multiplier) ? multiplier : 1;
  }

  _scaledThrust(scale = 1) {
    return THRUST_FORCE * this._speedMultiplier * scale;
  }

  get reactionTime() {
    switch (this.difficulty) {
      case 'hard': return BOT_HARD_REACTION;
      case 'medium': return BOT_MEDIUM_REACTION;
      default: return BOT_EASY_REACTION;
    }
  }

  updateAI(dt, gameState) {
    if (this.isDead || this.gameState !== 'active') return;
    this._lastGameState = gameState ?? null;
    this._cloudFrame = gameState?.cloudFrame ?? -1;
    this.reactionTimer -= dt * 1000;
    this._thrustCooldown -= dt * 1000;
    this._aimProfileTimer -= dt * 1000;
    this._updatePlayerAim(dt);

    const now = performance.now();
    if (now < this.nextDecisionTime) {
      this._executeCurrentState(dt, gameState);
      return;
    }

    this.nextDecisionTime = now + this.reactionTime + randRange(-50, 50);
    this._decide(gameState);
    this._executeCurrentState(dt, gameState);
  }

  respawn(pos) {
    super.respawn(pos);
    this.aiState = 'roam';
    this.targetEntity = null;
    this.nextDecisionTime = 0;
    this._thrustCooldown = 0;
    this._supportThreatGap = Infinity;
    this._supportCloudPosition = null;
    this._altitudeBias = ALTITUDE_LANES[(this.id + Math.floor(performance.now() * 0.001)) % ALTITUDE_LANES.length] + randRange(-0.5, 0.5);
    this._preferredAltitude = THREE.MathUtils.clamp(pos.y + this._altitudeBias, 2.4, 16.4);
    this._verticalDirection = Math.random() < 0.5 ? -1 : 1;
    this._nextAltitudeRetargetAt = 0;
    this._refreshAimProfile(true);
  }

  _retargetPreferredAltitude(gameState = null, force = false) {
    const now = performance.now();
    if (!force && now < this._nextAltitudeRetargetAt) return;
    const bounds = this._getVerticalBounds(gameState);
    _tmpAltBounds.minY = bounds.minY;
    _tmpAltBounds.maxY = bounds.maxY;

    const laneCount = 12;
    const laneHeight = Math.max(0.8, (_tmpAltBounds.maxY - _tmpAltBounds.minY) / laneCount);
    const timeBand = Math.floor(now * 0.00028);
    const laneIndex = ((this.id * 3 + timeBand + Math.floor(this._altitudePhase * 3)) % laneCount + laneCount) % laneCount;
    const laneCenter = _tmpAltBounds.minY + (laneIndex + 0.5) * laneHeight;
    this._preferredAltitude = THREE.MathUtils.clamp(
      laneCenter + randRange(-laneHeight * 0.34, laneHeight * 0.34),
      _tmpAltBounds.minY,
      _tmpAltBounds.maxY,
    );
    this._nextAltitudeRetargetAt = now + 1200 + Math.random() * 1400;
  }

  _refreshAimProfile(force = false) {
    if (!force && this._aimProfileTimer > 0) return;
    const spread = this.accuracyTier === 'easy' ? 2 : this.accuracyTier === 'medium' ? 1 : 0.3;
    this._aimError.set(
      randRange(-spread, spread),
      randRange(-spread * 0.45, spread * 0.45),
      randRange(-spread, spread),
    );
    this._aimProfileTimer = this.reactionTime * (0.85 + Math.random() * 0.35);
    this._strafeSign = Math.random() < 0.5 ? -1 : 1;
    this._aimTargetId = this.targetEntity?.id ?? null;
  }

  _computeContextAggression(gameState = null) {
    let aggression = 1;
    if (this.personality?.name === 'aggressive') aggression += 0.14;
    if (this.personality?.name === 'reckless') aggression += 0.2;
    if (this.difficulty === 'hard') aggression += 0.12;
    else if (this.difficulty === 'medium') aggression += 0.06;

    const captures = gameState?.teamCloudCaptures;
    if (captures && Number.isFinite(captures[0]) && Number.isFinite(captures[1])) {
      const myTeam = inferTeamId(this) ?? this.teamId ?? 1;
      const enemyTeam = myTeam === 0 ? 1 : 0;
      const myCaptured = Math.max(0, Number(captures[myTeam] ?? 0));
      const enemyCaptured = Math.max(0, Number(captures[enemyTeam] ?? 0));
      if (myCaptured > enemyCaptured) aggression += 0.16;
      if (myCaptured + 1 < enemyCaptured) aggression -= 0.08;
    }

    if (Number.isFinite(gameState?.roundTimeRemainingSec) && gameState.roundTimeRemainingSec <= 30) {
      aggression += 0.08;
    }

    if (this.teamId === 1 && Number.isFinite(gameState?.playerKillStreak) && gameState.playerKillStreak >= 2) {
      aggression += 0.1;
    }

    return THREE.MathUtils.clamp(aggression, 0.85, 1.45);
  }

  _decide(gameState) {
    this._lastGameState = gameState ?? this._lastGameState;
    const { hazards, flowers, entities, cloud } = gameState;
    this._contextAggression = this._computeContextAggression(gameState);
    this._retargetPreferredAltitude(gameState);

    if (cloud) {
      const nearestThreat = getNearestCloudThreat(this.position, cloud, this._cloudFrame);
      const panicRadius = this.personality.safeCloudDistance + (cloud.tail?.length ?? 0) * 0.35;
      if (nearestThreat && nearestThreat.gap < panicRadius) {
        this.targetEntity = null;
        this.aiState = 'evade';
        return;
      }
    }

    // Priority 1: In water → evade
    if (hazards && this._isInHazard(hazards)) {
      this.aiState = 'evade';
      return;
    }

    if (cloud && entities && this.health > 35) {
      const opportunisticTarget = this._pickOpportunisticTarget(entities, cloud);
      if (opportunisticTarget) {
        this.targetEntity = opportunisticTarget;
        this.aiState = 'attack';
        this._refreshAimProfile(this._aimTargetId !== (opportunisticTarget.id ?? null));
        return;
      }

      const assistTarget = this._pickAssistTarget(entities, cloud);
      if (assistTarget) {
        this.targetEntity = assistTarget;
        this.aiState = 'attack';
        this._refreshAimProfile(this._aimTargetId !== (assistTarget.id ?? null));
        return;
      }

      const supportTarget = this._pickSupportTarget(entities, cloud);
      if (supportTarget) {
        this.targetEntity = supportTarget;
        this.aiState = 'support';
        this._refreshAimProfile(this._aimTargetId !== (supportTarget.id ?? null));
        return;
      }
    }

    // Priority 2: Low health → heal
    if (this.health < 40 && flowers && flowers.length > 0) {
      this.aiState = 'heal';
      return;
    }

    // Priority 3: Attack nearest enemy
    if (entities && this.health > 30) {
      let nearest = null, nearestScore = Infinity;
      // Broad-phase: query within combat range (25 units covers whole small arena).
      // Falls back to full entity list when no grid is provided.
      const spatialGrid = gameState?.spatialGrid;
      const attackCandidates = spatialGrid
        ? (spatialGrid.queryRadiusInto(this.position.x, this.position.y, this.position.z, 25, _spatialCandidates), _spatialCandidates)
        : entities;
      for (const e of attackCandidates) {
        if (!isEnemyTarget(this, e)) continue;
        const d = dist(this.position, e.position);
        const cloudDistance = cloud ? dist(cloud.position, e.position) : 999;
        const selfCloudDistance = cloud ? dist(cloud.position, this.position) : 999;
        if (cloud && selfCloudDistance < this.personality.safeCloudDistance + 1.4 && cloudDistance < 7) continue;
        const cloudPenalty = Math.max(0, 13 - cloudDistance) * 2.4 + Math.max(0, 11 - selfCloudDistance) * 1.35;
        const targetHealth = Number.isFinite(e.health) ? e.health : 100;
        const aggressionPush = THREE.MathUtils.lerp(1.0, 0.72, (this._contextAggression - 0.85) / 0.6);
        const pushScore = d * 0.45
          + cloudDistance * (this.personality.name === 'aggressive' ? 0.68 : 0.9) * aggressionPush
          + cloudPenalty
          + targetHealth * 0.02;
        if (pushScore < nearestScore) { nearestScore = pushScore; nearest = e; }
      }
      if (nearest) {
        this.targetEntity = nearest;
        this.aiState = 'attack';
        this._refreshAimProfile(this._aimTargetId !== (nearest.id ?? null));
        return;
      }
    }

    // Default: roam
    this.aiState = 'roam';
  }

  _pickOpportunisticTarget(entities, cloud) {
    let best = null;
    let bestScore = -Infinity;
    const opportunisticRange = THREE.MathUtils.lerp(6.2, 8.2, (this._contextAggression - 0.85) / 0.6);
    for (const entity of entities) {
      if (!isEnemyTarget(this, entity)) continue;
      const enemyDistance = dist(this.position, entity.position);
      if (enemyDistance > opportunisticRange) continue;
      const threat = getNearestCloudThreat(entity.position, cloud, this._cloudFrame);
      if (!threat || threat.gap > 4.2) continue;
      const score = ((4.4 - threat.gap) * 10) / Math.max(1.2, enemyDistance);
      if (score > bestScore) {
        bestScore = score;
        best = entity;
      }
    }
    return best;
  }

  _pickAssistTarget(entities, cloud) {
    let best = null;
    let bestScore = -Infinity;
    for (const entity of entities) {
      if (!isSupportableTarget(this, entity)) continue;
      const allyTarget = entity.targetEntity;
      if (!isEnemyTarget(this, allyTarget)) continue;
      const threat = getNearestCloudThreat(allyTarget.position, cloud, this._cloudFrame);
      if (!threat || threat.gap > 5) continue;
      const spacing = dist(this.position, entity.position);
      if (spacing < 2.5 || spacing > 8.5) continue;
      const score = (5 - threat.gap) * 3 - spacing * 0.3;
      if (score > bestScore) {
        bestScore = score;
        best = allyTarget;
      }
    }
    return best;
  }

  _pickSupportTarget(entities, cloud) {
    if (!entities || !cloud) return null;
    const dangerThreshold = this.difficulty === 'hard' ? 4.7 : this.difficulty === 'medium' ? 4.2 : 3.7;
    let best = null;
    let bestScore = Infinity;

    for (const entity of entities) {
      if (!isSupportableTarget(this, entity)) continue;
      const health = Number.isFinite(entity.health) ? entity.health : 100;
      if (health <= 35) continue;

      const threat = getNearestCloudThreat(entity.position, cloud, this._cloudFrame);
      if (!threat || threat.gap > dangerThreshold) continue;

      const allyDistance = dist(this.position, entity.position);
      const urgency = Math.max(0, dangerThreshold - threat.gap);
      const score = allyDistance * 0.56 - urgency * 4.8 + (100 - health) * 0.04;
      if (score < bestScore) {
        bestScore = score;
        best = entity;
      }
    }

    return best;
  }

  _getVerticalBounds(gameState = null) {
    const arenaHeight = Number.isFinite(gameState?.arenaBounds?.height) ? gameState.arenaBounds.height : 18;
    const minY = 1.9;
    const roofLimit = Math.max(minY + 2.8, arenaHeight - 1.2);
    const tacticalCap = minY + Math.max(6.8, arenaHeight * 0.72);
    const maxY = Math.max(minY + 2.8, Math.min(roofLimit, tacticalCap));
    return { minY, maxY };
  }

  _applyVerticalDistribution(dt, gameState, gain = 1) {
    const { minY, maxY } = this._getVerticalBounds(gameState);
    const mid = (minY + maxY) * 0.5;
    const span = Math.max(2.4, maxY - minY);
    const normalized = THREE.MathUtils.clamp((this.position.y - mid) / span, -1, 1);
    const desiredAltitude = THREE.MathUtils.clamp(this._preferredAltitude, minY, maxY);
    const altitudeError = desiredAltitude - this.position.y;
    const drift = Math.sin(performance.now() * 0.0014 + this.id * 0.87) * 0.55 * this._verticalDirection;
    const topPressure = THREE.MathUtils.clamp((this.position.y - (maxY - 1.8)) / 1.8, 0, 1);
    this.velocity.y += (-normalized * 0.6 + drift) * this._scaledThrust(0.2) * dt * gain;
    this.velocity.y += THREE.MathUtils.clamp(altitudeError * dt * 3.4, -this._scaledThrust(0.5) * dt, this._scaledThrust(0.5) * dt) * gain;
    this.velocity.y -= this._scaledThrust(0.66) * dt * topPressure * gain;
  }

  _executeCurrentState(dt, gameState) {
    // random mistake: do nothing
    if (Math.random() < this._mistakeChance * dt) return;

    // Keep knockback trajectories readable: during active knockback the bot
    // should not immediately steer against impulse.
    if (this.knockbackTimer > 0) {
      const { minY, maxY } = this._getVerticalBounds(gameState);
      const topPressure = THREE.MathUtils.clamp((this.position.y - (maxY - 1.8)) / 1.8, 0, 1);
      const floorAssist = THREE.MathUtils.clamp((minY + 1.0 - this.position.y) / 1.0, 0, 1);
      if (topPressure > 0) this.velocity.y -= this._scaledThrust(0.42) * dt * topPressure;
      if (floorAssist > 0) this.velocity.y += this._scaledThrust(0.2) * dt * floorAssist;
      return;
    }

    switch (this.aiState) {
      case 'evade': this._doEvade(dt, gameState); break;
      case 'heal': this._doHeal(dt, gameState); break;
      case 'support': this._doSupport(dt, gameState); break;
      case 'attack': this._doAttack(dt, gameState); break;
      default: this._doRoam(dt, gameState); break;
    }

    this._applySeparation(dt, gameState);

    // always thrust to stay airborne
    if (this.position.y < 2 || this.speed < STALL_SPEED) {
      this._doThrust(dt, gameState);
    }

    const { maxY } = this._getVerticalBounds(gameState);
    const roofPressure = THREE.MathUtils.clamp((this.position.y - (maxY - 1.1)) / 1.1, 0, 1);
    if (roofPressure > 0) {
      this.velocity.y -= this._scaledThrust(0.95) * dt * roofPressure;
    }
  }

  reassignName() {
    _usedNames.delete(this.name);
    this.name = pickBotName();
  }

  _applySeparation(dt, gameState) {
    const entities = gameState?.entities;
    if (!entities) return;
    _separationDir.set(0, 0, 0);
    const yNudge = Math.sin(this.id + performance.now() * 0.002) * 0.1;
    // Broad-phase via spatial grid if available (separation cutoff = sqrt(20) ≈ 4.47).
    const grid = gameState?.spatialGrid;
    const candidates = grid
      ? (grid.queryRadiusInto(this.position.x, this.position.y, this.position.z, 4.5, _spatialCandidates), _spatialCandidates)
      : entities;
    for (const entity of candidates) {
      if (entity === this || entity.type !== 'bot' || entity.isDead || entity.gameState !== 'active') continue;
      const dx = this.position.x - entity.position.x;
      const dy = this.position.y - entity.position.y;
      const dz = this.position.z - entity.position.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq <= 0.0001 || distSq > 20) continue;
      const scale = (1 - distSq / 20) * 1.8;
      _separationDir.x += dx * scale;
      _separationDir.y += dy * scale * 0.8 + yNudge;
      _separationDir.z += dz * scale;
    }
    if (_separationDir.lengthSq() > 0.0001) {
      _separationDir.normalize();
      this.velocity.addScaledVector(_separationDir, this._scaledThrust(0.55) * dt);
    }
  }

  _doEvade(dt, gameState) {
    const cloud = gameState?.cloud ?? null;
    const { minY, maxY } = this._getVerticalBounds(gameState);
    if (cloud) {
      const nearestThreat = getNearestCloudThreat(this.position, cloud, this._cloudFrame);
      const threatPosition = nearestThreat?.node?.position ?? cloud.position;
      _tmpDir.subVectors(this.position, threatPosition);
      if (_tmpDir.lengthSq() < 0.0001) {
        _tmpDir.set(this.position.x || 1, 0, this.position.z || 0.5);
      }
      const panicDist = Math.max(0.5, _tmpDir.length());
      _tmpDir.normalize();

      const edgeRadius = 19.2;
      const escapeAltitude = threatPosition.y >= this.position.y
        ? THREE.MathUtils.clamp(minY + 0.55 + Math.sin(this.id) * 0.45, minY, Math.min(maxY, minY + 1.7))
        : THREE.MathUtils.clamp(this._preferredAltitude - 1.8, minY + 0.2, maxY - 0.8);
      const escapeTarget = _desiredAttackPoint.set(
        _tmpDir.x * edgeRadius,
        escapeAltitude,
        _tmpDir.z * edgeRadius,
      );
      const escapeDir = _separationDir.subVectors(escapeTarget, this.position);
      if (escapeDir.lengthSq() > 0.0001) {
        escapeDir.normalize();
      }

      const panicBoost = 1.05 + Math.max(0, 1.7 - panicDist * 0.16);
      this.velocity.addScaledVector(_tmpDir, this._scaledThrust(0.9 * panicBoost) * dt);
      this.velocity.addScaledVector(escapeDir, this._scaledThrust(1.15 * panicBoost) * dt);

      const sideX = -_tmpDir.z;
      const sideZ = _tmpDir.x;
      const sideLen = Math.hypot(sideX, sideZ) || 1;
      const phaseH = Math.sin(performance.now() * 0.0016 + this.id) > 0 ? 1 : -1;
      const sideMul = this._scaledThrust(0.72) * dt * phaseH;
      this.velocity.x += (sideX / sideLen) * sideMul;
      this.velocity.z += (sideZ / sideLen) * sideMul;

      const verticalBias = threatPosition.y >= this.position.y ? -1.2 : 0.55;
      this.velocity.y += this._scaledThrust(0.52) * dt * verticalBias;
    } else {
      _tmpDir.set(-this.position.x, 5, -this.position.z).normalize();
      this.velocity.addScaledVector(_tmpDir, this._scaledThrust(0.5) * dt);
    }
    this._applyVerticalDistribution(dt, gameState, 1.2);
    this._doThrust(dt, gameState);
  }

  _doHeal(dt, gameState) {
    const { flowers } = gameState;
    if (!flowers || flowers.length === 0) { this.aiState = 'roam'; return; }
    let nearest = null, nearestDist = Infinity;
    for (const f of flowers) {
      if (f.nectarReserve <= 0) continue;
      const d = dist(this.position, f.position);
      if (d < nearestDist) { nearestDist = d; nearest = f; }
    }
    if (!nearest) { this.aiState = 'roam'; return; }
    _tmpDir.subVectors(nearest.position, this.position);
    _tmpDir.y = Math.max(_tmpDir.y, 0);
    _tmpDir.normalize();
    this.velocity.addScaledVector(_tmpDir, this._scaledThrust(0.4) * dt);
  }

  _doSupport(dt, gameState) {
    const cloud = gameState?.cloud ?? null;
    const { minY, maxY } = this._getVerticalBounds(gameState);
    if (!cloud || !isSupportableTarget(this, this.targetEntity)) {
      this.targetEntity = null;
      this._supportThreatGap = Infinity;
      this._supportCloudPosition = null;
      this.aiState = 'roam';
      return;
    }

    const targetThreat = getNearestCloudThreat(this.targetEntity.position, cloud, this._cloudFrame);
    if (!targetThreat || targetThreat.gap > 5.4) {
      this.targetEntity = null;
      this._supportThreatGap = Infinity;
      this._supportCloudPosition = null;
      this.aiState = 'roam';
      return;
    }

    const selfThreat = getNearestCloudThreat(this.position, cloud, this._cloudFrame);
    if (selfThreat && selfThreat.gap < 2.3) {
      this.aiState = 'evade';
      return;
    }

    this._supportThreatGap = targetThreat.gap;
    this._supportCloudPosition = targetThreat.node?.position ?? cloud.position;

    _tmpDir.subVectors(this.targetEntity.position, this._supportCloudPosition);
    if (_tmpDir.lengthSq() < 0.0001) {
      _tmpDir.set(Math.sin(this.id * 0.7), 0, Math.cos(this.id * 0.9));
    }
    _tmpDir.normalize();

    const supportDistance = this.difficulty === 'hard' ? 4.0 : this.difficulty === 'medium' ? 4.5 : 5.1;
    const supportPoint = _desiredAttackPoint.copy(this.targetEntity.position).addScaledVector(_tmpDir, -supportDistance);
    const toSupportPoint = _separationDir.subVectors(supportPoint, this.position);
    const supportGap = toSupportPoint.length();
    if (supportGap > 0.001) {
      toSupportPoint.normalize();
      this.velocity.addScaledVector(toSupportPoint, this._scaledThrust(supportGap > 2 ? 0.94 : 0.28) * dt);
    }

    const desiredAltitude = THREE.MathUtils.clamp(
      this.targetEntity.position.y + 0.35 + Math.sin(performance.now() * 0.002 + this.id) * 0.65,
      minY,
      maxY,
    );
    const altitudeError = desiredAltitude - this.position.y;
    this.velocity.y += THREE.MathUtils.clamp(
      altitudeError * dt * 3.6,
      -this._scaledThrust(0.45) * dt,
      this._scaledThrust(0.58) * dt,
    );

    this.momentum += 10.0 * dt;
    this._applyVerticalDistribution(dt, gameState, 0.95);
    this._doThrust(dt, gameState);
  }

  _doAttack(dt, gameState) {
    if (!isEnemyTarget(this, this.targetEntity)) {
      this.targetEntity = null;
      this.aiState = 'roam';
      return;
    }
    const cloud = gameState?.cloud ?? null;
    const { minY, maxY } = this._getVerticalBounds(gameState);
    const aggressionMul = THREE.MathUtils.clamp(this._contextAggression ?? 1, 0.85, 1.45);
    
    // Position to push the target TOWARD the cloud
    if (cloud && cloud.isActive()) {
      // Get between target and away-from-cloud direction
      _desiredAttackPoint.subVectors(this.targetEntity.position, cloud.position);
      if (_desiredAttackPoint.lengthSq() > 0.0001) {
        const standoff = this.position.distanceTo(cloud.position) < 10
          ? THREE.MathUtils.lerp(10.5, 8.9, (aggressionMul - 0.85) / 0.6)
          : THREE.MathUtils.lerp(8.0, 6.2, (aggressionMul - 0.85) / 0.6);
        _desiredAttackPoint.normalize().multiplyScalar(standoff).add(this.targetEntity.position);
      } else {
        _desiredAttackPoint.copy(this.targetEntity.position);
      }
    } else {
      _desiredAttackPoint.copy(this.targetEntity.position);
    }

    const toTarget = _tmpDir.subVectors(_desiredAttackPoint, this.position);
    const distance = toTarget.length();
    const cloudGap = cloud ? this.position.distanceTo(cloud.position) : Infinity;
    
    let kbFactor = this.knockbackTimer > 0 ? 0.1 : 1.0;

    if (distance > 7.5) {
      toTarget.normalize();
      this.velocity.addScaledVector(toTarget, this._scaledThrust(0.95 * kbFactor * aggressionMul) * dt);
    } else if (distance < 4.8) {
      toTarget.normalize().negate();
      this.velocity.addScaledVector(toTarget, this._scaledThrust(0.85 * kbFactor * (0.96 + aggressionMul * 0.05)) * dt);
    } else {
      toTarget.normalize();
      this.velocity.addScaledVector(toTarget, this._scaledThrust(0.3 * kbFactor * (0.92 + aggressionMul * 0.08)) * dt);
    }

    if (cloud && cloudGap < 8.5) {
      const fleeDir = _botAimDirection.subVectors(this.position, cloud.position);
      if (fleeDir.lengthSq() > 0.0001) {
        fleeDir.normalize();
        this.velocity.addScaledVector(fleeDir, this._scaledThrust((8.5 - cloudGap) * 0.18) * dt);
      }
      if (cloud.position.y >= this.position.y) {
        this.velocity.y -= this._scaledThrust(0.28) * dt;
      }
    }

    // strafe sideways for orbiting
    const sx = -toTarget.z, sz = toTarget.x;
    const sl = Math.sqrt(sx * sx + sz * sz) || 1;
    const strafeMul = this._scaledThrust(0.85 * kbFactor * (0.95 + aggressionMul * 0.1)) * dt * this._strafeSign;
    this.velocity.x += (sx / sl) * strafeMul;
    this.velocity.z += (sz / sl) * strafeMul;

    if (cloud) {
      const cloudSpacingDir = _botTargetVelocity.subVectors(cloud.position, this.position).setY(0);
      const cloudSpacing = cloudSpacingDir.length();
      if (cloudSpacing > 8.5) {
        cloudSpacingDir.normalize();
        this.velocity.addScaledVector(cloudSpacingDir, this._scaledThrust(0.34 * aggressionMul) * dt);
      }
    }

    // Max-uniform vertical distribution: mostly follow lane preference, partly react to target.
    const verticalWave = Math.sin(performance.now() * 0.0015 + this.id * 1.3) * 2.1;
    const baseAlt = this.targetEntity.position.y * 0.26 + this._preferredAltitude * 0.74 + verticalWave;
    const desiredAltitude = THREE.MathUtils.clamp(baseAlt, minY, maxY);
    const altitudeError = desiredAltitude - this.position.y;
    this.velocity.y += THREE.MathUtils.clamp(altitudeError * dt * 4.0, -this._scaledThrust(0.6) * dt, this._scaledThrust(0.8) * dt);
    const topPressure = THREE.MathUtils.clamp((this.position.y - (maxY - 1.6)) / 1.6, 0, 1);
    this.velocity.y -= this._scaledThrust(0.5) * dt * topPressure;

    this.momentum += 12.0 * dt * THREE.MathUtils.lerp(0.92, 1.24, (aggressionMul - 0.85) / 0.6);
    this._applyVerticalDistribution(dt, gameState, 1.05);

    this._doThrust(dt, gameState);
  }

  _doRoam(dt, gameState = null) {
    const { minY, maxY } = this._getVerticalBounds(gameState);
    const arenaRadius = Number.isFinite(gameState?.arenaBounds?.radius) ? gameState.arenaBounds.radius : 20;
    const roamRadius = Math.max(8, arenaRadius - 1.8);
    const toTarget = _tmpDir.subVectors(this._roamTarget, this.position);
    if (toTarget.length() < 3) {
      const laneCount = 10;
      const laneHeight = (maxY - minY) / laneCount;
      const laneCenter = minY + (Math.floor(Math.random() * laneCount) + 0.5) * laneHeight;
      this._verticalDirection *= -1;
      this._roamTarget.set(
        randRange(-roamRadius, roamRadius),
        THREE.MathUtils.clamp(laneCenter + randRange(-laneHeight * 0.75, laneHeight * 0.75), minY, maxY),
        randRange(-roamRadius, roamRadius),
      );
      const r = Math.hypot(this._roamTarget.x, this._roamTarget.z);
      if (r > roamRadius) {
        this._roamTarget.x *= roamRadius / r;
        this._roamTarget.z *= roamRadius / r;
      }
      return;
    }
    
    let kbFactor = this.knockbackTimer > 0 ? 0.1 : 1.0;
    toTarget.normalize();
    this.velocity.addScaledVector(toTarget, this._scaledThrust(0.8 * kbFactor) * dt);
    const roamAltitude = this._roamTarget.y + Math.sin(performance.now() * 0.0016 + this.id) * 1.8;
    const roamAltitudeError = roamAltitude - this.position.y;
    this.velocity.y += THREE.MathUtils.clamp(roamAltitudeError * dt * 3.5, -this._scaledThrust(0.55) * dt, this._scaledThrust(0.7) * dt);
    this.momentum += 8.0 * dt;
    this._applyVerticalDistribution(dt, gameState, 0.9);
    
    this._doThrust(dt, gameState);
  }

  _doThrust(dt, gameState = null) {
    if (this._thrustCooldown > 0) return;
    const { minY, maxY } = this._getVerticalBounds(gameState);
    const desiredAltitude = THREE.MathUtils.clamp(this._preferredAltitude, minY, maxY);
    const altitudeError = desiredAltitude - this.position.y;
    const topPressure = THREE.MathUtils.clamp((this.position.y - (maxY - 1.4)) / 1.4, 0, 1);
    const floorAssist = THREE.MathUtils.clamp((minY + 1.2 - this.position.y) / 1.2, 0, 1);

    let verticalImpulse = this._scaledThrust(randRange(0.14, 0.3));
    verticalImpulse += THREE.MathUtils.clamp(altitudeError * 0.34, -this._scaledThrust(0.22), this._scaledThrust(0.28));
    verticalImpulse += this._scaledThrust(0.26) * floorAssist;
    verticalImpulse -= this._scaledThrust(0.9) * topPressure;
    this.velocity.y += verticalImpulse;

    this._thrustCooldown = 90 + randRange(20, 110);

    // momentum builds from movement → enables auto-shoot
    this.momentum += 2.0;
  }

  /** Allied bots (the player's team) fire less often than enemy bots; enemies keep the full rate. */
  _getFireRateFactor() {
    return inferTeamId(this) === 0 ? ALLY_BOT_FIRE_RATE_FACTOR : 1;
  }

  /**
   * Tracks how long this bot has had a steady line on the player it is targeting. Only the
   * player's own motion counts (its speed across the line of sight, as an angle per second seen
   * from here), so it is the player who breaks the aim by cutting sideways, and who invites the
   * burst by flying straight at the bot or straight away from it. Close up, a small sidestep is
   * enough; from far away it takes a real turn.
   */
  _updatePlayerAim(dt) {
    const target = this.targetEntity;
    if (target?.type !== 'player' || !target.velocity || !isEnemyTarget(this, target)) {
      this._playerAimSettle = 0;
      return;
    }
    _playerLine.subVectors(target.position, this.position);
    const distance = Math.max(0.5, _playerLine.length());
    _playerLine.multiplyScalar(1 / distance);
    const along = target.velocity.dot(_playerLine);
    const crossingRate = Math.sqrt(Math.max(0, target.velocity.lengthSq() - along * along)) / distance;
    if (crossingRate <= PLAYER_AIM_MAX_CROSSING_RATE) {
      this._playerAimSettle = Math.min(2, this._playerAimSettle + dt);
    } else {
      this._playerAimSettle = Math.max(0, this._playerAimSettle - dt * PLAYER_AIM_UNSETTLE_RATE);
    }
  }

  /** Extra conditions for a burst at the player: a settled aim and the pause all enemies share. */
  _mayFireAtPlayer(now) {
    const settleSec = PLAYER_AIM_SETTLE_SEC[this.difficulty] ?? PLAYER_AIM_SETTLE_SEC.easy;
    if (this._playerAimSettle < settleSec) return false;
    const wait = _playerPressure.nextBurstAt - now;
    // (a wait longer than any pause means the clock was restarted: treat it as open)
    return wait <= 0 || wait > PLAYER_BURST_GAP_MAX_MS;
  }

  onFire() {
    super.onFire();
    if (this.targetEntity?.type === 'player') {
      const gap = PLAYER_INCOMING_BURST_GAP_MS[this.difficulty] ?? PLAYER_INCOMING_BURST_GAP_MS.easy;
      _playerPressure.nextBurstAt = performance.now() + gap;
    }
  }

  canFire() {
    if (this.aiState === 'support') {
      // Support used to fire a rescue shot at the endangered teammate to push it away from the
      // cloud. Shots now pass through teammates, so such a shot would push nobody: hold fire.
      return false;
    }

    if (!isEnemyTarget(this, this.targetEntity)) return false;
    const distance = dist(this.position, this.targetEntity.position);
    const aggressionMul = THREE.MathUtils.clamp(this._contextAggression ?? 1, 0.85, 1.45);
    const maxRange = this._engageRange * THREE.MathUtils.clamp(1.0 + (aggressionMul - 1.0) * 0.8, 0.88, 1.35);
    const minRange = THREE.MathUtils.lerp(4.6, 3.6, THREE.MathUtils.clamp((aggressionMul - 0.85) / 0.6, 0, 1));
    if (distance < minRange || distance > maxRange) return false;
    const fireCooldown = this._botFireCooldown / THREE.MathUtils.clamp(aggressionMul, 1, 1.35) / this._getFireRateFactor();
    const now = performance.now();
    if (now - this.lastFireTime < fireCooldown) return false;
    if (this.targetEntity.type === 'player' && !this._mayFireAtPlayer(now)) return false;
    return super.canFire();
  }

  _isInHazard(hazards) {
    for (const h of hazards) {
      const d = dist(this.position, h.position);
      if (d < h.radius + this.radius) return true;
    }
    return false;
  }

  getAimPosition() {
    if (!isAttackableTarget(this, this.targetEntity)) {
      return _botAimPoint.copy(this.position).add(_defaultAimDirection);
    }
    if (this._aimProfileTimer <= 0 || this._aimTargetId !== (this.targetEntity.id ?? null)) {
      this._refreshAimProfile(true);
    }

    _botAimPoint.copy(this.targetEntity.position);
    if (this.targetEntity.velocity) {
      const leadTime = this.aiState === 'support' ? 0.12 : 0.2;
      _botTargetVelocity.copy(this.targetEntity.velocity);
      _botAimPoint.addScaledVector(_botTargetVelocity, leadTime);
    }

    _botAimPoint.add(this._aimError);
    if (this._lastGameState && Math.random() < 0.1) {
      _botAimPoint.x += randRange(-2.4, 2.4);
      _botAimPoint.y += randRange(-1.2, 1.2);
      _botAimPoint.z += randRange(-2.4, 2.4);
    }
    return _botAimPoint;
  }

  getAimDirection(targets) {
    if (!isAttackableTarget(this, this.targetEntity)) {
      return _defaultAimDirection;
    }
    const dir = _botAimDirection.subVectors(this.getAimPosition(), this.position).normalize();
    return dir.normalize();
  }
}
