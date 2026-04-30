function getAudioCtx() {
  if (typeof window !== 'undefined') {
    return window.AudioContext || window.webkitAudioContext;
  }
  return null;
}

export class Audio {
  constructor() {
    this._ctx = null;
    this._master = null;
    this._masterVolume = 1.0;
    this._initialized = false;
    this._proceduralBuffers = {};
    this._assetBuffers = {};
    this._assetManifestPromise = null;
    this._loops = {};
    this._musicState = 'none';
    this._deferredSoundQueue = [];
    this._deferredSoundTimer = null;
    this._fadeStopTimers = {};
    this._pendingReadyActions = [];
  }

  init() {
    if (this._initialized) return;
    const Ctx = getAudioCtx();
    if (!Ctx) return;
    this._ctx = new Ctx();
    this._master = this._ctx.createGain();
    this._master.gain.value = this._masterVolume;
    this._master.connect(this._ctx.destination);
    this._generateCoreSounds();
    this._scheduleDeferredSoundGeneration();
    this._initialized = true;
    this._assetManifestPromise = this.loadAssetManifest().catch(() => null);
  }

  async resume() {
    if (!this._ctx) return false;

    try {
      if (this._ctx.state !== 'running' && typeof this._ctx.resume === 'function') {
        await this._ctx.resume();
      }
    } catch {
      return false;
    }

    if (this.isReady) {
      this._flushPendingReadyActions();
      return true;
    }

    return false;
  }

  async suspend() {
    if (!this._ctx) return false;

    try {
      if (this._ctx.state !== 'suspended' && typeof this._ctx.suspend === 'function') {
        await this._ctx.suspend();
      }
    } catch {
      return false;
    }

    return this._ctx.state === 'suspended';
  }

  get isReady() {
    return !!this._ctx && this._ctx.state === 'running';
  }

  _runWhenReady(action) {
    if (typeof action !== 'function' || !this._ctx) return false;
    if (this.isReady) {
      action();
      return true;
    }
    this._pendingReadyActions.push(action);
    return false;
  }

  _flushPendingReadyActions() {
    if (!this.isReady || this._pendingReadyActions.length === 0) return;
    const pendingActions = this._pendingReadyActions.splice(0, this._pendingReadyActions.length);
    for (const action of pendingActions) {
      try {
        action();
      } catch {
        // Ignore one-off playback failures during unlock flush.
      }
    }
  }

  _generateCoreSounds() {
    this._proceduralBuffers.thrust = this._makeNoiseBurst(0.08, 2000, 4000);
    this._proceduralBuffers.charge = this._makeSineSweep(0.3, 220, 880);
    this._proceduralBuffers.shoot = this._makeShoot();
    this._proceduralBuffers.shootSupport = this._makeShootSupport();
    this._proceduralBuffers.shootFlak = this._makeShootFlak();
    this._proceduralBuffers.glassRing = this._makeGlassRing();
    this._proceduralBuffers.explosion = this._makeExplosion();
    this._proceduralBuffers.hit = this._makeImpact(0.1, 800);
    this._proceduralBuffers.damage = this._makeImpact(0.15, 300);
    this._proceduralBuffers.pain = this._makePain();
    this._proceduralBuffers.water = this._makeSizzle();
    this._proceduralBuffers.nectar = this._makeChime();
    this._proceduralBuffers.stall = this._makeStallBeep();
    this._proceduralBuffers.kill = this._makeKillFanfare();
    this._proceduralBuffers.cloudBeep = this._makeCloudBeep();
    this._proceduralBuffers.cloudDrone = this._makeCloudDrone();
    this._proceduralBuffers.cloudBreath = this._makeCloudBreath();
    this._proceduralBuffers.capture = this._makeCaptureSound();
    this._proceduralBuffers.uiWhoosh = this._makeUiWhoosh();
    this._proceduralBuffers.uiClick = this._makeUiClick();
    this._proceduralBuffers.uiPop = this._makeUiPop();
    this._proceduralBuffers.music = null;
    this._proceduralBuffers.musicGameplay = null;
    this._proceduralBuffers.musicPause = null;
    this._proceduralBuffers.musicVictory = null;
  }

  _scheduleDeferredSoundGeneration() {
    if (typeof setTimeout !== 'function') {
      this._ensureSoundBuffer('musicGameplay');
      this._ensureSoundBuffer('musicPause');
      this._ensureSoundBuffer('musicVictory');
      return;
    }

    this._deferredSoundQueue = ['musicGameplay', 'musicPause', 'musicVictory'];
    if (this._deferredSoundTimer) return;
    this._deferredSoundTimer = setTimeout(() => this._drainDeferredSoundQueue(), 0);
  }

