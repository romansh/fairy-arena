import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { cloneModelTemplate, computeFairyGroundOffset, isLargeTransparentShellMesh } from '../src/assets/ModelLibrary.js';
import { recolorFairyMesh } from '../src/utils/ProceduralModels.js';

describe('Dome shell filtering', () => {
  it('detects large transparent inner shells that should be hidden', () => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(48, 12, 48),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3 })
    );

    expect(isLargeTransparentShellMesh(mesh)).toBe(true);
  });

  it('keeps regular small transparent panes visible', () => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 2, 0.1),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3 })
    );

    expect(isLargeTransparentShellMesh(mesh)).toBe(false);
  });

  it('raises loaded fairy models whose origin sits too deep below the floor', () => {
    const fairyRoot = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1, 2.4, 1), new THREE.MeshBasicMaterial());
    body.position.y = -0.2;
    fairyRoot.add(body);

    expect(computeFairyGroundOffset(fairyRoot, 0.28)).toBeGreaterThan(0.28);
  });

  it('clones loaded fairy materials independently per instance before recoloring', () => {
    const template = new THREE.Group();
    const torsoMaterial = new THREE.MeshStandardMaterial({ color: 0xff5f9f, emissive: 0xff5f9f });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), torsoMaterial);
    torso.name = 'fairyTorso';
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), torsoMaterial);
    skirt.name = 'fairySkirt';
    template.add(torso);
    template.add(skirt);

    const first = cloneModelTemplate(template);
    const second = cloneModelTemplate(template);
    recolorFairyMesh(first, 0xff5f9f);
    recolorFairyMesh(second, 0x4ee46f);

    expect(first.getObjectByName('fairyTorso').material).not.toBe(second.getObjectByName('fairyTorso').material);
    expect(first.getObjectByName('fairyTorso').material.color.getHex()).not.toBe(second.getObjectByName('fairyTorso').material.color.getHex());
    expect(first.getObjectByName('fairyTorso').material.emissive.getHex()).toBe(0xff5f9f);
    expect(second.getObjectByName('fairyTorso').material.emissive.getHex()).toBe(0x4ee46f);
  });

  it('recolors nameless loaded fairy palette materials when node names are unavailable', () => {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff });
    material.name = 'PaletteMaterial001';
    const namelessMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    const fairyRoot = new THREE.Group();
    fairyRoot.add(namelessMesh);

    recolorFairyMesh(fairyRoot, 0x4ee46f);

    expect(namelessMesh.material.color.getHex()).toBe(0x4ee46f);
    expect(namelessMesh.material.emissive.getHex()).toBe(0x4ee46f);
  });

  it('strips baked palette texture maps before applying runtime team colors', () => {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff });
    material.name = 'PaletteMaterial001';
    material.map = new THREE.Texture();
    material.emissiveMap = new THREE.Texture();

    const torso = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    torso.name = 'fairyTorso';
    const fairyRoot = new THREE.Group();
    fairyRoot.add(torso);

    recolorFairyMesh(fairyRoot, 0x4ee46f);

    expect(torso.material.map).toBe(null);
    expect(torso.material.emissiveMap).toBe(null);
    expect(torso.material.emissive.getHex()).toBe(0x4ee46f);
  });

  it('recolors unnamed lower wing meshes under wing groups', () => {
    const wingMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff });
    const wingGroup = new THREE.Group();
    wingGroup.name = 'fairyWingL';

    const lowerWingMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), wingMaterial);
    lowerWingMesh.name = 'lowerWingSegment';
    wingGroup.add(lowerWingMesh);

    const fairyRoot = new THREE.Group();
    fairyRoot.add(wingGroup);

    recolorFairyMesh(fairyRoot, 0xff6600);

    expect(lowerWingMesh.material.color.getHex()).not.toBe(0xffffff);
    expect(lowerWingMesh.material.emissive.getHex()).not.toBe(0xffffff);
  });
});