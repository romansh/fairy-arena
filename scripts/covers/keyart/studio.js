// The key-art studio: the game's own characters, built by the game's own code, but lit, shaded and
// tessellated for a still picture instead of for 60 frames a second.
//
// The game draws a fairy as one glowing colour with flat shading: right for a small figure in
// motion, crude in a close-up. Here the same parts get smooth geometry, materials that respond
// to light, a key light with shadows and coloured rim lights.
//
// window.__keyart:
//   ready                         promise: the studio is built
//   stage(scene, format)          build a scene for the window's current size
//   pass(name)                    render one layer of it; returns a PNG data URL:
//                                   set      the arena behind everything (opaque)
//                                   cloud    the cloud alone (transparent background)
//                                   figures  the fairies alone (transparent background)
//                                   light    everything that glows, on black: shots, sparks, halos, eyes
//   turntable(color)              the fairy from four sides (to judge the model)
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FAIRY_RADIUS } from '/src/constants.js';
import { createCloudMesh, createFairyMesh } from '/src/utils/ProceduralModels.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;
const camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 0.1, 400);

// ---- geometry: the game's primitives again, with enough segments for a close-up ----------------

/** The same primitive as `geometry` (by its type and parameters) with many more segments, or null. */
function finePrimitive(geometry) {
  const p = geometry.parameters;
  if (!p) return null;
  switch (geometry.type) {
    case 'SphereGeometry': return new THREE.SphereGeometry(p.radius, 64, 48, p.phiStart, p.phiLength, p.thetaStart, p.thetaLength);
    case 'CapsuleGeometry': return new THREE.CapsuleGeometry(p.radius, p.height ?? p.length, 16, 40);
    case 'CylinderGeometry': return new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, 56, 1, p.openEnded, p.thetaStart, p.thetaLength);
    case 'ConeGeometry': return new THREE.ConeGeometry(p.radius, p.height, 56, 6, p.openEnded, p.thetaStart, p.thetaLength);
    case 'TorusGeometry': return new THREE.TorusGeometry(p.radius, p.tube, 24, 96, p.arc);
    case 'CircleGeometry': return new THREE.CircleGeometry(p.radius, 48, p.thetaStart, p.thetaLength);
    case 'ShapeGeometry': return new THREE.ShapeGeometry(p.shapes, 40);
    case 'IcosahedronGeometry': return new THREE.IcosahedronGeometry(p.radius, 18);
    default: return null;
  }
}

/** The plain primitive of `geometry` with its original segment counts (what the game constructed). */
function plainPrimitive(geometry) {
  const p = geometry.parameters;
  switch (geometry.type) {
    case 'SphereGeometry': return new THREE.SphereGeometry(p.radius, p.widthSegments, p.heightSegments, p.phiStart, p.phiLength, p.thetaStart, p.thetaLength);
    case 'CapsuleGeometry': return new THREE.CapsuleGeometry(p.radius, p.height ?? p.length, p.capSegments, p.radialSegments, p.heightSegments);
    case 'CylinderGeometry': return new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, p.radialSegments, p.heightSegments, p.openEnded, p.thetaStart, p.thetaLength);
    case 'ConeGeometry': return new THREE.ConeGeometry(p.radius, p.height, p.radialSegments, p.heightSegments, p.openEnded, p.thetaStart, p.thetaLength);
    case 'TorusGeometry': return new THREE.TorusGeometry(p.radius, p.tube, p.radialSegments, p.tubularSegments, p.arc);
    case 'CircleGeometry': return new THREE.CircleGeometry(p.radius, p.segments, p.thetaStart, p.thetaLength);
    case 'ShapeGeometry': return new THREE.ShapeGeometry(p.shapes, p.curveSegments);
    case 'IcosahedronGeometry': return new THREE.IcosahedronGeometry(p.radius, p.detail);
    default: return null;
  }
}

/**
 * The game bakes rotations and offsets into some geometries after constructing them. Finds the
 * affine map from the plain primitive to what the game ended up with (least squares over all
 * vertices), so that the fine primitive can be put through the same map. Null if there is none.
 */
