import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FAIRY_RADIUS, FAIRY_VISUAL_GROUND_OFFSET, ARENA_GROUND_Y, ARENA_HEIGHT, COLOR_PLAYER, COLOR_ROCKET, COLOR_NECTAR, COLOR_WATER } from '../constants.js';
import { createModelInstance } from '../assets/ModelLibrary.js';

const _shared = {};

function getSharedGeo(key, factory) {
  if (!_shared[key]) _shared[key] = factory();
  return _shared[key];
}

export function createFairyMesh(color = COLOR_PLAYER) {
  const loaded = createModelInstance('fairy');
  if (loaded) {
    recolorFairyMesh(loaded, color);
    loaded.traverse((node) => {
      if (!node?.isMesh) return;
      node.castShadow = false;
      node.receiveShadow = false;
    });
    return loaded;
  }

  const group = new THREE.Group();

  const dressMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.24,
    roughness: 0.52,
    flatShading: true,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xffe2d1, roughness: 0.58, flatShading: true });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0xf2c24f, roughness: 0.78, flatShading: true });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, flatShading: true });
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x22181a });

  const torsoGeo = getSharedGeo('fairyTorso', () => new THREE.CylinderGeometry(FAIRY_RADIUS * 0.26, FAIRY_RADIUS * 0.34, FAIRY_RADIUS * 0.88, 10));
  const torso = new THREE.Mesh(torsoGeo, dressMat);
  torso.name = 'fairyTorso';
  torso.position.set(0, FAIRY_RADIUS * 0.84, 0.02);
  torso.castShadow = true;
  group.add(torso);

  const collarGeo = getSharedGeo('fairyCollar', () => new THREE.CylinderGeometry(FAIRY_RADIUS * 0.24, FAIRY_RADIUS * 0.42, FAIRY_RADIUS * 0.3, 8));
  const collar = new THREE.Mesh(collarGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true }));
  collar.position.set(0, FAIRY_RADIUS * 1.12, 0.05);
  group.add(collar);

  const skirtGeo = getSharedGeo('fairySkirt', () => new THREE.ConeGeometry(FAIRY_RADIUS * 0.82, FAIRY_RADIUS * 1.18, 12));
  const skirt = new THREE.Mesh(skirtGeo, dressMat);
  skirt.name = 'fairySkirt';
  skirt.position.set(0, FAIRY_RADIUS * 0.2, 0.04);
  skirt.castShadow = true;
  group.add(skirt);

  const headGeo = getSharedGeo('fairyHead', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.68, 18, 16));
  const head = new THREE.Mesh(headGeo, skinMat);
  head.name = 'fairyHead';
  head.position.set(0, FAIRY_RADIUS * 1.62, FAIRY_RADIUS * 0.03);
  head.scale.set(1, 1.04, 0.96);
  head.castShadow = true;
  group.add(head);

  const fringeGeo = getSharedGeo('fairyHairFringe', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.73, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56));
  const hair = new THREE.Mesh(fringeGeo, hairMat);
  hair.name = 'fairyHair';
  hair.position.copy(head.position);
  hair.position.y += FAIRY_RADIUS * 0.08;
  hair.position.z -= FAIRY_RADIUS * 0.08;
  hair.rotation.x = -0.22;
  group.add(hair);

  const ponyGeo = getSharedGeo('fairyHairPony', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.28, 12, 10));
  const ponyL = new THREE.Mesh(ponyGeo, hairMat);
  ponyL.position.set(-FAIRY_RADIUS * 0.6, FAIRY_RADIUS * 1.58, -FAIRY_RADIUS * 0.26);
  ponyL.scale.set(0.9, 1.15, 0.75);
  group.add(ponyL);
  const ponyR = ponyL.clone();
  ponyR.position.x *= -1;
  group.add(ponyR);

  const crownGeo = getSharedGeo('fairyCrown', () => new THREE.ConeGeometry(FAIRY_RADIUS * 0.12, FAIRY_RADIUS * 0.26, 5));
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xfff0aa, emissive: 0xffd36a, emissiveIntensity: 0.35, flatShading: true });
  for (let i = -1; i <= 1; i++) {
    const crown = new THREE.Mesh(crownGeo, crownMat);
    crown.position.set(i * FAIRY_RADIUS * 0.16, FAIRY_RADIUS * 2.18 - Math.abs(i) * FAIRY_RADIUS * 0.05, FAIRY_RADIUS * 0.02);
    group.add(crown);
  }

  const eyeGeo = getSharedGeo('fairyEye', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.1, 10, 8));
  const eyeL = new THREE.Mesh(eyeGeo, darkMat);
  eyeL.position.set(-FAIRY_RADIUS * 0.22, FAIRY_RADIUS * 1.62, FAIRY_RADIUS * 0.58);
  eyeL.scale.set(0.7, 1.2, 0.35);
  group.add(eyeL);
  const eyeR = eyeL.clone();
  eyeR.position.x *= -1;
  group.add(eyeR);

  const sparkleGeo = getSharedGeo('fairyEyeSparkle', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.03, 6, 5));
  const sparkleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const sparkleL = new THREE.Mesh(sparkleGeo, sparkleMat);
  sparkleL.position.set(-FAIRY_RADIUS * 0.18, FAIRY_RADIUS * 1.7, FAIRY_RADIUS * 0.64);
  group.add(sparkleL);
  const sparkleR = sparkleL.clone();
  sparkleR.position.x *= -1;
  group.add(sparkleR);

  const blushGeo = getSharedGeo('fairyBlush', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.09, 8, 6));
  const blushMat = new THREE.MeshBasicMaterial({ color: 0xff9aab, transparent: true, opacity: 0.55 });
  const blushL = new THREE.Mesh(blushGeo, blushMat);
  blushL.position.set(-FAIRY_RADIUS * 0.36, FAIRY_RADIUS * 1.46, FAIRY_RADIUS * 0.52);
  blushL.scale.set(1.3, 0.7, 0.3);
  group.add(blushL);
  const blushR = blushL.clone();
  blushR.position.x *= -1;
  group.add(blushR);

  const armGeo = getSharedGeo('fairyArm', () => new THREE.CapsuleGeometry(FAIRY_RADIUS * 0.075, FAIRY_RADIUS * 0.5, 3, 7));
  const armL = new THREE.Mesh(armGeo, skinMat);
  armL.position.set(-FAIRY_RADIUS * 0.45, FAIRY_RADIUS * 0.88, FAIRY_RADIUS * 0.02);
  armL.rotation.z = 0.72;
  armL.rotation.x = -0.15;
  group.add(armL);

  const armR = new THREE.Mesh(armGeo, skinMat);
  armR.position.set(FAIRY_RADIUS * 0.36, FAIRY_RADIUS * 0.9, FAIRY_RADIUS * 0.2);
  armR.rotation.z = -0.18;
  armR.rotation.x = 1.28;
  group.add(armR);

  const legGeo = getSharedGeo('fairyLeg', () => new THREE.CapsuleGeometry(FAIRY_RADIUS * 0.085, FAIRY_RADIUS * 0.56, 3, 6));
  const legL = new THREE.Mesh(legGeo, skinMat);
  legL.position.set(-FAIRY_RADIUS * 0.17, -FAIRY_RADIUS * 0.28, FAIRY_RADIUS * 0.06);
  legL.rotation.z = 0.08;
  group.add(legL);
  const legR = legL.clone();
  legR.position.x *= -1;
  legR.rotation.z *= -1;
  group.add(legR);

  const bootGeo = getSharedGeo('fairyBoot', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.12, 8, 6));
  const bootL = new THREE.Mesh(bootGeo, bootMat);
  bootL.position.set(-FAIRY_RADIUS * 0.16, -FAIRY_RADIUS * 0.78, FAIRY_RADIUS * 0.13);
  bootL.scale.set(1.2, 0.7, 1.6);
  group.add(bootL);
  const bootR = bootL.clone();
  bootR.position.x *= -1;
  group.add(bootR);

  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xf8fdff,
    transparent: true,
    opacity: 0.84,
    emissive: color,
    emissiveIntensity: 0.2,
    side: THREE.DoubleSide,
    depthWrite: false,
    flatShading: true,
  });
  const upperWingGeo = getSharedGeo('fairyWingUp', () => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.2, 0.7, 0.95, 1.08, 1.42, 0.66);
    shape.bezierCurveTo(1.55, 0.22, 1.18, -0.12, 0.72, -0.18);
    shape.bezierCurveTo(0.34, -0.12, 0.08, 0.02, 0, 0);
    return new THREE.ShapeGeometry(shape);
  });
  const lowerWingGeo = getSharedGeo('fairyWingDown', () => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.16, -0.25, 0.72, -0.62, 1.02, -0.36);
    shape.bezierCurveTo(1.02, -0.02, 0.76, 0.14, 0.34, 0.18);
    shape.bezierCurveTo(0.14, 0.14, 0.04, 0.04, 0, 0);
    return new THREE.ShapeGeometry(shape);
  });

  const wingL = new THREE.Group();
  wingL.name = 'fairyWingL';
  wingL.position.set(-FAIRY_RADIUS * 0.16, FAIRY_RADIUS * 1.02, -FAIRY_RADIUS * 0.74);
  wingL.rotation.set(0.2, -0.34, 0.3);
  wingL.userData.baseRotZ = 0.3;
  wingL.userData.baseRotX = 0.2;
  const wingLUp = new THREE.Mesh(upperWingGeo, wingMat);
  wingLUp.name = 'fairyWingLMesh';
  wingLUp.scale.set(0.72, 0.8, 1);
  wingL.add(wingLUp);
  const wingLDown = new THREE.Mesh(lowerWingGeo, wingMat);
  wingLDown.position.set(FAIRY_RADIUS * 0.07, -FAIRY_RADIUS * 0.05, 0);
  wingLDown.scale.set(0.68, 0.72, 1);
  wingL.add(wingLDown);
  group.add(wingL);

  const wingR = wingL.clone();
  wingR.name = 'fairyWingR';
  wingR.position.x *= -1;
  wingR.rotation.x = 0.2;
  wingR.rotation.y = 0.34;
  wingR.rotation.z = -0.3;
  wingR.userData.baseRotZ = -0.3;
  wingR.userData.baseRotX = 0.2;
  wingR.scale.x = -1;
  wingR.getObjectByName('fairyWingLMesh').name = 'fairyWingRMesh';
  group.add(wingR);

  const launcherMat = new THREE.MeshStandardMaterial({ color: 0x5d6470, metalness: 0.72, roughness: 0.32, flatShading: true });
  const launcherGeo = getSharedGeo('fairyWand', () => {
    const geo = new THREE.CylinderGeometry(0.085, 0.1, 0.85, 10);
    geo.rotateX(Math.PI / 2);
    return geo;
  });
  const launcher = new THREE.Mesh(launcherGeo, launcherMat);
  launcher.name = 'fairyLauncher';
  launcher.position.set(FAIRY_RADIUS * 0.58, FAIRY_RADIUS * 0.9, FAIRY_RADIUS * 0.34);
  launcher.rotation.x = 0.04;
  group.add(launcher);

  const barrelGeo = getSharedGeo('fairyLauncherBarrel', () => {
    const geo = new THREE.CylinderGeometry(0.06, 0.075, 0.34, 10);
    geo.rotateX(Math.PI / 2);
    return geo;
  });
  const barrel = new THREE.Mesh(barrelGeo, launcherMat);
  barrel.name = 'fairyLauncherBarrel';
  barrel.position.z = FAIRY_RADIUS * 0.58;
  launcher.add(barrel);

  const tipGeo = getSharedGeo('fairyLauncherTip', () => {
    const geo = new THREE.ConeGeometry(0.09, 0.18, 10);
    geo.rotateX(Math.PI / 2);
    return geo;
  });
  const tip = new THREE.Mesh(tipGeo, new THREE.MeshStandardMaterial({ color: 0xc6472f, emissive: 0x631911, emissiveIntensity: 0.3, flatShading: true }));
  tip.position.z = FAIRY_RADIUS * 0.83;
  launcher.add(tip);

  const starGeo = getSharedGeo('fairyStar', () => new THREE.OctahedronGeometry(FAIRY_RADIUS * 0.12, 0));
  const star = new THREE.Mesh(starGeo, new THREE.MeshStandardMaterial({ color: 0xffefae, emissive: 0xffcf5a, emissiveIntensity: 0.9, flatShading: true }));
  star.name = 'fairyStar';
  star.position.set(0, 0, FAIRY_RADIUS * 1.03);
  launcher.add(star);

  group.userData.wings = [wingL, wingR];
  group.userData.glow = null;
  group.userData.bodyMat = dressMat;
  group.userData.wingMat = wingMat;
  group.userData.star = star;
  group.userData.launcher = launcher;
  group.userData.launcherBarrel = barrel;
  group.userData.groundOffsetY = FAIRY_VISUAL_GROUND_OFFSET;
  group.userData.ceilingClearanceY = 1.9;
  group.userData.domeCollisionRadius = 1.02;

  group.traverse((node) => {
    if (!node?.isMesh) return;
    node.castShadow = false;
    node.receiveShadow = false;
  });

  return group;
}

