// Verbatim copy of the sound generators from src/core/Audio.js as they were
// before synthesis moved to src/core/SoundSynthesis.js (commit 6443d5a).
// Used only by tests/audio-synthesis-parity.test.js to prove the moved code
// produces bit-identical samples. Do not edit.

class FakeAudioBuffer {
  constructor(length, sampleRate) {
    this.length = length;
    this.sampleRate = sampleRate;
    this._data = new Float32Array(length);
  }

  getChannelData() {
    return this._data;
  }
}

export class LegacyAudioSynthesis {
  constructor(sampleRate) {
    this._ctx = {
      sampleRate,
      createBuffer: (channels, length, sr) => new FakeAudioBuffer(length, sr),
    };
  }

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
