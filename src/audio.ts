// Original chiptune music and sound effects, synthesised live with the Web Audio API (no audio files).

type Tok = string; // 'E5' = note, '-' = hold, '.' = rest

const BPM = 132;
const STEP = 60 / BPM / 4; // one 16th note

// 16 bars, 8 eighth-notes per bar. An original melody written for Second Spring.
const LEAD: Tok[][] = [
  // A section
  ['B4', 'E5', 'G5', 'B5', 'A5', 'G5', 'F#5', 'E5'],
  ['G5', '-', 'E5', '-', 'C5', 'E5', 'G5', '-'],
  ['F#5', 'A5', 'D6', '-', 'C6', 'B5', 'A5', 'F#5'],
  ['B5', '-', '-', '-', 'F#5', '-', 'D5', '-'],
  ['E5', 'G5', 'B5', 'E6', 'D6', 'B5', 'G5', 'B5'],
  ['C6', '-', 'B5', '-', 'G5', '-', 'E5', 'G5'],
  ['A5', 'C6', 'E6', '-', 'D6', 'C6', 'B5', 'A5'],
  ['B5', '-', 'D#5', '-', 'F#5', '-', 'B4', '-'],
  // B section
  ['E5', '-', 'G5', '-', 'C6', '-', 'B5', 'G5'],
  ['A5', '-', 'F#5', '-', 'D5', 'E5', 'F#5', 'A5'],
  ['B5', '-', 'A5', '-', 'F#5', '-', 'D5', '-'],
  ['E5', '-', '-', '-', '.', '.', 'B4', 'D5'],
  ['C6', 'B5', 'A5', 'E5', 'A5', 'B5', 'C6', 'E6'],
  ['D6', '-', 'C6', '-', 'A5', '-', 'F#5', '-'],
  ['G5', 'B5', 'D6', 'G6', 'F#6', 'D6', 'B5', 'G5'],
  ['F#5', '-', 'D#5', '-', 'B4', '-', '.', '.'],
];

const CHORDS: string[][] = [
  ['E', 'G', 'B'], ['C', 'E', 'G'], ['D', 'F#', 'A'], ['B', 'D', 'F#'],
  ['E', 'G', 'B'], ['C', 'E', 'G'], ['A', 'C', 'E'], ['B', 'D#', 'F#'],
  ['C', 'E', 'G'], ['D', 'F#', 'A'], ['B', 'D', 'F#'], ['E', 'G', 'B'],
  ['A', 'C', 'E'], ['D', 'F#', 'A'], ['G', 'B', 'D'], ['B', 'D#', 'F#'],
];