export function createRocketMesh() {
  const loaded = createModelInstance('rocket');
  if (loaded) {
    return loaded;
  }

  const group = new THREE.Group();
  const coneGeo = getSharedGeo('rocketCone', () => new THREE.ConeGeometry(0.09, 0.28, 10));
  const coneMat = getSharedGeo('rocketConeMat', () => new THREE.MeshStandardMaterial({ color: 0xd84f33, emissive: 0x7a1f0f, emissiveIntensity: 0.45, flatShading: true }));
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.name = 'rocketCone';
  cone.rotation.x = Math.PI / 2;
  cone.position.z = -0.18;
  cone.castShadow = true;
  group.add(cone);

  const bodyGeo = getSharedGeo('rocketBody', () => new THREE.CylinderGeometry(0.072, 0.092, 0.5, 10));
  const bodyMat = getSharedGeo('rocketBodyMat', () => new THREE.MeshStandardMaterial({ color: 0xf1efea, emissive: 0x333333, emissiveIntensity: 0.06, flatShading: true }));
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.name = 'rocketBody';
  body.rotation.x = Math.PI / 2;
  body.position.z = 0.08;
  body.castShadow = true;
  group.add(body);

  const bandGeo = getSharedGeo('rocketBand', () => new THREE.CylinderGeometry(0.095, 0.095, 0.06, 10));
  const bandMat = getSharedGeo('rocketBandMat', () => new THREE.MeshStandardMaterial({ color: COLOR_ROCKET, emissive: 0x552012, emissiveIntensity: 0.18, flatShading: true }));
  const frontBand = new THREE.Mesh(bandGeo, bandMat);
  frontBand.rotation.x = Math.PI / 2;
  frontBand.position.z = -0.02;
  group.add(frontBand);
  const rearBand = frontBand.clone();
  rearBand.position.z = 0.21;
  group.add(rearBand);

  const finGeo = getSharedGeo('rocketFin', () => new THREE.BoxGeometry(0.018, 0.12, 0.12));
  const finMat = getSharedGeo('rocketFinMat', () => new THREE.MeshStandardMaterial({ color: 0xca4a2a, emissive: 0x431007, flatShading: true }));
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeo, finMat);
    const angle = (i / 4) * Math.PI * 2;
    fin.position.set(Math.cos(angle) * 0.08, Math.sin(angle) * 0.08, 0.22);
    fin.rotation.y = angle;
    fin.castShadow = true;
    group.add(fin);
  }

  const exhaustGeo = getSharedGeo('rocketExhaust', () => new THREE.ConeGeometry(0.06, 0.18, 8));
  const exhaustMat = getSharedGeo('rocketExhaustMat', () => new THREE.MeshBasicMaterial({ color: 0xfff2ad }));
  const exhaust = new THREE.Mesh(exhaustGeo, exhaustMat);
  exhaust.name = 'rocketExhaust';
  exhaust.rotation.x = -Math.PI / 2;
  exhaust.position.z = 0.42;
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
  const group = new THREE.Group();
  const roofTransitionY = ARENA_HEIGHT - 0.5;
  const roofApexY = ARENA_HEIGHT;
  const roofTransitionRadius = radius - 0.5;
  const visualRoofStartY = ARENA_HEIGHT - 3.0;
  const roofCenterY = (
    roofApexY
    + roofTransitionY
    - (roofTransitionRadius * roofTransitionRadius) / (roofApexY - roofTransitionY)
  ) / 2;
  const roofProfileRadius = roofApexY - roofCenterY;
  const roofCenter = new THREE.Vector3(0, roofCenterY, 0);
  const getRoofRadiusAtHeight = (y) => Math.sqrt(
    Math.max(0, roofProfileRadius * roofProfileRadius - (y - roofCenterY) * (y - roofCenterY))
  );
  const getVisualRadiusAtHeight = (y) => {
    if (y <= roofTransitionY) {
      return wallRadius;
    }
    return Math.min(wallRadius, getRoofRadiusAtHeight(y));
  };

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x7f93a6,
    roughness: 0.72,
    metalness: 0.28,
    emissive: 0x1c2733,
    emissiveIntensity: 0.22,
    side: THREE.DoubleSide,
    flatShading: true,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1a2330,
    emissive: 0x0c1620,
    emissiveIntensity: 0.16,
    transparent: true,
    opacity: 0.26,
    roughness: 0.18,
    metalness: 0.08,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const hexRingGeo = getSharedGeo('domeHexRing', () => {
    const outer = new THREE.Shape();
    const inner = new THREE.Path();
    const outerRadius = 1.0;
    const innerRadius = 0.78;
    for (let i = 0; i < 6; i++) {
      const angle = Math.PI / 6 + (i / 6) * Math.PI * 2;
      const x = Math.cos(angle) * outerRadius;
      const y = Math.sin(angle) * outerRadius;
      if (i === 0) outer.moveTo(x, y);
      else outer.lineTo(x, y);
    }
    outer.closePath();
    for (let i = 0; i < 6; i++) {
      const angle = Math.PI / 6 + ((5 - i) / 6) * Math.PI * 2;
      const x = Math.cos(angle) * innerRadius;
      const y = Math.sin(angle) * innerRadius;
      if (i === 0) inner.moveTo(x, y);
      else inner.lineTo(x, y);
    }
    inner.closePath();
    outer.holes.push(inner);
    return new THREE.ShapeGeometry(outer);
  });
  const hexGlassGeo = getSharedGeo('domeHexGlass', () => {
    const shape = new THREE.Shape();
    const glassRadius = 0.82;
    for (let i = 0; i < 6; i++) {
      const angle = Math.PI / 6 + (i / 6) * Math.PI * 2;
      const x = Math.cos(angle) * glassRadius;
      const y = Math.sin(angle) * glassRadius;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  });
  const placeHexCell = (position, normal, scale = 1) => {
    const cell = new THREE.Group();
    const frame = new THREE.Mesh(hexRingGeo, frameMat);
    frame.scale.setScalar(scale);
    frame.renderOrder = 1;
    cell.add(frame);
    const pane = new THREE.Mesh(hexGlassGeo, glassMat);
    pane.position.z = 0.01;
    pane.scale.setScalar(scale);
    pane.renderOrder = 0;
    cell.add(pane);
    cell.position.copy(position);
    cell.lookAt(position.clone().add(normal));
    return cell;
  };

  const wallBottomY = visualRoofStartY - 0.65;
  const wallTopY = visualRoofStartY - 0.12;
  const wallRows = Math.max(1, Math.round((wallTopY - wallBottomY) / 1.4) + 1);
  const wallCols = 22;
  const wallRadius = radius - 0.12;
  const wallStepY = wallRows > 1 ? (wallTopY - wallBottomY) / (wallRows - 1) : 0;
  for (let row = 0; row < wallRows; row++) {
    const y = wallBottomY + row * wallStepY;
    const offset = (row % 2) * (Math.PI / wallCols);
    for (let col = 0; col < wallCols; col++) {
      const angle = (col / wallCols) * Math.PI * 2 + offset;
      const pos = new THREE.Vector3(Math.cos(angle) * wallRadius, y, Math.sin(angle) * wallRadius);
      const normal = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      group.add(placeHexCell(pos, normal, 1.12));
    }
  }

  const roofDepth = roofApexY - visualRoofStartY;
  const roofRings = [
    { y: visualRoofStartY + roofDepth * 0.05, count: 26, scale: 1.16, angleOffset: 0.0 },
    { y: visualRoofStartY + roofDepth * 0.16, count: 22, scale: 1.02, angleOffset: Math.PI / 22 },
    { y: visualRoofStartY + roofDepth * 0.3, count: 18, scale: 0.9, angleOffset: Math.PI / 18 },
    { y: visualRoofStartY + roofDepth * 0.48, count: 14, scale: 0.76, angleOffset: Math.PI / 14 },
    { y: visualRoofStartY + roofDepth * 0.66, count: 10, scale: 0.62, angleOffset: Math.PI / 10 },
    { y: visualRoofStartY + roofDepth * 0.82, count: 8, scale: 0.48, angleOffset: Math.PI / 8 },
    { y: visualRoofStartY + roofDepth * 0.93, count: 6, scale: 0.36, angleOffset: Math.PI / 12 },
  ];
  for (const ring of roofRings) {
    const ringRadius = getVisualRadiusAtHeight(ring.y);
    for (let i = 0; i < ring.count; i++) {
      const angle = (i / ring.count) * Math.PI * 2 + (ring.angleOffset ?? 0);
      const pos = new THREE.Vector3(Math.cos(angle) * ringRadius, ring.y, Math.sin(angle) * ringRadius);
      const normal = ring.y <= roofTransitionY
        ? new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle))
        : pos.clone().sub(roofCenter).normalize();
      group.add(placeHexCell(pos, normal, ring.scale));
    }
  }

  group.add(placeHexCell(new THREE.Vector3(0, roofApexY - 0.06, 0), new THREE.Vector3(0, -1, 0), 0.34));
  group.add(placeHexCell(new THREE.Vector3(0.9, roofApexY - 0.14, 0), new THREE.Vector3(0, -1, 0), 0.26));
  group.add(placeHexCell(new THREE.Vector3(-0.9, roofApexY - 0.14, 0), new THREE.Vector3(0, -1, 0), 0.26));

  const baseGeo = new THREE.CylinderGeometry(radius + 0.1, radius + 0.1, 1.5, 18, 1, true);
  const brickMat = new THREE.MeshStandardMaterial({ color: 0x6d5b52, roughness: 0.9, flatShading: true });
  const baseWall = new THREE.Mesh(baseGeo, brickMat);
  baseWall.name = 'domeBaseWall';
  baseWall.position.y = 0.75;
  group.add(baseWall);

  const baseTrim = new THREE.Mesh(
    new THREE.TorusGeometry(radius + 0.02, 0.18, 8, 32),
    brickMat,
  );
  baseTrim.name = 'domeBaseTrim';
  baseTrim.rotation.x = Math.PI / 2;
  baseTrim.position.y = 1.48;
  group.add(baseTrim);

  return group;
}

