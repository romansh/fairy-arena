import * as THREE from 'three';
import { FLOWER_COUNT,
         SPAWN_POINTS_COUNT, FAIRY_CLOUD_CAPTURE_RADIUS, ARENA_GROUND_Y } from '../constants.js';
import { Flowers } from './Flowers.js';
import { Hazards } from './Hazards.js';
import { Destructibles } from './Destructibles.js';
import { SpawnSystem } from './SpawnSystem.js';
import { WindSystem } from '../systems/WindSystem.js';
import { ArenaAtmosphere } from './ArenaAtmosphere.js';
import { randRange, pointInCircle } from '../utils/math.js';
import { getArenaHalfExtentsAtHeight, getArenaMaxRadiusAtHeight, isArenaPointInsideBounds, sampleArenaPointAtHeight } from '../core/Physics.js';
import { DEFAULT_ARENA_CONFIG, normalizeArenaConfig } from '../core/ArenaConfig.js';
import { buildArenaShell, createStaticObjectMesh } from './ArenaShell.js';
import { describeCrown } from '../core/VisualClearance.js';
import { getNearCameraFade, getOrbGap } from '../systems/NearCameraFade.js';
import { DITHER_FADE_GLSL } from '../utils/ditherFade.js';

const GLASS_TREE_GLOW_PALETTE = [0x67f2ff, 0xff8ccf, 0xffc96b, 0x8aff7a, 0xb48dff];
const GLASS_TREE_CROWN_EMISSIVE = 0.71;
const GLASS_TREE_CROWN_INITIAL_EMISSIVE = 0.8;
const GLASS_TREE_CROWN_SCALE_MARGIN = 0.25;
// The crown orbs breathe by this share of their size around their centres.
const GLASS_TREE_CROWN_BREATH = 0.04;
const GLASS_TREE_CROWNS_NAME = 'glass-tree-crowns';

// Per-instance opacity for the trunk bubbles: the material opacity stays at 1 and every
// instance multiplies its own animated alpha in, exactly like the former per-bubble materials.
function patchInstanceOpacity(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float instanceOpacity;\nvarying float vInstanceOpacity;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvInstanceOpacity = instanceOpacity;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vInstanceOpacity;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.a *= vInstanceOpacity;');
  };
  material.customProgramCacheKey = () => 'glass-tree-instance-opacity-v1';
  return material;
}

// Crown orbs share one material: the instance colour is both the diffuse tint and the emissive
// tint (as before, where each orb had color = emissive = tint), and a per-instance factor carries
// the animated emissive intensity. A second one thins out a balloon the camera comes right up to
// (NearCameraFade.js): without it the bright balloon filled the frame for a moment.
function patchCrownInstanceEmissive(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float instanceEmissiveScale;\nvarying float vInstanceEmissiveScale;\nattribute float instanceFade;\nvarying float vInstanceFade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvInstanceEmissiveScale = instanceEmissiveScale;\n\tvInstanceFade = instanceFade;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vInstanceEmissiveScale;\nvarying float vInstanceFade;\n${DITHER_FADE_GLSL}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n\tif ( ditherFadeDrops( vInstanceFade ) ) discard;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb * vInstanceEmissiveScale;');
  };
  material.customProgramCacheKey = () => 'glass-tree-crown-emissive-v2';
  return material;
}

// Cheap stand-in for the transmissive trunk glass. The transmission material mixes a blurred copy
// of the opaque scene (an extra render of the whole scene) into its diffuse term; here the shader
// keeps the same lighting split and lets the framebuffer behind the trunk show through the blend
// instead: with premultiplied alpha the result is
//   opacity * (lit glass without the transmitted part) + (1 - opacity * (1 - keep)) * background,
// where keep = transmission * (1 - Fresnel) * glass tint, i.e. what the transmission pass added.
// Only the refraction offset / blur and the per-channel tint of the background are lost.
const TRUNK_LOOKALIKE_TRANSMISSION_GLSL = /* glsl */`
	vec3 glassFresnel = EnvironmentBRDF( normal, geometryViewDir, material.specularColorBlended, material.specularF90, material.roughness );
	vec3 glassThrough = ( 1.0 - glassFresnel ) * material.diffuseContribution;
	float glassBackgroundKeep = glassTransmission * dot( glassThrough, vec3( 1.0 / 3.0 ) );
	totalDiffuse *= 1.0 - glassTransmission;
`;

function createTrunkGlassLookAlikeMaterial(source) {
  const material = new THREE.MeshStandardMaterial({
    color: source.color,
    transparent: true,
    opacity: source.opacity,
    roughness: source.roughness,
    metalness: source.metalness,
    emissive: source.emissive,
    emissiveIntensity: source.emissiveIntensity,
    depthWrite: false,
    premultipliedAlpha: true,
  });
  material.name = 'glass-trunk-lookalike';
  material.userData.glassTransmission = source.transmission;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.glassTransmission = { value: material.userData.glassTransmission };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float glassTransmission;\nvoid main() {')
      .replace('#include <transmission_fragment>', TRUNK_LOOKALIKE_TRANSMISSION_GLSL)
      .replace(
        '#include <premultiplied_alpha_fragment>',
        '#include <premultiplied_alpha_fragment>\n\tgl_FragColor.a *= 1.0 - glassBackgroundKeep;',
      );
  };
  material.customProgramCacheKey = () => 'glass-trunk-lookalike-v1';
  return material;
}

// Bubble instance matrix in tree space: T(x, y, z) * S(bubble radius) on a unit sphere.
function writeBubbleInstanceMatrix(array, slot, r, x, y, z) {
  const o = slot * 16;
  array[o] = r; array[o + 1] = 0; array[o + 2] = 0; array[o + 3] = 0;
  array[o + 4] = 0; array[o + 5] = r; array[o + 6] = 0; array[o + 7] = 0;
  array[o + 8] = 0; array[o + 9] = 0; array[o + 10] = r; array[o + 11] = 0;
  array[o + 12] = x; array[o + 13] = y; array[o + 14] = z; array[o + 15] = 1;
}

const byDepthFarFirst = (a, b) => b.depth - a.depth;
const _bubbleViewDirection = new THREE.Vector3();