function bakedTransform(plain, actual) {
  const a = plain.attributes.position;
  const b = actual.attributes.position;
  if (!a || !b || a.count !== b.count) return null;
  // Normal equations for [x y z 1] -> each output coordinate.
  const ata = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const atb = Array.from({ length: 4 }, () => [0, 0, 0]);
  for (let i = 0; i < a.count; i++) {
    const row = [a.getX(i), a.getY(i), a.getZ(i), 1];
    const out = [b.getX(i), b.getY(i), b.getZ(i)];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) ata[r][c] += row[r] * row[c];
      for (let c = 0; c < 3; c++) atb[r][c] += row[r] * out[c];
    }
  }
  // Flat shapes have no extent along one axis: a little ridge keeps the system solvable.
  for (let r = 0; r < 3; r++) ata[r][r] += 1e-9;
  const solved = solve4(ata, atb);
  if (!solved) return null;
  const m = new THREE.Matrix4().set(
    solved[0][0], solved[1][0], solved[2][0], solved[3][0],
    solved[0][1], solved[1][1], solved[2][1], solved[3][1],
    solved[0][2], solved[1][2], solved[2][2], solved[3][2],
    0, 0, 0, 1,
  );
  // Accept only a map that reproduces the game's vertices.
  const v = new THREE.Vector3();
  let worst = 0;
  for (let i = 0; i < a.count; i++) {
    v.fromBufferAttribute(a, i).applyMatrix4(m);
    worst = Math.max(worst, Math.abs(v.x - b.getX(i)), Math.abs(v.y - b.getY(i)), Math.abs(v.z - b.getZ(i)));
  }
  return worst < 1e-3 ? m : null;
}

/** Gauss-Jordan for a 4x4 system with three right-hand sides; returns the 4x3 solution or null. */
function solve4(a, b) {
  const n = 4;
  const m = a.map((row, i) => [...row, ...b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-12) return null;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    const d = m[col][col];
    for (let c = col; c < n + 3; c++) m[col][c] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col];
      if (f === 0) continue;
      for (let c = col; c < n + 3; c++) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row) => row.slice(n));
}

const fineCache = new Map();
/** Fine version of a game geometry (cached per source geometry); the source itself if it cannot be refined. */
function refine(geometry) {
  if (fineCache.has(geometry)) return fineCache.get(geometry);
  let result = geometry;
  const fine = finePrimitive(geometry);
  if (fine) {
    const map = bakedTransform(plainPrimitive(geometry), geometry);
    if (map) {
      // Flat shapes (wings, petals): uv runs 0..1 over the shape, for the gradients below.
      if (geometry.type === 'ShapeGeometry') {
        fine.computeBoundingBox();
        const box = fine.boundingBox;
        const uv = fine.attributes.uv;
        const pos = fine.attributes.position;
        for (let k = 0; k < uv.count; k++) {
          uv.setXY(k, (pos.getX(k) - box.min.x) / Math.max(1e-6, box.max.x - box.min.x), (pos.getY(k) - box.min.y) / Math.max(1e-6, box.max.y - box.min.y));
        }
      }
      fine.applyMatrix4(map);
      fine.computeVertexNormals();
      result = fine;
    }
  }
  fineCache.set(geometry, result);
  return result;
}

// ---- small tools -------------------------------------------------------------------------------

/** Repeatable "random" numbers: the same seed stages the same picture. */
function seeded(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const css = (color, alpha = 1) => {
  const c = new THREE.Color(color);
  return `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${alpha})`;
};

// A soft round light, and a light with four rays: the two shapes every spark and flash is made of.
const dotTexture = canvasTexture(128, 128, (ctx, w) => {
  const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, w);
});
const starTexture = canvasTexture(256, 256, (ctx, w) => {
  const c = w / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, w);
  ctx.globalCompositeOperation = 'lighter';
  for (const [rx, ry] of [[c, c * 0.045], [c * 0.045, c]]) {
    const ray = ctx.createRadialGradient(c, c, 0, c, c, c);
    ray.addColorStop(0, 'rgba(255,255,255,1)');
    ray.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = ray;
    ctx.beginPath();
    ctx.ellipse(c, c, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
});
const streakTexture = canvasTexture(256, 32, (ctx, w, h) => {
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2, w / 2, h / 2.6, 0, 0, Math.PI * 2);
  ctx.fill();
});
const ringTexture = canvasTexture(256, 256, (ctx, w) => {
  const c = w / 2;
  const g = ctx.createRadialGradient(c, c, c * 0.62, c, c, c * 0.98);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, w);
});

