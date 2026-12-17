// Nature Studio — rope-swing check, run headless on Swing Lab's physics core.
// sim.js is a copy of Swing Lab's sim.js (2026-10-22; sha256 16db5666…) with one
// added line (optional cfg.g for Move mode's gravity dial, 2026-11-17); this check never sets it.
// The verdict thresholds below are Swing Lab's updateSafety() rules, copied.
import { SwingSim, HANG_COM, G } from './sim.js';

export const SWING_SF = 4; // Swing Lab's SAFETY_FACTOR on green MOR

// geo: { ya, ground(x)->y, trunkDist(x,y), treeTop }, all in the swing plane
// (x = metres along the swing direction from the anchor, y = world height).
// p: { rope, startDeg, releaseDeg, massKg }
export function runSwing(geo, p) {
  const maxRope = Math.max(1.5, geo.ya - geo.ground(0) - 1.95);
  const L = Math.min(p.rope, maxRope);
  const cfg = {
    anchor: { x: 0, y: geo.ya },
    L,
    M: p.massKg,
    theta0: (-p.startDeg * Math.PI) / 180,
    ground: geo.ground,
    water: null,
    trunkDist: geo.trunkDist,
    treeTop: geo.treeTop,
    rope2: null,
    segs: 8,
    iters: 8,
  };
  const dt = 1 / 240;
  // 1) one passive swing (no pumping, no release): the arc, clearances, peak g
  const s1 = new SwingSim(cfg);
  s1.start();
  const period = 2 * Math.PI * Math.sqrt((L + HANG_COM) / G);
  const arc = [];
  for (let i = 0, n = Math.round((period * 1.05) / dt); i < n; i++) {
    s1.step(dt, false);
    if (i % 3 === 0) arc.push(frame(s1));
  }
  // 2) the same start, let go on the first forward pass at releaseDeg, fly, land
  const s2 = new SwingSim(cfg);
  s2.start();
  const run = [];
  let released = false,
    peakFwd = -9,
    t = 0,
    crossedBottom = false;
  while (t < 10 && s2.state !== 'landed') {
    s2.step(dt, false);
    t += dt;
    const th = s2.live.theta;
    if (s2.state === 'swing') {
      if (th > 0) crossedBottom = true;
      if (crossedBottom && th >= (p.releaseDeg * Math.PI) / 180 && s2.live.omega > 0) {
        s2.release();
        released = true;
      } else if (crossedBottom && s2.live.omega < 0 && th > 0 && !released) {
        s2.release();
        released = true;
        peakFwd = th;
      } // never reached it: let go at the top
    }
    if (Math.round(t / dt) % 3 === 0) run.push(frame(s2));
  }
  run.push(frame(s2));
  const m1 = s1.m,
    m2 = s2.m;
  const staticFoot = geo.ya - L - (0.62 + 0.52 + 0.44 + 0.46) - geo.ground(0);
  return {
    L,
    maxRope,
    ropeCapped: p.rope > maxRope + 1e-6,
    theta0Used: s1.theta0Used,
    period,
    arc,
    run,
    maxG: m1.maxG || 0,
    peakT: m1.peakT || 0,
    minTrunk: m1.minTrunk,
    trunkHit: !!m1.trunkHit,
    minGround: m1.minGround,
    groundDrag: m1.groundDrag,
    staticFoot,
    release: m2.release,
    landing: m2.landing,
    releasedAtTop: peakFwd > -9,
  };
}

function frame(s) {
  const b = s.B.map((i) => [s.P[i].x, s.P[i].y]);
  const r = s.attached();
  return { b, att: !!r };
}

