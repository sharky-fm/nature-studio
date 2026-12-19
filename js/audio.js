// Sound of Move mode: steps by what is underfoot, hands, landings by their force, cloth, rope, sliding, the air at speed,
// and a quiet wood around it: wind in the leaves, as much as there are leaves where you stand, the creek when you come
// near it, a few birds with long rests between them. Design mode is silent.
//
//   sound.on(type, data)     play what belongs to an event. The types and fields are those of js/move/events.js:
//                            footstep jump land vault grab release slide crouch roll kick   (data.pos = where, data.surface, ...)
//   sound.bind(events)       listen to an event source with on('*', fn)
// While the Mover has no such source, watch() below reads the same events off the body, frame by frame.
//
// Samples: assets/sound (CC0, see CREDITS.md). Everything else is made here from noise and simple tones.
// A page may only make sound after a tap or a key: the first one starts it. The switch ("Sound", or the M key) is kept.
import * as THREE from 'three';
import { ctx } from './ctx.js';
import { flag, registerFlag } from './ui/flags.js';
import { onFrame, ORDER } from './loop.js';

const DIR = './assets/sound/';
const FAMILY = {
  leaves: ['step-leaves-1', 'step-leaves-2', 'step-leaves-3', 'step-leaves-4'],
  soil: ['step-soil-1', 'step-soil-2', 'step-soil-3', 'step-soil-4'],
  wood: ['step-wood-1', 'step-wood-2', 'step-wood-3'],
  stone: ['step-stone-1', 'step-stone-2', 'step-stone-3'],
  slap: ['hand-slap-1', 'hand-slap-2'],
  cloth: ['cloth-1', 'cloth-2', 'cloth-3'],
  soft: ['land-soft'],
  hard: ['land-hard'],
};
const UNDER = {
  ground: 'leaves',
  wood: 'wood',
  log: 'wood',
  stump: 'wood',
  rock: 'stone',
  block: 'stone', // a wall of stone (js/parkour.js, 2026-12-17)
  net: 'cloth',
  rope: 'cloth',
};
const rnd = (a, b) => a + (b - a) * Math.random(),
  clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export const ON = registerFlag({
  name: 'sound',
  type: 'switch',
  def: true,
  label: 'Sound',
  where: 'move',
  onChange: () => sound.level(),
});