const PC: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const midi = (name: string) => {
  const m = /^([A-G]#?)(\d)$/.exec(name)!;
  return 12 * (Number(m[2]) + 1) + PC[m[1]];
};
const freq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export type Sfx = 'tap' | 'refine' | 'buy' | 'upgrade' | 'milestone' | 'meteor' | 'storm' | 'relic' | 'deny' | 'full';

export class GameAudio {
  private ctx: AudioContext | null = null;
  private music!: GainNode;
  private fx!: GainNode;
  private pulse25!: PeriodicWave;
  private pulse12!: PeriodicWave;
  private noiseBuf!: AudioBuffer;
  private step = 0;
  private nextTime = 0;
  private timer = 0;
  musicOn = true;
  sfxOn = true;
  layer = 1;

  /** Must be called from a user gesture (browsers block audio until then). */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = 0.6;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    this.music = ctx.createGain();
    this.music.gain.value = this.musicOn ? 0.22 : 0;
    this.music.connect(master);
    this.fx = ctx.createGain();
    this.fx.gain.value = this.sfxOn ? 0.45 : 0;
    this.fx.connect(master);
    this.pulse25 = this.pulseWave(0.25);
    this.pulse12 = this.pulseWave(0.125);
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.nextTime = ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  suspend(hidden: boolean) {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else { void this.ctx.resume(); this.nextTime = Math.max(this.nextTime, this.ctx.currentTime + 0.05); }
  }

  setMusic(on: boolean) {
    this.musicOn = on;
    if (this.ctx) this.music.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, 0.1);
  }

  setSfx(on: boolean) {
    this.sfxOn = on;
    if (this.ctx) this.fx.gain.setTargetAtTime(on ? 0.45 : 0, this.ctx.currentTime, 0.05);
  }

  stop() { window.clearInterval(this.timer); }

  private pulseWave(duty: number): PeriodicWave {
    const n = 32;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let k = 1; k < n; k++) {
      real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty) * Math.cos(k * Math.PI * duty);
      imag[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty) * Math.sin(k * Math.PI * duty);
    }
    return this.ctx!.createPeriodicWave(real, imag);
  }

  private tone(dest: AudioNode, t: number, f: number, dur: number, vol: number,
    wave: OscillatorType | PeriodicWave, slideTo?: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    if (wave instanceof PeriodicWave) o.setPeriodicWave(wave); else o.type = wave;
    o.frequency.setValueAtTime(f, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.setTargetAtTime(vol * 0.6, t + 0.02, 0.06);
    g.gain.setTargetAtTime(0, t + dur * 0.9, 0.025);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.2);
  }

  private noise(dest: AudioNode, t: number, dur: number, vol: number, type: BiquadFilterType, f: number) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(filt).connect(g).connect(dest);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  private kick(t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g).connect(this.music);
    o.start(t);
    o.stop(t + 0.2);
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    while (this.nextTime < ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextTime);
      this.nextTime += STEP;
      this.step = (this.step + 1) % (16 * LEAD.length);
    }
  }

  private playStep(step: number, t: number) {
    const bar = Math.floor(step / 16);
    const s16 = step % 16;
    const chord = CHORDS[bar];
    const root = midi(chord[0] + '2') < 38 ? midi(chord[0] + '3') : midi(chord[0] + '2');

    // Drums
    if (s16 === 0 || s16 === 8 || s16 === 10) this.kick(t);
    if (s16 === 4 || s16 === 12) this.noise(this.music, t, 0.14, 0.35, 'bandpass', 1800);
    if (s16 % 2 === 0) this.noise(this.music, t, 0.04, s16 % 4 === 2 ? 0.18 : 0.1, 'highpass', 7000);

    // Bass: bouncy eighths with octave hops.
    if (s16 % 2 === 0) {
      const e = s16 / 2;
      const fifth = midi(chord[2] + '2') < root ? midi(chord[2] + '3') : midi(chord[2] + '2');
      const n = e === 2 || e === 6 ? root + 12 : e === 7 ? fifth : root;
      this.tone(this.music, t, freq(n), STEP * 1.7, 0.5, 'triangle');
    }

    // Lead melody
    if (s16 % 2 === 0) {
      const toks = LEAD[bar];
      const e = s16 / 2;
      const tok = toks[e];
      if (tok !== '-' && tok !== '.') {
        let len = 1;
        while (e + len < 8 && toks[e + len] === '-') len++;
        this.tone(this.music, t, freq(midi(tok)), STEP * 2 * len * 0.92, 0.32, this.pulse25);
      }
    }

    // Phase 2 layer: a quiet sparkling arpeggio.
    if (this.layer >= 2) {
      const tones = [chord[0], chord[1], chord[2], chord[1]];
      const name = tones[s16 % 4];
      const oct = s16 % 8 < 4 ? 5 : 6;
      this.tone(this.music, t, freq(midi(name + oct)), STEP * 0.8, 0.09, this.pulse12);
    }
    // Phase 3 layer: water drops, a soft sine that slides down on the off-beats.
    if (this.layer >= 3 && (s16 === 3 || s16 === 11 || (s16 === 14 && bar % 2 === 1))) {
      const n = midi(chord[(s16 + bar) % 3] + '6');
      this.tone(this.music, t, freq(n), STEP * 1.2, 0.12, 'sine', freq(n - 5));
    }
  }

  sfx(kind: Sfx) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxOn || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.005;
    const fx = this.fx;
    const jitter = 1 + (Math.random() - 0.5) * 0.12;
    switch (kind) {
      case 'tap':
        this.tone(fx, t, 620 * jitter, 0.07, 0.25, this.pulse25, 240 * jitter);
        this.noise(fx, t, 0.06, 0.12, 'bandpass', 2500);
        break;
      case 'full':
        this.tone(fx, t, 180, 0.08, 0.2, 'square');
        break;
      case 'refine':
        this.tone(fx, t, freq(83), 0.06, 0.3, this.pulse25);
        this.tone(fx, t + 0.06, freq(88), 0.16, 0.3, this.pulse25);
        break;
      case 'buy':
        this.tone(fx, t, freq(79), 0.05, 0.3, 'triangle');
        this.tone(fx, t + 0.05, freq(84), 0.12, 0.3, 'triangle');
        break;
      case 'upgrade':
        [72, 76, 79, 84].forEach((n, i) => this.tone(fx, t + i * 0.05, freq(n), 0.12, 0.28, this.pulse25));
        break;
      case 'milestone':
        [64, 67, 71, 76, 79, 83].forEach((n, i) => this.tone(fx, t + i * 0.11, freq(n), i === 5 ? 0.6 : 0.14, 0.3, this.pulse25));
        [52, 55, 59].forEach((n, i) => this.tone(fx, t + i * 0.22, freq(n), 0.3, 0.3, 'triangle'));
        break;
      case 'meteor':
        [96, 91, 88, 84, 91, 96].forEach((n, i) => this.tone(fx, t + i * 0.04, freq(n), 0.08, 0.16, this.pulse12));
        break;
      case 'storm':
        this.noise(fx, t, 0.9, 0.6, 'lowpass', 900);
        this.noise(fx, t + 0.05, 0.25, 0.4, 'highpass', 3000);
        break;
      case 'relic':
        this.tone(fx, t, freq(57), 1.1, 0.25, 'sine');
        this.tone(fx, t + 0.25, freq(64), 1.0, 0.2, 'sine');
        this.tone(fx, t + 0.5, freq(71), 1.0, 0.15, this.pulse12);
        break;
      case 'deny':
        this.tone(fx, t, 140, 0.12, 0.2, 'square', 110);
        break;
    }
  }
}
