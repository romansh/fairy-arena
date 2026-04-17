import * as THREE from 'three';
import { ARENA_RADIUS, ARENA_HEIGHT, FLOWER_COUNT, WATER_PUDDLE_COUNT,
         DOME_SEGMENTS, SPAWN_POINTS_COUNT, FAIRY_CLOUD_CAPTURE_RADIUS, ARENA_GROUND_Y } from '../constants.js';
import { createDomeMesh, createGroundMesh, createMushroomMesh, createGrassPatch } from '../utils/ProceduralModels.js';
import { Flowers } from './Flowers.js';
import { Hazards } from './Hazards.js';
import { Destructibles } from './Destructibles.js';
import { SpawnSystem } from './SpawnSystem.js';
import { WindSystem } from '../systems/WindSystem.js';
import { ArenaAtmosphere } from './ArenaAtmosphere.js';
import { randRange, pointInCircle } from '../utils/math.js';
import { getArenaMaxRadiusAtHeight } from '../core/Physics.js';

export class Greenhouse {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.flowers = new Flowers(this.group);
    this.hazards = new Hazards(this.group);
    this.destructibles = new Destructibles(this.group);
    this.spawnSystem = new SpawnSystem();
    this.wind = new WindSystem(this.group);
    this.atmosphere = new ArenaAtmosphere(this.group);
    this._staticObstacles = [];
    this._floorDecorCircles = [];
    this._fireflies = [];
    this._time = 0;
  }

  create() {
    this._staticObstacles.length = 0;
    this._floorDecorCircles.length = 0;

    // ground
    const ground = createGroundMesh(ARENA_RADIUS + 2);
    this.group.add(ground);

    // dome
    const dome = createDomeMesh(ARENA_RADIUS, DOME_SEGMENTS);
    dome.position.y = 0;
    this.group.add(dome);

    // light shafts (sprites through broken dome panels)
    this._createLightShafts();

    // wind system (fans + bubbles)
    this.wind.create(5, 3);

    // flowers
    this.flowers.create(FLOWER_COUNT, {
      canPlace: (x, z, radius) => this._isClearOfFans(x, z, radius + this._getFlightCorridorClearance()),
      getMaxRadius: (radius, wallClearance) => this._getFloorInteriorRadius(radius + wallClearance),
    });

    // fewer, larger plants so the floor still reads well without dense clutter
    this._createGrass(3);

    // hazards
    this.hazards.createPuddles(WATER_PUDDLE_COUNT);

    // mushroom clusters (decoration)
    this._createMushrooms(8);

    // fireflies (ambient particles)
    this._createFireflies(30);

    // spawn points
    this.spawnSystem.init(this._generateSpawnPoints());

    // destructible petals
    this.destructibles.create(this.flowers.getFlowers());

    this.scene.add(this.group);
  }

  update(dt) {
    this._time += dt;
    this.flowers.update(dt);
    this.hazards.update(dt, this._time);
    this.destructibles.update(dt);
    this._updateFireflies(dt);
  }

  updateWind(dt, entities, particles) {
    this.wind.update(dt, entities, particles);
    this.atmosphere.update(dt);
  }

  setRuntimeTuning(tuning) {
    this.wind.setRuntimeTuning(tuning);
  }

  _createLightShafts() {
    const shaftMat = new THREE.SpriteMaterial({
      color: 0xfff5dd,
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
    });

    for (let i = 0; i < 6; i++) {
      const sprite = new THREE.Sprite(shaftMat.clone());
      const angle = randRange(0, Math.PI * 2);
      const r = randRange(4, ARENA_RADIUS - 4);
      sprite.position.set(Math.cos(angle) * r, ARENA_HEIGHT * 0.55, Math.sin(angle) * r);
      sprite.scale.set(3.5, ARENA_HEIGHT * 0.85, 1);
      this.group.add(sprite);
    }
  }

  _createMushrooms(count) {
    const mushrooms = [];
    for (let i = 0; i < count; i++) {
      const mush = createMushroomMesh();
      const s = randRange(1.6, 2.8);
      const footprintRadius = 0.42 * s;
      const p = this._sampleClearFloorPoint({
        radius: footprintRadius,
        wallClearance: this._getFlightCorridorClearance() + 0.6,
        fanMargin: 2.9,
        corridor: this._getFlightCorridorClearance() * 0.55,
        occupied: [...this._getOccupiedFloorCircles(), ...mushrooms],
      });
      if (!p) continue;
      mush.position.set(p.x, 0, p.z);
      mush.rotation.y = randRange(0, Math.PI * 2);
      mush.scale.set(s, s, s);
      mush.userData.groundFootprintRadius = footprintRadius;
      mush.userData.groundDecor = 'mushroom';
      this.group.add(mush);
      mushrooms.push({ x: p.x, z: p.z, radius: footprintRadius });
    }
  }

  _createGrass(count) {
    for (let i = 0; i < count; i++) {
      const patch = createGrassPatch();
      const s = randRange(2.8, 5.2);
      const obstacleRadius = 1.9 * (s / 4);
      const placementRadius = 2.7 * (s / 4);
      const p = this._sampleClearFloorPoint({
        radius: placementRadius,
        wallClearance: this._getFlightCorridorClearance() + 0.8,
        fanMargin: this._getFlightCorridorClearance() + 1.8,
        corridor: this._getFlightCorridorClearance(),
        occupied: this._getOccupiedFloorCircles(),
      });
      if (!p) continue;
      patch.position.set(p.x, 0.02, p.z);
      patch.rotation.y = randRange(0, Math.PI * 2);
      patch.scale.setScalar(s);
      
      // Tag it as an obstacle for physics
      patch.userData.isObstacle = true;
      patch.userData.radius = obstacleRadius; // Appropriate trunk scale
      patch.userData.placementRadius = placementRadius;
      
      this.group.add(patch);
      this._staticObstacles.push(patch);
      this._floorDecorCircles.push({ x: p.x, z: p.z, radius: placementRadius });
    }
  }

  _getFlightCorridorClearance() {
    return FAIRY_CLOUD_CAPTURE_RADIUS * 3.2;
  }

  _getFloorInteriorRadius(extraRadius = 0) {
    return Math.max(0, getArenaMaxRadiusAtHeight(ARENA_GROUND_Y, extraRadius));
  }

  _getOccupiedFloorCircles() {
    const circles = [];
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
      maxAttempts = 48,
    } = options;
    const maxSampleRadius = this._getFloorInteriorRadius(radius + wallClearance);
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const p = pointInCircle(0, 0, maxSampleRadius);
      if (!this._isClearOfFans(p.x, p.z, fanMargin)) continue;
      if (!this._isClearOfOccupiedCircles(p.x, p.z, radius, occupied, corridor)) continue;
      return p;
    }

    for (let ring = 0; ring < 12; ring++) {
      const radiusT = 0.15 + (ring / 11) * 0.8;
      const r = maxSampleRadius * radiusT;
      for (let step = 0; step < 56; step++) {
        const angle = (step / 56) * Math.PI * 2 + ring * 0.05;
        const p = { x: Math.cos(angle) * r, z: Math.sin(angle) * r };
        if (!this._isClearOfFans(p.x, p.z, fanMargin)) continue;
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
      const x = randRange(-ARENA_RADIUS, ARENA_RADIUS);
      const y = randRange(1, ARENA_HEIGHT - 2);
      const z = randRange(-ARENA_RADIUS, ARENA_RADIUS);
      this._fireflyData.push({
        x, y, z, baseY: y,
        phase: Math.random() * Math.PI * 2,
        speed: randRange(0.3, 0.8),
      });
    }
    this.group.add(this._fireflyMesh);
  }

  _updateFireflies(dt) {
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
    for (let i = 0; i < SPAWN_POINTS_COUNT; i++) {
      const angle = (i / SPAWN_POINTS_COUNT) * Math.PI * 2;
      const r = ARENA_RADIUS * 0.6;
      points.push(new THREE.Vector3(
        Math.cos(angle) * r,
        randRange(5, 12),
        Math.sin(angle) * r,
      ));
    }
    return points;
  }

  getSpawnPoints() { return this.spawnSystem; }
  getNectarSources() { return this.flowers.getFlowers(); }
  getHazardZones() { return this.hazards.getHazardZones(); }
  getStaticObstacles() { return this._staticObstacles; }
  getBounds() { return { radius: ARENA_RADIUS, height: ARENA_HEIGHT }; }

  destroy() {
    this.scene.remove(this.group);
  }
}
