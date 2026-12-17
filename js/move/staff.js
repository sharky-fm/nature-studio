// The staff: a wooden bo of about two metres, carried in both hands. The rules of what he does with it: vault over things on it,
// hop over low ones, spin it, plant it and flip off it, or run at a wall, plant it at its foot and flip back off the wall.
// No DOM, no meshes, no camera: runs in plain node. The figure (js/anim/staff.js) only reads what is written here.
//
//   import { staffRules } from './staff.js';   R.staff = staffRules;   ...   R.staff = null       (R: js/move/rules.js)
//   Rules.step asks R.staff.step(R, dt, w) before the tricks: true = it moved the body itself this step
//
// In: the intent w of js/move/rules.js. What it reads of it:
//   w.jump     at a run: the staff vault (from STAFF.vaultFrom m/s), at a jog: the staff hop; standing still: an ordinary jump
//   w.action   (Grab, E) a plant flip: a front flip at a run, a back flip standing, a wall flip with a wall or a trunk ahead
//   w.trick    1 figure-8, 2 helicopter, 3 behind the back, 4 low sweep (spins, on foot, standing or running), 5 side flip, 6 pole kick
// Out: body.bo, what the staff is doing now (read by the figure, the trick bar and the tests):
//   { spin: null | { id, t, T },       a spin over whatever the feet do
//     move: null | { id, t, T, ... },  a move on the planted staff: the body is the staff's (state 'staff'), or flies off it
//     tip: null | { x, y, z },          where the staff's foot stands while it is planted
//     phi, roll   the staff's lean from upright along his way (rad, + = ahead) and to his left, while it is planted
//     pitch, pike, turn    the body: leant forward (rad), legs drawn up (0..1), turned round the staff (rad), on the staff
//     back        the staff is on his back (his hands have something else to do: a climb, a rope, the water) }
// Units: metres, seconds, radians, Y up; the body faces (sin yaw, 0, cos yaw).
// It does not: draw, sound, know any key or button (js/move/staff-mode.js), or choose the moves' names for a list (STAFF_MOVES does).
import { FOOTED, G0, clamp, hsp } from './common.js';

// ---------------------------------------------------------------- the numbers one would want to change
export const STAFF = {
  length: 1.9, // m, the staff, end to end
  grip: 1.72, // m from its foot to the upper hand, when it is planted
  reach: 2.0, // m: his hips no farther than this from the planted tip; farther, it comes off the ground with him
  vaultFrom: 3.0, // m/s: a Jump at least this fast plants the staff and vaults
  hopFrom: 1.4, // m/s: slower than vaultFrom, a Jump is a staff hop; slower still, an ordinary jump
  plantNear: 1.25, // m ahead of him the tip goes in for a vault, at least ...
  plantPer: 0.12, // ... and this much more per m/s
  plantFar: 2.1, // m, at most
  hopNear: 0.95, // m: the same for a hop
  hopFar: 1.35,
  before: 0.3, // m: the tip goes in this far before the face of the thing he vaults
  side: 0.22, // m to his right of his way: where the tip goes in for a vault
  look: 4.2, // m ahead: what is looked at for a vault
  wait: 0.45, // s: a Jump a little early for what is ahead is kept this long, till the staff reaches it
  apex: 1.72, // m: the hips over the tip at the top of a vault, standing still ...
  apexPer: 0.06, // ... and this much higher per m/s
  apexMax: 2.15, // m: no higher, or his hands would not be on the staff
  hopApex: 1.62, // m: the hips over the tip at the top of a hop
  over: 0.5, // m: the hips go at least this far over the top of what he vaults
  ahead: 0.72, // rad: the staff's lean past upright where he lets go of it (vault)
  keep: 0.6, // share of the run-up speed he keeps flying off it
  plus: 0.9, // m/s ahead added to that
  rise: 0.6, // m/s up as he lets go of a vault
  deep: 1.4, // m: a tip lower than the feet by more than this is no plant (a gap too deep): an ordinary jump
  spinT: { fig8: 0.85, heli: 0.8, back: 0.95, sweep: 0.9 }, // s, one spin
  flipUp: 5.2, // m/s up off the staff in a flip
  flipT: 0.32, // s on the staff before he flies off it in a flip
  kickT: 0.78, // s round the staff in a pole kick
  kickR: 0.62, // m, his hips from the staff in a pole kick
  wallFar: 2.3, // m: a wall or a trunk this near ahead, Grab plants the staff at its foot
  wallRun: 0.4, // s running up the wall before he flips off it
};

