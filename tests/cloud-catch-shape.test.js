import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  CLOUD_HEAD_BOUND,
  CLOUD_HEAD_PUFFS,
  CLOUD_HEAD_SHAPE,
  CLOUD_SEGMENT_PUFFS,
  getPuffClusterDistance,
} from '../src/entities/CloudCatchShape.js';
import { CloudMonster, getCloudCatchReach } from '../src/entities/CloudMonster.js';
import { Fairy } from '../src/entities/Fairy.js';
import { createCloudMesh } from '../src/utils/ProceduralModels.js';

const scene = { add() {}, remove() {} };
const origin = new THREE.Vector3(0, 0, 0);

function makeCloud(captureDiameter = 3.2) {
  const cloud = new CloudMonster(scene);
  cloud.position.set(0, 10, 0);
  cloud._previousPosition.copy(cloud.position);
  cloud.velocity.set(0, 0, 0);
  cloud.setRuntimeTuning({ cloudCaptureDiameter: captureDiameter, cloudAggression: 0.68, cloudSpeedPercent: 37 });
  return cloud;
}

function makeFairy(x, y, z) {
  const fairy = new Fairy();
  fairy.gameState = 'active';
  fairy.isDead = false;
  fairy.isInvulnerable = false;
  fairy.velocity.set(0, 0, 0);
  fairy.position.set(x, y, z);
  fairy.previousPosition = fairy.position.clone();
  return fairy;
}

describe('CloudCatchShape', () => {
  it('measures to the drawn puffs: zero on a puff, negative inside, metres outside', () => {
    // The head's right puff: centre (1.02, 0.08, -0.02), radii (0.86, 0.7, 0.82), scaled by 1.8.
    const surface = (1.02 + 0.86) * 1.8;
    expect(getPuffClusterDistance(CLOUD_HEAD_SHAPE, origin, 0, 1.8, surface, 0.08 * 1.8, -0.02 * 1.8)).toBeCloseTo(0, 2);
    expect(getPuffClusterDistance(CLOUD_HEAD_SHAPE, origin, 0, 1.8, surface + 1, 0.08 * 1.8, -0.02 * 1.8)).toBeCloseTo(1, 1);
    expect(getPuffClusterDistance(CLOUD_HEAD_SHAPE, origin, 0, 1.8, 0, 0, 0)).toBeLessThan(-1.5);
    // Every puff lies within the bound.
    for (const puff of CLOUD_HEAD_PUFFS) {
      expect(Math.hypot(...puff.position) + Math.max(...puff.scale)).toBeLessThanOrEqual(CLOUD_HEAD_BOUND + 1e-9);
    }
  });

  it('turns with the mesh: the wide side faces where the head is turned', () => {
    // Turned a quarter (rotation.y = PI/2) the side puffs lie along z; +x now meets the back puff.
    const side = getPuffClusterDistance(CLOUD_HEAD_SHAPE, origin, 0, 1.8, 3.6, 0, 0);
    const turned = getPuffClusterDistance(CLOUD_HEAD_SHAPE, origin, Math.PI / 2, 1.8, 0, 0, -3.6);
    expect(turned).toBeCloseTo(side, 5);
  });

  it('matches the drawn mesh: puff layout and scale as createCloudMesh builds them', () => {
    const head = createCloudMesh(1.8, true);
    const segment = createCloudMesh(1.2, false);
    const byName = (mesh) => Object.fromEntries((mesh.userData.puffs ?? []).map((puff) => [puff.name, puff]));
    const headPuffs = byName(head);
    for (const def of CLOUD_HEAD_PUFFS) {
      const puff = headPuffs[def.name];
      expect(puff).toBeTruthy();
      expect(puff.position.toArray()).toEqual(def.position.map((v) => expect.closeTo(v, 6)));
      expect(puff.scale.toArray()).toEqual(def.scale.map((v) => expect.closeTo(v, 6)));
    }
    expect(head.scale.x).toBeCloseTo(1.8, 6);
    expect(Object.keys(byName(segment))).toEqual(CLOUD_SEGMENT_PUFFS.map((def) => def.name));
  });
});

