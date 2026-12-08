import * as THREE from 'three';
import { DITHER_FADE_GLSL } from './ditherFade.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FAIRY_RADIUS, FAIRY_VISUAL_GROUND_OFFSET, ARENA_GROUND_Y, ARENA_HEIGHT, COLOR_PLAYER, COLOR_ROCKET, COLOR_NECTAR, COLOR_WATER } from '../constants.js';
import { createModelInstance, hasModelInstance } from '../assets/ModelLibrary.js';

const _shared = {};

function getSharedGeo(key, factory) {
  if (!_shared[key]) _shared[key] = factory();
  return _shared[key];
}

function applyAnimeMaterialTuning(material, options = {}) {
  const materials = Array.isArray(material) ? material : [material];
  for (const entry of materials) {
    if (!entry) continue;
    if (options.color && entry.color) entry.color.copy(options.color);
    if (options.emissive && entry.emissive) entry.emissive.copy(options.emissive);
    if (typeof options.emissiveIntensity === 'number' && 'emissiveIntensity' in entry) {
      entry.emissiveIntensity = options.emissiveIntensity;
    }
    if (typeof options.roughness === 'number' && 'roughness' in entry) entry.roughness = options.roughness;
    if (typeof options.metalness === 'number' && 'metalness' in entry) entry.metalness = options.metalness;
    if (typeof options.transparent === 'boolean') entry.transparent = options.transparent;
    if (typeof options.opacity === 'number') entry.opacity = options.opacity;
    if (typeof options.side === 'number') entry.side = options.side;
    if (typeof options.depthWrite === 'boolean') entry.depthWrite = options.depthWrite;
    if (typeof options.depthTest === 'boolean') entry.depthTest = options.depthTest;
    if (typeof options.flatShading === 'boolean' && 'flatShading' in entry && entry.flatShading !== options.flatShading) {
      entry.flatShading = options.flatShading;
      entry.needsUpdate = true;
    }
  }
}

function applyFairyAnimeProfile(group) {
  if (group.userData?.fairyAnimeProfileApplied) return;

  const head = group.getObjectByName('fairyHead');
  const torso = group.getObjectByName('fairyTorso');
  const vest = group.getObjectByName('fairyVest');
  const skirt = group.getObjectByName('fairySkirt');
  const hair = group.getObjectByName('fairyHair');
  const ponyL = group.getObjectByName('fairyHairPonyL');
  const ponyR = group.getObjectByName('fairyHairPonyR');
  const eyeL = group.getObjectByName('fairyEyeL');
  const eyeR = group.getObjectByName('fairyEyeR');
  const sparkleL = group.getObjectByName('fairyEyeSparkleL');
  const sparkleR = group.getObjectByName('fairyEyeSparkleR');
  const blushL = group.getObjectByName('fairyBlushL');
  const blushR = group.getObjectByName('fairyBlushR');

  // Ensure scale vectors exist on nodes so we can safely multiply them.
  for (const node of [head, torso, vest, skirt, hair, ponyL, ponyR, eyeL, eyeR, sparkleL, sparkleR, blushL, blushR]) {
    if (!node) continue;
    if (node.scale === undefined) node.scale = new THREE.Vector3(1, 1, 1);
    if (node.position === undefined) node.position = new THREE.Vector3(0, 0, 0);
  }
  if (head) {
    head.scale.multiply(new THREE.Vector3(1.14, 1.18, 1.08));
    head.position.y += FAIRY_RADIUS * 0.04;
  }
  if (torso) {
    torso.scale.multiply(new THREE.Vector3(0.92, 1.02, 0.92));
    torso.position.y -= FAIRY_RADIUS * 0.02;
  }
  if (vest) {
    vest.scale.multiply(new THREE.Vector3(0.94, 1.02, 0.9));
    vest.position.y -= FAIRY_RADIUS * 0.015;
  }
  if (skirt) {
    skirt.scale.multiply(new THREE.Vector3(0.96, 1.04, 0.92));
  }
  if (hair) {
    hair.scale.multiply(new THREE.Vector3(1.04, 1.08, 1.02));
    hair.position.y += FAIRY_RADIUS * 0.02;
  }
  if (ponyL) ponyL.scale.multiply(new THREE.Vector3(1.06, 1.08, 1.02));
  if (ponyR) ponyR.scale.multiply(new THREE.Vector3(1.06, 1.08, 1.02));
  if (eyeL) eyeL.scale.multiply(new THREE.Vector3(0.96, 1.18, 1.06));
  if (eyeR) eyeR.scale.multiply(new THREE.Vector3(0.96, 1.18, 1.06));
  if (sparkleL) sparkleL.scale.multiplyScalar(1.28);
  if (sparkleR) sparkleR.scale.multiplyScalar(1.28);
  if (blushL) blushL.scale.multiply(new THREE.Vector3(1.18, 1.06, 1));
  if (blushR) blushR.scale.multiply(new THREE.Vector3(1.18, 1.06, 1));

  group.userData.fairyAnimeProfileApplied = true;
}

// The profile above enlarges the head but leaves the face where it was modelled, and that is now
// under the head's surface: the eyes and the blush were inside the head and only showed when the
// camera clipped into it. (The model file was exported with the profile applied and gets it once
// more when it is loaded, so there the head has grown twice.) Every face part moves out along the
// line from the head's centre until it is as far above (or below) the surface as it was modelled.
// The head as modelled, before any profile (createFairyMesh below builds it with these numbers):
const FAIRY_MODELLED_HEAD_CENTRE = new THREE.Vector3(0, FAIRY_RADIUS * 1.62, FAIRY_RADIUS * 0.03);
const FAIRY_MODELLED_HEAD_HALF = new THREE.Vector3(FAIRY_RADIUS * 0.68, FAIRY_RADIUS * 0.68 * 1.04, FAIRY_RADIUS * 0.68 * 0.96);
const FAIRY_FACE_PART_NAMES = [
  'fairyEyeL', 'fairyEyeR', 'fairyEyeSparkleL', 'fairyEyeSparkleR',
  'fairyBlushL', 'fairyBlushR', 'fairyCheekGlowL', 'fairyCheekGlowR',
];
const _faceHalf = new THREE.Vector3();
const _faceDir = new THREE.Vector3();

/** Distance from the centre of an axis-aligned ellipsoid to its surface along a unit direction. */
function ellipsoidRadiusAlong(direction, half) {
  return 1 / Math.hypot(direction.x / half.x, direction.y / half.y, direction.z / half.z);
}

function seatFairyFaceOnHead(group) {
  if (group.userData?.fairyFaceSeated) return;
  group.userData.fairyFaceSeated = true;
  const head = group.getObjectByName('fairyHead');
  if (!head?.geometry) return;
  if (!head.geometry.boundingBox) head.geometry.computeBoundingBox();
  head.geometry.boundingBox.getSize(_faceHalf).multiplyScalar(0.5).multiply(head.scale);
  if (!(_faceHalf.x > 0 && _faceHalf.y > 0 && _faceHalf.z > 0)) return;
  for (const name of FAIRY_FACE_PART_NAMES) {
    const part = group.getObjectByName(name);
    if (!part || part.parent !== head.parent) continue;
    _faceDir.copy(part.position).sub(FAIRY_MODELLED_HEAD_CENTRE);
    const distance = _faceDir.length();
    if (distance < 1e-6) continue;
    _faceDir.divideScalar(distance);
    const offset = distance - ellipsoidRadiusAlong(_faceDir, FAIRY_MODELLED_HEAD_HALF);
    part.position.copy(head.position).addScaledVector(_faceDir, ellipsoidRadiusAlong(_faceDir, _faceHalf) + offset);
  }
}

// How much of its own light each part of a fairy gives off, and how far the skin and the hair
// move away from the plain team colour. With the old values (the body at 0.94 and more, and the
// larger of this and the model file's own value) the glow outshone the scene lights several times
// over, so a fairy was one flat patch of its team colour: no head, no hair, no dress to tell apart.
// These keep it luminous and unmistakably of its team, and let the sun shape it.
const FAIRY_EMISSIVE = Object.freeze({ dress: 0.54, body: 0.66, hair: 0.44, wing: 0.52, accent: 0.5, accentWarm: 0.6, boot: 0.24 });
const FAIRY_SKIN_PEARL = 0.5; // share of pearl white in the skin (head, arms, legs)
const FAIRY_HAIR_LIGHTNESS_SHIFT = -0.08; // hair is a deeper shade of the team colour

function buildFairyPalette(color) {
  const accent = new THREE.Color(color);
  const sakura = new THREE.Color(0xffbfd8);
  const pearl = new THREE.Color(0xfff8ff);
  const butter = new THREE.Color(0xffeca8);
  const aqua = new THREE.Color(0xb4f0ff);
  return {
    accent,
    dress: accent.clone().lerp(sakura, 0.24).lerp(pearl, 0.16),
    body: accent.clone().lerp(pearl, FAIRY_SKIN_PEARL).lerp(butter, 0.06),
    hair: accent.clone().lerp(butter, 0.18).lerp(pearl, 0.08).offsetHSL(0, -0.04, FAIRY_HAIR_LIGHTNESS_SHIFT),
    wing: accent.clone().lerp(pearl, 0.64).lerp(aqua, 0.08),
    glow: accent.clone().lerp(butter, 0.18).lerp(pearl, 0.12),
    boot: accent.clone().offsetHSL(0.01, -0.08, -0.16),
  };
}

// The puffs the cloud is drawn with, in the mesh's own space (the head mesh is scaled by the
// cloud's radius, a tail segment by its own scale): unit spheres at `position` stretched by
// `scale`. The cloud catches by the same puffs (CloudCatchShape.js).
const freezePuffs = (puffs) => Object.freeze(puffs.map((puff) => Object.freeze({
  name: puff.name,
  position: Object.freeze(puff.position),
  scale: Object.freeze(puff.scale),
})));

export const CLOUD_HEAD_PUFFS = freezePuffs([
  { name: 'cloudPuffCoreA', position: [0, 0.04, 0], scale: [1.34, 0.96, 1.18] },
  { name: 'cloudPuffCoreB', position: [-0.46, -0.08, 0.3], scale: [0.92, 0.82, 0.88] },
  { name: 'cloudPuffCoreC', position: [0.52, -0.02, -0.28], scale: [0.98, 0.8, 0.92] },
  { name: 'cloudPuffFront', position: [0, 0.16, 0.92], scale: [0.88, 0.72, 0.8] },
  { name: 'cloudPuffBack', position: [0.02, 0.12, -0.96], scale: [0.9, 0.76, 0.84] },
  { name: 'cloudPuffLeft', position: [-1.02, 0.05, 0.04], scale: [0.84, 0.68, 0.8] },
  { name: 'cloudPuffRight', position: [1.02, 0.08, -0.02], scale: [0.86, 0.7, 0.82] },
  { name: 'cloudPuffUpperLeft', position: [-0.62, 0.56, 0.2], scale: [0.72, 0.64, 0.68] },
  { name: 'cloudPuffUpperRight', position: [0.58, 0.62, -0.18], scale: [0.76, 0.66, 0.7] },
  { name: 'cloudPuffLowerFront', position: [0.18, -0.34, 0.54], scale: [0.8, 0.58, 0.68] },
  { name: 'cloudPuffSeamTop', position: [0.05, 0.94, 0.06], scale: [0.62, 0.42, 0.56] },
  { name: 'cloudPuffSeamBottom', position: [-0.02, -0.66, -0.04], scale: [0.68, 0.36, 0.58] },
]);

export const CLOUD_SEGMENT_PUFFS = freezePuffs([
  { name: 'cloudPuffSegmentCore', position: [0, 0.02, 0], scale: [1.08, 0.84, 0.98] },
  { name: 'cloudPuffSegmentFront', position: [0.52, 0.08, 0.24], scale: [0.72, 0.58, 0.66] },
  { name: 'cloudPuffSegmentBack', position: [-0.5, -0.02, -0.22], scale: [0.7, 0.56, 0.64] },
  { name: 'cloudPuffSegmentTop', position: [0.08, 0.44, -0.08], scale: [0.68, 0.56, 0.62] },
  { name: 'cloudPuffSegmentBottom', position: [-0.04, -0.28, 0.1], scale: [0.74, 0.48, 0.62] },
  { name: 'cloudPuffSegmentSeamTop', position: [0, 0.64, 0.04], scale: [0.54, 0.32, 0.48] },
  { name: 'cloudPuffSegmentSeamBottom', position: [0, -0.54, -0.02], scale: [0.56, 0.3, 0.5] },
]);

function buildCloudPuffDefinitions(isHead) {
  return isHead ? CLOUD_HEAD_PUFFS : CLOUD_SEGMENT_PUFFS;
}

