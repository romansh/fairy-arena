import { Box3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinnedScene } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { FAIRY_RADIUS, FAIRY_VISUAL_GROUND_OFFSET } from '../constants.js';
import { assetUrl } from '../utils/assetUrl.js';

const loader = new GLTFLoader();

// Relative to index.html in a build (see assetUrl.js): a portal serves the game from a sub-folder.
const MODEL_URLS = {
  fairy: assetUrl('models/fairy.glb'),
  'cloud-head': assetUrl('models/cloud-head.glb'),
  'cloud-segment': assetUrl('models/cloud-segment.glb'),
  fan: assetUrl('models/fan.glb'),
};

const DEFAULT_PRELOAD_KEYS = [
  'fairy',
  'cloud-head',
  'cloud-segment',
  'fan',
];

// In production, keep model URLs stable so Link/preload headers can be reused.
// In dev, we still stamp URLs to avoid stale cached GLBs between restarts.
const _globalCacheTag = typeof globalThis?.__FAIRY_MODEL_CACHE_TAG__ === 'string'
  ? globalThis.__FAIRY_MODEL_CACHE_TAG__.trim()
  : '';
const MODEL_CACHE_TAG = _globalCacheTag || (import.meta.env?.DEV ? `${Date.now()}` : '');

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

// options.onProgress(fraction) is called as each model finishes (loaded or failed).
export async function preloadModelLibrary(keys = DEFAULT_PRELOAD_KEYS, options = {}) {
  if (preloadPromise) return preloadPromise;

  const requestedKeys = Array.isArray(keys) ? keys.filter((key) => MODEL_URLS[key]) : DEFAULT_PRELOAD_KEYS;
  let settledCount = 0;
  const reportSettled = () => {
    settledCount++;
    options?.onProgress?.(settledCount / requestedKeys.length);
  };
  preloadPromise = Promise.all(requestedKeys.map(async (key) => {
    const url = MODEL_URLS[key];
    try {
      const gltf = await loader.loadAsync(withCacheTag(url));
      const template = gltf.scene;
      applyShadowProfile(key, template);
      templates.set(key, template);
    } catch (error) {
      console.warn(`[ModelLibrary] Failed to load ${key} from ${url}`, error);
    }
    reportSettled();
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

// Registers an already parsed model scene as a template (Node tests parse the
// GLB themselves because there is no fetch for relative model URLs).
export function registerModelTemplate(key, template) {
  applyShadowProfile(key, template);
  templates.set(key, template);
}