// ---- materials ---------------------------------------------------------------------------------

const PEARL = new THREE.Color(0xfff6f2);
const INK = new THREE.Color(0x1b1436);
const physical = (options) => new THREE.MeshPhysicalMaterial({ roughness: 0.5, metalness: 0, ...options });

/** A wing membrane: full colour at the root, pale and thin at the tip, a bright band in between. */
function wingTexture(root, tip) {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, css(root, 0.96));
    g.addColorStop(0.35, css(new THREE.Color(root).lerp(new THREE.Color(tip), 0.55), 0.8));
    g.addColorStop(1, css(tip, 0.5));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const band = ctx.createLinearGradient(0, h, w, 0);
    band.addColorStop(0.3, 'rgba(255,255,255,0)');
    band.addColorStop(0.5, 'rgba(255,255,255,0.4)');
    band.addColorStop(0.7, 'rgba(255,255,255,0)');
    ctx.fillStyle = band;
    ctx.fillRect(0, 0, w, h);
  });
}

/** The studio's materials for a fairy of team colour `accent`, keyed by what the part is. */
function fairyMaterials(accent) {
  const hsl = new THREE.Color(accent).getHSL({ h: 0, s: 0, l: 0 });
  const tone = (s, l, shift = 0) => new THREE.Color().setHSL((hsl.h + shift + 1) % 1, s, l);
  const wingMap = wingTexture(tone(1, 0.56), tone(1, 0.84));
  return {
    skin: physical({ color: tone(0.5, 0.9).lerp(PEARL, 0.55), roughness: 0.45, sheen: 0.8, sheenColor: tone(0.9, 0.72), sheenRoughness: 0.45 }),
    hair: physical({ color: tone(0.95, 0.5), roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.2 }),
    dress: physical({ color: tone(0.9, 0.55), roughness: 0.42, sheen: 1, sheenColor: tone(1, 0.84), sheenRoughness: 0.4, side: THREE.DoubleSide }),
    petal: physical({ color: tone(0.85, 0.74), roughness: 0.36, sheen: 1, sheenColor: PEARL, sheenRoughness: 0.35, side: THREE.DoubleSide }),
    vest: physical({ color: tone(0.72, 0.27, -0.02), roughness: 0.36, clearcoat: 0.7, clearcoatRoughness: 0.3 }),
    boot: physical({ color: tone(0.78, 0.3, 0.01), roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.25 }),
    trim: physical({ color: 0xffe9a8, roughness: 0.22, metalness: 0.75, emissive: 0xffc24a, emissiveIntensity: 0.3 }),
    eye: physical({ color: INK, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03 }),
    sparkle: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    blush: new THREE.MeshBasicMaterial({ color: 0xff7f9f, transparent: true, opacity: 0.42, depthWrite: false }),
    wing: physical({ color: 0xffffff, map: wingMap, roughness: 0.16, transparent: true, side: THREE.DoubleSide, depthWrite: false, iridescence: 1, iridescenceIOR: 1.5, iridescenceThicknessRange: [200, 560], emissive: 0xffffff, emissiveMap: wingMap, emissiveIntensity: 0.3, clearcoat: 1, clearcoatRoughness: 0.18 }),
    gem: new THREE.MeshBasicMaterial({ color: tone(1, 0.86), side: THREE.DoubleSide }),
    halo: new THREE.MeshBasicMaterial({ color: 0xfff0b8 }),
    metal: physical({ color: 0x4a4478, roughness: 0.3, metalness: 0.85, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    barrel: physical({ color: 0x6a63a0, roughness: 0.26, metalness: 0.85 }),
    tip: new THREE.MeshBasicMaterial({ color: tone(1, 0.7) }),
    muzzle: new THREE.MeshBasicMaterial({ color: 0xfff6d0 }),
  };
}

// Materials that are light themselves: they go into the "light" pass.
const GLOWING = new Set(['halo', 'gem', 'tip', 'muzzle']);

// Which material a named part of the game's fairy gets. First match wins; null hides the part.
const FAIRY_PARTS = [
  [/^fairyGlow$|^fairyBackAura$|^fairyCheekGlow/, null], // glow shells: the studio's light does this job
  [/^fairyHalo$/, 'halo'],
  [/^fairyHead$|^fairyArm|^fairyLeg/, 'skin'],
  [/^fairyHair/, 'hair'],
  [/^fairyTorso$|^fairySkirt$|^fairyMantle$/, 'dress'],
  [/^fairyPetal/, 'petal'],
  [/^fairyVest$/, 'vest'],
  [/^fairyBoot/, 'boot'],
  [/^fairyWaistRing$/, 'trim'],
  [/^fairyEyeSparkle/, 'sparkle'],
  [/^fairyEye/, 'eye'],
  [/^fairyBlush/, 'blush'],
  [/^fairyWingVein/, null], // flat white bars: fine as a glint in the game, a blemish in a still
  [/^fairyWingGem/, 'gem'],
  [/^fairyWing.*Mesh$/, 'wing'],
  [/^fairyLauncherBarrel$/, 'barrel'],
  [/^fairyLauncher$/, 'metal'],
  [/^fairyStar$/, 'muzzle'],
];
// Everything that turns with the head.
const HEAD_PART = /^fairy(Head|Hair|Eye|Blush|CheekGlow|Halo|Glow)/;

/** What an unnamed part of the game's fairy is, from where it hangs and how it was made. */
function unnamedPartKey(node, source) {
  if (node.parent?.name === 'fairyLauncher') return 'tip';
  if (node.parent?.name?.startsWith('fairyWing')) return node.material?.isMeshBasicMaterial ? null : 'wing';
  if (source.type === 'ConeGeometry' && source.parameters.radius < 0.1) return 'crown';
  if (source.type === 'CylinderGeometry') return 'petal'; // the collar
  return 'dress';
}

/** A fairy of the given team colour: the game's model, refined and re-shaded for the studio. */
function buildFairy(accent) {
  const fairy = createFairyMesh(accent);
  const materials = fairyMaterials(accent);
  const headParts = [];
  fairy.traverse((node) => {
    if (!node.isMesh) return;
    const source = node.geometry;
    node.geometry = refine(source);
    const rule = FAIRY_PARTS.find(([pattern]) => pattern.test(node.name));
    let part = rule ? rule[1] : unnamedPartKey(node, source);
    if (HEAD_PART.test(node.name) || part === 'crown') headParts.push(node);
    if (part === 'crown') part = 'trim';
    if (part === null) { node.visible = false; return; }
    node.material = materials[part];
    node.userData.glow = GLOWING.has(part);
    const solid = !node.material.transparent && !node.userData.glow;
    node.castShadow = solid;
    node.receiveShadow = solid;
    node.renderOrder = 0;
  });

  // The head turns on its own: a pivot at the neck takes everything that belongs to it.
  fairy.updateMatrixWorld(true);
  const pivot = new THREE.Group();
  pivot.name = 'headPivot';
  pivot.position.set(0, FAIRY_RADIUS * 1.12, 0);
  fairy.add(pivot);
  pivot.updateMatrixWorld(true);
  for (const node of headParts) pivot.attach(node);

  // A fringe over the forehead (the game's hair cap sits further back: from the front the head
  // read as bald), larger eye lights, a halo that is worth lighting.
  // The game sinks the hair cap into the head at the front, so from the front the head reads as
  // bald. Here the cap is a size larger and tipped back: a fringe above the eyes, long at the back.
  const head = fairy.getObjectByName('fairyHead');
  const hair = fairy.getObjectByName('fairyHair');
  if (hair && head) {
    hair.position.copy(head.position);
    hair.scale.setScalar(1.075);
    hair.rotation.x = -0.6;
  }
  for (const name of ['fairyEyeSparkleL', 'fairyEyeSparkleR']) fairy.getObjectByName(name)?.scale.multiplyScalar(1.7);
  // The halo floats over the head instead of lying on it like a headband.
  const halo = fairy.getObjectByName('fairyHalo');
  if (halo) {
    halo.position.y += FAIRY_RADIUS * 0.34;
    halo.scale.set(0.9, 0.9, 1.9);
  }

  fairy.userData.pivot = pivot;
  fairy.userData.wingPair = [fairy.getObjectByName('fairyWingL'), fairy.getObjectByName('fairyWingR')];
  fairy.userData.muzzle = fairy.getObjectByName('fairyStar');
  for (const wing of fairy.userData.wingPair) wing.userData.rest = wing.rotation.clone();
  return fairy;
}

/**
 * Puts a fairy into the picture.
 * @param {object} to  pos: world position; toward: world point the body faces; lean / roll: radians
 *                     after facing; wings: how far the wings sweep back (radians, negative = forward);
 *                     head: [yaw, pitch] of the head against the body; size: scale
 */
function pose(fairy, { pos, toward, lean = 0, roll = 0, wings = 0, head = [0, 0], size = 1 }) {
  fairy.position.copy(pos);
  fairy.scale.setScalar(size);
  fairy.lookAt(toward);
  fairy.rotateX(lean);
  fairy.rotateZ(roll);
  const [left, right] = fairy.userData.wingPair;
  left.rotation.copy(left.userData.rest);
  right.rotation.copy(right.userData.rest);
  left.rotation.y += wings;
  right.rotation.y -= wings;
  fairy.userData.pivot.rotation.set(head[1], head[0], 0, 'YXZ');
  fairy.updateMatrixWorld(true);
  return fairy;
}

/** The cloud: the game's puffs and face, refined; lit as a storm cloud rather than as a plush toy. */
function buildCloud(radius) {
  const cloud = createCloudMesh(radius, true);
  const puff = physical({ color: 0xcdbdf6, roughness: 0.9, sheen: 1, sheenColor: 0xff9be0, sheenRoughness: 0.55 });
  cloud.traverse((node) => {
    if (!node.isMesh) return;
    if (node.name.startsWith('cloudPuff')) {
      node.geometry = refine(node.geometry);
      node.material = puff;
      node.castShadow = true;
      node.receiveShadow = true;
    } else if (node.name.startsWith('cloudRim') || node.name === 'lightning') {
      node.visible = false;
    } else if (node.name.startsWith('cloudEye')) {
      node.geometry = refine(node.geometry);
      node.userData.glow = true;
    } else {
      node.geometry = refine(node.geometry);
    }
  });
  return cloud;
}

// ---- light and shots ---------------------------------------------------------------------------

function sprite(texture, pos, size, color = 0xffffff, opacity = 1, rotation = 0) {
  const material = new THREE.SpriteMaterial({ map: texture, color, transparent: true, opacity, rotation, blending: THREE.AdditiveBlending, depthWrite: false });
  const mesh = new THREE.Sprite(material);
  mesh.position.copy(pos);
  if (Array.isArray(size)) mesh.scale.set(size[0], size[1], 1); else mesh.scale.set(size, size, 1);
  mesh.userData.glow = true;
  return mesh;
}

/** A shot from `from` to `to`: a white-hot core inside two shells of the team colour. */
function beam(from, to, accent, width = 0.07) {
  const length = from.distanceTo(to);
  const group = new THREE.Group();
  const shell = (radius, color, opacity) => {
    const geometry = new THREE.CylinderGeometry(radius * 0.72, radius, length, 32, 1, true);
    geometry.translate(0, length / 2, 0);
    geometry.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    mesh.userData.glow = true;
    return mesh;
  };
  const colour = new THREE.Color(accent);
  group.add(shell(width * 3.0, colour, 0.28), shell(width * 1.7, colour.clone().lerp(new THREE.Color(0xffffff), 0.35), 0.6), shell(width * 0.75, 0xffffff, 1));
  group.position.copy(from);
  group.lookAt(to);
  return group;
}

/** The flash where a shot lands: a star, a ring and sparks flying off. */
function impact(at, accent, size, random) {
  const group = new THREE.Group();
  const colour = new THREE.Color(accent).lerp(new THREE.Color(0xffffff), 0.45);
  group.add(sprite(starTexture, at, size * 2.4, 0xffffff, 1, 0.5));
  group.add(sprite(dotTexture, at, size * 1.7, colour, 0.9));
  group.add(sprite(ringTexture, at, size * 1.5, colour, 0.7));
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2 + random() * 0.3;
    const reach = size * (0.55 + random() * 0.75);
    const pos = at.clone().add(new THREE.Vector3(Math.cos(angle) * reach, Math.sin(angle) * reach, 0));
    group.add(sprite(streakTexture, pos, [size * (0.35 + random() * 0.45), size * 0.07], i % 3 ? colour : 0xffffff, 0.95, angle));
  }
  return group;
}

/** A tapering streak along a curve: what a fairy thrown by a shot leaves behind. */
function streak(points, width, accent) {
  const curve = new THREE.CatmullRomCurve3(points);
  const steps = 40;
  const positions = [];
  const colors = [];
  const indices = [];
  const colour = new THREE.Color(accent);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = curve.getPoint(t);
    const tangent = curve.getTangent(t);
    const side = new THREE.Vector3(-tangent.y, tangent.x, 0).normalize().multiplyScalar(width * t * 0.5);
    positions.push(p.x + side.x, p.y + side.y, p.z, p.x - side.x, p.y - side.y, p.z);
    const heat = t * t;
    colors.push(colour.r * heat, colour.g * heat, colour.b * heat, colour.r * heat, colour.g * heat, colour.b * heat);
    if (i < steps) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  mesh.userData.glow = true;
  return mesh;
}

/** Fairy dust: small four-ray lights scattered around a point. */
function dust(center, spread, count, accent, random) {
  const group = new THREE.Group();
  const colour = new THREE.Color(accent).lerp(new THREE.Color(0xffffff), 0.6);
  for (let i = 0; i < count; i++) {
    const pos = center.clone().add(new THREE.Vector3((random() - 0.5) * spread[0], (random() - 0.5) * spread[1], (random() - 0.5) * spread[2]));
    const size = 0.05 + random() * random() * 0.22;
    group.add(sprite(random() < 0.6 ? starTexture : dotTexture, pos, size, random() < 0.5 ? 0xffffff : colour, 0.5 + random() * 0.5, random() * 0.8));
  }
  return group;
}

// ---- the arena behind them ---------------------------------------------------------------------

const BALLOON_FAMILIES = [
  [0xff4fd8, 0xb65bff, 0x7a5cff, 0xff7ab8],
  [0x39d7ff, 0x4f8dff, 0x7a5cff, 0x4ff0c8],
  [0x54e36a, 0x39d7b0, 0xc6f04f, 0x4fc0ff],
  [0xffd84f, 0xff9a3f, 0xff6f91, 0xfff08a],
];

/** A balloon tree like the arena's: a glass trunk with rings and a crown of glossy balloons. */
function balloonTree(family, height, random) {
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.42, height, 24, 1, true),
    physical({ color: family[0], transparent: true, opacity: 0.32, roughness: 0.2, side: THREE.DoubleSide, depthWrite: false }),
  );
  trunk.position.y = height / 2;
  tree.add(trunk);
  for (let i = 1; i <= 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 12, 48), new THREE.MeshBasicMaterial({ color: family[i % family.length] }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = (height * i) / 4;
    tree.add(ring);
  }
  const balloon = new THREE.SphereGeometry(1, 40, 28);
  for (let i = 0; i < 15; i++) {
    const colour = family[Math.floor(random() * family.length)];
    const mesh = new THREE.Mesh(balloon, physical({ color: colour, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.12, emissive: colour, emissiveIntensity: 0.12 }));
    const angle = random() * Math.PI * 2;
    const reach = Math.sqrt(random()) * 2.6;
    const radius = 1.1 + random() * 0.8;
    mesh.position.set(Math.cos(angle) * reach, height + 0.4 + (random() - 0.35) * 2.2, Math.sin(angle) * reach);
    mesh.scale.set(radius, radius * 1.12, radius);
    tree.add(mesh);
  }
  return tree;
}