function applyCloudRuntimeProfile(group, radius, isHead) {
  const puffs = [];
  const puffColor = new THREE.Color(isHead ? 0xfaf2ff : 0xf6f5ff);
  const puffEmissive = new THREE.Color(isHead ? 0xc0dfff : 0xb3c8ff);
  const rimColor = new THREE.Color(isHead ? 0xfff0ff : 0xf2f6ff);
  const rimEmissive = new THREE.Color(isHead ? 0xffb2e8 : 0x8fdcff);
  group.userData.radius = radius;
  group.scale.setScalar(radius);
  group.traverse((node) => {
    if (!node?.isMesh) return;
    node.castShadow = false;
    node.receiveShadow = false;
    if (node.name.startsWith('cloudPuff')) {
      applyAnimeMaterialTuning(node.material, {
        color: puffColor,
        emissive: puffEmissive,
        emissiveIntensity: isHead ? 0.2 : 0.14,
        roughness: 0.56,
        metalness: 0.01,
        flatShading: false,
      });
    } else if (node.name.startsWith('cloudRim')) {
      applyAnimeMaterialTuning(node.material, {
        color: rimColor,
        emissive: rimEmissive,
        emissiveIntensity: 0.16,
        roughness: 0.18,
        metalness: 0.02,
        flatShading: false,
      });
    } else if (node.name === 'lightning') {
      applyAnimeMaterialTuning(node.material, {
        color: new THREE.Color(0xffd4fa),
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      });
    }
    if (node.name.startsWith('cloudPuff')) {
      const index = puffs.length;
      node.userData.phase = index * 0.77 + (isHead ? 0.2 : 0.9);
      node.userData.baseY = node.position.y;
      node.userData.baseScaleX = node.scale.x;
      node.userData.baseScaleZ = node.scale.z;
      puffs.push(node);
    }
  });
  group.userData.puffs = puffs;
  group.userData.lightning = group.getObjectByName('lightning') ?? null;
  if (isHead) {
    const existingFace = group.getObjectByName('cloudFacePivot');
    existingFace?.removeFromParent?.();

    const eyeWhiteMat = new THREE.MeshBasicMaterial({
      color: 0xfff9ff,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      depthTest: true,
    });
    const pupilMat = new THREE.MeshBasicMaterial({
      color: 0x45648a,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
      depthTest: true,
    });
    const smileMat = new THREE.MeshBasicMaterial({
      color: 0x8e6f88,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      depthTest: true,
    });

    const facePivot = new THREE.Group();
    facePivot.name = 'cloudFacePivot';
    facePivot.position.set(0, 0.2, 1.80);

    const eyeGeo = getSharedGeo('cloudEyeBall3d', () => new THREE.SphereGeometry(0.2, 18, 14));
    const pupilGeo = getSharedGeo('cloudPupil3d', () => new THREE.SphereGeometry(0.09, 14, 12));
    const smileGeo = getSharedGeo('cloudSmile3d', () => new THREE.TorusGeometry(0.19, 0.024, 8, 28, Math.PI));

    const eyeL = new THREE.Mesh(eyeGeo, eyeWhiteMat);
    eyeL.name = 'cloudEyeL';
    eyeL.position.set(-0.34, 0.12, 0.03);
    eyeL.scale.set(1, 0.88, 0.46);
    eyeL.renderOrder = 14;
    facePivot.add(eyeL);

    const eyeR = eyeL.clone();
    eyeR.name = 'cloudEyeR';
    eyeR.position.x *= -1;
    facePivot.add(eyeR);

    const pupilL = new THREE.Mesh(pupilGeo, pupilMat);
    pupilL.name = 'cloudPupilL';
    pupilL.position.set(-0.34, 0.1, 0.12);
    pupilL.scale.set(0.92, 1.08, 0.74);
    pupilL.renderOrder = 15;
    facePivot.add(pupilL);

    const pupilR = pupilL.clone();
    pupilR.name = 'cloudPupilR';
    pupilR.position.x *= -1;
    facePivot.add(pupilR);

    const smile = new THREE.Mesh(smileGeo, smileMat);
    smile.name = 'cloudSmile';
    smile.rotation.z = Math.PI;
    smile.position.set(0, -0.2, 0.04);
    smile.scale.set(1, 0.82, 0.42);
    smile.renderOrder = 14;
    facePivot.add(smile);

    const cheekGeo = getSharedGeo('cloudCheek3d', () => new THREE.SphereGeometry(0.07, 12, 10));
    const cheekMat = new THREE.MeshBasicMaterial({
      color: 0xf1b8a1,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      depthTest: true,
    });
    const cheekL = new THREE.Mesh(cheekGeo, cheekMat);
    cheekL.name = 'cloudCheekL';
    cheekL.position.set(-0.56, -0.04, 0.06);
    cheekL.scale.set(1.5, 0.84, 0.5);
    cheekL.renderOrder = 14;
    facePivot.add(cheekL);

    const cheekR = cheekL.clone();
    cheekR.name = 'cloudCheekR';
    cheekR.position.x *= -1;
    facePivot.add(cheekR);

    group.add(facePivot);
    group.userData.facePivot = facePivot;
    group.userData.pupils = [pupilL, pupilR];
  } else {
    group.userData.facePivot = null;
    group.userData.pupils = [];
  }
  return group;
}

function isNodeUnderNamedParent(node, matcher) {
  let current = node?.parent ?? null;
  while (current) {
    if (matcher(current)) return true;
    current = current.parent ?? null;
  }
  return false;
}

function isFairyWingNode(node) {
  const name = typeof node?.name === 'string' ? node.name : '';
  if (name.startsWith('fairyWing')) return true;
  return isNodeUnderNamedParent(node, (parent) => typeof parent?.name === 'string' && parent.name.startsWith('fairyWing'));
}

function collectFairyWingMaterials(group) {
  const materials = [];
  const seen = new Set();
  group.traverse((node) => {
    if (!node?.isMesh || !node.material || !isFairyWingNode(node)) return;
    const bucket = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of bucket) {
      if (!material || seen.has(material)) continue;
      seen.add(material);
      materials.push(material);
    }
  });
  return materials;
}

function applyFairyWingProfile(group) {
  if (group.userData?.fairyWingProfileApplied) return;
  const leftWing = group.getObjectByName('fairyWingL');
  const rightWing = group.getObjectByName('fairyWingR');
  for (const wing of [leftWing, rightWing]) {
    if (!wing) continue;
    wing.position.x *= 0.72;
    wing.position.z *= 0.72;
    wing.scale.multiplyScalar(0.76);
  }
  group.userData.fairyWingProfileApplied = true;
}