// every move of the staff, for a list of moves (the Move Library) and the help: id, name, category, how to do it, points
export const STAFF_MOVES = [
  { id: 'staffvault', name: 'Staff vault', category: 'Staff', how: 'Jump at a run', pts: 150 },
  { id: 'staffhop', name: 'Staff hop', category: 'Staff', how: 'Jump at a jog', pts: 100 },
  { id: 'figure8', name: 'Figure-8', category: 'Staff', how: '1 on foot', pts: 70, key: 1 },
  { id: 'helicopter', name: 'Helicopter', category: 'Staff', how: '2 on foot', pts: 70, key: 2 },
  { id: 'backspin', name: 'Behind-the-back', category: 'Staff', how: '3 on foot', pts: 80, key: 3 },
  { id: 'sweep', name: 'Low sweep', category: 'Staff', how: '4 on foot', pts: 80, key: 4 },
  { id: 'plantflip', name: 'Plant flip', category: 'Staff', how: 'Grab (E) at a run', pts: 170 },
  { id: 'plantback', name: 'Plant back flip', category: 'Staff', how: 'Grab (E) standing', pts: 160 },
  { id: 'plantside', name: 'Plant side flip', category: 'Staff', how: '5 on foot', pts: 160, key: 5 },
  { id: 'polekick', name: 'Pole kick', category: 'Staff', how: '6 on foot', pts: 150, key: 6 },
  { id: 'wallplant', name: 'Wall plant flip', category: 'Staff', how: 'Grab (E) at a wall or a trunk', pts: 190 },
];
const SPINS = { 1: 'fig8', 2: 'heli', 3: 'back', 4: 'sweep' },
  SPIN_MOVE = { fig8: 'figure8', heli: 'helicopter', back: 'backspin', sweep: 'sweep' };
// the scores and names of the moves in the flow chain of js/parkour.js: (MOVE_POINTS, MOVE_NAMES) → filled. The switch calls it
export function nameMoves(points, names) {
  for (const m of STAFF_MOVES) {
    points[m.id] = m.pts;
    names[m.id] = m.name;
  }
}

const { sin, cos, atan2, sqrt, max, min, PI } = Math;
const SUP = { y: 0, surf: null },
  DIR = { x: 0, y: 0, z: 0 };
const smooth = (u) => {
  const x = clamp(u, 0, 1);
  return x * x * (3 - 2 * x);
};
const blankBo = () => ({
  spin: null,
  move: null,
  tip: null,
  phi: 0,
  roll: 0,
  pitch: 0,
  pike: 0,
  turn: 0,
  back: false,
  flip: null,
  want: 0,
});
// the hands have something else to do in these: the staff goes on his back
const BACK = new Set([
  'climb',
  'swing',
  'vault',
  'mantle',
  'roll',
  'stun',
  'web',
  'skin',
  'zip',
  'swim',
  'crawl',
  'slide',
]);
const BACK2 = new Set(['bdslide', 'skydive', 'chute', 'blade', 'break', 'limb']);

