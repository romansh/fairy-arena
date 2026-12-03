import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { TracerSystem } from '../src/systems/TracerSystem.js';

const ORIGIN = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, -1);

function makeSystem() {
  return new TracerSystem({ add() {}, remove() {} });
}

describe('TracerSystem pool', () => {
  it('pre-allocates its tracer objects and reuses them for every shot', () => {
    const tracers = makeSystem();
    const pool = tracers._tracers;
    const objects = new Set(pool);
    expect(objects.size).toBe(48);

    for (let frame = 0; frame < 200; frame++) {
      tracers.add(ORIGIN, FORWARD, 0x66ccff, { life: 0.05 });
      tracers.add(ORIGIN, FORWARD, 0xff8866, { life: 0.08, distance: 12 });
      tracers.update(1 / 60);
    }
    tracers.update(5);

    expect(tracers._tracers).toBe(pool);
    expect(new Set(pool).size).toBe(48);
    for (const t of pool) expect(objects.has(t)).toBe(true);
    expect(tracers.activeCount).toBe(0);
    expect(tracers._mesh.count).toBe(0);
  });

  it('drops new tracers once 48 are alive', () => {
    const tracers = makeSystem();
    for (let i = 0; i < 60; i++) tracers.add(ORIGIN, FORWARD, 0xffffff);
    expect(tracers.activeCount).toBe(48);
    tracers.update(1 / 60);
    expect(tracers._mesh.count).toBe(48);

    // once some expire, room is available again
    tracers.update(1);
    expect(tracers.activeCount).toBe(0);
    tracers.add(ORIGIN, FORWARD, 0xffffff);
    expect(tracers.activeCount).toBe(1);
  });

  it('overwrites every field of a reused tracer', () => {
    const tracers = makeSystem();
    tracers.add(ORIGIN, FORWARD, 0xff0000, { life: 0.05, speed: 99, length: 7, distance: 20, thickness: 0.5 });
    const reused = tracers._tracers[0];
    tracers.update(1);
    expect(tracers.activeCount).toBe(0);

    tracers.add(new THREE.Vector3(3, 4, 5), new THREE.Vector3(1, 0, 0), 0x0000ff);
    expect(tracers._tracers[0]).toBe(reused);
    expect(reused).toMatchObject({
      ox: 3, oy: 4, oz: 5, dx: 1, dy: 0, dz: 0,
      time: 0, life: 0.16, maxLife: 0.16, speed: 44, length: 2.5, distance: null, thickness: 0.09,
    });
    expect(reused.b).toBeGreaterThan(reused.r);
  });

  it('keeps live tracers in order and writes them to the instanced mesh', () => {
    const tracers = makeSystem();
    tracers.add(ORIGIN, FORWARD, 0xffffff, { life: 0.5, distance: 10 });
    tracers.add(ORIGIN, FORWARD, 0xffffff, { life: 0.01, distance: 10 });
    tracers.add(ORIGIN, FORWARD, 0xffffff, { life: 0.5, distance: 20 });
    const [first, , third] = tracers._tracers;

    tracers.update(0.1);

    expect(tracers.activeCount).toBe(2);
    expect(tracers._tracers[0]).toBe(first);
    expect(tracers._tracers[1]).toBe(third);
    expect(tracers._mesh.count).toBe(2);
    const matrix = new THREE.Matrix4();
    tracers._mesh.getMatrixAt(1, matrix);
    const scale = new THREE.Vector3().setFromMatrixScale(matrix);
    expect(scale.z).toBeCloseTo(20, 4); // fixed-distance tracer is as long as its shot
  });

  it('uses white when no colour is given, like a new THREE.Color()', () => {
    const tracers = makeSystem();
    tracers.add(ORIGIN, FORWARD, 0xff0000);
    tracers.add(ORIGIN, FORWARD, undefined);
    const [, second] = tracers._tracers;
    expect(second.r).toBe(1);
    expect(second.g).toBe(1);
    expect(second.b).toBe(1);
  });
});