// ---------------------------------------------------------------- the instrument: one AudioContext (or an offline one, for the test)
export class Instrument {
  constructor(ac) {
    this.ac = ac;
    this.buf = {};
    this.last = {};
    this.out = ac.createGain();
    this.out.gain.value = 0;
    const lim = ac.createDynamicsCompressor();
    lim.threshold.value = -10;
    lim.ratio.value = 6;
    lim.attack.value = 0.003;
    lim.release.value = 0.18;
    this.out.connect(lim).connect(ac.destination);
    this.dry = ac.createGain();
    this.dry.connect(this.out);
    this.wet = ac.createConvolver();
    this.wet.buffer = this.woods();
    const w = ac.createGain();
    w.gain.value = 0.9;
    this.wet.connect(w).connect(this.out);
    this.hiss = this.noise(7, 0);
    this.brown = this.noise(9, 1);
  }
  noise(seconds, dark) {
    // white, or darker the more it is summed; loops without a click
    const sr = this.ac.sampleRate,
      n = Math.floor(seconds * sr),
      b = this.ac.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let y = 0;
      for (let i = 0; i < n; i++) {
        const x = Math.random() * 2 - 1;
        y = dark ? (y + 0.03 * x) / 1.03 : x;
        d[i] = dark ? y * 4 : x * 0.6;
      }
      const f = Math.floor(sr * 0.2);
      for (let i = 0; i < f; i++) {
        const k = i / f;
        d[i] = d[i] * k + d[n - f + i] * (1 - k);
      }
    }
    b.loopEnd = seconds - 0.2;
    return b;
  }
  pinkNoise(seconds) {
    // as much in each octave as in the next (Paul Kellet's three poles): the stuff wind is made of; loops without a click
    const sr = this.ac.sampleRate,
      n = Math.floor(seconds * sr),
      b = this.ac.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let b0 = 0,
        b1 = 0,
        b2 = 0;
      for (let i = 0; i < n; i++) {
        const x = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + x * 0.099046;
        b1 = 0.963 * b1 + x * 0.2965164;
        b2 = 0.57 * b2 + x * 1.0526913;
        d[i] = (b0 + b1 + b2 + x * 0.1848) * 0.11;
      }
      const f = Math.floor(sr * 0.2);
      for (let i = 0; i < f; i++) {
        const k = i / f;
        d[i] = d[i] * k + d[n - f + i] * (1 - k);
      }
    }
    b.loopEnd = seconds - 0.2;
    return b;
  }
  woods() {
    // how a wood answers: a short, soft, dark tail with a few early echoes off the trunks
    const sr = this.ac.sampleRate,
      n = Math.floor(1.3 * sr),
      b = this.ac.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let y = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        y += (Math.random() * 2 - 1 - y) * 0.35;
        d[i] = y * 0.1 * Math.exp(-t * 5.5);
      }
      for (let k = 0; k < 9; k++) d[Math.floor(rnd(0.012, 0.11) * sr)] += rnd(0.06, 0.2) * (k % 2 ? 1 : -1);
    }
    return b;
  }
  loop(buffer) {
    const s = this.ac.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.loopEnd = buffer.loopEnd || buffer.duration;
    s.start(0, Math.random() * 2);
    return s;
  }
  filter(type, f, q = 0.7) {
    const x = this.ac.createBiquadFilter();
    x.type = type;
    x.frequency.value = f;
    x.Q.value = q;
    return x;
  }
  gain(v) {
    const g = this.ac.createGain();
    g.gain.value = v;
    return g;
  }
  async load() {
    const all = [...new Set([...Object.values(FAMILY).flat(), 'brook', 'rush'])]; // running water: tools/assets/brook.py
    await Promise.all(
      all.map(async (n) => {
        try {
          this.buf[n] = await this.ac.decodeAudioData(await (await fetch(`${DIR}${n}.ogg`)).arrayBuffer());
        } catch (e) {
          console.warn(`sound ${n}: ${e.message}`);
        }
      }),
    );
  }
  place(pos) {
    // a point in the world, or straight to both ears
    if (!pos) return this.dry;
    const p = this.ac.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 5;
    p.rolloffFactor = 1;
    p.positionX.value = pos.x;
    p.positionY.value = pos.y;
    p.positionZ.value = pos.z;
    p.connect(this.dry);
    return p;
  }
  // one of a family: never one of the last few (of four samples the last two rest), each time another speed, start and tone
  play(family, { pos = null, gain = 0.5, rate = 1, at = 0, wet = 0.12, cut = 0 } = {}) {
    const names = FAMILY[family].filter((n) => this.buf[n]);
    if (!names.length || gain < 0.01) return;
    const rest = (this.last[family] ||= []),
      may = names.filter((n) => !rest.includes(n)),
      name = may[Math.floor(Math.random() * may.length)];
    rest.push(name);
    while (rest.length > Math.min(names.length - 1, Math.ceil(names.length / 2))) rest.shift();
    const s = this.ac.createBufferSource(),
      g = this.gain(1.7 * gain * rnd(0.85, 1.12)),
      t = this.ac.currentTime + at;
    s.buffer = this.buf[name];
    s.playbackRate.value = rate * rnd(0.9, 1.1);
    let tail = s;
    if (cut) {
      const f = this.filter('lowpass', cut * rnd(0.75, 1.25));
      s.connect(f);
      tail = f;
    }
    tail.connect(g);
    g.connect(this.place(pos));
    if (wet) {
      const w = this.gain(wet);
      g.connect(w);
      w.connect(this.wet);
    }
    s.start(t);
  }
  // dry leaves and twigs under a shoe: a handful of tiny cracks, another pattern every time
  crunch({ pos, gain = 0.1, n = 6, T = 0.11, at = 0 }) {
    const t0 = this.ac.currentTime + at,
      b = this.filter('bandpass', rnd(2300, 4300), 0.8),
      g = this.gain(gain);
    b.connect(g).connect(this.place(pos));
    for (let k = 0; k < n; k++) {
      const t = t0 + T * Math.random() ** 1.4,
        v = this.gain(0),
        s = this.ac.createBufferSource(),
        L = rnd(0.004, 0.018);
      s.buffer = this.hiss;
      v.gain.setValueAtTime(rnd(0.25, 1), t);
      v.gain.exponentialRampToValueAtTime(0.01, t + L);
      s.connect(v).connect(b);
      s.start(t, Math.random() * 6, L + 0.01);
    }
  }
  // a short scrape of filtered noise: a hand on bark, a shoe that slips
  scrape({ pos, gain = 0.2, f = 1500, q = 0.9, T = 0.22, at = 0 }) {
    if (![gain, f, q, T, at].every(Number.isFinite)) return; // a number that is not one would throw in the audio graph
    const t = this.ac.currentTime + at,
      s = this.ac.createBufferSource(),
      g = this.gain(0),
      b = this.filter('bandpass', f * rnd(0.85, 1.15), q);
    s.buffer = this.hiss;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + T * 0.2);
    g.gain.exponentialRampToValueAtTime(0.001, t + T);
    b.frequency.setValueAtTime(b.frequency.value, t);
    b.frequency.linearRampToValueAtTime(b.frequency.value * 0.7, t + T);
    s.connect(b).connect(g).connect(this.place(pos));
    s.start(t, Math.random() * 3, T + 0.05);
  }
  // a rope under load: a slow stick-slip, dozens of tiny ticks through two narrow resonances
  creak({ pos, gain = 0.1 }) {
    const t0 = this.ac.currentTime,
      T = rnd(0.28, 0.6),
      n = Math.floor(T * rnd(38, 60)),
      a = this.filter('bandpass', rnd(380, 560), 9),
      b = this.filter('bandpass', rnd(900, 1300), 7),
      g = this.gain(gain * 9),
      o = this.place(pos);
    a.connect(g);
    b.connect(g);
    g.connect(o);
    let t = t0;
    for (let k = 0; k < n; k++) {
      const u = k / n,
        s = this.ac.createBufferSource(),
        v = this.gain(Math.sin(Math.PI * u) * rnd(0.4, 1));
      s.buffer = this.hiss;
      s.connect(v);
      v.connect(a);
      v.connect(b);
      s.start(t, Math.random() * 3, 0.004);
      t += (T / n) * rnd(0.7, 1.3) * (1.25 - 0.5 * u);
    }
  }
  // ---------------- the wood: the wind itself, the crowns far off, the leaves right above, and water. How much of each is
  // told by around(); the gusts come and go by themselves (breathe), the air past the ears goes with speed (rush).
  // The wind is made the way it sounds outdoors (after Andy Farnell, Designing Sound): pink noise through two broad bands
  // that slide up as a gust grows and wander a little on their own, so it never sits on one note; in a strong gust in the
  // open a thin whistle over it; and under the leaves the wind is mostly heard as leaves.
  ambience() {
    const A = (this.amb = { gain: this.gain(0) });
    A.gain.connect(this.out);
    this.pink ||= this.pinkNoise(10);
    const add = (buffer, chain, v) => {
      const s = this.loop(buffer),
        g = this.gain(v);
      let x = s;
      for (const f of chain) {
        x.connect(f);
        x = f;
      }
      x.connect(g).connect(A.gain);
      return g;
    };
    A.low = add(this.brown, [this.filter('highpass', 50, 0.5), this.filter('lowpass', 200, 0.5)], 0.01); // the ground's hum
    A.b1 = this.filter('bandpass', 300, 1.3);
    A.b2 = this.filter('bandpass', 650, 2.2);
    A.body = add(this.pink, [A.b1], 0.0);
    A.body2 = add(this.pink, [A.b2], 0.0);
    A.tone = this.filter('bandpass', 1100, 16);
    A.whistle = add(this.pink, [A.tone], 0.0);
    A.leaf = add(this.leaves(13, true), [this.filter('highpass', 900, 0.5), this.filter('lowpass', 5500, 0.5)], 0.0);
    A.near = add(this.leaves(), [this.filter('bandpass', 4300, 0.55)], 0.0);
    // past the ears, with speed: darker and steadier slow, brighter and beaten by the head's own wake fast (rush)
    A.cut = this.filter('lowpass', 400, 0.6);
    A.buffet = this.gain(1);
    A.air = add(this.pink, [A.cut, A.buffet], 0.0);
    const lfo = this.ac.createOscillator(),
      lfo2 = this.ac.createOscillator();
    A.beat = this.gain(0);
    lfo.frequency.value = 6.3;
    lfo2.frequency.value = 2.3;
    lfo.connect(A.beat);
    lfo2.connect(A.beat);
    A.beat.connect(A.buffet.gain);
    A.beatRate = lfo.frequency;
    lfo.start();
    lfo2.start();
    A.slide = add(this.hiss, [this.filter('bandpass', 1500, 0.7)], 0.0);
    this.gust = 0.4;
    this.drift = 0;
    this.puff = 0;
    this.wood = { leaves: 0.6, over: 0.6, water: 0, pan: 0 };
  }
  // the air past the ears at a speed v (m/s): heard from a fast run on, a roar at a fall's speed
  rush(v) {
    const A = this.amb;
    if (!A) return;
    const k = clamp((v - 4.5) / 14, 0, 1),
      now = this.ac.currentTime;
    A.air.gain.setTargetAtTime(0.24 * k ** 1.3, now, 0.12);
    A.cut.frequency.setTargetAtTime(350 + 2600 * k, now, 0.15);
    A.beat.gain.setTargetAtTime(0.06 + 0.22 * k, now, 0.2);
    A.beatRate.setTargetAtTime(5 + 7 * k, now, 0.3);
  }
  // leaves that touch each other: noise that flutters, both ears on their own; quick = many small ones far off
  leaves(seconds = 11, quick = false) {
    const sr = this.ac.sampleRate,
      n = Math.floor(seconds * sr),
      b = this.ac.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let env = 0,
        goal = 0.5,
        left = 0,
        slow = 0.5;
      for (let i = 0; i < n; i++) {
        if (left-- <= 0) {
          left = sr * (quick ? rnd(0.004, 0.025) : rnd(0.012, 0.07));
          slow += (Math.random() - slow) * (quick ? 0.02 : 0.06);
          goal = Math.random() ** 2 * (0.4 + slow);
        }
        env += (goal - env) * (quick ? 0.008 : 0.0025);
        d[i] = (Math.random() * 2 - 1) * env * 1.5;
      }
      const f = Math.floor(sr * 0.2);
      for (let i = 0; i < f; i++) {
        const k = i / f;
        d[i] = d[i] * k + d[n - f + i] * (1 - k);
      }
    }
    b.loopEnd = seconds - 0.2;
    return b;
  }
  // What is round the listener: leaves 0..1 (how much of the sky the crowns close within 20 m), over 0..1 (right above),
  // water 0..1 (1 = standing at it), pan -1..1 (which side it is on), fall 0..1 (how steeply it runs).
  around({ leaves, over, water = 0, pan = 0, fall = 0 }) {
    Object.assign(this.wood, { leaves, over, water, pan, fall });
    if (!this.amb) return;
    if (water > 0.01 && !this.creek && this.buf.brook && this.buf.rush) {
      // when one first comes near: the rush of all of it and a little babble, two loops of different length, so that the pair never repeats
      const W = (this.creek = {
        gain: this.gain(0),
        pan: this.ac.createStereoPanner(),
        cut: this.filter('lowpass', 2000, 0.4),
      });
      W.gain.connect(W.cut).connect(W.pan).connect(this.amb.gain);
      for (const [name, v] of [
        ['rush', 1],
        ['brook', 0.6],
      ])
        this.loop(this.buf[name]).connect(this.gain(v)).connect(W.gain);
    }
    if (this.creek) {
      const t = this.ac.currentTime,
        W = this.creek;
      // by the water it is heard over the leaves (tests/audio-render.mjs)
      W.gain.gain.setTargetAtTime(0.15 * water ** 1.5 * (0.75 + 0.5 * fall), t, 0.6);
      W.cut.frequency.setTargetAtTime(900 + 6500 * water, t, 0.6);
      W.pan.pan.setTargetAtTime(pan * 0.7, t, 0.5);
    }
  }
  breathe(t) {
    // a few times a second: the gust wanders, with lulls in which hardly a leaf moves
    const A = this.amb;
    if (!A) return;
    const W = this.wood;
    // a slow swell, a drift that is never the same twice, and now and then a puff that comes up fast and dies away slowly
    this.drift = clamp(this.drift * 0.97 + (Math.random() - 0.5) * 0.09, -0.3, 0.3);
    if (Math.random() < 0.025) this.puff = Math.max(this.puff, rnd(0.2, 0.45));
    else this.puff *= 0.9;
    const g = (this.gust = clamp(
        0.38 +
          0.26 * Math.sin(t * 0.21) +
          0.2 * Math.sin(t * 0.077 + 2) +
          0.1 * Math.sin(t * 0.53 + 1) +
          0.08 * Math.sin(t * 0.031) +
          this.drift +
          this.puff,
        0.03,
        1,
      )),
      now = this.ac.currentTime,
      open = 1 - 0.65 * W.leaves, // under closed crowns the wind itself is heard less, its leaves more
      sway = 1 + 0.12 * Math.sin(t * 0.9) + 0.06 * Math.sin(t * 2.3 + 1);
    A.low.gain.setTargetAtTime(0.006 + 0.012 * g * open, now, 1.2);
    A.body.gain.setTargetAtTime((0.012 + 0.13 * g ** 1.6) * open, now, 0.7);
    A.body2.gain.setTargetAtTime(0.085 * Math.max(0, g - 0.25) ** 1.5 * open, now, 0.6);
    A.b1.frequency.setTargetAtTime((200 + 420 * g) * sway, now, 0.8);
    A.b2.frequency.setTargetAtTime((480 + 900 * g) * (2 - sway), now, 0.7);
    A.whistle.gain.setTargetAtTime(0.05 * Math.max(0, g - 0.6) ** 1.4 * (1 - 0.8 * W.leaves), now, 0.5);
    A.tone.frequency.setTargetAtTime((800 + 700 * g) * sway, now, 0.6);
    A.leaf.gain.setTargetAtTime((0.006 + 0.07 * g * g) * W.leaves, now, 0.9);
    A.near.gain.setTargetAtTime(0.13 * Math.max(0, g - 0.3) ** 1.3 * W.over, now, 0.6);
  }
  // ---------------- birds: whistles with a bend and a breath of vibrato, far off, mostly heard through the wood
  whistle(dest, t, T, f0, f1, v, vib = 0) {
    const o = this.ac.createOscillator(),
      o2 = this.ac.createOscillator(),
      g = this.gain(0),
      h = this.gain(0.08);
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + T);
    o2.frequency.setValueAtTime(f0 * 2, t);
    o2.frequency.exponentialRampToValueAtTime(f1 * 2, t + T);
    if (vib) {
      const l = this.ac.createOscillator(),
        d = this.gain(vib * f0);
      l.frequency.value = rnd(24, 32);
      l.connect(d);
      d.connect(o.frequency);
      l.start(t);
      l.stop(t + T);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + Math.min(0.03, T * 0.3));
    g.gain.setValueAtTime(v, t + T * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + T);
    o.connect(g);
    o2.connect(h);
    h.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + T + 0.02);
    o2.start(t);
    o2.stop(t + T + 0.02);
  }
  bird(kind = Math.floor(Math.random() * 4), level = 1) {
    const far = this.gain(rnd(0.35, 1) * level),
      p = this.ac.createStereoPanner(),
      w = this.gain(0.8),
      d = this.gain(0.35),
      lp = this.filter('lowpass', 6500, 0.3);
    p.pan.value = rnd(-0.85, 0.85);
    far.connect(lp).connect(p);
    p.connect(w);
    w.connect(this.wet);
    p.connect(d);
    d.connect(this.amb ? this.amb.gain : this.out);
    const t = this.ac.currentTime + 0.05,
      v = 0.032;
    if (kind === 0) {
      const f = rnd(3500, 3900);
      this.whistle(far, t, 0.42, f, f * 0.99, v);
      this.whistle(far, t + 0.5, 0.48, f * 0.86, f * 0.85, v);
    } // a chickadee's two notes
    else if (kind === 1) {
      let f = rnd(2300, 2600);
      for (let k = 0; k < 4; k++)
        this.whistle(far, t + k * rnd(0.26, 0.32), 0.2, f * rnd(0.9, 1.25), f * rnd(0.9, 1.15), v * 0.9, 0.012);
    } // a robin-like phrase
    else if (kind === 2) {
      const f = rnd(4200, 4700),
        n = Math.floor(rnd(7, 13));
      for (let k = 0; k < n; k++) this.whistle(far, t + k * 0.085, 0.06, f * 1.06, f * 0.93, v * 0.55);
    } // a trill on one note
    else {
      const f = rnd(2700, 3000);
      this.whistle(far, t, 0.16, f * 0.8, f * 1.1, v * 0.8, 0.02);
      this.whistle(far, t + 0.2, 0.5, f, f * 0.96, v * 0.8, 0.035);
    } // a thrush's slow flute
  }
}

