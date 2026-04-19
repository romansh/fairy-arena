import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { SpawnSystem } from '../src/arena/SpawnSystem.js';

describe('SpawnSystem', () => {
  it('avoids flowers and obstacle plants when selecting a spawn', () => {
    const system = new SpawnSystem();
    system.init([
      new THREE.Vector3(0, 6, 0),
      new THREE.Vector3(12, 6, 0),
    ]);

    const arena = {
      flowers: {
        getFlowers() {
          return [
            {
              mesh: { position: new THREE.Vector3(0, 0, 0) },
              collisionRadius: 2.0,
              collisionBaseRadius: 1.0,
            },
          ];
        },
      },
      group: {
        children: [
          {
            position: new THREE.Vector3(1.5, 0, 0),
            userData: { isObstacle: true, radius: 1.4 },
          },
        ],
      },
    };

    const spawn = system.selectSpawn([], [], arena);

    expect(spawn.x).toBe(12);
    expect(spawn.z).toBe(0);
  });

  it('prefers a different altitude lane when nearby airspace is already crowded', () => {
    const system = new SpawnSystem();
    system.init([
      new THREE.Vector3(0, 12, 0),
      new THREE.Vector3(0, 4.5, 0),
    ]);

    const spawn = system.selectSpawn([
      {
        isDead: false,
        position: new THREE.Vector3(2, 11.6, 1),
      },
    ], [], null);

    expect(spawn.y).toBeLessThan(6);
  });
});