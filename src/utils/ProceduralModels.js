import * as THREE from 'three';
import { FAIRY_RADIUS, COLOR_PLAYER, COLOR_BOTS, COLOR_ROCKET, COLOR_NECTAR, COLOR_WATER } from '../constants.js';

const _shared = {};

function getSharedGeo(key, factory) {
  if (!_shared[key]) _shared[key] = factory();
  return _shared[key];
}

export function createFairyMesh(color = COLOR_PLAYER) {
  const group = new THREE.Group();

  // body
  const bodyGeo = getSharedGeo('fairyBody', () => new THREE.SphereGeometry(FAIRY_RADIUS, 12, 8));
  const bodyMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.15, roughness: 0.5 });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  group.add(body);

  // head
  const headGeo = getSharedGeo('fairyHead', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.55, 10, 6));
  const head = new THREE.Mesh(headGeo, bodyMat);
  head.position.set(0, FAIRY_RADIUS * 0.85, 0);
  group.add(head);

  // eyes
  const eyeGeo = getSharedGeo('fairyEye', () => new THREE.SphereGeometry(0.04, 6, 4));
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.06, FAIRY_RADIUS * 0.95, FAIRY_RADIUS * 0.35);
  group.add(eyeL);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.06;
  group.add(eyeR);

  // wings
  const wingGeo = getSharedGeo('fairyWing', () => new THREE.PlaneGeometry(0.45, 0.65));
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, transparent: true, opacity: 0.35,
    emissive: color, emissiveIntensity: 0.3, side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wingL = new THREE.Mesh(wingGeo, wingMat);
  wingL.position.set(-0.25, FAIRY_RADIUS * 0.4, -0.05);
  wingL.rotation.set(0, -0.3, 0.3);
  wingL.userData.baseRotZ = 0.3;
  group.add(wingL);

  const wingR = new THREE.Mesh(wingGeo, wingMat);
  wingR.position.set(0.25, FAIRY_RADIUS * 0.4, -0.05);
  wingR.rotation.set(0, 0.3, -0.3);
  wingR.userData.baseRotZ = -0.3;
  group.add(wingR);

  // glow
  const glow = new THREE.PointLight(color, 0.6, 4);
  glow.position.set(0, 0, 0);
  group.add(glow);

  group.userData.wings = [wingL, wingR];
  group.userData.glow = glow;
  group.userData.bodyMat = bodyMat;
  group.userData.wingMat = wingMat;

  // shadow
  body.castShadow = true;

  return group;
}

export function createRocketMesh() {
  const group = new THREE.Group();
  const coneGeo = getSharedGeo('rocketCone', () => new THREE.ConeGeometry(0.08, 0.35, 6));
  const mat = new THREE.MeshStandardMaterial({ color: COLOR_ROCKET, emissive: COLOR_ROCKET, emissiveIntensity: 0.6 });
  const cone = new THREE.Mesh(coneGeo, mat);
  cone.rotation.x = Math.PI / 2;
  group.add(cone);

  // fins
  const finGeo = getSharedGeo('rocketFin', () => new THREE.PlaneGeometry(0.1, 0.12));
  const finMat = new THREE.MeshStandardMaterial({ color: 0xcc4422, side: THREE.DoubleSide });
  for (let i = 0; i < 3; i++) {
    const fin = new THREE.Mesh(finGeo, finMat);
    const angle = (i / 3) * Math.PI * 2;
    fin.position.set(Math.cos(angle) * 0.06, 0, -0.15 + Math.sin(angle) * 0.06);
    fin.rotation.y = angle;
    group.add(fin);
  }

  const light = new THREE.PointLight(COLOR_ROCKET, 0.8, 3);
  group.add(light);

  return group;
}