// ---------------------------------------------------------------- what an event sounds like
let I = null,
  starting = null,
  birdAt = 6,
  creakAt = 0,
  stepAt = 0;
export const sound = {
  get instrument() {
    return I;
  }, // for a way to move that has sounds of its own (js/move/blade-sound.js); null before the first tap
  get running() {
    return !!I && I.ac.state === 'running';
  },
  // the first tap or key. Safe to call again and again.
  start() {
    if (I) {
      if (I.ac.state === 'suspended' && ON.value && !document.hidden) I.ac.resume();
      return starting;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !ON.value) return null;
    I = new Instrument(new AC({ latencyHint: 'interactive' }));
    I.ambience();
    this.level();
    return (starting = I.load());
  },
  level() {
    // full in Move mode, silent elsewhere, when muted, or when the page is away
    if (!I) {
      if (ON.value && ctx.mode === 'move') this.start();
      return;
    }
    const on = ON.value && ctx.mode === 'move' && !document.hidden,
      t = I.ac.currentTime,
      quiet = ctx.mover?.paused ? 0.35 : 1;
    if (on && I.ac.state === 'suspended') I.ac.resume();
    I.out.gain.cancelScheduledValues(t);
    I.out.gain.setTargetAtTime(on ? 0.95 * quiet : 0, t, on ? 0.25 : 0.08);
    I.amb.gain.gain.setTargetAtTime(on ? 1 : 0, t, on ? 1.2 : 0.1);
    clearTimeout(this.rest);
    if (!on)
      this.rest = setTimeout(() => {
        if (!(ON.value && ctx.mode === 'move' && !document.hidden)) I.ac.suspend();
      }, 800);
  },
  bind(events) {
    return events.on('*', (e) => this.on(e.type, e));
  },
  on(type, d = {}) {
    if (I && I.ac.state === 'running' && ON.value && ctx.mode === 'move') HEAR[type]?.(d);
  },
};

