import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { computeFairyGroundOffset, isLargeTransparentShellMesh } from '../src/assets/ModelLibrary.js';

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
});