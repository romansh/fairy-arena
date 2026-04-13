import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FAIRY_RADIUS, COLOR_PLAYER, COLOR_BOTS, COLOR_ROCKET, COLOR_NECTAR, COLOR_WATER } from '../constants.js';
import { createModelInstance } from '../assets/ModelLibrary.js';

const _shared = {};

function getSharedGeo(key, factory) {
  if (!_shared[key]) _shared[key] = factory();
  return _shared[key];
}

export function createFairyMesh(color = COLOR_PLAYER) {
  const loaded = createModelInstance('fairy');
  if (loaded) {
    applyFairyColor(loaded, color);
    return loaded;
  }

  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.2,
    roughness: 0.55,
    flatShading: true,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xfff0eb, roughness: 0.75, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x2d1b3d, roughness: 0.4, flatShading: true });

  const torsoGeo = getSharedGeo('fairyTorso', () => new THREE.OctahedronGeometry(FAIRY_RADIUS * 1.05, 0));
  const torso = new THREE.Mesh(torsoGeo, bodyMat);
  torso.name = 'fairyTorso';
  torso.scale.set(0.95, 1.2, 0.8);
  torso.castShadow = true;
  group.add(torso);

  const pelvisGeo = getSharedGeo('fairyPelvis', () => new THREE.CylinderGeometry(FAIRY_RADIUS * 0.33, FAIRY_RADIUS * 0.45, FAIRY_RADIUS * 0.75, 6));
  const pelvis = new THREE.Mesh(pelvisGeo, bodyMat);
  pelvis.position.y = -FAIRY_RADIUS * 0.7;
  pelvis.castShadow = true;
  group.add(pelvis);

  const headGeo = getSharedGeo('fairyHead', () => new THREE.OctahedronGeometry(FAIRY_RADIUS * 0.62, 0));
  const head = new THREE.Mesh(headGeo, skinMat);
  head.name = 'fairyHead';
  head.position.set(0, FAIRY_RADIUS * 1.15, FAIRY_RADIUS * 0.05);
  head.scale.set(1, 1.1, 0.95);
  head.castShadow = true;
  group.add(head);

  const hairGeo = getSharedGeo('fairyHair', () => new THREE.ConeGeometry(FAIRY_RADIUS * 0.6, FAIRY_RADIUS * 0.95, 6));
  const hair = new THREE.Mesh(hairGeo, bodyMat);
  hair.position.set(0, FAIRY_RADIUS * 1.55, -FAIRY_RADIUS * 0.08);
  hair.rotation.x = 0.15;
  group.add(hair);

  const crownGeo = getSharedGeo('fairyCrown', () => new THREE.ConeGeometry(FAIRY_RADIUS * 0.18, FAIRY_RADIUS * 0.4, 5));
  const crownL = new THREE.Mesh(crownGeo, trimMat);
  crownL.position.set(-FAIRY_RADIUS * 0.18, FAIRY_RADIUS * 1.75, 0);
  group.add(crownL);
  const crownR = crownL.clone();
  crownR.position.x *= -1;
  group.add(crownR);

  const eyeGeo = getSharedGeo('fairyEye', () => new THREE.SphereGeometry(0.045, 5, 4));
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.08, FAIRY_RADIUS * 1.14, FAIRY_RADIUS * 0.53);
  group.add(eyeL);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.08;
  group.add(eyeR);

  const armGeo = getSharedGeo('fairyArm', () => new THREE.CapsuleGeometry(FAIRY_RADIUS * 0.11, FAIRY_RADIUS * 0.55, 2, 5));
  const armL = new THREE.Mesh(armGeo, skinMat);
  armL.position.set(-FAIRY_RADIUS * 0.7, FAIRY_RADIUS * 0.15, 0);
  armL.rotation.z = 0.7;
  group.add(armL);
  const armR = armL.clone();
  armR.position.x *= -1;
  armR.rotation.z *= -1;
  group.add(armR);

  const legGeo = getSharedGeo('fairyLeg', () => new THREE.CapsuleGeometry(FAIRY_RADIUS * 0.09, FAIRY_RADIUS * 0.4, 2, 4));
  const legL = new THREE.Mesh(legGeo, trimMat);
  legL.position.set(-FAIRY_RADIUS * 0.18, -FAIRY_RADIUS * 1.15, 0);
  legL.rotation.z = 0.1;
  group.add(legL);
  const legR = legL.clone();
  legR.position.x *= -1;
  legR.rotation.z *= -1;
  group.add(legR);

  const wingGeo = getSharedGeo('fairyWing', () => new THREE.ConeGeometry(0.42, 1.05, 6, 1, true));
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xf8fdff,
    transparent: true,
    opacity: 0.48,
    emissive: color,
    emissiveIntensity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
    flatShading: true,
  });
  const wingL = new THREE.Mesh(wingGeo, wingMat);
  wingL.name = 'fairyWingL';
  wingL.position.set(-0.4, FAIRY_RADIUS * 0.45, -0.18);
  wingL.rotation.set(0.1, -0.7, 0.45);
  wingL.userData.baseRotZ = 0.3;
  wingL.scale.set(0.95, 1.2, 0.35);
  group.add(wingL);

  const wingR = new THREE.Mesh(wingGeo, wingMat);
  wingR.name = 'fairyWingR';
  wingR.position.set(0.4, FAIRY_RADIUS * 0.45, -0.18);
  wingR.rotation.set(0.1, 0.7, -0.45);
  wingR.userData.baseRotZ = -0.3;
  wingR.scale.set(0.95, 1.2, 0.35);
  group.add(wingR);

  const wandGeo = getSharedGeo('fairyWand', () => new THREE.CylinderGeometry(0.03, 0.03, 0.55, 5));
  const wand = new THREE.Mesh(wandGeo, trimMat);
  wand.position.set(FAIRY_RADIUS * 0.88, FAIRY_RADIUS * 0.1, FAIRY_RADIUS * 0.25);
  wand.rotation.z = -0.4;
  wand.rotation.x = 0.5;
  group.add(wand);

  const starGeo = getSharedGeo('fairyStar', () => new THREE.OctahedronGeometry(FAIRY_RADIUS * 0.16, 0));
  const star = new THREE.Mesh(starGeo, new THREE.MeshStandardMaterial({ color: 0xfff3a1, emissive: 0xffcc55, emissiveIntensity: 0.8, flatShading: true }));
  star.name = 'fairyStar';
  star.position.set(FAIRY_RADIUS * 1.05, FAIRY_RADIUS * 0.34, FAIRY_RADIUS * 0.42);
  group.add(star);

  const glow = new THREE.Mesh(
    getSharedGeo('fairyGlow', () => new THREE.OctahedronGeometry(FAIRY_RADIUS * 0.14, 0)),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, flatShading: true, transparent: true, opacity: 0.85 })
  );
  glow.name = 'fairyGlow';
  glow.position.set(0, FAIRY_RADIUS * 0.2, 0.1);
  group.add(glow);

  group.userData.wings = [wingL, wingR];
  group.userData.glow = glow;
  group.userData.bodyMat = bodyMat;
  group.userData.wingMat = wingMat;
  group.userData.star = star;

  return group;
}