export function createFlowerMesh(type, height = 1.8) {
  const group = new THREE.Group();

  // stem
  const stemGeo = new THREE.CylinderGeometry(0.04, 0.06, height, 6);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x44aa44 });
  const stem = new THREE.Mesh(stemGeo, stemMat);
  stem.position.y = height / 2;
  group.add(stem);

  if (type === 'daisy') {
    const centerGeo = new THREE.SphereGeometry(0.25, 8, 6);
    const centerMat = new THREE.MeshStandardMaterial({ color: 0xffdd44, emissive: 0xffaa00, emissiveIntensity: 0.2 });
    const center = new THREE.Mesh(centerGeo, centerMat);
    center.position.y = height;
    group.add(center);

    const petalGeo = new THREE.PlaneGeometry(0.25, 0.5);
    const petalMat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    for (let i = 0; i < 10; i++) {
      const petal = new THREE.Mesh(petalGeo, petalMat);
      const angle = (i / 10) * Math.PI * 2;
      petal.position.set(Math.cos(angle) * 0.35, height, Math.sin(angle) * 0.35);
      petal.rotation.set(-0.3, angle, 0);
      petal.userData.isPetal = true;
      group.add(petal);
    }
  } else if (type === 'lavender') {
    const clusterMat = new THREE.MeshStandardMaterial({ color: 0x8855cc, emissive: 0x6633aa, emissiveIntensity: 0.15 });
    for (let i = 0; i < 8; i++) {
      const bud = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 4), clusterMat);
      bud.position.set(Math.random() * 0.1 - 0.05, height - 0.15 + i * 0.04, Math.random() * 0.1 - 0.05);
      group.add(bud);
    }
  } else {
    // poppy
    const cupGeo = new THREE.SphereGeometry(0.3, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.6);
    const cupMat = new THREE.MeshStandardMaterial({ color: 0xff3322, side: THREE.DoubleSide, emissive: 0xaa1100, emissiveIntensity: 0.1 });
    const cup = new THREE.Mesh(cupGeo, cupMat);
    cup.position.y = height;
    cup.rotation.x = Math.PI;
    group.add(cup);

    const centerGeo = new THREE.SphereGeometry(0.1, 6, 4);
    const centerMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
    const center = new THREE.Mesh(centerGeo, centerMat);
    center.position.y = height + 0.05;
    group.add(center);
  }

  // nectar glow
  const nectarLight = new THREE.PointLight(COLOR_NECTAR, 0.5, 4);
  nectarLight.position.y = height;
  group.add(nectarLight);

  group.userData.flowerType = type;
  group.userData.height = height;
  group.userData.nectarLight = nectarLight;

  return group;
}

export function createDomeMesh(radius, detail) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x88bbcc, transparent: true, opacity: 0.08,
    wireframe: true, emissive: 0x4488aa, emissiveIntensity: 0.05,
  });
  const dome = new THREE.Mesh(geo, mat);

  // glass panels (some faces as transparent fill)
  const panelGeo = new THREE.IcosahedronGeometry(radius * 0.99, detail);
  const panelMat = new THREE.MeshPhysicalMaterial({
    color: 0xaaddee, transparent: true, opacity: 0.04,
    roughness: 0.1, metalness: 0.1, side: THREE.BackSide,
  });
  const panels = new THREE.Mesh(panelGeo, panelMat);

  const group = new THREE.Group();
  group.add(dome);
  group.add(panels);
  return group;
}

export function createGroundMesh(radius) {
  const geo = new THREE.CircleGeometry(radius, 48);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x335533, roughness: 0.85,
    emissive: 0x112211, emissiveIntensity: 0.05,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

export function createWaterMesh(radius) {
  const geo = new THREE.CircleGeometry(radius, 24);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: COLOR_WATER, transparent: true, opacity: 0.55,
    roughness: 0.1, metalness: 0.3, emissive: 0x1144aa, emissiveIntensity: 0.15,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.02;
  return mesh;
}

export function createDewMesh() {
  const geo = getSharedGeo('dew', () => new THREE.SphereGeometry(0.12, 8, 6));
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x88ccff, transparent: true, opacity: 0.6,
    roughness: 0.05, metalness: 0.1, clearcoat: 1.0,
    emissive: 0x2266aa, emissiveIntensity: 0.2,
  });
  return new THREE.Mesh(geo, mat);
}

export function createMushroomMesh() {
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
