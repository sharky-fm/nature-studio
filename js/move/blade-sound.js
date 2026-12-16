// The sound of rollerblades, made here from noise: the wheels on the ground, louder and higher with speed, a dry rumble on a path, a rush in the
// leaves, a hollow hum on wood; the swish of a stroke; the scrape of a stop and of a rail; a click when the wheels come down.
//   const S = new SkateSound(instrument);   S.hear(event);   S.frame(body, on);   S.stop()       instrument: js/audio.js
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export class SkateSound {
  constructor(I) {
    this.I = I;
    const out = (this.out = I.gain(0.9)),
      wet = I.gain(0.08);
    out.connect(I.dry);
    out.connect(wet);
    wet.connect(I.wet);
    const add = (buffer, ...f) => {
      const s = I.loop(buffer),
        g = I.gain(0);
      let x = s;
      for (const n of f) {
        x.connect(n);
        x = n;
      }
      x.connect(g).connect(out);
      return { s, f, g };
    };
    this.low = add(I.brown, I.filter('bandpass', 170, 0.7)); // the weight on the ground
    this.grit = add(I.hiss, I.filter('bandpass', 1500, 0.55)); // the wheels on grit, or through leaves
    this.hum = add(I.hiss, I.filter('bandpass', 420, 6)); // the tyres' own note
    this.scrape = add(I.hiss, I.filter('bandpass', 2300, 0.8), I.filter('highpass', 500, 0.5));
    this.scraping = 0;
    this.rough = 0;
  }
  set(p, v, T = 0.06) {
    p.setTargetAtTime(v, this.I.ac.currentTime, T);
  }
  frame(b, on) {
    const S = on && b?.state === 'blade' ? b.skate : null,
      roll = S && S.how === 'roll',
      u = S ? S.u : 0,
      v = clamp(u / 9),
      wood = b?.surf ? 1 : 0,
      leaf = wood ? 0 : 1 - (S?.firm ?? 0.5),
      load = 1 + 0.35 * Math.min(1, Math.abs(S?.lean || 0)) + 0.3 * Math.sin((b?.ph || 0) * 2) * (S?.amp || 0);
    this.set(this.low.g.gain, roll ? (0.2 + 0.4 * wood) * Math.pow(v, 0.8) * load : 0, roll ? 0.05 : 0.02);
    this.set(this.low.f[0].frequency, 110 + 130 * v + 60 * wood);
    this.set(
      this.grit.g.gain,
      roll ? (wood ? 0.02 : 0.11 + 0.05 * leaf) * v * load * (1 + 0.5 * Math.random() * leaf) : 0,
      roll ? 0.04 : 0.02,
    );
    this.set(this.grit.f[0].frequency, (leaf > 0.5 ? 2100 : 1250) + 1500 * v);
    this.set(this.hum.g.gain, roll ? (0.1 + 0.16 * wood) * (1 - 0.8 * leaf) * v * v * load : 0, roll ? 0.06 : 0.02);
    this.set(this.hum.f[0].frequency, 190 + 62 * u);
    const now = this.I.ac.currentTime;
    this.scraping *= Math.exp(-9 * Math.min(0.2, Math.max(0, now - (this.at ?? now))));
    this.at = now;
    this.set(this.scrape.g.gain, S ? this.scraping : 0, 0.03);
  }
  hear(e) {
    const I = this.I;
    if (e.type === 'stroke') {
      const leaf = e.surface === 'ground' ? 1 : 0.5;
      I.scrape({
        pos: e.pos,
        gain: (0.1 + 0.18 * e.power) * (0.7 + 0.3 * leaf),
        f: 1500 + 170 * e.speed,
        q: 0.7,
        T: 0.24 + 0.1 * e.power,
      });
    } // the push, out to the side
    else if (e.type === 'skid') {
      this.scraping = Math.max(this.scraping, (e.rail ? 0.1 : e.knees ? 0.12 : 0.26) * clamp(0.25 + e.speed / 8));
      this.set(this.scrape.f[0].frequency, e.rail ? 900 : e.surface === 'ground' ? 1700 + 120 * e.speed : 2600);
    } else if (e.type === 'land') {
      for (const at of [0, 0.035])
        I.scrape({ pos: e.pos, gain: 0.12 + 0.05 * Math.min(4, e.vy || 0), f: 820, q: 2.2, T: 0.05, at });
    } else if (e.type === 'tumble') {
      I.play('cloth', { pos: e.pos, gain: 0.5, rate: 0.8 });
      I.play('soft', { pos: e.pos, gain: 0.55, rate: 1 });
    } else if (e.type === 'move' && /turn|180|360/i.test(e.m))
      I.play('cloth', { pos: e.pos, gain: 0.16, rate: 1.1, wet: 0 });
  }
  stop() {
    for (const x of [this.low, this.grit, this.hum, this.scrape]) {
      try {
        x.s.stop();
      } catch {
        /* not started */
      }
    }
    this.out.disconnect();
  }
}
