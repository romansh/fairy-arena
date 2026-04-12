import { NECTAR_HEAL_RADIUS } from '../constants.js';
import { dist } from '../utils/math.js';

export class NectarSystem {
  update(entities, flowers, dt) {
    if (!flowers) return;
    const healEvents = [];

    for (const entity of entities) {
      if (entity.isDead || entity.health >= entity.maxHealth) continue;

      for (const flower of flowers) {
        if (flower.nectarReserve <= 0) continue;

        const d = dist(entity.position, flower.position);
        if (d > NECTAR_HEAL_RADIUS) continue;

        // calc heal rate based on approach speed (flare landing)
        const speed = entity.velocity ? entity.velocity.length() : 0;
        let healRate;
        if (speed < 3) healRate = 15;       // soft landing bonus
        else if (speed < 8) healRate = 10;   // normal
        else healRate = 5;                    // fast approach penalty

        const healAmount = healRate * dt;
        const consumed = Math.min(healAmount, flower.nectarReserve, entity.maxHealth - entity.health);
        if (consumed <= 0) continue;

        entity.heal(consumed);
        flower.nectarReserve -= consumed;
        if (flower.nectarReserve <= 0) {
          flower.isRecharging = true;
          flower.rechargeTimer = 0;
        }

        healEvents.push({ entity, flower, amount: consumed });
      }
    }

    return healEvents;
  }
}