/** The sky behind the arena as a picture for the frame's own shape: violet above, a warm glow low down. */
function skyTexture(aspect, glow) {
  const h = 512;
  const w = Math.round(h * aspect);
  return canvasTexture(w, h, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#3a1f9e');
    g.addColorStop(0.42, '#7a3fd6');
    g.addColorStop(0.72, '#e06ad2');
    g.addColorStop(1, '#ffb27a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const r = ctx.createRadialGradient(w * glow[0], h * glow[1], 0, w * glow[0], h * glow[1], h * 0.75);
    r.addColorStop(0, 'rgba(255, 236, 190, 0.85)');
    r.addColorStop(0.35, 'rgba(255, 170, 214, 0.4)');
    r.addColorStop(1, 'rgba(255, 150, 220, 0)');
    ctx.fillStyle = r;
    ctx.fillRect(0, 0, w, h);
  });
}

/** Floor, rings and balloon trees. `trees`: [x, z, family, height] in the set's own space. */
function buildSet(trees, random) {
  const group = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.CircleGeometry(70, 96), physical({ color: 0x9a6fe6, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.3 }));
  floor.rotation.x = -Math.PI / 2;
  group.add(floor);
  [[9, 0x5ce6ff], [16, 0xff7ad9], [24, 0x5ce6ff], [33, 0xffd27a]].forEach(([radius, colour]) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.07, 8, 160), new THREE.MeshBasicMaterial({ color: colour }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.03;
    group.add(ring);
  });
  for (const [x, z, family, height] of trees) {
    const tree = balloonTree(BALLOON_FAMILIES[family], height, random);
    tree.position.set(x, 0, z);
    group.add(tree);
  }
  return group;
}

