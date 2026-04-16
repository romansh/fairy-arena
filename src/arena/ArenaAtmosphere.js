import * as THREE from 'three';
import { ARENA_RADIUS, ARENA_HEIGHT } from '../constants.js';

/**
 * AAA-tier visual atmosphere: neon energy rings, pollen storms, aurora effects.
 * Designed to make the arena visually striking and memorable.
 */
export class ArenaAtmosphere {
  constructor(scene) {
    this.scene = scene;
    this._time = 0;
    this._rings = [];
    this._pollenParticles = [];
    this._auroraPlanes = [];

    this._createEnergyRings();
    this._createPollenSystem();
    this._createAuroraBorealis();
    this._createFloorGlow();
  }

  /**
   * Rotating neon energy rings inside the dome - gives sci-fi greenhouse feel
   */
  _createEnergyRings() {
    const ringColors = [0x00ffaa, 0xff00ff, 0x00ccff, 0xffaa00];
    const ringHeights = [5, 9, 13, 16];

    for (let i = 0; i < 4; i++) {
      const r = ARENA_RADIUS - 3 - i * 1.5;
      const geo = new THREE.TorusGeometry(r, 0.04, 6, 48);
      const mat = new THREE.MeshBasicMaterial({
        color: ringColors[i],
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(geo, mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = ringHeights[i];
      ring.userData.baseY = ringHeights[i];
      ring.userData.speed = 0.1 + i * 0.05;
      ring.userData.phase = i * Math.PI * 0.5;
      this.scene.add(ring);
      this._rings.push(ring);
    }
  }

  /**
   * Golden pollen particles drifting across the arena
   */
  _createPollenSystem() {
    const count = 80;
    const geo = new THREE.SphereGeometry(0.03, 4, 3);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffdd44,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this._pollenMesh = new THREE.InstancedMesh(geo, mat, count);
    this._pollenMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._pollenMesh.frustumCulled = false;
    this._pollenDummy = new THREE.Object3D();

    this._pollenData = [];
    for (let i = 0; i < count; i++) {
      this._pollenData.push({
        x: (Math.random() - 0.5) * ARENA_RADIUS * 2,
        y: 1 + Math.random() * (ARENA_HEIGHT - 2),
        z: (Math.random() - 0.5) * ARENA_RADIUS * 2,
        vx: (Math.random() - 0.5) * 0.8,
        vy: 0.2 + Math.random() * 0.5,
        vz: (Math.random() - 0.5) * 0.8,
        phase: Math.random() * Math.PI * 2,
        size: 0.5 + Math.random() * 0.5,
      });
    }
    this.scene.add(this._pollenMesh);
  }

  /**
   * Aurora borealis ribbons near the ceiling - magical atmosphere
   */
  _createAuroraBorealis() {
    const colors = [0x00ff88, 0x4488ff, 0xff44ff];
    for (let i = 0; i < 3; i++) {
      const width = ARENA_RADIUS * 1.2;
      const geo = new THREE.PlaneGeometry(width, 3, 20, 1);
      const mat = new THREE.MeshBasicMaterial({
        color: colors[i],
        transparent: true,
        opacity: 0.06,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const plane = new THREE.Mesh(geo, mat);
      plane.position.y = ARENA_HEIGHT - 2 - i * 0.5;
      plane.rotation.y = (i / 3) * Math.PI * 2;
      plane.userData.phase = i * 2.0;
      this.scene.add(plane);
      this._auroraPlanes.push(plane);
    }
  }

  /**
   * Subtle glow on the floor from below
   */
  _createFloorGlow() {
    const floorGlow = new THREE.Mesh(
      new THREE.CircleGeometry(ARENA_RADIUS * 0.8, 32),
      new THREE.MeshBasicMaterial({
        color: 0x115522,
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    floorGlow.rotation.x = -Math.PI / 2;
    floorGlow.position.y = 0.05;
    this._floorGlow = floorGlow;
    this.scene.add(floorGlow);
  }

  update(dt, chaosLevel = 0) {
    this._time += dt;

    // Energy rings rotate and breathe
    for (const ring of this._rings) {
      ring.rotation.z += dt * ring.userData.speed;
      ring.position.y = ring.userData.baseY + Math.sin(this._time * 0.5 + ring.userData.phase) * 0.8;
      ring.material.opacity = 0.12 + Math.sin(this._time * 0.8 + ring.userData.phase) * 0.08 + chaosLevel * 0.1;
    }

    // Pollen drifts
    for (let i = 0; i < this._pollenData.length; i++) {
      const p = this._pollenData[i];
      p.x += p.vx * dt + Math.sin(this._time * 0.3 + p.phase) * 0.3 * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt + Math.cos(this._time * 0.4 + p.phase) * 0.3 * dt;

      // Wrap around
      if (p.y > ARENA_HEIGHT - 1) { p.y = 1; p.x = (Math.random() - 0.5) * ARENA_RADIUS * 2; p.z = (Math.random() - 0.5) * ARENA_RADIUS * 2; }
      const r = Math.sqrt(p.x * p.x + p.z * p.z);
      if (r > ARENA_RADIUS - 2) { p.x *= 0.5; p.z *= 0.5; }

      const alpha = 0.4 + Math.sin(this._time * 2 + p.phase) * 0.3;
      this._pollenDummy.position.set(p.x, p.y, p.z);
      this._pollenDummy.scale.setScalar(p.size * (0.6 + alpha * 0.4));
      this._pollenDummy.updateMatrix();
      this._pollenMesh.setMatrixAt(i, this._pollenDummy.matrix);
    }
    this._pollenMesh.instanceMatrix.needsUpdate = true;

    // Aurora ribbons wave
    for (const plane of this._auroraPlanes) {
      plane.rotation.y += dt * 0.08;
      plane.material.opacity = 0.04 + Math.sin(this._time * 0.3 + plane.userData.phase) * 0.03 + chaosLevel * 0.04;
      // Wave geometry
      const positions = plane.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i);
        positions.setY(i, Math.sin(x * 0.3 + this._time * 0.8 + plane.userData.phase) * 1.2);
      }
      positions.needsUpdate = true;
    }

    // Floor glow pulses with chaos
    if (this._floorGlow) {
      this._floorGlow.material.opacity = 0.05 + chaosLevel * 0.08 + Math.sin(this._time * 0.4) * 0.02;
    }
  }
}