  _drainDeferredSoundQueue() {
    this._deferredSoundTimer = null;
    if (!this._ctx) {
      this._deferredSoundQueue.length = 0;
      return;
    }
    const nextId = this._deferredSoundQueue.shift();
    if (!nextId) return;
    this._ensureSoundBuffer(nextId);
    if (this._deferredSoundQueue.length > 0 && typeof setTimeout === 'function') {
      this._deferredSoundTimer = setTimeout(() => this._drainDeferredSoundQueue(), 0);
    }
  }

  _ensureSoundBuffer(id) {
    if (this._resolveBuffer(id)) return true;
    if (!this._ctx) return false;

    if (id === 'musicGameplay') {
      this._proceduralBuffers.musicGameplay = this._makeGameplayMusic();
      this._proceduralBuffers.music = this._proceduralBuffers.musicGameplay;
      return true;
    }
    if (id === 'musicPause') {
      this._proceduralBuffers.musicPause = this._makePauseMusic();
      return true;
    }
    if (id === 'musicVictory') {
      this._proceduralBuffers.musicVictory = this._makeVictoryMarch();
      return true;
    }
    return false;
  }

  _resolveBuffer(id) {
    return this._assetBuffers[id] ?? this._proceduralBuffers[id] ?? null;
  }

  _resolveAssetUrl(rawUrl, manifestUrl = '/audio/manifest.json') {
    if (typeof rawUrl !== 'string') return null;
    const candidate = rawUrl.trim();
    if (!candidate) return null;

    const fallbackOrigin = 'http://localhost';
    const runtimeOrigin = globalThis?.location?.origin ?? fallbackOrigin;
    let resolved;
    try {
      const base = new URL(manifestUrl, runtimeOrigin);
      resolved = new URL(candidate, base);
    } catch {
      return candidate;
    }

    // Local development manifests often contain localhost absolute URLs.
    // In production builds we still want to request the same path on current origin.
    if (resolved.hostname === 'localhost' || resolved.hostname === '127.0.0.1') {
      return `${resolved.pathname}${resolved.search}${resolved.hash}`;
    }

    if (resolved.origin === runtimeOrigin) {
      return `${resolved.pathname}${resolved.search}${resolved.hash}`;
    }

    return resolved.toString();
  }

  async loadAssetManifest(manifestUrl = '/audio/manifest.json') {
    if (!this._ctx || typeof fetch !== 'function') return { loaded: 0, failed: 0 };

    let response;
    try {
      response = await fetch(manifestUrl, { cache: 'no-store' });
    } catch {
      return { loaded: 0, failed: 0 };
    }
    if (!response?.ok) return { loaded: 0, failed: 0 };

    let manifest;
    try {
      manifest = await response.json();
    } catch {
      return { loaded: 0, failed: 0 };
    }

    const sounds = manifest?.sounds ?? manifest ?? {};
    const entries = Object.entries(sounds).filter(([, url]) => typeof url === 'string' && url.length > 0);
    if (entries.length === 0) return { loaded: 0, failed: 0 };

    let loaded = 0;
    let failed = 0;
    const resolvedManifestUrl = response.url || manifestUrl;
    for (const [id, url] of entries) {
      try {
        const resolvedUrl = this._resolveAssetUrl(url, resolvedManifestUrl);
        if (!resolvedUrl) {
          failed++;
          continue;
        }
        const buffer = await this._decodeAssetBuffer(resolvedUrl);
        if (buffer) {
          this._assetBuffers[id] = buffer;
          loaded++;
        } else {
          failed++;
        }
      } catch {
        failed++;
      }
    }

    return { loaded, failed };
  }

  async _decodeAssetBuffer(url) {
    if (!this._ctx || typeof fetch !== 'function') return null;
    const response = await fetch(url, { cache: 'force-cache' });
    if (!response.ok) return null;
    const binary = await response.arrayBuffer();
    if (typeof this._ctx.decodeAudioData !== 'function') return null;

    if (this._ctx.decodeAudioData.length >= 2) {
      return new Promise((resolve, reject) => {
        this._ctx.decodeAudioData(binary, resolve, reject);
      });
    }
    return this._ctx.decodeAudioData(binary);
  }

  play(id, volume = 1) {
    const buffer = this._resolveBuffer(id);
    if (!this._ctx || !buffer) return;
    this._runWhenReady(() => {
      const readyBuffer = this._resolveBuffer(id);
      if (!this.isReady || !readyBuffer) return;
      const src = this._ctx.createBufferSource();
      src.buffer = readyBuffer;
      const gain = this._ctx.createGain();
      gain.gain.value = volume;
      src.connect(gain).connect(this._master);
      src.start();
    });
  }

