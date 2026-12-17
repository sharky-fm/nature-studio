// The beat of breakdance mode: a simple break at 110 a minute (or the tempo a knob gave, js/move/break.js beatAt), made here out of tones and noise, nothing recorded and nothing quoted. It runs on the clock of
// the rules (beat number = their seconds * 110 / 60), because steps and power moves lock to that (js/move/break.js).
//   const B = new Beat();  B.on = true;  B.tick(mover, playing) every frame (mover: anything with simT, and rules.beatShift added to it);  B.wake() from a press (a page may only make sound after one);  B.stop()
// Silent when the app's sound is off.
import { beatAt, timeAt } from './break.js';
import { ON } from '../audio.js';

// sixteen steps of a bar; numbers are how hard
const KICK = [1, 0, 0, 0, 0, 0, 0.75, 0, 0, 0, 0.95, 0, 0, 0, 0, 0.35],
  SNARE = [0, 0, 0, 0, 1, 0, 0, 0.22, 0, 0.25, 0, 0, 1, 0, 0, 0.18],
  HAT = [0.8, 0.2, 0.6, 0.2, 0.8, 0.2, 0.6, 0.35, 0.8, 0.2, 0.6, 0.2, 0.8, 0.2, 0.7, 0.3];
const BASS = [
  [33, 0, 0, 33, 0, 0, 36, 0, 0, 0, 38, 0, 0, 0, 0, 0],
  [33, 0, 0, 33, 0, 0, 36, 0, 0, 0, 40, 0, 38, 0, 36, 0],
  [31, 0, 0, 31, 0, 0, 33, 0, 0, 0, 36, 0, 0, 0, 0, 0],
  [29, 0, 0, 29, 0, 0, 31, 0, 0, 0, 33, 0, 36, 0, 35, 0],
]; // four bars, note numbers
const hz = (n) => 440 * 2 ** ((n - 69) / 12);

export class Beat {
  constructor() {
    this.on = true;
    this.ac = null;
    this.next = -1;
    this.off = null;
    this.level = 0;
  }
  wake() {
    if (!ON.value) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!this.ac) {
      this.ac = new AC({ latencyHint: 'interactive' });
      this.make();
    }
    if (this.ac.state === 'suspended') this.ac.resume();
  }
  stop() {
    this.next = -1;
    this.off = null;
    if (this.out) {
      this.out.gain.setTargetAtTime(0, this.ac.currentTime, 0.05);
      this.level = 0;
    }
  }
  make() {
    const a = this.ac,
      c = a.createDynamicsCompressor();
    c.threshold.value = -14;
    c.ratio.value = 4;
    this.out = a.createGain();
    this.out.gain.value = 0;
    this.out.connect(c).connect(a.destination);
    const n = a.sampleRate,
      b = (this.noise = a.createBuffer(1, n, n)),
      d = b.getChannelData(0);
    let s = 1;
    for (let i = 0; i < n; i++) {
      s = (s * 16807) % 2147483647;
      d[i] = s / 1073741823 - 1;
    }
  }
  tick(m, playing) {
    const a = this.ac,
      want = this.on && playing && ON.value && a && a.state === 'running';
    if (!want) {
      if (this.level) this.stop();
      return;
    }
    if (!this.level) {
      this.level = 1;
      this.out.gain.setTargetAtTime(0.42, a.currentTime, 0.08);
    }
    const now = m.simT + (m.clock?.alpha || 0) / 60 + (m.rules?.beatShift || 0), // in a battle the beat runs on its clock (js/net/battle.js)
      off = a.currentTime - now;
    this.off = this.off === null || Math.abs(off - this.off) > 0.12 ? off : this.off + (off - this.off) * 0.02; // the rules' clock in the sound's own: followed slowly, so that a slow picture does not make it limp
    const R = m.rules, // its tempo (a knob can turn it, js/move/devices/): the sixteenth k sounds at timeAt(R, k / 4)
      until = now + 0.14;
    let k = Math.ceil(beatAt(R, now) * 4);
    if (this.next < k || this.next > k + 16) this.next = k;
    for (; timeAt(R, this.next / 4) < until; this.next++)
      this.play(this.next, timeAt(R, this.next / 4) + this.off + 0.02);
  }
  play(k, t) {
    const i = ((k % 16) + 16) % 16,
      bar = Math.floor(k / 16),
      t1 = t + (i % 2 ? 0.012 : 0),
      full = bar % 8 < 7; // a little swing; every eighth bar the drums alone
    if (KICK[i]) this.tone(t1, 'sine', 148, 46, 0.2, 0.95 * KICK[i], 0.06);
    if (SNARE[i]) {
      this.hiss(t1, 1800, 0.7, 0.15, 0.6 * SNARE[i]);
      this.tone(t1, 'triangle', 235, 170, 0.1, 0.4 * SNARE[i], 0.03);
    }
    if (HAT[i]) this.hiss(t1, 8200, 0.8, i === 14 ? 0.16 : 0.04, 0.2 * HAT[i]);
    const n = full && BASS[((bar % 4) + 4) % 4][i];
    if (n) this.bass(t1, hz(n + 12), 0.2);
  }
  env(t, v, T) {
    const g = this.ac.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + T);
    g.connect(this.out);
    return g;
  }
  tone(t, type, f0, f1, T, v, slide) {
    const o = this.ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + slide);
    o.connect(this.env(t, v, T));
    o.start(t);
    o.stop(t + T + 0.02);
  }
  hiss(t, f, q, T, v) {
    const s = this.ac.createBufferSource(),
      b = this.ac.createBiquadFilter();
    s.buffer = this.noise;
    b.type = f > 5000 ? 'highpass' : 'bandpass';
    b.frequency.value = f;
    b.Q.value = q;
    s.connect(b).connect(this.env(t, v, T));
    s.start(t, (t * 7.3) % 0.7, T + 0.02);
  }
  bass(t, f, T) {
    const o = this.ac.createOscillator(),
      l = this.ac.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.value = f;
    l.type = 'lowpass';
    l.frequency.setValueAtTime(620, t);
    l.frequency.exponentialRampToValueAtTime(160, t + T);
    l.Q.value = 4;
    o.connect(l).connect(this.env(t, 0.42, T));
    o.start(t);
    o.stop(t + T + 0.02);
  }
}
