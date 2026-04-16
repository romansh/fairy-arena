import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CloudMonster } from '../src/entities/CloudMonster.js';

describe('CloudMonster targeting', () => {
  it('ignores invulnerable freshly spawned fairies as capture candidates', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);

    const player = {
      id: 1,
      type: 'player',
      isDead: false,
      isInvulnerable: true,
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(0, 10, 0),
    };

    const result = cloud.update(1 / 60, player, []);

    expect(result.consumedPlayer).toBe(false);
  });

  it('does not drift into tree obstacles while chasing a target', () => {
    const scene = { add() {}, remove() {} };
    const cloud = new CloudMonster(scene);
    cloud.position.set(0, 10, 0);
    cloud.velocity.set(0, 0, 0);

    const player = {
      id: 1,
      type: 'player',
      isDead: false,
      isInvulnerable: false,
      gameState: 'active',
      radius: 0.42,
      position: new THREE.Vector3(6, 10, 0),
    };

    const greenhouse = {
      group: {
        children: [
          {
            position: new THREE.Vector3(2.2, 0, 0),
            userData: { isObstacle: true, radius: 1.25 },
          },
        ],
      },
    };

    cloud.update(0.5, player, [], greenhouse);

    expect(Math.hypot(cloud.position.x - 2.2, cloud.position.z)).toBeGreaterThanOrEqual(2.9);
  });
});