// ---------------------------------------------------------------- the step
export const staffRules = {
  step(R, dt, w) {
    const b = R.body,
      o = (b.bo ||= blankBo());
    o.back = BACK.has(b.state) || BACK2.has(b.state);
    if (b.state === 'staff') return stepMove(R, o, dt, w);
    if (o.flip) flying(R, o, dt);
    if (o.spin) {
      o.spin.t += dt;
      if (o.spin.t >= o.spin.T || !FOOTED.has(b.state) || o.back) o.spin = null;
    }
    if (b.state !== 'ground') return false;
    if (b.prep || b.turnFor) return false; // already on the way into a jump of his own, or turning round first
    const sp = hsp(b.vel),
      kind = sp >= STAFF.vaultFrom ? 'staffvault' : 'staffhop';
    if (w.jump && sp >= STAFF.hopFrom) {
      if (plantVault(R, o, kind)) return true;
      if (ahead(R) > STAFF.plantFar + STAFF.before + 0.3) {
        o.want = STAFF.wait; // something ahead to vault, but still too far for the staff: the jump waits till it is in reach
        w.jump = false;
      }
    } else if (o.want > 0) {
      o.want -= dt;
      if (sp >= STAFF.hopFrom && plantVault(R, o, kind)) return true;
    }
    if (w.action && (wallPlant(R, o) || plantFlip(R, o, sp >= 2 ? 'plantflip' : 'plantback'))) return true;
    if (w.trick === 5 && plantFlip(R, o, 'plantside')) return true;
    if (w.trick === 6 && poleKick(R, o)) return true;
    if (SPINS[w.trick] && !w.crouch && !o.spin) {
      const id = SPINS[w.trick];
      o.spin = { id, t: 0, T: STAFF.spinT[id] };
      R.move(SPIN_MOVE[id]);
      R.emit('staff', { what: SPIN_MOVE[id] });
    }
    return false;
  },
};