describe('CloudMonster catch by the drawn cloud', () => {
  it('no longer lets a fairy into the side of the head, nor takes one from below at a distance', () => {
    const cloud = makeCloud(3.2);
    // Beside the head, the skirt in the side puff (the round zone ended at 2.56 m).
    expect(cloud.touchesEntity(makeFairy(3.7, 9.8, 0))).toBe(true);
    // Under the head, the fairy's head 0.2 m short of the cloud's underside (8.16 m): free. The
    // round zone, stretched upright, took it from 3.28 m below the centre (here 2.7 m).
    expect(cloud.touchesEntity(makeFairy(0, 6.5, 0))).toBe(false);
    // Head into the underside: caught.
    expect(cloud.touchesEntity(makeFairy(0, 7.1, 0))).toBe(true);
  });

  it('reaches out with the catch diameter, half a metre per metre as the round zones did', () => {
    expect(getCloudCatchReach(3.2)).toBeCloseTo(-0.1, 6);
    expect(getCloudCatchReach(2.4)).toBeCloseTo(-0.5, 6);
    expect(getCloudCatchReach(4.0)).toBeCloseTo(0.3, 6);
    const fairy = makeFairy(4.35, 9.8, 0); // skirt about 0.25 m clear of the side puff
    expect(makeCloud(3.2).touchesEntity(fairy)).toBe(false);
    expect(makeCloud(4.0).touchesEntity(fairy)).toBe(true);
  });

  it('lets a young cloud reach less (its first seconds), as its zones used to shrink', () => {
    const cloud = makeCloud(3.2);
    const fairy = makeFairy(3.9, 9.8, 0);
    expect(cloud._touchesEntityNow(fairy, 1, 1 / 60)).toBe(true);
    expect(cloud._touchesEntityNow(fairy, 0.6, 1 / 60)).toBe(false);
  });

  it('catches by the tail segments as drawn too', () => {
    const cloud = makeCloud(3.2);
    const segmentMesh = createCloudMesh(1.2, false);
    segmentMesh.scale.setScalar(1.06);
    const segmentPosition = new THREE.Vector3(0, 10, -8);
    cloud.tail.push({ bot: null, segmentMesh, segmentPosition, previousSegmentPosition: segmentPosition.clone() });
    // The segment's core puff reaches 1.08 * 1.06 = 1.14 m to the side.
    expect(cloud.touchesEntity(makeFairy(1.7, 9.8, -8))).toBe(true);
    expect(cloud.touchesEntity(makeFairy(2.4, 9.8, -8))).toBe(false);
  });

  it('catches a fairy that crosses a puff between two frames', () => {
    const cloud = makeCloud(3.2);
    // 6.4 m in one frame across the top, both ends clear of it: the skirt grazed the top puff on
    // the way (0.4 m above it at the middle; a fast flier is taken up to 1.3 m out).
    const fairy = makeFairy(0, 13.3, 3.2);
    fairy.previousPosition = new THREE.Vector3(0, 13.3, -3.2);
    expect(cloud.touchesEntity(fairy)).toBe(true);
    const clear = makeFairy(0, 15.2, 3.2);
    clear.previousPosition = new THREE.Vector3(0, 15.2, -3.2); // 2.3 m above it
    expect(cloud.touchesEntity(clear)).toBe(false);
  });

  it('tells the bots and the warnings the same distances', () => {
    const cloud = makeCloud(3.2);
    // A point inside the right puff and one 1.62 m out from it.
    expect(cloud.getNearestSurface(new THREE.Vector3(3, 10.1, 0)).gap).toBeLessThan(0);
    expect(cloud.getNearestSurface(new THREE.Vector3(5, 10.14, 0)).gap).toBeCloseTo(5 - 3.384, 1);
    expect(cloud.getNearestSurface(new THREE.Vector3(5, 10.14, 0)).node).toBe(cloud.getDangerNodes()[0]);
    const fairy = makeFairy(4.6, 9.8, 0);
    const gaps = cloud.getCatchGapsByPart(fairy);
    expect(gaps.head).toBeCloseTo(cloud.getCatchGap(fairy), 6);
    expect(gaps.tail).toBe(Infinity);
    expect(gaps.head).toBeGreaterThan(0);
    expect(cloud.touchesEntity(fairy)).toBe(false);
  });
});