// Distributes the bubbles of one tree (tree.bubbleEntries: x, y, z, opacity in tree space) over
// its bands. The former per-bubble meshes were depth-sorted one by one against the rings and the
// trunk core, which all sit on the trunk axis. So each bubble is mapped to the height on the axis
// that has the same view depth, and joins the band whose limits (ring / core heights) enclose that
// height; inside a band the bubbles are listed far to near. `viewDirection` is the camera's world
// forward vector, or null before the first frame (then the bubble's own height is used).
function layoutBubbleBands(tree, viewDirection) {
  const limits = tree.bubbleBandLimits;
  const entries = tree.bubbleEntries;
  // Depth (up to a constant) of a tree-space point p: ax * p.x + k * p.y + az * p.z.
  let ax = 0;
  let k = 1;
  let az = 0;
  if (viewDirection) {
    const e = tree.group.matrixWorld.elements;
    const { x: fx, y: fy, z: fz } = viewDirection;
    ax = fx * e[0] + fy * e[1] + fz * e[2];
    k = fx * e[4] + fy * e[5] + fz * e[6];
    az = fx * e[8] + fy * e[9] + fz * e[10];
  }
  for (const entry of entries) {
    const offset = ax * entry.x + az * entry.z;
    let axisY = entry.y;
    if (Math.abs(k) > 1e-9) axisY += offset / k;
    else if (offset !== 0) axisY = (offset > 0) === (k >= 0) ? Infinity : -Infinity;
    let band = 0;
    while (band < limits.length && axisY >= limits[band]) band++;
    entry.band = band;
    entry.depth = offset + k * entry.y;
  }
  entries.sort(byDepthFarFirst);

  const bands = tree.bubbleBands;
  for (const band of bands) {
    band.mesh.count = 0;
    band.sumX = 0;
    band.sumY = 0;
    band.sumZ = 0;
  }
  for (const entry of entries) {
    const band = bands[entry.band];
    const mesh = band.mesh;
    const slot = mesh.count++;
    writeBubbleInstanceMatrix(mesh.instanceMatrix.array, slot, entry.bubble.radius, entry.x, entry.y, entry.z);
    mesh.geometry.attributes.instanceOpacity.array[slot] = entry.opacity;
    band.sumX += entry.x;
    band.sumY += entry.y;
    band.sumZ += entry.z;
  }
  for (let bandIndex = 0; bandIndex < bands.length; bandIndex++) {
    const band = bands[bandIndex];
    const mesh = band.mesh;
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) continue;
    // The sphere centre is the band's sort position: the mean of its bubbles. Its depth lies
    // between theirs, so the band stays strictly between the same rings / core as its bubbles
    // (also for a level camera, where the whole trunk axis has one depth), and a band holding a
    // single bubble sorts exactly like that bubble's former mesh.
    const sphere = mesh.boundingSphere;
    sphere.center.set(band.sumX / mesh.count, band.sumY / mesh.count, band.sumZ / mesh.count);
    let radius = 0;
    for (const entry of entries) {
      if (entry.band !== bandIndex) continue;
      const dx = entry.x - sphere.center.x;
      const dy = entry.y - sphere.center.y;
      const dz = entry.z - sphere.center.z;
      radius = Math.max(radius, Math.sqrt(dx * dx + dy * dy + dz * dz) + entry.bubble.radius);
    }
    sphere.radius = radius;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.geometry.attributes.instanceOpacity.needsUpdate = true;
  }
}

// Frees GPU resources of a detached subtree. Textures are left alone on purpose: the shell
// textures live in module-level caches and are reused by the next build.
function disposeObject3D(root) {
  if (!root) return;
  root.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry?.dispose?.();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) material?.dispose?.();
    if (node.isInstancedMesh) node.dispose();
  });
}

export class Greenhouse {
  constructor(scene, arenaConfig = DEFAULT_ARENA_CONFIG, options = {}) {
    this.scene = scene;
    this._showCollisionShell = options.showCollisionShell === true;
    this.group = new THREE.Group();
    this.flowers = new Flowers(this.group);
    this.hazards = new Hazards(this.group);
    this.destructibles = new Destructibles(this.group);
    this.spawnSystem = new SpawnSystem();
    this.wind = new WindSystem(this.group);
    this.atmosphere = new ArenaAtmosphere(this.group);
    this._staticObstacles = [];
    this._placedObstacles = [];
    this._shellObstacleColliders = [];
    this._floorDecorCircles = [];
    this._glassTrees = [];
    // One InstancedMesh for the crown orbs of every tree (null until trees exist).
    this._glassTreeCrowns = null;
    this._glassTransmissionEnabled = true;
    this._wallProximityGrid = null;
    // Camera used to order the tree bubbles by view depth. The first bubble band drawn after an
    // update records the camera rendering the arena (the main view; the arena preview renders
    // later in the frame). Game moves that camera before arena.update(), so the next update reads
    // the current frame's pose from it.
    this._bubbleViewCamera = null;
    this._bubbleViewCameraArmed = true;
    this._recordBubbleViewCamera = (renderer, scene, camera) => {
      if (!this._bubbleViewCameraArmed) return;
      this._bubbleViewCameraArmed = false;
      this._bubbleViewCamera = camera;
    };
    this._fireflies = [];
    this._fireflyData = [];
    this._fireflyMesh = null;
    this._fireflyDummy = null;
    this._time = 0;
    this._arenaConfig = normalizeArenaConfig(arenaConfig);
    this._shellRoot = new THREE.Group();
    this._shellBubbleColumns = [];
    this._shellRoot.name = 'arena-shell-root';
    this.group.add(this._shellRoot);
  }

  create() {
    this._staticObstacles.length = 0;
    this._placedObstacles.length = 0;
    this._floorDecorCircles.length = 0;

    const density = this._getArenaDensityScale();
    const floorFanCount = Math.round(3 + density * 2.4);
    const ceilingFanCount = Math.round(2 + density * 1.4);

    // wind system (fans + bubbles)
    this.wind.setArenaConfig(this._arenaConfig);
    this.wind.create(floorFanCount, ceilingFanCount);
    this._rebuildArenaShell();

    this._rebuildFloorDecor();

    // spawn points
    this.spawnSystem.init(this._generateSpawnPoints());

    this.scene.add(this.group);
  }

  update(dt) {
    this._time += dt;
    this.flowers.update(dt);
    this.hazards.update(dt, this._time);
    this.destructibles.update(dt);
    this._updateShellBubbleColumns();
    this._updateGlassTrees();
    this._updateShellAudience();
    this._updateFireflies(dt);
  }

  updateWind(dt, entities, particles) {
    this.wind.update(dt, entities, particles);
    this.atmosphere.update(dt);
  }

  setRuntimeTuning(tuning) {
    this.wind.setRuntimeTuning(tuning);
  }

