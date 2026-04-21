import * as THREE from 'three';
import { FLOWER_COUNT,
         SPAWN_POINTS_COUNT, FAIRY_CLOUD_CAPTURE_RADIUS, ARENA_GROUND_Y } from '../constants.js';
import { createGrassPatch } from '../utils/ProceduralModels.js';
import { Flowers } from './Flowers.js';
import { Hazards } from './Hazards.js';
import { Destructibles } from './Destructibles.js';
import { SpawnSystem } from './SpawnSystem.js';
import { WindSystem } from '../systems/WindSystem.js';
import { ArenaAtmosphere } from './ArenaAtmosphere.js';
import { randRange, pointInCircle } from '../utils/math.js';
import { getArenaHalfExtentsAtHeight, getArenaMaxRadiusAtHeight, sampleArenaPointAtHeight } from '../core/Physics.js';
import { DEFAULT_ARENA_CONFIG, normalizeArenaConfig } from '../core/ArenaConfig.js';
import { buildArenaShell, createStaticObjectMesh } from './ArenaShell.js';

const TREE_TRUNK_COLORS = [0x5f768f, 0x6f5d8d, 0x8a613e, 0x466a54, 0x7f4d68];

export class Greenhouse {
  constructor(scene, arenaConfig = DEFAULT_ARENA_CONFIG, options = {}) {
    this.scene = scene;
    this._showCollisionShell = options.showCollisionShell === true;
    this.group = new THREE.Group();
    this.flowers = new Flowers(this.group);
    this.hazards = new Hazards(this.group);
    this.destructibles = new Destructibles(this.group);
    this.spawnSystem = new SpawnSystem();
    this.wind = new WindSystem(this.group);
    this.atmosphere = new ArenaAtmosphere(this.group);
    this._staticObstacles = [];
    this._placedObstacles = [];
    this._shellObstacleColliders = [];
    this._floorDecorCircles = [];
    this._fireflies = [];
    this._fireflyData = [];
    this._fireflyMesh = null;
    this._fireflyDummy = null;
    this._time = 0;
    this._arenaConfig = normalizeArenaConfig(arenaConfig);
    this._shellRoot = new THREE.Group();
    this._shellBubbleColumns = [];
    this._shellRoot.name = 'arena-shell-root';
    this.group.add(this._shellRoot);
  }

  create() {
    this._staticObstacles.length = 0;
    this._placedObstacles.length = 0;
    this._floorDecorCircles.length = 0;

    const density = this._getArenaDensityScale();
    const floorFanCount = Math.round(3 + density * 2.4);
    const ceilingFanCount = Math.round(2 + density * 1.4);

    // wind system (fans + bubbles)
    this.wind.setArenaConfig(this._arenaConfig);
    this.wind.create(floorFanCount, ceilingFanCount);
    this._rebuildArenaShell();

    this._rebuildFloorDecor();

    // spawn points
    this.spawnSystem.init(this._generateSpawnPoints());

    this.scene.add(this.group);
  }

  update(dt) {
    this._time += dt;
    this.flowers.update(dt);
    this.hazards.update(dt, this._time);
    this.destructibles.update(dt);
    this._updateShellBubbleColumns();
    this._updateShellAudience();
    this._updateFireflies(dt);
  }

  updateWind(dt, entities, particles) {
    this.wind.update(dt, entities, particles);
    this.atmosphere.update(dt);
  }

  setRuntimeTuning(tuning) {
    this.wind.setRuntimeTuning(tuning);
  }

  setArenaConfig(nextConfig) {
    this._arenaConfig = normalizeArenaConfig(nextConfig);
    this.wind.setArenaConfig(this._arenaConfig);
    this.wind.rebuild();
    this._rebuildArenaShell();
    this._rebuildFloorDecor();
    this.spawnSystem.init(this._generateSpawnPoints());
  }

  getArenaConfig() {
    return this._arenaConfig;
  }

  getPlacedStaticMeshes() {
    return this._placedObstacles.map((entry) => entry.mesh).filter(Boolean);
  }

