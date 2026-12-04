import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { registerModelTemplate } from '../src/assets/ModelLibrary.js';
import {
  createFairyMesh,
  createUnmergedLoadedFairyMesh,
  recolorFairyMesh,
  patchMergedFairyShaderForTest,
} from '../src/utils/ProceduralModels.js';
import { Fairy } from '../src/entities/Fairy.js';

// Draw calls per loaded fairy: one opaque and one transparent mesh, single pass each.
const FAIRY_DRAW_CALL_BUDGET = 2;
const CYAN = 0x00ffff;
const ORANGE = 0xff6600;

beforeAll(async () => {
  const file = readFileSync(new URL('../public/models/fairy.glb', import.meta.url));
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const gltf = await new GLTFLoader().parseAsync(buffer, '');
  registerModelTemplate('fairy', gltf.scene);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderedMeshes(root) {
  const meshes = [];
  root.traverseVisible((node) => {
    if (node.isMesh) meshes.push(node);
  });
  return meshes;
}

function triangleCount(meshes) {
  return meshes.reduce((sum, mesh) => {
    const geometry = mesh.geometry;
    return sum + (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
  }, 0);
}

function expectedParams(material) {
  const basic = material.isMeshBasicMaterial === true;
  const intensity = basic ? 0 : material.emissiveIntensity;
  let flags = 0;
  if (basic) flags |= 1;
  else if (material.flatShading) flags |= 2;
  if (material.side === THREE.FrontSide) flags |= 4;
  return [
    material.color.r, material.color.g, material.color.b, material.opacity,
    basic ? 0 : material.emissive.r * intensity,
    basic ? 0 : material.emissive.g * intensity,
    basic ? 0 : material.emissive.b * intensity,
    basic ? 0 : material.roughness,
    basic ? 0 : material.metalness,
    flags,
  ];
}

function expectClose(actual, expected, label) {
  expect(actual.length, label).toBe(expected.length);
  actual.forEach((value, i) => {
    expect(Math.abs(value - expected[i]), `${label} [${i}] ${value} vs ${expected[i]}`).toBeLessThan(1e-6);
  });
}

function makePair(history) {
  const [first, ...rest] = history;
  const merged = createFairyMesh(first);
  const reference = createUnmergedLoadedFairyMesh(first);
  for (const color of rest) {
    recolorFairyMesh(merged, color);
    recolorFairyMesh(reference, color);
  }
  return { merged, reference, runtime: merged.userData.fairyMergedRuntime };
}

const POSE = {
  id: 7,
  teamId: 1,
  isInvulnerable: true,
  chargeLevel: 0.6,
  _fireVisual: 0.4,
  _wingTime: 2.1,
  position: [0.9, 0.9, -3.6],
  velocity: [-2, 0.6, 1],
  facingYaw: 2.4,
};

function poseMesh(mesh, pose = POSE) {
  vi.spyOn(performance, 'now').mockReturnValue(4321.5);
  const fairy = new Fairy(CYAN);
  fairy.mesh = mesh;
  fairy.id = pose.id;
  fairy.teamId = pose.teamId;
  fairy.isInvulnerable = pose.isInvulnerable;
  fairy.chargeLevel = pose.chargeLevel;
  fairy._fireVisual = pose._fireVisual;
  fairy._wingTime = pose._wingTime;
  fairy.position.set(...pose.position);
  fairy.velocity.set(...pose.velocity);
  fairy.facingYaw = pose.facingYaw;
  fairy._animateWings(0);
  fairy._updateVisuals();
  fairy.syncMesh();
  mesh.updateMatrixWorld(true);
  vi.restoreAllMocks();
}

function makeCamera() {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0.3, 2.3, -8.8);
  camera.lookAt(0, 1.5, -3);
  camera.updateMatrixWorld(true);
  return camera;
}

function runBeforeRender(runtime, camera) {
  runtime.opaqueMesh.onBeforeRender(null, null, camera);
  runtime.transparentMesh.onBeforeRender(null, null, camera);
}

function referenceMeshes(reference) {
  const meshes = [];
  reference.traverse((node) => {
    if (node.isMesh) meshes.push(node);
  });
  return meshes;
}

describe('merged loaded fairy', () => {
  it('draws a fairy within the draw call budget without dropping geometry', () => {
    const { merged, reference } = makePair([CYAN]);
    const meshes = renderedMeshes(merged);

    expect(meshes.length).toBe(FAIRY_DRAW_CALL_BUDGET);
    for (const mesh of meshes) {
      // A transparent double-sided material without forceSinglePass costs two draws.
      expect(mesh.material.forceSinglePass).toBe(true);
      expect(mesh.castShadow).toBe(false);
    }
    expect(meshes.filter((mesh) => mesh.material.transparent).length).toBe(1);
    expect(triangleCount(meshes)).toBe(triangleCount(renderedMeshes(reference)));
    expect(renderedMeshes(reference).length).toBeGreaterThan(40);
  });

  it('shares static geometry between fairies of the same colour', () => {
    const a = createFairyMesh(ORANGE).userData.fairyMergedRuntime;
    const b = createFairyMesh(ORANGE).userData.fairyMergedRuntime;
    const c = createFairyMesh(CYAN).userData.fairyMergedRuntime;

    expect(a.opaqueMesh.geometry).toBe(b.opaqueMesh.geometry);
    expect(a.transparentMesh.geometry.attributes.fairyColor).toBe(b.transparentMesh.geometry.attributes.fairyColor);
    expect(a.opaqueMesh.geometry).not.toBe(c.opaqueMesh.geometry);
    // Animated parts stay per fairy.
    expect(a.opaqueMesh.material).not.toBe(b.opaqueMesh.material);
    expect(a.transparentMesh.geometry.index).not.toBe(b.transparentMesh.geometry.index);
  });

  it('keeps the runtime handles the fairy animates', () => {
    const { merged, reference } = makePair([ORANGE]);
    const data = merged.userData;

    expect(data.wings).toHaveLength(2);
    expect(data.wings.map((wing) => wing.userData.baseRotZ)).toEqual(reference.userData.wings.map((wing) => wing.userData.baseRotZ));
    expect(data.wings.map((wing) => wing.userData.baseRotX)).toEqual(reference.userData.wings.map((wing) => wing.userData.baseRotX));
    expect(data.bodyMat).toBeTruthy();
    expect(data.wingMat).toBeTruthy();
    expect(data.wingMaterials.length).toBe(2);
    for (const key of ['star', 'glow', 'halo', 'backAura', 'launcher', 'launcherBarrel']) {
      expect(data[key], key).toBeTruthy();
      expect(data[key].name).toBe(reference.userData[key].name);
    }
    for (const key of ['groundOffsetY', 'ceilingClearanceY', 'domeCollisionRadius']) {
      expect(data[key]).toBe(reference.userData[key]);
    }

    poseMesh(merged);
    poseMesh(reference);
    const a = data.launcherBarrel.getWorldPosition(new THREE.Vector3());
    const b = reference.userData.launcherBarrel.getWorldPosition(new THREE.Vector3());
    expect(a.distanceTo(b)).toBeLessThan(1e-9);
    const da = data.launcherBarrel.getWorldDirection(new THREE.Vector3());
    const db = reference.userData.launcherBarrel.getWorldDirection(new THREE.Vector3());
    expect(da.distanceTo(db)).toBeLessThan(1e-9);
  });

  const histories = [
    [CYAN],
    [ORANGE],
    [ORANGE, CYAN],
    [CYAN, ORANGE],
    [CYAN, ORANGE, CYAN],
    [CYAN, CYAN],
  ];

  for (const history of histories) {
    const label = history.map((color) => color.toString(16)).join(' -> ');

    it(`reproduces every part's material and pose of the unmerged fairy (${label})`, () => {
      const { merged, reference, runtime } = makePair(history);
      poseMesh(merged);
      poseMesh(reference);
      runBeforeRender(runtime, makeCamera());

      const layout = runtime.layout;
      const parts = referenceMeshes(reference);
      expect(parts.length).toBe(layout.parts.length);
      const world = new THREE.Vector3();
      const expected = new THREE.Vector3();
      const slotKeys = {
        opaque: ['torso', 'star'],
        transparent: ['glow', 'halo', 'backAura', 'wingMembrane', 'wingAccent'],
      };

      parts.forEach((part, i) => {
        const info = layout.parts[i];
        expect(part.name).toBe(info.name);
        const mesh = info.kind === 'opaque' ? runtime.opaqueMesh : runtime.transparentMesh;
        const pass = runtime[info.kind];
        const geometry = mesh.geometry;
        const want = expectedParams(part.material);
        expect(part.material.transparent, part.name).toBe(info.kind === 'transparent');

        if (info.slot) {
          const slot = slotKeys[info.kind].indexOf(info.slot);
          const color = pass.slotColor[slot];
          const emissive = pass.slotEmissive[slot];
          const params = pass.slotParams[slot];
          expectClose([color.x, color.y, color.z, color.w, emissive.x, emissive.y, emissive.z, emissive.w, params.x, params.y], want, part.name);
        } else {
          const color = geometry.attributes.fairyColor;
          const emissive = geometry.attributes.fairyEmissive;
          const params = geometry.attributes.fairyParams;
          for (const v of [info.vertexStart, info.vertexStart + info.vertexCount - 1]) {
            const got = [
              color.getX(v), color.getY(v), color.getZ(v), color.getW(v),
              emissive.getX(v), emissive.getY(v), emissive.getZ(v), emissive.getW(v),
              params.getX(v), params.getY(v),
            ];
            expectClose(got, want.map((value) => Math.fround(value)), part.name);
          }
        }

        const position = part.geometry.attributes.position;
        for (let k = 0; k < info.vertexCount; k += 7) {
          const v = info.vertexStart + k;
          world.fromBufferAttribute(geometry.attributes.position, v);
          const space = geometry.attributes.fairyIds.getY(v);
          if (space > 0) world.applyMatrix4(pass.spaceMatrices[space - 1]);
          world.applyMatrix4(mesh.matrixWorld);
          expected.fromBufferAttribute(position, k).applyMatrix4(part.matrixWorld);
          expect(world.distanceTo(expected), `${part.name} vertex ${k}`).toBeLessThan(1e-5);
        }
      });
    });
  }

  it('draws transparent parts in the order three.js sorts the separate meshes', () => {
    const { merged, reference, runtime } = makePair([ORANGE]);
    poseMesh(merged);
    poseMesh(reference);
    const camera = makeCamera();
    runBeforeRender(runtime, camera);

    const projScreen = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const parts = referenceMeshes(reference);
    const transparentInfos = runtime.layout.parts.filter((info) => info.kind === 'transparent');
    const expectedOrder = parts
      .map((part, i) => ({ part, info: runtime.layout.parts[i] }))
      .filter(({ info }) => info.kind === 'transparent')
      .map(({ part, info }) => {
        const z = new THREE.Vector4()
          .copy(part.geometry.boundingSphere.center)
          .setW(1)
          .applyMatrix4(part.matrixWorld)
          .applyMatrix4(projScreen).z;
        return { id: part.id, z, partNumber: transparentInfos.indexOf(info) };
      })
      .sort((a, b) => (a.z !== b.z ? b.z - a.z : a.id - b.id))
      .map((entry) => entry.partNumber);

    const index = runtime.transparentMesh.geometry.index.array;
    const drawnOrder = [];
    for (let i = 0; i < index.length; i += 3) {
      const vertex = index[i];
      const partNumber = transparentInfos.findIndex((info) => vertex >= info.vertexStart && vertex < info.vertexStart + info.vertexCount);
      if (drawnOrder[drawnOrder.length - 1] !== partNumber) drawnOrder.push(partNumber);
    }
    expect(drawnOrder).toEqual(expectedOrder);

    // An unchanged order is not uploaded again.
    const indexAttribute = runtime.transparentMesh.geometry.index;
    const version = indexAttribute.version;
    expect(version).toBeGreaterThan(0);
    runBeforeRender(runtime, camera);
    expect(indexAttribute.version).toBe(version);
  });

  it('follows _updateVisuals changes on the animated stand-ins', () => {
    const { merged, runtime } = makePair([CYAN]);
    poseMesh(merged, { ...POSE, isInvulnerable: false, chargeLevel: 0, _fireVisual: 0 });
    runBeforeRender(runtime, makeCamera());
    const starBefore = runtime.opaque.slotEmissive[1].clone();
    const glowBefore = runtime.transparent.slotColor[0].w;

    poseMesh(merged, { ...POSE, isInvulnerable: true, chargeLevel: 1, _fireVisual: 1 });
    runBeforeRender(runtime, makeCamera());
    expect(runtime.opaque.slotEmissive[1].equals(starBefore)).toBe(false);
    expect(runtime.transparent.slotColor[0].w).not.toBe(glowBefore);
    expect(runtime.transparent.slotColor[0].w).toBeCloseTo(merged.userData.glow.material.opacity, 6);
  });

  it('patches every hook of the standard shader', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    patchMergedFairyShaderForTest(shader, { fairySpaceMatrix: { value: [] } });

    expect(errors).not.toHaveBeenCalled();
    expect(shader.uniforms.fairySpaceMatrix).toBeTruthy();
    expect(shader.vertexShader).toContain('fairySpaceMatrix[ fairySpace - 1 ]');
    expect(shader.vertexShader).not.toContain('#include <begin_vertex>');
    expect(shader.vertexShader).not.toContain('#include <beginnormal_vertex>');
    expect(shader.fragmentShader).toContain('vec4 diffuseColor = vFairyColor;');
    expect(shader.fragmentShader).not.toContain('#include <normal_fragment_begin>');
    expect(shader.fragmentShader).not.toContain('#include <roughnessmap_fragment>');
    expect(shader.fragmentShader).not.toContain('#include <metalnessmap_fragment>');
  });
});