// ---- light -------------------------------------------------------------------------------------

const key = new THREE.DirectionalLight(0xfff1de, 2.5);
key.position.set(-5, 8, 7);
key.castShadow = true;
key.shadow.mapSize.set(4096, 4096);
key.shadow.radius = 4;
key.shadow.bias = -0.0005;
key.shadow.normalBias = 0.015;
const fill = new THREE.HemisphereLight(0xd6e2ff, 0x8a4fc0, 0.8);
const rimWarm = new THREE.DirectionalLight(0xff86dc, 3.2);
rimWarm.position.set(6, 2.5, -7);
const rimCool = new THREE.DirectionalLight(0x8fdcff, 2.2);
rimCool.position.set(-7, 3, -5);
scene.add(key, key.target, fill, rimWarm, rimCool);

/** Aims the key light's shadow at the figures (camera space: the camera sits at the origin). */
function aimKey(center, reach) {
  key.target.position.copy(center);
  key.position.copy(center).add(new THREE.Vector3(-5, 8, 7));
  Object.assign(key.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: 40 });
  key.shadow.camera.updateProjectionMatrix();
}

// ---- scenes ------------------------------------------------------------------------------------
// The camera stays at the origin and looks down -z: a scene is composed like a picture, in
// (depth, x, y) with x and y in -1..1 of the frame.