export function createCloudMesh(radius = 1, isHead = false) {
  const modelKey = isHead ? 'cloud-head' : 'cloud-segment';
  const loaded = createModelInstance(modelKey);
  if (loaded) {
    return applyCloudRuntimeProfile(loaded, radius, isHead);
  }

  const group = new THREE.Group();
  const puffMaterial = new THREE.MeshStandardMaterial({
    color: 0xf9f3ff,
    emissive: 0xbfdcff,
    emissiveIntensity: isHead ? 0.24 : 0.18,
    roughness: 0.56,
    metalness: 0.02,
    flatShading: false,
  });
  const rimMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff1ff,
    emissive: 0x9ddcff,
    emissiveIntensity: 0.14,
    roughness: 0.18,
    metalness: 0.04,
    flatShading: false,
  });
  const puffGeometry = getSharedGeo(`cloudPuff${isHead ? 'Head' : 'Segment'}`, () => new THREE.IcosahedronGeometry(1, isHead ? 4 : 3));
  const rimGeometry = getSharedGeo(`cloudRim${isHead ? 'Head' : 'Segment'}`, () => new THREE.TorusGeometry(isHead ? 1.14 : 0.88, isHead ? 0.08 : 0.06, 10, 24));

  for (const def of buildCloudPuffDefinitions(isHead)) {
    const puff = new THREE.Mesh(puffGeometry, puffMaterial.clone());
    puff.name = def.name;
    puff.position.set(def.position[0], def.position[1], def.position[2]);
    puff.scale.set(def.scale[0], def.scale[1], def.scale[2]);
    group.add(puff);
  }

  const rim = new THREE.Mesh(rimGeometry, rimMaterial);
  rim.name = isHead ? 'cloudRimHead' : 'cloudRimSegment';
  rim.rotation.x = Math.PI * 0.5;
  rim.position.y = isHead ? -0.06 : -0.02;
  group.add(rim);

  if (isHead) {
    const lightning = new THREE.Mesh(
      getSharedGeo('cloudLightning', () => new THREE.OctahedronGeometry(0.78, 1)),
      new THREE.MeshBasicMaterial({
        color: 0xffd6fb,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    lightning.name = 'lightning';
    lightning.scale.set(0.76, 0.52, 0.7);
    group.add(lightning);

    const facePivot = new THREE.Group();
    facePivot.name = 'cloudFacePivot';
    facePivot.position.set(0, 0.22, 1.2);
    const eyeWhiteMat = new THREE.MeshBasicMaterial({
      color: 0xfff9ff,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
      depthTest: false,
    });
    const pupilMat = new THREE.MeshBasicMaterial({
      color: 0x26446a,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      depthTest: false,
    });
    const eyeGeo = getSharedGeo('cloudEyeWhite', () => new THREE.CircleGeometry(0.26, 20));
    const pupilGeo = getSharedGeo('cloudPupil', () => new THREE.CircleGeometry(0.11, 16));

    const eyeL = new THREE.Mesh(eyeGeo, eyeWhiteMat);
    eyeL.name = 'cloudEyeL';
    eyeL.position.set(-0.36, 0.1, 0.02);
    eyeL.scale.set(1, 0.84, 1);
    eyeL.renderOrder = 12;
    facePivot.add(eyeL);

    const eyeR = eyeL.clone();
    eyeR.name = 'cloudEyeR';
    eyeR.position.x *= -1;
    facePivot.add(eyeR);

    const pupilL = new THREE.Mesh(pupilGeo, pupilMat);
    pupilL.name = 'cloudPupilL';
    pupilL.position.set(-0.36, 0.09, 0.04);
    pupilL.scale.set(1, 1.12, 1);
    pupilL.renderOrder = 13;
    facePivot.add(pupilL);

    const pupilR = pupilL.clone();
    pupilR.name = 'cloudPupilR';
    pupilR.position.x *= -1;
    facePivot.add(pupilR);

    const smile = new THREE.Mesh(
      getSharedGeo('cloudSmile', () => new THREE.TorusGeometry(0.18, 0.02, 8, 20, Math.PI)),
      new THREE.MeshBasicMaterial({
        color: 0x8c6988,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        depthTest: false,
      }),
    );
    smile.name = 'cloudSmile';
    smile.rotation.z = Math.PI;
    smile.position.set(0, -0.22, 0.05);
    smile.renderOrder = 13;
    facePivot.add(smile);

    group.add(facePivot);
  }

  return applyCloudRuntimeProfile(group, radius, isHead);
}

// ---------------------------------------------------------------------------
// Merged fairy rendering
//
// The loaded fairy has 51 meshes with 51 materials; double-sided transparent parts
// are even drawn twice. Here every fairy is drawn with two meshes that reproduce
// that rendering:
// - one opaque mesh with all opaque parts (launcher assembly included),
// - one transparent mesh with all transparent parts. Its index buffer keeps the
//   parts in the order three.js would draw them as separate objects (sorted every
//   frame by the same depth key), so the blending order between parts is unchanged.
// Static per-part material values (colour, opacity, emissive, roughness, metalness,
// unlit / flat / front-side flags) are baked into vertex attributes shared by all
// fairies with the same colours. Parts that are animated per fairy read their
// transform and material from uniforms filled from invisible stand-in nodes:
// fairyTorso, fairyGlow, fairyHalo, fairyBackAura, fairyWingL/R (+ one membrane and
// one accent mesh each), fairyLauncher, fairyLauncherBarrel and fairyStar. Those
// nodes and their materials are what Fairy._updateVisuals, recolorFairyMesh,
// Entity, CloudMonster and MomentumWeapon already manipulate, so they keep working.
// ---------------------------------------------------------------------------

const FAIRY_FLAG_UNLIT = 1;
const FAIRY_FLAG_FLAT = 2;
const FAIRY_FLAG_FRONT_ONLY = 4;
// colour rgb, opacity, emissive rgb (times intensity), roughness, metalness, flags
const FAIRY_PARAM_STRIDE = 10;
// Animated parts are scaled up to ~3.3x (star inside the launcher); keep culling bounds generous.
const FAIRY_ANIMATED_BOUND_SCALE = 4;

const MERGED_FAIRY_SPACES = {
  opaque: ['launcher', 'barrel', 'star'],
  transparent: ['glow', 'halo', 'backAura', 'wingL', 'wingR'],
};
const MERGED_FAIRY_SLOTS = {
  opaque: ['torso', 'star'],
  transparent: ['glow', 'halo', 'backAura', 'wingMembrane', 'wingAccent'],
};
// Stand-in node whose material feeds each slot.
const MERGED_FAIRY_SLOT_SOURCES = {
  torso: 'torso',
  star: 'star',
  glow: 'glow',
  halo: 'halo',
  backAura: 'backAura',
  wingMembrane: 'wingLMembrane',
  wingAccent: 'wingLAccent',
};
const FAIRY_KEY_NODE_NAMES = {
  torso: 'fairyTorso',
  star: 'fairyStar',
  glow: 'fairyGlow',
  halo: 'fairyHalo',
  backAura: 'fairyBackAura',
  launcher: 'fairyLauncher',
  barrel: 'fairyLauncherBarrel',
  wingL: 'fairyWingL',
  wingR: 'fairyWingR',
};
const FAIRY_UNSUPPORTED_MAPS = [
  'map', 'alphaMap', 'aoMap', 'lightMap', 'envMap', 'specularMap', 'emissiveMap',
  'normalMap', 'bumpMap', 'displacementMap', 'roughnessMap', 'metalnessMap',
];

let _fairyMergeLayout; // undefined: not built yet, null: the model cannot be merged
const _fairyMergeTemplates = new Map(); // colour -> { set, materials } or null
const _fairyStandInGeometry = new THREE.BufferGeometry();
const _mergeVector = new THREE.Vector3();
const _mergeBox = new THREE.Box3();

const MERGED_FAIRY_VERTEX_PARS = `
attribute vec2 fairyIds;
attribute vec4 fairyColor;
attribute vec4 fairyEmissive;
attribute vec2 fairyParams;
uniform mat4 fairySpaceMatrix[ FAIRY_SPACE_COUNT ];
uniform mat3 fairySpaceNormalMatrix[ FAIRY_SPACE_COUNT ];
uniform vec4 fairySlotColor[ FAIRY_SLOT_COUNT ];
uniform vec4 fairySlotEmissive[ FAIRY_SLOT_COUNT ];
uniform vec4 fairySlotParams[ FAIRY_SLOT_COUNT ];
varying vec4 vFairyColor;
varying vec4 vFairyEmissive;
varying vec4 vFairyParams;
`;

const MERGED_FAIRY_BEGIN_NORMAL = `
int fairySlot = int( fairyIds.x + 0.5 );
int fairySpace = int( fairyIds.y + 0.5 );
vec2 fairyMaterial = fairyParams;
vFairyColor = fairyColor;
vFairyEmissive = fairyEmissive;
if ( fairySlot > 0 ) {
	vFairyColor = fairySlotColor[ fairySlot - 1 ];
	vFairyEmissive = fairySlotEmissive[ fairySlot - 1 ];
	fairyMaterial = fairySlotParams[ fairySlot - 1 ].xy;
}
int fairyFlags = int( fairyMaterial.y + 0.5 );
vFairyParams = vec4( fairyMaterial.x, float( fairyFlags & 1 ), float( ( fairyFlags >> 1 ) & 1 ), float( ( fairyFlags >> 2 ) & 1 ) );
vec3 objectNormal = vec3( normal );
if ( fairySpace > 0 ) objectNormal = fairySpaceNormalMatrix[ fairySpace - 1 ] * objectNormal;
`;

const MERGED_FAIRY_BEGIN_VERTEX = `
vec3 transformed = vec3( position );
if ( fairySpace > 0 ) transformed = ( fairySpaceMatrix[ fairySpace - 1 ] * vec4( transformed, 1.0 ) ).xyz;
`;

const MERGED_FAIRY_FRAGMENT_PARS = `
varying vec4 vFairyColor;
varying vec4 vFairyEmissive;
varying vec4 vFairyParams;
uniform float fairyFade;
${DITHER_FADE_GLSL}`;

// Same normal as normal_fragment_begin with or without FLAT_SHADED, chosen per part.
const MERGED_FAIRY_NORMAL = `
float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
vec3 fairyFdx = dFdx( vViewPosition );
vec3 fairyFdy = dFdy( vViewPosition );
vec3 fairyFlatNormal = normalize( cross( fairyFdx, fairyFdy ) );
vec3 fairySmoothNormal = normalize( vNormal );
#ifdef DOUBLE_SIDED
	fairySmoothNormal *= faceDirection;
#endif
vec3 normal = vFairyParams.z > 0.5 ? fairyFlatNormal : fairySmoothNormal;
vec3 nonPerturbedNormal = normal;
`;

const MERGED_FAIRY_VERTEX_PATCHES = [
  ['#include <common>', `#include <common>\n${MERGED_FAIRY_VERTEX_PARS}`],
  ['#include <beginnormal_vertex>', MERGED_FAIRY_BEGIN_NORMAL],
  ['#include <begin_vertex>', MERGED_FAIRY_BEGIN_VERTEX],
];

const MERGED_FAIRY_FRAGMENT_PATCHES = [
  ['#include <common>', `#include <common>\n${MERGED_FAIRY_FRAGMENT_PARS}`],
  // Single-sided parts inside the double-sided transparent mesh: drop back faces
  // exactly where culling would have dropped them.
  ['vec4 diffuseColor = vec4( diffuse, opacity );', `#ifdef DOUBLE_SIDED
	if ( vFairyParams.w > 0.5 && ! gl_FrontFacing ) discard;
#endif
	// Near the camera the fairy thins out (setFairyMeshFade): an ordered dither drops a growing
	// share of its pixels, so it needs no blending or sorting and stays one opaque draw.
	if ( ditherFadeDrops( fairyFade ) ) discard;
	vec4 diffuseColor = vFairyColor;`],
  ['vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = vFairyEmissive.rgb;'],
  ['#include <roughnessmap_fragment>', 'float roughnessFactor = vFairyEmissive.a;'],
  ['#include <metalnessmap_fragment>', 'float metalnessFactor = vFairyParams.x;'],
  ['#include <normal_fragment_begin>', MERGED_FAIRY_NORMAL],
  // MeshBasicMaterial parts: outgoing light is the diffuse colour, as in meshbasic.
  ['#include <opaque_fragment>', 'if ( vFairyParams.y > 0.5 ) outgoingLight = diffuseColor.rgb;\n\t#include <opaque_fragment>'],
];

function applyMergedFairyShaderPatches(source, patches) {
  let result = source;
  for (const [search, replacement] of patches) {
    if (!result.includes(search)) {
      console.error(`[ProceduralModels] merged fairy shader patch target missing: ${search}`);
      continue;
    }
    result = result.replace(search, replacement);
  }
  return result;
}

function patchMergedFairyShader(shader) {
  Object.assign(shader.uniforms, this.userData.fairyUniforms);
  shader.vertexShader = applyMergedFairyShaderPatches(shader.vertexShader, MERGED_FAIRY_VERTEX_PATCHES);
  shader.fragmentShader = applyMergedFairyShaderPatches(shader.fragmentShader, MERGED_FAIRY_FRAGMENT_PATCHES);
}

function mergedFairyProgramCacheKey() {
  return 'fairy-merged-v1';
}

/**
 * How much of a fairy is drawn, 1 (all of it) down to 0 (none): the near-camera fade
 * (systems/NearCameraFade.js). Only the merged fairy (the one the game draws) can fade; returns
 * whether this mesh could.
 */
export function setFairyMeshFade(mesh, value) {
  const fade = mesh?.userData?.fairyMergedRuntime?.fade;
  if (!fade) return false;
  fade.value = value;
  return true;
}

// Exposed for tests: patches a shader object the way the merged fairy materials do.
export function patchMergedFairyShaderForTest(shader, uniforms = {}) {
  patchMergedFairyShader.call({ userData: { fairyUniforms: uniforms } }, shader);
  return shader;
}

function fairyMaterialFlags(material) {
  let flags = 0;
  if (material.isMeshBasicMaterial) flags |= FAIRY_FLAG_UNLIT;
  else if (material.flatShading === true) flags |= FAIRY_FLAG_FLAT;
  if (material.side === THREE.FrontSide) flags |= FAIRY_FLAG_FRONT_ONLY;
  return flags;
}

function writeFairyMaterialParams(material, out, offset) {
  const color = material.color;
  out[offset] = color.r;
  out[offset + 1] = color.g;
  out[offset + 2] = color.b;
  out[offset + 3] = material.opacity;
  if (material.isMeshBasicMaterial || !material.emissive) {
    out[offset + 4] = 0;
    out[offset + 5] = 0;
    out[offset + 6] = 0;
  } else {
    // Same product WebGLMaterials uploads as the emissive uniform.
    const intensity = material.emissiveIntensity;
    out[offset + 4] = material.emissive.r * intensity;
    out[offset + 5] = material.emissive.g * intensity;
    out[offset + 6] = material.emissive.b * intensity;
  }
  out[offset + 7] = material.isMeshBasicMaterial ? 0 : material.roughness;
  out[offset + 8] = material.isMeshBasicMaterial ? 0 : material.metalness;
  out[offset + 9] = fairyMaterialFlags(material);
}

function isSameOrDescendant(node, ancestor) {
  for (let current = node; current; current = current.parent) {
    if (current === ancestor) return true;
  }
  return false;
}

function isIdentityMatrix(matrix) {
  const e = matrix.elements;
  for (let i = 0; i < 16; i++) {
    if (e[i] !== ((i % 5 === 0) ? 1 : 0)) return false;
  }
  return true;
}

// Matrix of `node` in the space of `ancestor` (ancestor excluded), from local matrices.
function relativeFairyMatrix(ancestor, node, target) {
  const chain = [];
  for (let current = node; current && current !== ancestor; current = current.parent) chain.push(current);
  target.identity();
  for (let i = chain.length - 1; i >= 0; i--) target.multiply(chain[i].matrix);
  return target;
}

function isMergeableFairyMaterial(material) {
  if (!material) return false;
  const isStandard = material.isMeshStandardMaterial === true && material.isMeshPhysicalMaterial !== true;
  if (!isStandard && material.isMeshBasicMaterial !== true) return false;
  if (Object.prototype.hasOwnProperty.call(material, 'onBeforeCompile')) return false;
  for (const key of FAIRY_UNSUPPORTED_MAPS) {
    if (material[key]) return false;
  }
  if (material.vertexColors || material.alphaTest > 0 || material.alphaHash || material.alphaToCoverage) return false;
  if (material.blending !== THREE.NormalBlending || material.premultipliedAlpha || material.dithering) return false;
  if (material.wireframe || material.polygonOffset || material.stencilWrite) return false;
  if (material.toneMapped !== true || material.fog !== true || material.visible !== true) return false;
  if (material.depthTest !== true || material.depthFunc !== THREE.LessEqualDepth || material.colorWrite !== true) return false;
  if (material.clippingPlanes) return false;
  return true;
}

function isMergeableFairyGeometry(geometry) {
  const position = geometry?.attributes?.position;
  const normal = geometry?.attributes?.normal;
  if (!position || !normal || position.itemSize !== 3 || normal.itemSize !== 3) return false;
  if (Object.keys(geometry.morphAttributes).length > 0) return false;
  if (geometry.groups.length > 1) return false;
  if (geometry.drawRange.start !== 0 || geometry.drawRange.count !== Infinity) return false;
  const count = geometry.index ? geometry.index.count : position.count;
  return count % 3 === 0;
}

// Double-sided transparent parts are drawn by three.js in two passes (back faces,
// then front faces). For a flat part that equals a single pass in index order.
function isPlanarFairyGeometry(geometry) {
  const position = geometry.attributes.position;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const index = geometry.index;
  const triangles = (index ? index.count : position.count) / 3;
  for (let t = 0; t < triangles && normal.lengthSq() === 0; t++) {
    a.fromBufferAttribute(position, index ? index.getX(t * 3) : t * 3);
    b.fromBufferAttribute(position, index ? index.getX(t * 3 + 1) : t * 3 + 1);
    c.fromBufferAttribute(position, index ? index.getX(t * 3 + 2) : t * 3 + 2);
    normal.subVectors(b, a).cross(c.sub(a));
  }
  if (normal.lengthSq() === 0) return false;
  normal.normalize();
  geometry.computeBoundingSphere();
  const tolerance = Math.max(1e-6, geometry.boundingSphere.radius * 1e-5);
  for (let i = 0; i < position.count; i++) {
    b.fromBufferAttribute(position, i);
    if (Math.abs(b.sub(a).dot(normal)) > tolerance) return false;
  }
  return true;
}

function classifyMergedFairyPart(node, keyNodes) {
  if (node.isSkinnedMesh || node.isInstancedMesh || node.isBatchedMesh || Array.isArray(node.material)) return null;
  if (node.renderOrder !== 0 || node.visible !== true) return null;
  const material = node.material;
  if (!isMergeableFairyMaterial(material) || !isMergeableFairyGeometry(node.geometry)) return null;

  let space = null;
  let slot = null;
  if (node === keyNodes.torso) {
    slot = 'torso';
  } else if (node === keyNodes.star) {
    slot = 'star';
    space = 'star';
  } else if (node === keyNodes.glow || node === keyNodes.halo || node === keyNodes.backAura) {
    slot = node === keyNodes.glow ? 'glow' : (node === keyNodes.halo ? 'halo' : 'backAura');
    space = slot;
  } else if (isSameOrDescendant(node, keyNodes.wingL) || isSameOrDescendant(node, keyNodes.wingR)) {
    space = isSameOrDescendant(node, keyNodes.wingL) ? 'wingL' : 'wingR';
    slot = material.isMeshStandardMaterial ? 'wingMembrane' : 'wingAccent';
  } else if (isSameOrDescendant(node, keyNodes.launcher)) {
    if (isSameOrDescendant(node, keyNodes.barrel)) space = 'barrel';
    else if (isSameOrDescendant(node, keyNodes.star)) space = 'star';
    else space = 'launcher';
  }

  // recolorFairyMesh and Fairy._updateVisuals treat parts by name: wing materials must
  // be exactly the parts under the wing nodes.
  const inWing = space === 'wingL' || space === 'wingR';
  if (isFairyWingNode(node) !== inWing) return null;

  const kind = material.transparent === true ? 'transparent' : 'opaque';
  if (space && !MERGED_FAIRY_SPACES[kind].includes(space)) return null;
  if (slot && !MERGED_FAIRY_SLOTS[kind].includes(slot)) return null;
  if (kind === 'transparent') {
    if (material.depthWrite !== false || material.side === THREE.BackSide) return null;
    if (material.side === THREE.DoubleSide) {
      const shadedPerFace = material.isMeshBasicMaterial || material.flatShading === true;
      if (!shadedPerFace || !isPlanarFairyGeometry(node.geometry)) return null;
    }
  } else if (material.depthWrite !== true || material.side !== THREE.FrontSide) {
    return null;
  }
  return { node, name: node.name, geometry: node.geometry, kind, space, slot };
}

function buildMergedFairyStandIns(reference, keyNodes, parts) {
  const roles = new Map([
    [keyNodes.torso, { key: 'torso', materialKey: 'torso', materialOnly: true }],
    [keyNodes.star, { key: 'star', materialKey: 'star' }],
    [keyNodes.glow, { key: 'glow', materialKey: 'glow' }],
    [keyNodes.halo, { key: 'halo', materialKey: 'halo' }],
    [keyNodes.backAura, { key: 'backAura', materialKey: 'backAura' }],
    [keyNodes.wingL, { key: 'wingL', copyUserData: true }],
    [keyNodes.wingR, { key: 'wingR', copyUserData: true }],
    [keyNodes.launcher, { key: 'launcher' }],
    [keyNodes.barrel, { key: 'barrel' }],
  ]);
  for (const side of ['L', 'R']) {
    for (const slot of ['wingMembrane', 'wingAccent']) {
      const representative = parts.find((part) => part.space === `wing${side}` && part.slot === slot);
      if (!representative) return null;
      const suffix = slot === 'wingMembrane' ? 'Membrane' : 'Accent';
      roles.set(representative.node, { key: `wing${side}${suffix}`, materialKey: slot, materialOnly: true });
    }
  }

  // Ancestors with an identity matrix are skipped: multiplying by identity is exact.
  const included = new Set(roles.keys());
  for (const node of roles.keys()) {
    for (let ancestor = node.parent; ancestor && ancestor !== reference; ancestor = ancestor.parent) {
      if (!isIdentityMatrix(ancestor.matrix)) included.add(ancestor);
    }
  }

  const descriptors = [];
  const indexByNode = new Map();
  reference.traverse((node) => {
    if (node === reference || !included.has(node)) return;
    let parentIndex = -1;
    for (let ancestor = node.parent; ancestor && ancestor !== reference; ancestor = ancestor.parent) {
      if (indexByNode.has(ancestor)) {
        parentIndex = indexByNode.get(ancestor);
        break;
      }
    }
    indexByNode.set(node, descriptors.length);
    const role = roles.get(node) ?? {};
    descriptors.push({
      ref: node,
      parentIndex,
      key: role.key ?? null,
      materialKey: role.materialKey ?? null,
      materialOnly: role.materialOnly === true,
      userData: role.copyUserData ? JSON.parse(JSON.stringify(node.userData ?? {})) : null,
    });
  });
  return descriptors;
}

function buildMergedFairyPass(kind, reference, keyNodes, parts) {
  const spaceKeys = MERGED_FAIRY_SPACES[kind];
  const slotKeys = MERGED_FAIRY_SLOTS[kind];
  const passParts = parts.filter((part) => part.kind === kind);
  let vertexCount = 0;
  let indexCount = 0;
  for (const part of passParts) {
    vertexCount += part.geometry.attributes.position.count;
    indexCount += part.geometry.index ? part.geometry.index.count : part.geometry.attributes.position.count;
  }
  const IndexArray = vertexCount > 65535 ? Uint32Array : Uint16Array;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const ids = new Float32Array(vertexCount * 2);
  const index = new IndexArray(indexCount);
  const partIndices = [];
  const partCenters = new Float64Array(passParts.length * 3);
  const partSortSpaces = new Int32Array(passParts.length);
  const spaceNeedsNormals = spaceKeys.map(() => false);
  const box = new THREE.Box3();
  const restBox = new THREE.Box3();
  const restVector = new THREE.Vector3();
  const bakeMatrix = new THREE.Matrix4();
  const fullMatrix = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  const spaceRadius = spaceKeys.map(() => 0);

  let vertexOffset = 0;
  let indexOffset = 0;
  passParts.forEach((part, partNumber) => {
    const geometry = part.geometry;
    const position = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    const spaceIndex = part.space ? spaceKeys.indexOf(part.space) + 1 : 0;
    const slotIndex = part.slot ? slotKeys.indexOf(part.slot) + 1 : 0;
    const spaceNode = part.space ? keyNodes[part.space] : reference;
    relativeFairyMatrix(spaceNode, part.node, bakeMatrix);
    relativeFairyMatrix(reference, part.node, fullMatrix);
    normalMatrix.getNormalMatrix(bakeMatrix);
    if (spaceIndex > 0 && part.node.material.isMeshStandardMaterial) spaceNeedsNormals[spaceIndex - 1] = true;

    for (let i = 0; i < position.count; i++) {
      const v = vertexOffset + i;
      _mergeVector.fromBufferAttribute(position, i).applyMatrix4(bakeMatrix);
      positions[v * 3] = _mergeVector.x;
      positions[v * 3 + 1] = _mergeVector.y;
      positions[v * 3 + 2] = _mergeVector.z;
      if (spaceIndex === 0) box.expandByPoint(_mergeVector);
      else spaceRadius[spaceIndex - 1] = Math.max(spaceRadius[spaceIndex - 1], _mergeVector.length());
      restBox.expandByPoint(restVector.fromBufferAttribute(position, i).applyMatrix4(fullMatrix));
      _mergeVector.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
      normals[v * 3] = _mergeVector.x;
      normals[v * 3 + 1] = _mergeVector.y;
      normals[v * 3 + 2] = _mergeVector.z;
      ids[v * 2] = slotIndex;
      ids[v * 2 + 1] = spaceIndex;
    }

    // Mirrored parts: three.js flips the front face for them, so flip the winding.
    const flip = fullMatrix.determinant() < 0;
    const sourceIndex = geometry.index;
    const count = sourceIndex ? sourceIndex.count : position.count;
    const start = indexOffset;
    for (let i = 0; i < count; i += 3) {
      const a = sourceIndex ? sourceIndex.getX(i) : i;
      const b = sourceIndex ? sourceIndex.getX(i + 1) : i + 1;
      const c = sourceIndex ? sourceIndex.getX(i + 2) : i + 2;
      index[indexOffset++] = vertexOffset + a;
      index[indexOffset++] = vertexOffset + (flip ? c : b);
      index[indexOffset++] = vertexOffset + (flip ? b : c);
    }
    partIndices.push(index.slice(start, indexOffset));

    // three.js sorts transparent objects by their geometry bounding sphere centre.
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    _mergeVector.copy(geometry.boundingSphere.center).applyMatrix4(bakeMatrix);
    partCenters[partNumber * 3] = _mergeVector.x;
    partCenters[partNumber * 3 + 1] = _mergeVector.y;
    partCenters[partNumber * 3 + 2] = _mergeVector.z;
    partSortSpaces[partNumber] = spaceIndex;
    part.vertexStart = vertexOffset;
    part.vertexCount = position.count;
    vertexOffset += position.count;
  });

  // Animated spaces only rotate/scale around their own origin.
  spaceKeys.forEach((key, i) => {
    relativeFairyMatrix(reference, keyNodes[key], fullMatrix);
    const origin = new THREE.Vector3().setFromMatrixPosition(fullMatrix);
    const radius = spaceRadius[i] * fullMatrix.getMaxScaleOnAxis() * FAIRY_ANIMATED_BOUND_SCALE;
    box.union(_mergeBox.set(origin.clone().subScalar(radius), origin.clone().addScalar(radius)));
  });
  // The sphere centre is also the depth sort key of the whole mesh: keep it at the
  // centre of the fairy at rest, with a radius that still contains the animated bounds.
  const boundingSphere = new THREE.Sphere(restBox.getCenter(new THREE.Vector3()), 0);
  for (let corner = 0; corner < 8; corner++) {
    restVector.set(
      corner & 1 ? box.max.x : box.min.x,
      corner & 2 ? box.max.y : box.min.y,
      corner & 4 ? box.max.z : box.min.z,
    );
    boundingSphere.radius = Math.max(boundingSphere.radius, restVector.distanceTo(boundingSphere.center));
  }

  return {
    kind,
    partCount: passParts.length,
    vertexCount,
    position: new THREE.BufferAttribute(positions, 3),
    normal: new THREE.BufferAttribute(normals, 3),
    ids: new THREE.BufferAttribute(ids, 2),
    index: new THREE.BufferAttribute(index, 1),
    partIndices,
    partCenters,
    partSortSpaces,
    spaceNeedsNormals,
    // Box3.setFromObject users (debug metrics) get the parts at rest; culling uses the sphere.
    boundingBox: restBox,
    boundingSphere,
  };
}

function buildFairyMergeLayout(reference) {
  reference.updateMatrixWorld(true);
  const keyNodes = {};
  for (const [key, name] of Object.entries(FAIRY_KEY_NODE_NAMES)) {
    const node = reference.getObjectByName(name);
    if (!node) return null;
    keyNodes[key] = node;
  }
  for (const key of ['torso', 'star', 'glow', 'halo', 'backAura']) {
    if (!keyNodes[key].isMesh) return null;
  }
  if (keyNodes.wingL.isMesh || keyNodes.wingR.isMesh) return null;
  if (!isSameOrDescendant(keyNodes.barrel, keyNodes.launcher) || !isSameOrDescendant(keyNodes.star, keyNodes.launcher)) return null;
  if (isSameOrDescendant(keyNodes.star, keyNodes.barrel)) return null;
  if (!isIdentityMatrix(reference.matrix)) return null;

  const parts = [];
  let supported = true;
  reference.traverse((node) => {
    if (!supported || !node.isMesh) return;
    const part = classifyMergedFairyPart(node, keyNodes);
    if (!part) supported = false;
    else parts.push(part);
  });
  if (!supported) return null;
  for (const slot of [...MERGED_FAIRY_SLOTS.opaque, ...MERGED_FAIRY_SLOTS.transparent]) {
    if (!parts.some((part) => part.slot === slot)) return null;
  }

  const standIns = buildMergedFairyStandIns(reference, keyNodes, parts);
  if (!standIns) return null;
  const opaque = buildMergedFairyPass('opaque', reference, keyNodes, parts);
  const transparent = buildMergedFairyPass('transparent', reference, keyNodes, parts);
  if (transparent.partCount === 0 || opaque.partCount === 0) return null;

  const staticParts = parts.filter((part) => !part.slot).map((part) => ({
    name: part.name,
    kind: part.kind,
    vertexStart: part.vertexStart,
    vertexCount: part.vertexCount,
  }));
  return {
    rootName: reference.name,
    rootUserData: {
      groundOffsetY: reference.userData.groundOffsetY,
      ceilingClearanceY: reference.userData.ceilingClearanceY,
      domeCollisionRadius: reference.userData.domeCollisionRadius,
    },
    parts: parts.map((part) => ({
      name: part.name,
      geometry: part.geometry,
      kind: part.kind,
      slot: part.slot,
      space: part.space,
      vertexStart: part.vertexStart,
      vertexCount: part.vertexCount,
    })),
    staticParts,
    standIns,
    opaque,
    transparent,
    staticSets: new Map(),
    recolorMemo: new Map(),
  };
}

// Shared per set of static part colours (usually one per team colour).
function getOrCreateMergedFairyStaticSet(layout, materials) {
  const params = new Float32Array(layout.staticParts.length * FAIRY_PARAM_STRIDE);
  materials.forEach((material, i) => writeFairyMaterialParams(material, params, i * FAIRY_PARAM_STRIDE));
  const key = params.join(',');
  const existing = layout.staticSets.get(key);
  if (existing) return existing;

  const makeAttributes = (pass) => {
    const color = new Float32Array(pass.vertexCount * 4);
    const emissive = new Float32Array(pass.vertexCount * 4);
    const material = new Float32Array(pass.vertexCount * 2);
    layout.staticParts.forEach((part, i) => {
      if (part.kind !== pass.kind) return;
      const o = i * FAIRY_PARAM_STRIDE;
      for (let v = part.vertexStart; v < part.vertexStart + part.vertexCount; v++) {
        color[v * 4] = params[o];
        color[v * 4 + 1] = params[o + 1];
        color[v * 4 + 2] = params[o + 2];
        color[v * 4 + 3] = params[o + 3];
        emissive[v * 4] = params[o + 4];
        emissive[v * 4 + 1] = params[o + 5];
        emissive[v * 4 + 2] = params[o + 6];
        emissive[v * 4 + 3] = params[o + 7];
        material[v * 2] = params[o + 8];
        material[v * 2 + 1] = params[o + 9];
      }
    });
    return {
      fairyColor: new THREE.BufferAttribute(color, 4),
      fairyEmissive: new THREE.BufferAttribute(emissive, 4),
      fairyParams: new THREE.BufferAttribute(material, 2),
    };
  };

  const opaqueAttributes = makeAttributes(layout.opaque);
  const opaqueGeometry = new THREE.BufferGeometry();
  opaqueGeometry.setAttribute('position', layout.opaque.position);
  opaqueGeometry.setAttribute('normal', layout.opaque.normal);
  opaqueGeometry.setAttribute('fairyIds', layout.opaque.ids);
  for (const [name, attribute] of Object.entries(opaqueAttributes)) opaqueGeometry.setAttribute(name, attribute);
  opaqueGeometry.setIndex(layout.opaque.index);
  opaqueGeometry.boundingBox = layout.opaque.boundingBox;
  opaqueGeometry.boundingSphere = layout.opaque.boundingSphere;

  const set = {
    id: layout.staticSets.size + 1,
    key,
    materials,
    opaqueGeometry,
    transparentAttributes: makeAttributes(layout.transparent),
  };
  layout.staticSets.set(key, set);
  return set;
}

function buildMergedFairyTemplate(layout, reference) {
  const meshes = [];
  reference.traverse((node) => {
    if (node.isMesh) meshes.push(node);
  });
  if (meshes.length !== layout.parts.length) return null;
  for (let i = 0; i < meshes.length; i++) {
    if (meshes[i].name !== layout.parts[i].name || meshes[i].geometry !== layout.parts[i].geometry) return null;
  }

  const byName = (name) => reference.getObjectByName(name);
  const materials = {
    torso: byName(FAIRY_KEY_NODE_NAMES.torso).material,
    star: byName(FAIRY_KEY_NODE_NAMES.star).material,
    glow: byName(FAIRY_KEY_NODE_NAMES.glow).material,
    halo: byName(FAIRY_KEY_NODE_NAMES.halo).material,
    backAura: byName(FAIRY_KEY_NODE_NAMES.backAura).material,
  };
  // All wing membranes (and all wing accents) are driven identically; one material each.
  const wingParams = {};
  const scratch = new Float32Array(FAIRY_PARAM_STRIDE);
  for (let i = 0; i < meshes.length; i++) {
    const slot = layout.parts[i].slot;
    if (slot !== 'wingMembrane' && slot !== 'wingAccent') continue;
    writeFairyMaterialParams(meshes[i].material, scratch, 0);
    const signature = `${scratch.join(',')}|${meshes[i].material.type}|${meshes[i].material.side}`;
    if (!wingParams[slot]) {
      wingParams[slot] = signature;
      materials[slot] = meshes[i].material;
    } else if (wingParams[slot] !== signature) {
      return null;
    }
  }

  const staticMaterials = [];
  for (let i = 0; i < meshes.length; i++) {
    if (!layout.parts[i].slot) staticMaterials.push(meshes[i].material.clone());
  }
  return { set: getOrCreateMergedFairyStaticSet(layout, staticMaterials), materials };
}

function getMergedFairyTemplate(color) {
  const key = typeof color === 'number' ? color : String(color);
  if (_fairyMergeTemplates.has(key)) return _fairyMergeTemplates.get(key);
  const reference = createUnmergedLoadedFairyMesh(color);
  if (!reference) return null;
  if (_fairyMergeLayout === undefined) {
    try {
      _fairyMergeLayout = buildFairyMergeLayout(reference);
    } catch (error) {
      console.warn('[ProceduralModels] fairy model cannot be merged, using one mesh per part', error);
      _fairyMergeLayout = null;
    }
  }
  const template = _fairyMergeLayout ? buildMergedFairyTemplate(_fairyMergeLayout, reference) : null;
  _fairyMergeTemplates.set(key, template);
  return template;
}

function copyFairyStandInTransform(target, source) {
  target.name = source.name;
  target.position.copy(source.position);
  target.rotation.order = source.rotation.order;
  target.quaternion.copy(source.quaternion);
  target.scale.copy(source.scale);
  target.matrix.copy(source.matrix);
  target.matrixAutoUpdate = source.matrixAutoUpdate;
  target.matrixWorldAutoUpdate = source.matrixWorldAutoUpdate;
  target.layers.mask = source.layers.mask;
}

function createMergedFairyMaterial(kind) {
  const transparent = kind === 'transparent';
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent,
    depthWrite: !transparent,
    side: transparent ? THREE.DoubleSide : THREE.FrontSide,
  });
  material.name = transparent ? 'fairyMergedTransparent' : 'fairyMergedOpaque';
  // One pass in index order; see isPlanarFairyGeometry.
  material.forceSinglePass = true;
  material.defines = {
    FAIRY_SPACE_COUNT: MERGED_FAIRY_SPACES[kind].length,
    FAIRY_SLOT_COUNT: MERGED_FAIRY_SLOTS[kind].length,
  };
  material.onBeforeCompile = patchMergedFairyShader;
  material.customProgramCacheKey = mergedFairyProgramCacheKey;
  return material;
}