export const HEAR = {
  footstep(d) {
    const v = d.speed || 0,
      hard = clamp((v - 1) / 5, 0, 1),
      f = UNDER[d.surface] || 'leaves',
      now = I.ac.currentTime;
    if (now - stepAt < 0.09) return;
    stepAt = now;
    const foot = d.foot === 'r' ? 1.02 : 0.98,
      low = d.state === 'crawl' ? 0.45 : 1;
    I.play(f, {
      pos: d.pos,
      gain: (0.16 + 0.42 * hard) * low * (f === 'stone' ? 1.5 : f === 'wood' ? 1.4 : 1),
      rate: foot * (1 - 0.06 * hard),
      cut: 2600 + 6000 * hard,
    });
    if (f === 'leaves') {
      I.crunch({
        pos: d.pos,
        gain: (0.05 + 0.16 * hard) * low * rnd(0.4, 1.3),
        n: 3 + Math.floor(rnd(0, 4) + 4 * hard),
      });
      if (v > 2.5) I.play('soil', { pos: d.pos, gain: (0.12 + 0.3 * hard) * rnd(0.6, 1.2), rate: 0.82, wet: 0.05 });
    } // the weight under the leaves
    if (f === 'cloth') I.creak({ pos: d.pos, gain: 0.03 });
    if (v > 4 && Math.random() < 0.35) I.play('cloth', { pos: d.pos, gain: 0.09, wet: 0 });
  },
  jump(d) {
    I.play('cloth', { pos: d.pos, gain: 0.22, rate: 1.1, wet: 0 });
    I.play(UNDER[d.surface] || 'soil', { pos: d.pos, gain: d.run ? 0.5 : 0.34, rate: 0.92 });
  },
  land(d) {
    const vy = d.vy || 0,
      k = clamp((vy - 1.5) / 6, 0, 1),
      f = UNDER[d.surface] || 'leaves';
    if (d.how === 'net') {
      I.play('cloth', { pos: d.pos, gain: 0.4, rate: 0.75 });
      I.creak({ pos: d.pos, gain: 0.08 });
      return;
    }
    I.play(f, { pos: d.pos, gain: 0.3 + 0.6 * k, rate: 0.9 - 0.1 * k, wet: 0.2 });
    I.play(f, { pos: d.pos, gain: 0.2 + 0.4 * k, rate: 1.02, at: rnd(0.02, 0.06) }); // two feet
    if (vy > 2.5) I.play('soft', { pos: d.pos, gain: 0.25 + 0.5 * k, rate: 1 - 0.12 * k });
    if (d.how === 'hard' || vy > 6.2) {
      I.play('hard', { pos: d.pos, gain: 0.35 + 0.5 * k, rate: 0.92, wet: 0.3 });
      if (document.documentElement.classList.contains('touch')) navigator.vibrate?.(d.how === 'hard' ? 45 : 20);
    }
  },
  roll(d) {
    I.play('soft', { pos: d.pos, gain: 0.5, rate: 0.9 });
    I.play('cloth', { pos: d.pos, gain: 0.45, at: 0.1, rate: 0.85 });
    I.play('leaves', { pos: d.pos, gain: 0.45, at: 0.16, rate: 0.75 });
    I.play('cloth', { pos: d.pos, gain: 0.3, at: 0.3 });
  },
  vault(d) {
    const p = d.hand || d.pos;
    I.play('slap', { pos: p, gain: 0.42, rate: 1.05 });
    I.play(UNDER[d.obstacle === 'boulder' ? 'rock' : d.obstacle] || 'wood', { pos: p, gain: 0.3, rate: 0.8 });
    I.play('cloth', { pos: d.pos, gain: 0.26, at: 0.1 });
  },
  grab(d) {
    if (d.what === 'rope') {
      I.play('slap', { pos: d.pos, gain: 0.22, rate: 0.8, cut: 2200 });
      I.creak({ pos: d.pos, gain: 0.12 });
      return;
    }
    I.play('slap', { pos: d.to || d.pos, gain: 0.4, rate: d.what === 'trunk' ? 0.85 : 1 });
    I.play('slap', { pos: d.to || d.pos, gain: 0.3, rate: 0.95, at: rnd(0.04, 0.09) });
    I.scrape({ pos: d.pos, gain: 0.14, f: d.what === 'trunk' ? 1100 : 1700, T: 0.3, at: 0.12 });
    if (!d.low) I.play('cloth', { pos: d.pos, gain: 0.25, at: 0.25 });
  },
  release(d) {
    I.play('cloth', { pos: d.pos, gain: 0.22 });
    if (d.what === 'rope') I.creak({ pos: d.pos, gain: 0.06 });
  },
  web(d) {
    // a line shoots out, and takes hold
    if (!d.on) {
      I.play('cloth', { pos: d.pos, gain: 0.2, rate: 1.1 });
      return;
    }
    I.scrape({ pos: d.pos, gain: 0.3, f: 4200, q: 1.4, T: 0.1 });
    I.scrape({ pos: d.pos, gain: 0.16, f: 2300, q: 2.5, T: 0.17, at: 0.05 });
    I.play('slap', { pos: d.at, gain: 0.3, rate: 1.2, at: 0.1 });
    I.creak({ pos: d.pos, gain: 0.05 });
  },
  gibbon(d) {
    // a hand round a branch and its leaves; letting go; and, when he sits still for long, a call of two notes that rise
    const v = clamp((d.speed || 0) / 7, 0, 1);
    if (d.what === 'catch') {
      I.play('slap', { pos: d.pos, gain: 0.14 + 0.2 * v, rate: rnd(0.95, 1.15), cut: 3200 });
      I.play('leaves', { pos: d.pos, gain: 0.1 + 0.26 * v, rate: rnd(1.15, 1.4), at: 0.03 });
      if (v > 0.5) I.creak({ pos: d.pos, gain: 0.04 * v });
    } else if (d.what === 'release' || d.what === 'leap')
      I.play('leaves', { pos: d.pos, gain: 0.08 + 0.16 * v, rate: rnd(1.3, 1.55) });
    else if (d.what === 'land') I.play('leaves', { pos: d.pos, gain: 0.2, rate: 1.1 });
    else if (d.what === 'call') {
      const o = I.gain(1),
        t = I.ac.currentTime + 0.05,
        f = rnd(480, 560);
      o.connect(I.place(d.pos));
      o.connect(I.wet);
      I.whistle(o, t, 0.5, f, f * 1.7, 0.07);
      I.whistle(o, t + 0.62, 0.34, f * 1.15, f * 1.9, 0.08);
      I.whistle(o, t + 1.05, 0.3, f * 1.2, f * 2, 0.06);
    }
  },
  squirrel(d) {
    // claws on bark, leaves where he leaps and lands; and, sitting still for long, he scolds: dry knocks in the throat, then one long whine
    const v = clamp((d.speed || 0) / 6, 0, 1),
      wood = (d.limb !== null && d.limb < 1e6) || d.limb >= 2e6;
    if (d.what === 'step') {
      if (wood) {
        I.scrape({ pos: d.pos, gain: 0.02 + 0.05 * v, f: 3600, q: 1.3, T: 0.035 });
        I.play('wood', { pos: d.pos, gain: 0.025 + 0.06 * v, rate: rnd(1.9, 2.4), wet: 0.05 });
      } else I.crunch({ pos: d.pos, gain: 0.02 + 0.05 * v, n: 3, T: 0.04 });
    } else if (d.what === 'leap') I.play('leaves', { pos: d.pos, gain: 0.07 + 0.1 * v, rate: rnd(1.4, 1.7) });
    else if (d.what === 'land') {
      I.play(wood ? 'wood' : 'soil', { pos: d.pos, gain: 0.1 + 0.16 * v, rate: rnd(1.5, 1.8) });
      I.play('leaves', { pos: d.pos, gain: 0.12 + 0.2 * v, rate: rnd(1.2, 1.45), at: 0.02 });
    } else if (d.what === 'acorn') {
      const o = I.gain(1),
        t = I.ac.currentTime;
      o.connect(I.dry);
      I.whistle(o, t, 0.09, 1250, 1280, 0.05);
      I.whistle(o, t + 0.09, 0.2, 1880, 1900, 0.05);
    } else if (d.what === 'chatter') {
      const o = I.gain(1),
        t = I.ac.currentTime + 0.05,
        n = 4 + Math.floor(rnd(0, 4));
      o.connect(I.place(d.pos));
      o.connect(I.wet);
      let at = 0;
      for (let k = 0; k < n; k++) {
        I.whistle(o, t + at, 0.055, rnd(1500, 1700), 900, 0.05);
        I.scrape({ pos: d.pos, gain: 0.07, f: 2100, q: 2.2, T: 0.05, at: 0.05 + at });
        at += rnd(0.12, 0.17);
      }
      I.whistle(o, t + at + 0.04, 0.5, 2100, 1250, 0.035, 0.05);
    }
  },
  kick(d) {
    I.play(d.from === 'wall' ? 'stone' : 'wood', { pos: d.pos, gain: 0.5, rate: 0.75 });
    I.scrape({ pos: d.pos, gain: 0.2, f: 1300, T: 0.16 });
  },
  // a chain of parkour moves (js/move/combo.js): from the third move on, a soft note that climbs a step with every move of it
  move(d) {
    if (!(d.chain >= 3)) return;
    const o = I.gain(1),
      t = I.ac.currentTime + 0.02,
      f = 660 * Math.pow(2, Math.min(d.chain - 3, 9) / 12);
    o.connect(I.dry);
    I.whistle(o, t, 0.12, f, f * 1.01, 0.03);
  },
  slide(d) {
    if (d.on === true) {
      I.play('leaves', { pos: d.pos, gain: 0.5, rate: 0.7 });
      I.play('cloth', { pos: d.pos, gain: 0.3 });
    } else if (d.on === false) I.play('leaves', { pos: d.pos, gain: 0.3, rate: 0.9 });
  },
  crouch(d) {
    if (d.on) I.play('cloth', { pos: d.pos, gain: 0.14, rate: 0.9, wet: 0 });
  },
  hold(d) {
    const v = clamp((d.speed || 0) / 7, 0, 1),
      hand = /Hand/.test(d.limb),
      now = I.ac.currentTime;
    if (now - stepAt < 0.05) return;
    stepAt = now;
    I.play(hand ? 'slap' : 'stone', {
      pos: d.at || d.pos,
      gain: (hand ? 0.07 : 0.16) + 0.2 * v,
      rate: hand ? 1.1 : 0.95 + 0.1 * v,
      cut: 2400 + 4000 * v,
    });
    if (!hand && v < 0.3 && Math.random() < 0.5) I.scrape({ pos: d.pos, gain: 0.05, f: 1900, T: 0.12 });
  }, // on rock
  breath(d) {
    if (!Number.isFinite(d.hard)) return; // swimming's breath ({ out }) has its own sound (js/move/swim-page.js); this is the climber's
    I.scrape({ pos: d.pos, gain: 0.05 + 0.1 * d.hard, f: 720, q: 0.9, T: 0.34 });
    I.scrape({ pos: d.pos, gain: 0.04 + 0.07 * d.hard, f: 480, q: 0.9, T: 0.4, at: 0.42 });
  }, // his arms give out
  climb(d) {
    I.scrape({ pos: d.pos, gain: 0.1, f: 1200, T: 0.2 });
    if (Math.random() < 0.5) I.play('cloth', { pos: d.pos, gain: 0.08, wet: 0 });
  }, // hand over hand
};

