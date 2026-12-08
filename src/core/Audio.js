import {
  ALL_SOUND_IDS,
  DEFAULT_SYNTHESIS_SAMPLE_RATE,
  isMusicSound,
  isSynthesizedSound,
  makeGameplayMusic,
  makePauseMusic,
  makeVictoryMarch,
  normalizeSynthesisSampleRate,
  synthesizeSound,
} from './SoundSynthesis.js';
import { getSafeLocalStorage } from '../utils/safeStorage.js';
import { assetUrl } from '../utils/assetUrl.js';

// Optional recorded sounds (public/audio/manifest.json); relative to index.html in a build.
const AUDIO_MANIFEST_URL = assetUrl('audio/manifest.json');

// The device sample rate is only known once an AudioContext exists (first
// click). Sounds are synthesised during loading at the rate seen last time
// (or 48 kHz); on a mismatch they play resampled until the worker delivers
// copies at the exact device rate.
const SAMPLE_RATE_STORAGE_KEY = 'fairy-arena-audio-sample-rate';
const IDLE_SYNTHESIS_SLICE_MS = 8;

function getAudioCtx() {
  if (typeof window !== 'undefined') {
    return window.AudioContext || window.webkitAudioContext;
  }
  return null;
}

function readStoredSampleRate() {
  const raw = getSafeLocalStorage()?.getItem(SAMPLE_RATE_STORAGE_KEY);
  const numeric = Number(raw);
  return Number.isFinite(numeric) && numeric >= 3000 && numeric <= 768000 ? Math.round(numeric) : null;
}

function storeSampleRate(sampleRate) {
  if (readStoredSampleRate() === sampleRate) return;
  getSafeLocalStorage()?.setItem(SAMPLE_RATE_STORAGE_KEY, `${sampleRate}`);
}