// Swing Lab's verdict rows, for a placed swing.
// ctx: { M, lever (m), limbDiamCm, limbDiamEst, anchorDiamCm, wood: {name, mor} }
export function swingVerdict(res, ctx) {
  const rows = [],
    M = ctx.M;
  const designF = Math.max(3 * M * G, res.peakT || 0);
  const a = Math.max(0.3, ctx.lever),
    d = ctx.limbDiamCm / 100;
  const sigma = (32 * designF * a) / (Math.PI * d * d * d) / 1e6;
  const allow = ctx.wood.mor / SWING_SF,
    util = sigma / allow;
  rows.push({
    lvl: util < 0.6 ? 'ok' : util < 1 ? 'warn' : 'bad',
    t: `Limb bending ${(util * 100).toFixed(0)}% of allowable`,
    d: `Design load ${(designF / 1000).toFixed(2)} kN (${res.peakT > 3 * M * G ? 'simulated peak' : '3 g, a full 90° drop'}) at ${a.toFixed(1)} m from the trunk on a ${ctx.limbDiamCm.toFixed(0)} cm${ctx.limbDiamEst ? ' (estimated)' : ''} limb: ${sigma.toFixed(1)} MPa vs ${ctx.wood.name} green strength ${ctx.wood.mor} MPa ÷ ${SWING_SF}.`,
  });
  const ad = ctx.anchorDiamCm;
  rows.push({
    lvl: ad >= 20 ? 'ok' : ad >= 14 ? 'warn' : 'bad',
    t: `Limb ≈ ${ad.toFixed(0)} cm thick at the rope (estimated)`,
    d: 'Rule of thumb: at least 20 cm (8 in) of sound hardwood where the rope sits. Measure it: tape round the limb ÷ π.',
  });
  const tr = res.minTrunk;
  rows.push({
    lvl: res.trunkHit ? 'bad' : tr === Infinity ? 'ok' : tr < 0.25 ? 'bad' : tr < 0.6 ? 'warn' : 'ok',
    t: res.trunkHit
      ? 'The rider hits the trunk'
      : tr === Infinity
        ? 'Trunk well clear'
        : `Closest to the bark: ${tr.toFixed(2)} m`,
    d: 'Checked on every step of one full passive swing, for every body part.',
  });
  const footLvl =
    res.groundDrag > 0.05 || res.staticFoot < 0 ? 'bad' : res.minGround < 0.3 || res.staticFoot < 0.3 ? 'warn' : 'ok';
  rows.push({
    lvl: footLvl,
    t: `Feet ${res.staticFoot.toFixed(2)} m above ground at the bottom`,
    d:
      res.groundDrag > 0.05
        ? 'The feet drag: shorten the rope or move the anchor higher.'
        : res.minGround < Infinity
          ? `Lowest foot pass while swinging: ${res.minGround.toFixed(2)} m.`
          : 'Hanging straight down with arms extended.',
  });
  rows.push({
    lvl: res.maxG < 3 ? 'ok' : res.maxG < 5 ? 'warn' : 'bad',
    t: `Peak g on the rider: ${res.maxG.toFixed(1)} g`,
    d: 'Passive swing from the start angle, no pumping. Grip and shoulders carry this.',
  });
  const Ld = res.landing;
  if (Ld) {
    const lv =
      Ld.drop > 2.5 || Ld.slope > 25 || Math.abs(Ld.vx) > 6
        ? 'bad'
        : Ld.drop > 1.4 || Ld.slope > 14 || Math.abs(Ld.vx) > 4
          ? 'warn'
          : 'ok';
    rows.push({
      lvl: lv,
      t: `Landing: like jumping off a ${Ld.drop.toFixed(1)} m wall`,
      d: `${Math.abs(Ld.vx).toFixed(1)} m/s forward, ground slope ${Ld.slope.toFixed(0)}°, ≈${Ld.gLand.toFixed(1)} g with bent knees, ${Ld.dist.toFixed(1)} m from where you let go${res.releasedAtTop ? ' (never reached the let-go angle, so it lets go at the top)' : ''}. Water is not modelled here.`,
    });
  } else
    rows.push({
      lvl: 'warn',
      t: 'No landing found in 10 s',
      d: 'The rider never came down on the terrain in the simulated time.',
    });
  const order = { bad: 3, warn: 2, ok: 1 };
  const worst = rows.reduce((w, r) => (order[r.lvl] > order[w] ? r.lvl : w), 'ok');
  return { rows, worst, util };
}