// how far ahead the next thing on his way is (m), or Infinity
function ahead(R) {
  const b = R.body,
    sp = hsp(b.vel);
  DIR.x = sp > 0.3 ? b.vel.x / sp : sin(b.yaw);
  DIR.z = sp > 0.3 ? b.vel.z / sp : cos(b.yaw);
  const t = R.world.probeObs(b.pos, DIR, STAFF.look, b.surf?.c ?? undefined);
  return t ? t.k : Infinity;
}
// can a vault or a hop be done from here, now? → null, or what it would be (the prompt of the switch asks, and the step)
export function vaultFrom(R, kind) {
  const b = R.body,
    W = R.world,
    sp = hsp(b.vel),
    v = max(sp, kind === 'staffvault' ? STAFF.vaultFrom : STAFF.hopFrom),
    fx = sp > 0.3 ? b.vel.x / sp : sin(b.yaw),
    fz = sp > 0.3 ? b.vel.z / sp : cos(b.yaw),
    hop = kind === 'staffhop';
  DIR.x = fx;
  DIR.z = fz;
  let d = hop
    ? clamp(STAFF.hopNear + 0.1 * v, STAFF.hopNear, STAFF.hopFar)
    : clamp(STAFF.plantNear + STAFF.plantPer * v, STAFF.plantNear, STAFF.plantFar);
  const t = W.probeObs(b.pos, DIR, STAFF.look, b.surf?.c ?? undefined),
    top = t ? t.up : 0;
  if (t && t.k - STAFF.before < STAFF.plantFar + 0.4) d = max(0.7, t.k - STAFF.before); // the tip in just before its face
  // the tip on what is there; not in a rock, a trunk, a wall: nearer, a step at a time
  let tx = 0,
    tz = 0,
    ty = 0;
  for (;;) {
    tx = b.pos.x + fx * d - fz * STAFF.side; // a little to his right: he goes over beside it, it passes his right shoulder
    tz = b.pos.z + fz * d + fx * STAFF.side;
    ty = W.support(tx, tz, b.pos.y + 0.4, b.pos.y + 0.4, SUP).y;
    if (!W.inside(tx, ty + 0.06, tz)) break;
    d -= 0.1;
    if (d < 0.6) return null;
  }
  if (ty < b.pos.y - STAFF.deep) return null;
  const apex = hop ? STAFF.hopApex : min(STAFF.apexMax, STAFF.apex + STAFF.apexPer * v),
    hipsTop = ty + apex;
  if (t && t.k < STAFF.look && hipsTop < b.pos.y + top + STAFF.over) return null; // too high for him: no vault, the ordinary rules decide
  // past the tip he lets go of it this far ahead, a little lower than the top; slowing from v to what he flies off with
  const past = apex * sin(hop ? STAFF.ahead * 0.85 : STAFF.ahead),
    out = v * STAFF.keep + STAFF.plus,
    T = clamp((2 * (d + past)) / (v + out), hop ? 0.36 : 0.42, hop ? 0.7 : 0.95);
  const m = {
    id: kind,
    t: 0,
    T,
    fx,
    fz,
    d,
    past,
    drop: hop ? 0.12 : 0.22,
    r1: apex,
    v,
    out,
    x0: b.pos.x,
    y0: b.pos.y,
    z0: b.pos.z,
    top,
  };
  m.tip = { x: tx, y: ty, z: tz };
  // the whole way first: hips and feet out of everything (an obstacle beside the way, a branch over it)
  for (let k = 1; k <= 16; k++) {
    swingAt(m, k / 16, P);
    if (
      W.inside(P.x, P.y, P.z) ||
      W.inside(P.fx, P.fy, P.fz) ||
      W.inside((P.x + P.fx) / 2, (P.y + P.fy) / 2, (P.z + P.fz) / 2)
    )
      return null;
  }
  return m;
}
// where the body is at u (0..1) of a vault: P.x, y, z the hips, P.fx, fy, fz the feet, P.pitch, P.pike, P.phi (the staff), P.vx, vy, vz
const P = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, pitch: 0, pike: 0, phi: 0 };
function swingAt(m, u, o) {
  // along his way he slows from his run to what he flies off with; up to the top over the tip, then a little down to where he lets go
  const t = u * m.T,
    D = m.d + m.past,
    a = (2 * (m.v * m.T - D)) / (m.T * m.T),
    along = m.v * t - 0.5 * a * t * t,
    ua = (m.ua = clamp(m.d / D, 0.3, 0.75)),
    hy = m.y0 + 0.95,
    top = m.tip.y + m.r1,
    y = u < ua ? hy + (top - hy) * smooth(u / ua) : top - m.drop * smooth((u - ua) / (1 - ua));
  o.x = m.x0 + m.fx * along;
  o.z = m.z0 + m.fz * along;
  o.y = y;
  const hop = m.id === 'staffhop';
  // the body: upright, then over the staff face down (a vault) or beside it (a hop), and upright again before he lets go
  o.pitch = (hop ? 0.75 : 1.3) * sin(PI * clamp(u / 0.8, 0, 1)) * (1 - 0.35 * u);
  o.pike = sin(PI * clamp((u - 0.1) / 0.85, 0, 1));
  const legs = 0.95 - 0.45 * o.pike; // hip to feet: shorter with the knees drawn up
  o.fx = o.x - m.fx * sin(o.pitch) * legs;
  o.fz = o.z - m.fz * sin(o.pitch) * legs;
  o.fy = o.y - cos(o.pitch) * legs;
  // the staff: from its tip to the hands, which are ahead of the shoulders and under them as he goes over
  const sh = 0.45,
    hx = along - m.d + sin(o.pitch) * sh * 0.9,
    hz = y - m.tip.y + cos(o.pitch) * sh - 0.35 - 0.25 * sin(o.pitch);
  o.phi = atan2(hx, max(0.3, hz));
  return o;
}
function plantVault(R, o, kind) {
  const m = vaultFrom(R, kind);
  if (!m) return false;
  const b = R.body;
  b.state = 'staff';
  b.surf = null;
  b.settled = false;
  b.prep = b.plant = b.absorb = null;
  o.spin = null;
  o.move = m;
  o.tip = m.tip;
  stepMove(R, o, 0, {});
  R.emit('staff', { what: 'plant', tip: { ...m.tip }, speed: m.v });
  R.emit('jump', { speed: m.v, both: true });
  return true;
}