const layers = { set: new THREE.Group(), cloud: new THREE.Group(), figures: new THREE.Group(), light: new THREE.Group() };
scene.add(layers.set, layers.cloud, layers.figures, layers.light);
let sky = null;

const TEAM = { cyan: 0x00e5ff, orange: 0xff6a00 };
const pick = (table, format) => table[format] ?? table.landscape;

function at(depth, x = 0, y = 0) {
  const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * depth;
  return new THREE.Vector3(x * halfHeight * camera.aspect, y * halfHeight, -depth);
}

function clearStage() {
  for (const group of Object.values(layers)) group.clear();
}

const SCENES = {
  /** The shot: the player's fairy throws an enemy at the cloud. The game's whole idea in one frame. */
  blast(format) {
    const random = seeded(7);
    camera.fov = pick({ landscape: 30, portrait: 40, square: 34 }, format);
    camera.updateProjectionMatrix();
    const L = pick({
      landscape: { hero: [4.3, -0.56, -0.2], foe: [7.0, 0.3, 0.16], cloud: [13.5, 0.62, 0.5], glow: [0.62, 0.5] },
      portrait: { hero: [4.6, -0.34, -0.5], foe: [7.4, 0.3, -0.04], cloud: [13.0, 0.2, 0.36], glow: [0.55, 0.45] },
      square: { hero: [4.5, -0.44, -0.4], foe: [7.2, 0.34, 0.02], cloud: [13.2, 0.42, 0.42], glow: [0.6, 0.48] },
    }, format);
    sky = skyTexture(camera.aspect, L.glow);

    const set = buildSet([[-17, -30, 0, 13], [15, -38, 1, 15], [-34, -44, 2, 14], [33, -30, 3, 12], [2, -58, 0, 16], [-9, -70, 3, 15]], random);
    set.position.set(0, -4.2, 0);
    set.rotation.x = 0.05;
    layers.set.add(set);

    const cloudAt = at(...L.cloud);
    const cloud = buildCloud(2.5);
    cloud.position.copy(cloudAt);
    const foeAt = at(...L.foe);
    cloud.lookAt(new THREE.Vector3(foeAt.x * 0.4, foeAt.y - 1.2, 0));
    layers.cloud.add(cloud);

    const heroAt = at(...L.hero);
    const hero = pose(buildFairy(TEAM.cyan), {
      pos: heroAt,
      toward: heroAt.clone().add(new THREE.Vector3(1, 0.22, 0.75)),
      lean: -0.1, roll: -0.08, wings: 0.25, head: [-0.25, -0.05],
    });
    const foe = pose(buildFairy(TEAM.orange), {
      pos: foeAt,
      toward: foeAt.clone().add(new THREE.Vector3(-0.6, 0.1, 1)),
      lean: -0.75, roll: 0.5, wings: -0.5, head: [0.2, 0.35],
    });
    layers.figures.add(hero, foe);
    aimKey(heroAt.clone().lerp(foeAt, 0.5), 5);

    const muzzle = hero.userData.muzzle.getWorldPosition(new THREE.Vector3());
    const hit = foeAt.clone().add(new THREE.Vector3(-0.28, 0.3, 0.3));
    layers.light.add(beam(muzzle, hit, TEAM.cyan, 0.075));
    layers.light.add(sprite(starTexture, muzzle, 1.3, 0xffffff, 1, 0.3), sprite(dotTexture, muzzle, 0.9, 0x8ff4ff, 0.9));
    layers.light.add(impact(hit, TEAM.cyan, 0.85, random));
    const away = cloudAt.clone().sub(foeAt).normalize();
    layers.light.add(streak([foeAt.clone().addScaledVector(away, -2.6).add(new THREE.Vector3(0, -0.5, 0)), foeAt.clone().addScaledVector(away, -1.2).add(new THREE.Vector3(0, -0.12, 0)), foeAt.clone()], 0.9, TEAM.orange));
    layers.light.add(dust(heroAt.clone().add(new THREE.Vector3(-0.5, 0.5, -0.3)), [2.2, 2.0, 1.2], 26, TEAM.cyan, random));
  },
};