// ---------------------------------------------------------------- every frame
const under = (s) =>
  !s
    ? 'ground'
    : s.kind === 'floor' || s.kind === 'ramp' || s.kind === 'helix'
      ? 'wood'
      : s.kind === 'span'
        ? s.net
          ? 'net'
          : 'rope'
        : s.c.kind === 'boulder'
          ? 'rock'
          : s.c.kind;
let was = null;
function watch(m, b) {
  // the events of a Mover that does not tell them
  const now = { state: b.state, half: Math.floor((b.ph || 0) / Math.PI), land: m.lastLanding, act: b.act },
    p = b.pos,
    sp = Math.hypot(b.vel.x, b.vel.z);
  if (was && was.body === b) {
    const from = was.state,
      to = now.state;
    if (now.land !== was.land && now.land)
      sound.on('land', {
        pos: p.clone(),
        vy: now.land.vy,
        surface: now.land.onNet ? 'net' : under(b.surf),
        how: now.land.onNet ? 'net' : to === 'roll' ? 'roll' : to === 'stun' ? 'hard' : 'feet',
      });
    if (to !== from) {
      if (to === 'air' && b.fromJump) sound.on('jump', { pos: p.clone(), run: sp > 2.8 });
      if (to === 'vault') sound.on('vault', { pos: p.clone(), hand: b.act?.hand?.clone(), obstacle: b.act?.c?.kind });
      if (to === 'mantle') sound.on('grab', { pos: p.clone(), what: 'ledge' });
      if (to === 'climb') sound.on('grab', { pos: p.clone(), what: 'trunk' });
      if (to === 'swing') sound.on('grab', { pos: p.clone(), what: 'rope' });
      if (from === 'swing' || from === 'climb')
        sound.on('release', { pos: p.clone(), what: from === 'swing' ? 'rope' : 'trunk' });
      if (to === 'roll') sound.on('roll', { pos: p.clone() });
      if (to === 'slide') sound.on('slide', { pos: p.clone(), on: true });
      if (from === 'slide') sound.on('slide', { pos: p.clone(), on: false });
    } else if (
      now.half !== was.half &&
      (to === 'ground' || to === 'balance' || to === 'line' || to === 'crawl') &&
      sp > 0.3
    )
      sound.on('footstep', {
        pos: p.clone(),
        speed: sp,
        foot: now.half % 2 ? 'r' : 'l',
        surface: under(b.surf),
        state: to,
      });
  }
  was = { ...now, body: b };
}

