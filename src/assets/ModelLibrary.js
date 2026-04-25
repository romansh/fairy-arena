import { Box3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinnedScene } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { FAIRY_RADIUS, FAIRY_VISUAL_GROUND_OFFSET } from '../constants.js';

const loader = new GLTFLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('/draco/');
loader.setDRACOLoader(dracoLoader);
loader.setMeshoptDecoder(MeshoptDecoder);

const MODEL_URLS = {
  fairy: '/models/fairy.glb',
  'cloud-head': '/models/cloud-head.glb',
  'cloud-segment': '/models/cloud-segment.glb',
  fan: '/models/fan.glb',
  rocket: '/models/rocket.glb',
  'flower-daisy': '/models/flower-daisy.glb',
  'flower-lavender': '/models/flower-lavender.glb',
  'flower-poppy': '/models/flower-poppy.glb',
  dome: '/models/dome.glb',
  ground: '/models/ground.glb',
  water: '/models/water.glb',
  dew: '/models/dew.glb',
  mushroom: '/models/mushroom.glb',
  grass: '/models/grass.glb',
};

// In production, __MODEL_BUILD_HASH__ is replaced by Vite's `define` with an
// 8-character hex string unique to each build, so that deployed model files are
// always re-fetched after a rebuild even when cached by a CDN.
// In dev, we use a timestamp so models reload on every hot-restart.
/* global __MODEL_BUILD_HASH__ */
const _prodHash = (typeof __MODEL_BUILD_HASH__ !== 'undefined') ? __MODEL_BUILD_HASH__ : '';
const MODEL_CACHE_TAG = import.meta.env?.DEV ? `${Date.now()}` : _prodHash;

function withCacheTag(url) {
  if (!MODEL_CACHE_TAG) return url;
  const delimiter = url.includes('?') ? '&' : '?';
  return `${url}${delimiter}v=${MODEL_CACHE_TAG}`;
}

const templates = new Map();
let preloadPromise = null;

export function isLargeTransparentShellMesh(node) {
  if (!node?.isMesh || !node.material?.transparent) return false;
  node.geometry.computeBoundingBox();
  const bbox = node.geometry.boundingBox;
  if (!bbox) return false;
  const sizeX = bbox.max.x - bbox.min.x;
  const sizeY = bbox.max.y - bbox.min.y;
  const sizeZ = bbox.max.z - bbox.min.z;
  return (sizeX > 40 || sizeZ > 40) && sizeY > 8;
}

export function computeFairyGroundOffset(root, fallback = FAIRY_VISUAL_GROUND_OFFSET) {
  const box = new Box3().setFromObject(root);
  if (!Number.isFinite(box.min.y)) return fallback;

  const calibratedOffset = -box.min.y - FAIRY_RADIUS + 0.12;
  return Math.max(fallback, calibratedOffset);
}

export function computeFairyCeilingClearance(root, groundOffset = FAIRY_VISUAL_GROUND_OFFSET, fallback = 1.58) {
  const box = new Box3().setFromObject(root);
  if (!Number.isFinite(box.max.y)) return fallback;
  return Math.max(fallback, box.max.y + groundOffset + 0.52);
}

function cloneMaterials(root) {
  root.traverse((node) => {
    if (!node?.isMesh) return;
    if (Array.isArray(node.material)) {
      node.material = node.material.map((material) => material.clone());
      return;
    }
    node.material = node.material.clone();
  });
}

export function cloneModelTemplate(template) {
  const instance = cloneSkinnedScene(template);
  cloneMaterials(instance);
  return instance;
}

function applyShadowProfile(key, root) {
  const canCastShadow = ['rocket'].includes(key);
  const canReceiveShadow = ['ground', 'water'].includes(key);

  root.traverse((node) => {
    if (!node.isMesh) return;

    node.frustumCulled = true;
    node.castShadow = canCastShadow;
    node.receiveShadow = canReceiveShadow;
  });
}

function attachRuntimeHandles(key, root) {
  if (key === 'fairy') {
    const wingL = root.getObjectByName('fairyWingL');
    const wingR = root.getObjectByName('fairyWingR');
    if (wingL) {
      wingL.userData.baseRotZ = 0.42;
      wingL.userData.baseRotX = 0.16;
    }
    if (wingR) {
      wingR.userData.baseRotZ = -0.42;
      wingR.userData.baseRotX = 0.16;
    }
    root.userData.wings = [wingL, wingR].filter(Boolean);
    root.userData.bodyMat = root.getObjectByName('fairyTorso')?.material ?? null;
    root.userData.wingMat = root.getObjectByName('fairyWingLMesh')?.material ?? root.getObjectByName('fairyWingL')?.children?.[0]?.material ?? null;
    root.userData.star = root.getObjectByName('fairyStar') ?? null;
    root.userData.glow = root.getObjectByName('fairyGlow') ?? null;
    root.userData.launcher = root.getObjectByName('fairyLauncher') ?? null;
    root.userData.launcherBarrel = root.getObjectByName('fairyLauncherBarrel') ?? null;
    root.userData.groundOffsetY = root.userData.groundOffsetY ?? computeFairyGroundOffset(root);
    root.userData.ceilingClearanceY = root.userData.ceilingClearanceY ?? computeFairyCeilingClearance(root, root.userData.groundOffsetY);
    root.userData.domeCollisionRadius = root.userData.domeCollisionRadius ?? 1.02;
  }

  if (key === 'rocket') {
    root.userData.exhaust = root.getObjectByName('rocketExhaust') ?? null;
  }

  if (key === 'fan') {
    root.userData.bladeGroup = root.getObjectByName('fanBladeGroup') ?? null;
    root.userData.coreGlow = root.getObjectByName('fanCoreGlow') ?? null;
  }

  if (key === 'cloud-head' || key === 'cloud-segment') {
    const puffs = [];
    root.traverse((node) => {
      if (node?.isMesh && node.name.startsWith('cloudPuff')) {
        puffs.push(node);
      }
    });
    root.userData.puffs = puffs;
    root.userData.lightning = root.getObjectByName('lightning') ?? null;
  }

  if (key === 'dome') {
    root.traverse((node) => {
      if (!node.isMesh || !node.material?.transparent) return;
      node.material.depthWrite = false;
      if (isLargeTransparentShellMesh(node)) {
        node.visible = false;
      }
    });
  }

  if (key.startsWith('flower-')) {
    root.userData.nectarCore = root.getObjectByName('flowerNectar') ?? null;
  }

  return root;
}

export async function preloadModelLibrary() {
  if (preloadPromise) return preloadPromise;

  preloadPromise = Promise.all(Object.entries(MODEL_URLS).map(async ([key, url]) => {
    try {
      const gltf = await loader.loadAsync(withCacheTag(url));
      const template = gltf.scene;
      applyShadowProfile(key, template);
      templates.set(key, template);
    } catch (error) {
      console.warn(`[ModelLibrary] Failed to load ${key} from ${url}`, error);
    }
  }));

  return preloadPromise;
}

export function createModelInstance(key) {
  const template = templates.get(key);
  if (!template) return null;

  const instance = cloneModelTemplate(template);
  applyShadowProfile(key, instance);
  return attachRuntimeHandles(key, instance);
}

export function hasModelInstance(key) {
  return templates.has(key);
}