function createMergedFairyPassRuntime(kind, layoutPass, material, nodes, root, fade = { value: 1 }) {
  const spaceChains = MERGED_FAIRY_SPACES[kind].map((key) => {
    const chain = [];
    for (let node = nodes[key]; node && node !== root; node = node.parent) chain.unshift(node);
    return chain;
  });
  // Single-node chains use the stand-in's own matrix object (kept current by three.js).
  const spaceMatrices = spaceChains.map((chain) => (chain.length === 1 ? chain[0].matrix : new THREE.Matrix4()));
  const normalMatrices = spaceChains.map(() => new THREE.Matrix3());
  const slotSources = MERGED_FAIRY_SLOTS[kind].map((slot) => nodes[MERGED_FAIRY_SLOT_SOURCES[slot]]);
  const slotColor = slotSources.map(() => new THREE.Vector4());
  const slotEmissive = slotSources.map(() => new THREE.Vector4());
  const slotParams = slotSources.map(() => new THREE.Vector4());
  material.userData.fairyUniforms = {
    fairySpaceMatrix: { value: spaceMatrices },
    fairySpaceNormalMatrix: { value: normalMatrices },
    fairySlotColor: { value: slotColor },
    fairySlotEmissive: { value: slotEmissive },
    fairySlotParams: { value: slotParams },
    fairyFade: fade,
  };
  return {
    spaceChains,
    spaceMatrices,
    normalMatrices,
    spaceNeedsNormals: layoutPass.spaceNeedsNormals,
    slotSources,
    slotColor,
    slotEmissive,
    slotParams,
  };
}