  /**
   * Play a sound with volume attenuated by distance.
   * @param {string} id Sound identifier
   * @param {number} baseVolume Base volume at zero distance
   * @param {number} distance Distance from the listener
   * @param {number} maxDist Distance at which sound is inaudible (default 50)
   */
  playAtDistance(id, baseVolume, distance, maxDist = 50) {
    // Smoothstep rolloff: louder than quadratic at close range, same midpoint,
    // gradual tail rather than abrupt cut-off. Sounds more natural in an arena.
    const t = Math.max(0, 1 - distance / maxDist);
    const attenuation = t * t * (3 - 2 * t);
    const vol = baseVolume * attenuation;
    if (vol > 0.01) this.play(id, vol);
  }

  playShootStyle(style = 'classic', volumeScale = 1) {
    const vol = Math.max(0.05, Math.min(2.5, Number.isFinite(volumeScale) ? volumeScale : 1));
    const leadBuffer = style === 'flak' ? 'shootFlak' : 'shoot';
    const tailBuffer = style === 'flak' ? 'shootSupport' : 'shootSupport';
    const burstVolumes = style === 'flak'
      ? [0.34, 0.28, 0.26, 0.24]
      : [0.3, 0.2, 0.18, 0.16];
    const supportVolumes = style === 'flak'
      ? [0.02, 0.015, 0.014, 0.013]
      : [0.03, 0.06, 0.05, 0.04];
    const delays = style === 'flak'
      ? [0, 0.078, 0.156, 0.234]
      : [0, 0.05, 0.105, 0.16];

    for (let i = 0; i < burstVolumes.length; i++) {
      const trigger = () => {
        if (i === 0) {
          this.play(leadBuffer, burstVolumes[i] * vol);
          this.play('shootSupport', supportVolumes[i] * vol);
          return;
        }
        this.play(tailBuffer, burstVolumes[i] * vol);
        this.play('shootSupport', supportVolumes[i] * vol);
      };
      if (delays[i] <= 0 || typeof setTimeout !== 'function') {
        trigger();
      } else {
        setTimeout(trigger, Math.round(delays[i] * 1000));
      }
    }
  }

  playLoop(id, volume = 0.3) {
    const buffer = this._resolveBuffer(id);
    if (!this._ctx || !buffer) return;
    this._runWhenReady(() => {
      const readyBuffer = this._resolveBuffer(id);
      if (!this.isReady || !readyBuffer || this._loops[id]) return;
      const src = this._ctx.createBufferSource();
      src.buffer = readyBuffer;
      src.loop = true;
      const gain = this._ctx.createGain();
      gain.gain.value = volume;
      src.connect(gain).connect(this._master);
      src.start();
      this._loops[id] = { src, gain };
    });
  }

  stopLoop(id) {
    if (this._loops[id]) {
      this._loops[id].src.stop();
      delete this._loops[id];
    }
  }

  _resolveMusicLoopId(state = 'none') {
    if (state === 'gameplay') return 'musicGameplay';
    if (state === 'pause') return 'musicPause';
    if (state === 'victory') return 'musicVictory';
    return null;
  }

  _getMusicVolumeForState(state = 'none', volumeScale = 1) {
    const clampedScale = Math.max(0.1, Math.min(1.6, Number.isFinite(volumeScale) ? volumeScale : 1));
    // Keep gameplay/pause states for flow logic, but leave them effectively silent.
    if (state === 'gameplay') return 0.0001;
    if (state === 'pause') return 0.0001;
    if (state === 'victory') return 0.18 * clampedScale;
    return 0;
  }