function createSynthesisWorker() {
  if (typeof Worker !== 'function') return null;
  try {
    return new Worker(new URL('./SoundSynthesisWorker.js', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

export class Audio {
  constructor() {
    this._ctx = null;
    this._master = null;
    this._musicBus = null; // music loops go through it: the Music toggle and the pause ducking live here
    this._masterVolume = 1.0;
    this._muted = false; // sound off (in-game toggle, portal mute, ad): silences everything
    this._musicEnabled = true;
    this._gameplayPaused = false; // the game is frozen: music ducked, cloud drone silent
    this._initialized = false;
    this._proceduralBuffers = {};
    this._proceduralRates = {};
    this._assetBuffers = {};
    this._assetManifestPromise = null;
    this._loops = {};
    this._musicState = 'none';
    this._musicVolumeScale = 1;
    this._fadeStopTimers = {};
    this._pendingReadyActions = [];

    // Background synthesis (worker, or idle-time chunks when workers are unavailable).
    this._synthesisStarted = false;
    this._synthesisSampleRate = null;
    this._synthesisPending = new Set(); // ids requested but not delivered yet
    this._pendingSamples = {}; // id -> { data: Float32Array, sampleRate } waiting for an AudioContext
    this._synthesisWorker = null;
    this._synthesisWorkerFailed = false;
    this._synthesisJobId = 0;
    this._synthesisJobsInFlight = new Map(); // jobId -> { ids, sampleRate }
    this._idleSynthesisQueue = [];
    this._idleSynthesisHandle = null;
  }

  /**
   * Starts synthesising every procedural sound in the background. Call it while
   * the game loads; init() (first user gesture) then has nothing to generate.
   * Safe to call more than once.
   */
  prepare({ sampleRate } = {}) {
    if (this._synthesisStarted) return;
    this._synthesisStarted = true;
    const rate = normalizeSynthesisSampleRate(
      sampleRate ?? this._ctx?.sampleRate ?? readStoredSampleRate() ?? DEFAULT_SYNTHESIS_SAMPLE_RATE,
    );
    this._synthesisSampleRate = rate;
    this._requestSynthesis(ALL_SOUND_IDS, rate);
  }

  init() {
    if (this._initialized) return;
    const Ctx = getAudioCtx();
    if (!Ctx) return;
    this._ctx = new Ctx();
    this._master = this._ctx.createGain();
    this._master.gain.value = this._getMasterGain();
    this._master.connect(this._ctx.destination);
    this._musicBus = this._ctx.createGain();
    this._musicBus.gain.value = this._getMusicBusGain();
    this._musicBus.connect(this._master);
    this._initialized = true;

    // No synthesis here: this runs inside the first click. Buffers come from
    // prepare(); anything missing is generated on first use.
    const contextRate = normalizeSynthesisSampleRate(this._ctx.sampleRate);
    storeSampleRate(contextRate);
    if (!this._synthesisStarted) {
      this.prepare({ sampleRate: contextRate });
    } else if (this._synthesisSampleRate !== contextRate) {
      this._synthesisSampleRate = contextRate;
      this._requestSynthesis(ALL_SOUND_IDS, contextRate);
    } else {
      this._releaseIdleSynthesisWorker();
    }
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

  // --- Background synthesis ---

  _requestSynthesis(ids, sampleRate) {
    const requested = ids.filter((id) => isSynthesizedSound(id));
    if (requested.length === 0) return;
    for (const id of requested) {
      if (!this._hasSoundData(id)) this._synthesisPending.add(id);
    }

    const worker = this._ensureSynthesisWorker();
    if (worker) {
      const jobId = ++this._synthesisJobId;
      this._synthesisJobsInFlight.set(jobId, { ids: requested, sampleRate });
      try {
        worker.postMessage({ jobId, ids: requested, sampleRate });
        return;
      } catch {
        this._synthesisJobsInFlight.delete(jobId);
        this._handleSynthesisWorkerFailure();
        return;
      }
    }
    this._queueIdleSynthesis(requested, sampleRate);
  }

  _ensureSynthesisWorker() {
    if (this._synthesisWorker) return this._synthesisWorker;
    if (this._synthesisWorkerFailed) return null;
    const worker = createSynthesisWorker();
    if (!worker) {
      this._synthesisWorkerFailed = true;
      return null;
    }
    worker.onmessage = (event) => this._handleSynthesisMessage(event?.data);
    worker.onerror = (event) => {
      event?.preventDefault?.();
      this._handleSynthesisWorkerFailure();
    };
    worker.onmessageerror = () => this._handleSynthesisWorkerFailure();
    this._synthesisWorker = worker;
    return worker;
  }

  _handleSynthesisMessage(message) {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'sound') {
      if (message.data instanceof Float32Array) {
        this._acceptSynthesizedSamples(message.id, message.data, message.sampleRate);
      }
      return;
    }
    if (message.type === 'done') {
      this._synthesisJobsInFlight.delete(message.jobId);
      this._releaseIdleSynthesisWorker();
      return;
    }
    if (message.type === 'error') {
      this._handleSynthesisWorkerFailure();
    }
  }

  _handleSynthesisWorkerFailure() {
    const worker = this._synthesisWorker;
    this._synthesisWorker = null;
    this._synthesisWorkerFailed = true;
    try {
      worker?.terminate?.();
    } catch {
      // Ignore: the worker is gone either way.
    }
    // Finish whatever the worker did not deliver on the main thread, in idle time.
    const jobs = [...this._synthesisJobsInFlight.values()];
    this._synthesisJobsInFlight.clear();
    for (const job of jobs) {
      this._queueIdleSynthesis(job.ids, job.sampleRate);
    }
  }

  _releaseIdleSynthesisWorker() {
    // Keep the worker until the AudioContext rate is known and every job is done.
    if (!this._synthesisWorker || !this._ctx || this._synthesisJobsInFlight.size > 0) return;
    try {
      this._synthesisWorker.terminate?.();
    } catch {
      // Ignore.
    }
    this._synthesisWorker = null;
  }

  _queueIdleSynthesis(ids, sampleRate) {
    for (const id of ids) {
      if (this._idleSynthesisQueue.some((job) => job.id === id && job.sampleRate === sampleRate)) continue;
      this._idleSynthesisQueue.push({ id, sampleRate });
    }
    this._scheduleIdleSynthesis();
  }

  _scheduleIdleSynthesis() {
    if (this._idleSynthesisHandle || this._idleSynthesisQueue.length === 0) return;
    const run = (deadline) => {
      this._idleSynthesisHandle = null;
      const startedAt = performance.now();
      do {
        const job = this._idleSynthesisQueue.shift();
        if (!this._wantsSamples(job.id, job.sampleRate)) continue;
        const data = synthesizeSound(job.id, job.sampleRate);
        if (data) this._acceptSynthesizedSamples(job.id, data, job.sampleRate);
      } while (
        this._idleSynthesisQueue.length > 0
        && (deadline?.timeRemaining ? deadline.timeRemaining() > 4 : performance.now() - startedAt < IDLE_SYNTHESIS_SLICE_MS)
      );
      this._scheduleIdleSynthesis();
    };
    if (typeof requestIdleCallback === 'function') {
      this._idleSynthesisHandle = requestIdleCallback(run, { timeout: 400 });
    } else if (typeof setTimeout === 'function') {
      this._idleSynthesisHandle = setTimeout(() => run(null), 16);
    }
  }

  _hasSoundData(id) {
    return this._proceduralBuffers[id] != null || this._pendingSamples[id] != null;
  }

  _getSoundDataRate(id) {
    return this._proceduralRates[id] ?? this._pendingSamples[id]?.sampleRate ?? null;
  }

  // True when samples at this rate would be new or better than what we hold.
  _wantsSamples(id, sampleRate) {
    if (!this._hasSoundData(id)) return true;
    const preferredRate = this._ctx ? normalizeSynthesisSampleRate(this._ctx.sampleRate) : null;
    return preferredRate !== null && sampleRate === preferredRate && this._getSoundDataRate(id) !== preferredRate;
  }

  _acceptSynthesizedSamples(id, data, sampleRate) {
    if (!isSynthesizedSound(id)) return;
    this._synthesisPending.delete(id);
    if (!this._wantsSamples(id, sampleRate)) return;
    this._pendingSamples[id] = { data, sampleRate };
    if (this._proceduralBuffers[id]) {
      // Replace a resampled buffer with the exact-rate one (loops already playing keep the old one).
      this._adoptSamples(id);
    }
    if (isMusicSound(id)) this._startMusicIfWaiting(id);
  }

  // Turns pending samples into an AudioBuffer once an AudioContext exists.
  _adoptSamples(id) {
    const pending = this._pendingSamples[id];
    if (!pending || !this._ctx || typeof this._ctx.createBuffer !== 'function') return null;
    const buffer = this._ctx.createBuffer(1, pending.data.length, pending.sampleRate);
    if (typeof buffer.copyToChannel === 'function') {
      buffer.copyToChannel(pending.data, 0);
    } else {
      buffer.getChannelData(0).set(pending.data);
    }
    delete this._pendingSamples[id];
    this._proceduralBuffers[id] = buffer;
    this._proceduralRates[id] = pending.sampleRate;
    if (id === 'musicGameplay') this._proceduralBuffers.music = buffer;
    return buffer;
  }

  // Lazy fallback for a short effect requested before background synthesis delivered it.
  _synthesizeOnDemand(id) {
    if (!this._ctx || isMusicSound(id) || !isSynthesizedSound(id)) return null;
    if (typeof this._ctx.createBuffer !== 'function') return null;
    const sampleRate = normalizeSynthesisSampleRate(this._ctx.sampleRate);
    const data = synthesizeSound(id, sampleRate);
    if (!data) return null;
    this._synthesisPending.delete(id);
    this._pendingSamples[id] = { data, sampleRate };
    return this._adoptSamples(id);
  }

  // Music may arrive after the game switched music state: start the loop now.
  _startMusicIfWaiting(id) {
    if (!this.isReady || this._loops[id]) return;
    if (this._resolveMusicLoopId(this._musicState) !== id) return;
    this.playLoop(id, 0.0001);
    const loop = this._loops[id];
    if (!loop?.gain?.gain) return;
    const now = this._ctx.currentTime;
    const targetVolume = this._getMusicVolumeForState(this._musicState, this._musicVolumeScale);
    loop.gain.gain.cancelScheduledValues(now);
    loop.gain.gain.setValueAtTime(0.0001, now);
    loop.gain.gain.linearRampToValueAtTime(targetVolume, now + 0.2);
  }

  _ensureSoundBuffer(id) {
    if (this._resolveBuffer(id)) return true;
    if (!this._ctx) return false;
    // Background synthesis will deliver it; music starts when it arrives.
    if (this._synthesisPending.has(id)) return false;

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
    return this._assetBuffers[id] ?? this._proceduralBuffers[id] ?? this._adoptSamples(id) ?? null;
  }

  _resolveAssetUrl(rawUrl, manifestUrl = AUDIO_MANIFEST_URL) {
    if (typeof rawUrl !== 'string') return null;
    const candidate = rawUrl.trim();
    if (!candidate) return null;

    const fallbackOrigin = 'http://localhost';
    const runtimeOrigin = globalThis?.location?.origin ?? fallbackOrigin;
    let resolved;
    try {
      // A relative manifest address is relative to the page (the game may sit in a sub-folder).
      const base = new URL(manifestUrl, globalThis?.location?.href ?? runtimeOrigin);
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

  async loadAssetManifest(manifestUrl = AUDIO_MANIFEST_URL) {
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
    if (!this._ctx || this._muted) return;
    const buffer = this._resolveBuffer(id) ?? this._synthesizeOnDemand(id);
    if (!buffer) return;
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
    if (this._muted) return; // each shot would schedule seven timers just to be dropped by play()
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
    if (!this._ctx) return;
    const buffer = this._resolveBuffer(id) ?? this._synthesizeOnDemand(id);
    if (!buffer) return;
    this._runWhenReady(() => {
      const readyBuffer = this._resolveBuffer(id);
      if (!this.isReady || !readyBuffer || this._loops[id]) return;
      const src = this._ctx.createBufferSource();
      src.buffer = readyBuffer;
      src.loop = true;
      const gain = this._ctx.createGain();
      gain.gain.value = volume;
      src.connect(gain).connect(isMusicSound(id) && this._musicBus ? this._musicBus : this._master);
      src.start();
      this._loops[id] = { src, gain };
    });
  }

  stopLoop(id, fadeTime = 0) {
    const loop = this._loops[id];
    if (!loop) return;
    delete this._loops[id];
    const fade = Number.isFinite(fadeTime) ? Math.max(0, fadeTime) : 0;
    if (fade > 0 && this._ctx && loop.gain?.gain) {
      // A short ramp instead of a hard cut: a loop stopped mid-wave clicks.
      const now = this._ctx.currentTime;
      loop.gain.gain.cancelScheduledValues(now);
      loop.gain.gain.setValueAtTime(loop.gain.gain.value, now);
      loop.gain.gain.linearRampToValueAtTime(0, now + fade);
      loop.src.stop(now + fade + 0.01);
      return;
    }
    loop.src.stop();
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
    this._musicVolumeScale = volumeScale;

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
    if (!active || !this.isReady || this._gameplayPaused) {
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

  stopCloudDrone(fadeTime = 0) {
    this.stopLoop('cloudDrone', fadeTime);
  }

  // --- Output level: volume, sound off, music off, pause ducking ---

  /** Level of the music while the game is frozen, relative to its normal level. */
  static get PAUSE_MUSIC_SCALE() { return 1 / 3; }

  _getMasterGain() {
    return this._muted ? 0 : this._masterVolume;
  }

  _getMusicBusGain() {
    if (!this._musicEnabled) return 0;
    return this._gameplayPaused ? Audio.PAUSE_MUSIC_SCALE : 1;
  }

  /** Moves a gain to `value`: instantly, or along a short ramp that never clicks. */
  _rampGain(node, value, fadeTime = 0) {
    const param = node?.gain;
    if (!param) return;
    const now = this._ctx ? this._ctx.currentTime : 0;
    // Whatever ramp is still running must not override the new level when it ends.
    param.cancelScheduledValues?.(now);
    // A context that is not running (suspended tab, before the first click) cannot ramp: set it outright.
    if (!this.isReady || !(fadeTime > 0) || typeof param.linearRampToValueAtTime !== 'function') {
      param.value = value;
      return;
    }
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(value, now + fadeTime);
  }

  setMasterVolume(v) {
    const numeric = Number(v);
    if (Number.isFinite(numeric)) {
      this._masterVolume = Math.min(2, Math.max(0, numeric));
    }
    this._rampGain(this._master, this._getMasterGain());
  }

  /** Sound off: nothing is audible and nothing new is queued. The loops keep running silently. */
  setMuted(muted) {
    this._muted = muted === true;
    this._rampGain(this._master, this._getMasterGain(), 0.03);
  }

  get isMuted() {
    return this._muted;
  }

  /** The Music toggle: music only. Effects and the cloud keep their level. */
  setMusicEnabled(enabled) {
    this._musicEnabled = enabled !== false;
    this._rampGain(this._musicBus, this._getMusicBusGain(), 0.12);
  }

  /**
   * The game is frozen (pause menu, waiting for a re-lock click, an ad): the music drops to a
   * third of its level with a short fade, and the cloud drone stops. Menu sounds are unaffected.
   */
  setGameplayPaused(paused) {
    const next = paused === true;
    if (next === this._gameplayPaused) return;
    this._gameplayPaused = next;
    this._rampGain(this._musicBus, this._getMusicBusGain(), 0.15);
    if (next) this.stopCloudDrone(0.06);
  }

  /** Current output levels, for diagnostics and tests. */
  getMixState() {
    return {
      masterGain: this._master ? this._master.gain.value : null,
      musicGain: this._musicBus ? this._musicBus.gain.value : null,
      masterVolume: this._masterVolume,
      muted: this._muted,
      musicEnabled: this._musicEnabled,
      gameplayPaused: this._gameplayPaused,
      contextState: this._ctx ? this._ctx.state : 'none',
      cloudDroneActive: Boolean(this._loops.cloudDrone),
    };
  }

  // --- Sound generators ---
  // The synthesis code lives in SoundSynthesis.js (shared with the worker).
  // These wrappers serve the synchronous fallback in _ensureSoundBuffer().

  _samplesToBuffer(data, sampleRate) {
    const buf = this._ctx.createBuffer(1, data.length, sampleRate);
    buf.getChannelData(0).set(data);
    return buf;
  }

  _makeGameplayMusic() {
    const sampleRate = this._ctx.sampleRate;
    return this._samplesToBuffer(makeGameplayMusic(sampleRate), sampleRate);
  }

  _makePauseMusic() {
    const sampleRate = this._ctx.sampleRate;
    return this._samplesToBuffer(makePauseMusic(sampleRate), sampleRate);
  }

  _makeVictoryMarch() {
    const sampleRate = this._ctx.sampleRate;
    return this._samplesToBuffer(makeVictoryMarch(sampleRate), sampleRate);
  }

  _makeMusic() {
    // Backward compatibility alias for legacy callers.
    return this._makeGameplayMusic();
  }
}