function updateMergedFairyPassUniforms(pass) {
  const { spaceChains, spaceMatrices, normalMatrices, spaceNeedsNormals } = pass;
  for (let i = 0; i < spaceChains.length; i++) {
    const chain = spaceChains[i];
    if (chain.length > 1) {
      const target = spaceMatrices[i].copy(chain[0].matrix);
      for (let j = 1; j < chain.length; j++) target.multiply(chain[j].matrix);
    }
    if (spaceNeedsNormals[i]) normalMatrices[i].getNormalMatrix(spaceMatrices[i]);
  }
  const { slotSources, slotColor, slotEmissive, slotParams } = pass;
  for (let i = 0; i < slotSources.length; i++) {
    const material = slotSources[i].material;
    if (!material?.color) continue;
    // Values in float64 first, exactly like the uniforms of a separate material.
    const emissive = material.emissive;
    const emissiveIntensity = material.emissiveIntensity;
    const basic = material.isMeshBasicMaterial === true || !emissive;
    slotColor[i].set(material.color.r, material.color.g, material.color.b, material.opacity);
    slotEmissive[i].set(
      basic ? 0 : emissive.r * emissiveIntensity,
      basic ? 0 : emissive.g * emissiveIntensity,
      basic ? 0 : emissive.b * emissiveIntensity,
      material.isMeshBasicMaterial ? 0 : material.roughness,
    );
    slotParams[i].set(material.isMeshBasicMaterial ? 0 : material.metalness, fairyMaterialFlags(material), 0, 0);
  }
}

function onBeforeRenderMergedFairyOpaque() {
  const runtime = this.userData.fairyMergedRuntime;
  if (runtime) updateMergedFairyPassUniforms(runtime.opaque);
}

function onBeforeRenderMergedFairyTransparent(renderer, scene, camera) {
  const runtime = this.userData.fairyMergedRuntime;
  if (!runtime) return;
  updateMergedFairyPassUniforms(runtime.transparent);
  sortMergedFairyTransparentParts(runtime, camera);
}

// Reproduces WebGLRenderer's transparent order for the parts as separate objects:
// z of (projection * view * matrixWorld * boundingSphere.center), far to near,
// ties by creation order.
function sortMergedFairyTransparentParts(runtime, camera) {
  const layoutPass = runtime.layout.transparent;
  const p = camera.projectionMatrix.elements;
  const v = camera.matrixWorldInverse.elements;
  const r0 = p[2] * v[0] + p[6] * v[1] + p[10] * v[2] + p[14] * v[3];
  const r1 = p[2] * v[4] + p[6] * v[5] + p[10] * v[6] + p[14] * v[7];
  const r2 = p[2] * v[8] + p[6] * v[9] + p[10] * v[10] + p[14] * v[11];
  const r3 = p[2] * v[12] + p[6] * v[13] + p[10] * v[14] + p[14] * v[15];
  const rows = runtime.sortRows;
  const sortNodes = runtime.sortNodes;
  for (let s = 0; s < sortNodes.length; s++) {
    const w = sortNodes[s].matrixWorld.elements;
    const o = s * 4;
    rows[o] = r0 * w[0] + r1 * w[1] + r2 * w[2] + r3 * w[3];
    rows[o + 1] = r0 * w[4] + r1 * w[5] + r2 * w[6] + r3 * w[7];
    rows[o + 2] = r0 * w[8] + r1 * w[9] + r2 * w[10] + r3 * w[11];
    rows[o + 3] = r0 * w[12] + r1 * w[13] + r2 * w[14] + r3 * w[15];
  }
  const centers = layoutPass.partCenters;
  const spaces = layoutPass.partSortSpaces;
  const z = runtime.sortZ;
  const count = layoutPass.partCount;
  for (let i = 0; i < count; i++) {
    const o = spaces[i] * 4;
    const c = i * 3;
    z[i] = rows[o] * centers[c] + rows[o + 1] * centers[c + 1] + rows[o + 2] * centers[c + 2] + rows[o + 3];
  }

  const order = runtime.sortOrder;
  let first = -1;
  let last = -1;
  for (let i = 1; i < count; i++) {
    const part = order[i];
    const partZ = z[part];
    let j = i - 1;
    while (j >= 0 && (z[order[j]] < partZ || (z[order[j]] === partZ && order[j] > part))) {
      order[j + 1] = order[j];
      j--;
    }
    if (j + 1 !== i) {
      order[j + 1] = part;
      if (first < 0 || j + 1 < first) first = j + 1;
      last = i > last ? i : last;
    }
  }
  if (first < 0) return;

  const partIndices = layoutPass.partIndices;
  let offset = 0;
  for (let i = 0; i < first; i++) offset += partIndices[order[i]].length;
  const index = runtime.transparentMesh.geometry.index;
  const array = index.array;
  const start = offset;
  for (let i = first; i <= last; i++) {
    const slice = partIndices[order[i]];
    array.set(slice, offset);
    offset += slice.length;
  }
  index.addUpdateRange(start, offset - start);
  index.needsUpdate = true;
}

function instantiateMergedFairy(layout, template) {
  const materials = {};
  for (const [key, material] of Object.entries(template.materials)) materials[key] = material.clone();

  const root = new THREE.Group();
  root.name = layout.rootName;
  const created = [];
  const nodes = {};
  for (const descriptor of layout.standIns) {
    let node;
    if (descriptor.materialKey) {
      node = new THREE.Mesh(descriptor.ref.geometry, materials[descriptor.materialKey]);
      // Stand-ins only carry transform/material state; the merged meshes draw them.
      node.visible = false;
      node.castShadow = false;
      node.receiveShadow = false;
    } else {
      node = descriptor.ref.isGroup ? new THREE.Group() : new THREE.Object3D();
    }
    copyFairyStandInTransform(node, descriptor.ref);
    if (descriptor.userData) node.userData = JSON.parse(JSON.stringify(descriptor.userData));
    if (descriptor.materialOnly) {
      node.matrixAutoUpdate = false;
      node.matrixWorldAutoUpdate = false;
    }
    (descriptor.parentIndex >= 0 ? created[descriptor.parentIndex] : root).add(node);
    created.push(node);
    if (descriptor.key) nodes[descriptor.key] = node;
  }

  const set = template.set;
  const opaqueMaterial = createMergedFairyMaterial('opaque');
  const opaqueMesh = new THREE.Mesh(set.opaqueGeometry, opaqueMaterial);
  opaqueMesh.name = 'fairyMergedOpaque';

  const transparentGeometry = new THREE.BufferGeometry();
  transparentGeometry.setAttribute('position', layout.transparent.position);
  transparentGeometry.setAttribute('normal', layout.transparent.normal);
  transparentGeometry.setAttribute('fairyIds', layout.transparent.ids);
  for (const [name, attribute] of Object.entries(set.transparentAttributes)) transparentGeometry.setAttribute(name, attribute);
  const transparentIndex = new THREE.BufferAttribute(layout.transparent.index.array.slice(), 1);
  transparentIndex.setUsage(THREE.DynamicDrawUsage);
  transparentGeometry.setIndex(transparentIndex);
  transparentGeometry.boundingBox = layout.transparent.boundingBox;
  transparentGeometry.boundingSphere = layout.transparent.boundingSphere;
  const transparentMaterial = createMergedFairyMaterial('transparent');
  const transparentMesh = new THREE.Mesh(transparentGeometry, transparentMaterial);
  transparentMesh.name = 'fairyMergedTransparent';

  const partCount = layout.transparent.partCount;
  const sortOrder = new Int32Array(partCount);
  for (let i = 0; i < partCount; i++) sortOrder[i] = i;
  const fade = { value: 1 };
  const runtime = {
    layout,
    set,
    root,
    nodes,
    opaqueMesh,
    transparentMesh,
    // One near-camera fade for both passes (setFairyMeshFade).
    fade,
    opaque: createMergedFairyPassRuntime('opaque', layout.opaque, opaqueMaterial, nodes, root, fade),
    transparent: createMergedFairyPassRuntime('transparent', layout.transparent, transparentMaterial, nodes, root, fade),
    sortNodes: [root, ...MERGED_FAIRY_SPACES.transparent.map((key) => nodes[key])],
    sortRows: new Float64Array((MERGED_FAIRY_SPACES.transparent.length + 1) * 4),
    sortZ: new Float64Array(partCount),
    sortOrder,
  };

  for (const [mesh, onBeforeRender] of [
    [opaqueMesh, onBeforeRenderMergedFairyOpaque],
    [transparentMesh, onBeforeRenderMergedFairyTransparent],
  ]) {
    mesh.userData.fairyMergedMesh = true;
    mesh.userData.fairyMergedRuntime = runtime;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.onBeforeRender = onBeforeRender;
    root.add(mesh);
  }

  Object.assign(root.userData, layout.rootUserData);
  root.userData.fairyWingProfileApplied = true;
  root.userData.fairyAnimeProfileApplied = true;
  root.userData.__isolatedRecolorMaterials = true;
  root.userData.fairyMergedRuntime = runtime;
  root.userData.wings = [nodes.wingL, nodes.wingR];
  root.userData.bodyMat = nodes.torso.material;
  root.userData.wingMat = nodes.wingLMembrane.material;
  root.userData.wingMaterials = collectFairyWingMaterials(root);
  root.userData.star = nodes.star;
  root.userData.glow = nodes.glow;
  root.userData.halo = nodes.halo;
  root.userData.backAura = nodes.backAura;
  root.userData.launcher = nodes.launcher;
  root.userData.launcherBarrel = nodes.barrel;
  return root;
}

