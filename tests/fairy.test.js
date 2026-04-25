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

  it('throttles visual material updates for calm bots', () => {
    const fairy = new Fairy(0xffffff);
    fairy.type = 'bot';
    fairy.teamId = 1;
    fairy.isInvulnerable = false;
    fairy._fireVisual = 0;
    fairy.chargeLevel = 0;
    fairy.isObjective = false;

    let visualCalls = 0;
    fairy._updateVisuals = () => { visualCalls += 1; };

    fairy.update(1 / 60);
    fairy.update(1 / 60);
    fairy.update(1 / 60);
    fairy.update(1 / 60);

    expect(visualCalls).toBe(2);
  });

  it('applies stronger team aura for enemy-team fairies', () => {
    const ally = new Fairy(0x00ffff);
    ally.type = 'bot';
    ally.teamId = 0;
    ally.isInvulnerable = false;
    ally.chargeLevel = 0;
    ally._fireVisual = 0;

    const enemy = new Fairy(0xff6600);
    enemy.type = 'bot';
    enemy.teamId = 1;
    enemy.isInvulnerable = false;
    enemy.chargeLevel = 0;
    enemy._fireVisual = 0;

    ally._updateVisuals();
    enemy._updateVisuals();

    expect(enemy.mesh.userData.glow.material.opacity).toBeGreaterThan(ally.mesh.userData.glow.material.opacity + 0.05);
    expect(enemy.mesh.userData.wingMat.emissiveIntensity).toBeGreaterThan(ally.mesh.userData.wingMat.emissiveIntensity + 0.2);
    expect(enemy.mesh.userData.halo.material.opacity).toBeGreaterThan(ally.mesh.userData.halo.material.opacity + 0.05);
    expect(enemy.mesh.userData.backAura.material.opacity).toBeGreaterThan(ally.mesh.userData.backAura.material.opacity + 0.08);
  });
});