  setMusicState(state = 'none', options = {}) {
    const nextState = state === 'gameplay' || state === 'pause' || state === 'victory' ? state : 'none';
    const fadeTime = Math.max(0, Number.isFinite(options.fadeTime) ? options.fadeTime : 0.2);
    const volumeScale = Number.isFinite(options.volumeScale) ? options.volumeScale : 1;

    if (!this._ctx) {
      this._musicState = nextState;
      return;
    }

    if (!this.isReady) {
      this._musicState = nextState;
      this._runWhenReady(() => {
        this.setMusicState(nextState, options);
      });
      return;
    }

    const prevLoopId = this._resolveMusicLoopId(this._musicState);
    const nextLoopId = this._resolveMusicLoopId(nextState);
    if (prevLoopId === nextLoopId && nextLoopId) {
      const currentLoop = this._loops[nextLoopId];
      if (currentLoop?.gain?.gain) {
        const now = this._ctx.currentTime;
        const targetVolume = this._getMusicVolumeForState(nextState, volumeScale);
        currentLoop.gain.gain.cancelScheduledValues(now);
        currentLoop.gain.gain.setValueAtTime(currentLoop.gain.gain.value, now);
        currentLoop.gain.gain.linearRampToValueAtTime(targetVolume, now + Math.max(0.02, fadeTime));
      }
      this._musicState = nextState;
      return;
    }

    if (nextLoopId) this._ensureSoundBuffer(nextLoopId);

    const now = this._ctx.currentTime;
    if (prevLoopId && this._loops[prevLoopId]?.gain?.gain) {
      const prevLoop = this._loops[prevLoopId];
      const prevGain = this._loops[prevLoopId].gain.gain;
      prevGain.cancelScheduledValues(now);
      prevGain.setValueAtTime(prevGain.value, now);
      prevGain.linearRampToValueAtTime(0.0001, now + Math.max(0.02, fadeTime));

      if (this._fadeStopTimers[prevLoopId]) {
        clearTimeout(this._fadeStopTimers[prevLoopId]);
      }
      if (typeof setTimeout === 'function') {
        this._fadeStopTimers[prevLoopId] = setTimeout(() => {
          if (this._loops[prevLoopId] === prevLoop) {
            this.stopLoop(prevLoopId);
          }
          delete this._fadeStopTimers[prevLoopId];
        }, Math.ceil(Math.max(0.02, fadeTime) * 1000) + 24);
      }
    }

    if (nextLoopId) {
      const targetVolume = this._getMusicVolumeForState(nextState, volumeScale);
      this.playLoop(nextLoopId, 0.0001);
      const loop = this._loops[nextLoopId];
      if (loop?.gain?.gain) {
        const nextGain = loop.gain.gain;
        nextGain.cancelScheduledValues(now);
        nextGain.setValueAtTime(Math.max(0.0001, nextGain.value), now);
        nextGain.linearRampToValueAtTime(targetVolume, now + Math.max(0.02, fadeTime));
      }
    }

    this._musicState = nextState;
  }

  stopAllMusic(fadeTime = 0.12) {
    this.setMusicState('none', { fadeTime });
  }

  updateCloudDrone(distance = Infinity, aggression = 0, active = true) {
    if (!active || !this.isReady) {
      this.stopCloudDrone();
      return;
    }
    if (!this._loops.cloudDrone) {
      this.playLoop('cloudDrone', 0.1);
    }
    const loop = this._loops.cloudDrone;
    if (!loop?.gain) return;
    const baseVolume = Math.min(0.7, Math.max(0.1, 1 / (distance + 1)));
    const pulse = 1 + Math.sin(performance.now() * 0.0188495559) * 0.15 * Math.max(0, aggression);
    loop.gain.gain.value = baseVolume * pulse;
  }

  stopCloudDrone() {
    this.stopLoop('cloudDrone');
  }

  setMasterVolume(v) {
    const numeric = Number(v);
    if (Number.isFinite(numeric)) {
      this._masterVolume = Math.min(2, Math.max(0, numeric));
    }
    if (this._master) this._master.gain.value = this._masterVolume;
  }

  // --- Sound generators ---

  _createBuffer(duration, fn) {
    const sr = this._ctx.sampleRate;
    const length = Math.floor(sr * duration);
    const buf = this._ctx.createBuffer(1, length, sr);
    const data = buf.getChannelData(0);
    fn(data, sr, length);
    return buf;
  }