function createMergedFairyMesh(color) {
  if (_fairyMergeLayout === null || !hasModelInstance('fairy')) return null;
  const template = getMergedFairyTemplate(color);
  if (!template || !_fairyMergeLayout) return null;
  return instantiateMergedFairy(_fairyMergeLayout, template);
}

// Static parts are recoloured on throw-away copies of their current materials with
// the regular recolour code; the result is cached per (current colours, colour,
// torso colour), which is everything that code reads for them.
function resolveMergedFairyRecolor(runtime, color) {
  const layout = runtime.layout;
  const torsoMaterial = runtime.nodes.torso.material;
  const torsoColor = torsoMaterial?.color;
  const colorKey = typeof color === 'number' ? color : String(color);
  const memoKey = `${runtime.set.id}|${colorKey}|${torsoColor ? `${torsoColor.r},${torsoColor.g},${torsoColor.b}` : ''}`;
  const cached = layout.recolorMemo.get(memoKey);
  if (cached) return cached;

  const shadow = new THREE.Group();
  shadow.userData.fairyWingProfileApplied = true;
  shadow.userData.fairyAnimeProfileApplied = true;
  shadow.userData.__isolatedRecolorMaterials = true;
  if (torsoMaterial) {
    const torso = new THREE.Mesh(_fairyStandInGeometry, torsoMaterial.clone());
    torso.name = FAIRY_KEY_NODE_NAMES.torso;
    shadow.add(torso);
  }
  const materials = runtime.set.materials.map((material) => material.clone());
  layout.staticParts.forEach((part, i) => {
    const node = new THREE.Mesh(_fairyStandInGeometry, materials[i]);
    node.name = part.name;
    shadow.add(node);
  });
  recolorFairyMesh(shadow, color);
  const next = getOrCreateMergedFairyStaticSet(layout, materials);
  layout.recolorMemo.set(memoKey, next);
  return next;
}

function applyMergedFairyStaticSet(runtime, set) {
  if (!set || set === runtime.set) return;
  runtime.set = set;
  runtime.opaqueMesh.geometry = set.opaqueGeometry;
  const geometry = runtime.transparentMesh.geometry;
  for (const [name, attribute] of Object.entries(set.transparentAttributes)) geometry.setAttribute(name, attribute);
}

// Builds the loaded (GLB) fairy exactly as it was shown before merging, one mesh per
// part. The merged fairy is derived from it; tests compare both.
export function createUnmergedLoadedFairyMesh(color) {
  const loaded = createModelInstance('fairy');
  if (!loaded) return null;
  applyFairyWingProfile(loaded);
  applyFairyAnimeProfile(loaded);
  seatFairyFaceOnHead(loaded);
  recolorFairyMesh(loaded, color);
  loaded.traverse((node) => {
    if (!node?.isMesh) return;
    node.castShadow = false;
    node.receiveShadow = false;
  });
  return loaded;
}

