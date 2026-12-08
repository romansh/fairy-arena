import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { registerModelTemplate } from '../src/assets/ModelLibrary.js';
import { createUnmergedLoadedFairyMesh } from '../src/utils/ProceduralModels.js';
import { Greenhouse } from '../src/arena/Greenhouse.js';
import { Physics } from '../src/core/Physics.js';
import { Fairy } from '../src/entities/Fairy.js';
import { WindSystem } from '../src/systems/WindSystem.js';
import { CloudMonster } from '../src/entities/CloudMonster.js';
import { FAIRY_VISUAL_BOUNDS, getFairyVisualSpheres, getFairyVisualCenter, keepClearOfCrown, keepClearOfCylinder, describeCrown } from '../src/core/VisualClearance.js';

// The wing beat of Fairy._animateWings: flutter in [-0.34, 0.18] around the rest pose (z),
// lift in [-0.06, 0.06] (x).
const WING_POSES = [];
for (const flutter of [0.18, 0, -0.34]) for (const lift of [0.06, -0.06]) WING_POSES.push({ flutter, lift });

function seeded(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setWings(mesh, { flutter, lift }) {
  const [left, right] = mesh.userData.wings;
  left.rotation.z = left.userData.baseRotZ + flutter;
  right.rotation.z = right.userData.baseRotZ - flutter;
  left.rotation.x = left.userData.baseRotX + lift;
  right.rotation.x = right.userData.baseRotX + lift;
}

function isDrawnSolid(node) {
  // The additive glow / aura / halo sprites around the fairy are light, not the fairy.
  return node.isMesh && node.visible && !/Glow|Aura|Halo/.test(node.name);
}

/** Vertices of the drawn fairy in its mesh's own space, at every pose of the wing beat. */
function meshLocalVertices(mesh, step = 1) {
  const out = [];
  const toLocal = new THREE.Matrix4();
  for (const pose of WING_POSES) {
    setWings(mesh, pose);
    mesh.updateMatrixWorld(true);
    toLocal.copy(mesh.matrixWorld).invert();
    mesh.traverse((node) => {
      if (!isDrawnSolid(node)) return;
      const m = new THREE.Matrix4().multiplyMatrices(toLocal, node.matrixWorld);
      const pos = node.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += step) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m));
    });
  }
  return out;
}

function makeFairy() {
  const fairy = new Fairy(0x00ffff);
  fairy.mesh = createUnmergedLoadedFairyMesh(0x00ffff);
  fairy.isDead = false;
  return fairy;
}

async function loadGlb(name) {
  const file = readFileSync(new URL(`../public/models/${name}.glb`, import.meta.url));
  return new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
}

function seededGreenhouse(seed) {
  const real = Math.random;
  Math.random = seeded(seed);
  try {
    const greenhouse = new Greenhouse(new THREE.Group());
    greenhouse.create();
    return greenhouse;
  } finally {
    Math.random = real;
  }
}

/** Flies the fairy at a constant velocity through the real static collision, frame by frame. */
function fly(physics, greenhouse, fairy, from, velocity, steps, onFrame) {
  fairy.knockbackTimer = 0;
  fairy.position.copy(from);
  fairy.previousPosition = fairy.position.clone();
  if (Math.hypot(velocity.x, velocity.z) > 0.01) fairy.facingYaw = Math.atan2(-velocity.x, -velocity.z);
  for (let step = 0; step < steps; step++) {
    fairy.velocity.copy(velocity);
    fairy.previousPosition.copy(fairy.position);
    fairy.position.addScaledVector(fairy.velocity, 1 / 60);
    physics.handleStaticCollisions([fairy], greenhouse);
    fairy.syncMesh();
    fairy.mesh.updateMatrixWorld(true);
    onFrame();
  }
}

/** How deep the point is inside the upright solid cylinder (0 outside). */
function depthInCylinder(p, s) {
  return Math.max(0, Math.min(s.r - Math.hypot(p.x - s.x, p.z - s.z), p.y - s.y0, s.y1 - p.y));
}

beforeAll(async () => {
  registerModelTemplate('fairy', (await loadGlb('fairy')).scene);
  registerModelTemplate('fan', (await loadGlb('fan')).scene);
});