  _makeNoiseBurst(dur, loFreq, hiFreq) {
    return this._createBuffer(dur, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        d[i] = (Math.random() * 2 - 1) * (1 - t) * 0.5;
      }
    });
  }

  _makeSineSweep(dur, f1, f2) {
    return this._createBuffer(dur, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const freq = f1 + (f2 - f1) * t;
        d[i] = Math.sin(2 * Math.PI * freq * i / sr) * (1 - t * 0.5) * 0.3;
      }
    });
  }

  _makeShoot() {
    return this._createBuffer(0.2, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.exp(-t * 4.8);
        const attack = t < 0.03 ? (t / 0.03) : 1;
        const freq = 620 - 420 * t;
        const brightBody = Math.sin(2 * Math.PI * freq * i / sr) * 0.34 * env;
        const lowThunk = Math.sin(2 * Math.PI * (96 - 28 * t) * i / sr) * 0.3 * attack * Math.exp(-t * 10.2);
        const noise = (Math.random() * 2 - 1) * 0.24 * Math.exp(-t * 7.4);
        const sample = brightBody + lowThunk + noise;
        d[i] = Math.max(-1, Math.min(1, sample));
      }
    });
  }

  _makeShootSupport() {
    return this._createBuffer(0.14, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const attack = t < 0.032 ? (t / 0.032) : 1;
        const thunk = Math.sin(2 * Math.PI * (78 - 22 * t) * i / sr) * 0.56 * attack * Math.exp(-t * 8.9);
        const body = Math.sin(2 * Math.PI * (112 - 38 * t) * i / sr) * 0.34 * Math.exp(-t * 5.3);
        const sub = Math.sin(2 * Math.PI * (55 - 17 * t) * i / sr) * 0.26 * Math.exp(-t * 6.4);
        const click = Math.sin(2 * Math.PI * (640 - 120 * t) * i / sr) * 0.05 * Math.exp(-t * 14);
        const sample = thunk + body + sub + click;
        d[i] = Math.max(-1, Math.min(1, sample));
      }
    });
  }

  _makeShootFlak() {
    return this._createBuffer(0.16, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const attack = t < 0.028 ? (t / 0.028) : 1;
        const env = Math.exp(-t * 6.9);
        const transient = (Math.random() * 2 - 1) * 0.22 * attack * Math.exp(-t * 16);
        const sub = Math.sin(2 * Math.PI * (92 - t * 16) * i / sr) * 0.22 * Math.exp(-t * 5.8);
        const lowThunk = Math.sin(2 * Math.PI * (118 - t * 28) * i / sr) * 0.44 * env;
        const lowBody = Math.sin(2 * Math.PI * (176 - t * 42) * i / sr) * 0.32 * env;
        const clangA = Math.sin(2 * Math.PI * (316 - t * 28) * i / sr) * 0.18 * Math.exp(-t * 5.9);
        const clangB = Math.sin(2 * Math.PI * (476 - t * 52) * i / sr) * 0.15 * Math.exp(-t * 6.1);
        const metalRingA = Math.sin(2 * Math.PI * (682 - t * 80) * i / sr) * 0.11 * Math.exp(-t * 7.8);
        const metalRingB = Math.sin(2 * Math.PI * (1040 - t * 170) * i / sr) * 0.08 * Math.exp(-t * 8.8);
        const clickA = Math.sin(2 * Math.PI * (2740 - t * 420) * i / sr) * 0.04 * Math.exp(-t * 19);
        const clickB = Math.sin(2 * Math.PI * (3960 - t * 620) * i / sr) * 0.028 * Math.exp(-t * 22);
        const tailNoise = (Math.random() * 2 - 1) * 0.04 * Math.exp(-t * 3.4);
        const sample = transient + sub + lowThunk + lowBody + clangA + clangB + metalRingA + metalRingB + clickA + clickB + tailNoise;
        d[i] = Math.max(-1, Math.min(1, sample));
      }
    });
  }

  _makeGlassRing() {
    return this._createBuffer(0.22, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const attack = t < 0.004 ? (t / 0.004) : 1;
        const transient = (Math.random() * 2 - 1) * 0.12 * attack * Math.exp(-t * 60);
        // inharmonic metallic partials — classic glass/bell zing
        const r1 = Math.sin(2 * Math.PI * 1740 * i / sr) * 0.22 * Math.exp(-t * 9.5);
        const r2 = Math.sin(2 * Math.PI * 2630 * i / sr) * 0.18 * Math.exp(-t * 11.2);
        const r3 = Math.sin(2 * Math.PI * 3810 * i / sr) * 0.12 * Math.exp(-t * 14.0);
        const r4 = Math.sin(2 * Math.PI * 5290 * i / sr) * 0.07 * Math.exp(-t * 18.0);
        const r5 = Math.sin(2 * Math.PI * 7140 * i / sr) * 0.04 * Math.exp(-t * 24.0);
        // low body click
        const body = Math.sin(2 * Math.PI * (480 - t * 60) * i / sr) * 0.14 * Math.exp(-t * 7.2);
        const sample = transient + body + r1 + r2 + r3 + r4 + r5;
        d[i] = Math.max(-1, Math.min(1, sample));
      }
    });
  }

  _makeExplosion() {
    return this._createBuffer(0.5, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const noise = (Math.random() * 2 - 1);
        const low = Math.sin(2 * Math.PI * 80 * i / sr) * 0.6;
        const env = Math.exp(-t * 5);
        d[i] = (noise * 0.5 + low) * env * 0.7;
      }
    });
  }

  _makeImpact(dur, freq) {
    return this._createBuffer(dur, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        d[i] = Math.sin(2 * Math.PI * freq * i / sr) * (1 - t) * 0.5;
      }
    });
  }

  _makePain() {
    return this._createBuffer(0.22, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const tone = Math.sin(2 * Math.PI * (420 - t * 130) * i / sr) * 0.28;
        const overtone = Math.sin(2 * Math.PI * (760 - t * 200) * i / sr) * 0.12;
        const rasp = (Math.random() * 2 - 1) * 0.06 * (1 - t);
        d[i] = (tone + overtone + rasp) * Math.exp(-t * 3.8);
      }
    });
  }

  _makeSizzle() {
    return this._createBuffer(0.3, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const noise = (Math.random() * 2 - 1) * 0.3;
        const hi = Math.sin(2 * Math.PI * 6000 * i / sr) * 0.1 * (1 - t);
        d[i] = (noise + hi) * (1 - t * 0.7);
      }
    });
  }

  _makeChime() {
    return this._createBuffer(0.4, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const f1 = Math.sin(2 * Math.PI * 1200 * i / sr) * 0.3;
        const f2 = Math.sin(2 * Math.PI * 1800 * i / sr) * 0.2;
        const f3 = Math.sin(2 * Math.PI * 2400 * i / sr) * 0.1;
        d[i] = (f1 + f2 + f3) * Math.exp(-t * 4);
      }
    });
  }

  _makeStallBeep() {
    return this._createBuffer(0.15, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // square wave
        d[i] = (Math.sin(2 * Math.PI * 1000 * i / sr) > 0 ? 0.3 : -0.3) * (t < 0.9 ? 1 : (1 - (t - 0.9) / 0.1));
      }
    });
  }

  _makeKillFanfare() {
    return this._createBuffer(0.5, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const note1 = Math.sin(2 * Math.PI * 523 * i / sr) * 0.3;
        const note2 = Math.sin(2 * Math.PI * 659 * i / sr) * 0.25;
        const note3 = Math.sin(2 * Math.PI * 784 * i / sr) * 0.2;
        const env = t < 0.1 ? t / 0.1 : Math.exp(-(t - 0.1) * 3);
        d[i] = (note1 + note2 + note3) * env;
      }
    });
  }

  _makeGameplayMusic() {
    const dur = 8;
    return this._createBuffer(dur, (d, sr, len) => {
      const bpm = 166;
      const beatLen = sr * 60 / bpm;
      const sixteenth = beatLen / 4;
      const halfBeat = beatLen / 2;
      const kickPattern =  [1,0,0,0, 0,0,1,0, 1,0,0,0, 0,0,0,0];
      const snarePattern = [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0];
      const hatPattern =   [0,1,1,0, 0,1,1,0, 0,1,1,0, 0,1,1,1];
      const ghostPattern = [0,0,0,1, 0,0,1,0, 0,0,0,1, 0,1,0,0];
      const bassNotes = [55, 55, 58.27, 55, 46.25, 46.25, 49, 49,
                         55, 55, 58.27, 55, 61.74, 61.74, 49, 49,
                         55, 55, 58.27, 58.27, 46.25, 46.25, 49, 49,
                         55, 55, 61.74, 61.74, 65.41, 58.27, 55, 49];
      const stabNotes = [261.63, 311.13, 392.0, 466.16];
      const stabPattern = [0,0,0,0, 0,0,1,0, 0,0,0,0, 0,0,1,0,
                           0,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,1];

      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const sampleInBar = i % (beatLen * 4);
        const stepIdx = Math.floor(sampleInBar / sixteenth) % 16;
        const stepPhase = (sampleInBar % sixteenth) / sixteenth;
        const barIdx = Math.floor(i / (beatLen * 4)) % 4;
        const globalStep = barIdx * 16 + stepIdx;
        const bassIdx = globalStep % bassNotes.length;
        const localStepTime = sampleInBar % sixteenth;

        let sample = 0;

        if (kickPattern[stepIdx]) {
          const kickT = stepPhase;
          const kickFreq = 138 - 92 * kickT;
          const kickEnv = Math.exp(-kickT * 15);
          sample += Math.sin(2 * Math.PI * kickFreq * localStepTime / sr) * 0.23 * kickEnv;
          sample += Math.sin(2 * Math.PI * 48 * localStepTime / sr) * 0.14 * Math.exp(-kickT * 7.2);
        }

        if (snarePattern[stepIdx]) {
          const snareT = stepPhase;
          const snareEnv = Math.exp(-snareT * 10.5);
          const noise = (Math.random() * 2 - 1) * 0.13 * snareEnv;
          const snareBody = Math.sin(2 * Math.PI * 198 * localStepTime / sr) * 0.11 * snareEnv;
          const snap = Math.sin(2 * Math.PI * 1420 * localStepTime / sr) * 0.035 * Math.exp(-snareT * 24);
          sample += noise + snareBody + snap;
        }

        if (ghostPattern[stepIdx]) {
          const gT = stepPhase;
          const gEnv = Math.exp(-gT * 18);
          sample += (Math.random() * 2 - 1) * 0.045 * gEnv;
          sample += Math.sin(2 * Math.PI * 200 * localStepTime / sr) * 0.03 * gEnv;
        }

        if (hatPattern[stepIdx]) {
          const hatT = stepPhase;
          const hatEnv = Math.exp(-hatT * (stepIdx % 4 === 1 ? 22 : 30));
          sample += (Math.random() * 2 - 1) * 0.055 * hatEnv;
        }

        if (stepIdx % 2 === 1) {
          const shuffleT = ((sampleInBar + halfBeat * 0.18) % halfBeat) / halfBeat;
          sample += (Math.random() * 2 - 1) * 0.018 * Math.exp(-shuffleT * 20);
        }

        const bassFreq = bassNotes[bassIdx];
        const bassPhaseVal = (bassFreq * i / sr) % 1;
        const bassSaw = (bassPhaseVal * 2 - 1);
        const bassSub = Math.sin(2 * Math.PI * bassFreq * 0.5 * i / sr);
        const bassEnvStep = 0.72 + 0.28 * Math.exp(-stepPhase * 3.2);
        sample += (bassSaw * 0.038 + bassSub * 0.085) * bassEnvStep;

        const padFreq1 = 174.61;
        const padFreq2 = 233.08;
        const padFreq3 = 261.63;
        const padSwell = 0.52 + 0.48 * Math.sin(t * Math.PI * 2 / dur);
        const pad = (
          Math.sin(2 * Math.PI * padFreq1 * i / sr) * 0.01 +
          Math.sin(2 * Math.PI * (padFreq2 + Math.sin(t * 1.4) * 1.4) * i / sr) * 0.008 +
          Math.sin(2 * Math.PI * (padFreq3 - Math.cos(t * 1.1) * 1.2) * i / sr) * 0.006
        ) * padSwell;
        sample += pad;

        const stabIdx = globalStep % stabPattern.length;
        if (stabPattern[stabIdx]) {
          const stabT = stepPhase;
          const stabEnv = Math.exp(-stabT * 7.5) * 0.42;
          for (const freq of stabNotes) {
            sample += Math.sin(2 * Math.PI * freq * localStepTime / sr + freq * 0.003) * 0.028 * stabEnv;
          }
        }

        d[i] = Math.tanh(sample * 1.38) * 0.74;
      }
    });
  }

  _makePauseMusic() {
    const dur = 8;
    return this._createBuffer(dur, (d, sr, len) => {
      const bpm = 122;
      const beatLen = sr * 60 / bpm;
      const eighth = beatLen / 2;
      const chordRoots = [130.81, 155.56, 174.61, 196.0];

      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const barPhase = (i % (beatLen * 4)) / (beatLen * 4);
        const step = Math.floor((i % (beatLen * 4)) / eighth) % 8;
        const chord = chordRoots[Math.floor(i / (beatLen * 8)) % chordRoots.length];
        const pulse = Math.exp(-((i % eighth) / eighth) * 7.5);

        const square = Math.sign(Math.sin(2 * Math.PI * chord * t)) * 0.032;
        const triangle = (2 / Math.PI) * Math.asin(Math.sin(2 * Math.PI * (chord * 0.5) * t)) * 0.048;
        const pad = Math.sin(2 * Math.PI * (chord * 1.5 + Math.sin(t * 0.8) * 0.8) * t) * 0.022;
        const pluck = step % 2 === 0
          ? Math.sin(2 * Math.PI * chord * 2 * t) * pulse * 0.05
          : 0;
        const shimmer = (Math.random() * 2 - 1) * 0.008 * (0.45 + 0.55 * Math.sin(barPhase * Math.PI * 2));

        const sample = square + triangle + pad + pluck + shimmer;
        d[i] = Math.tanh(sample * 1.08) * 0.56;
      }
    });
  }

  _makeVictoryMarch() {
    const dur = 6;
    return this._createBuffer(dur, (d, sr, len) => {
      const bpm = 148;
      const beatLen = sr * 60 / bpm;
      const sixteenth = beatLen / 4;
      const marchNotes = [261.63, 329.63, 392.0, 523.25, 392.0, 329.63, 293.66, 261.63];
      const bassNotes = [130.81, 146.83, 164.81, 196.0, 174.61, 164.81, 146.83, 130.81];

      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const step = Math.floor(i / sixteenth) % marchNotes.length;
        const localT = (i % sixteenth) / sixteenth;
        const beatPhase = (i % beatLen) / beatLen;

        const leadFreq = marchNotes[step];
        const bassFreq = bassNotes[step];
        const leadEnv = Math.exp(-localT * 6.4);
        const bassEnv = Math.exp(-localT * 3.4);

        const leadSquare = Math.sign(Math.sin(2 * Math.PI * leadFreq * t)) * 0.14 * leadEnv;
        const leadHarmonic = Math.sin(2 * Math.PI * leadFreq * 2 * t) * 0.06 * leadEnv;
        const bassSaw = (((bassFreq * t) % 1) * 2 - 1) * 0.08 * bassEnv;
        const bassSub = Math.sin(2 * Math.PI * bassFreq * 0.5 * t) * 0.12 * bassEnv;

        const snareHit = beatPhase > 0.48 && beatPhase < 0.56
          ? (Math.random() * 2 - 1) * 0.06 * Math.exp(-Math.abs(beatPhase - 0.5) * 55)
          : 0;
        const kick = beatPhase < 0.15
          ? Math.sin(2 * Math.PI * (86 - beatPhase * 44) * (i % beatLen) / sr) * 0.16 * Math.exp(-beatPhase * 14)
          : 0;

        const sample = leadSquare + leadHarmonic + bassSaw + bassSub + snareHit + kick;
        d[i] = Math.tanh(sample * 1.26) * 0.72;
      }
    });
  }

  _makeMusic() {
    // Backward compatibility alias for legacy callers.
    return this._makeGameplayMusic();
  }

  _makeCloudBeep() {
    // Softer cockpit-style caution chirp: less abrasive than the stall horn.
    return this._createBuffer(0.16, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const pulseA = t < 0.28 ? 1 : 0;
        const pulseB = t > 0.42 && t < 0.72 ? 0.85 : 0;
        const env = (pulseA + pulseB) * Math.max(0, 1 - t * 1.15);
        const toneA = Math.sin(2 * Math.PI * 760 * i / sr);
        const toneB = Math.sin(2 * Math.PI * 980 * i / sr) * 0.32;
        d[i] = (toneA + toneB) * 0.22 * env;
      }
    });
  }

  _makeCloudDrone() {
    return this._createBuffer(2.0, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const base = Math.sin(2 * Math.PI * 60 * t) * 0.16;
        const overtone = Math.sin(2 * Math.PI * 120 * t) * 0.06;
        const motion = Math.sin(2 * Math.PI * 3 * t) * 0.015;
        d[i] = (base + overtone + motion) * 0.9;
      }
    });
  }

  _makeCloudBreath() {
    return this._createBuffer(0.48, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.sin(Math.min(1, t) * Math.PI) * Math.exp(-t * 1.8);
        const noise = (Math.random() * 2 - 1) * 0.22;
        const body = Math.sin(2 * Math.PI * (120 - t * 18) * i / sr) * 0.06;
        d[i] = (noise + body) * env;
      }
    });
  }

  _makeCaptureSound() {
    // "sh-sh-sh" fading white noise, then a low moan
    return this._createBuffer(1.2, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // First 0.4s: fading sh-sh-sh (amplitude-modulated noise)
        if (t < 0.35) {
          const localT = t / 0.35;
          const mod = Math.abs(Math.sin(localT * Math.PI * 6)) * (1 - localT);
          d[i] = (Math.random() * 2 - 1) * 0.32 * mod;
        }
        // 0.35-1.0: low moan with slight vibrato
        if (t > 0.25) {
          const moanT = (t - 0.25) / 0.75;
          const moanEnv = Math.sin(moanT * Math.PI) * 0.25;
          const vibrato = Math.sin(moanT * 22) * 8;
          d[i] += Math.sin(2 * Math.PI * (180 + vibrato) * i / sr) * moanEnv;
        }
      }
    });
  }

  _makeUiWhoosh() {
    return this._createBuffer(0.12, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.exp(-t * 7.8);
        const noise = (Math.random() * 2 - 1) * 0.24 * env;
        const body = Math.sin(2 * Math.PI * (620 + t * 120) * i / sr) * 0.06 * env;
        d[i] = Math.max(-1, Math.min(1, noise + body));
      }
    });
  }

  _makeUiClick() {
    return this._createBuffer(0.1, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const attack = t < 0.02 ? t / 0.02 : 1;
        const env = attack * Math.exp(-t * 12);
        const click = Math.sin(2 * Math.PI * (1400 - t * 520) * i / sr) * 0.2 * env;
        const low = Math.sin(2 * Math.PI * (180 - t * 40) * i / sr) * 0.12 * env;
        d[i] = Math.max(-1, Math.min(1, click + low));
      }
    });
  }

  _makeUiPop() {
    return this._createBuffer(0.11, (d, sr, len) => {
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.exp(-t * 9.5);
        const thump = Math.sin(2 * Math.PI * (190 - t * 55) * i / sr) * 0.26 * env;
        const pop = Math.sin(2 * Math.PI * (820 - t * 260) * i / sr) * 0.08 * env;
        d[i] = Math.max(-1, Math.min(1, thump + pop));
      }
    });
  }
}