export function createRocketMesh() {
  const loaded = createModelInstance('rocket');
  if (loaded) {
    return loaded;
  }

  const group = new THREE.Group();
  const coneGeo = getSharedGeo('rocketCone', () => new THREE.ConeGeometry(0.18, 0.95, 6));
  const coneMat = getSharedGeo('rocketConeMat', () => new THREE.MeshStandardMaterial({ color: COLOR_ROCKET, emissive: COLOR_ROCKET, emissiveIntensity: 1.2, flatShading: true }));
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.name = 'rocketCone';
  cone.rotation.x = Math.PI / 2;
  cone.castShadow = true;
  group.add(cone);

  const bodyGeo = getSharedGeo('rocketBody', () => new THREE.CylinderGeometry(0.12, 0.16, 0.6, 6));
  const bodyMat = getSharedGeo('rocketBodyMat', () => new THREE.MeshStandardMaterial({ color: 0xffd38a, emissive: 0x663300, emissiveIntensity: 0.25, flatShading: true }));
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.name = 'rocketBody';
  body.rotation.x = Math.PI / 2;
  body.position.z = 0.2;
  body.castShadow = true;
  group.add(body);

  const finGeo = getSharedGeo('rocketFin', () => new THREE.BoxGeometry(0.05, 0.18, 0.28));
  const finMat = getSharedGeo('rocketFinMat', () => new THREE.MeshStandardMaterial({ color: 0xcc4422, emissive: 0x441100, flatShading: true }));
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeo, finMat);
    const angle = (i / 4) * Math.PI * 2;
    fin.position.set(Math.cos(angle) * 0.16, Math.sin(angle) * 0.16, 0.28);
    fin.rotation.y = angle;
    fin.castShadow = true;
    group.add(fin);
  }

  const exhaustGeo = getSharedGeo('rocketExhaust', () => new THREE.ConeGeometry(0.11, 0.35, 6));
  const exhaustMat = getSharedGeo('rocketExhaustMat', () => new THREE.MeshBasicMaterial({ color: 0xfff29a }));
  const exhaust = new THREE.Mesh(exhaustGeo, exhaustMat);
  exhaust.name = 'rocketExhaust';
  exhaust.rotation.x = -Math.PI / 2;
  exhaust.position.z = 0.54;
  group.add(exhaust);

  group.userData.exhaust = exhaust;

  return group;
}