  _rebuildArenaShell() {
    this._shellRoot.clear();
    this._placedObstacles.length = 0;
    this._shellObstacleColliders.length = 0;
    this._shellBubbleColumns = [];
    this._shellRoot.userData.animatedAudience = [];
    const shellOffset = this._arenaConfig.visualOffset;

    const visualShell = buildArenaShell(this._arenaConfig);
    visualShell.position.set(
      shellOffset.x,
      shellOffset.y,
      shellOffset.z,
    );
    this._shellRoot.add(visualShell);
    this._shellBubbleColumns = visualShell.userData?.animatedBubbleColumns ?? [];
    this._shellRoot.userData.animatedAudience = visualShell.userData?.animatedAudience ?? [];
    for (const obstacle of visualShell.userData?.glassColumnObstacles ?? []) {
      const collider = new THREE.Object3D();
      collider.name = 'shell-glass-column-collider';
      collider.position.set(
        obstacle.x + shellOffset.x,
        obstacle.y + shellOffset.y,
        obstacle.z + shellOffset.z,
      );
      collider.userData.isObstacle = true;
      collider.userData.radius = obstacle.radius;
      collider.userData.collisionTop = obstacle.collisionTop;
      this._shellObstacleColliders.push(collider);
    }

    if (this._showCollisionShell) {
      const collisionShell = buildArenaShell(this._arenaConfig, { debug: true });
      collisionShell.position.set(
        this._arenaConfig.collisionOffset.x,
        this._arenaConfig.collisionOffset.y,
        this._arenaConfig.collisionOffset.z,
      );
      this._shellRoot.add(collisionShell);
    }

    for (const object of this._getProgrammaticStaticObjects()) {
      const mesh = createStaticObjectMesh(object);
      mesh.position.x += shellOffset.x;
      mesh.position.y += shellOffset.y;
      mesh.position.z += shellOffset.z;
      this._shellRoot.add(mesh);
      this._placedObstacles.push({
        mesh,
        x: mesh.position.x,
        z: mesh.position.z,
        radius: mesh.userData?.radius ?? 1,
      });
    }
  }

  _clearFloorDecor() {
    for (const obstacle of this._staticObstacles) {
      obstacle.removeFromParent?.();
    }
    this._staticObstacles.length = 0;
    this._floorDecorCircles.length = 0;
    this.flowers.clear();
    this.destructibles.clear();
  }

  _rebuildFloorDecor() {
    const density = this._getArenaDensityScale();
    const grassCount = Math.round(3 + density * 1.6);

    this._clearFloorDecor();
    this._createGrass(grassCount);
  }

  _getArenaDensityScale() {
    const footprint = Math.sqrt(Math.max(1, this._arenaConfig.width * this._arenaConfig.depth));
    return THREE.MathUtils.clamp(footprint / 54, 0.85, 1.75);
  }

  _getProgrammaticStaticObjects() {
    return [];
  }

  _sampleBalancedFloorPoint(options = {}) {
    const {
      radius = 0,
      wallClearance = 0,
      fanMargin = 3.2,
      corridor = 0,
      occupied = [],
      centerClearance = 0,
      maxAttempts = 12,
      candidateSamples = 10,
    } = options;
    let bestPoint = null;
    let bestScore = -Infinity;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      for (let sample = 0; sample < candidateSamples; sample++) {
        const candidate = sampleArenaPointAtHeight(ARENA_GROUND_Y, radius + wallClearance, this._arenaConfig);
        if (!this._isClearOfFans(candidate.x, candidate.z, fanMargin)) continue;
        if (!this._isClearOfCloudSightline(candidate.x, candidate.z, radius + centerClearance)) continue;
        if (!this._isClearOfOccupiedCircles(candidate.x, candidate.z, radius, occupied, corridor)) continue;

        let nearestGap = Infinity;
        for (const circle of [...occupied, ...this._getOccupiedFloorCircles()]) {
          const dx = candidate.x - circle.x;
          const dz = candidate.z - circle.z;
          const edgeGap = Math.hypot(dx, dz) - (circle.radius ?? 0);
          nearestGap = Math.min(nearestGap, edgeGap);
        }
        const centerX = this._arenaConfig.collisionOffset.x;
        const centerZ = this._arenaConfig.collisionOffset.z;
        const centerDist = Math.hypot(candidate.x - centerX, candidate.z - centerZ);
        const score = (nearestGap === Infinity ? 999 : nearestGap) - centerDist * 0.015;
        if (score > bestScore) {
          bestScore = score;
          bestPoint = candidate;
        }
      }
      if (bestPoint) return bestPoint;
    }