// One bird sings a few times, then it is quiet for a while, then perhaps another one. Returns how long until the next call (s).
let singer = 0,
  calls = 0;
export function nextBird(inst = I) {
  if (calls <= 0) {
    singer = (singer + 1 + Math.floor(Math.random() * 3)) % 4;
    calls = 1 + Math.floor(Math.random() * 3);
  }
  inst.bird(singer, rnd(0.5, 1));
  calls--;
  return calls > 0 ? rnd(3.5, 8) : rnd(16, 48);
}

// How much wood and water there is round a point: the canopy heights and the creek of the site's bundle (js/world/ground-maps.js).
// Without a bundle: an even, middling wood.
const M = {};
export function placeRound(p, ahead) {
  const maps = ctx.site?.maps,
    winter = flag('leaves')?.value === false;
  if (!maps?.at) return { leaves: winter ? 0.1 : 0.6, over: winter ? 0 : 0.5 };
  let sum = 0,
    n = 0,
    over = 0;
  for (const [r, k] of [
    [0, 1],
    [4, 4],
    [12, 6],
    [22, 8],
  ])
    for (let i = 0; i < k; i++) {
      const a = (i / k) * 6.283 + r,
        c = maps.at(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, M)?.canopy || 0,
        v = clamp((c - 3) / 9, 0, 1);
      sum += v;
      n++;
      if (r < 5) over += v / 5;
    }
  const out = { leaves: (sum / n) * (winter ? 0.15 : 1), over: over * (winter ? 0.05 : 1), water: 0, pan: 0, fall: 0 },
    st = ctx.site.bundle?.creek?.stations;
  if (!st?.length) return out;
  let best = 1e9,
    at = 0;
  for (let i = 0; i < st.length; i++) {
    const d = (st[i][0] - p.x) ** 2 + (st[i][1] - p.z) ** 2;
    if (d < best) {
      best = d;
      at = i;
    }
  }
  const d = Math.hypot(Math.sqrt(best), p.y - st[at][2]);
  if (d > 60) return out;
  const a = st[Math.max(0, at - 6)],
    b = st[Math.min(st.length - 1, at + 6)],
    run = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
    dx = st[at][0] - p.x,
    dz = st[at][1] - p.z,
    l = Math.hypot(dx, dz);
  out.water = clamp(1 - d / 60, 0, 1) ** 2;
  out.fall = clamp((Math.abs(b[2] - a[2]) / run) * 25, 0, 1);
  out.pan = ahead && l > 1 ? clamp((dx * -ahead.z + dz * ahead.x) / l, -1, 1) * clamp(d / 8, 0, 1) : 0;
  return out;
}