export function createFlowerMesh(type, height = 1.8) {
  const loaded = createModelInstance(`flower-${type}`);
  if (loaded) {
    return loaded;
  }

  const group = new THREE.Group();

  const stemGeo = new THREE.CylinderGeometry(0.18, 0.28, height, 7);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x50a74a, roughness: 0.95, flatShading: true });
  const stem = new THREE.Mesh(stemGeo, stemMat);
  stem.position.y = height / 2;
  group.add(stem);

  const leafGeo = getSharedGeo('flowerLeaf', () => new THREE.CylinderGeometry(0.12, 0.8, 0.08, 6));
  for (let i = 0; i < 3; i++) {
    const leaf = new THREE.Mesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0x65bd58, roughness: 0.9, flatShading: true }));
    const angle = (i / 3) * Math.PI * 2 + 0.45;
    const level = height * (0.28 + i * 0.14);
    leaf.position.set(Math.cos(angle) * 0.85, level, Math.sin(angle) * 0.85);
    leaf.rotation.y = angle;
    leaf.rotation.z = Math.PI / 2.5;
    group.add(leaf);
  }

  if (type === 'daisy') {
    const centerGeo = new THREE.CylinderGeometry(0.7, 0.8, 0.4, 8);
    const centerMat = new THREE.MeshStandardMaterial({ color: 0xffdd44, emissive: 0xffaa00, emissiveIntensity: 0.35, flatShading: true });
    const center = new THREE.Mesh(centerGeo, centerMat);
    center.name = 'flowerNectar';
    center.position.y = height;
    group.add(center);

    const petalGeo = new THREE.CylinderGeometry(0.25, 1.25, 0.12, 6);
    const petalMat = new THREE.MeshStandardMaterial({ color: 0xfff6ff, side: THREE.DoubleSide, flatShading: true });
    for (let i = 0; i < 12; i++) {
      const petal = new THREE.Mesh(petalGeo, petalMat);
      const angle = (i / 12) * Math.PI * 2;
      petal.position.set(Math.cos(angle) * 1.2, height - 0.08, Math.sin(angle) * 1.2);
      petal.rotation.y = angle;
      petal.rotation.z = Math.PI / 2;
      petal.userData.isPetal = true;
      group.add(petal);
    }
  } else if (type === 'lavender') {
    const clusterMat = new THREE.MeshStandardMaterial({ color: 0x8855cc, emissive: 0x6633aa, emissiveIntensity: 0.18, flatShading: true });
    const budGeo = getSharedGeo('lavenderBud', () => new THREE.CylinderGeometry(0.18, 0.28, 0.45, 6));
    for (let i = 0; i < 10; i++) {
      const bud = new THREE.Mesh(budGeo, clusterMat);
      const ring = i % 2 === 0 ? 0.25 : 0.12;
      const angle = (i / 10) * Math.PI * 2;
      bud.position.set(Math.cos(angle) * ring, height - 0.4 + i * 0.16, Math.sin(angle) * ring);
      bud.rotation.y = angle;
      group.add(bud);
    }
  } else {
    const cupGeo = new THREE.CylinderGeometry(1.15, 0.55, 0.85, 7);
    const cupMat = new THREE.MeshStandardMaterial({ color: 0xff3322, side: THREE.DoubleSide, emissive: 0xaa1100, emissiveIntensity: 0.18, flatShading: true });
    const cup = new THREE.Mesh(cupGeo, cupMat);
    cup.position.y = height + 0.2;
    group.add(cup);

    const centerGeo = new THREE.CylinderGeometry(0.26, 0.36, 0.28, 6);
    const centerMat = new THREE.MeshStandardMaterial({ color: 0x111111, flatShading: true });
    const center = new THREE.Mesh(centerGeo, centerMat);
    center.name = 'flowerNectar';
    center.position.y = height + 0.45;
    group.add(center);
  }

  if (type === 'lavender') {
    const nectarCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshStandardMaterial({ color: COLOR_NECTAR, emissive: COLOR_NECTAR, emissiveIntensity: 0.7, flatShading: true })
    );
    nectarCore.name = 'flowerNectar';
    nectarCore.position.y = height + 0.55;
    group.add(nectarCore);
  }

  group.userData.flowerType = type;
  group.userData.height = height;
  group.userData.nectarCore = group.getObjectByName('flowerNectar');

  return group;
}

