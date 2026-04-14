import * as THREE from 'three';

const _toTarget = new THREE.Vector3();
const _segmentDrift = new THREE.Vector3();
const _swirl = new THREE.Vector3();

function createSegmentMesh(radius) {
  const group = new THREE.Group();

  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(1, 18, 18),
    new THREE.MeshBasicMaterial({
      color: 0x59d8ff,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  shell.scale.setScalar(radius);
  group.add(shell);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.75, radius * 0.09, 10, 28),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  ring.rotation.x = Math.PI * 0.5;
  group.add(ring);

  return group;
}

export class CloudMonster {
  constructor(scene) {
    this.type = 'cloud';
    this.scene = scene;
    this.position = new THREE.Vector3(0, 9.2, 0);
    this.velocity = new THREE.Vector3();
    this.radius = 0.82;
    this.segmentRadius = 0.68;
    this.tailSpacing = 1.45;
    this.baseSpeed = 23.04; // doubled from 11.52
    this.speed = this.baseSpeed;
    this.health = 320;
    this.maxHealth = 320;
    this.spawnTime = performance.now();
    this._targetId = null;

    this.mesh = new THREE.Group();

    const coreGeo = new THREE.SphereGeometry(1, 28, 28);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0x84f7ff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.coreMesh = new THREE.Mesh(coreGeo, coreMat);
    this.mesh.add(this.coreMesh);

    const haloGeo = new THREE.SphereGeometry(1, 20, 20);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x1bc4ff,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      wireframe: true,
    });
    this.haloMesh = new THREE.Mesh(haloGeo, haloMat);
    this.mesh.add(this.haloMesh);

    const beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.1, 1),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.beaconMesh = beacon;
    this.mesh.add(beacon);

    this.mesh.position.copy(this.position);
    this.scene.add(this.mesh);

    this.tail = [];
  }

  isActive() {
    return this.health > 0;
  }

  getDangerNodes() {
    const nodes = [{ position: this.position, radius: this.radius }];
    for (const node of this.tail) {
      nodes.push({ position: node.segmentPosition, radius: this.segmentRadius });
    }
    return nodes;
  }

  takeHit(amount, explosionPosition = null) {
    if (!this.isActive()) return false;

    this.health = Math.max(0, this.health - amount);
    this.speed = Math.min(16.4, this.speed + 0.28);
    if (explosionPosition) {
      _segmentDrift.subVectors(this.position, explosionPosition);
      if (_segmentDrift.lengthSq() > 0.0001) {
        _segmentDrift.normalize();
        this.velocity.addScaledVector(_segmentDrift, 4.1);
      }
    }
    return true;
  }

  update(dt, player, bots) {
    if (!this.isActive()) {
      this.mesh.visible = false;
      return { consumedPlayer: false, capturedBots: 0, tailCount: this.tail.length };
    }

    this.mesh.visible = true;
    const age = (performance.now() - this.spawnTime) / 1000;
    const aggression = THREE.MathUtils.clamp(age / 3.2, 0.78, 1.25);
    const captureScale = THREE.MathUtils.clamp((age - 0.8) / 5.4, 0.58, 1);
    const bob = Math.sin(performance.now() * 0.0018) * 0.7;
    let desiredY = this.position.y;

    const candidates = [];
    if (player && !player.isDead && player.gameState === 'active') candidates.push(player);
    for (const bot of bots) {
      if (!bot.isDead && bot.gameState === 'active') candidates.push(bot);
    }

    if (candidates.length > 0) {
      let target = candidates[0];
      let bestScore = Infinity;
      for (const entity of candidates) {
        const entityDist = this.position.distanceTo(entity.position);
        const isBot = entity.type === 'bot';
        const keepBias = entity.id === this._targetId ? -1.2 : 0;
        const altitudePenalty = Math.abs(entity.position.y - this.position.y) * 0.2;
        const botBias = isBot ? -1.4 : 0.6;
        const score = entityDist + altitudePenalty + botBias + keepBias;
        if (score < bestScore) {
          bestScore = score;
          target = entity;
        }
      }
      this._targetId = target.id;

      _toTarget.copy(target.position);
      _toTarget.x *= 0.94;
      _toTarget.z *= 0.94;
      desiredY = THREE.MathUtils.clamp(target.position.y + Math.sin(performance.now() * 0.002 + target.id) * 0.5, 4.4, 16.2);
      _toTarget.sub(this.position);
      _toTarget.y = THREE.MathUtils.clamp((desiredY - this.position.y) * 2.3, -6.4, 6.4);

      if (_toTarget.lengthSq() > 0.0001) {
        _toTarget.normalize();
        _swirl.set(-_toTarget.z, 0, _toTarget.x).multiplyScalar(0.08 + aggression * 0.06);
        const chaseSpeed = (this.speed + Math.min(this.tail.length * 0.18, 1.8)) * (1.04 + aggression * 0.48);
        this.velocity.lerp(
          _toTarget.multiplyScalar(chaseSpeed).add(_swirl),
          Math.min(1, dt * (3.4 + aggression * 1.9)),
        );
      }
    } else {
      this._targetId = null;
      this.velocity.multiplyScalar(Math.pow(0.8, dt * 60));
    }

    this.position.addScaledVector(this.velocity, dt);
    this.position.y = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(this.position.y, desiredY, Math.min(1, dt * (2.4 + aggression))) + bob * dt * 2.2,
      4.8,
      15.8,
    );

    const radial = Math.hypot(this.position.x, this.position.z);
    const maxRadius = 19.8;
    if (radial > maxRadius) {
      const scale = maxRadius / radial;
      this.position.x *= scale;
      this.position.z *= scale;
      this.velocity.multiplyScalar(0.78);
    }

    let consumedPlayer = false;
    let capturedBots = 0;
    for (const entity of candidates) {
      if (entity === player) {
        if (this._touchesDanger(entity.position, entity.radius, captureScale)) {
          consumedPlayer = true;
        }
        continue;
      }

      if (this._touchesDanger(entity.position, entity.radius, captureScale)) {
        this.captureBot(entity);
        capturedBots++;
      }
    }

    this._updateTail(dt);
    this._updateVisuals(dt);
    return { consumedPlayer, capturedBots, tailCount: this.tail.length };
  }

  captureBot(bot) {
    if (!bot || bot.isDead || bot.gameState !== 'active') return;

    bot.gameState = 'cloud-tail';
    bot.velocity.set(0, 0, 0);
    bot.momentum = 0;
    bot.targetEntity = null;
    bot.activeRocket = null;
    bot._cloudOrbitPhase = Math.random() * Math.PI * 2;

    if (bot.mesh?.userData?.bodyMat) {
      bot.mesh.userData.bodyMat.color.setHex(0x8fffff);
      bot.mesh.userData.bodyMat.emissive.setHex(0x22d6ff);
      bot.mesh.userData.bodyMat.emissiveIntensity = 0.42;
    }
    if (bot.mesh) bot.mesh.visible = true;

    const segmentMesh = createSegmentMesh(this.segmentRadius);
    this.scene.add(segmentMesh);
    this.tail.push({
      bot,
      segmentMesh,
      segmentPosition: bot.position.clone(),
    });

    this.radius = Math.min(4.2, this.radius + 0.05);
    this.speed = Math.min(12.0, this.speed + 0.05);
  }

  _touchesDanger(position, radius, captureScale = 1) {
    const headVerticalRange = this.radius * captureScale * 2.1 + radius * 1.4;
    const headPlanarRange = this.radius * captureScale + radius * 0.72;
    const headPlanarDistance = Math.hypot(position.x - this.position.x, position.z - this.position.z);
    if (headPlanarDistance < headPlanarRange && Math.abs(position.y - this.position.y) < headVerticalRange) return true;
    for (const node of this.tail) {
      const tailPlanarDistance = Math.hypot(position.x - node.segmentPosition.x, position.z - node.segmentPosition.z);
      const tailVerticalRange = this.segmentRadius * captureScale * 1.9 + radius * 1.2;
      if (tailPlanarDistance < this.segmentRadius * captureScale + radius * 0.7 && Math.abs(position.y - node.segmentPosition.y) < tailVerticalRange) return true;
    }
    return false;
  }

  _updateTail(dt) {
    let anchor = this.position;
    for (let i = 0; i < this.tail.length; i++) {
      const node = this.tail[i];
      _segmentDrift.subVectors(anchor, node.segmentPosition);
      const distance = _segmentDrift.length();
      if (distance > 0.0001) {
        const desiredDistance = i === 0 ? this.radius + this.segmentRadius + 0.2 : this.tailSpacing;
        const pull = Math.max(0, distance - desiredDistance);
        _segmentDrift.normalize();
        node.segmentPosition.addScaledVector(_segmentDrift, pull * Math.min(1, dt * 6.8));
        if (distance > desiredDistance) {
          node.segmentPosition.addScaledVector(_segmentDrift, dt * 2.2);
        }
      }

      const orbitAngle = performance.now() * 0.0022 + node.bot._cloudOrbitPhase;
      const orbitRadius = this.segmentRadius * 0.36;
      node.bot.position.set(
        node.segmentPosition.x + Math.cos(orbitAngle) * orbitRadius,
        node.segmentPosition.y + Math.sin(orbitAngle * 1.6) * orbitRadius,
        node.segmentPosition.z + Math.sin(orbitAngle) * orbitRadius,
      );
      node.bot.velocity.set(0, 0, 0);
      node.bot.facingYaw += dt * 1.8;
      node.bot.lookPitch = Math.sin(orbitAngle * 2.0) * 0.3;
      node.bot.syncMesh();

      node.segmentMesh.position.copy(node.segmentPosition);
      node.segmentMesh.rotation.y += dt * (0.8 + i * 0.05);
      node.segmentMesh.rotation.x += dt * 0.35;
      anchor = node.segmentPosition;
    }
  }

  _updateVisuals(dt) {
    const pulse = 1 + Math.sin(performance.now() * 0.007) * 0.08;
    this.coreMesh.scale.setScalar(this.radius * pulse);
    this.haloMesh.scale.setScalar(this.radius * 1.45);
    this.beaconMesh.scale.setScalar(this.radius * 0.36 * (1.1 + this.tail.length * 0.015));
    this.haloMesh.rotation.y += dt * 0.9;
    this.haloMesh.rotation.x += dt * 0.45;
    this.beaconMesh.rotation.x += dt * 0.8;
    this.beaconMesh.rotation.y -= dt * 0.55;
    this.mesh.position.copy(this.position);
  }
}
