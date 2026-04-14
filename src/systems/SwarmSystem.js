import * as THREE from 'three';
import { SWARM_TETHER_RADIUS } from '../constants.js';

export class SwarmSystem {
  constructor() {
  }
  
  update(player, bots, dt) {
    if (player.isDead) return;

    for (let e of bots) {
      if (e.gameState === 'stunned') {
        const dist = player.position.distanceTo(e.position);
        if (dist < SWARM_TETHER_RADIUS) {
          e.gameState = 'tethered';
          // Find the last node in the tail
          let leader = player.tail.length > 0 ? player.tail[player.tail.length - 1] : player;
          
          e.leader = leader;
          player.tail.push(e);
          
          // Heal the player slightly upon collecting
          player.health = Math.min(100, player.health + 15);
        }
      }
    }
    
    // Update tethered physics 
    for (let e of player.tail) {
      if (!e.leader) continue;
      
      const targetPos = e.leader.position;
      const toTarget = new THREE.Vector3().subVectors(targetPos, e.position);
      const dist = toTarget.length();
      
      // Pull force if they fall behind
      if (dist > 3.0) {
        toTarget.normalize();
        const factor = (dist - 3.0);
        e.velocity.addScaledVector(toTarget, factor * dt * 25.0);
      }
    }
  }
}