    return this._sampleClearFloorPoint({ radius, wallClearance, fanMargin, corridor, occupied, centerClearance, maxAttempts: maxAttempts * candidateSamples });
  }

  _sampleClearFloorBandPoint(options = {}) {
    const {
      radius = 0,
      wallClearance = 0,
      fanMargin = 3.2,
      corridor = 0,
      occupied = [],
      bandMin = 0.4,
      bandMax = 0.85,
      centerClearance = 0,
      maxAttempts = 64,
    } = options;
    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(ARENA_GROUND_Y, radius + wallClearance, this._arenaConfig);
    const offsetX = this._arenaConfig.collisionOffset.x;
    const offsetZ = this._arenaConfig.collisionOffset.z;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const band = randRange(bandMin, bandMax);
      const p = {
        x: offsetX + Math.cos(angle) * halfWidth * band,
        z: offsetZ + Math.sin(angle) * halfDepth * band,
      };
      if (!this._isClearOfFans(p.x, p.z, fanMargin)) continue;
      if (!this._isClearOfCloudSightline(p.x, p.z, radius + centerClearance)) continue;
      if (!this._isClearOfOccupiedCircles(p.x, p.z, radius, occupied, corridor)) continue;
      return p;
    }

    return this._sampleClearFloorPoint({ radius, wallClearance, fanMargin, corridor, occupied, centerClearance, maxAttempts });
  }

  _updateShellAudience() {
    for (const spectator of this._shellRoot.userData?.animatedAudience ?? []) {
      if (spectator.material) {
        if (spectator.staticTexture) continue;
        if (!spectator.material.map) continue;
        spectator.material.map.offset.x = (spectator.baseOffsetX ?? 0)
          + Math.sin(this._time * (spectator.speed ?? 0.01)) * (spectator.amplitude ?? 0.01);
        continue;
      }

      if (spectator.staticModel) continue;

      const bob = Math.sin(this._time * (spectator.speed ?? 1.2) + (spectator.phase ?? 0)) * (spectator.amplitude ?? 0.05);
      spectator.head.position.y = (spectator.baseHeadY ?? spectator.head.position.y) + bob;
      spectator.torso.rotation.z = Math.sin(this._time * (spectator.speed ?? 1.2) * 0.72 + (spectator.phase ?? 0)) * 0.05;
      spectator.group.rotation.y = spectator.baseYaw + Math.sin(this._time * 0.45 + (spectator.phase ?? 0)) * 0.06;
    }
  }

  _createGrass(count) {
    const stepCount = Math.max(1, Math.round(this._arenaConfig.treeHeightFifths));
    for (let i = 0; i < count; i++) {
      const patch = createGrassPatch();
      const treeHeightFifths = 1 + (i % stepCount);
      const baseHeight = this._arenaConfig.height * (treeHeightFifths / 5);
      const baseScale = THREE.MathUtils.clamp((baseHeight / 3.15) + randRange(-0.12, 0.2), 1.2, 3.65);
      const horizontalScale = baseScale * randRange(0.78, 0.9);
      const verticalScale = baseScale * randRange(1.28, 1.46);
      const baseRadius = patch.userData?.radius ?? 1.16;
      const obstacleRadius = baseRadius * horizontalScale;
      const placementRadius = obstacleRadius + 0.62;
      const collisionLift = randRange(0.3, 1.2);
      const p = this._sampleBalancedFloorPoint({
        radius: placementRadius,
        wallClearance: this._getFlightCorridorClearance() + 1.2,
        fanMargin: 4.6,
        corridor: this._getFlightCorridorClearance(),
        occupied: this._getOccupiedFloorCircles(),
        centerClearance: this._getCloudSightlineClearance() + placementRadius + 1.1,
        maxAttempts: 14,
        candidateSamples: 14,
      });
      if (!p) continue;
      patch.position.set(p.x, 0.02, p.z);
      patch.rotation.y = randRange(0, Math.PI * 2);
      patch.scale.set(horizontalScale, verticalScale, horizontalScale);
      this._tintTreePatch(patch, i);
      
      // Tag it as an obstacle for physics
      patch.userData.isObstacle = true;
      patch.userData.radius = obstacleRadius;
      patch.userData.placementRadius = placementRadius;
      patch.userData.collisionTop = 4.25 * verticalScale + collisionLift;
      patch.userData.collisionNodes = this._buildGrassCollisionNodes(patch, horizontalScale, verticalScale, collisionLift);
      patch.userData.clusterHeightBias = collisionLift;
      patch.userData.treeHeightFifths = treeHeightFifths;
      patch.userData.groundDecor = 'sky-cluster';
      
      this.group.add(patch);
      this._staticObstacles.push(patch);
      this._floorDecorCircles.push({ x: p.x, z: p.z, radius: placementRadius });
    }
  }

  _tintTreePatch(patch, index) {
    const trunkColor = new THREE.Color(TREE_TRUNK_COLORS[index % TREE_TRUNK_COLORS.length]);
    const orbColor = new THREE.Color().setHSL(Math.random(), 0.64, 0.72);
    patch.children.forEach((child, childIndex) => {
      if (!child?.isMesh || !child.material?.color) return;
      if (childIndex === 0) {
        child.material.color.copy(trunkColor);
        child.material.emissive?.copy(trunkColor).multiplyScalar(0.24);
        return;
      }
      const tint = orbColor.clone().offsetHSL((childIndex - 1) * 0.03, 0, (childIndex % 2) * 0.04 - 0.02);
      child.material.color.copy(tint);
      child.material.emissive?.copy(tint).multiplyScalar(0.92);
    });
  }

  _getFlightCorridorClearance() {
    return FAIRY_CLOUD_CAPTURE_RADIUS * 4.0;
  }

  _getFloorInteriorRadius(extraRadius = 0) {
    return Math.max(0, getArenaMaxRadiusAtHeight(ARENA_GROUND_Y, extraRadius));
  }

  _getOccupiedFloorCircles() {
    const circles = [];
    for (const placed of this._placedObstacles) {
      circles.push({
        x: placed.x,
        z: placed.z,
        radius: placed.radius ?? 0,
      });
    }
    for (const collider of this._shellObstacleColliders) {
      circles.push({
        x: collider.position.x,
        z: collider.position.z,
        radius: collider.userData?.radius ?? 0,
      });
    }
    for (const flower of this.flowers.getFlowers()) {
      circles.push({
        x: flower.mesh.position.x,
        z: flower.mesh.position.z,
        radius: flower.occupancyRadius ?? flower.collisionRadius ?? 0,
      });
    }
    for (const obstacle of this._staticObstacles) {
      circles.push({
        x: obstacle.position.x,
        z: obstacle.position.z,
        radius: obstacle.userData?.placementRadius ?? obstacle.userData?.radius ?? 0,
      });
    }
    for (const decor of this._floorDecorCircles) {
      circles.push(decor);
    }
    return circles;
  }

  _sampleClearFloorPoint(options = {}) {
    const {
      radius = 0,
      wallClearance = 0,
      fanMargin = 3.2,
      corridor = 0,
      occupied = [],
      centerClearance = 0,
      maxAttempts = 48,
    } = options;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const p = sampleArenaPointAtHeight(ARENA_GROUND_Y, radius + wallClearance, this._arenaConfig);
      if (!this._isClearOfFans(p.x, p.z, fanMargin)) continue;
      if (!this._isClearOfCloudSightline(p.x, p.z, radius + centerClearance)) continue;
      if (!this._isClearOfOccupiedCircles(p.x, p.z, radius, occupied, corridor)) continue;
      return p;
    }

    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(ARENA_GROUND_Y, radius + wallClearance, this._arenaConfig);
    const offsetX = this._arenaConfig.collisionOffset.x;
    const offsetZ = this._arenaConfig.collisionOffset.z;
    for (let ring = 0; ring < 12; ring++) {
      const radiusT = 0.15 + (ring / 11) * 0.8;
      for (let step = 0; step < 56; step++) {
        const angle = (step / 56) * Math.PI * 2 + ring * 0.05;
        const p = {
          x: offsetX + Math.cos(angle) * halfWidth * radiusT,
          z: offsetZ + Math.sin(angle) * halfDepth * radiusT,
        };
        if (!this._isClearOfFans(p.x, p.z, fanMargin)) continue;
        if (!this._isClearOfCloudSightline(p.x, p.z, radius + centerClearance)) continue;
        if (!this._isClearOfOccupiedCircles(p.x, p.z, radius, occupied, corridor)) continue;
        return p;
      }
    }

    return null;
  }

  _isClearOfFans(x, z, margin) {
    const fans = this.wind?.fans ?? [];
    for (const fan of fans) {
      const dx = x - fan.position.x;
      const dz = z - fan.position.z;
      const clearRadius = (fan.collisionRadius ?? fan.radius ?? 2.45) + margin;
      if (dx * dx + dz * dz < clearRadius * clearRadius) return false;
    }
    return true;
  }

  _isClearOfOccupiedCircles(x, z, radius, occupied, corridor) {
    for (const circle of occupied) {
      const dx = x - circle.x;
      const dz = z - circle.z;
      const minDist = radius + (circle.radius ?? 0) + corridor;
      if (dx * dx + dz * dz < minDist * minDist) return false;
    }
    return true;
  }

  _isClearOfCloudSightline(x, z, clearance) {
    if (clearance <= 0) return true;
    const centerX = this._arenaConfig.collisionOffset.x;
    const centerZ = this._arenaConfig.collisionOffset.z;
    const dx = x - centerX;
    const dz = z - centerZ;
    return dx * dx + dz * dz >= clearance * clearance;
  }

  _getCloudSightlineClearance() {
    return FAIRY_CLOUD_CAPTURE_RADIUS * 4.3;
  }

  _buildGrassCollisionNodes(patch, horizontalScale, verticalScale, heightBias) {
    const template = patch?.userData?.collisionTemplate ?? [];
    if (template.length > 0) {
      return template.map((node) => ({
        offsetX: node.offsetX * horizontalScale,
        offsetZ: node.offsetZ * horizontalScale,
        radius: Math.max(0.42, node.radius * horizontalScale),
        top: node.top * verticalScale + heightBias,
      }));
    }

    return [
      { offsetX: 0, offsetZ: 0, radius: 0.84 * horizontalScale, top: 1.8 * verticalScale + heightBias },
    ];
  }

  _updateShellBubbleColumns() {
    for (const column of this._shellBubbleColumns) {
      const span = Math.max(0.5, (column.maxY ?? 4.5) - (column.minY ?? 0.5));
      const sway = column.sway ?? 0.08;
      for (const bubble of column.bubbles ?? []) {
        const cycle = ((this._time * (bubble.userData.speed ?? 0.22)) + (bubble.userData.phase ?? 0)) % 1;
        const angle = this._time * (bubble.userData.spin ?? 0.8) + (bubble.userData.orbitPhase ?? 0);
        bubble.position.x = (bubble.userData.baseX ?? 0) + Math.cos(angle) * sway;
        bubble.position.z = (bubble.userData.baseZ ?? 0) + Math.sin(angle) * sway;
        bubble.position.y = (column.minY ?? 0.5) + cycle * span;
        if (bubble.material) {
          bubble.material.opacity = 0.16 + Math.sin((cycle * Math.PI * 2) + (bubble.userData.phase ?? 0)) * 0.08 + 0.14;
        }
      }
    }
  }

  _createFireflies(count) {
    const geo = new THREE.SphereGeometry(0.04, 5, 4);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xccffaa, transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this._fireflyMesh = new THREE.InstancedMesh(geo, mat, count);
    this._fireflyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._fireflyMesh.frustumCulled = false;
    this._fireflyDummy = new THREE.Object3D();
    this._fireflyData = [];
    for (let i = 0; i < count; i++) {
      const y = randRange(1, this._arenaConfig.height - 2) + this._arenaConfig.collisionOffset.y;
      const point = sampleArenaPointAtHeight(y, 0, this._arenaConfig);
      const x = point.x;
      const z = point.z;
      this._fireflyData.push({
        x, y, z, baseY: y,
        phase: Math.random() * Math.PI * 2,
        speed: randRange(0.3, 0.8),
      });
    }
    this.group.add(this._fireflyMesh);
  }

  _updateFireflies(dt) {
    if (!this._fireflyMesh || !this._fireflyDummy || this._fireflyData.length === 0) return;

    for (let i = 0; i < this._fireflyData.length; i++) {
      const ff = this._fireflyData[i];
      ff.phase += dt * ff.speed;
      ff.y = ff.baseY + Math.sin(ff.phase) * 0.5;
      ff.x += Math.sin(ff.phase * 1.3) * dt * 0.2;
      ff.z += Math.cos(ff.phase * 0.7) * dt * 0.2;
      const alpha = 0.3 + Math.sin(ff.phase * 2) * 0.3;
      this._fireflyDummy.position.set(ff.x, ff.y, ff.z);
      this._fireflyDummy.scale.setScalar(0.6 + alpha);
      this._fireflyDummy.updateMatrix();
      this._fireflyMesh.setMatrixAt(i, this._fireflyDummy.matrix);
    }
    this._fireflyMesh.instanceMatrix.needsUpdate = true;
  }

  _generateSpawnPoints() {
    const points = [];
    const inset = Math.max(0.6, FAIRY_CLOUD_CAPTURE_RADIUS * 0.8);
    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(ARENA_GROUND_Y + 4, inset, this._arenaConfig);
    const offsetX = this._arenaConfig.collisionOffset.x;
    const offsetZ = this._arenaConfig.collisionOffset.z;
    for (let i = 0; i < SPAWN_POINTS_COUNT; i++) {
      const angle = (i / SPAWN_POINTS_COUNT) * Math.PI * 2;
      let x;
      let z;
      if (this._arenaConfig.shape === 'rectangular') {
        const t = i / SPAWN_POINTS_COUNT;
        if (t < 0.25) {
          x = THREE.MathUtils.lerp(-halfWidth, halfWidth, t / 0.25);
          z = -halfDepth;
        } else if (t < 0.5) {
          x = halfWidth;
          z = THREE.MathUtils.lerp(-halfDepth, halfDepth, (t - 0.25) / 0.25);
        } else if (t < 0.75) {
          x = THREE.MathUtils.lerp(halfWidth, -halfWidth, (t - 0.5) / 0.25);
          z = halfDepth;
        } else {
          x = -halfWidth;
          z = THREE.MathUtils.lerp(halfDepth, -halfDepth, (t - 0.75) / 0.25);
        }
      } else {
        x = Math.cos(angle) * halfWidth;
        z = Math.sin(angle) * halfDepth;
      }
      points.push(new THREE.Vector3(
        offsetX + x * 0.6,
        [4.8, 7.2, 9.8, 12.6, 15.2][i % 5] + randRange(-0.6, 0.8),
        offsetZ + z * 0.6,
      ));
    }
    return points;
  }

  getSpawnPoints() { return this.spawnSystem; }
  getNectarSources() { return this.flowers.getFlowers(); }
  getHazardZones() { return this.hazards.getHazardZones(); }
  getStaticObstacles() { return [...this._staticObstacles, ...this._shellObstacleColliders, ...this._placedObstacles.map((entry) => entry.mesh)]; }
  getBounds() { return { radius: Math.min(this._arenaConfig.width, this._arenaConfig.depth) * 0.5, height: this._arenaConfig.height }; }

  destroy() {
    this.scene.remove(this.group);
  }
}