export function createDomeMesh(radius, detail) {
  const loaded = createModelInstance('dome');
  if (loaded) {
    loaded.scale.setScalar(radius / 25);
    return loaded;
  }

  const group = new THREE.Group();

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.38, 6, 48),
    new THREE.MeshStandardMaterial({ color: 0x587255, roughness: 0.9, flatShading: true })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.2;
  group.add(ring);

  const columnGeo = getSharedGeo('greenhouseColumn', () => new THREE.CylinderGeometry(0.18, 0.28, radius * 0.8, 6));
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x88a995, roughness: 0.55, metalness: 0.2, flatShading: true });
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    const column = new THREE.Mesh(columnGeo, frameMat);
    column.position.set(Math.cos(angle) * (radius - 1.2), radius * 0.4, Math.sin(angle) * (radius - 1.2));
    group.add(column);
  }

  const archGeo = getSharedGeo('greenhouseArch', () => new THREE.TorusGeometry(radius - 1.8, 0.12, 4, 20, Math.PI));
  for (let i = 0; i < 6; i++) {
    const arch = new THREE.Mesh(archGeo, frameMat);
    arch.position.y = radius * 0.75;
    arch.rotation.y = (i / 6) * Math.PI;
    group.add(arch);
  }

  const hexGeo = getSharedGeo('greenhouseHex', () => new THREE.CylinderGeometry(1.15, 1.15, 0.06, 6));
  const hexMat = new THREE.MeshPhysicalMaterial({ color: 0xb8e3d4, transparent: true, opacity: 0.2, roughness: 0.08, metalness: 0.05, transmission: 0.2 });
  for (let y = 0; y < 4; y++) {
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2 + (y % 2) * 0.22;
      const ringRadius = radius - 1.6 - y * 1.4;
      const panel = new THREE.Mesh(hexGeo, hexMat);
      panel.position.set(Math.cos(angle) * ringRadius, 5 + y * 3.1, Math.sin(angle) * ringRadius);
      panel.lookAt(0, panel.position.y + 1, 0);
      group.add(panel);
    }
  }

  return group;
}

export function createGroundMesh(radius) {
  const loaded = createModelInstance('ground');
  if (loaded) {
    loaded.scale.set(radius / 27, 1, radius / 27);
    return loaded;
  }

  const group = new THREE.Group();
  const geo = new THREE.CylinderGeometry(radius, radius * 0.92, 1.8, 36);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x456a3b,
    roughness: 0.95,
    emissive: 0x112211,
    emissiveIntensity: 0.06,
    flatShading: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -0.9;
  mesh.receiveShadow = true;
  group.add(mesh);

  const top = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.98, 48),
    new THREE.MeshStandardMaterial({ color: 0x577b48, roughness: 1, flatShading: true })
  );
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.02;
  top.receiveShadow = true;
  group.add(top);

  return group;
}

export function createWaterMesh(radius) {
  const loaded = createModelInstance('water');
  if (loaded) {
    loaded.scale.set(radius / 3.2, 1, radius / 3.2);
    return loaded;
  }

  const geo = new THREE.CylinderGeometry(radius, radius * 1.08, 0.18, 6);
  const mat = new THREE.MeshStandardMaterial({
    color: COLOR_WATER,
    transparent: true,
    opacity: 0.75,
    roughness: 0.12,
    metalness: 0.25,
    emissive: 0x1144aa,
    emissiveIntensity: 0.25,
    flatShading: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.08;
  mesh.receiveShadow = true;
  return mesh;
}

export function createDewMesh() {
  const loaded = createModelInstance('dew');
  if (loaded) {
    return loaded;
  }

  const geo = getSharedGeo('dew', () => new THREE.CylinderGeometry(0.18, 0.18, 0.4, 6));
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x88ccff, transparent: true, opacity: 0.7,
    roughness: 0.05, metalness: 0.1, clearcoat: 1.0,
    emissive: 0x2266aa, emissiveIntensity: 0.2,
    flatShading: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.16, 0.2, 6),
    new THREE.MeshStandardMaterial({ color: 0xd5f4ff, emissive: 0x77bbee, emissiveIntensity: 0.5, flatShading: true })
  );
  cap.position.y = 0.25;
  mesh.add(cap);
  return mesh;
}