export function createGroundMesh(radius) {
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
    new THREE.MeshStandardMaterial({ color: 0x638d51, roughness: 1, flatShading: true })
  );
  top.name = 'groundTop';
  top.rotation.x = -Math.PI / 2;
  top.position.y = ARENA_GROUND_Y;
  top.receiveShadow = true;
  group.add(top);

  const mossRing = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.28, radius * 0.66, 48),
    new THREE.MeshStandardMaterial({ color: 0x486d3e, roughness: 1, emissive: 0x162312, emissiveIntensity: 0.08, side: THREE.DoubleSide, flatShading: true })
  );
  mossRing.name = 'groundMossRing';
  mossRing.rotation.x = -Math.PI / 2;
  mossRing.position.y = ARENA_GROUND_Y + 0.005;
  group.add(mossRing);

  const stoneRing = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.08, radius * 0.22, 24),
    new THREE.MeshStandardMaterial({ color: 0x8d8a74, roughness: 0.96, emissive: 0x1d1b14, emissiveIntensity: 0.04, side: THREE.DoubleSide, flatShading: true })
  );
  stoneRing.name = 'groundStoneRing';
  stoneRing.rotation.x = -Math.PI / 2;
  stoneRing.position.y = ARENA_GROUND_Y + 0.01;
  group.add(stoneRing);

  const pathMat = new THREE.MeshStandardMaterial({ color: 0x7f7964, roughness: 0.98, flatShading: true });
  for (let i = 0; i < 6; i++) {
    const path = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.16, 0.035, radius * 0.92), pathMat);
    path.name = 'groundPathSegment';
    path.position.y = ARENA_GROUND_Y + 0.018;
    path.rotation.y = (i / 6) * Math.PI * 2;
    group.add(path);
  }

  const tuftMat = new THREE.MeshStandardMaterial({ color: 0x7ea95a, roughness: 0.98, flatShading: true });
  for (let i = 0; i < 18; i++) {
    const tuft = new THREE.Group();
    tuft.name = 'groundGrassTuft';
    const angle = (i / 18) * Math.PI * 2;
    const ringRadius = radius * (0.42 + (i % 3) * 0.11);
    tuft.position.set(Math.cos(angle) * ringRadius, ARENA_GROUND_Y + 0.02, Math.sin(angle) * ringRadius);
    tuft.rotation.y = angle;
    for (let bladeIndex = 0; bladeIndex < 3; bladeIndex++) {
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.58 + bladeIndex * 0.08, 5), tuftMat);
      blade.position.y = 0.18;
      blade.position.x = (bladeIndex - 1) * 0.08;
      blade.rotation.z = (bladeIndex - 1) * 0.18;
      tuft.add(blade);
    }
    group.add(tuft);
  }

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
    recolorMushroomMesh(loaded);
    enrichMushroomMesh(loaded);
    return loaded;
  }

  const group = new THREE.Group();
  const stemGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.3, 6);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0xe5d5b8, roughness: 0.92, flatShading: true });
  const stem = new THREE.Mesh(stemGeo, stemMat);
  stem.name = 'mushroomStem';
  stem.position.y = 0.15;
  group.add(stem);

  const capGeo = new THREE.SphereGeometry(0.15, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const capMat = new THREE.MeshStandardMaterial({ color: 0xb49667, emissive: 0x483621, emissiveIntensity: 0.08, roughness: 0.88, flatShading: true });
  const cap = new THREE.Mesh(capGeo, capMat);
  cap.name = 'mushroomCap';
  cap.position.y = 0.28;
  group.add(cap);

  // white dots
  const dotGeo = new THREE.SphereGeometry(0.025, 4, 3);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xf7efd9 });
  for (let i = 0; i < 5; i++) {
    const dot = new THREE.Mesh(dotGeo, dotMat);
    const angle = (i / 5) * Math.PI * 2;
    dot.position.set(Math.cos(angle) * 0.1, 0.32, Math.sin(angle) * 0.1);
    group.add(dot);
  }

  group.userData.decorPalette = 'earthy-mushroom';
  group.userData.radius = 0.42;

  return group;
}

