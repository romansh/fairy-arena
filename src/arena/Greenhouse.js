import * as THREE from 'three';
import { FLOWER_COUNT,
         SPAWN_POINTS_COUNT, FAIRY_CLOUD_CAPTURE_RADIUS, ARENA_GROUND_Y } from '../constants.js';
import { Flowers } from './Flowers.js';
import { Hazards } from './Hazards.js';
import { Destructibles } from './Destructibles.js';
import { SpawnSystem } from './SpawnSystem.js';
import { WindSystem } from '../systems/WindSystem.js';
import { ArenaAtmosphere } from './ArenaAtmosphere.js';
import { randRange, pointInCircle } from '../utils/math.js';
import { getArenaHalfExtentsAtHeight, getArenaMaxRadiusAtHeight, isArenaPointInsideBounds, sampleArenaPointAtHeight } from '../core/Physics.js';
import { DEFAULT_ARENA_CONFIG, normalizeArenaConfig } from '../core/ArenaConfig.js';
import { buildArenaShell, createStaticObjectMesh } from './ArenaShell.js';

const GLASS_TREE_GLOW_PALETTE = [0x67f2ff, 0xff8ccf, 0xffc96b, 0x8aff7a, 0xb48dff];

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
    this._glassTrees = [];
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
    this._updateGlassTrees();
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
    this._glassTrees.length = 0;
    this.flowers.clear();
    this.destructibles.clear();
  }

  _rebuildFloorDecor() {
    const density = this._getArenaDensityScale();
    const grassCount = Math.round(4 + density * 2.1);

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

  _getDistributedFloorAnchors(count = 0) {
    if (count <= 0) return [];
    const anchors = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const offsetX = this._arenaConfig.collisionOffset.x;
    const offsetZ = this._arenaConfig.collisionOffset.z;
    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(ARENA_GROUND_Y, 0, this._arenaConfig);

    for (let i = 0; i < count; i++) {
      const radiusNorm = Math.sqrt((i + 0.5) / count) * 0.96;
      const jitter = (Math.random() - 0.5) * 0.26;
      const angle = i * goldenAngle + jitter;
      anchors.push({
        x: offsetX + Math.cos(angle) * halfWidth * radiusNorm,
        z: offsetZ + Math.sin(angle) * halfDepth * radiusNorm,
      });
    }

    return anchors;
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
    const maxTreeHeight = Math.max(2, Number(this._arenaConfig.glassTreeHeight ?? this._arenaConfig.height ?? 15));
    const occupied = this._getOccupiedFloorCircles();
    const anchors = this._getDistributedFloorAnchors(Math.max(count * 3, 16));
    let anchorIndex = 0;

    for (let i = 0; i < count; i++) {
      const variation = i === 0 ? 1 : randRange(0.92, 1);
      const baseHeight = THREE.MathUtils.clamp(maxTreeHeight * variation, 2.4, 220);
      const tree = this._buildGlassTree(i, baseHeight);
      const obstacleRadius = tree.radius;
      const placementRadius = tree.placementRadius;
      const collisionLift = tree.clusterHeightBias;
      const wallClearance = this._getFlightCorridorClearance() + 1.2;
      let p = null;
      while (anchorIndex < anchors.length && !p) {
        const candidate = anchors[anchorIndex++];
        if (!isArenaPointInsideBounds(candidate.x, ARENA_GROUND_Y, candidate.z, placementRadius + wallClearance, this._arenaConfig)) continue;
        if (!this._isClearOfFans(candidate.x, candidate.z, 4.6)) continue;
        if (!this._isClearOfCloudSightline(candidate.x, candidate.z, this._getCloudSightlineClearance() + placementRadius + 1.1)) continue;
        if (!this._isClearOfOccupiedCircles(candidate.x, candidate.z, placementRadius, occupied, this._getFlightCorridorClearance())) continue;
        p = candidate;
      }

      if (!p) {
        p = this._sampleBalancedFloorPoint({
          radius: placementRadius,
          wallClearance,
          fanMargin: 4.6,
          corridor: this._getFlightCorridorClearance(),
          occupied,
          centerClearance: this._getCloudSightlineClearance() + placementRadius + 1.1,
          maxAttempts: 14,
          candidateSamples: 14,
        });
      }
      if (!p) continue;
      tree.group.position.set(p.x, 0.02, p.z);
      tree.group.rotation.y = randRange(0, Math.PI * 2);
      
      tree.group.userData.isObstacle = true;
      tree.group.userData.radius = obstacleRadius;
      tree.group.userData.placementRadius = placementRadius;
      tree.group.userData.collisionTop = tree.collisionTop;
      tree.group.userData.collisionNodes = tree.collisionNodes;
      tree.group.userData.clusterHeightBias = collisionLift;
      tree.group.userData.glassTreeHeight = baseHeight;
      tree.group.userData.groundDecor = 'glass-tree';
      tree.group.userData.bubbleCount = tree.bubbles.length;
      
      this.group.add(tree.group);
      this._staticObstacles.push(tree.group);
      this._glassTrees.push(tree);
      this._floorDecorCircles.push({ x: p.x, z: p.z, radius: placementRadius });
      occupied.push({ x: p.x, z: p.z, radius: placementRadius });
    }
  }

  _buildGlassTree(index, baseHeight) {
    const group = new THREE.Group();
    const glowColor = new THREE.Color(GLASS_TREE_GLOW_PALETTE[index % GLASS_TREE_GLOW_PALETTE.length]);
    const targetHeight = THREE.MathUtils.clamp(baseHeight, 2.4, 220);
    const crownHue = (0.14 + index * 0.173) % 1;
    const trunkHeight = THREE.MathUtils.clamp(baseHeight * randRange(0.44, 0.56), 2.8, Math.max(3.6, baseHeight * 0.72));
    const trunkRadius = THREE.MathUtils.clamp(0.46 + baseHeight * 0.04 + randRange(-0.04, 0.08), 0.58, 1.14);
    const crownRadius = THREE.MathUtils.clamp(1.75 + baseHeight * 0.12 + randRange(-0.08, 0.2), 2.05, Math.min(9.5, baseHeight * 0.38));
    const crownHeight = crownRadius * randRange(0.78, 0.92);
    const crownY = trunkHeight + crownHeight * 0.58;

    const trunkGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xe9fbff,
      transparent: true,
      opacity: 0.24,
      roughness: 0.16,
      metalness: 0.04,
      transmission: 0.78,
      thickness: 0.8,
      emissive: glowColor.clone().multiplyScalar(0.18),
      emissiveIntensity: 0.38,
      depthWrite: false,
    });
    const trunkCoreMat = new THREE.MeshStandardMaterial({
      color: glowColor.clone().lerp(new THREE.Color(0xffffff), 0.2),
      emissive: glowColor,
      emissiveIntensity: 0.46,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const ringMat = new THREE.MeshStandardMaterial({
      color: glowColor.clone().lerp(new THREE.Color(0xffffff), 0.1),
      emissive: glowColor,
      emissiveIntensity: 0.71,
      transparent: true,
      opacity: 0.84,
      metalness: 0.3,
      roughness: 0.18,
      depthWrite: false,
    });
    const trunkShell = new THREE.Mesh(new THREE.CylinderGeometry(trunkRadius * 0.74, trunkRadius * 0.96, trunkHeight, 18, 1, true), trunkGlassMat);
    trunkShell.position.y = trunkHeight * 0.5;
    const trunkCore = new THREE.Mesh(new THREE.CylinderGeometry(trunkRadius * 0.38, trunkRadius * 0.46, trunkHeight * 0.94, 14), trunkCoreMat);
    trunkCore.position.y = trunkHeight * 0.5;
    group.add(trunkShell, trunkCore);

    for (let ringIndex = 0; ringIndex < 4; ringIndex++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(trunkRadius * (0.74 + ringIndex * 0.04), 0.045 + ringIndex * 0.004, 8, 20), ringMat);
      ring.rotation.x = Math.PI * 0.5;
      ring.position.y = 0.38 + (ringIndex / 3) * Math.max(1.4, trunkHeight - 0.74);
      group.add(ring);
    }

    const bubbleColumn = { bubbles: [], minY: 0.42, maxY: Math.max(0.92, trunkHeight - 0.34), sway: 0.09 + (index % 3) * 0.02 };
    const bubbleCount = 6 + (index % 4);
    for (let i = 0; i < bubbleCount; i++) {
      const bubble = new THREE.Mesh(
        new THREE.SphereGeometry(0.07 + (i % 3) * 0.024, 10, 10),
        new THREE.MeshStandardMaterial({
          color: 0xf4ffff,
          emissive: glowColor,
          emissiveIntensity: 0.52,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
          roughness: 0.04,
          metalness: 0.02,
        }),
      );
      const orbit = (i / bubbleCount) * Math.PI * 2 + index * 0.31;
      bubble.userData.baseX = Math.cos(orbit) * trunkRadius * 0.18;
      bubble.userData.baseZ = Math.sin(orbit) * trunkRadius * 0.18;
      bubble.userData.phase = (i / bubbleCount + index * 0.17) % 1;
      bubble.userData.speed = 0.16 + (i % 4) * 0.035;
      bubble.userData.spin = 0.52 + (i % 3) * 0.18;
      bubble.userData.orbitPhase = orbit;
      bubble.position.set(bubble.userData.baseX, bubbleColumn.minY, bubble.userData.baseZ);
      group.add(bubble);
      bubbleColumn.bubbles.push(bubble);
    }

    const crownPieces = [];
    const crownLayout = [
      { count: 8, y: -0.14, spread: 0.76, size: 0.28 },
      { count: 7, y: 0.16, spread: 0.56, size: 0.24 },
      { count: 5, y: 0.42, spread: 0.34, size: 0.2 },
    ];
    for (const layer of crownLayout) {
      for (let i = 0; i < layer.count; i++) {
        const angle = (i / layer.count) * Math.PI * 2 + index * 0.23 + layer.y * 0.6;
        const offsetRadius = crownRadius * layer.spread * randRange(0.82, 1.08);
        const tint = new THREE.Color().setHSL((crownHue + i * 0.08 + layer.y * 0.1 + 1) % 1, 0.82, 0.64);
        const orbSize = crownRadius * randRange(layer.size, layer.size + 0.12);
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(orbSize, 16, 14),
          new THREE.MeshStandardMaterial({
            color: tint,
            emissive: tint,
            emissiveIntensity: 0.8,
            roughness: 0.22,
            metalness: 0.04,
          }),
        );
        orb.position.set(
          Math.cos(angle) * offsetRadius,
          crownY + layer.y * crownHeight + randRange(-0.12, 0.16) * crownHeight,
          Math.sin(angle) * offsetRadius,
        );
        group.add(orb);
        crownPieces.push({ mesh: orb, phase: Math.random() * Math.PI * 2, pulse: randRange(0.8, 1.3) });
      }
    }

    let collisionTop = crownY + crownHeight * 1.1;
    const collisionNodes = [
      { offsetX: 0, offsetZ: 0, radius: trunkRadius * 0.85, top: trunkHeight * 0.56 },
      { offsetX: 0, offsetZ: 0, radius: Math.max(trunkRadius * 1.12, crownRadius * 0.58), top: trunkHeight + crownHeight * 0.34, bottom: trunkHeight * 0.68, wingAvoidance: 1.1 },
      { offsetX: 0, offsetZ: 0, radius: crownRadius * 0.92, top: collisionTop, bottom: trunkHeight + crownHeight * 0.06, wingAvoidance: 1.2 },
    ];

    const heightScale = THREE.MathUtils.clamp(targetHeight / Math.max(0.001, collisionTop), 0.42, 3.8);
    if (Math.abs(heightScale - 1) > 0.001) {
      group.scale.y = heightScale;
      collisionTop *= heightScale;
      for (const node of collisionNodes) {
        node.top *= heightScale;
        if (node.bottom != null) node.bottom *= heightScale;
      }
    }

    return {
      group,
      radius: crownRadius * 0.96,
      placementRadius: crownRadius * 1.18,
      collisionTop,
      collisionNodes,
      clusterHeightBias: trunkHeight * 0.18,
      bubbles: bubbleColumn.bubbles,
      bubbleColumn,
      crownPieces,
    };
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

  _updateGlassTrees() {
    for (const tree of this._glassTrees) {
      const column = tree.bubbleColumn;
      const span = Math.max(0.4, (column?.maxY ?? 2.4) - (column?.minY ?? 0.4));
      const sway = column?.sway ?? 0.08;
      for (const bubble of tree.bubbles ?? []) {
        const cycle = ((this._time * (bubble.userData.speed ?? 0.22)) + (bubble.userData.phase ?? 0)) % 1;
        const angle = this._time * (bubble.userData.spin ?? 0.8) + (bubble.userData.orbitPhase ?? 0);
        bubble.position.x = (bubble.userData.baseX ?? 0) + Math.cos(angle) * sway;
        bubble.position.z = (bubble.userData.baseZ ?? 0) + Math.sin(angle) * sway;
        bubble.position.y = (column?.minY ?? 0.5) + cycle * span;
        bubble.material.opacity = 0.14 + Math.sin(cycle * Math.PI * 2) * 0.05 + 0.12;
      }

      for (const piece of tree.crownPieces ?? []) {
        const pulse = 0.9 + Math.sin(this._time * piece.pulse + piece.phase) * 0.1;
        piece.mesh.material.emissiveIntensity = 0.71 * pulse;
        const scale = 1 + Math.sin(this._time * (piece.pulse * 0.7) + piece.phase) * 0.04;
        piece.mesh.scale.setScalar(scale);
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