// ---- passes ------------------------------------------------------------------------------------

const BLACK = new THREE.MeshBasicMaterial({ color: 0x000000 });

function renderPass(name) {
  const show = {
    set: ['set'],
    cloud: ['cloud'],
    figures: ['figures'],
    light: ['cloud', 'figures', 'light'],
  }[name];
  if (!show) throw new Error(`unknown pass ${name}`);
  for (const [layer, group] of Object.entries(layers)) group.visible = show.includes(layer);

  const restore = [];
  if (name === 'light') {
    // Whatever does not glow stays in the frame as a black shape: it hides the light behind it.
    for (const group of [layers.cloud, layers.figures]) {
      group.traverse((node) => {
        if (!(node.isMesh || node.isSprite) || node.userData.glow || !node.visible) return;
        if (node.material.transparent) {
          node.visible = false;
          restore.push(() => { node.visible = true; });
        } else {
          const was = node.material;
          node.material = BLACK;
          restore.push(() => { node.material = was; });
        }
      });
    }
  }
  scene.background = name === 'set' ? sky : null;
  renderer.toneMapping = name === 'light' ? THREE.NoToneMapping : THREE.NeutralToneMapping;
  renderer.setClearColor(0x000000, name === 'light' ? 1 : 0);
  renderer.render(scene, camera);
  for (const undo of restore) undo();
  return renderer.domElement.toDataURL('image/png');
}

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.position.set(0, 0, 0);
  camera.rotation.set(0, 0, 0);
  camera.updateProjectionMatrix();
}

window.__keyart = {
  ready: Promise.resolve(true),
  debug: { THREE, scene, camera, layers, renderer },

  scenes: () => Object.keys(SCENES),

  stage(sceneName, format) {
    if (!SCENES[sceneName]) throw new Error(`unknown scene ${sceneName}`);
    resize();
    clearStage();
    SCENES[sceneName](format);
    scene.updateMatrixWorld(true);
    return [window.innerWidth, window.innerHeight];
  },

  pass: renderPass,

  turntable(color = TEAM.cyan) {
    resize();
    clearStage();
    [0, 0.7, Math.PI / 2, Math.PI].forEach((angle, index) => {
      const fairy = buildFairy(color);
      fairy.position.set((index - 1.5) * 2.1, -0.7, -13.5);
      fairy.rotation.y = angle;
      layers.figures.add(fairy);
    });
    camera.fov = 22;
    camera.updateProjectionMatrix();
    aimKey(new THREE.Vector3(0, 0, -13.5), 6);
    for (const [layer, group] of Object.entries(layers)) group.visible = layer === 'figures';
    scene.background = new THREE.Color(0x8d79c9);
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  },
};