export function createGrassPatch() {
  const group = new THREE.Group();
  group.name = 'grass';

  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x455d72,
    emissive: 0x172636,
    emissiveIntensity: 0.16,
    roughness: 0.42,
    metalness: 0.48,
    flatShading: true,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xe5f9ff,
    emissive: 0x74e6ff,
    emissiveIntensity: 0.34,
    transparent: true,
    opacity: 0.82,
    roughness: 0.14,
    metalness: 0.02,
    depthWrite: false,
  });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 3.4, 6), trunkMat);
  trunk.position.y = 1.7;
  group.add(trunk);

  const orbGeo = new THREE.SphereGeometry(0.52, 12, 12);
  const orbs = [
    { x: 0, y: 2.7, z: 0, s: 1.04 },
    { x: -0.38, y: 3.08, z: 0.14, s: 0.76 },
    { x: 0.42, y: 3.16, z: -0.08, s: 0.8 },
    { x: 0.12, y: 3.6, z: 0.34, s: 0.58 },
    { x: -0.08, y: 3.88, z: -0.3, s: 0.5 },
  ];
  for (const orb of orbs) {
    const mesh = new THREE.Mesh(orbGeo, glowMat.clone());
    mesh.position.set(orb.x, orb.y, orb.z);
    mesh.scale.setScalar(orb.s);
    group.add(mesh);
  }

  group.userData.radius = 0.92;
  group.userData.collisionTemplate = orbs.map((orb) => ({
    offsetX: orb.x,
    offsetZ: orb.z,
    radius: 0.42 * orb.s,
    top: orb.y + 0.44 * orb.s,
  }));
  return group;
}

