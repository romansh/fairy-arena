import * as THREE from 'three';
import { ARENA_RADIUS, ARENA_HEIGHT } from '../constants.js';
import { getArenaMaxRadiusAtHeight } from '../core/Physics.js';

const _tmpForce = new THREE.Vector3();
const _tmpDiff = new THREE.Vector3();

/**
 * Fan ventilators on floor and ceiling that create visible air streams.
 * Floor fans push up; ceiling fans push down.
 * Bubbles rise from floor fans, pop on ceiling or on entity contact.
 */
export class WindSystem {
  constructor(scene) {
    this.scene = scene;
    this.fans = [];
    this.bubbles = [];
    this._time = 0;
    this._bubbleSpawnTimer = 0;
    this._streamParticles = [];
    this._liftMultiplier = 1.45;

    // Shared geometries — larger fans for visibility (item 17)
    this._fanGeo = new THREE.CylinderGeometry(2.2, 2.2, 0.5, 16);
    this._fanBladeMat = new THREE.MeshStandardMaterial({
      color: 0x667788,
      metalness: 0.8,
      roughness: 0.2,
      flatShading: true,
    });
    this._fanGlowMat = new THREE.MeshBasicMaterial({
      color: 0x66ccff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Stream particle system (visible wind) — vertical wisps that look like rising streams
    const streamGeo = new THREE.PlaneGeometry(0.08, 0.6);
    const streamMat = new THREE.MeshBasicMaterial({
      color: 0xcceeFF,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this._streamMesh = new THREE.InstancedMesh(streamGeo, streamMat, 600);
    this._streamMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._streamMesh.count = 0;
    this._streamMesh.frustumCulled = false;
    this._streamDummy = new THREE.Object3D();
    scene.add(this._streamMesh);

    // Bubble instanced mesh
    const bubbleGeo = new THREE.SphereGeometry(1, 10, 8);
    const bubbleMat = new THREE.MeshPhysicalMaterial({
      color: 0xcceeFF,
      transparent: true,
      opacity: 0.35,
      roughness: 0.05,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      depthWrite: false,
    });
    this._bubbleMeshPool = [];
    this._bubbleGeo = bubbleGeo;
    this._bubbleMat = bubbleMat;

    // Bubble highlight ring
    this._bubbleRingGeo = new THREE.TorusGeometry(1, 0.03, 6, 16);
    this._bubbleRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  }

  setRuntimeTuning(tuning = {}) {
    const lift = Number.isFinite(tuning.fanLift) ? tuning.fanLift : 1.45;
    this._liftMultiplier = lift;
    for (const fan of this.fans) {
      fan.strength = fan.baseStrength * lift;
    }
  }

  getRuntimeStats() {
    return {
      liftMultiplier: this._liftMultiplier,
      strongestFan: this.fans.reduce((maxStrength, fan) => Math.max(maxStrength, fan.strength), 0),
    };
  }

  create(floorFanCount = 5, ceilingFanCount = 3) {
    // Floor fans
    for (let i = 0; i < floorFanCount; i++) {
      const angle = (i / floorFanCount) * Math.PI * 2 + Math.random() * 0.5;
      const r = 6 + Math.random() * (ARENA_RADIUS - 10);
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      this._createFan(x, 0, z, 1, 8 + Math.random() * 4); // direction up, strength
    }

    // Ceiling fans
    const maxCeilingFanRadius = Math.max(6, getArenaMaxRadiusAtHeight(12.4, 3.05) - 0.35);
    for (let i = 0; i < ceilingFanCount; i++) {
      const angle = (i / ceilingFanCount) * Math.PI * 2 + Math.random() * 0.8;
      const r = 4 + Math.random() * Math.max(0.1, maxCeilingFanRadius - 4);
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      const targetY = Math.min(ARENA_HEIGHT - 1, 16 + (1 - r / ARENA_RADIUS) * 3);
      const y = this._getMaxCeilingFanY(r, 2.6, targetY);
      this._createFan(x, y, z, -1, 6 + Math.random() * 3); // direction down
    }
  }

  _getMaxCeilingFanY(radialDistance, collisionRadius, preferredY) {
    let low = 12;
    let high = Math.min(ARENA_HEIGHT - 1, preferredY);
    const neededRadius = radialDistance;
    for (let i = 0; i < 18; i++) {
      const mid = (low + high) * 0.5;
      const allowedRadius = getArenaMaxRadiusAtHeight(mid, collisionRadius + 0.45);
      if (allowedRadius >= neededRadius) {
        low = mid;
      } else {
        high = mid;
      }
    }
    return Math.max(12.4, low - 0.35);
  }

  _createFan(x, y, z, directionY, strength) {
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const mount = new THREE.Mesh(
      new THREE.CylinderGeometry(2.45, 2.65, 0.2, 20),
      new THREE.MeshStandardMaterial({ color: 0x465564, metalness: 0.55, roughness: 0.5, flatShading: true }),
    );
    mount.position.y = directionY > 0 ? 0.14 : -0.14;
    mount.renderOrder = 3;
    group.add(mount);

    // Fan housing
    const housing = new THREE.Mesh(this._fanGeo, this._fanBladeMat);
    if (directionY < 0) housing.rotation.x = Math.PI; // flip ceiling fans
    housing.position.y = directionY > 0 ? 0.52 : -0.52;
    housing.renderOrder = 4;
    group.add(housing);

    // Glowing center — brighter for visibility
    const glow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 0.7, 0.55, 8),
      this._fanGlowMat.clone(),
    );
    glow.position.y = directionY > 0 ? 0.52 : -0.52;
    glow.renderOrder = 5;
    group.add(glow);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.45, 0.12, 10, 28),
      new THREE.MeshBasicMaterial({
        color: 0x8de7ff,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = directionY > 0 ? 0.8 : -0.8;
    halo.renderOrder = 5;
    group.add(halo);

    // Fan blades (visual spinning) — larger
    const bladeGroup = new THREE.Group();
    const bladeGeo = new THREE.BoxGeometry(1.7, 0.06, 0.28);
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x99aabb, metalness: 0.6, roughness: 0.3, flatShading: true });
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(bladeGeo, bladeMat);
      blade.rotation.y = (i / 4) * Math.PI * 2;
      bladeGroup.add(blade);
    }
    bladeGroup.position.y = directionY > 0 ? 0.82 : -0.82;
    group.add(bladeGroup);

    const cage = new THREE.Mesh(
      new THREE.TorusGeometry(2.05, 0.08, 8, 24),
      new THREE.MeshStandardMaterial({ color: 0x9bb9c8, metalness: 0.72, roughness: 0.28, flatShading: true }),
    );
    cage.rotation.x = Math.PI / 2;
    cage.position.y = directionY > 0 ? 0.86 : -0.86;
    group.add(cage);

    this.scene.add(group);

    const fan = {
      mesh: group,
      bladeGroup,
      position: new THREE.Vector3(x, y, z),
      directionY,
      strength,
      baseStrength: strength,
      radius: 2.5, // affect radius
      collisionRadius: 2.15,
      collisionHeight: directionY > 0 ? 1.45 : 1.55,
      topCoreRadius: directionY > 0 ? 1.48 : 1.12,
      topSurfaceY: directionY > 0 ? 0.96 : y,
      bottomCoreY: directionY > 0 ? 0 : y - 0.98,
      streamHeight: directionY > 0 ? 12 : 8, // how far the stream reaches
      spinSpeed: 3 + Math.random() * 2,
      isFloor: directionY > 0,
    };
    this.fans.push(fan);
    return fan;
  }

