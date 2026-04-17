/**
 * Scoring and records system.
 *
 * Points:
 * - 1 point per second alive (configurable)
 * - 3 points per enemy hit
 * - -5 points per friendly hit
 * - 50 points if a frozen bot is captured by cloud within freeze window
 *
 * Records stored in localStorage.
 */
const STORAGE_KEY = 'fairy-arena-records';
const MAX_RECORDS = 10;

export class ScoringSystem {
  constructor() {
    this.score = 0;
    this.roundTime = 0; // seconds
    this._pointsPerSec = 1;
    this._pointsPerHit = 3;
    this._friendlyFirePenalty = 5;
    this._pointsFreezeCapture = 50;
    this._frozenBots = new Map(); // botId -> expiryTime
    this.records = this._loadRecords();
  }

  resetRound(keepScore = true) {
    if (!keepScore) {
      this.score = 0;
    }
    this.roundTime = 0;
    this._frozenBots.clear();
  }

  resetSession() {
    this.resetRound(false);
  }

  update(dt) {
    this.roundTime += dt;
    this.score += this._pointsPerSec * dt;

    // Expire tracked frozen bots
    const now = performance.now();
    for (const [id, expiry] of this._frozenBots) {
      if (now > expiry) this._frozenBots.delete(id);
    }
  }

  onPlayerHitBot(bot, playerTeamId = 0) {
    const isFriendly = bot?.teamId === playerTeamId;
    const delta = isFriendly ? -this._friendlyFirePenalty : this._pointsPerHit;
    this.score += delta;
    // Track this frozen bot for cloud-capture bonus
    if (!isFriendly && bot.freezeTimer > 0) {
      this._frozenBots.set(bot.id, performance.now() + bot.freezeTimer * 1000);
    }
    return delta;
  }

  onBotCapturedByCloud(botId) {
    if (this._frozenBots.has(botId)) {
      this.score += this._pointsFreezeCapture;
      this._frozenBots.delete(botId);
      return true; // bonus
    }
    return false;
  }

  finishRound() {
    const entry = {
      score: Math.round(this.score),
      time: Math.round(this.roundTime * 10) / 10,
      date: Date.now(),
    };
    this.records.push(entry);
    this.records.sort((a, b) => b.score - a.score);
    if (this.records.length > MAX_RECORDS) this.records.length = MAX_RECORDS;
    this._saveRecords();
    return entry;
  }

  wouldSetRecord(score = this.score) {
    if (this.records.length < MAX_RECORDS) return true;
    return Math.round(score) > this.records[this.records.length - 1].score;
  }

  isNewRecord() {
    return this.wouldSetRecord(this.score);
  }

  getBestScore() {
    return this.records.length > 0 ? this.records[0].score : 0;
  }

  clearRecords() {
    this.records = [];
    this._saveRecords();
  }

  _loadRecords() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(data) ? data.slice(0, MAX_RECORDS) : [];
    } catch {
      return [];
    }
  }

  _saveRecords() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.records));
    } catch { /* quota exceeded — ignore */ }
  }
}
