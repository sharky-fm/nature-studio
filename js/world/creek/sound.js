// The riffles one hears: up to three places of quick water near the listener, each where it is, louder the quicker it runs and the more
// rocks stand in it, loudest where it falls over a step; a pool is silent. And a splash under every step that comes down in the water. Over whatever js/audio.js plays.
import { extras } from '../../audio.js';
import { ctx } from '../../ctx.js';

const HEARD = 34,
  clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
  rnd = (a, b) => a + (b - a) * Math.random();
// water over stones: a soft rush, and many small bubbles, each a short ring whose note rises a little
export function chatter(ac, seconds = 5.3, perSecond = 34) {
  const sr = ac.sampleRate,
    n = Math.floor(seconds * sr),
    b = ac.createBuffer(1, n, sr),
    d = b.getChannelData(0);
  let y = 0,
    z = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.random() * 2 - 1;
    y += (x - y) * 0.22;
    z += (y - z) * 0.03;
    d[i] = (y - z) * 0.17 * (0.85 + 0.15 * Math.sin(((i / sr) * 6.2832 * 3) / seconds));
  }
  for (let k = 0; k < seconds * perSecond; k++) {
    const f = 520 * 2 ** (Math.random() * 2.2),
      T = rnd(0.012, 0.035),
      v = 0.13 * Math.random() ** 2 + 0.01,
      up = rnd(0.1, 0.6),
      m = Math.floor(T * 4 * sr),
      at = Math.floor(Math.random() * n);
    let ph = 0;
    for (let i = 0; i < m; i++) {
      const t = i / sr;
      ph += (6.2832 * f * (1 + (up * t) / (T * 4))) / sr;
      d[(at + i) % n] += Math.sin(ph) * v * Math.exp(-t / T) * Math.min(1, i / 30);
    }
  }
  return b;
}
// the loudest places for a listener at (x, z): [{ x, y, z, v }]
export function riffles(plan, x, z, most = 3) {
  const T = plan.stream,
    near = T.at(x, z);
  if (!near) return [];
  const out = [];
  for (let i = Math.max(2, near.i - 48); i < Math.min(T.N - 2, near.i + 48); i += 4) {
    const r = T.riffle[i];
    if (r < 0.35) continue;
    const px = x - T.x[i],
      pz = z - T.z[i],
      n = clamp(-px * T.tz[i] + pz * T.tx[i], -T.lo[i] * 0.7, T.hi[i] * 0.7),
      [qx, qz] = T.place(i, n),
      d = Math.hypot(qx - x, qz - z);
    if (d < HEARD) out.push({ x: qx, z: qz, d, v: r * r * Math.min(1, 0.5 + T.width[i] / 20), i });
  }
  for (const f of plan.falls || []) {
    const [qx, qz] = T.place(f.foot, 0),
      d = Math.hypot(qx - x, qz - z);
    if (d < HEARD) out.push({ x: qx, z: qz, d, v: 1 + Math.min(1.2, f.drop * 0.4), i: Math.round(f.foot) });
  } // where it falls it is loudest
  out.sort((a, b) => b.v / (2 + b.d) - a.v / (2 + a.d));
  const take = [];
  for (const o of out)
    if (take.length < most && take.every((t) => Math.abs(t.i - o.i) > 7)) {
      o.y = plan.level.at(o.x, o.z);
      if (o.y === o.y) take.push(o);
    }
  return take;
}
let voices = null,
  since = 1,
  ears = null;
function hear(I, camera, dt) {
  const plan = ctx.site?.rocks,
    t = I.ac.currentTime,
    ev = ctx.mover?.rules?.events;
  if (ev && ears !== ev) {
    ears = ev;
    ev.on('footstep', (e) => step(I, e));
    ev.on('land', (e) => step(I, { ...e, speed: 4 + (e.vy || 0) }));
  }
  if ((since += dt) < 0.3) return;
  since = 0;
  const list = plan ? riffles(plan, camera.position.x, camera.position.z) : [];
  if (!voices && !list.length) return;
  if (voices?.ac !== I.ac) {
    const buffer = chatter(I.ac);
    voices = {
      ac: I.ac,
      all: [0, 1, 2].map((k) => {
        const s = I.ac.createBufferSource(),
          g = I.gain(0),
          p = I.ac.createPanner();
        s.buffer = buffer;
        s.loop = true;
        s.playbackRate.value = [1, 0.88, 1.13][k];
        p.panningModel = 'equalpower';
        p.distanceModel = 'inverse';
        p.refDistance = 3;
        p.rolloffFactor = 1.1;
        s.connect(g).connect(p).connect(I.amb.gain);
        s.start(0, k * 1.7);
        return { g, p };
      }),
    };
  }
  voices.all.forEach((v, k) => {
    const o = list[k];
    v.g.gain.setTargetAtTime(o ? 0.42 * o.v * clamp(1 - o.d / HEARD, 0, 1) : 0, t, 0.5);
    if (o) {
      v.p.positionX.setTargetAtTime(o.x, t, 0.3);
      v.p.positionY.setTargetAtTime(o.y, t, 0.3);
      v.p.positionZ.setTargetAtTime(o.z, t, 0.3);
    }
  });
}
function step(I, e) {
  // a foot that comes down in the creek and not on a stone
  const L = ctx.site?.rocks?.level,
    p = e.pos || ctx.mover?.body?.pos;
  if (!L || !p || e.surface === 'rock' || I.ac.state !== 'running') return;
  const deep = L.at(p.x, p.z) - p.y;
  if (!(deep > 0.03)) return;
  const v = clamp((e.speed || 1) / 6, 0.15, 1);
  I.scrape({ pos: p, gain: 0.1 + 0.3 * v, f: 700 + 500 * v, q: 0.5, T: 0.14 + 0.16 * v });
  I.scrape({ pos: p, gain: 0.05 + 0.16 * v, f: 2600, q: 0.6, T: 0.2 + 0.2 * v, at: 0.05 });
}
extras.add(hear);