export function recolorGrassPatch(group) {
  group.userData.decorPalette = 'cyber-grove';
  group.traverse((node) => {
    if (!node?.isMesh || !node.material) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (!material?.color) continue;
      if (material.color.g >= material.color.r && material.color.g >= material.color.b) {
        material.color.setHex(0xe8fbff);
        if (material.emissive) material.emissive.setHex(0x4ccfff);
      } else {
        material.color.setHex(0x7b8f9f);
        if (material.emissive) material.emissive.setHex(0x1e2a36);
      }
      material.roughness = Math.min(1, (material.roughness ?? 0.8) + 0.08);
    }
  });
}

function enrichGrassPatch(group) {
  if (group.userData?.enrichedGrassPatch) return;
  group.userData.enrichedGrassPatch = true;

  const leafGeo = new THREE.SphereGeometry(0.28, 10, 8);
  const glowGeo = new THREE.SphereGeometry(0.12, 10, 8);
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0xc9f6ff,
    emissive: 0x47d9ff,
    emissiveIntensity: 0.18,
    roughness: 0.52,
    metalness: 0.05,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xf7c8ff,
    emissive: 0xff86ef,
    emissiveIntensity: 0.42,
    roughness: 0.22,
    metalness: 0.03,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  for (let ring = 0; ring < 3; ring++) {
    const count = 3 + ring * 2;
    const radius = 0.34 + ring * 0.24;
    const y = 2.1 + ring * 0.56;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + ring * 0.18;
      const leaf = new THREE.Mesh(leafGeo, leafMat.clone());
      leaf.position.set(Math.cos(angle) * radius, y + Math.sin(angle * 2) * 0.18, Math.sin(angle) * radius);
      leaf.scale.set(0.7, 1.28, 0.42);
      group.add(leaf);
    }
  }

  for (let i = 0; i < 4; i++) {
    const glow = new THREE.Mesh(glowGeo, glowMat.clone());
    const angle = (i / 4) * Math.PI * 2;
    glow.position.set(Math.cos(angle) * 0.52, 3.0 + (i % 2) * 0.18, Math.sin(angle) * 0.52);
    glow.scale.set(0.92, 1.32, 0.92);
    group.add(glow);
  }
}

