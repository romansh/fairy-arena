import { describe, it, expect } from 'vitest';
import { Fairy } from '../src/entities/Fairy.js';

describe('Fairy tilt', () => {
  it('tilts more strongly in the direction of local flight', () => {
    const fairy = new Fairy(0xffffff);

    fairy.velocity.set(12, 0, 0);
    fairy.facingYaw = Math.PI / 2;
    fairy.syncMesh();

    expect(Math.abs(fairy.mesh.rotation.z)).toBeLessThan(1e-10);
    expect(Math.abs(fairy.mesh.rotation.x)).toBeGreaterThan(0.25);
  });

  it('skips wing animation when a loaded model is missing wing handles', () => {
    const fairy = new Fairy(0xffffff);

    fairy.mesh.userData.wings = [fairy.mesh.userData.wings?.[0]];

    expect(() => fairy.update(1 / 60)).not.toThrow();
  });

  it('builds the redesigned fairy silhouette with petals and wing gems', () => {
    const fairy = new Fairy(0xffffff);

    expect(fairy.mesh.getObjectByName('fairyPetalRing')).toBeTruthy();
    expect(fairy.mesh.getObjectByName('fairyMantle')).toBeTruthy();
    expect(fairy.mesh.getObjectByName('fairyWingGemTopR')).toBeTruthy();
  });
});
