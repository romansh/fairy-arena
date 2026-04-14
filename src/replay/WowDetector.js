import { MULTIKILL_WINDOW, REPLAY_KILL_DURATION, REPLAY_MULTIKILL_DURATION, REPLAY_COOLDOWN } from '../constants.js';

export class WowDetector {
  constructor() {
    this._recentKills = [];
    this._lastReplayTime = -Infinity;
  }

  onKill(killer, victim, position) {
    const now = performance.now();
    this._recentKills.push({ killer, victim, position, time: now });
    // trim old — compact in place
    let w = 0;
    for (let i = 0; i < this._recentKills.length; i++) {
      if (now - this._recentKills[i].time < MULTIKILL_WINDOW) {
        this._recentKills[w++] = this._recentKills[i];
      }
    }
    this._recentKills.length = w;
  }

  check(playerFairy) {
    const now = performance.now();
    if (now - this._lastReplayTime < REPLAY_COOLDOWN) return null;

    let recentCount = 0;
    let lastKill = null;
    for (let i = 0; i < this._recentKills.length; i++) {
      const k = this._recentKills[i];
      if (k.killer === playerFairy && now - k.time < MULTIKILL_WINDOW) {
        recentCount++;
        lastKill = k;
      }
    }

    if (recentCount === 0) return null;

    // multi-kill
    if (recentCount >= 2) {
      this._lastReplayTime = now;
      return {
        type: 'multikill',
        count: recentCount,
        duration: REPLAY_MULTIKILL_DURATION,
        text: recentCount >= 3 ? 'TRIPLE KILL' : 'DOUBLE KILL',
        position: lastKill.position,
      };
    }

    return null;
  }

  reset() {
    this._recentKills = [];
  }
}
