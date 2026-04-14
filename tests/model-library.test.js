import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { isLargeTransparentShellMesh } from '../src/assets/ModelLibrary.js';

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
});