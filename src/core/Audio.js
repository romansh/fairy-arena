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
    this._initialized = false;
    this._buffers = {};
    this._loops = {};
  }

  init() {
    if (this._initialized) return;
    const Ctx = getAudioCtx();
    if (!Ctx) return;
    this._ctx = new Ctx();
    this._master = this._ctx.createGain();
    this._master.gain.value = 0.5;
    this._master.connect(this._ctx.destination);
    this._generateAllSounds();
    this._initialized = true;
  }

  resume() {
    if (this._ctx && this._ctx.state === 'suspended') {
      this._ctx.resume();
    }
  }

  get isReady() {
    return !!this._ctx && this._ctx.state === 'running';
  }

  _generateAllSounds() {
    this._buffers.thrust = this._makeNoiseBurst(0.08, 2000, 4000);
    this._buffers.charge = this._makeSineSweep(0.3, 220, 880);
    this._buffers.shoot = this._makeShoot();
    this._buffers.explosion = this._makeExplosion();
    this._buffers.hit = this._makeImpact(0.1, 800);
    this._buffers.damage = this._makeImpact(0.15, 300);
    this._buffers.pain = this._makePain();
    this._buffers.water = this._makeSizzle();
    this._buffers.nectar = this._makeChime();
    this._buffers.stall = this._makeStallBeep();
    this._buffers.kill = this._makeKillFanfare();
    this._buffers.music = this._makeMusic();
    this._buffers.cloudBeep = this._makeCloudBeep();
    this._buffers.capture = this._makeCaptureSound();
  }

  play(id, volume = 1) {
    if (!this.isReady || !this._buffers[id]) return;
    const src = this._ctx.createBufferSource();
    src.buffer = this._buffers[id];
    const gain = this._ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain).connect(this._master);
    src.start();
  }

  /**
   * Play a sound with volume attenuated by distance.
   * @param {string} id Sound identifier
   * @param {number} baseVolume Base volume at zero distance
   * @param {number} distance Distance from the listener
   * @param {number} maxDist Distance at which sound is inaudible (default 50)
   */
  playAtDistance(id, baseVolume, distance, maxDist = 50) {
    const attenuation = Math.max(0, 1 - distance / maxDist);
    const vol = baseVolume * attenuation * attenuation; // quadratic falloff
    if (vol > 0.01) this.play(id, vol);
  }

  playLoop(id, volume = 0.3) {
    if (!this.isReady || !this._buffers[id]) return;
    if (this._loops[id]) return;
    const src = this._ctx.createBufferSource();
    src.buffer = this._buffers[id];
    src.loop = true;
    const gain = this._ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain).connect(this._master);
    src.start();
    this._loops[id] = { src, gain };
  }

  stopLoop(id) {
    if (this._loops[id]) {
      this._loops[id].src.stop();
      delete this._loops[id];
    }
  }

  setMasterVolume(v) {
    if (this._master) this._master.gain.value = v;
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
        const freq = 600 - 400 * t;
        const noise = (Math.random() * 2 - 1) * 0.3 * (1 - t);
        d[i] = (Math.sin(2 * Math.PI * freq * i / sr) * 0.4 + noise) * (1 - t);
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

  _makeMusic() {
    const dur = 8;
    return this._createBuffer(dur, (d, sr, len) => {
      const bpm = 128;
      const beatLen = sr * 60 / bpm;
      // simple 4-bar loop
      const bassNotes = [110, 110, 146.8, 130.8, 110, 110, 146.8, 130.8,
                         110, 110, 146.8, 130.8, 110, 110, 146.8, 130.8];

      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const beatIdx = Math.floor(i / (beatLen / 2)) % bassNotes.length;
        const beatPhase = (i % (beatLen / 2)) / (beatLen / 2);

        // bass
        const bass = Math.sin(2 * Math.PI * bassNotes[beatIdx] * i / sr) * 0.15 * Math.exp(-beatPhase * 3);

        // kick every beat
        const kickPhase = (i % beatLen) / beatLen;
        const kick = Math.sin(2 * Math.PI * (200 - 160 * kickPhase) * i / sr) * 0.2 * Math.exp(-kickPhase * 15);

        // hi-hat on offbeats
        const halfBeat = beatLen / 2;
        const hhPhase = ((i + halfBeat / 2) % halfBeat) / halfBeat;
        const hh = (Math.random() * 2 - 1) * 0.06 * Math.exp(-hhPhase * 20);

        // pad
        const pad = (Math.sin(2 * Math.PI * 220 * i / sr) +
                     Math.sin(2 * Math.PI * 330 * i / sr) * 0.5) * 0.03;

        d[i] = bass + kick + hh + pad;
      }
    });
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
}
