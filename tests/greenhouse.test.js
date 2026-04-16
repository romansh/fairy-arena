import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createDomeMesh } from '../src/utils/ProceduralModels.js';

describe('Greenhouse dome', () => {
  it('has all glass panels', () => {
    // Generate dome procedurally by avoiding "loaded" GLTF
    globalThis.THREE = THREE; 
    // We mock createModelInstance to return null so it procedurally generates
    const dome = createDomeMesh(25, 1);
    
    let frames = 0;
    let panes = 0;
    dome.traverse((child) => {
      if (child.geometry && child.geometry.uuid) {
        // Just rough counting
        if (child.material && child.material.opacity === 0.18) {
          panes++;
        }
        if (child.material && child.material.color && child.material.color.getHex() === 0x8899a6) {
          frames++;
        }
      }
    });
    
    // There should be equal panes and frames 
    // (excluding the inner shells which are big shapes)
    expect(panes).toBeGreaterThan(0);
    // Actually inner shells use the same glassMat! So panes > frames
    // We can count groups. A hex cell is a group with 2 children: frame and pane.
    let cellGroups = 0;
    let fullCells = 0;
    dome.children.forEach(child => {
      if (child.type === 'Group') {
         cellGroups++;
         if (child.children.length === 2) fullCells++;
      }
    });
    expect(fullCells).toBe(cellGroups);
  });

  it('uses an open ring wall at the base instead of a solid raised floor cap', () => {
    const dome = createDomeMesh(25, 1);
    const baseWall = dome.getObjectByName('domeBaseWall');

    expect(baseWall).toBeTruthy();
    expect(baseWall.geometry.parameters.openEnded).toBe(true);
  });
});
