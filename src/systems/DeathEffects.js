export function emitFairyDeathEffects(particles, fairy) {
  particles.emit('deathShard', fairy.position, {
    color: fairy.color,
    scale: 1.15,
  });
  particles.emit('deathCloud', fairy.position, {
    color: fairy.color,
    scale: 1.25,
  });
  particles.emit('killFlash', fairy.position, {
    scale: 1.15,
  });
}