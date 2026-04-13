import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();

const MODEL_URLS = {
  fairy: '/models/fairy.glb',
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

const templates = new Map();
let preloadPromise = null;

function cloneMaterials(root) {
  root.traverse((node) => {
    if (!node.isMesh) return;
    if (Array.isArray(node.material)) {
      node.material = node.material.map((material) => material.clone());
      return;
    }
    node.material = node.material.clone();
  });
}

function applyShadowProfile(key, root) {
  const canCastShadow = ['fairy', 'rocket'].includes(key);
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
    root.userData.wings = [
      root.getObjectByName('fairyWingL'),
      root.getObjectByName('fairyWingR'),
    ].filter(Boolean);
    root.userData.bodyMat = root.getObjectByName('fairyTorso')?.material ?? null;
    root.userData.wingMat = root.getObjectByName('fairyWingL')?.material ?? null;
    root.userData.star = root.getObjectByName('fairyStar') ?? null;
    root.userData.glow = root.getObjectByName('fairyGlow') ?? null;
  }

  if (key === 'rocket') {
    root.userData.exhaust = root.getObjectByName('rocketExhaust') ?? null;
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
      const gltf = await loader.loadAsync(url);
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

  const instance = template.clone(true);
  cloneMaterials(instance);
  applyShadowProfile(key, instance);
  return attachRuntimeHandles(key, instance);
}

export function hasModelInstance(key) {
  return templates.has(key);
}