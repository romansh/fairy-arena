import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { MomentumWeapon } from '../src/systems/MomentumWeapon.js';
import { LASER_BEAM_TIME } from '../src/constants.js';

const FROM = new THREE.Vector3(0, 1, 0);
const TO = new THREE.Vector3(0, 1, -30);

function fire(weapon, scene, { from = FROM, to = TO, color = 0xff5f9f, power = 1 } = {}) {
  weapon._createBeamVisual(from, to, power, scene, color);
}

function beamGroups(scene) {
  return scene.children.filter((child) => child.isGroup);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MomentumWeapon beam pool', () => {
  it('builds a beam with the same look as before for a single shot', () => {
    const weapon = new MomentumWeapon();
    const scene = new THREE.Scene();
    const color = 0x33aaff;
    const dir = new THREE.Vector3(1, 0.2, -1).normalize();
    fire(weapon, scene, { from: FROM, to: FROM.clone().addScaledVector(dir, 20), color });

    const [group] = beamGroups(scene);
    expect(group).toBeDefined();
    // wide dim glow + thin bright trail (the old third "core" mesh was always written invisible)
    expect(group.children).toHaveLength(2);
    const [glow, trail] = group.children;
    expect(glow.material.color.getHex()).toBe(color);
    expect(trail.material.color.getHex()).toBe(color);
    expect(glow.material.blending).toBe(THREE.AdditiveBlending);
    expect(glow.material.transparent).toBe(true);
    expect(glow.material.depthWrite).toBe(false);
    expect(glow.geometry.parameters.radius).toBeCloseTo(0.26, 5);
    expect(trail.geometry.parameters.radius).toBeCloseTo(0.08, 5);
    expect(trail.position.z).toBeGreaterThan(0);
    // the capsule axis (local +Y) points along the shot
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(group.quaternion);
    expect(axis.distanceTo(dir)).toBeLessThan(1e-5);

    // one frame in, the fade matches the previous per-frame values (glow 0.36 * alpha, trail 0.95 * alpha)
    weapon._updateBeamLines(1 / 60);
    const alpha = (LASER_BEAM_TIME - 1 / 60) / LASER_BEAM_TIME;
    expect(glow.material.opacity).toBeCloseTo(alpha * 0.36, 6);
    expect(trail.material.opacity).toBeCloseTo(alpha * 0.95, 6);
  });

  it('reuses beam objects instead of building new ones for every shot', () => {
    const weapon = new MomentumWeapon();
    const scene = new THREE.Scene();
    const seen = new Set();
    for (let shot = 0; shot < 40; shot++) {
      fire(weapon, scene);
      seen.add(beamGroups(scene)[0]);
      weapon._updateBeamLines(LASER_BEAM_TIME + 0.01); // expires the beam
      expect(beamGroups(scene)).toHaveLength(0);
    }
    expect(seen.size).toBe(1);
    expect(weapon._beamPool).toHaveLength(1);
    expect(weapon._beamLines).toHaveLength(0);
  });

  it('never disposes shared geometry or materials while shots come and go', () => {
    const geometryDispose = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const materialDispose = vi.spyOn(THREE.Material.prototype, 'dispose');
    const weapon = new MomentumWeapon();
    const scene = new THREE.Scene();

    for (let shot = 0; shot < 30; shot++) {
      // different lengths so several cached geometries get used
      fire(weapon, scene, { to: new THREE.Vector3(0, 1, -(3 + shot)), color: shot % 2 ? 0xff5f9f : 0x5fa8ff });
      if (shot % 3 === 0) weapon._updateBeamLines(1 / 60);
      if (shot % 5 === 0) weapon._updateBeamLines(LASER_BEAM_TIME + 0.01);
    }
    weapon._updateBeamLines(1);

    expect(geometryDispose).not.toHaveBeenCalled();
    expect(materialDispose).not.toHaveBeenCalled();
  });

  it('shares cached geometry between beams of the same shape', () => {
    const weapon = new MomentumWeapon();
    const scene = new THREE.Scene();
    fire(weapon, scene);
    fire(weapon, scene, { color: 0x5fa8ff });
    const [a, b] = beamGroups(scene);
    expect(a).not.toBe(b);
    expect(a.children[0].geometry).toBe(b.children[0].geometry);
    expect(a.children[1].geometry).toBe(b.children[1].geometry);
    expect(a.children[0].material).not.toBe(b.children[0].material);
  });

  it('fades every beam independently, even beams of the same colour', () => {
    const weapon = new MomentumWeapon();
    const scene = new THREE.Scene();
    fire(weapon, scene, { color: 0xff5f9f });
    weapon._updateBeamLines(0.03);
    fire(weapon, scene, { color: 0xff5f9f });
    weapon._updateBeamLines(0.02);

    const [older, newer] = beamGroups(scene);
    const olderGlow = older.children[0].material;
    const newerGlow = newer.children[0].material;
    expect(olderGlow).not.toBe(newerGlow);
    expect(olderGlow.opacity).toBeCloseTo(((LASER_BEAM_TIME - 0.05) / LASER_BEAM_TIME) * 0.36, 6);
    expect(newerGlow.opacity).toBeCloseTo(((LASER_BEAM_TIME - 0.02) / LASER_BEAM_TIME) * 0.36, 6);
    expect(olderGlow.opacity).toBeLessThan(newerGlow.opacity);

    // the older beam expires while the newer one is still visible
    weapon._updateBeamLines(0.045);
    expect(beamGroups(scene)).toEqual([newer]);
    expect(newer.children[0].material.opacity).toBeGreaterThan(0);
  });

  it('caps live beams and recycles the oldest one when the pool is full', () => {
    const weapon = new MomentumWeapon();
    const scene = new THREE.Scene();
    const created = [];
    for (let shot = 0; shot < 48; shot++) {
      fire(weapon, scene);
      created.push(weapon._beamLines[weapon._beamLines.length - 1].beam);
    }
    expect(weapon._beamLines).toHaveLength(48);
    expect(beamGroups(scene)).toHaveLength(48);

    // 49th and 50th shot take over the two oldest beams instead of growing the pool
    fire(weapon, scene, { color: 0x00ff00 });
    fire(weapon, scene, { color: 0x0000ff });
    expect(weapon._beamLines).toHaveLength(48);
    expect(beamGroups(scene)).toHaveLength(48);
    expect(weapon._beamPool).toHaveLength(0);
    const live = weapon._beamLines.map((entry) => entry.beam);
    expect(live[46]).toBe(created[0]);
    expect(live[47]).toBe(created[1]);
    expect(created[0].children[0].material.color.getHex()).toBe(0x00ff00);
    expect(created[1].children[0].material.color.getHex()).toBe(0x0000ff);
    expect(created[0].children[0].material.opacity).toBeCloseTo(0.36, 6); // restarted at full strength
    expect(new Set(live).size).toBe(48);
  });

  it('cleanup() takes beams out of the scene and keeps them for reuse', () => {
    const weapon = new MomentumWeapon();
    const scene = new THREE.Scene();
    fire(weapon, scene);
    fire(weapon, scene);
    const groups = beamGroups(scene);
    weapon.cleanup(scene);
    expect(beamGroups(scene)).toHaveLength(0);
    expect(weapon._beamLines).toHaveLength(0);
    expect(weapon._beamPool).toHaveLength(2);

    fire(weapon, scene);
    expect(groups).toContain(beamGroups(scene)[0]);
  });

  it('dispose() frees the owned materials and the shared geometry, and the weapon still works afterwards', () => {
    const weapon = new MomentumWeapon();
    const scene = new THREE.Scene();
    fire(weapon, scene);
    fire(weapon, scene, { to: new THREE.Vector3(0, 1, -8) });
    weapon._updateBeamLines(LASER_BEAM_TIME + 0.01);
    fire(weapon, scene);

    const geometries = new Set();
    const materials = new Set();
    for (const entry of [...weapon._beamLines, ...weapon._beamPool]) {
      geometries.add(entry.glow.geometry);
      geometries.add(entry.trail.geometry);
      materials.add(entry.glowMat);
      materials.add(entry.trailMat);
    }
    const geometryDispose = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const materialDispose = vi.spyOn(THREE.Material.prototype, 'dispose');

    weapon.dispose(scene);

    expect(beamGroups(scene)).toHaveLength(0);
    expect(weapon._beamLines).toHaveLength(0);
    expect(weapon._beamPool).toHaveLength(0);
    for (const material of materials) {
      expect(materialDispose.mock.instances).toContain(material);
    }
    for (const geometry of geometries) {
      expect(geometryDispose.mock.instances).toContain(geometry);
    }

    geometryDispose.mockClear();
    fire(weapon, scene);
    weapon._updateBeamLines(1 / 60);
    expect(beamGroups(scene)).toHaveLength(1);
    expect(geometryDispose).not.toHaveBeenCalled();
  });
});

describe('MomentumWeapon plasma bolt meshes', () => {
  it('shares bolt geometry and only disposes the materials the bolt owns', () => {
    const weapon = new MomentumWeapon();
    const scene = new THREE.Scene();
    const shooter = { color: 0x66ccff };
    const origin = new THREE.Vector3(0, 1, 0);
    const direction = new THREE.Vector3(0, 0, -1);

    weapon._firePlasma(shooter, origin, direction, 1, scene);
    weapon._firePlasma(shooter, origin, direction, 1, scene);
    const [boltA, boltB] = weapon._plasmaBolts;
    expect(boltA.mesh.children[0].geometry).toBe(boltB.mesh.children[0].geometry);
    expect(boltA.mesh.children[0].material).not.toBe(boltB.mesh.children[0].material);

    const geometryDispose = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const materialDispose = vi.spyOn(THREE.Material.prototype, 'dispose');
    weapon._updatePlasmaBolts(1, [], null, scene); // both bolts are past their lifetime

    expect(weapon._plasmaBolts).toHaveLength(0);
    expect(scene.children).toHaveLength(0);
    expect(geometryDispose).not.toHaveBeenCalled();
    expect(materialDispose).toHaveBeenCalledTimes(4);
  });
});