export function createMushroomMesh() {
  const loaded = createModelInstance('mushroom');
  if (loaded) {
    return loaded;
  }

  const group = new THREE.Group();
  const stemGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.3, 6);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0xeeeecc });
  const stem = new THREE.Mesh(stemGeo, stemMat);
  stem.position.y = 0.15;
  group.add(stem);

  const capGeo = new THREE.SphereGeometry(0.15, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const capMat = new THREE.MeshStandardMaterial({ color: 0xcc3322, emissive: 0x661111, emissiveIntensity: 0.1 });
  const cap = new THREE.Mesh(capGeo, capMat);
  cap.position.y = 0.28;
  group.add(cap);

  // white dots
  const dotGeo = new THREE.SphereGeometry(0.025, 4, 3);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (let i = 0; i < 5; i++) {
    const dot = new THREE.Mesh(dotGeo, dotMat);
    const angle = (i / 5) * Math.PI * 2;
    dot.position.set(Math.cos(angle) * 0.1, 0.32, Math.sin(angle) * 0.1);
    group.add(dot);
  }

  return group;
}

export function createGrassPatch() {
  const loaded = createModelInstance('grass');
  if (loaded) {
    return loaded;
  }

  // Merge all blades into a single BufferGeometry to reduce draw calls
  const bladeGeo = new THREE.ConeGeometry(0.1, 2.8, 4);
  const merged = [];
  const _m = new THREE.Matrix4();
  const _euler = new THREE.Euler();
  for (let i = 0; i < 26; i++) {
    const g = bladeGeo.clone();
    _euler.set((Math.random() - 0.5) * 0.42, 0, (Math.random() - 0.5) * 0.42);
    _m.makeRotationFromEuler(_euler);
    _m.setPosition((Math.random() - 0.5) * 2.1, 1.2 + Math.random() * 0.7, (Math.random() - 0.5) * 2.1);
    g.applyMatrix4(_m);
    // alternate color via vertex colors
    const colors = new Float32Array(g.attributes.position.count * 3);
    const c = i % 3 === 0 ? [0.549, 0.796, 0.357] : [0.353, 0.631, 0.278];
    for (let j = 0; j < colors.length; j += 3) { colors[j] = c[0]; colors[j+1] = c[1]; colors[j+2] = c[2]; }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    merged.push(g);
  }
  const mergedGeo = mergeGeometries(merged);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  const mesh = new THREE.Mesh(mergedGeo, mat);
  return mesh;
}

function applyFairyColor(group, color) {
  const torso = group.getObjectByName('fairyTorso');
  const hair = group.getObjectByName('fairyHair');
  const wingL = group.getObjectByName('fairyWingL');
  const wingR = group.getObjectByName('fairyWingR');
  const star = group.getObjectByName('fairyStar');
  const glow = group.getObjectByName('fairyGlow');

  if (torso?.material) {
    torso.material.color.setHex(color);
    torso.material.emissive.setHex(color);
  }
  if (hair?.material) {
    hair.material.color.setHex(color);
    hair.material.emissive.setHex(color);
  }
  if (wingL?.material) {
    wingL.material.emissive.setHex(color);
  }
  if (wingR?.material) {
    wingR.material.emissive.setHex(color);
  }
  if (star?.material) {
    star.material.emissive.setHex(0xffcc55);
  }
  if (glow?.material) {
    glow.material.color.setHex(color);
    glow.material.emissive.setHex(color);
  }

  group.userData.wings = [wingL, wingR].filter(Boolean);
  group.userData.bodyMat = torso?.material ?? null;
  group.userData.wingMat = wingL?.material ?? null;
  group.userData.star = star ?? null;
  group.userData.glow = glow ?? null;
}