describe('VisualClearance', () => {
  it('its spheres, and its one bounding sphere, enclose the whole drawn fairy at any lean and any point of the wing beat', () => {
    const fairy = makeFairy();
    const local = meshLocalVertices(fairy.mesh);
    expect(local.length).toBeGreaterThan(500);
    const world = new THREE.Vector3();
    let worst = -Infinity;
    let worstBounds = -Infinity;
    for (const yaw of [0, 1.3, -2.4]) {
      // At rest, a moderate lean, and the 1.02 rad lean limit on both axes.
      for (const v of [[0, 0, 0], [8, 2, -5], [0, 0, -40], [40, -6, 0], [-30, 5, 30]]) {
        fairy.position.set(3, 7, -2);
        fairy.velocity.set(...v);
        fairy.facingYaw = yaw;
        fairy.syncMesh();
        fairy.mesh.updateMatrixWorld(true);
        const spheres = getFairyVisualSpheres(fairy).map((s) => ({ ...s }));
        const center = getFairyVisualCenter(fairy, new THREE.Vector3());
        for (const p of local) {
          world.copy(p).applyMatrix4(fairy.mesh.matrixWorld);
          let best = Infinity;
          for (const s of spheres) best = Math.min(best, Math.hypot(world.x - s.x, world.y - s.y, world.z - s.z) - s.r);
          worst = Math.max(worst, best);
          worstBounds = Math.max(worstBounds, world.distanceTo(center) - fairy.getCloudCaptureRadius());
        }
      }
    }
    expect(worst).toBeLessThanOrEqual(0.02);
    // ... and so does the one sphere the cloud catches it by.
    expect(worstBounds).toBeLessThanOrEqual(0.02);
    expect(fairy.getCloudCaptureRadius()).toBe(FAIRY_VISUAL_BOUNDS.r);
  });

  it('pushes the drawn fairy out of every balloon and stops it flying further in', () => {
    const orbs = [
      { x: 0, y: 8, z: 0, rh: 1.6, rv: 1.9 },
      { x: 1.4, y: 6.9, z: 0.4, rh: 1.2, rv: 1.4 },
      { x: -1.1, y: 7.2, z: -1.2, rh: 1.3, rv: 1.5 },
      { x: 0.3, y: 9.4, z: 1.1, rh: 1.1, rv: 1.3 },
    ];
    const crown = describeCrown(orbs, 0, 0);
    const fairy = makeFairy();
    // The fairy's skirt sunk into each balloon from the side, from below and from above.
    const starts = [];
    for (const o of orbs) {
      for (const [dx, dy, dz] of [[1, 0, 0], [-0.6, 0, 0.8], [0, -1, 0], [0.3, 1, 0]]) {
        const len = Math.hypot(dx, dy, dz);
        starts.push([o.x + (dx / len) * o.rh * 0.9, o.y + (dy / len) * o.rv * 0.9 - 0.26, o.z + (dz / len) * o.rh * 0.9]);
      }
    }
    for (const [x, y, z] of starts) {
      fairy.position.set(x, y, z);
      fairy.velocity.set(-x * 3, 0, -z * 3);
      fairy.facingYaw = Math.atan2(x, z);
      expect(keepClearOfCrown(fairy, crown)).toBe(true);
      let deepest = 0;
      for (const s of getFairyVisualSpheres(fairy)) {
        for (const o of orbs) {
          const k = o.rh / o.rv;
          const d = o.rh + s.r - Math.hypot(s.x - o.x, (s.y - o.y) * k, s.z - o.z);
          deepest = Math.max(deepest, d);
        }
      }
      expect(deepest).toBeLessThanOrEqual(1e-6);
    }
    // Head-on into the side of the crown: the push takes the speed into the balloon away.
    fairy.position.set(1.5, 8, 0);
    fairy.velocity.set(-9, 0, 0);
    fairy.facingYaw = -Math.PI / 2;
    expect(keepClearOfCrown(fairy, crown)).toBe(true);
    expect(fairy.velocity.x).toBeGreaterThan(-1);
    // A fairy well clear of the crown is left alone.
    fairy.position.set(9, 8, 0);
    fairy.velocity.set(-5, 0, 0);
    expect(keepClearOfCrown(fairy, crown)).toBe(false);
    expect(fairy.position.x).toBe(9);
  });

  it('keeps the wings and body out of a real glass tree crown when a fairy flies into it', () => {
    const greenhouse = seededGreenhouse(7919);
    const physics = new Physics();
    const fairy = makeFairy();
    const local = meshLocalVertices(fairy.mesh, 13);
    const p = new THREE.Vector3();
    let worst = 0;
    const trees = greenhouse._glassTrees.slice(0, 3);
    expect(trees.length).toBeGreaterThan(0);
    for (const tree of trees) {
      // The balloons exactly as drawn (Greenhouse._writeCrownInstanceMatrix), at their largest breath.
      const orbs = tree.crownPieces.map((piece) => {
        const e = piece.baseMatrix.elements;
        const s = piece.size * 1.04;
        return {
          c: new THREE.Vector3(e[12], e[13], e[14]),
          r: new THREE.Vector3(Math.hypot(e[0], e[1], e[2]) * s, Math.hypot(e[4], e[5], e[6]) * s, Math.hypot(e[8], e[9], e[10]) * s),
        };
      });
      const bottom = Math.min(...orbs.map((o) => o.c.y - o.r.y));
      const top = Math.max(...orbs.map((o) => o.c.y + o.r.y));
      const at = tree.group.position;
      for (let angle = 0; angle < 360; angle += 45) {
        const dir = new THREE.Vector3(Math.cos((angle * Math.PI) / 180), 0, Math.sin((angle * Math.PI) / 180));
        for (let h = bottom - 2; h <= top; h += (top - bottom + 2) / 4) {
          fairy.knockbackTimer = 0;
          fairy.position.set(at.x + dir.x * 10, h, at.z + dir.z * 10);
          fairy.previousPosition = fairy.position.clone();
          fairy.facingYaw = Math.atan2(-dir.x, -dir.z);
          for (let step = 0; step < 90; step++) {
            fairy.velocity.set(-dir.x * 12, 0, -dir.z * 12);
            fairy.previousPosition.copy(fairy.position);
            fairy.position.addScaledVector(fairy.velocity, 1 / 60);
            physics.handleStaticCollisions([fairy], greenhouse);
            fairy.syncMesh();
            fairy.mesh.updateMatrixWorld(true);
            const near = orbs.filter((o) => o.c.distanceTo(fairy.position) < Math.max(o.r.x, o.r.y, o.r.z) + 2.2);
            if (!near.length) continue;
            for (const v of local) {
              p.copy(v).applyMatrix4(fairy.mesh.matrixWorld);
              for (const o of near) {
                const k = Math.hypot((p.x - o.c.x) / o.r.x, (p.y - o.c.y) / o.r.y, (p.z - o.c.z) / o.r.z);
                if (k < 1) worst = Math.max(worst, (1 - k) * Math.min(o.r.x, o.r.y, o.r.z));
              }
            }
          }
        }
      }
    }
    expect(worst).toBeLessThanOrEqual(0.02);
  }, 60000);

  it('pushes the drawn fairy out of a solid cylinder the shortest way', () => {
    const solid = { x: 0, z: 0, r: 2.26, y0: 15, y1: 16 };
    const fairy = makeFairy();
    // Climbing under it: the head goes into the underside, so the fairy is pushed down.
    fairy.position.set(0.3, 13.6, 0.2);
    fairy.velocity.set(0, 6, 0);
    expect(keepClearOfCylinder(fairy, solid)).toBe(true);
    expect(fairy.position.y).toBeLessThan(13.6);
    expect(fairy.velocity.y).toBeLessThanOrEqual(1e-9);
    // Into its rim from the side: pushed out sideways.
    fairy.position.set(2.9, 14.8, 0);
    fairy.velocity.set(-8, 0, 0);
    fairy.facingYaw = -Math.PI / 2;
    expect(keepClearOfCylinder(fairy, solid)).toBe(true);
    expect(fairy.position.x).toBeGreaterThan(2.9);
    expect(fairy.velocity.x).toBeGreaterThan(-1);
    for (const s of getFairyVisualSpheres(fairy)) {
      const radial = Math.max(0, Math.hypot(s.x, s.z) - solid.r);
      const vertical = Math.max(0, solid.y0 - s.y, s.y - solid.y1);
      expect(Math.hypot(radial, vertical)).toBeGreaterThanOrEqual(s.r - 1e-6);
    }
    // With the side blocked (a wall right behind): straight down only, under a ceiling solid.
    fairy.position.set(2.9, 14.8, 0);
    fairy.velocity.set(-8, 3, 0);
    expect(keepClearOfCylinder(fairy, solid, -1)).toBe(true);
    expect(fairy.position.x).toBe(2.9);
    expect(fairy.position.y).toBeLessThan(14.8);
    expect(fairy.velocity.y).toBe(0);
    expect(keepClearOfCylinder(fairy, solid)).toBe(false);
    // Far away: untouched.
    fairy.position.set(8, 15, 0);
    expect(keepClearOfCylinder(fairy, solid)).toBe(false);
  });

  it('describes a fan by solids that hold the whole drawn fan', () => {
    const wind = new WindSystem(new THREE.Group());
    const p = new THREE.Vector3();
    for (const [y, directionY] of [[0, 1], [16, -1]]) {
      const fan = wind._createFan(4, y, -3, directionY, 1);
      fan.mesh.updateMatrixWorld(true);
      let worst = 0;
      let count = 0;
      fan.mesh.traverse((node) => {
        if (!node.isMesh || !node.visible) return;
        // The core glow and the wind ribbons are see-through light, not the fan.
        if ([node.material].flat().every((m) => m.transparent)) return;
        const pos = node.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          p.fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld);
          count++;
          let outside = Infinity;
          for (const s of fan.solids) {
            const radial = Math.max(0, Math.hypot(p.x - s.x, p.z - s.z) - s.r);
            const vertical = Math.max(0, s.y0 - p.y, p.y - s.y1);
            outside = Math.min(outside, Math.hypot(radial, vertical));
          }
          worst = Math.max(worst, outside);
        }
      });
      expect(count).toBeGreaterThan(1000);
      expect(worst).toBeLessThanOrEqual(0.01);
    }
  });

  it('keeps the head and wings out of the fans: climbing under, diving onto and flying past them', () => {
    const greenhouse = seededGreenhouse(15838);
    const physics = new Physics();
    const fairy = makeFairy();
    const local = meshLocalVertices(fairy.mesh, 13);
    const p = new THREE.Vector3();
    const floorFan = greenhouse.wind.fans.find((f) => f.isFloor);
    const ceilingFan = greenhouse.wind.fans.find((f) => !f.isFloor);
    expect(floorFan && ceilingFan).toBeTruthy();
    let worst = 0;
    const measure = (fan) => () => {
      for (const v of local) {
        p.copy(v).applyMatrix4(fairy.mesh.matrixWorld);
        for (const s of fan.solids) worst = Math.max(worst, depthInCylinder(p, s));
      }
    };
    for (const fan of [floorFan, ceilingFan]) {
      const c = fan.position;
      const up = fan.isFloor ? 1 : -1;
      for (let a = 0; a < 360; a += 90) {
        const dir = new THREE.Vector3(Math.cos((a * Math.PI) / 180), 0, Math.sin((a * Math.PI) / 180));
        // Straight at the face of the fan (onto a floor fan, up under a ceiling fan).
        for (const off of [0, 1.2, 2.4]) {
          for (const vy of [5, 12]) {
            const from = new THREE.Vector3(c.x + dir.x * off, c.y + up * 5, c.z + dir.z * off);
            fly(physics, greenhouse, fairy, from, new THREE.Vector3(-dir.x, -up * vy, -dir.z), 70, measure(fan));
          }
        }
        // Past it, level with and just off its face, and diving onto it with a hard lean.
        for (const dh of [0.5, 1.2, 1.8]) {
          const from = new THREE.Vector3(c.x + dir.x * 8, Math.max(0.8, c.y + up * dh), c.z + dir.z * 8);
          fly(physics, greenhouse, fairy, from, new THREE.Vector3(-dir.x * 12, 0, -dir.z * 12), 70, measure(fan));
        }
        const from = new THREE.Vector3(c.x + dir.x * 6, c.y + up * 4, c.z + dir.z * 6);
        fly(physics, greenhouse, fairy, from, new THREE.Vector3(-dir.x * 30, -up * 16, -dir.z * 30), 40, measure(fan));
      }
    }
    expect(worst).toBeLessThanOrEqual(0.02);
  }, 60000);

  it('lets the cloud catch a fairy when its drawn body touches the drawn cloud', () => {
    const cloud = new CloudMonster({ add() {}, remove() {} });
    cloud.position.set(0, 10, 0);
    cloud._previousPosition.copy(cloud.position);
    cloud.velocity.set(0, 0, 0);
    cloud.setRuntimeTuning({ cloudCaptureDiameter: 3.2, cloudAggression: 0.68, cloudSpeedPercent: 37 }); // round 3
    const fairy = makeFairy();
    fairy.gameState = 'active';
    fairy.isInvulnerable = false;
    fairy.velocity.set(0, 0, 0);
    const at = (x, y, z) => {
      fairy.position.set(x, y, z);
      fairy.previousPosition = fairy.position.clone();
      fairy.syncMesh();
    };
    const centre = new THREE.Vector3();

    // The pass from the video: under the cloud's belly with the head in the right puff. The
    // drawn centre is what the pull and the warnings measure from.
    at(2.36, 8.73, 0);
    expect(fairy.getCloudCapturePoint(centre).y).toBeCloseTo(8.73 + 0.28 + FAIRY_VISUAL_BOUNDS.y, 5);
    expect(cloud.touchesEntity(fairy)).toBe(true);
    // Clearly under it: free. The round zone used to take a fairy here, 0.8 m below the cloud.
    at(2.36, 7, 0);
    expect(cloud.touchesEntity(fairy)).toBe(false);
    // Beside the head: the side puff reaches 3.38 m out, the skirt is half in it. The round zone
    // (2.56 m from the centre) let this one through.
    at(3.6, 9.8, 0);
    expect(cloud.touchesEntity(fairy)).toBe(true);
    // Above it: caught once the skirt reaches the top puff (12.45 m), not before.
    at(0, 13.1, 0);
    expect(cloud.touchesEntity(fairy)).toBe(false);
    at(0, 12.7, 0);
    expect(cloud.touchesEntity(fairy)).toBe(true);
  });
});