  setArenaConfig(nextConfig) {
    this._arenaConfig = normalizeArenaConfig(nextConfig);
    this.wind.setArenaConfig(this._arenaConfig);
    this.wind.rebuild();
    this._rebuildArenaShell();
    this._rebuildFloorDecor();
    this.spawnSystem.init(this._generateSpawnPoints());
  }

  getArenaConfig() {
    return this._arenaConfig;
  }

  /**
   * Switches the glass tree trunks between the transmission material (default look, costs an
   * extra render of the opaque scene every frame) and a cheaper premultiplied-alpha look-alike.
   * Safe to call at any time; trees built later (arena rebuilds) follow the current setting.
   */
  setGlassTransmissionEnabled(enabled) {
    this._glassTransmissionEnabled = enabled !== false;
    for (const tree of this._glassTrees) {
      this._applyTrunkGlassMode(tree);
    }
    return this._glassTransmissionEnabled;
  }

  isGlassTransmissionEnabled() {
    return this._glassTransmissionEnabled;
  }

  /**
   * Wall proximity grid: pass the player's fairy position while a round is played (null hides
   * the grid). Returns the current grid strength (0..1).
   */
  updateWallProximity(position, dt = 1 / 60) {
    return this._wallProximityGrid?.update(position ?? null, dt) ?? 0;
  }

  _applyTrunkGlassMode(tree) {
    const shell = tree?.trunkShell;
    if (!shell) return;
    if (this._glassTransmissionEnabled) {
      shell.material = tree.trunkGlassMaterial;
      shell.renderOrder = 0;
      return;
    }
    tree.trunkGlassLiteMaterial ??= createTrunkGlassLookAlikeMaterial(tree.trunkGlassMaterial);
    shell.material = tree.trunkGlassLiteMaterial;
    // Transmissive objects are drawn after the opaque pass and before every transparent object;
    // keep that order for the look-alike, which otherwise lands in the depth-sorted transparent list.
    shell.renderOrder = -1;
  }

  getPlacedStaticMeshes() {
    return this._placedObstacles.map((entry) => entry.mesh).filter(Boolean);
  }

  _rebuildArenaShell() {
    for (const child of this._shellRoot.children) {
      disposeObject3D(child);
    }
    this._shellRoot.clear();
    this._placedObstacles.length = 0;
    this._shellObstacleColliders.length = 0;
    this._shellBubbleColumns = [];
    this._shellRoot.userData.animatedAudience = [];
    const shellOffset = this._arenaConfig.visualOffset;

    const visualShell = buildArenaShell(this._arenaConfig);
    visualShell.position.set(
      shellOffset.x,
      shellOffset.y,
      shellOffset.z,
    );
    this._shellRoot.add(visualShell);
    this._wallProximityGrid = visualShell.userData?.wallProximityGrid ?? null;
    this._shellBubbleColumns = visualShell.userData?.animatedBubbleColumns ?? [];
    this._shellRoot.userData.animatedAudience = visualShell.userData?.animatedAudience ?? [];
    for (const obstacle of visualShell.userData?.glassColumnObstacles ?? []) {
      const collider = new THREE.Object3D();
      collider.name = 'shell-glass-column-collider';
      collider.position.set(
        obstacle.x + shellOffset.x,
        obstacle.y + shellOffset.y,
        obstacle.z + shellOffset.z,
      );
      collider.userData.isObstacle = true;
      collider.userData.radius = obstacle.radius;
      collider.userData.collisionTop = obstacle.collisionTop;
      this._shellObstacleColliders.push(collider);
    }

    if (this._showCollisionShell) {
      const collisionShell = buildArenaShell(this._arenaConfig, { debug: true });
      collisionShell.position.set(
        this._arenaConfig.collisionOffset.x,
        this._arenaConfig.collisionOffset.y,
        this._arenaConfig.collisionOffset.z,
      );
      this._shellRoot.add(collisionShell);
    }

    for (const object of this._getProgrammaticStaticObjects()) {
      const mesh = createStaticObjectMesh(object);
      mesh.position.x += shellOffset.x;
      mesh.position.y += shellOffset.y;
      mesh.position.z += shellOffset.z;
      this._shellRoot.add(mesh);
      this._placedObstacles.push({
        mesh,
        x: mesh.position.x,
        z: mesh.position.z,
        radius: mesh.userData?.radius ?? 1,
      });
    }
  }

  _clearFloorDecor() {
    for (const obstacle of this._staticObstacles) {
      obstacle.removeFromParent?.();
    }
    for (const tree of this._glassTrees) {
      disposeObject3D(tree.group);
      // Only one of the two trunk materials is attached at a time.
      tree.trunkGlassMaterial?.dispose?.();
      tree.trunkGlassLiteMaterial?.dispose?.();
    }
    this._disposeGlassTreeCrowns();
    this._staticObstacles.length = 0;
    this._floorDecorCircles.length = 0;
    this._glassTrees.length = 0;
    this.flowers.clear();
    this.destructibles.clear();
  }

  _disposeGlassTreeCrowns() {
    const crowns = this._glassTreeCrowns;
    if (!crowns) return;
    crowns.removeFromParent();
    disposeObject3D(crowns);
    this._glassTreeCrowns = null;
  }

