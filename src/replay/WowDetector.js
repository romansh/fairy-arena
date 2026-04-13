import { MULTIKILL_WINDOW, REPLAY_KILL_DURATION, REPLAY_MULTIKILL_DURATION, REPLAY_COOLDOWN } from '../constants.js';

export class WowDetector {
  constructor() {
    this._recentKills = [];
    this._lastReplayTime = 0;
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

    // clutch kill (low hp)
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
