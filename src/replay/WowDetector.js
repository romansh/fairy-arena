import { MULTIKILL_WINDOW, REPLAY_KILL_DURATION, REPLAY_MULTIKILL_DURATION, REPLAY_COOLDOWN } from '../constants.js';

export class WowDetector {
  constructor() {
    this._recentKills = [];
    this._lastReplayTime = 0;
  }

  onKill(killer, victim, position) {
    const now = performance.now();
    this._recentKills.push({ killer, victim, position, time: now });
    // trim old
    this._recentKills = this._recentKills.filter(k => now - k.time < MULTIKILL_WINDOW);
  }

  check(playerFairy) {
    const now = performance.now();
    if (now - this._lastReplayTime < REPLAY_COOLDOWN) return null;

    const recentPlayerKills = this._recentKills.filter(
      k => k.killer === playerFairy && now - k.time < MULTIKILL_WINDOW
    );

    if (recentPlayerKills.length === 0) return null;

    // multi-kill
    if (recentPlayerKills.length >= 2) {
      this._lastReplayTime = now;
      return {
        type: 'multikill',
        count: recentPlayerKills.length,
        duration: REPLAY_MULTIKILL_DURATION,
        text: recentPlayerKills.length >= 3 ? 'TRIPLE KILL' : 'DOUBLE KILL',
        position: recentPlayerKills[recentPlayerKills.length - 1].position,
      };
    }

    // clutch kill (low hp)
    const lastKill = recentPlayerKills[recentPlayerKills.length - 1];
    if (playerFairy.health > 0 && playerFairy.health < 15) {
      this._lastReplayTime = now;
      return {
        type: 'clutch',
        duration: REPLAY_KILL_DURATION,
        text: 'CLUTCH',
        position: lastKill.position,
      };
    }

    // normal kill
    this._lastReplayTime = now;
    return {
      type: 'kill',
      duration: REPLAY_KILL_DURATION,
      text: 'ELIMINATED',
      position: lastKill.position,
    };
  }

  reset() {
    this._recentKills = [];
  }
}