export function createFairyMesh(color = COLOR_PLAYER) {
  const merged = createMergedFairyMesh(color);
  if (merged) return merged;

  const loaded = createUnmergedLoadedFairyMesh(color);
  if (loaded) return loaded;

  const group = new THREE.Group();
  const palette = buildFairyPalette(color);

  const dressMat = new THREE.MeshStandardMaterial({
    color: palette.dress,
    emissive: palette.accent,
    emissiveIntensity: 0.68,
    roughness: 0.48,
    metalness: 0.04,
    flatShading: true,
  });
  const bodyMat = new THREE.MeshStandardMaterial({
    color: palette.body,
    emissive: palette.glow,
    emissiveIntensity: 0.86,
    roughness: 0.34,
    flatShading: true,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: palette.hair,
    emissive: palette.glow,
    emissiveIntensity: 0.56,
    roughness: 0.46,
    flatShading: true,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: palette.boot,
    emissive: palette.accent.clone().multiplyScalar(0.4),
    emissiveIntensity: 0.26,
    roughness: 0.36,
    flatShading: true,
  });
  const vestMat = new THREE.MeshStandardMaterial({
    color: palette.accent.clone().lerp(new THREE.Color(0x1a2630), 0.42),
    emissive: palette.glow,
    emissiveIntensity: 0.34,
    roughness: 0.46,
    metalness: 0.18,
    flatShading: true,
  });
  const petalMat = new THREE.MeshStandardMaterial({
    color: palette.dress.clone().lerp(new THREE.Color(0xffd6ef), 0.34),
    emissive: palette.glow,
    emissiveIntensity: 0.42,
    roughness: 0.38,
    metalness: 0.08,
    transparent: true,
    opacity: 0.96,
    side: THREE.DoubleSide,
    flatShading: true,
  });
  const silkMat = new THREE.MeshStandardMaterial({
    color: palette.wing.clone().lerp(new THREE.Color(0xfff4b8), 0.22),
    emissive: palette.glow,
    emissiveIntensity: 0.26,
    roughness: 0.58,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    flatShading: true,
  });
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x22213d });

  const torsoGeo = getSharedGeo('fairyTorso', () => new THREE.CapsuleGeometry(FAIRY_RADIUS * 0.24, FAIRY_RADIUS * 0.56, 5, 10));
  const torso = new THREE.Mesh(torsoGeo, dressMat);
  torso.name = 'fairyTorso';
  torso.position.set(0, FAIRY_RADIUS * 0.92, 0.03);
  torso.scale.set(0.9, 1.08, 0.84);
  torso.castShadow = true;
  group.add(torso);

  const vest = new THREE.Mesh(
    getSharedGeo('fairyVest', () => new THREE.CylinderGeometry(FAIRY_RADIUS * 0.24, FAIRY_RADIUS * 0.36, FAIRY_RADIUS * 0.54, 8)),
    vestMat,
  );
  vest.name = 'fairyVest';
  vest.position.set(0, FAIRY_RADIUS * 0.86, FAIRY_RADIUS * 0.08);
  vest.scale.set(1, 1, 0.82);
  group.add(vest);

  const collarGeo = getSharedGeo('fairyCollar', () => new THREE.CylinderGeometry(FAIRY_RADIUS * 0.24, FAIRY_RADIUS * 0.42, FAIRY_RADIUS * 0.3, 8));
  const collar = new THREE.Mesh(collarGeo, new THREE.MeshStandardMaterial({ color: palette.wing, emissive: palette.glow, emissiveIntensity: 0.22, roughness: 0.64, flatShading: true }));
  collar.position.set(0, FAIRY_RADIUS * 1.12, 0.05);
  group.add(collar);

  const mantle = new THREE.Mesh(
    getSharedGeo('fairyMantle', () => {
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.bezierCurveTo(0.34, -0.18, 0.66, -0.44, 0.84, -0.84);
      shape.bezierCurveTo(0.52, -0.78, 0.18, -0.54, 0, -0.16);
      shape.bezierCurveTo(-0.18, -0.54, -0.52, -0.78, -0.84, -0.84);
      shape.bezierCurveTo(-0.66, -0.44, -0.34, -0.18, 0, 0);
      return new THREE.ShapeGeometry(shape);
    }),
    silkMat,
  );
  mantle.name = 'fairyMantle';
  mantle.position.set(0, FAIRY_RADIUS * 1.12, -FAIRY_RADIUS * 0.06);
  mantle.scale.set(0.82, 0.74, 1);
  group.add(mantle);

  const skirtGeo = getSharedGeo('fairySkirt', () => new THREE.ConeGeometry(FAIRY_RADIUS * 0.82, FAIRY_RADIUS * 1.18, 12));
  const skirt = new THREE.Mesh(skirtGeo, dressMat);
  skirt.name = 'fairySkirt';
  skirt.position.set(0, FAIRY_RADIUS * 0.12, 0.08);
  skirt.scale.set(1.02, 1.1, 0.94);
  skirt.castShadow = true;
  group.add(skirt);

  const petalGeo = getSharedGeo('fairyPetal', () => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.24, -0.18, 0.42, -0.54, 0.18, -1.02);
    shape.bezierCurveTo(0.08, -1.18, -0.08, -1.18, -0.18, -1.02);
    shape.bezierCurveTo(-0.42, -0.54, -0.24, -0.18, 0, 0);
    return new THREE.ShapeGeometry(shape);
  });
  const petalRing = new THREE.Group();
  petalRing.name = 'fairyPetalRing';
  petalRing.position.set(0, FAIRY_RADIUS * 0.68, FAIRY_RADIUS * 0.1);
  for (let index = 0; index < 6; index++) {
    const petal = new THREE.Mesh(petalGeo, petalMat);
    petal.name = `fairyPetal${index}`;
    petal.position.set(Math.sin((index / 6) * Math.PI * 2) * FAIRY_RADIUS * 0.34, 0, Math.cos((index / 6) * Math.PI * 2) * FAIRY_RADIUS * 0.22);
    petal.rotation.x = -0.16;
    petal.rotation.y = (index / 6) * Math.PI * 2;
    petal.scale.set(FAIRY_RADIUS * 0.92, FAIRY_RADIUS * 0.86, 1);
    petal.renderOrder = 2;
    petalRing.add(petal);
  }
  group.add(petalRing);

  const waistRing = new THREE.Mesh(
    getSharedGeo('fairyWaistRing', () => new THREE.TorusGeometry(FAIRY_RADIUS * 0.42, FAIRY_RADIUS * 0.045, 10, 24)),
    new THREE.MeshStandardMaterial({ color: palette.wing, emissive: palette.glow, emissiveIntensity: 0.4, roughness: 0.28, metalness: 0.08, flatShading: true }),
  );
  waistRing.name = 'fairyWaistRing';
  waistRing.rotation.x = Math.PI * 0.5;
  waistRing.position.set(0, FAIRY_RADIUS * 0.72, FAIRY_RADIUS * 0.08);
  group.add(waistRing);

  const headGeo = getSharedGeo('fairyHead', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.68, 18, 16));
  const head = new THREE.Mesh(headGeo, bodyMat);
  head.name = 'fairyHead';
  head.position.set(0, FAIRY_RADIUS * 1.62, FAIRY_RADIUS * 0.03);
  head.scale.set(1, 1.04, 0.96);
  head.castShadow = true;
  group.add(head);

  const glow = new THREE.Mesh(
    getSharedGeo('fairyGlow', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.92, 18, 14)),
    new THREE.MeshBasicMaterial({
      color: palette.glow,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  glow.name = 'fairyGlow';
  glow.position.copy(head.position);
  glow.scale.set(1.04, 1.08, 1.02);
  group.add(glow);

  const halo = new THREE.Mesh(
    getSharedGeo('fairyHalo', () => new THREE.TorusGeometry(FAIRY_RADIUS * 0.5, FAIRY_RADIUS * 0.035, 10, 28)),
    new THREE.MeshBasicMaterial({
      color: palette.glow,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  halo.name = 'fairyHalo';
  halo.rotation.x = Math.PI * 0.5;
  halo.position.set(0, FAIRY_RADIUS * 2.24, FAIRY_RADIUS * 0.02);
  group.add(halo);

  const backAura = new THREE.Mesh(
    getSharedGeo('fairyBackAura', () => new THREE.TorusGeometry(FAIRY_RADIUS * 0.78, FAIRY_RADIUS * 0.05, 12, 30)),
    new THREE.MeshBasicMaterial({
      color: palette.accent,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  backAura.name = 'fairyBackAura';
  backAura.rotation.x = Math.PI * 0.5;
  backAura.position.set(0, FAIRY_RADIUS * 1.14, -FAIRY_RADIUS * 0.54);
  group.add(backAura);

  const fringeGeo = getSharedGeo('fairyHairFringe', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.73, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56));
  const hair = new THREE.Mesh(fringeGeo, hairMat);
  hair.name = 'fairyHair';
  hair.position.copy(head.position);
  hair.position.y += FAIRY_RADIUS * 0.08;
  hair.position.z -= FAIRY_RADIUS * 0.08;
  hair.rotation.x = -0.22;
  group.add(hair);

  const backHair = new THREE.Mesh(
    getSharedGeo('fairyHairBack', () => new THREE.ConeGeometry(FAIRY_RADIUS * 0.48, FAIRY_RADIUS * 0.86, 10)),
    hairMat,
  );
  backHair.name = 'fairyHairBack';
  backHair.position.set(0, FAIRY_RADIUS * 1.45, -FAIRY_RADIUS * 0.34);
  backHair.rotation.x = Math.PI;
  backHair.scale.set(0.9, 1.12, 0.54);
  group.add(backHair);

  const ponyGeo = getSharedGeo('fairyHairPony', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.28, 12, 10));
  const ponyL = new THREE.Mesh(ponyGeo, hairMat);
  ponyL.name = 'fairyHairPonyL';
  ponyL.position.set(-FAIRY_RADIUS * 0.6, FAIRY_RADIUS * 1.58, -FAIRY_RADIUS * 0.26);
  ponyL.scale.set(0.9, 1.15, 0.75);
  group.add(ponyL);
  const ponyR = ponyL.clone();
  ponyR.name = 'fairyHairPonyR';
  ponyR.position.x *= -1;
  group.add(ponyR);

  const crownGeo = getSharedGeo('fairyCrown', () => new THREE.ConeGeometry(FAIRY_RADIUS * 0.12, FAIRY_RADIUS * 0.26, 5));
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xfff0aa, emissive: 0xffd36a, emissiveIntensity: 0.35, flatShading: true });
  for (let i = -1; i <= 1; i++) {
    const crown = new THREE.Mesh(crownGeo, crownMat);
    crown.position.set(i * FAIRY_RADIUS * 0.16, FAIRY_RADIUS * 2.18 - Math.abs(i) * FAIRY_RADIUS * 0.05, FAIRY_RADIUS * 0.02);
    group.add(crown);
  }

  const eyeGeo = getSharedGeo('fairyEye', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.13, 10, 8));
  const eyeL = new THREE.Mesh(eyeGeo, darkMat);
  eyeL.name = 'fairyEyeL';
  eyeL.position.set(-FAIRY_RADIUS * 0.21, FAIRY_RADIUS * 1.62, FAIRY_RADIUS * 0.62);
  eyeL.scale.set(0.78, 1.36, 0.44);
  group.add(eyeL);
  const eyeR = eyeL.clone();
  eyeR.name = 'fairyEyeR';
  eyeR.position.x *= -1;
  group.add(eyeR);

  const sparkleGeo = getSharedGeo('fairyEyeSparkle', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.03, 6, 5));
  const sparkleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const sparkleL = new THREE.Mesh(sparkleGeo, sparkleMat);
  sparkleL.name = 'fairyEyeSparkleL';
  sparkleL.position.set(-FAIRY_RADIUS * 0.18, FAIRY_RADIUS * 1.7, FAIRY_RADIUS * 0.67);
  sparkleL.scale.setScalar(1.12);
  group.add(sparkleL);
  const sparkleR = sparkleL.clone();
  sparkleR.name = 'fairyEyeSparkleR';
  sparkleR.position.x *= -1;
  group.add(sparkleR);

  const cheekGlowGeo = getSharedGeo('fairyCheekGlow', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.07, 8, 6));
  const cheekGlowMat = new THREE.MeshBasicMaterial({
    color: 0xff9dd1,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const cheekGlowL = new THREE.Mesh(cheekGlowGeo, cheekGlowMat);
  cheekGlowL.name = 'fairyCheekGlowL';
  cheekGlowL.position.set(-FAIRY_RADIUS * 0.34, FAIRY_RADIUS * 1.43, FAIRY_RADIUS * 0.58);
  cheekGlowL.scale.set(1.5, 0.82, 0.38);
  group.add(cheekGlowL);
  const cheekGlowR = cheekGlowL.clone();
  cheekGlowR.name = 'fairyCheekGlowR';
  cheekGlowR.position.x *= -1;
  group.add(cheekGlowR);

  const blushGeo = getSharedGeo('fairyBlush', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.09, 8, 6));
  const blushMat = new THREE.MeshBasicMaterial({ color: 0xff9aab, transparent: true, opacity: 0.46 });
  const blushL = new THREE.Mesh(blushGeo, blushMat);
  blushL.name = 'fairyBlushL';
  blushL.position.set(-FAIRY_RADIUS * 0.36, FAIRY_RADIUS * 1.46, FAIRY_RADIUS * 0.52);
  blushL.scale.set(1.3, 0.7, 0.3);
  group.add(blushL);
  const blushR = blushL.clone();
  blushR.name = 'fairyBlushR';
  blushR.position.x *= -1;
  group.add(blushR);

  const armGeo = getSharedGeo('fairyArm', () => new THREE.CapsuleGeometry(FAIRY_RADIUS * 0.075, FAIRY_RADIUS * 0.5, 3, 7));
  const armL = new THREE.Mesh(armGeo, bodyMat);
  armL.name = 'fairyArmL';
  armL.position.set(-FAIRY_RADIUS * 0.45, FAIRY_RADIUS * 0.88, FAIRY_RADIUS * 0.02);
  armL.rotation.z = 0.72;
  armL.rotation.x = -0.15;
  group.add(armL);

  const armR = new THREE.Mesh(armGeo, bodyMat);
  armR.name = 'fairyArmR';
  armR.position.set(FAIRY_RADIUS * 0.36, FAIRY_RADIUS * 0.9, FAIRY_RADIUS * 0.2);
  armR.rotation.z = -0.18;
  armR.rotation.x = 1.28;
  group.add(armR);

  const legGeo = getSharedGeo('fairyLeg', () => new THREE.CapsuleGeometry(FAIRY_RADIUS * 0.085, FAIRY_RADIUS * 0.56, 3, 6));
  const legL = new THREE.Mesh(legGeo, bodyMat);
  legL.name = 'fairyLegL';
  legL.position.set(-FAIRY_RADIUS * 0.17, -FAIRY_RADIUS * 0.28, FAIRY_RADIUS * 0.06);
  legL.rotation.z = 0.08;
  group.add(legL);
  const legR = legL.clone();
  legR.name = 'fairyLegR';
  legR.position.x *= -1;
  legR.rotation.z *= -1;
  group.add(legR);

  const bootGeo = getSharedGeo('fairyBoot', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.12, 8, 6));
  const bootL = new THREE.Mesh(bootGeo, bootMat);
  bootL.name = 'fairyBootL';
  bootL.position.set(-FAIRY_RADIUS * 0.16, -FAIRY_RADIUS * 0.78, FAIRY_RADIUS * 0.13);
  bootL.scale.set(1.2, 0.7, 1.6);
  group.add(bootL);
  const bootR = bootL.clone();
  bootR.name = 'fairyBootR';
  bootR.position.x *= -1;
  group.add(bootR);

  const wingMat = new THREE.MeshStandardMaterial({
    color: palette.wing,
    transparent: true,
    opacity: 0.95,
    emissive: palette.glow,
    emissiveIntensity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    flatShading: true,
  });
  const upperWingGeo = getSharedGeo('fairyWingUp', () => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.22, 0.94, 0.86, 1.48, 1.48, 1.34);
    shape.bezierCurveTo(2.06, 1.08, 2.12, 0.24, 1.62, -0.12);
    shape.bezierCurveTo(1.14, -0.34, 0.58, -0.2, 0.18, 0.12);
    shape.bezierCurveTo(0.1, 0.06, 0.04, 0.02, 0, 0);
    return new THREE.ShapeGeometry(shape);
  });
  const lowerWingGeo = getSharedGeo('fairyWingDown', () => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.22, -0.38, 0.74, -1.02, 1.28, -0.86);
    shape.bezierCurveTo(1.54, -0.22, 1.16, 0.2, 0.56, 0.3);
    shape.bezierCurveTo(0.18, 0.2, 0.06, 0.08, 0, 0);
    return new THREE.ShapeGeometry(shape);
  });

  const wingL = new THREE.Group();
  wingL.name = 'fairyWingL';
  wingL.position.set(-FAIRY_RADIUS * 0.1, FAIRY_RADIUS * 1.08, -FAIRY_RADIUS * 0.8);
  wingL.rotation.set(0.14, -0.32, 0.34);
  wingL.userData.baseRotZ = 0.3;
  wingL.userData.baseRotX = 0.2;
  const wingLUp = new THREE.Mesh(upperWingGeo, wingMat);
  wingLUp.name = 'fairyWingLMesh';
  wingLUp.scale.set(0.82, 0.96, 1);
  wingL.add(wingLUp);
  const wingLDown = new THREE.Mesh(lowerWingGeo, wingMat);
  wingLDown.position.set(FAIRY_RADIUS * 0.14, -FAIRY_RADIUS * 0.08, 0);
  wingLDown.scale.set(0.84, 0.92, 1);
  wingL.add(wingLDown);

  const wingVeinMat = new THREE.MeshBasicMaterial({ color: palette.glow, transparent: true, opacity: 0.48 });
  const wingVein = new THREE.Mesh(
    getSharedGeo('fairyWingVein', () => {
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(1.1, 0.12);
      shape.lineTo(1.04, 0.2);
      shape.lineTo(0, 0.05);
      shape.closePath();
      return new THREE.ShapeGeometry(shape);
    }),
    wingVeinMat,
  );
  wingVein.position.set(FAIRY_RADIUS * 0.04, FAIRY_RADIUS * 0.02, 0.002);
  wingL.add(wingVein);

  const wingGemGeo = getSharedGeo('fairyWingGem', () => new THREE.CircleGeometry(FAIRY_RADIUS * 0.09, 12));
  const wingGemMat = new THREE.MeshBasicMaterial({ color: 0xfff4a8, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
  const wingGemTop = new THREE.Mesh(wingGemGeo, wingGemMat);
  wingGemTop.name = 'fairyWingGemTopL';
  wingGemTop.position.set(FAIRY_RADIUS * 0.82, FAIRY_RADIUS * 0.64, 0.01);
  wingL.add(wingGemTop);
  const wingGemBottom = new THREE.Mesh(wingGemGeo, wingGemMat);
  wingGemBottom.name = 'fairyWingGemBottomL';
  wingGemBottom.position.set(FAIRY_RADIUS * 0.7, -FAIRY_RADIUS * 0.36, 0.01);
  wingGemBottom.scale.set(0.78, 0.78, 1);
  wingL.add(wingGemBottom);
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
  const wingVeinR = wingR.getObjectByName('fairyWingVein');
  if (wingVeinR) wingVeinR.name = 'fairyWingVeinR';
  const wingGemTopR = wingR.getObjectByName('fairyWingGemTopL');
  if (wingGemTopR) wingGemTopR.name = 'fairyWingGemTopR';
  const wingGemBottomR = wingR.getObjectByName('fairyWingGemBottomL');
  if (wingGemBottomR) wingGemBottomR.name = 'fairyWingGemBottomR';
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
  const tip = new THREE.Mesh(tipGeo, new THREE.MeshStandardMaterial({ color: palette.accent, emissive: palette.glow, emissiveIntensity: 0.5, flatShading: true }));
  tip.position.z = FAIRY_RADIUS * 0.83;
  launcher.add(tip);

  const starGeo = getSharedGeo('fairyStar', () => new THREE.OctahedronGeometry(FAIRY_RADIUS * 0.12, 0));
  const star = new THREE.Mesh(starGeo, new THREE.MeshStandardMaterial({ color: 0xffefae, emissive: 0xffcf5a, emissiveIntensity: 0.9, flatShading: true }));
  star.name = 'fairyStar';
  star.position.set(0, 0, FAIRY_RADIUS * 1.03);
  launcher.add(star);

  group.userData.wings = [wingL, wingR];
  group.userData.glow = glow;
  group.userData.bodyMat = dressMat;
  group.userData.wingMat = wingMat;
  group.userData.star = star;
  group.userData.launcher = launcher;
  group.userData.launcherBarrel = barrel;
  group.userData.halo = halo;
  group.userData.backAura = backAura;
  group.userData.groundOffsetY = FAIRY_VISUAL_GROUND_OFFSET;
  group.userData.ceilingClearanceY = 1.9;
  group.userData.domeCollisionRadius = 1.02;
  applyFairyWingProfile(group);
  group.userData.wingMaterials = collectFairyWingMaterials(group);

  group.traverse((node) => {
    if (!node?.isMesh) return;
    node.castShadow = false;
    node.receiveShadow = false;
  });

  applyFairyAnimeProfile(group);
  seatFairyFaceOnHead(group);
  return group;
}

export function createFanMesh() {
  const loaded = createModelInstance('fan');
  if (loaded) {
    loaded.traverse((node) => {
      if (!node?.isMesh) return;
      node.castShadow = false;
      node.receiveShadow = false;
    });
    return loaded;
  }

  const group = new THREE.Group();
  const shellMat = new THREE.MeshStandardMaterial({
    color: 0xcdf5ff,
    emissive: 0x3eb5d9,
    emissiveIntensity: 0.12,
    metalness: 0.74,
    roughness: 0.2,
    flatShading: true,
  });
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xf2fdff,
    emissive: 0x79e6ff,
    emissiveIntensity: 0.28,
    metalness: 0.48,
    roughness: 0.14,
    flatShading: true,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xe8ffff,
    emissive: 0x58cde4,
    emissiveIntensity: 0.18,
    metalness: 0.58,
    roughness: 0.18,
    flatShading: true,
  });
  const coreGlowMat = new THREE.MeshBasicMaterial({
    color: 0xa6fbff,
    transparent: true,
    opacity: 0.54,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const mount = new THREE.Mesh(new THREE.CylinderGeometry(2.48, 2.72, 0.18, 24), shellMat);
  mount.name = 'fanMount';
  mount.position.y = 0.1;
  group.add(mount);

  const body = new THREE.Mesh(new THREE.CylinderGeometry(2.18, 2.24, 0.52, 28, 1, true), shellMat);
  body.name = 'fanBody';
  body.position.y = 0.56;
  group.add(body);

  const lowerRing = new THREE.Mesh(new THREE.TorusGeometry(2.18, 0.08, 10, 36), ringMat);
  lowerRing.name = 'fanLowerRing';
  lowerRing.rotation.x = Math.PI * 0.5;
  lowerRing.position.y = 0.34;
  group.add(lowerRing);

  const upperRing = lowerRing.clone();
  upperRing.name = 'fanUpperRing';
  upperRing.position.y = 0.8;
  group.add(upperRing);

  const coreGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.9, 0.34, 16), coreGlowMat);
  coreGlow.name = 'fanCoreGlow';
  coreGlow.position.y = 0.56;
  group.add(coreGlow);

  const bladeGroup = new THREE.Group();
  bladeGroup.name = 'fanBladeGroup';
  bladeGroup.position.y = 0.6;
  const bladeGeo = new THREE.BoxGeometry(1.48, 0.06, 0.34);
  for (let i = 0; i < 5; i++) {
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.name = `fanBlade${i}`;
    blade.position.x = 0.92;
    blade.rotation.z = 0.14;
    blade.rotation.y = (i / 5) * Math.PI * 2;
    bladeGroup.add(blade);
  }
  group.add(bladeGroup);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 0.26, 14), ringMat);
  hub.name = 'fanHub';
  hub.position.y = 0.6;
  group.add(hub);

  const spokeGeo = new THREE.BoxGeometry(0.08, 0.08, 1.52);
  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Mesh(spokeGeo, ringMat);
    spoke.name = `fanSpoke${i}`;
    spoke.position.y = 0.58;
    spoke.rotation.y = (i / 6) * Math.PI * 2;
    group.add(spoke);
  }

  const cage = new THREE.Mesh(new THREE.TorusGeometry(2.02, 0.08, 10, 32), ringMat);
  cage.name = 'fanCage';
  cage.rotation.x = Math.PI * 0.5;
  cage.position.y = 0.58;
  group.add(cage);

  group.userData.bladeGroup = bladeGroup;
  group.userData.coreGlow = coreGlow;

  group.traverse((node) => {
    if (!node?.isMesh) return;
    node.castShadow = false;
    node.receiveShadow = false;
  });

  return group;
}

