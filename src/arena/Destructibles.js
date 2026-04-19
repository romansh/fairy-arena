import * as THREE from 'three';
import { randRange } from '../utils/math.js';

export class Destructibles {
  constructor(parent) {
    this._parent = parent;
    this._loosePetals = [];
    this._respawnQueue = [];
  }

  clear() {
    for (const petal of this._loosePetals) {
      this._parent.remove(petal);
      petal.geometry?.dispose?.();
      petal.material?.dispose?.();
    }
    for (const entry of this._respawnQueue) {
      if (entry?.petal) entry.petal.visible = true;
    }
    this._loosePetals.length = 0;
    this._respawnQueue.length = 0;
    this._flowers = [];
  }

  create(flowers) {
    this.clear();
    // petals are already part of flower meshes, we track them for destruction
    this._flowers = flowers;
  }

  handleExplosion(point, radius, force) {
    if (!this._flowers) return;

    for (const f of this._flowers) {
      const d = point.distanceTo(f.mesh.position);
      if (d > radius * 2) continue;

      // detach some petals
      const petals = [];
      f.mesh.traverse(child => {
        if (child.userData?.isPetal && child.visible) petals.push(child);
      });

      const petalCount = Math.min(petals.length, Math.ceil(force * 0.5));
      for (let i = 0; i < petalCount; i++) {
        const petal = petals[i];
        if (!petal.visible) continue;
        petal.visible = false;

        // create loose physics petal
        const geo = new THREE.PlaneGeometry(0.2, 0.4);
        const petalColor = petal.material ? (Array.isArray(petal.material) ? petal.material[0].color : petal.material.color) : 0xffffff;
        const mat = new THREE.MeshStandardMaterial({
          color: petalColor,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
        });
        const loose = new THREE.Mesh(geo, mat);

        // get world position of original petal
        const worldPos = new THREE.Vector3();
        petal.getWorldPosition(worldPos);
        loose.position.copy(worldPos);

        // explosion velocity
        const dir = new THREE.Vector3().subVectors(worldPos, point).normalize();
        dir.y += 0.5;
        dir.normalize();

        loose.userData.velocity = dir.multiplyScalar(force * randRange(0.3, 0.8));
        loose.userData.rotSpeed = new THREE.Vector3(randRange(-5, 5), randRange(-5, 5), randRange(-5, 5));
        loose.userData.life = 3 + randRange(0, 2);

        // schedule respawn
        this._respawnQueue.push({ petal, time: performance.now() + 30000 + randRange(0, 30000) });

        this._parent.add(loose);
        this._loosePetals.push(loose);
      }
    }
  }

  update(dt) {
    // update loose petals
    for (let i = this._loosePetals.length - 1; i >= 0; i--) {
      const p = this._loosePetals[i];
      const vel = p.userData.velocity;
      const rot = p.userData.rotSpeed;

      vel.y -= 3 * dt; // light gravity for petals
      vel.multiplyScalar(0.98); // air resistance
      p.position.addScaledVector(vel, dt);
      p.rotation.x += rot.x * dt;
      p.rotation.y += rot.y * dt;
      p.rotation.z += rot.z * dt;

      p.userData.life -= dt;
      p.material.opacity = Math.max(0, p.userData.life / 2);

      if (p.position.y < 0) {
        p.position.y = 0;
        vel.y = 0;
        vel.x *= 0.3;
        vel.z *= 0.3;
      }

      if (p.userData.life <= 0) {
        this._parent.remove(p);
        p.geometry.dispose();
        p.material.dispose();
        this._loosePetals.splice(i, 1);
      }
    }

    // respawn petals
    const now = performance.now();
    for (let i = this._respawnQueue.length - 1; i >= 0; i--) {
      if (now >= this._respawnQueue[i].time) {
        this._respawnQueue[i].petal.visible = true;
        this._respawnQueue.splice(i, 1);
      }
    }
  }
}
