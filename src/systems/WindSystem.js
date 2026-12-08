import * as THREE from 'three';
import {
  DEFAULT_ARENA_CONFIG,
  normalizeArenaConfig,
} from '../core/ArenaConfig.js';
import {
  getArenaHalfExtentsAtHeight,
  getArenaMaxRadiusAtHeight,
  getArenaNormalizedDistance,
  isArenaPointInsideBounds,
  sampleArenaPointAtHeight,
} from '../core/Physics.js';
import { createFanMesh } from '../utils/ProceduralModels.js';

const _tmpForce = new THREE.Vector3();
const _tmpDiff = new THREE.Vector3();

// The solid parts of a fan as drawn (public/models/fan.glb, upright, from its base): the mount
// plate, and the body with its two rings. A ceiling fan hangs upside down. Physics keeps the
// fairies' bodies and wings out of them (VisualClearance.keepClearOfCylinder).
const FAN_SOLIDS = Object.freeze([
  Object.freeze({ r: 2.72, from: 0.01, to: 0.19 }),
  Object.freeze({ r: 2.26, from: 0.19, to: 0.88 }),
]);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Fan ventilators on floor and ceiling that create visible air streams.
 * Floor fans push up; ceiling fans push down.
 */
export class WindSystem {
  constructor(scene) {
    this.scene = scene;
    this.fans = [];
    this._time = 0;
    this._streamParticles = [];
    this._liftMultiplier = 1.45;
    this._arenaConfig = normalizeArenaConfig(DEFAULT_ARENA_CONFIG);
    this._floorFanCount = 5;
    this._ceilingFanCount = 3;

    // Shared geometries — broad floor/ceiling fans that still read as flat propellers.
    this._fanGeo = new THREE.CylinderGeometry(2.2, 2.2, 0.5, 16);
    this._fanBladeMat = new THREE.MeshStandardMaterial({
      color: 0xd8f6ff,
      emissive: 0x3ab8de,
      emissiveIntensity: 0.08,
      metalness: 0.82,
      roughness: 0.16,
      flatShading: true,
    });
    this._fanGlowMat = new THREE.MeshBasicMaterial({
      color: 0x8cf0ff,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this._fanRibbonColors = [0xff70c8, 0x72f6ff, 0xc1ff76];
    this._fanRibbonGeometry = [
      new THREE.TorusGeometry(2.18, 0.03, 8, 40),
      new THREE.TorusGeometry(2.23, 0.03, 8, 40),
      new THREE.TorusGeometry(2.28, 0.03, 8, 40),
    ];

    const streamGeo = new THREE.IcosahedronGeometry(0.22, 0);
    const streamMat = new THREE.MeshStandardMaterial({
      color: 0xeefdff,
      emissive: 0x7addff,
      emissiveIntensity: 0.22,
      transparent: true,
      opacity: 0.2,
      roughness: 0.18,
      metalness: 0.04,
      depthWrite: false,
      side: THREE.DoubleSide,
      flatShading: true,
    });
    this._streamMesh = new THREE.InstancedMesh(streamGeo, streamMat, 900);
    this._streamMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._streamMesh.count = 0;
    this._streamMesh.frustumCulled = false;
    this._streamDummy = new THREE.Object3D();
    scene.add(this._streamMesh);
  }

  setRuntimeTuning(tuning = {}) {
    const lift = Number.isFinite(tuning.fanLift) ? tuning.fanLift : 1.45;
    this._liftMultiplier = lift;
    for (const fan of this.fans) {
      fan.strength = fan.baseStrength * lift;
    }
  }

  setArenaConfig(nextConfig = DEFAULT_ARENA_CONFIG) {
    this._arenaConfig = normalizeArenaConfig(nextConfig);
  }

  getRuntimeStats() {
    return {
      liftMultiplier: this._liftMultiplier,
      strongestFan: this.fans.reduce((maxStrength, fan) => Math.max(maxStrength, fan.strength), 0),
    };
  }

  create(floorFanCount = 5, ceilingFanCount = 3) {
    this.clear();
    this._floorFanCount = floorFanCount;
    this._ceilingFanCount = ceilingFanCount;
    const minSpan = Math.min(this._arenaConfig.width, this._arenaConfig.depth);
    const floorMinDistance = clamp(minSpan * 0.27, 10, 24);
    const ceilingMinDistance = clamp(minSpan * 0.24, 9, 21);
    const occupied = [];

    // Floor fans
    for (let i = 0; i < floorFanCount; i++) {
      const point = this._sampleFanPointAtHeight(
        this._arenaConfig.collisionOffset.y,
        3.0,
        floorMinDistance,
        occupied,
      );
      const x = point.x;
      const z = point.z;
      this._createFan(x, 0, z, 1, 8 + Math.random() * 4); // direction up, strength
      occupied.push({ x, z, dir: 1 });
    }

    // Ceiling fans. A sampled point is moved up under the dome and pulled inside the arena,
    // so the spacing is checked on that final position, not on the raw sample.
    const seedY = this._arenaConfig.collisionOffset.y + Math.max(8, this._arenaConfig.height * 0.5);
    const placeUnderCeiling = (point) => this._projectCeilingFanPoint(point.x, point.z, seedY);
    for (let i = 0; i < ceilingFanCount; i++) {
      const { x, y, z } = this._sampleFanPointAtHeight(seedY, 3.35, ceilingMinDistance, occupied, placeUnderCeiling);
      this._createFan(x, y, z, -1, 6 + Math.random() * 3); // direction down
      occupied.push({ x, z, dir: -1 });
    }
  }

  // Final position of a ceiling fan for a point sampled at seedY: as high as the dome allows
  // there, then pulled back inside the arena at that height.
  _projectCeilingFanPoint(sampleX, sampleZ, seedY) {
    let x = sampleX;
    let z = sampleZ;
    const normalizedDistance = getArenaNormalizedDistance(x, seedY, z, 0, this._arenaConfig);
    const targetY = Math.min(this._arenaConfig.collisionOffset.y + this._arenaConfig.height - 1, 16 + (1 - Math.min(1, normalizedDistance)) * 3);
    const y = this._getMaxCeilingFanY(x, z, 2.6, targetY);
    ({ x, z } = this._pullPointInsideArena(x, z, y, 3.05));
    if (this._arenaConfig.shape !== 'rectangular') {
      const centerX = this._arenaConfig.collisionOffset.x;
      const centerZ = this._arenaConfig.collisionOffset.z;
      const dx = x - centerX;
      const dz = z - centerZ;
      const radialDistance = Math.hypot(dx, dz);
      const maxRadius = Math.max(0, getArenaMaxRadiusAtHeight(y, 3.05, this._arenaConfig) - 0.04);
      if (radialDistance > maxRadius && radialDistance > 0.0001) {
        const scale = maxRadius / radialDistance;
        x = centerX + dx * scale;
        z = centerZ + dz * scale;
      }
    }
    return { x, y, z };
  }

  rebuild() {
    this.create(this._floorFanCount, this._ceilingFanCount);
  }

  clear() {
    for (const fan of this.fans) {
      this.scene.remove(fan.mesh);
    }
    this.fans = [];
    this._streamParticles = [];
    this._streamMesh.count = 0;
  }

  _getMaxCeilingFanY(x, z, collisionRadius, preferredY) {
    const minY = this._arenaConfig.collisionOffset.y + Math.min(12, this._arenaConfig.height * 0.5);
    let low = minY;
    let high = Math.min(this._arenaConfig.collisionOffset.y + this._arenaConfig.height - 1, preferredY);
    for (let i = 0; i < 18; i++) {
      const mid = (low + high) * 0.5;
      if (isArenaPointInsideBounds(x, mid, z, collisionRadius + 0.45, this._arenaConfig)) {
        low = mid;
      } else {
        high = mid;
      }
    }
    return Math.max(minY, low - 0.35);
  }

  // `project` (optional) maps a sampled point to where the fan will really stand; distances to
  // the fans already placed are measured there, and the projected point is what is returned.
  _sampleFanPointAtHeight(y, clearance, minDistance, occupied, project = null) {
    let bestPoint = null;
    let bestScore = -Infinity;
    const occupiedPoints = Array.isArray(occupied) ? occupied : [];
    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(y, clearance, this._arenaConfig);
    const centerX = this._arenaConfig.collisionOffset.x;
    const centerZ = this._arenaConfig.collisionOffset.z;

    const considerPoint = (sample) => {
      if (!isArenaPointInsideBounds(sample.x, y, sample.z, clearance, this._arenaConfig)) return;
      const point = project ? project(sample) : sample;
      let nearest = occupiedPoints.length === 0 ? 0 : Infinity;
      for (const other of occupiedPoints) {
        const dx = point.x - other.x;
        const dz = point.z - other.z;
        nearest = Math.min(nearest, Math.hypot(dx, dz));
      }

      const normalized = THREE.MathUtils.clamp(
        getArenaNormalizedDistance(point.x, y, point.z, clearance, this._arenaConfig),
        0,
        1,
      );
      const preferredBandScore = Math.max(0, 1 - Math.abs(normalized - 0.55) * 1.9);

      if (nearest >= minDistance) {
        return point;
      }

      // No sample has full spacing (yet): rank the candidates for the fallback. The first fan
      // goes to the preferred band; later ones take the band only where the spacing is nearly
      // met, and otherwise the spot farthest from the fans already placed.
      let score;
      if (occupiedPoints.length === 0) score = preferredBandScore;
      else if (nearest >= minDistance * 0.85) score = 1000 + preferredBandScore;
      else score = nearest;

      if (score > bestScore) {
        bestScore = score;
        bestPoint = point;
      }
      return null;
    };

    for (let attempt = 0; attempt < 72; attempt++) {
      const point = sampleArenaPointAtHeight(y, clearance, this._arenaConfig);
      const accepted = considerPoint(point);
      if (accepted) return accepted;
    }

    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let sample = 0; sample < 128; sample++) {
      const t = (sample + 0.5) / 128;
      const radius = Math.sqrt(t);
      const angle = sample * goldenAngle + (sample % 3) * 0.07;
      const point = {
        x: centerX + Math.cos(angle) * halfWidth * radius,
        z: centerZ + Math.sin(angle) * halfDepth * radius,
      };
      const accepted = considerPoint(point);
      if (accepted) return accepted;
    }

    if (bestPoint) return bestPoint;
    const fallback = sampleArenaPointAtHeight(y, clearance, this._arenaConfig);
    return project ? project(fallback) : fallback;
  }

  _pullPointInsideArena(x, z, y, clearance) {
    const centerX = this._arenaConfig.collisionOffset.x;
    const centerZ = this._arenaConfig.collisionOffset.z;
    let nextX = x;
    let nextZ = z;

    for (let attempt = 0; attempt < 28; attempt++) {
      if (isArenaPointInsideBounds(nextX, y, nextZ, clearance, this._arenaConfig)) {
        return { x: nextX, z: nextZ };
      }
      nextX = centerX + (nextX - centerX) * 0.94;
      nextZ = centerZ + (nextZ - centerZ) * 0.94;
    }

    return { x: nextX, z: nextZ };
  }

  _createFan(x, y, z, directionY, strength) {
    const group = createFanMesh();
    group.position.set(x, y, z);
    if (directionY < 0) group.rotation.x = Math.PI;

    const ribbons = [];
    const ribbonBaseY = directionY > 0 ? 0.24 : -0.24;
    for (let index = 0; index < this._fanRibbonColors.length; index++) {
      const ribbon = new THREE.Mesh(
        this._fanRibbonGeometry[index],
        new THREE.MeshBasicMaterial({
          color: this._fanRibbonColors[index],
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ribbon.rotation.x = Math.PI * 0.5;
      ribbon.position.y = ribbonBaseY + index * 0.045 * directionY;
      group.add(ribbon);
      ribbons.push(ribbon);
    }

    this.scene.add(group);

    let bladeGroup = group.userData.bladeGroup ?? group.getObjectByName('fanBladeGroup');
    const coreGlow = group.userData.coreGlow ?? group.getObjectByName('fanCoreGlow');
    if (!bladeGroup) {
      // Ensure a bladeGroup exists so runtime update loop can safely rotate it.
      bladeGroup = new THREE.Group();
      bladeGroup.name = 'fanBladeGroup';
      group.add(bladeGroup);
      group.userData.bladeGroup = bladeGroup;
    }

    const fan = {
      mesh: group,
      bladeGroup,
      coreGlow,
      ribbons,
      position: new THREE.Vector3(x, y, z),
      directionY,
      strength,
      baseStrength: strength,
      radius: 2.9, // affect radius
      collisionRadius: 2.6,
      collisionHeight: directionY > 0 ? 1.45 : 1.55,
      topCoreRadius: directionY > 0 ? 1.48 : 1.12,
      topSurfaceY: directionY > 0 ? 0.96 : y,
      bottomCoreY: directionY > 0 ? 0 : y - 0.98,
      streamHeight: directionY > 0 ? 12 : 8, // how far the stream reaches
      spinSpeed: 3 + Math.random() * 2,
      isFloor: directionY > 0,
      solids: FAN_SOLIDS.map(({ r, from, to }) => ({
        x,
        z,
        r,
        y0: directionY > 0 ? y + from : y - to,
        y1: directionY > 0 ? y + to : y - from,
      })),
    };
    this.fans.push(fan);
    return fan;
  }

  update(dt, entities, particles) {
    this._time += dt;

    // Spin fan blades
    for (const fan of this.fans) {
      if (fan.bladeGroup) fan.bladeGroup.rotation.y += dt * fan.spinSpeed;
      if (fan.coreGlow?.material) {
        fan.coreGlow.material.opacity = 0.26 + Math.sin(this._time * 2 + fan.position.x) * 0.12;
      }
      for (let index = 0; index < (fan.ribbons?.length ?? 0); index++) {
        const ribbon = fan.ribbons[index];
        if (!ribbon?.material) continue;
        ribbon.material.opacity = 0.28 + Math.sin(this._time * (2.1 + index * 0.3) + fan.position.z + index) * 0.14;
      }
    }

    // Apply wind force to entities
    for (const entity of entities) {
      if (entity.isDead || entity.gameState !== 'active') continue;
      for (const fan of this.fans) {
        this._applyWindForce(fan, entity, dt);
      }
    }

    // Update stream particles (visual wind)
    this._updateStreamParticles(dt);
  }

  _applyWindForce(fan, entity, dt) {
    const dx = entity.position.x - fan.position.x;
    const dz = entity.position.z - fan.position.z;
    const horizontalDist = Math.sqrt(dx * dx + dz * dz);
    if (horizontalDist > fan.radius * 1.8) return;

    // Check vertical range
    if (fan.isFloor) {
      if (entity.position.y < fan.position.y || entity.position.y > fan.position.y + fan.streamHeight) return;
    } else {
      if (entity.position.y > fan.position.y || entity.position.y < fan.position.y - fan.streamHeight) return;
    }

    const falloff = 1 - (horizontalDist / (fan.radius * 1.8));
    const coreRatio = THREE.MathUtils.clamp(1 - horizontalDist / Math.max(0.001, fan.radius * 0.72), 0, 1);
    const force = fan.strength * falloff * (1.15 + coreRatio * 2.9) * dt;

    _tmpForce.set(0, fan.directionY * force, 0);
    // Moderate outward push to scatter entities away from fan center
    if (horizontalDist > 0.1) {
      _tmpForce.x += (dx / horizontalDist) * force * 0.3;
      _tmpForce.z += (dz / horizontalDist) * force * 0.3;
    } else {
      // If very close to center, push in a random-ish direction based on entity id
      const scatter = (entity.id || 1) * 2.37;
      _tmpForce.x += Math.cos(scatter) * force * 0.25;
      _tmpForce.z += Math.sin(scatter) * force * 0.25;
    }

    if (coreRatio > 0.08) {
      const dominantVertical = fan.directionY * fan.strength * (0.55 + coreRatio * 1.45);
      if (fan.directionY > 0) {
        entity.velocity.y = Math.max(entity.velocity.y, dominantVertical);
      } else {
        entity.velocity.y = Math.min(entity.velocity.y, dominantVertical);
      }
      entity.velocity.x *= 1 - coreRatio * 0.45;
      entity.velocity.z *= 1 - coreRatio * 0.45;
    }
    entity.velocity.add(_tmpForce);
  }

  _updateStreamParticles(dt) {
    // Emit softer flow cells so the stream reads like moving air rather than rigid rods.
    for (const fan of this.fans) {
      if (Math.random() > dt * 92) continue;
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * fan.radius * 0.88;
      this._streamParticles.push({
        x: fan.position.x + Math.cos(angle) * r,
        y: fan.position.y + fan.directionY * 1.15,
        z: fan.position.z + Math.sin(angle) * r,
        vy: fan.directionY * (2.8 + Math.random() * 3.6),
        life: 0.85 + Math.random() * 0.55,
        maxLife: 1.4,
        drift: 0.48 + Math.random() * 0.42,
        driftPhase: Math.random() * Math.PI * 2,
        swirl: 0.7 + Math.random() * 0.7,
        width: 0.26 + Math.random() * 0.18,
      });
    }

    // Update and cull
    let write = 0;
    for (let i = 0; i < this._streamParticles.length; i++) {
      const p = this._streamParticles[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.y += p.vy * dt;
      p.x += Math.sin(this._time * (2.4 + p.swirl) + p.driftPhase) * p.drift * dt;
      p.z += Math.cos(this._time * (2.1 + p.swirl) + p.driftPhase + 1) * p.drift * dt;
      this._streamParticles[write++] = p;
    }
    this._streamParticles.length = Math.min(write, 900);

    // Sync to instanced mesh
    const count = this._streamParticles.length;
    this._streamMesh.count = count;
    for (let i = 0; i < count; i++) {
      const p = this._streamParticles[i];
      const alpha = p.life / p.maxLife;
      this._streamDummy.position.set(p.x, p.y, p.z);
      const puffScale = p.width * (0.86 + alpha * 0.54);
      this._streamDummy.scale.setScalar(puffScale);
      this._streamDummy.updateMatrix();
      this._streamMesh.setMatrixAt(i, this._streamDummy.matrix);
    }
    if (count > 0) {
      this._streamMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Get wind force at a position (for external use like rocket deflection)
   */
  getWindAt(position) {
    _tmpForce.set(0, 0, 0);
    for (const fan of this.fans) {
      const dx = position.x - fan.position.x;
      const dz = position.z - fan.position.z;
      const horizontalDist = Math.sqrt(dx * dx + dz * dz);
      if (horizontalDist > fan.radius * 1.5) continue;

      if (fan.isFloor) {
        if (position.y < fan.position.y || position.y > fan.position.y + fan.streamHeight) continue;
      } else {
        if (position.y > fan.position.y || position.y < fan.position.y - fan.streamHeight) continue;
      }

      const falloff = 1 - (horizontalDist / (fan.radius * 1.5));
      _tmpForce.y += fan.directionY * fan.strength * falloff * 0.3;
    }
    return _tmpForce;
  }
}