export function createRocketMesh() {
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
  // Merged fairies: the static parts are recoloured on a detached copy first (it needs
  // the torso colour from before this call); the stand-in nodes below are recoloured
  // by the regular code path.
  const mergedRuntime = group.userData?.fairyMergedRuntime ?? null;
  const nextMergedStaticSet = mergedRuntime ? resolveMergedFairyRecolor(mergedRuntime, color) : null;
  applyFairyWingProfile(group);
  applyFairyAnimeProfile(group);
  seatFairyFaceOnHead(group);
  const fallbackDressColor = new THREE.Color(1.0, 0.141263291, 0.456411034);
  const palette = buildFairyPalette(color);
  const torso = group.getObjectByName('fairyTorso');
  const skirt = group.getObjectByName('fairySkirt');
  const head = group.getObjectByName('fairyHead');
  const hair = group.getObjectByName('fairyHair');
  const wingL = group.getObjectByName('fairyWingL');
  const wingR = group.getObjectByName('fairyWingR');
  const wingLMesh = group.getObjectByName('fairyWingLMesh');
  const wingRMesh = group.getObjectByName('fairyWingRMesh');
  const star = group.getObjectByName('fairyStar');
  const glow = group.getObjectByName('fairyGlow');
  const halo = group.getObjectByName('fairyHalo');
  const backAura = group.getObjectByName('fairyBackAura');
  const launcher = group.getObjectByName('fairyLauncher');
  const launcherBarrel = group.getObjectByName('fairyLauncherBarrel');
  const hasNamedFairyParts = !!(torso || skirt || hair || wingL || wingR || wingLMesh || wingRMesh || star || glow || launcher || launcherBarrel);
  let torsoBaseColor = torso?.material?.color ? torso.material.color.clone() : fallbackDressColor;

  if (!group.userData.__isolatedRecolorMaterials) {
    group.traverse((node) => {
      if (!node?.isMesh || !node.material || node.userData?.fairyMergedMesh) return;
      if (Array.isArray(node.material)) {
        node.material = node.material.map((material) => material?.clone?.() ?? material);
        return;
      }
      node.material = node.material.clone?.() ?? node.material;
    });
    group.userData.__isolatedRecolorMaterials = true;
    torsoBaseColor = torso?.material?.color ? torso.material.color.clone() : fallbackDressColor;
  }

  const stripBakedPaletteMaps = (material) => {
    if (!material) return;
    const materialName = typeof material.name === 'string' ? material.name : '';
    const looksLikePaletteMaterial = materialName.startsWith('PaletteMaterial');
    if (!looksLikePaletteMaterial) return;
    let changed = false;
    if (material.map) {
      material.map = null;
      changed = true;
    }
    if (material.emissiveMap) {
      material.emissiveMap = null;
      changed = true;
    }
    if (changed) material.needsUpdate = true;
  };

  // Exported GLB fairies can contain baked palette textures from old variants.
  // Strip those tint maps so runtime team colors remain exact and consistent with HUD colors.
  group.traverse((node) => {
    if (!node?.isMesh || !node.material || node.userData?.fairyMergedMesh) return;
    if (Array.isArray(node.material)) {
      for (const material of node.material) {
        stripBakedPaletteMaps(material);
      }
      return;
    }
    stripBakedPaletteMaps(node.material);
  });

  const recolorDressMaterial = (material) => {
    if (!material?.color) return;
    applyAnimeMaterialTuning(material, {
      color: palette.dress,
      emissive: palette.accent,
      emissiveIntensity: FAIRY_EMISSIVE.dress,
      roughness: 0.48,
      metalness: 0.04,
      flatShading: true,
    });
  };

  const recolorBodyMaterial = (material) => {
    if (!material?.color) return;
    applyAnimeMaterialTuning(material, {
      color: palette.body,
      emissive: palette.glow,
      emissiveIntensity: FAIRY_EMISSIVE.body,
      roughness: 0.34,
      metalness: 0.02,
      flatShading: true,
    });
  };

  const recolorHairMaterial = (material) => {
    if (!material?.color) return;
    applyAnimeMaterialTuning(material, {
      color: palette.hair,
      emissive: palette.glow,
      emissiveIntensity: FAIRY_EMISSIVE.hair,
      roughness: 0.46,
      metalness: 0.03,
      flatShading: true,
    });
  };

  const recolorWingMaterial = (material) => {
    if (!material?.color) return;
    applyAnimeMaterialTuning(material, {
      color: palette.wing.clone().lerp(new THREE.Color(0xffffff), 0.22),
      emissive: palette.glow.clone().lerp(new THREE.Color(0xffffff), 0.08),
      emissiveIntensity: Math.max(material.emissiveIntensity ?? 0, 0.52),
      roughness: 0.42,
      metalness: 0.02,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
      flatShading: true,
    });
  };

  const recolorAccentMaterial = (material, { warm = false } = {}) => {
    if (!material?.color) return;
    const accentColor = warm
      ? palette.accent.clone().lerp(new THREE.Color(0xffd0a6), 0.28)
      : palette.accent.clone().lerp(new THREE.Color(0xffffff), 0.12);
    applyAnimeMaterialTuning(material, {
      color: accentColor,
      emissive: palette.glow,
      emissiveIntensity: warm ? FAIRY_EMISSIVE.accentWarm : FAIRY_EMISSIVE.accent,
      roughness: 0.3,
      metalness: 0.08,
      flatShading: true,
    });
  };

  const recolorBootMaterial = (material) => {
    if (!material?.color) return;
    applyAnimeMaterialTuning(material, {
      color: palette.boot,
      emissive: palette.accent.clone().multiplyScalar(0.45),
      emissiveIntensity: FAIRY_EMISSIVE.boot,
      roughness: 0.36,
      metalness: 0.06,
      flatShading: true,
    });
  };

  const recolorIfDressLike = (material) => {
    if (!material?.color) return;
    const delta = Math.abs(material.color.r - torsoBaseColor.r)
      + Math.abs(material.color.g - torsoBaseColor.g)
      + Math.abs(material.color.b - torsoBaseColor.b);
    if (delta < 0.12) {
      recolorDressMaterial(material);
      return true;
    }
    return false;
  };

  const recolorLikelyBlueAccent = (material) => {
    if (!material?.color) return false;
    const c = material.color;
    const bluishAccent = c.b > c.r * 1.18 && c.g > c.r * 1.08 && c.b > 0.2;
    if (!bluishAccent) return false;
    recolorAccentMaterial(material, { warm: true });
    return true;
  };

  const recolorNamelessPaletteMaterial = (material) => {
    if (!material?.color) return;
    material.color.setHex(color);
    if (material.emissive) material.emissive.setHex(color);
  };

  const isPaletteMaterial = (material) => typeof material?.name === 'string' && material.name.startsWith('PaletteMaterial');

  if (torso?.material) recolorDressMaterial(torso.material);
  if (skirt?.material) recolorDressMaterial(skirt.material);
  if (head?.material) recolorBodyMaterial(head.material);
  if (hair?.material) recolorHairMaterial(hair.material);
  if (wingLMesh?.material) {
    recolorWingMaterial(wingLMesh.material);
  }
  if (wingRMesh?.material) {
    recolorWingMaterial(wingRMesh.material);
  }
  if (star?.material) {
    star.material.emissive.setHex(0xffcc55);
  }
  if (glow?.material) {
    glow.material.color.copy?.(palette.glow);
    glow.material.emissive?.copy?.(palette.glow);
    glow.material.emissiveIntensity = Math.max(glow.material.emissiveIntensity ?? 0, 1.02);
    if (typeof glow.material.opacity === 'number') {
      glow.material.opacity = Math.max(glow.material.opacity, 0.44);
    }
  }
  if (halo?.material?.color) {
    halo.material.color.copy(palette.glow);
    if (typeof halo.material.opacity === 'number') {
      halo.material.opacity = Math.max(halo.material.opacity, 0.74);
    }
  }
  if (backAura?.material?.color) {
    backAura.material.color.copy(palette.accent);
    if (typeof backAura.material.opacity === 'number') {
      backAura.material.opacity = Math.max(backAura.material.opacity, 0.52);
    }
  }

  // Loaded GLB fairies may not preserve all mesh names, so also recolor any dress-like
  // material that matched the original torso color in the exported template.
  group.traverse((node) => {
    if (!node?.isMesh || !node.material || node.userData?.fairyMergedMesh) return;
    if (node.name === 'fairyHead' || node.name.startsWith('fairyArm') || node.name.startsWith('fairyLeg')) {
      recolorBodyMaterial(node.material);
      return;
    }
    if (node.name === 'fairyHair' || node.name.startsWith('fairyHairPony')) {
      recolorHairMaterial(node.material);
      return;
    }
    if (node.name.startsWith('fairyBoot')) {
      recolorBootMaterial(node.material);
      return;
    }
    if (isFairyWingNode(node)) {
      recolorWingMaterial(node.material);
      return;
    }
    if (node.name === 'fairyMantle' || node.name === 'fairyVest' || node.name === 'fairyCollar' || node.name === 'fairyWaistRing') {
      recolorAccentMaterial(node.material, { warm: true });
      return;
    }
    if (node.name.startsWith('fairyWingVein') || node.name.startsWith('fairyWingGem')) {
      recolorAccentMaterial(node.material);
      return;
    }
    if (node.name === 'fairyHalo') {
      if (node.material.color) node.material.color.copy(palette.glow);
      return;
    }
    if (node.name === 'fairyBackAura') {
      if (node.material.color) node.material.color.copy(palette.accent);
      return;
    }
    if (node.name.startsWith('fairyCheekGlow')) {
      if (node.material.color) node.material.color.copy(palette.accent.clone().lerp(new THREE.Color(0xff8dc6), 0.4));
      return;
    }
    if (node.name === 'fairyGlow') {
      if (node.material.color) node.material.color.copy(palette.glow);
      return;
    }
    if (Array.isArray(node.material)) {
      for (const material of node.material) {
        if (isPaletteMaterial(material)) {
          if (hasNamedFairyParts) recolorDressMaterial(material);
          else recolorNamelessPaletteMaterial(material);
          continue;
        }
        if (hasNamedFairyParts) {
          if (!recolorIfDressLike(material)) {
            recolorLikelyBlueAccent(material);
          }
        } else {
          recolorNamelessPaletteMaterial(material);
        }
      }
      return;
    }
    if (isPaletteMaterial(node.material)) {
      if (hasNamedFairyParts) recolorDressMaterial(node.material);
      else recolorNamelessPaletteMaterial(node.material);
      return;
    }
    if (hasNamedFairyParts) {
      if (!recolorIfDressLike(node.material)) {
        recolorLikelyBlueAccent(node.material);
      }
    } else {
      recolorNamelessPaletteMaterial(node.material);
    }
  });

  group.userData.wings = [wingL, wingR].filter(Boolean);
  group.userData.bodyMat = torso?.material ?? null;
  group.userData.wingMat = wingLMesh?.material ?? null;
  group.userData.wingMaterials = collectFairyWingMaterials(group);
  group.userData.star = star ?? null;
  group.userData.glow = glow ?? null;
  group.userData.halo = halo ?? null;
  group.userData.backAura = backAura ?? null;
  group.userData.launcher = launcher ?? null;
  group.userData.launcherBarrel = launcherBarrel ?? null;
  if (mergedRuntime) applyMergedFairyStaticSet(mergedRuntime, nextMergedStaticSet);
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