function enrichMushroomMesh(group) {
  if (group.userData?.enrichedMushroomPatch) return;
  group.userData.enrichedMushroomPatch = true;
  const haloMat = new THREE.MeshStandardMaterial({
    color: 0xfff2b8,
    emissive: 0xffb14d,
    emissiveIntensity: 0.36,
    transparent: true,
    opacity: 0.7,
    roughness: 0.22,
    metalness: 0.02,
    depthWrite: false,
  });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 8, 20), haloMat);
  halo.rotation.x = Math.PI * 0.5;
  halo.scale.setScalar(0.8);
  halo.position.y = 0.28;
  group.add(halo);
}

export function recolorFairyMesh(group, color) {
  const fallbackDressColor = new THREE.Color(1.0, 0.141263291, 0.456411034);
  const torso = group.getObjectByName('fairyTorso');
  const skirt = group.getObjectByName('fairySkirt');
  const hair = group.getObjectByName('fairyHair');
  const wingL = group.getObjectByName('fairyWingL');
  const wingR = group.getObjectByName('fairyWingR');
  const wingLMesh = group.getObjectByName('fairyWingLMesh');
  const wingRMesh = group.getObjectByName('fairyWingRMesh');
  const star = group.getObjectByName('fairyStar');
  const glow = group.getObjectByName('fairyGlow');
  const launcher = group.getObjectByName('fairyLauncher');
  const launcherBarrel = group.getObjectByName('fairyLauncherBarrel');
  const hasNamedFairyParts = !!(torso || skirt || hair || wingL || wingR || wingLMesh || wingRMesh || star || glow || launcher || launcherBarrel);
  let torsoBaseColor = torso?.material?.color ? torso.material.color.clone() : fallbackDressColor;

  const recolorDressMaterial = (material) => {
    if (!material?.color) return;
    material.color.setHex(color);
    if (material.emissive) material.emissive.setHex(color);
    if (typeof material.emissiveIntensity === 'number') {
      material.emissiveIntensity = Math.max(material.emissiveIntensity, 0.3);
    }
  };

  const recolorIfDressLike = (material) => {
    if (!material?.color) return;
    const delta = Math.abs(material.color.r - torsoBaseColor.r)
      + Math.abs(material.color.g - torsoBaseColor.g)
      + Math.abs(material.color.b - torsoBaseColor.b);
    if (delta < 0.12) {
      recolorDressMaterial(material);
    }
  };

  const recolorNamelessPaletteMaterial = (material) => {
    if (!material?.color) return;
    material.color.setHex(color);
    if (material.emissive) material.emissive.setHex(color);
  };

  if (torso?.material) recolorDressMaterial(torso.material);
  if (skirt?.material) recolorDressMaterial(skirt.material);
  if (hair?.material) {
    hair.material.color.setHex(color);
    hair.material.emissive.setHex(color);
  }
  if (wingLMesh?.material) {
    wingLMesh.material.color?.setHex?.(color);
    wingLMesh.material.emissive.setHex(color);
    wingLMesh.material.emissiveIntensity = Math.max(wingLMesh.material.emissiveIntensity ?? 0, 0.22);
  }
  if (wingRMesh?.material) {
    wingRMesh.material.color?.setHex?.(color);
    wingRMesh.material.emissive.setHex(color);
    wingRMesh.material.emissiveIntensity = Math.max(wingRMesh.material.emissiveIntensity ?? 0, 0.22);
  }
  if (star?.material) {
    star.material.emissive.setHex(0xffcc55);
  }
  if (glow?.material) {
    glow.material.color.setHex(color);
    glow.material.emissive.setHex(color);
    glow.material.emissiveIntensity = Math.max(glow.material.emissiveIntensity ?? 0, 0.48);
  }

  // Loaded GLB fairies may not preserve all mesh names, so also recolor any dress-like
  // material that matched the original torso color in the exported template.
  group.traverse((node) => {
    if (!node?.isMesh || !node.material) return;
    if (Array.isArray(node.material)) {
      for (const material of node.material) {
        if (hasNamedFairyParts) recolorIfDressLike(material);
        else recolorNamelessPaletteMaterial(material);
      }
      return;
    }
    if (hasNamedFairyParts) recolorIfDressLike(node.material);
    else recolorNamelessPaletteMaterial(node.material);
  });

  group.userData.wings = [wingL, wingR].filter(Boolean);
  group.userData.bodyMat = torso?.material ?? null;
  group.userData.wingMat = wingLMesh?.material ?? null;
  group.userData.star = star ?? null;
  group.userData.glow = glow ?? null;
  group.userData.launcher = launcher ?? null;
  group.userData.launcherBarrel = launcherBarrel ?? null;
}

export function recolorMushroomMesh(group) {
  group.userData.decorPalette = 'earthy-mushroom';
  group.traverse((node) => {
    if (!node?.isMesh || !node.material?.color) return;
    const { color } = node.material;
    const looksRedCap = color.r > color.g * 1.15 && color.r > color.b * 1.3;
    const looksBrightSpot = color.r > 0.8 && color.g > 0.8 && color.b > 0.8;

    if (looksRedCap) {
      color.setHex(0xb49667);
      if (node.material.emissive) node.material.emissive.setHex(0x483621);
    } else if (looksBrightSpot) {
      color.setHex(0xf7efd9);
    } else {
      color.setHex(0xe5d5b8);
      if (node.material.emissive) node.material.emissive.setHex(0x2a2116);
    }
  });
}
