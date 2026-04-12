import * as THREE from 'three';
import { ARENA_RADIUS, ARENA_HEIGHT, FLOWER_COUNT, WATER_PUDDLE_COUNT,
         DEW_DROP_COUNT, DOME_SEGMENTS, SPAWN_POINTS_COUNT } from '../constants.js';
import { createDomeMesh, createGroundMesh, createMushroomMesh } from '../utils/ProceduralModels.js';
import { Flowers } from './Flowers.js';
import { Hazards } from './Hazards.js';
import { Destructibles } from './Destructibles.js';
import { SpawnSystem } from './SpawnSystem.js';
import { randRange, pointInCircle } from '../utils/math.js';

export class Greenhouse {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.flowers = new Flowers(this.group);
    this.hazards = new Hazards(this.group);
    this.destructibles = new Destructibles(this.group);
    this.spawnSystem = new SpawnSystem();
    this._fireflies = [];
    this._time = 0;
  }

  create() {
    // ground
    const ground = createGroundMesh(ARENA_RADIUS + 2);
    this.group.add(ground);

    // dome
    const dome = createDomeMesh(ARENA_RADIUS, DOME_SEGMENTS);
    dome.position.y = 0;
    this.group.add(dome);

    // light shafts (sprites through broken dome panels)
    this._createLightShafts();

    // flowers
    this.flowers.create(FLOWER_COUNT);

    // hazards
    this.hazards.createPuddles(WATER_PUDDLE_COUNT);
    this.hazards.createDewDrops(DEW_DROP_COUNT);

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

  _createLightShafts() {
    const shaftMat = new THREE.SpriteMaterial({
      color: 0xffeedd,
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending,
    });

    for (let i = 0; i < 5; i++) {
      const sprite = new THREE.Sprite(shaftMat.clone());
      const angle = randRange(0, Math.PI * 2);
      const r = randRange(5, ARENA_RADIUS - 5);
      sprite.position.set(Math.cos(angle) * r, ARENA_HEIGHT * 0.6, Math.sin(angle) * r);
      sprite.scale.set(3, ARENA_HEIGHT * 0.8, 1);
      this.group.add(sprite);
    }
  }

  _createMushrooms(count) {
    for (let i = 0; i < count; i++) {
      const p = pointInCircle(0, 0, ARENA_RADIUS - 4);
      const mush = createMushroomMesh();
      mush.position.set(p.x, 0, p.z);
      mush.rotation.y = randRange(0, Math.PI * 2);
      const s = randRange(0.8, 1.5);
      mush.scale.set(s, s, s);
      this.group.add(mush);
    }
  }

  _createFireflies(count) {
    const geo = new THREE.SphereGeometry(0.03, 4, 3);
    const mat = new THREE.MeshBasicMaterial({ color: 0xaaffaa });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat.clone());
      mesh.position.set(randRange(-ARENA_RADIUS, ARENA_RADIUS), randRange(1, ARENA_HEIGHT - 2), randRange(-ARENA_RADIUS, ARENA_RADIUS));
      mesh.userData.baseY = mesh.position.y;
      mesh.userData.phase = Math.random() * Math.PI * 2;
      mesh.userData.speed = randRange(0.3, 0.8);
      this.group.add(mesh);
      this._fireflies.push(mesh);
    }
  }

  _updateFireflies(dt) {
    for (const ff of this._fireflies) {
      ff.userData.phase += dt * ff.userData.speed;
      ff.position.y = ff.userData.baseY + Math.sin(ff.userData.phase) * 0.5;
      ff.position.x += Math.sin(ff.userData.phase * 1.3) * dt * 0.2;
      ff.position.z += Math.cos(ff.userData.phase * 0.7) * dt * 0.2;
      // fade in/out
      ff.material.opacity = 0.3 + Math.sin(ff.userData.phase * 2) * 0.3;
      ff.material.transparent = true;
    }
  }

  _generateSpawnPoints() {
    const points = [];
    for (let i = 0; i < SPAWN_POINTS_COUNT; i++) {
      const angle = (i / SPAWN_POINTS_COUNT) * Math.PI * 2;
      const r = ARENA_RADIUS * 0.6;
      points.push(new THREE.Vector3(
        Math.cos(angle) * r,
        randRange(3, 8),
        Math.sin(angle) * r,
      ));
    }
    return points;
  }

  getSpawnPoints() { return this.spawnSystem; }
  getNectarSources() { return this.flowers.getFlowers(); }
  getHazardZones() { return this.hazards.getHazardZones(); }
  getBounds() { return { radius: ARENA_RADIUS, height: ARENA_HEIGHT }; }

  destroy() {
    this.scene.remove(this.group);
  }
}