  // Builds the shared crown InstancedMesh for every placed tree. Must run after the trees got
  // their final position / rotation, because instance matrices are baked in arena space.
  _rebuildGlassTreeCrowns() {
    this._disposeGlassTreeCrowns();
    let total = 0;
    for (const tree of this._glassTrees) total += tree.crownPieces.length;
    if (total === 0) return;

    const geometry = new THREE.SphereGeometry(1, 16, 14);
    const emissiveScale = new THREE.InstancedBufferAttribute(new Float32Array(total).fill(GLASS_TREE_CROWN_INITIAL_EMISSIVE), 1);
    emissiveScale.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('instanceEmissiveScale', emissiveScale);
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(total).fill(1), 1);
    fade.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('instanceFade', fade);
    const material = patchCrownInstanceEmissive(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 1,
      roughness: 0.22,
      metalness: 0.04,
    }));
    const crowns = new THREE.InstancedMesh(geometry, material, total);
    crowns.name = GLASS_TREE_CROWNS_NAME;
    crowns.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    let instanceIndex = 0;
    const translation = new THREE.Matrix4();
    for (const tree of this._glassTrees) {
      // Trees are static from here on; the world matrix also feeds the bubble depth ordering.
      tree.group.updateWorldMatrix(true, false);
      const orbs = [];
      for (const piece of tree.crownPieces) {
        piece.instanceIndex = instanceIndex;
        translation.makeTranslation(piece.position.x, piece.position.y, piece.position.z);
        piece.baseMatrix = new THREE.Matrix4().multiplyMatrices(tree.group.matrix, translation);
        crowns.setColorAt(instanceIndex, piece.tint);
        this._writeCrownInstanceMatrix(crowns.instanceMatrix.array, piece, 1);
        instanceIndex++;
        // The orb as drawn (the tree's height scale stretches it upright), at its largest breath:
        // what Physics keeps the fairies' wings out of (see VisualClearance.js).
        const e = piece.baseMatrix.elements;
        const size = piece.size * (1 + GLASS_TREE_CROWN_BREATH);
        piece.orb = {
          x: e[12],
          y: e[13],
          z: e[14],
          rh: size * Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[8], e[9], e[10])),
          rv: size * Math.hypot(e[4], e[5], e[6]),
        };
        orbs.push(piece.orb);
      }
      tree.group.userData.crown = describeCrown(orbs, tree.group.position.x, tree.group.position.z);
    }
    crowns.instanceMatrix.needsUpdate = true;
    crowns.instanceColor.needsUpdate = true;
    crowns.computeBoundingSphere();
    // Orbs breathe by a few percent around their centres.
    crowns.boundingSphere.radius += GLASS_TREE_CROWN_SCALE_MARGIN;
    this.group.add(crowns);
    this._glassTreeCrowns = crowns;
  }

  // instance matrix = tree matrix * T(orb position) * S(orb radius * pulse scale)
  _writeCrownInstanceMatrix(array, piece, scale) {
    const e = piece.baseMatrix.elements;
    const s = piece.size * scale;
    const o = piece.instanceIndex * 16;
    array[o] = e[0] * s; array[o + 1] = e[1] * s; array[o + 2] = e[2] * s; array[o + 3] = e[3];
    array[o + 4] = e[4] * s; array[o + 5] = e[5] * s; array[o + 6] = e[6] * s; array[o + 7] = e[7];
    array[o + 8] = e[8] * s; array[o + 9] = e[9] * s; array[o + 10] = e[10] * s; array[o + 11] = e[11];
    array[o + 12] = e[12]; array[o + 13] = e[13]; array[o + 14] = e[14]; array[o + 15] = e[15];
  }

  _rebuildFloorDecor() {
    const density = this._getArenaDensityScale();
    const grassCount = Math.round(4 + density * 2.1);

    this._clearFloorDecor();
    this._createGrass(grassCount);
  }

  _getArenaDensityScale() {
    const footprint = Math.sqrt(Math.max(1, this._arenaConfig.width * this._arenaConfig.depth));
    return THREE.MathUtils.clamp(footprint / 54, 0.85, 1.75);
  }

  _getProgrammaticStaticObjects() {
    return [];
  }

  _sampleBalancedFloorPoint(options = {}) {
    const {
      radius = 0,
      wallClearance = 0,
      fanMargin = 3.2,
      corridor = 0,
      occupied = [],
      centerClearance = 0,
      maxAttempts = 12,
      candidateSamples = 10,
    } = options;
    let bestPoint = null;
    let bestScore = -Infinity;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      for (let sample = 0; sample < candidateSamples; sample++) {
        const candidate = sampleArenaPointAtHeight(ARENA_GROUND_Y, radius + wallClearance, this._arenaConfig);
        if (!this._isClearOfFans(candidate.x, candidate.z, fanMargin)) continue;
        if (!this._isClearOfCloudSightline(candidate.x, candidate.z, radius + centerClearance)) continue;
        if (!this._isClearOfOccupiedCircles(candidate.x, candidate.z, radius, occupied, corridor)) continue;

        let nearestGap = Infinity;
        for (const circle of [...occupied, ...this._getOccupiedFloorCircles()]) {
          const dx = candidate.x - circle.x;
          const dz = candidate.z - circle.z;
          const edgeGap = Math.hypot(dx, dz) - (circle.radius ?? 0);
          nearestGap = Math.min(nearestGap, edgeGap);
        }
        const centerX = this._arenaConfig.collisionOffset.x;
        const centerZ = this._arenaConfig.collisionOffset.z;
        const centerDist = Math.hypot(candidate.x - centerX, candidate.z - centerZ);
        const score = (nearestGap === Infinity ? 999 : nearestGap) - centerDist * 0.015;
        if (score > bestScore) {
          bestScore = score;
          bestPoint = candidate;
        }
      }
      if (bestPoint) return bestPoint;
    }

    return this._sampleClearFloorPoint({ radius, wallClearance, fanMargin, corridor, occupied, centerClearance, maxAttempts: maxAttempts * candidateSamples });
  }

  _sampleClearFloorBandPoint(options = {}) {
    const {
      radius = 0,
      wallClearance = 0,
      fanMargin = 3.2,
      corridor = 0,
      occupied = [],
      bandMin = 0.4,
      bandMax = 0.85,
      centerClearance = 0,
      maxAttempts = 64,
    } = options;
    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(ARENA_GROUND_Y, radius + wallClearance, this._arenaConfig);
    const offsetX = this._arenaConfig.collisionOffset.x;
    const offsetZ = this._arenaConfig.collisionOffset.z;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const band = randRange(bandMin, bandMax);
      const p = {
        x: offsetX + Math.cos(angle) * halfWidth * band,
        z: offsetZ + Math.sin(angle) * halfDepth * band,
      };
      if (!this._isClearOfFans(p.x, p.z, fanMargin)) continue;
      if (!this._isClearOfCloudSightline(p.x, p.z, radius + centerClearance)) continue;
      if (!this._isClearOfOccupiedCircles(p.x, p.z, radius, occupied, corridor)) continue;
      return p;
    }

    return this._sampleClearFloorPoint({ radius, wallClearance, fanMargin, corridor, occupied, centerClearance, maxAttempts });
  }

  _getDistributedFloorAnchors(count = 0) {
    if (count <= 0) return [];
    const anchors = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const offsetX = this._arenaConfig.collisionOffset.x;
    const offsetZ = this._arenaConfig.collisionOffset.z;
    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(ARENA_GROUND_Y, 0, this._arenaConfig);

    for (let i = 0; i < count; i++) {
      const radiusNorm = Math.sqrt((i + 0.5) / count) * 0.96;
      const jitter = (Math.random() - 0.5) * 0.26;
      const angle = i * goldenAngle + jitter;
      anchors.push({
        x: offsetX + Math.cos(angle) * halfWidth * radiusNorm,
        z: offsetZ + Math.sin(angle) * halfDepth * radiusNorm,
      });
    }

    return anchors;
  }

  _updateShellAudience() {
    for (const spectator of this._shellRoot.userData?.animatedAudience ?? []) {
      if (spectator.material) {
        if (spectator.staticTexture) continue;
        if (!spectator.material.map) continue;
        spectator.material.map.offset.x = (spectator.baseOffsetX ?? 0)
          + Math.sin(this._time * (spectator.speed ?? 0.01)) * (spectator.amplitude ?? 0.01);
        continue;
      }

      if (spectator.staticModel) continue;

      const bob = Math.sin(this._time * (spectator.speed ?? 1.2) + (spectator.phase ?? 0)) * (spectator.amplitude ?? 0.05);
      spectator.head.position.y = (spectator.baseHeadY ?? spectator.head.position.y) + bob;
      spectator.torso.rotation.z = Math.sin(this._time * (spectator.speed ?? 1.2) * 0.72 + (spectator.phase ?? 0)) * 0.05;
      spectator.group.rotation.y = spectator.baseYaw + Math.sin(this._time * 0.45 + (spectator.phase ?? 0)) * 0.06;
    }
  }

  _createGrass(count) {
    const maxTreeHeight = Math.max(2, Number(this._arenaConfig.glassTreeHeight ?? this._arenaConfig.height ?? 15));
    const occupied = this._getOccupiedFloorCircles();
    const anchors = this._getDistributedFloorAnchors(Math.max(count * 3, 16));
    let anchorIndex = 0;

    for (let i = 0; i < count; i++) {
      const variation = i === 0 ? 1 : randRange(0.92, 1);
      const baseHeight = THREE.MathUtils.clamp(maxTreeHeight * variation, 2.4, 220);
      const tree = this._buildGlassTree(i, baseHeight);
      const obstacleRadius = tree.radius;
      const placementRadius = tree.placementRadius;
      const collisionLift = tree.clusterHeightBias;
      const wallClearance = this._getFlightCorridorClearance() + 1.2;
      let p = null;
      while (anchorIndex < anchors.length && !p) {
        const candidate = anchors[anchorIndex++];
        if (!isArenaPointInsideBounds(candidate.x, ARENA_GROUND_Y, candidate.z, placementRadius + wallClearance, this._arenaConfig)) continue;
        if (!this._isClearOfFans(candidate.x, candidate.z, 4.6)) continue;
        if (!this._isClearOfCloudSightline(candidate.x, candidate.z, this._getCloudSightlineClearance() + placementRadius + 1.1)) continue;
        if (!this._isClearOfOccupiedCircles(candidate.x, candidate.z, placementRadius, occupied, this._getFlightCorridorClearance())) continue;
        p = candidate;
      }

      if (!p) {
        p = this._sampleBalancedFloorPoint({
          radius: placementRadius,
          wallClearance,
          fanMargin: 4.6,
          corridor: this._getFlightCorridorClearance(),
          occupied,
          centerClearance: this._getCloudSightlineClearance() + placementRadius + 1.1,
          maxAttempts: 14,
          candidateSamples: 14,
        });
      }
      if (!p) continue;
      tree.group.position.set(p.x, 0.02, p.z);
      tree.group.rotation.y = randRange(0, Math.PI * 2);
      
      tree.group.userData.isObstacle = true;
      tree.group.userData.radius = obstacleRadius;
      tree.group.userData.placementRadius = placementRadius;
      tree.group.userData.collisionTop = tree.collisionTop;
      tree.group.userData.collisionNodes = tree.collisionNodes;
      tree.group.userData.clusterHeightBias = collisionLift;
      tree.group.userData.glassTreeHeight = baseHeight;
      tree.group.userData.groundDecor = 'glass-tree';
      tree.group.userData.bubbleCount = tree.bubbles.length;
      
      this.group.add(tree.group);
      this._staticObstacles.push(tree.group);
      this._glassTrees.push(tree);
      this._applyTrunkGlassMode(tree);
      this._floorDecorCircles.push({ x: p.x, z: p.z, radius: placementRadius });
      occupied.push({ x: p.x, z: p.z, radius: placementRadius });
    }
    this._rebuildGlassTreeCrowns();
  }

  _buildGlassTree(index, baseHeight) {
    const group = new THREE.Group();
    const glowColor = new THREE.Color(GLASS_TREE_GLOW_PALETTE[index % GLASS_TREE_GLOW_PALETTE.length]);
    const targetHeight = THREE.MathUtils.clamp(baseHeight, 2.4, 220);
    const crownHue = (0.14 + index * 0.173) % 1;
    const trunkHeight = THREE.MathUtils.clamp(baseHeight * randRange(0.44, 0.56), 2.8, Math.max(3.6, baseHeight * 0.72));
    const trunkRadius = THREE.MathUtils.clamp(0.46 + baseHeight * 0.04 + randRange(-0.04, 0.08), 0.58, 1.14);
    const crownRadius = THREE.MathUtils.clamp(1.75 + baseHeight * 0.12 + randRange(-0.08, 0.2), 2.05, Math.min(9.5, baseHeight * 0.38));
    const crownHeight = crownRadius * randRange(0.78, 0.92);
    const crownY = trunkHeight + crownHeight * 0.58;

    const trunkGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xe9fbff,
      transparent: true,
      opacity: 0.24,
      roughness: 0.16,
      metalness: 0.04,
      transmission: 0.78,
      thickness: 0.8,
      emissive: glowColor.clone().multiplyScalar(0.18),
      emissiveIntensity: 0.38,
      depthWrite: false,
    });
    const trunkCoreMat = new THREE.MeshStandardMaterial({
      color: glowColor.clone().lerp(new THREE.Color(0xffffff), 0.2),
      emissive: glowColor,
      emissiveIntensity: 0.46,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const ringMat = new THREE.MeshStandardMaterial({
      color: glowColor.clone().lerp(new THREE.Color(0xffffff), 0.1),
      emissive: glowColor,
      emissiveIntensity: 0.71,
      transparent: true,
      opacity: 0.84,
      metalness: 0.3,
      roughness: 0.18,
      depthWrite: false,
    });
    const trunkShell = new THREE.Mesh(new THREE.CylinderGeometry(trunkRadius * 0.74, trunkRadius * 0.96, trunkHeight, 18, 1, true), trunkGlassMat);
    trunkShell.position.y = trunkHeight * 0.5;
    const trunkCore = new THREE.Mesh(new THREE.CylinderGeometry(trunkRadius * 0.38, trunkRadius * 0.46, trunkHeight * 0.94, 14), trunkCoreMat);
    trunkCore.position.y = trunkHeight * 0.5;
    trunkShell.name = 'glass-tree-trunk-shell';
    trunkCore.name = 'glass-tree-trunk-core';
    group.add(trunkShell, trunkCore);

    // The rings stay individual meshes: they are transparent, and each one owns its own
    // depth-sorted slot among the scene's transparent objects (the glass wall in particular).
    // Merging them moves that slot and visibly changes which rings the wall glass covers.
    const ringHeights = [];
    for (let ringIndex = 0; ringIndex < 4; ringIndex++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(trunkRadius * (0.74 + ringIndex * 0.04), 0.045 + ringIndex * 0.004, 8, 20), ringMat);
      ring.name = 'glass-tree-ring';
      ring.rotation.x = Math.PI * 0.5;
      ring.position.y = 0.38 + (ringIndex / 3) * Math.max(1.4, trunkHeight - 0.74);
      ringHeights.push(ring.position.y);
      group.add(ring);
    }

    // Rising bubbles: instanced unit spheres with a per-instance opacity. A single batch per tree
    // would sit at one place in the transparent sort, so a bubble passing a ring (or the centre of
    // the transparent trunk core) would be drawn on the wrong side of it. Instead each tree has six
    // bands, one per gap between consecutive rings / the core centre; every frame each bubble joins
    // the band that matches its view depth and each band sorts at the mean of its bubbles (see
    // layoutBubbleBands), so bubbles keep the draw order of the former per-bubble meshes.
    const bubbleColumn = { bubbles: [], minY: 0.42, maxY: Math.max(0.92, trunkHeight - 0.34), sway: 0.09 + (index % 3) * 0.02 };
    const bubbleCount = 6 + (index % 4);
    const bubbleMat = patchInstanceOpacity(new THREE.MeshStandardMaterial({
      color: 0xf4ffff,
      emissive: glowColor,
      emissiveIntensity: 0.52,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      roughness: 0.04,
      metalness: 0.02,
    }));
    for (let i = 0; i < bubbleCount; i++) {
      const orbit = (i / bubbleCount) * Math.PI * 2 + index * 0.31;
      const bubble = {
        index: i,
        radius: 0.07 + (i % 3) * 0.024,
        baseX: Math.cos(orbit) * trunkRadius * 0.18,
        baseZ: Math.sin(orbit) * trunkRadius * 0.18,
        phase: (i / bubbleCount + index * 0.17) % 1,
        speed: 0.16 + (i % 4) * 0.035,
        spin: 0.52 + (i % 3) * 0.18,
        orbitPhase: orbit,
      };
      bubbleColumn.bubbles.push(bubble);
    }

    // Transparent neighbours on the trunk axis, bottom to top: rings 0 and 1, core centre, rings 2
    // and 3. Band i holds the bubbles whose depth-equivalent axis height lies in
    // [limit i-1, limit i); the outer bands are open-ended.
    const bubbleBandLimits = [ringHeights[0], ringHeights[1], trunkCore.position.y, ringHeights[2], ringHeights[3]];
    const bubbleBands = [];
    for (let bandIndex = 0; bandIndex <= bubbleBandLimits.length; bandIndex++) {
      const lo = bandIndex > 0 ? bubbleBandLimits[bandIndex - 1] : -Infinity;
      const hi = bandIndex < bubbleBandLimits.length ? bubbleBandLimits[bandIndex] : Infinity;
      const geometry = new THREE.SphereGeometry(1, 10, 10);
      const opacity = new THREE.InstancedBufferAttribute(new Float32Array(bubbleCount).fill(0.22), 1);
      opacity.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('instanceOpacity', opacity);
      const mesh = new THREE.InstancedMesh(geometry, bubbleMat, bubbleCount);
      mesh.name = `glass-tree-bubbles-${bandIndex}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Culling / sort sphere, fitted around the band's bubbles on every layout.
      mesh.boundingSphere = new THREE.Sphere();
      mesh.count = 0;
      mesh.visible = false;
      mesh.onBeforeRender = this._recordBubbleViewCamera;
      group.add(mesh);
      bubbleBands.push({ mesh, lo, hi });
    }
    // Until the first update every bubble rests at the bottom of the column.
    const bubbleEntries = bubbleColumn.bubbles.map((bubble) => ({
      bubble,
      x: bubble.baseX,
      y: bubbleColumn.minY,
      z: bubble.baseZ,
      opacity: 0.22,
      band: 0,
      depth: 0,
    }));

    // Crown orbs are only described here; they are drawn by the shared crown InstancedMesh
    // (see _rebuildGlassTreeCrowns) once the tree has its final placement.
    const crownPieces = [];
    const crownLayout = [
      { count: 8, y: -0.14, spread: 0.76, size: 0.28 },
      { count: 7, y: 0.16, spread: 0.56, size: 0.24 },
      { count: 5, y: 0.42, spread: 0.34, size: 0.2 },
    ];
    for (const layer of crownLayout) {
      for (let i = 0; i < layer.count; i++) {
        const angle = (i / layer.count) * Math.PI * 2 + index * 0.23 + layer.y * 0.6;
        const offsetRadius = crownRadius * layer.spread * randRange(0.82, 1.08);
        const tint = new THREE.Color().setHSL((crownHue + i * 0.08 + layer.y * 0.1 + 1) % 1, 0.82, 0.64);
        const orbSize = crownRadius * randRange(layer.size, layer.size + 0.12);
        // Same random draw order as the former per-orb meshes (position y, then phase, then pulse).
        const position = new THREE.Vector3(
          Math.cos(angle) * offsetRadius,
          crownY + layer.y * crownHeight + randRange(-0.12, 0.16) * crownHeight,
          Math.sin(angle) * offsetRadius,
        );
        crownPieces.push({
          tint,
          size: orbSize,
          position,
          phase: Math.random() * Math.PI * 2,
          pulse: randRange(0.8, 1.3),
          instanceIndex: -1,
          baseMatrix: null,
        });
      }
    }

    let collisionTop = crownY + crownHeight * 1.1;
    const collisionNodes = [
      { offsetX: 0, offsetZ: 0, radius: trunkRadius * 0.85, top: trunkHeight * 0.56 },
      { offsetX: 0, offsetZ: 0, radius: Math.max(trunkRadius * 1.12, crownRadius * 0.58), top: trunkHeight + crownHeight * 0.34, bottom: trunkHeight * 0.68, wingAvoidance: 1.1 },
      { offsetX: 0, offsetZ: 0, radius: crownRadius * 0.92, top: collisionTop, bottom: trunkHeight + crownHeight * 0.06, wingAvoidance: 1.2 },
    ];

    const heightScale = THREE.MathUtils.clamp(targetHeight / Math.max(0.001, collisionTop), 0.42, 3.8);
    if (Math.abs(heightScale - 1) > 0.001) {
      group.scale.y = heightScale;
      collisionTop *= heightScale;
      for (const node of collisionNodes) {
        node.top *= heightScale;
        if (node.bottom != null) node.bottom *= heightScale;
      }
    }

    const tree = {
      group,
      radius: crownRadius * 0.96,
      placementRadius: crownRadius * 1.18,
      collisionTop,
      collisionNodes,
      clusterHeightBias: trunkHeight * 0.18,
      bubbles: bubbleColumn.bubbles,
      bubbleColumn,
      bubbleBands,
      bubbleBandLimits,
      bubbleEntries,
      bubbleMaterial: bubbleMat,
      crownPieces,
      trunkShell,
      trunkGlassMaterial: trunkGlassMat,
      trunkGlassLiteMaterial: null,
    };
    layoutBubbleBands(tree, null);
    return tree;
  }

  _getFlightCorridorClearance() {
    return FAIRY_CLOUD_CAPTURE_RADIUS * 4.0;
  }

  _getFloorInteriorRadius(extraRadius = 0) {
    return Math.max(0, getArenaMaxRadiusAtHeight(ARENA_GROUND_Y, extraRadius));
  }

  _getOccupiedFloorCircles() {
    const circles = [];
    for (const placed of this._placedObstacles) {
      circles.push({
        x: placed.x,
        z: placed.z,
        radius: placed.radius ?? 0,
      });
    }
    for (const collider of this._shellObstacleColliders) {
      circles.push({
        x: collider.position.x,
        z: collider.position.z,
        radius: collider.userData?.radius ?? 0,
      });
    }
    for (const flower of this.flowers.getFlowers()) {
      circles.push({
        x: flower.mesh.position.x,
        z: flower.mesh.position.z,
        radius: flower.occupancyRadius ?? flower.collisionRadius ?? 0,
      });
    }
    for (const obstacle of this._staticObstacles) {
      circles.push({
        x: obstacle.position.x,
        z: obstacle.position.z,
        radius: obstacle.userData?.placementRadius ?? obstacle.userData?.radius ?? 0,
      });
    }
    for (const decor of this._floorDecorCircles) {
      circles.push(decor);
    }
    return circles;
  }

  _sampleClearFloorPoint(options = {}) {
    const {
      radius = 0,
      wallClearance = 0,
      fanMargin = 3.2,
      corridor = 0,
      occupied = [],
      centerClearance = 0,
      maxAttempts = 48,
    } = options;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const p = sampleArenaPointAtHeight(ARENA_GROUND_Y, radius + wallClearance, this._arenaConfig);
      if (!this._isClearOfFans(p.x, p.z, fanMargin)) continue;
      if (!this._isClearOfCloudSightline(p.x, p.z, radius + centerClearance)) continue;
      if (!this._isClearOfOccupiedCircles(p.x, p.z, radius, occupied, corridor)) continue;
      return p;
    }

    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(ARENA_GROUND_Y, radius + wallClearance, this._arenaConfig);
    const offsetX = this._arenaConfig.collisionOffset.x;
    const offsetZ = this._arenaConfig.collisionOffset.z;
    for (let ring = 0; ring < 12; ring++) {
      const radiusT = 0.15 + (ring / 11) * 0.8;
      for (let step = 0; step < 56; step++) {
        const angle = (step / 56) * Math.PI * 2 + ring * 0.05;
        const p = {
          x: offsetX + Math.cos(angle) * halfWidth * radiusT,
          z: offsetZ + Math.sin(angle) * halfDepth * radiusT,
        };
        if (!this._isClearOfFans(p.x, p.z, fanMargin)) continue;
        if (!this._isClearOfCloudSightline(p.x, p.z, radius + centerClearance)) continue;
        if (!this._isClearOfOccupiedCircles(p.x, p.z, radius, occupied, corridor)) continue;
        return p;
      }
    }

    return null;
  }

  _isClearOfFans(x, z, margin) {
    const fans = this.wind?.fans ?? [];
    for (const fan of fans) {
      const dx = x - fan.position.x;
      const dz = z - fan.position.z;
      const clearRadius = (fan.collisionRadius ?? fan.radius ?? 2.45) + margin;
      if (dx * dx + dz * dz < clearRadius * clearRadius) return false;
    }
    return true;
  }

  _isClearOfOccupiedCircles(x, z, radius, occupied, corridor) {
    for (const circle of occupied) {
      const dx = x - circle.x;
      const dz = z - circle.z;
      const minDist = radius + (circle.radius ?? 0) + corridor;
      if (dx * dx + dz * dz < minDist * minDist) return false;
    }
    return true;
  }

  _isClearOfCloudSightline(x, z, clearance) {
    if (clearance <= 0) return true;
    const centerX = this._arenaConfig.collisionOffset.x;
    const centerZ = this._arenaConfig.collisionOffset.z;
    const dx = x - centerX;
    const dz = z - centerZ;
    return dx * dx + dz * dz >= clearance * clearance;
  }

  _getCloudSightlineClearance() {
    return FAIRY_CLOUD_CAPTURE_RADIUS * 4.3;
  }

  _updateShellBubbleColumns() {
    for (const column of this._shellBubbleColumns) {
      const span = Math.max(0.5, (column.maxY ?? 4.5) - (column.minY ?? 0.5));
      const sway = column.sway ?? 0.08;
      for (const bubble of column.bubbles ?? []) {
        const cycle = ((this._time * (bubble.userData.speed ?? 0.22)) + (bubble.userData.phase ?? 0)) % 1;
        const angle = this._time * (bubble.userData.spin ?? 0.8) + (bubble.userData.orbitPhase ?? 0);
        bubble.position.x = (bubble.userData.baseX ?? 0) + Math.cos(angle) * sway;
        bubble.position.z = (bubble.userData.baseZ ?? 0) + Math.sin(angle) * sway;
        bubble.position.y = (column.minY ?? 0.5) + cycle * span;
        if (bubble.material) {
          bubble.material.opacity = 0.16 + Math.sin((cycle * Math.PI * 2) + (bubble.userData.phase ?? 0)) * 0.08 + 0.14;
        }
      }
    }
  }

  _updateGlassTrees() {
    const crowns = this._glassTreeCrowns;
    const crownMatrices = crowns?.instanceMatrix.array;
    const crownEmissive = crowns?.geometry.getAttribute('instanceEmissiveScale');
    const crownFade = crowns?.geometry.getAttribute('instanceFade');
    const viewCamera = this._bubbleViewCamera;
    let fadeChanged = false;
    const viewDirection = viewCamera?.getWorldDirection(_bubbleViewDirection) ?? null;
    this._bubbleViewCameraArmed = true;
    for (const tree of this._glassTrees) {
      const column = tree.bubbleColumn;
      const span = Math.max(0.4, (column?.maxY ?? 2.4) - (column?.minY ?? 0.4));
      const sway = column?.sway ?? 0.08;
      if (tree.bubbleEntries) {
        for (const entry of tree.bubbleEntries) {
          const bubble = entry.bubble;
          const cycle = ((this._time * bubble.speed) + bubble.phase) % 1;
          const angle = this._time * bubble.spin + bubble.orbitPhase;
          entry.x = bubble.baseX + Math.cos(angle) * sway;
          entry.y = (column?.minY ?? 0.5) + cycle * span;
          entry.z = bubble.baseZ + Math.sin(angle) * sway;
          entry.opacity = 0.14 + Math.sin(cycle * Math.PI * 2) * 0.05 + 0.12;
        }
        layoutBubbleBands(tree, viewDirection);
      }

      if (!crowns) continue;
      for (const piece of tree.crownPieces ?? []) {
        if (piece.instanceIndex < 0) continue;
        const pulse = 0.9 + Math.sin(this._time * piece.pulse + piece.phase) * 0.1;
        crownEmissive.array[piece.instanceIndex] = GLASS_TREE_CROWN_EMISSIVE * pulse;
        const scale = 1 + Math.sin(this._time * (piece.pulse * 0.7) + piece.phase) * GLASS_TREE_CROWN_BREATH;
        this._writeCrownInstanceMatrix(crownMatrices, piece, scale);
        if (crownFade && piece.orb) {
          // A balloon right at the camera thins out (NearCameraFade.js); the rest stay whole.
          const fade = viewCamera ? getNearCameraFade(getOrbGap(piece.orb, viewCamera.position)) : 1;
          if (crownFade.array[piece.instanceIndex] !== fade) {
            crownFade.array[piece.instanceIndex] = fade;
            fadeChanged = true;
          }
        }
      }
    }
    if (crowns) {
      crowns.instanceMatrix.needsUpdate = true;
      crownEmissive.needsUpdate = true;
      if (fadeChanged) crownFade.needsUpdate = true;
    }
  }

  _createFireflies(count) {
    const geo = new THREE.SphereGeometry(0.04, 5, 4);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xccffaa, transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this._fireflyMesh = new THREE.InstancedMesh(geo, mat, count);
    this._fireflyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._fireflyMesh.frustumCulled = false;
    this._fireflyDummy = new THREE.Object3D();
    this._fireflyData = [];
    for (let i = 0; i < count; i++) {
      const y = randRange(1, this._arenaConfig.height - 2) + this._arenaConfig.collisionOffset.y;
      const point = sampleArenaPointAtHeight(y, 0, this._arenaConfig);
      const x = point.x;
      const z = point.z;
      this._fireflyData.push({
        x, y, z, baseY: y,
        phase: Math.random() * Math.PI * 2,
        speed: randRange(0.3, 0.8),
      });
    }
    this.group.add(this._fireflyMesh);
  }

  _updateFireflies(dt) {
    if (!this._fireflyMesh || !this._fireflyDummy || this._fireflyData.length === 0) return;

    for (let i = 0; i < this._fireflyData.length; i++) {
      const ff = this._fireflyData[i];
      ff.phase += dt * ff.speed;
      ff.y = ff.baseY + Math.sin(ff.phase) * 0.5;
      ff.x += Math.sin(ff.phase * 1.3) * dt * 0.2;
      ff.z += Math.cos(ff.phase * 0.7) * dt * 0.2;
      const alpha = 0.3 + Math.sin(ff.phase * 2) * 0.3;
      this._fireflyDummy.position.set(ff.x, ff.y, ff.z);
      this._fireflyDummy.scale.setScalar(0.6 + alpha);
      this._fireflyDummy.updateMatrix();
      this._fireflyMesh.setMatrixAt(i, this._fireflyDummy.matrix);
    }
    this._fireflyMesh.instanceMatrix.needsUpdate = true;
  }

  _generateSpawnPoints() {
    const points = [];
    const inset = Math.max(0.6, FAIRY_CLOUD_CAPTURE_RADIUS * 0.8);
    const { halfWidth, halfDepth } = getArenaHalfExtentsAtHeight(ARENA_GROUND_Y + 4, inset, this._arenaConfig);
    const offsetX = this._arenaConfig.collisionOffset.x;
    const offsetZ = this._arenaConfig.collisionOffset.z;
    for (let i = 0; i < SPAWN_POINTS_COUNT; i++) {
      const angle = (i / SPAWN_POINTS_COUNT) * Math.PI * 2;
      let x;
      let z;
      if (this._arenaConfig.shape === 'rectangular') {
        const t = i / SPAWN_POINTS_COUNT;
        if (t < 0.25) {
          x = THREE.MathUtils.lerp(-halfWidth, halfWidth, t / 0.25);
          z = -halfDepth;
        } else if (t < 0.5) {
          x = halfWidth;
          z = THREE.MathUtils.lerp(-halfDepth, halfDepth, (t - 0.25) / 0.25);
        } else if (t < 0.75) {
          x = THREE.MathUtils.lerp(halfWidth, -halfWidth, (t - 0.5) / 0.25);
          z = halfDepth;
        } else {
          x = -halfWidth;
          z = THREE.MathUtils.lerp(halfDepth, -halfDepth, (t - 0.75) / 0.25);
        }
      } else {
        x = Math.cos(angle) * halfWidth;
        z = Math.sin(angle) * halfDepth;
      }
      points.push(new THREE.Vector3(
        offsetX + x * 0.6,
        [4.8, 7.2, 9.8, 12.6, 15.2][i % 5] + randRange(-0.6, 0.8),
        offsetZ + z * 0.6,
      ));
    }
    return points;
  }

  getSpawnPoints() { return this.spawnSystem; }
  getNectarSources() { return this.flowers.getFlowers(); }
  getHazardZones() { return this.hazards.getHazardZones(); }
  getStaticObstacles() { return [...this._staticObstacles, ...this._shellObstacleColliders, ...this._placedObstacles.map((entry) => entry.mesh)]; }
  getBounds() { return { radius: Math.min(this._arenaConfig.width, this._arenaConfig.depth) * 0.5, height: this._arenaConfig.height }; }

  destroy() {
    this.scene.remove(this.group);
  }
}