  update(dt, entities, particles) {
    this._time += dt;
    this._bubbleSpawnTimer -= dt;

    // Spin fan blades
    for (const fan of this.fans) {
      fan.bladeGroup.rotation.y += dt * fan.spinSpeed;
      // Pulsing glow
      const glowChild = fan.mesh.children[1];
      if (glowChild?.material) {
        glowChild.material.opacity = 0.2 + Math.sin(this._time * 2 + fan.position.x) * 0.1;
      }
      const haloChild = fan.mesh.children[2];
      if (haloChild?.material) {
        haloChild.material.opacity = 0.25 + Math.sin(this._time * 2.4 + fan.position.z) * 0.12;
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

    // Spawn bubbles from floor fans — less frequent, bigger
    if (this._bubbleSpawnTimer <= 0) {
      this._bubbleSpawnTimer = 2.5 + Math.random() * 3.5; // much rarer
      const floorFans = this.fans.filter(f => f.isFloor);
      if (floorFans.length > 0) {
        const fan = floorFans[Math.floor(Math.random() * floorFans.length)];
        this._spawnBubble(fan);
      }
    }

    // Update bubbles
    this._updateBubbles(dt, entities, particles);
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
    // Emit new stream particles — high density for visible stream effect
    for (const fan of this.fans) {
      if (Math.random() > dt * 35) continue; // ~35 per second per fan
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * fan.radius * 0.8;
      this._streamParticles.push({
        x: fan.position.x + Math.cos(angle) * r,
        y: fan.position.y + fan.directionY * 1.15,
        z: fan.position.z + Math.sin(angle) * r,
        vy: fan.directionY * (3 + Math.random() * 4),
        life: 2.0 + Math.random() * 1.0,
        maxLife: 3.0,
        drift: 0.15 + Math.random() * 0.2,
        driftPhase: Math.random() * Math.PI * 2,
      });
    }

    // Update and cull
    let write = 0;
    for (let i = 0; i < this._streamParticles.length; i++) {
      const p = this._streamParticles[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.y += p.vy * dt;
      p.x += Math.sin(this._time * 2 + p.driftPhase) * p.drift * dt;
      p.z += Math.cos(this._time * 2 + p.driftPhase + 1) * p.drift * dt;
      this._streamParticles[write++] = p;
    }
    this._streamParticles.length = Math.min(write, 600);

    // Sync to instanced mesh
    const count = this._streamParticles.length;
    this._streamMesh.count = count;
    for (let i = 0; i < count; i++) {
      const p = this._streamParticles[i];
      const alpha = p.life / p.maxLife;
      this._streamDummy.position.set(p.x, p.y, p.z);
      // Random-ish Y-rotation per particle so they don't all face the same way
      this._streamDummy.rotation.set(0, p.driftPhase, 0);
      const stretch = 1.0 + (1 - alpha) * 2.0; // elongate as they age
      const width = 0.6 + alpha * 0.6;
      this._streamDummy.scale.set(width, stretch, width);
      this._streamDummy.updateMatrix();
      this._streamMesh.setMatrixAt(i, this._streamDummy.matrix);
    }
    if (count > 0) {
      this._streamMesh.instanceMatrix.needsUpdate = true;
    }
  }

  _spawnBubble(fan) {
    const offsetAngle = Math.random() * Math.PI * 2;
    const offsetR = Math.random() * fan.radius * 0.5;
    const x = fan.position.x + Math.cos(offsetAngle) * offsetR;
    const z = fan.position.z + Math.sin(offsetAngle) * offsetR;
    const radius = 0.35 + Math.random() * 0.15; // ~half fairy size (fairy radius 0.42)

    const group = new THREE.Group();
    const sphere = new THREE.Mesh(this._bubbleGeo, this._bubbleMat.clone());
    sphere.scale.setScalar(radius);
    group.add(sphere);

    // Specular highlight
    const ring = new THREE.Mesh(this._bubbleRingGeo, this._bubbleRingMat);
    ring.scale.setScalar(radius * 0.8);
    ring.rotation.x = Math.random() * Math.PI;
    group.add(ring);

    group.position.set(x, fan.position.y + 0.5, z);
    this.scene.add(group);

    this.bubbles.push({
      mesh: group,
      position: new THREE.Vector3(x, fan.position.y + 0.5, z),
      radius,
      vy: 1.8 + Math.random() * 1.0,
      drift: 0.2 + Math.random() * 0.3,
      driftPhase: Math.random() * Math.PI * 2,
      life: 10 + Math.random() * 5,
      pushForce: 16 + Math.random() * 8, // strong push on pop
    });
  }

  _updateBubbles(dt, entities, particles) {
    let write = 0;
    for (let i = 0; i < this.bubbles.length; i++) {
      const bubble = this.bubbles[i];
      bubble.life -= dt;

      // Rise
      bubble.position.y += bubble.vy * dt;
      bubble.position.x += Math.sin(this._time * 1.2 + bubble.driftPhase) * bubble.drift * dt;
      bubble.position.z += Math.cos(this._time * 1.0 + bubble.driftPhase + 2) * bubble.drift * dt;
      bubble.mesh.position.copy(bubble.position);

      // Wobble visual
      const wobble = 1 + Math.sin(this._time * 3 + bubble.driftPhase) * 0.08;
      bubble.mesh.children[0].scale.set(
        bubble.radius * wobble,
        bubble.radius / wobble,
        bubble.radius * wobble,
      );

      let popped = false;

      // Pop on ceiling
      if (bubble.position.y >= ARENA_HEIGHT - 1 || bubble.life <= 0) {
        popped = true;
      }

      // Pop on entity contact
      if (!popped) {
        for (const entity of entities) {
          if (entity.isDead || entity.gameState !== 'active') continue;
          _tmpDiff.subVectors(entity.position, bubble.position);
          const dist = _tmpDiff.length();
          if (dist < bubble.radius + entity.radius) {
            // Push entity away
            if (dist > 0.01) _tmpDiff.normalize();
            else _tmpDiff.set(0, 1, 0);
            _tmpDiff.y = Math.max(_tmpDiff.y, 0.3); // always some upward push
            entity.velocity.addScaledVector(_tmpDiff, bubble.pushForce);
            entity.knockbackTimer = Math.max(entity.knockbackTimer || 0, 0.25);
            popped = true;
            break;
          }
        }
      }

      if (popped) {
        // Pop effect
        if (particles) {
          particles.emit('bubblePop', bubble.position, { count: 8, scale: 0.8 });
        }
        this.scene.remove(bubble.mesh);
        bubble.mesh.children.forEach(c => { if (c.geometry) c.geometry.dispose(); });
        continue;
      }

      this.bubbles[write++] = bubble;
    }
    this.bubbles.length = write;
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
