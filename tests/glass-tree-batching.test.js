import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { Greenhouse } from '../src/arena/Greenhouse.js';
import { FADE_START_GAP, getNearCameraFade, getOrbGap } from '../src/systems/NearCameraFade.js';

const CROWN_ORBS_PER_TREE = 20;

function buildGreenhouse(config) {
  const scene = new THREE.Group();
  const greenhouse = new Greenhouse(scene, config);
  greenhouse.create();
  return greenhouse;
}

function getTreeGroups(greenhouse) {
  return greenhouse.group.children.filter((child) => child.userData?.groundDecor === 'glass-tree');
}

function getCrowns(greenhouse) {
  return greenhouse.group.children.filter((child) => child.name === 'glass-tree-crowns');
}

function countMeshes(root) {
  let count = 0;
  root.traverse((node) => { if (node.isMesh) count++; });
  return count;
}

// Runs a material's onBeforeCompile against the stock standard shader, like the renderer does.
function compilePatched(material) {
  const source = THREE.ShaderLib.standard;
  const shader = {
    uniforms: THREE.UniformsUtils.clone(source.uniforms),
    vertexShader: source.vertexShader,
    fragmentShader: source.fragmentShader,
  };
  material.onBeforeCompile(shader);
  return shader;
}

describe('Glass tree batching', () => {
  it('draws every crown orb of every tree through one shared InstancedMesh', () => {
    const greenhouse = buildGreenhouse();
    const trees = greenhouse._glassTrees;
    const crowns = getCrowns(greenhouse);

    expect(trees.length).toBeGreaterThan(0);
    expect(crowns).toHaveLength(1);
    const [crownMesh] = crowns;
    expect(crownMesh.isInstancedMesh).toBe(true);
    expect(crownMesh.count).toBe(trees.length * CROWN_ORBS_PER_TREE);
    expect(crownMesh.instanceColor).toBeTruthy();
    expect(crownMesh.geometry.getAttribute('instanceEmissiveScale').count).toBe(crownMesh.count);
    expect(crownMesh.userData?.isObstacle).toBeFalsy();

    const indices = trees.flatMap((tree) => tree.crownPieces.map((piece) => piece.instanceIndex));
    expect(new Set(indices).size).toBe(crownMesh.count);
    expect(Math.min(...indices)).toBe(0);
    expect(Math.max(...indices)).toBe(crownMesh.count - 1);
  });

  it('keeps each tree to trunk shell, core, four separately sorted rings and six bubble bands', () => {
    const greenhouse = buildGreenhouse();

    for (const tree of greenhouse._glassTrees) {
      expect(countMeshes(tree.group)).toBe(12);
      const names = tree.group.children.map((child) => child.name);
      expect(names).toEqual([
        'glass-tree-trunk-shell',
        'glass-tree-trunk-core',
        'glass-tree-ring',
        'glass-tree-ring',
        'glass-tree-ring',
        'glass-tree-ring',
        'glass-tree-bubbles-0',
        'glass-tree-bubbles-1',
        'glass-tree-bubbles-2',
        'glass-tree-bubbles-3',
        'glass-tree-bubbles-4',
        'glass-tree-bubbles-5',
      ]);
      expect(tree.bubbles).toHaveLength(tree.group.userData.bubbleCount);

      // Rings stay individual transparent meshes: each keeps its own depth-sorted slot.
      const rings = tree.group.children.filter((child) => child.name === 'glass-tree-ring');
      expect(rings.every((ring) => !ring.isInstancedMesh && ring.material.transparent)).toBe(true);
      expect(new Set(rings.map((ring) => ring.material)).size).toBe(1);
      const ringHeights = rings.map((ring) => ring.position.y);
      expect([...ringHeights].sort((a, b) => a - b)).toEqual(ringHeights);

      // The bubble bands share one material, can each hold every bubble, and sort between the
      // transparent neighbours on the trunk axis: the rings and the trunk core centre.
      const core = tree.group.getObjectByName('glass-tree-trunk-core');
      const limits = [-Infinity, ringHeights[0], ringHeights[1], core.position.y, ringHeights[2], ringHeights[3], Infinity];
      expect(tree.bubbleBandLimits).toEqual(limits.slice(1, -1));
      expect(tree.bubbleBands).toHaveLength(6);
      tree.bubbleBands.forEach((band, bandIndex) => {
        const { mesh } = band;
        expect(mesh.isInstancedMesh).toBe(true);
        expect(mesh.material).toBe(tree.bubbleMaterial);
        expect(mesh.instanceMatrix.count).toBe(tree.bubbles.length);
        expect(band.lo).toBe(limits[bandIndex]);
        expect(band.hi).toBe(limits[bandIndex + 1]);
        expect(mesh.boundingSphere).toBeInstanceOf(THREE.Sphere);
      });
      expect(new Set(tree.bubbleBands.map(({ mesh }) => mesh.geometry)).size).toBe(6);

      // Before the first update every bubble rests at the bottom (like the former meshes), just
      // above ring 0.
      expect(tree.bubbleBands.map(({ mesh }) => mesh.count)).toEqual([0, tree.bubbles.length, 0, 0, 0, 0]);
      expect(tree.bubbleBands.map(({ mesh }) => mesh.visible)).toEqual([false, true, false, false, false, false]);
    }
  });

  it('draws each bubble in the same order against its rings and trunk core as a mesh of its own', () => {
    const greenhouse = buildGreenhouse();
    const scene = new THREE.Scene();
    scene.add(greenhouse.group);
    scene.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 200);
    const projScreen = new THREE.Matrix4();
    const ndcZ = (point) => point.clone().applyMatrix4(projScreen).z;
    const views = [
      { pos: [28, 9, 0], at: [0, 4, 0] },
      { pos: [-14, 2, 9], at: [0, 6, 0] },
      { pos: [5, 22, -18], at: [0, 3, 0] },
      { pos: [-20, 7.5, -20], at: [0, 7.5, 0] },
    ];
    const matrix = new THREE.Matrix4();
    const bubbleWorld = new THREE.Vector3();
    let checked = 0;

    for (const [viewIndex, view] of views.entries()) {
      camera.position.set(...view.pos);
      camera.lookAt(...view.at);
      camera.updateMatrixWorld(true);
      projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      // the renderer reports the camera through a drawn band
      greenhouse._glassTrees[0].bubbleBands[1].mesh.onBeforeRender(null, scene, camera);
      greenhouse._time = 3.1 + viewIndex * 4.7;
      greenhouse.update(0);
      expect(greenhouse._bubbleViewCamera).toBe(camera);

      const forward = camera.getWorldDirection(new THREE.Vector3());
      for (const tree of greenhouse._glassTrees) {
        // trees behind the camera are culled anyway
        const treeDepth = forward.dot(tree.group.position.clone().sub(camera.position));
        if (treeDepth < 4) continue;
        // the other transparent tree parts on the trunk axis, as the renderer sorts them
        const neighbours = tree.group.children
          .filter((child) => child.name === 'glass-tree-ring' || child.name === 'glass-tree-trunk-core')
          .map((child) => ndcZ(new THREE.Vector3().setFromMatrixPosition(child.matrixWorld)));
        tree.bubbleBands.forEach(({ mesh }) => {
          const bandZ = ndcZ(mesh.boundingSphere.center.clone().applyMatrix4(mesh.matrixWorld));
          let previousZ = Infinity;
          for (let slot = 0; slot < mesh.count; slot++) {
            mesh.getMatrixAt(slot, matrix);
            // the culling sphere holds every bubble the band draws
            const local = new THREE.Vector3().setFromMatrixPosition(matrix);
            const bubbleRadius = new THREE.Vector3().setFromMatrixScale(matrix).x;
            expect(local.distanceTo(mesh.boundingSphere.center) + bubbleRadius).toBeLessThanOrEqual(mesh.boundingSphere.radius + 1e-5);
            bubbleWorld.copy(local).applyMatrix4(mesh.matrixWorld);
            const bubbleZ = ndcZ(bubbleWorld);
            for (const neighbourZ of neighbours) {
              expect(bubbleZ > neighbourZ).toBe(bandZ > neighbourZ);
            }
            // inside a band the bubbles are drawn far to near
            expect(bubbleZ).toBeLessThanOrEqual(previousZ + 1e-9);
            previousZ = bubbleZ;
            checked++;
          }
        });
      }
    }
    expect(checked).toBeGreaterThan(60);
  });

  it('records the camera from the first band drawn after each update only', () => {
    const greenhouse = buildGreenhouse();
    const main = new THREE.PerspectiveCamera();
    const preview = new THREE.PerspectiveCamera();
    const [first, second] = greenhouse._glassTrees;
    first.bubbleBands[1].mesh.onBeforeRender(null, null, main);
    second.bubbleBands[1].mesh.onBeforeRender(null, null, preview);
    expect(greenhouse._bubbleViewCamera).toBe(main);
    greenhouse.update(0.016);
    second.bubbleBands[1].mesh.onBeforeRender(null, null, preview);
    expect(greenhouse._bubbleViewCamera).toBe(preview);
  });

  it('places crown instances exactly where the former per-orb meshes were', () => {
    const greenhouse = buildGreenhouse();
    greenhouse._time = 3.7;
    greenhouse.update(0);

    const crownMesh = getCrowns(greenhouse)[0];
    const actual = new THREE.Matrix4();
    const expected = new THREE.Matrix4();
    const orbMatrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const emissive = crownMesh.geometry.getAttribute('instanceEmissiveScale');
    for (const tree of greenhouse._glassTrees) {
      tree.group.updateMatrix();
      for (const piece of tree.crownPieces) {
        // former orb: SphereGeometry(size) at piece.position with uniform pulse scale, child of the tree
        const scale = 1 + Math.sin(greenhouse._time * (piece.pulse * 0.7) + piece.phase) * 0.04;
        orbMatrix.compose(piece.position, new THREE.Quaternion(), new THREE.Vector3(scale, scale, scale));
        expected.multiplyMatrices(tree.group.matrix, orbMatrix).multiply(new THREE.Matrix4().makeScale(piece.size, piece.size, piece.size));
        crownMesh.getMatrixAt(piece.instanceIndex, actual);
        for (let i = 0; i < 16; i++) {
          expect(actual.elements[i]).toBeCloseTo(expected.elements[i], 4);
        }
        crownMesh.getColorAt(piece.instanceIndex, color);
        expect(color.getHex()).toBe(piece.tint.getHex());
        const pulse = 0.9 + Math.sin(greenhouse._time * piece.pulse + piece.phase) * 0.1;
        expect(emissive.getX(piece.instanceIndex)).toBeCloseTo(0.71 * pulse, 5);
      }
    }
  });

  it('thins out a crown balloon the camera comes right up to, and only that one', () => {
    const greenhouse = buildGreenhouse();
    const crownMesh = getCrowns(greenhouse)[0];
    const fade = crownMesh.geometry.getAttribute('instanceFade');
    expect(fade.count).toBe(crownMesh.count);
    greenhouse.update(0.016);
    expect(Array.from(fade.array).every((value) => value === 1)).toBe(true); // no camera yet

    const pieces = greenhouse._glassTrees.flatMap((tree) => tree.crownPieces);
    const piece = pieces[0];
    const camera = new THREE.PerspectiveCamera();
    greenhouse._bubbleViewCamera = camera;
    // Inside the balloon: not drawn.
    camera.position.set(piece.orb.x, piece.orb.y, piece.orb.z);
    greenhouse.update(0.016);
    expect(fade.getX(piece.instanceIndex)).toBe(0);
    // Each balloon by its own gap to the camera; those a few metres away stay whole.
    camera.position.set(piece.orb.x, piece.orb.y + piece.orb.rv + 0.6, piece.orb.z);
    greenhouse.update(0.016);
    for (const other of pieces) {
      const gap = getOrbGap(other.orb, camera.position);
      expect(fade.getX(other.instanceIndex)).toBeCloseTo(getNearCameraFade(gap), 5);
      if (gap > FADE_START_GAP) expect(fade.getX(other.instanceIndex)).toBe(1);
    }
    expect(fade.getX(piece.instanceIndex)).toBeGreaterThan(0);
    expect(fade.getX(piece.instanceIndex)).toBeLessThan(1);
    // Gone again: every balloon whole.
    camera.position.set(0, 400, 0);
    greenhouse.update(0.016);
    expect(Array.from(fade.array).every((value) => value === 1)).toBe(true);
  });

  it('animates the bubbles with the former per-bubble motion and opacity (no camera yet: band by height)', () => {
    const greenhouse = buildGreenhouse();
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const bandsSeen = new Set();

    for (const time of [0.6, 2.1, 5.25, 9.8, 17.3]) {
      greenhouse._time = time;
      greenhouse.update(0);

      for (const tree of greenhouse._glassTrees) {
        const column = tree.bubbleColumn;
        const span = Math.max(0.4, column.maxY - column.minY);
        // every drawn instance, keyed by its x/z (unique per bubble at a given time)
        const drawn = [];
        tree.bubbleBands.forEach((band, bandIndex) => {
          const { mesh } = band;
          expect(mesh.visible).toBe(mesh.count > 0);
          const opacity = mesh.geometry.getAttribute('instanceOpacity');
          for (let slot = 0; slot < mesh.count; slot++) {
            mesh.getMatrixAt(slot, matrix);
            matrix.decompose(position, new THREE.Quaternion(), scale);
            drawn.push({ bandIndex, band, position: position.clone(), scale: scale.x, opacity: opacity.getX(slot) });
          }
        });
        expect(drawn).toHaveLength(tree.bubbles.length);

        for (const bubble of tree.bubbles) {
          const cycle = ((time * bubble.speed) + bubble.phase) % 1;
          const angle = time * bubble.spin + bubble.orbitPhase;
          const x = bubble.baseX + Math.cos(angle) * column.sway;
          const y = column.minY + cycle * span;
          const z = bubble.baseZ + Math.sin(angle) * column.sway;
          const hit = drawn.find((entry) => Math.abs(entry.position.x - x) < 1e-5 && Math.abs(entry.position.z - z) < 1e-5);
          expect(hit).toBeTruthy();
          expect(hit.position.y).toBeCloseTo(y, 5);
          expect(hit.scale).toBeCloseTo(bubble.radius, 6);
          expect(hit.opacity).toBeCloseTo(0.14 + Math.sin(cycle * Math.PI * 2) * 0.05 + 0.12, 5);
          // the bubble is drawn by the band that spans its height
          const last = hit.bandIndex === tree.bubbleBands.length - 1;
          if (hit.bandIndex > 0) expect(y).toBeGreaterThanOrEqual(hit.band.lo);
          if (!last) expect(y).toBeLessThan(hit.band.hi);
          bandsSeen.add(hit.bandIndex);
        }
      }
    }
    // bubbles start above ring 0 and only the very top of the column passes ring 3
    expect([...bandsSeen]).toEqual(expect.arrayContaining([1, 2, 3, 4]));
  });

  it('marks the bubble band buffers for upload every frame they are drawn', () => {
    const greenhouse = buildGreenhouse();
    const tree = greenhouse._glassTrees[0];
    const versions = tree.bubbleBands.map(({ mesh }) => [mesh.instanceMatrix.version, mesh.geometry.getAttribute('instanceOpacity').version]);

    greenhouse._time = 4.4;
    greenhouse.update(0);

    tree.bubbleBands.forEach(({ mesh }, bandIndex) => {
      if (!mesh.visible) return;
      expect(mesh.instanceMatrix.version).toBeGreaterThan(versions[bandIndex][0]);
      expect(mesh.geometry.getAttribute('instanceOpacity').version).toBeGreaterThan(versions[bandIndex][1]);
    });
  });

  it('keeps the static obstacle data that physics, spawns and shot traces read', () => {
    const greenhouse = buildGreenhouse();
    const obstacles = greenhouse.getStaticObstacles();
    const trees = getTreeGroups(greenhouse);

    expect(trees.length).toBe(greenhouse._glassTrees.length);
    for (const tree of trees) {
      expect(obstacles).toContain(tree);
      expect(tree.userData.isObstacle).toBe(true);
      expect(tree.userData.radius).toBeGreaterThan(0);
      expect(tree.userData.placementRadius).toBeGreaterThan(tree.userData.radius);
      expect(tree.userData.collisionTop).toBeGreaterThan(0);
      expect(tree.userData.collisionNodes).toHaveLength(3);
      expect(tree.userData.glassTreeHeight).toBeGreaterThan(0);
      expect(Number.isFinite(tree.rotation.y)).toBe(true);
    }
    // the shared crown batch is decor only
    expect(obstacles.some((obstacle) => obstacle.name === 'glass-tree-crowns')).toBe(false);
    // fireworks read the tree group position and height
    for (const tree of greenhouse._glassTrees) {
      expect(tree.group.position).toBeInstanceOf(THREE.Vector3);
      expect(tree.group.userData.glassTreeHeight).toBeGreaterThan(0);
    }
  });

  it('disposes the replaced trees, crown batch and shell on an arena rebuild', () => {
    const greenhouse = buildGreenhouse();
    const oldCrowns = getCrowns(greenhouse)[0];
    const oldTree = greenhouse._glassTrees[0];
    greenhouse.setGlassTransmissionEnabled(false);
    const crownGeometryDispose = vi.spyOn(oldCrowns.geometry, 'dispose');
    const crownMaterialDispose = vi.spyOn(oldCrowns.material, 'dispose');
    const bubbleGeometryDisposes = oldTree.bubbleBands.map(({ mesh }) => vi.spyOn(mesh.geometry, 'dispose'));
    const bubbleMaterialDispose = vi.spyOn(oldTree.bubbleMaterial, 'dispose');
    const ringMaterialDispose = vi.spyOn(oldTree.group.getObjectByName('glass-tree-ring').material, 'dispose');
    const glassDispose = vi.spyOn(oldTree.trunkGlassMaterial, 'dispose');
    const liteDispose = vi.spyOn(oldTree.trunkGlassLiteMaterial, 'dispose');
    const oldShell = greenhouse.group.getObjectByName('arena-visual-shell');
    const oldGround = oldShell.getObjectByName('arena-ground');
    const groundGeometryDispose = vi.spyOn(oldGround.geometry, 'dispose');
    const groundTexture = oldGround.material.map;

    // the shipped arena (public/arena-config.json)
    greenhouse.setArenaConfig({ shape: 'cylindrical', width: 75, depth: 75, height: 30, glassTreeHeight: 20 });
    expect(greenhouse._glassTrees.length).toBeGreaterThan(0);

    expect(crownGeometryDispose).toHaveBeenCalled();
    expect(crownMaterialDispose).toHaveBeenCalled();
    for (const dispose of bubbleGeometryDisposes) expect(dispose).toHaveBeenCalled();
    expect(bubbleMaterialDispose).toHaveBeenCalled();
    expect(ringMaterialDispose).toHaveBeenCalled();
    expect(glassDispose).toHaveBeenCalled();
    expect(liteDispose).toHaveBeenCalled();
    expect(groundGeometryDispose).toHaveBeenCalled();
    expect(oldCrowns.parent).toBeNull();
    const newCrowns = getCrowns(greenhouse);
    expect(newCrowns).toHaveLength(1);
    expect(newCrowns[0]).not.toBe(oldCrowns);
    expect(newCrowns[0].count).toBe(greenhouse._glassTrees.length * CROWN_ORBS_PER_TREE);
    // cached shell textures survive the rebuild and are reused
    const newGround = greenhouse.group.getObjectByName('arena-visual-shell').getObjectByName('arena-ground');
    expect(newGround).not.toBe(oldGround);
    if (groundTexture) expect(newGround.material.map).toBe(groundTexture);
    expect(() => greenhouse.update(0.016)).not.toThrow();
  });

  it('patches the stock three.js shader chunks it relies on', () => {
    const greenhouse = buildGreenhouse();
    const crownShader = compilePatched(getCrowns(greenhouse)[0].material);
    expect(crownShader.vertexShader).toContain('attribute float instanceEmissiveScale;');
    expect(crownShader.fragmentShader).toContain('totalEmissiveRadiance *= vColor.rgb * vInstanceEmissiveScale;');
    expect(crownShader.vertexShader).toContain('attribute float instanceFade;');
    expect(crownShader.fragmentShader).toContain('if ( ditherFadeDrops( vInstanceFade ) ) discard;');
    expect(crownShader.fragmentShader).toContain('bool ditherFadeDrops( float fade )');

    const bubbleShader = compilePatched(greenhouse._glassTrees[0].bubbleMaterial);
    expect(bubbleShader.vertexShader).toContain('attribute float instanceOpacity;');
    expect(bubbleShader.fragmentShader).toContain('diffuseColor.a *= vInstanceOpacity;');
  });
});

