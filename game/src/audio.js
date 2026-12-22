// Original WebAudio sound: a puttering wind-up engine, item chimes,
// drift squeal and a little music-box loop composed for this game.
// No audio files, no network — oscillators and noise buffers only.

export class OrchardAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.engineOsc = null;
    this.engineGain = null;
    this.musicTimer = null;
    this.step = 0;
  }

  ensure() {
    if (this.ctx || !this.enabled) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    // Engine: two detuned saws through a low-pass, pitch follows speed.
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'square';
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass'; filt.frequency.value = 900;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(filt); this.engineOsc2.connect(filt);
    filt.connect(this.engineGain); this.engineGain.connect(this.master);
    this.engineOsc.start(); this.engineOsc2.start();
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) { this.engine(0, false); this.stopMusic(); }
    if (this.ctx && this.master) this.master.gain.value = on ? 0.55 : 0;
  }

  engine(speedRatio, racing) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const f = 55 + speedRatio * 165;
    this.engineOsc.frequency.setTargetAtTime(f, t, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(f * 1.5 + 3, t, 0.06);
    this.engineGain.gain.setTargetAtTime(racing ? 0.035 + speedRatio * 0.03 : 0, t, 0.1);
  }

  tone(freq, dur, type = 'sine', vol = 0.16, slideTo = null, delay = 0) {
    if (!this.ctx || !this.enabled) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  noise(dur, vol = 0.12, freq = 1200, delay = 0) {
    if (!this.ctx || !this.enabled) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass'; filt.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(filt); filt.connect(g); g.connect(this.master);
    src.start(t0);
  }

  countBeep(final) {
    this.tone(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.14);
    if (final) this.tone(1320, 0.5, 'sine', 0.1, null, 0.02);
  }
  pickup() { this.tone(740, 0.12, 'sine', 0.16, 1180); this.tone(1180, 0.16, 'sine', 0.12, 1560, 0.07); }
  roulette() { this.tone(520 + Math.random() * 240, 0.06, 'square', 0.05); }
  itemReady() { this.tone(988, 0.14, 'triangle', 0.18); this.tone(1319, 0.2, 'triangle', 0.16, null, 0.09); }
  boost() { this.noise(0.45, 0.16, 900); this.tone(300, 0.45, 'sawtooth', 0.07, 900); }
  driftCharge(stage) { this.tone(stage ? 1046 : 784, 0.14, 'triangle', 0.14, stage ? 1568 : 1046); }
  fire() { this.tone(900, 0.22, 'sawtooth', 0.08, 300); }
  hit() { this.noise(0.25, 0.2, 500); this.tone(180, 0.3, 'square', 0.14, 70); }
  shieldPop() { this.tone(1200, 0.18, 'sine', 0.16, 500); this.noise(0.15, 0.08, 2400); }
  gear() { this.tone(1568, 0.09, 'triangle', 0.12); this.tone(2093, 0.12, 'triangle', 0.1, null, 0.05); }
  bell() { this.tone(659, 0.7, 'sine', 0.2); this.tone(988, 0.7, 'sine', 0.1); this.tone(1319, 0.5, 'sine', 0.06); }
  lap() { this.tone(784, 0.16, 'triangle', 0.16); this.tone(1046, 0.22, 'triangle', 0.16, null, 0.12); }
  fanfare() {
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) =>
      this.tone(f, 0.34, 'triangle', 0.18, null, i * 0.16));
    this.noise(0.6, 0.05, 3000, 0.5);
  }

  // A music-box waltz in C major, written for the orchard. Eight bars,
  // plucked triangle melody over a soft root-fifth bass.
  startMusic() {
    if (!this.ctx || !this.enabled || this.musicTimer) return;
    const melody = [
      659, 784, 1046, 784, 880, 784, 659, 587,
      523, 659, 784, 659, 587, 494, 587, 659,
      659, 784, 1046, 1175, 1046, 880, 784, 880,
      784, 659, 587, 659, 523, 0, 523, 0,
    ];
    const bass = [131, 196, 147, 196, 131, 196, 147, 196];
    this.musicTimer = setInterval(() => {
      if (!this.enabled) return;
      const i = this.step % melody.length;
      if (melody[i]) this.tone(melody[i], 0.42, 'triangle', 0.055);
      if (i % 4 === 0) this.tone(bass[(i / 4) % bass.length], 0.9, 'sine', 0.07);
      this.step++;
    }, 300);
  }
  stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
  }
}
