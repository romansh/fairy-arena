import * as THREE from 'three';
import { createWaterMesh, createDewMesh } from '../utils/ProceduralModels.js';
import { WATER_DAMAGE_PER_SEC, DEW_DAMAGE_PER_SEC, ARENA_RADIUS } from '../constants.js';
import { randRange, pointInCircle } from '../utils/math.js';

export class Hazards {
  constructor(parent) {
    this._parent = parent;
    this._puddles = [];
    this._dewDrops = [];
    this._hazardZones = [];
  }

  _applyToMaterials(object3d, callback) {
    if (!object3d) return;

    const apply = material => {
      if (material) callback(material);
    };

    const applyNode = node => {
      if (!node?.material) return false;
      if (Array.isArray(node.material)) {
        for (const material of node.material) apply(material);
      } else {
        apply(node.material);
      }
      return true;
    };

    if (applyNode(object3d)) return;

    object3d.traverse(node => {
      if (node.isMesh) applyNode(node);
    });
  }

  createPuddles(count) {
    for (let i = 0; i < count; i++) {
      const radius = randRange(2.4, 4.6);
      const mesh = createWaterMesh(radius);
      const p = pointInCircle(0, 0, ARENA_RADIUS - 5);
      mesh.position.set(p.x, 0.02, p.z);

      const puddle = {
        mesh,
        position: new THREE.Vector3(p.x, 0, p.z),
        radius,
        type: 'water',
        damagePerSec: WATER_DAMAGE_PER_SEC,
      };

      this._parent.add(mesh);
      this._puddles.push(puddle);
      this._hazardZones.push(puddle);
    }
  }

  createDewDrops(count) {
    for (let i = 0; i < count; i++) {
      const mesh = createDewMesh();
      const p = pointInCircle(0, 0, ARENA_RADIUS - 3);
      const y = randRange(1.6, 5.5);
      mesh.position.set(p.x, y, p.z);

      const dew = {
        mesh,
        position: new THREE.Vector3(p.x, y, p.z),
        radius: 0.6,
        type: 'dew',
        damagePerSec: DEW_DAMAGE_PER_SEC,
        baseY: y,
        phase: Math.random() * Math.PI * 2,
      };

      this._parent.add(mesh);
      this._dewDrops.push(dew);
      this._hazardZones.push(dew);
    }
  }

  update(dt, time) {
    // animate water ripples
    for (const p of this._puddles) {
      const opacity = 0.58 + Math.sin(time * 2 + p.position.x) * 0.12;
      this._applyToMaterials(p.mesh, material => {
        material.transparent = true;
        material.opacity = opacity;
      });
      p.mesh.rotation.y += dt * 0.25;
    }

    // animate dew drops (gentle bob)
    for (const d of this._dewDrops) {
      d.phase += dt * 1.5;
      d.mesh.position.y = d.baseY + Math.sin(d.phase) * 0.05;
      d.position.y = d.mesh.position.y;
    }
  }

  checkDamage(entity, dt) {
    let totalDamage = 0;
    let inHazard = false;

    // puddles
    for (const p of this._puddles) {
      const dx = entity.position.x - p.position.x;
      const dz = entity.position.z - p.position.z;
      const dist2d = Math.sqrt(dx * dx + dz * dz);
      if (dist2d < p.radius && entity.position.y < 0.5) {
        totalDamage += p.damagePerSec * dt;
        inHazard = true;
      }
    }

    // dew drops
    for (const d of this._dewDrops) {
      const dist = entity.position.distanceTo(d.position);
      if (dist < d.radius + entity.radius) {
        totalDamage += d.damagePerSec * dt;
        inHazard = true;
      }
    }

    return { damage: totalDamage, inHazard };
  }

  getHazardZones() {
    return this._hazardZones;
  }

  addRipple(position) {
    // visual ripple effect on nearby puddles
    for (const p of this._puddles) {
      const dx = position.x - p.position.x;
      const dz = position.z - p.position.z;
      if (Math.sqrt(dx * dx + dz * dz) < p.radius + 3) {
        this._applyToMaterials(p.mesh, material => {
          material.transparent = true;
          material.opacity = 0.95;
        });
        if (p.mesh?.scale?.setScalar) p.mesh.scale.setScalar(1.08);
      }
    }
  }
}