describe('Glass trunk transmission switch', () => {
  const getShells = (greenhouse) => greenhouse._glassTrees.map((tree) => tree.trunkShell);

  it('keeps the transmission glass by default', () => {
    const greenhouse = buildGreenhouse();
    expect(greenhouse.isGlassTransmissionEnabled()).toBe(true);
    for (const shell of getShells(greenhouse)) {
      expect(shell.material.isMeshPhysicalMaterial).toBe(true);
      expect(shell.material.transmission).toBeCloseTo(0.78, 6);
      expect(shell.renderOrder).toBe(0);
    }
  });

  it('swaps to the look-alike and back without rebuilding the trees', () => {
    const greenhouse = buildGreenhouse();
    const originals = getShells(greenhouse).map((shell) => shell.material);

    expect(greenhouse.setGlassTransmissionEnabled(false)).toBe(false);
    const lite = getShells(greenhouse).map((shell) => shell.material);
    lite.forEach((material, index) => {
      const source = originals[index];
      expect(material).not.toBe(source);
      expect(material.isMeshPhysicalMaterial).toBeFalsy();
      expect(material.transmission ?? 0).toBe(0);
      expect(material.transparent).toBe(true);
      expect(material.depthWrite).toBe(false);
      expect(material.premultipliedAlpha).toBe(true);
      expect(material.opacity).toBe(source.opacity);
      expect(material.roughness).toBe(source.roughness);
      expect(material.metalness).toBe(source.metalness);
      expect(material.color.getHex()).toBe(source.color.getHex());
      expect(material.emissive.getHex()).toBe(source.emissive.getHex());
      expect(material.emissiveIntensity).toBe(source.emissiveIntensity);
      expect(material.userData.glassTransmission).toBeCloseTo(0.78, 6);
    });
    // transmissive objects draw before the transparent list; the look-alike keeps that slot
    expect(getShells(greenhouse).every((shell) => shell.renderOrder === -1)).toBe(true);
    let transmissive = 0;
    greenhouse.group.traverse((node) => { if (node.isMesh && (node.material.transmission ?? 0) > 0) transmissive++; });
    expect(transmissive).toBe(0);

    // toggling again reuses the same materials (no new programs per toggle)
    greenhouse.setGlassTransmissionEnabled(true);
    expect(getShells(greenhouse).map((shell) => shell.material)).toEqual(originals);
    expect(getShells(greenhouse).every((shell) => shell.renderOrder === 0)).toBe(true);
    greenhouse.setGlassTransmissionEnabled(false);
    expect(getShells(greenhouse).map((shell) => shell.material)).toEqual(lite);
  });

  it('applies the current setting to trees built later (before create and across rebuilds)', () => {
    const scene = new THREE.Group();
    const greenhouse = new Greenhouse(scene);
    greenhouse.setGlassTransmissionEnabled(false);
    greenhouse.create();
    expect(getShells(greenhouse).length).toBeGreaterThan(0);
    expect(getShells(greenhouse).every((shell) => shell.material.name === 'glass-trunk-lookalike')).toBe(true);

    greenhouse.setArenaConfig({ shape: 'cylindrical', width: 75, depth: 75, height: 30, glassTreeHeight: 20 });
    expect(getShells(greenhouse).length).toBeGreaterThan(0);
    expect(getShells(greenhouse).every((shell) => shell.material.name === 'glass-trunk-lookalike')).toBe(true);

    greenhouse.setGlassTransmissionEnabled(true);
    greenhouse.setArenaConfig({ shape: 'rectangular', width: 70, depth: 60, height: 26 });
    expect(getShells(greenhouse).length).toBeGreaterThan(0);
    expect(getShells(greenhouse).every((shell) => shell.material.isMeshPhysicalMaterial && shell.material.transmission > 0)).toBe(true);
  });

  it('replaces the transmission chunk and lets the background through via alpha', () => {
    const greenhouse = buildGreenhouse();
    greenhouse.setGlassTransmissionEnabled(false);
    const material = greenhouse._glassTrees[0].trunkShell.material;
    const shader = compilePatched(material);

    expect(shader.uniforms.glassTransmission.value).toBeCloseTo(0.78, 6);
    expect(shader.fragmentShader).toContain('uniform float glassTransmission;');
    expect(shader.fragmentShader).not.toContain('#include <transmission_fragment>');
    expect(shader.fragmentShader).toContain('totalDiffuse *= 1.0 - glassTransmission;');
    expect(shader.fragmentShader).toContain('gl_FragColor.a *= 1.0 - glassBackgroundKeep;');
    // the alpha tweak must come after premultiplication so the colour keeps the full opacity
    const premultiplied = shader.fragmentShader.indexOf('#include <premultiplied_alpha_fragment>');
    expect(premultiplied).toBeGreaterThan(-1);
    expect(shader.fragmentShader.indexOf('gl_FragColor.a *= 1.0 - glassBackgroundKeep;')).toBeGreaterThan(premultiplied);
    expect(material.customProgramCacheKey()).toBe('glass-trunk-lookalike-v1');
  });
});