// ---------------------------------------------------------------- flips off the staff
// where the tip goes in for a flip: ahead (front flip), a little ahead (back flip), beside him (side flip), on what is there
function tipAt(R, ax, az) {
  const b = R.body,
    W = R.world;
  for (let k = 1; k >= 0.4; k -= 0.15) {
    const x = b.pos.x + ax * k,
      z = b.pos.z + az * k,
      y = W.support(x, z, b.pos.y + 0.3, b.pos.y + 0.3, SUP).y;
    if (y > b.pos.y - 0.6 && !W.inside(x, y + 0.06, z)) return { x, y, z };
  }
  return null;
}
// is there room over him for a flip: up 2.6 m, and the way he goes
function room(R, x, y, z) {
  const W = R.world;
  for (let h = 0.6; h <= 2.6; h += 0.4) if (W.inside(x, y + h, z)) return false;
  return true;
}
function plantFlip(R, o, kind) {
  const b = R.body,
    sp = hsp(b.vel),
    fx = sp > 0.3 ? b.vel.x / sp : sin(b.yaw),
    fz = sp > 0.3 ? b.vel.z / sp : cos(b.yaw),
    lx = fz,
    lz = -fx; // his left
  const far = kind === 'plantflip' ? 1.1 + 0.12 * sp : kind === 'plantback' ? 0.75 : 0.55,
    tip = kind === 'plantside' ? tipAt(R, fx * 0.2 + lx * far, fz * 0.2 + lz * far) : tipAt(R, fx * far, fz * far);
  if (!tip || !room(R, b.pos.x, b.pos.y, b.pos.z) || !room(R, tip.x, b.pos.y, tip.z)) return false;
  begin(R, o, { id: kind, t: 0, T: STAFF.flipT, fx, fz, lx, lz, v: sp, x0: b.pos.x, y0: b.pos.y, z0: b.pos.z, tip });
  return true;
}
function wallPlant(R, o) {
  const b = R.body,
    W = R.world,
    sp = hsp(b.vel),
    fx = sp > 0.5 ? b.vel.x / sp : sin(b.yaw),
    fz = sp > 0.5 ? b.vel.z / sp : cos(b.yaw);
  DIR.x = fx;
  DIR.z = fz;
  const t = W.probeObs(b.pos, DIR, STAFF.wallFar, b.surf?.c ?? undefined);
  let k = t && t.up > 1.6 ? t.k : null;
  if (k == null)
    for (let d = 0.3; d <= STAFF.wallFar; d += 0.1)
      if (
        W.inside(b.pos.x + fx * d, b.pos.y + 1.2, b.pos.z + fz * d) &&
        W.inside(b.pos.x + fx * d, b.pos.y + 2, b.pos.z + fz * d)
      ) {
        k = d; // a trunk, or a wall that is not one of the things
        break;
      }
  if (k == null || k < 0.45) return false;
  const x = b.pos.x + fx * (k - 0.3),
    z = b.pos.z + fz * (k - 0.3),
    y = W.support(x, z, b.pos.y + 0.3, b.pos.y + 0.3, SUP).y;
  if (Math.abs(y - b.pos.y) > 0.5 || !room(R, b.pos.x, b.pos.y, b.pos.z)) return false;
  begin(R, o, {
    id: 'wallplant',
    t: 0,
    T: STAFF.wallRun + (k - 0.45) / max(2.5, sp),
    fx,
    fz,
    v: sp,
    x0: b.pos.x,
    y0: b.pos.y,
    z0: b.pos.z,
    wall: k,
    tip: { x, y, z },
  });
  return true;
}
function poleKick(R, o) {
  const b = R.body,
    W = R.world,
    fx = sin(b.yaw),
    fz = cos(b.yaw),
    tip = tipAt(R, fx * STAFF.kickR, fz * STAFF.kickR);
  if (!tip) return false;
  for (let a = 0; a < 2 * PI; a += PI / 6) {
    const x = tip.x - STAFF.kickR * sin(b.yaw + a),
      z = tip.z - STAFF.kickR * cos(b.yaw + a);
    if (W.inside(x, b.pos.y + 1, z) || W.inside(x, b.pos.y + 0.4, z)) return false;
  }
  begin(R, o, { id: 'polekick', t: 0, T: STAFF.kickT, yaw0: b.yaw, v: hsp(b.vel), y0: b.pos.y, tip });
  return true;
}
function begin(R, o, m) {
  const b = R.body;
  b.state = 'staff';
  b.surf = null;
  b.settled = false;
  b.prep = b.plant = b.absorb = null;
  o.spin = null;
  o.move = m;
  o.tip = m.tip;
  stepMove(R, o, 0, {});
  R.emit('staff', { what: 'plant', tip: { ...m.tip }, speed: m.v ?? 0 });
}

