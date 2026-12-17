// The riffles one hears: up to three places of quick water near the listener, each where it is, louder the quicker it runs and the more
// rocks stand in it, loudest where it falls over a step; a pool is silent. And a splash under every step that comes down in the water. Over whatever js/audio.js plays.
import { extras } from '../../audio.js';
import { ctx } from '../../ctx.js';

const HEARD = 34,
  clamp = (x, a, b) => Math.max(a, Math.min(b, x));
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
    const buffer = I.buf.brook; // water over stones (tools/assets/brook.py)
    if (!buffer) return;
    voices = {
      ac: I.ac,
      all: [0, 1, 2].map((k) => {
        const s = I.ac.createBufferSource(),
          g = I.gain(0),
          p = I.ac.createPanner();
        s.buffer = buffer;
        s.loop = true;
        s.playbackRate.value = [1, 0.93, 1.06][k];
        p.panningModel = 'equalpower';
        p.distanceModel = 'inverse';
        p.refDistance = 3;
        p.rolloffFactor = 1.1;
        s.connect(g).connect(p).connect(I.amb.gain);
        s.start(0, k * 7.3); // three places of the same long loop, so that no two sound alike
        return { g, p };
      }),
    };
  }
  voices.all.forEach((v, k) => {
    const o = list[k];
    v.g.gain.setTargetAtTime(o ? 0.15 * o.v * clamp(1 - o.d / HEARD, 0, 1) : 0, t, 0.5);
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