const fwd = new THREE.Vector3(),
  up = new THREE.Vector3();
let earT = 1,
  gustT = 0,
  climbY = 0,
  listening = null,
  lastPaused = false;
function frame(dt, t) {
  const m = ctx.mover;
  if (!m) return;
  if (m.rules?.events && listening !== m.rules.events) {
    listening = m.rules.events;
    sound.bind(listening);
  }
  if (ctx.mode !== 'move' || !I || I.ac.state !== 'running') {
    was = null;
    return;
  }
  if (!!m.paused !== lastPaused) {
    lastPaused = !!m.paused;
    sound.level();
  }
  const L = I.ac.listener,
    c = ctx.camera,
    now = I.ac.currentTime;
  c.getWorldDirection(fwd);
  up.set(0, 1, 0).applyQuaternion(c.quaternion);
  if (L.positionX) {
    for (const [k, v] of [
      ['positionX', c.position.x],
      ['positionY', c.position.y],
      ['positionZ', c.position.z],
      ['forwardX', fwd.x],
      ['forwardY', fwd.y],
      ['forwardZ', fwd.z],
      ['upX', up.x],
      ['upY', up.y],
      ['upZ', up.z],
    ])
      L[k].value = v;
  } else {
    L.setPosition(c.position.x, c.position.y, c.position.z);
    L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
  }
  if ((gustT += dt) > 0.3) {
    gustT = 0;
    I.breathe(t);
  }
  if (t > birdAt) birdAt = t + (ctx.place?.canopy ? 9 : nextBird()); // the rain forest has its own (js/world/rainforest/sound.js)
  if ((earT += dt) > 0.35) {
    earT = 0;
    I.around(placeRound(c.position, fwd));
  }
  ctx.place?.sound(I, c, fwd, m.paused); // a waterfall (js/world/place/fall.js)
  const b = m.body;
  if (!b || m.paused) {
    I.amb.air.gain.setTargetAtTime(0, now, 0.2);
    I.amb.slide.gain.setTargetAtTime(0, now, 0.1);
    return;
  }
  if (!listening) watch(m, b);
  const v = b.state === 'swing' ? b.swing?.sim?.live?.speed || 0 : Math.hypot(b.vel.x, b.vel.y, b.vel.z);
  for (const f of extras) f(I, c, dt);
  I.rush(v);
  I.amb.slide.gain.setTargetAtTime(
    b.state === 'slide' ? 0.12 + 0.1 * clamp(v / 6, 0, 1) : 0,
    now,
    b.state === 'slide' ? 0.05 : 0.08,
  );
  if (b.state === 'swing' && t > creakAt) {
    I.creak({ pos: b.pos, gain: 0.05 + 0.05 * clamp(v / 5, 0, 1) });
    creakAt = t + rnd(0.7, 1.5);
  }
  if (b.state === 'climb') {
    if (Math.abs(b.pos.y - climbY) > 0.42) {
      climbY = b.pos.y;
      sound.on('climb', { pos: b.pos });
    }
  } else climbY = b.pos.y;
}

export const extras = new Set(); // fn(instrument, camera, dt): what else sounds in Move mode, once a frame (js/world/creek/sound.js)
export const playWith = (instrument) => {
  I = instrument;
}; // for tests/audio-render.mjs: the events on an offline context

export function initAudio() {
  const wake = () => {
    if (ctx.mode === 'move') sound.start();
  };
  for (const e of ['pointerup', 'keydown', 'touchend']) addEventListener(e, wake, { passive: true, capture: true });
  addEventListener('keydown', (e) => {
    if (
      e.key.toLowerCase() === 'm' &&
      !e.repeat &&
      ctx.mode === 'move' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)
    ) {
      ON.set(!ON.value);
      ctx.mover.say(ON.value ? 'Sound on' : 'Sound off', 1500);
    }
  });
  document.addEventListener('visibilitychange', () => sound.level());
  let mode = ctx.mode;
  onFrame(
    'sound',
    (dt, t) => {
      if (ctx.mode !== mode) {
        mode = ctx.mode;
        if (mode === 'move' && navigator.userActivation?.hasBeenActive) sound.start();
        sound.level();
      }
      frame(dt, t);
    },
    ORDER.last,
  );
}