// ---------------------------------------------------------------- on the staff (state 'staff')
function stepMove(R, o, dt, w) {
  const b = R.body,
    m = o.move;
  if (!m) {
    b.state = 'ground';
    return false;
  }
  m.t += dt;
  const u = clamp(m.t / m.T, 0, 1),
    x0 = b.pos.x,
    y0 = b.pos.y,
    z0 = b.pos.z;
  if (m.id === 'staffvault' || m.id === 'staffhop') {
    swingAt(m, u, P);
    b.pos.set(P.x, P.y - 0.95, P.z);
    o.phi = P.phi;
    o.roll = 0;
    o.pitch = P.pitch;
    o.pike = P.pike;
    o.turn = 0;
    b.yaw = atan2(m.fx, m.fz);
    if (o.tip && u > m.ua) {
      o.tip = null; // over the top: he pushes off it, and it comes with him
      R.emit('staff', { what: 'lift' });
    }
  } else if (m.id === 'polekick') {
    // round the staff, the hips a little higher half way, the legs out: a spinning kick
    const a = 2 * PI * 0.85 * smooth(u),
      yw = m.yaw0 + a,
      T = m.tip;
    b.pos.set(T.x - STAFF.kickR * sin(yw), m.y0 + 0.55 * sin(PI * u), T.z - STAFF.kickR * cos(yw));
    b.yaw = yw;
    o.phi = -0.12;
    o.roll = 0.1;
    o.pitch = 0.25 * sin(PI * u);
    o.pike = 0.6 * sin(PI * u);
    o.turn = a;
  } else if (m.id === 'wallplant') {
    // up the wall a step or two, the staff braced at its foot, then off it backwards
    const e = smooth(u),
      run = m.wall - 0.72;
    b.pos.set(m.x0 + m.fx * run * e, m.y0 + 0.75 * e * e, m.z0 + m.fz * run * e);
    b.yaw = atan2(m.fx, m.fz);
    o.phi = -0.35 + 0.25 * e;
    o.roll = 0;
    o.pitch = -0.55 * e;
    o.pike = 0.5 * e;
    o.turn = 0;
  } else {
    // a flip: up the staff with the hands on it, and off
    const e = smooth(u),
      T = m.tip,
      lift = 0.7 * e,
      on = m.id === 'plantflip' ? 0.55 * e : m.id === 'plantback' ? 0.15 * e : 0;
    if (m.id === 'plantside') b.pos.set(m.x0 + (T.x - m.x0) * 0.25 * e, m.y0 + lift, m.z0 + (T.z - m.z0) * 0.25 * e);
    else b.pos.set(m.x0 + (T.x - m.x0) * on, m.y0 + lift, m.z0 + (T.z - m.z0) * on);
    b.yaw = atan2(m.fx, m.fz);
    o.phi = m.id === 'plantside' ? 0 : -0.25 + 0.3 * e;
    o.roll = m.id === 'plantside' ? 0.25 * e : 0;
    o.pitch = m.id === 'plantflip' ? 0.5 * e : m.id === 'plantback' ? -0.25 * e : 0;
    o.pike = 0.35 * e;
    o.turn = 0;
  }
  if (dt > 0) b.vel.set((b.pos.x - x0) / dt, (b.pos.y - y0) / dt, (b.pos.z - z0) / dt);
  // the staff is only so long: when his hips are farther from its tip than his hands can be, it comes off the ground with him
  const T = o.tip;
  if (T && Math.hypot(b.pos.x - T.x, b.pos.y + 0.95 - T.y, b.pos.z - T.z) > STAFF.reach) {
    o.tip = null;
    R.emit('staff', { what: 'lift' });
  }
  if (u < 1) return true;
  // off the staff
  o.move = null;
  const vault = m.id === 'staffvault' || m.id === 'staffhop';
  b.state = 'air';
  b.airT = 0;
  b.peakY = b.pos.y;
  b.kicks = 0;
  b.lastKick = null;
  b.fromJump = true;
  b.coyote = 0;
  if (vault) {
    const ahead = max(m.out, hsp(b.vel));
    b.vel.set(m.fx * ahead, max(b.vel.y, m.id === 'staffhop' ? 0.3 : STAFF.rise), m.fz * ahead);
    o.tip = null;
    R.move(m.id);
    R.emit('staff', { what: m.id, v: hsp(b.vel) });
    return true;
  }
  if (m.id === 'polekick') {
    // down from the kick onto his feet where he is
    b.vel.set(0, -0.5, 0);
    o.tip = null;
    R.move('polekick');
    R.emit('staff', { what: 'polekick' });
    return true;
  }
  // a flip: off the staff with the speed it gives, turning over
  const up = STAFF.flipUp,
    v = m.v ?? 0;
  if (m.id === 'plantflip') b.vel.set(m.fx * (0.45 * v + 1.4), up, m.fz * (0.45 * v + 1.4));
  else if (m.id === 'plantback') b.vel.set(-m.fx * 1.2, up, -m.fz * 1.2);
  else if (m.id === 'plantside') b.vel.set(-m.lx * 1.4 + m.fx * 0.3 * v, up * 0.95, -m.lz * 1.4 + m.fz * 0.3 * v);
  else b.vel.set(-m.fx * 2.4, up * 0.92, -m.fz * 2.4); // off the wall
  if (m.id !== 'plantflip') b.yaw = atan2(m.fx, m.fz); // backwards: he still faces the way he came
  // how long he will be in the air: up and down to the ground he left; the turn is over a little before
  const g = G0 * R.gf,
    vy = b.vel.y,
    h = b.pos.y - m.y0,
    tAir = (vy + sqrt(vy * vy + 2 * g * max(0, h))) / g;
  o.flip = {
    axis: m.id === 'plantside' ? 'roll' : 'pitch',
    dir: m.id === 'plantflip' ? 1 : m.id === 'plantside' ? 1 : -1,
    t: 0,
    T: max(0.42, tAir * 0.8),
    from: 0, // what he leant on the staff goes over into the flight by itself (the figure blends it)
  };
  b.trick = { kind: 'air', move: null, label: '', pitch: 0, roll: 0, spin: 0, grab: 0, chain: 0 };
  flying(R, o, 0);
  o.tip = null;
  R.move(m.id);
  R.emit('staff', { what: m.id });
  return true;
}
// a flip off the staff, in the air: turned over in time for the landing; the air itself is the ordinary rules'
function flying(R, o, dt) {
  const b = R.body,
    F = o.flip;
  if (b.state !== 'air' || !b.trick || b.trick.kind !== 'air' || b.trick.move) {
    o.flip = null; // down, or another trick took over
    if (b.trick?.kind === 'air' && !b.trick.move && b.state !== 'air') b.trick = null;
    return;
  }
  F.t += dt;
  const u = clamp(F.t / F.T, 0, 1),
    e = u * u * (3 - 2 * u),
    turn = F.from + (F.dir * 2 * PI - F.from) * e,
    T = b.trick;
  if (F.axis === 'pitch') T.pitch = turn;
  else T.roll = turn;
  T.grab = sin(PI * u) * 0.75;
  if (u >= 1) {
    T.pitch = T.roll = T.grab = 0;
    o.flip = null;
  }
}
