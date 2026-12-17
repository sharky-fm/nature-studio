// Breakdance, the rules: which move he is in, how he gets to the one that is asked for, where the floor under him is. Rules only: no DOM, no
// meshes, no poses; runs in plain node. The poses are put on by js/anim/break.js, from what stands in body.brk.
//
//   const dance = makeDance(book);  rules.dance = dance;      one line in Rules.step calls dance(rules, dt, intent) → true when it moved the body
//   intent.dance   'n:move:flags', kept until the next press; a new n is a new press. move = an id of the book, 'free' (freestyle on / off), 'up' (walk on).
//                  flags: 'b' = the beat is on: steps and power moves lock to it softly
//                         'h' = hold: the move he is in goes on (a power move does not end in a freeze, a freeze is held, freestyle waits)
//                         'e0'..'e9' = energy: how hard he dances (a pad hit hard): the pace of the move at least BREAK.pace[paceOf]
//                         'f0'..'f9' = flow: how quickly he goes over to the next move (f5 or none = as always)
//                         't<bpm>' = the tempo of the beat; a change goes on from the beat where it was, no jump. None = BREAK.bpm on the
//                                    plain clock (simT * bpm / 60), which a battle's beat runs on
//                  The flags change without a new press (a pad held, then let go: 'h' comes and goes); a tape keeps them (js/move/tape.js).
//                  A press while he is busy waits its turn (four at most, then the newest takes the last place). Pressed again: the move he is in goes faster, one that
//                  waits is taken back, the one he is on his way to is passed over when another waits
//   intent.v, mag  the stick: he travels slowly, on his feet he also turns that way
//   body.state 'break', body.brk = { clip, t, rate, stage { x, z, yaw }, jump { n, T, since, clip, t, stage }, goal, queue, round, floor, ... }
//
// A clip is played on a STAGE: a spot on the floor and a turn. Going over to another clip lays the new stage so that the body, and most of all the hand
// or foot that stays planted, fits best (Book.lay). The way from here to the move asked for stands in the book, for every moment.
import { clamp, hsp } from './common.js';

export const BREAK = {
  bpm: 110,
  pace: [1, 1.12, 1.24],
  step: [1.08, 1.36],
  fast: 1.55,
  hurry: 1.16,
  wait: 4, // how fast a move goes when pressed again (with the beat on: by which share at least and at most, never faster than); on the way to another move; how many moves may wait
  rounds: 8,
  hold: 3.6,
  tops: 99, // a power move ends in a freeze after so many rounds; s a freeze is held
  travel: { top: 0.9, floor: 0.4, power: 0.35, freeze: 0.12, up: 0.5 },
  turn: 2.2,
  drift: 1.1, // m/s with the stick; rad/s on his feet; m/s to the board
  board: 1.75,
  edge: 1.15,
  slope: 0.12, // m: half a board; how far from its middle he may be before the next one lies there; the steepest board
};
// with the beat on: how many beats a round of T seconds takes, whole or half ones, and the rate that makes; every press is a step that can be seen. Where no such number of beats is
// near enough (q = 0) that pace goes without the beat.   → { r, q } for paces 0, 1, 2
export function beatPaces(T, bpm = BREAK.bpm) {
  const bt = 60 / bpm,
    n = T / bt,
    rate = (q) => n / q;
  let q = Math.max(0.5, Math.round(n));
  if (rate(q) < 0.85 || rate(q) > 1.18) q = Math.max(0.5, Math.round(n * 2) / 2);
  const o = [{ r: rate(q), q }];
  for (let p = 1; p < BREAK.pace.length; p++) {
    const was = o[p - 1].r;
    let best = null;
    for (let k = Math.ceil((n / was) * 2) / 2; k >= 0.5; k -= 0.5) {
      const r = rate(k);
      if (r >= was * BREAK.step[0] && r <= was * BREAK.step[1] && r <= BREAK.fast) {
        best = { r, q: k };
        break;
      }
    }
    o.push(best || { r: Math.max(was * BREAK.step[0], Math.min(BREAK.fast, was * 1.15)), q: 0 });
  }
  return o;
}
// the tempo: R.tempo = { bpm, t0, b0 } after a change (b0 = the beat count at time t0), else BREAK.bpm from 0.
//   beatAt(R, t) → the beat count at time t (s, the rules' clock plus a battle's beatShift);  timeAt(R, beat) → its time
export const bpmOf = (R) => R?.tempo?.bpm || BREAK.bpm;
export const beatAt = (R, t) => (R?.tempo ? R.tempo.b0 + ((t - R.tempo.t0) * R.tempo.bpm) / 60 : (t * BREAK.bpm) / 60);
export const timeAt = (R, beat) =>
  R?.tempo ? R.tempo.t0 + ((beat - R.tempo.b0) * 60) / R.tempo.bpm : (beat * 60) / BREAK.bpm;
export function setTempo(R, bpm, t) {
  if (bpm === bpmOf(R)) return;
  const b = beatAt(R, t);
  R.tempo = { bpm, t0: t, b0: b };
}
const flag = (f, k) => {
  const x = new RegExp(k + '(\\d+)').exec(f || '');
  return x ? +x[1] : null;
};
const paceOfEnergy = (e) => (e == null ? 0 : e >= 7 ? 2 : e >= 4 ? 1 : 0); // e0..e9 → the paces of BREAK.pace
const flowRate = (f) => (f == null ? 1 : 2 ** ((f / 9 - 0.5) * 1.4)); // f0..f9 → how much quicker the way to the next move goes

const SUP = { y: 0, surf: null },
  H = { x: 0, z: 0 },
  Q = { x: 0, y: 0, z: 0 },
  wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const top = (x, z, W, y) => W.support(x, z, y + 0.6, y + 0.6, SUP).y;

// ---------------------------------------------------------------- the floor
// a board near (x, z): as level as the ground allows, over everything that sticks out of it, clear of trunks → { x, y, z, gx, gz, gap }
export function layBoard(W, x, z, y, reach = 1) {
  let best = null;
  for (let k = 0; k < 13; k++) {
    const r = (k === 0 ? 0 : k < 7 ? 0.9 : 1.8) * reach,
      a = k * 1.0472 + (k > 6 ? 0.5236 : 0),
      X = x + Math.sin(a) * r,
      Z = z + Math.cos(a) * r,
      b = plane(W, X, Z, y);
    Q.x = X;
    Q.y = b.y;
    Q.z = Z;
    let near = 0;
    for (const t of W.trunks) {
      const d = Math.hypot(t.x - X, t.z - Z);
      if (d < 2.1) near += 2.1 - d;
    }
    for (const c of W.obs) {
      const d = Math.hypot(c.cx - X, c.cz - Z);
      if (d < 1.9 + (c.far || 0.5) && c.topMax > b.y + 0.1) near += 0.5;
    }
    const F = W.src.site()?.forest;
    if (F) for (const t of F.near(X, Z, 2.1)) near += Math.max(0, 2.1 - Math.hypot(t.x - X, t.z - Z));
    const cost = r * 0.25 + near * 1.6 + b.rough * 4 + Math.hypot(b.gx, b.gz) * 1.5;
    if (!best || cost < best.cost) best = Object.assign(b, { cost });
  }
  return best;
}
function plane(W, x, z, y0) {
  const n = 5,
    s = BREAK.board / 2;
  let sy = 0,
    sxy = 0,
    szy = 0,
    sxx = 0;
  const g = [];
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      const y = top(x + i * s, z + j * s, W, y0);
      g.push(i * s, j * s, y);
      sy += y;
      sxy += i * s * y;
      szy += j * s * y;
      sxx += i * s * i * s;
    }
  let gx = sxy / sxx,
    gz = szy / sxx;
  const l = Math.hypot(gx, gz);
  if (l > BREAK.slope) {
    gx *= BREAK.slope / l;
    gz *= BREAK.slope / l;
  }
  let hi = -Infinity,
    lo = Infinity;
  for (let k = 0; k < g.length; k += 3) {
    const d = g[k + 2] - gx * g[k] - gz * g[k + 1];
    hi = Math.max(hi, d);
    lo = Math.min(lo, d);
  }
  const flat = hi - lo < 0.012;
  return { x, y: hi + (flat ? 0 : 0.015), z, gx, gz, gap: hi - lo, rough: hi - sy / (n * n), flat };
}
// the height and the slope of the floor he is on at (x, z): while one board follows another, between the two
export function floorAt(D, x, z, o) {
  const a = D.floor,
    b = D.was,
    k = b ? D.over : 1,
    h = (p) => p.y + p.gx * (x - p.x) + p.gz * (z - p.z);
  o.y = k < 1 ? h(b) + (h(a) - h(b)) * k : h(a);
  o.gx = k < 1 ? b.gx + (a.gx - b.gx) * k : a.gx;
  o.gz = k < 1 ? b.gz + (a.gz - b.gz) * k : a.gz;
  return o;
}

// the ground as it is under his feet: the board comes up from there, with him on it
function under(W, p) {
  const e = 0.3,
    h = (x, z) => top(p.x + x, p.z + z, W, p.y),
    gx = clamp((h(e, 0) - h(-e, 0)) / (2 * e), -0.35, 0.35),
    gz = clamp((h(0, e) - h(0, -e)) / (2 * e), -0.35, 0.35);
  return { x: p.x, y: p.y, z: p.z, gx, gz, gap: 0, flat: true };
}
// ---------------------------------------------------------------- beginning, ending
export function makeDance(book) {
  const FL = { y: 0, gx: 0, gz: 0 },
    beats = {};
  const kindOf = (id) => book.move(id)?.kind,
    goalNo = (id) => book.goalOf.get(id),
    // in a trick (a flip, a jump kick) and not yet down: nobody stops a flip in the air, what is pressed now comes after he lands
    flying = (D) => D.arrived && book.move(D.move)?.cat === 'tricking' && book.inside(goalNo(D.move), D.clip, D.t);
  function begin(R) {
    const b = R.body,
      W = R.world,
      first = book.moves.find((m) => m.kind === 'top'),
      clip = book.index.get(first.at[0][0]),
      t = first.at[0][1],
      S = { x: 0, z: 0, yaw: 0 };
    S.yaw = wrap(b.yaw - book.facing(clip, t, S));
    book.hips(clip, t, S, H);
    S.x = b.pos.x - H.x;
    S.z = b.pos.z - H.z;
    const deck =
      b.surf?.kind === 'floor'
        ? { x: b.pos.x, y: b.pos.y, z: b.pos.z, gx: 0, gz: 0, gap: 0, rough: 0, flat: true, deck: true }
        : null;
    b.brk = {
      clip,
      t,
      rate: 1,
      stage: S,
      jump: { n: (b.brk?.jump.n || 0) + 1, T: 0.3, since: 0 },
      goal: first.id,
      queue: [],
      round: 0,
      held: 0,
      pace: 0,
      arrived: true,
      free: !!b.freestyle,
      beat: false,
      floor: deck || layBoard(W, b.pos.x, b.pos.z, b.pos.y),
      was: deck ? null : under(W, b.pos),
      over: deck ? 1 : 0,
      boards: 1,
      want: first.id,
      move: first.id,
      mid: { x: b.pos.x, z: b.pos.z, vx: b.vel.x * 0.5, vz: b.vel.z * 0.5 },
      leave: false,
    };
    b.state = 'break';
    b.surf = null;
    b.settled = false;
    b.lift = 0;
    b.squat = 0;
    b.prep = b.plant = b.absorb = null;
    b.lean = 0;
    b.bank = 0;
    b.autoCrouch = b.slip = b.scramble = false;
    b.vel.set(0, 0, 0);
  }
  function end(R) {
    // on his feet: he walks on
    const b = R.body,
      D = b.brk,
      W = R.world;
    b.yaw = book.facing(D.clip, D.t, D.stage);
    book.hips(D.clip, D.t, D.stage, H);
    b.pos.x = H.x;
    b.pos.z = H.z;
    W.pushOutTrunks(b.pos);
    const s = W.support(b.pos.x, b.pos.z, b.pos.y + 0.5, b.pos.y + 0.5, { y: 0, surf: null });
    b.surf = s.surf;
    b.vel.set(0, 0, 0);
    b.brk = null;
    if (b.pos.y - s.y > 0.22) {
      R.toAir();
      b.fromJump = false;
      b.coyote = 0;
      return;
    } // off the board, down to the ground
    b.pos.y = s.y;
    b.state = R.footState(s.surf);
    b.stood = true;
    b.airT = 0;
  }
  // ---- a press
  function ask(R, id) {
    const b = R.body,
      D = b.brk;
    if (id === 'free') {
      D.free = !D.free;
      D.hold = 0;
      if (!D.free) D.queue.length = 0;
      return;
    }
    if (id === 'up') {
      D.queue.length = 0;
      D.free = false;
      D.leave = true;
      if (flying(D)) return; // he lands first, then stands and walks on
      if (kindOf(D.move) !== 'top' || !D.arrived)
        go(D, kindOf(D.goal) === 'freeze' || kindOf(D.goal) === 'top' ? 'stand' : 'kickup');
      return;
    }
    if (!book.goalOf.has(id)) return;
    D.leave = false;
    D.free = false;
    const at = D.queue.indexOf(id);
    if (at >= 0) {
      D.queue.splice(at, 1);
      return;
    } // one that waits, pressed again: not that one after all
    if (id === D.goal && D.queue.length && !D.arrived) {
      go(D, D.queue.shift());
      return;
    } // the one he is on his way to, while another waits: past it, straight to that
    if (id === D.goal && !D.queue.length) {
      if (kindOf(id) === 'power' || kindOf(id) === 'floor' || kindOf(id) === 'top') {
        D.pace = (D.pace + 1) % BREAK.pace.length;
        D.round = Math.min(D.round, 0);
      } else D.held = 0;
      return;
    } // the same again: faster, and the rounds count anew
    if (!D.queue.length && (D.arrived || D.auto) && !flying(D)) go(D, id);
    else {
      if (D.queue.length >= BREAK.wait) D.queue.pop();
      D.queue.push(id);
    } // no more room: the newest takes the place of the last
  }
  function go(D, id, auto = false) {
    // auto: nobody asked for it, so the next press takes its place
    if (!book.goalOf.has(id)) id = id === 'kickup' ? 'stand' : book.moves[0].id;
    D.goal = id;
    D.auto = auto;
    D.arrived = false;
    D.round = 0;
    D.held = 0;
    D.pace = 0;
    D.hurry = 0;
  }

  function jump(D, node, T) {
    // over to another moment, now
    const S = { x: 0, z: 0, yaw: 0 };
    book.lay(D.clip, D.t, D.stage, node, S);
    const was = { clip: D.clip, t: D.t, stage: { ...D.stage } };
    D.clip = book.clipOf[node];
    D.t = book.timeOf(node);
    D.stage = S;
    D.jump = { n: D.jump.n + 1, T, since: 0, from: was };
  }
  function pick(R, D) {
    // freestyle: what could come next, out of the rules' own dice
    const K = kindOf(D.move),
      then = {
        top: ['six', 'footwork', 'swipe', 'kickup', 'windmill'],
        floor: ['windmill', 'flare', 'swipe', 'baby', 'six', 'footwork', 'ninety', 'backspin'],
        power: ['flare', 'windmill', 'backspin', 'six', 'baby', 'chair', 'swipe', 'handstand'],
        freeze: ['six', 'footwork', 'kickup', 'windmill', 'uprock'],
        up: ['uprock', 'toprock', 'six'],
      }[K] || ['uprock'];
    const can = then.filter((id) => book.goalOf.has(id) && id !== D.move && id !== D.lastFree);
    D.lastFree = D.move;
    return can.length ? can[Math.min(can.length - 1, Math.floor(R.rand() * can.length))] : book.moves[0].id;
  }

  // ================================================================ one step
  function dance(R, dt, w) {
    const b = R.body,
      p = w.dance;
    let id = null;
    if (p && p !== R.danceSeen) {
      const [n, m, f] = p.split(':'),
        old = R.danceSeen;
      R.danceSeen = p;
      b.danceBeat = (f || '').includes('b');
      b.danceHold = (f || '').includes('h');
      b.dancePace = paceOfEnergy(flag(f, 'e'));
      b.danceFlow = flowRate(flag(f, 'f'));
      const bpm = flag(f, 't');
      if (bpm) setTempo(R, bpm, R.simT + (R.beatShift || 0));
      else R.tempo = null; // no tempo said: the plain clock (a battle's beat runs on it)
      if (!old || old.split(':')[0] !== n) id = m;
    }
    if (b.state !== 'break') {
      const want = id || b.danceWait;
      if (!want || want === 'up' || (b.state !== 'ground' && b.state !== 'balance')) return false;
      if (hsp(b.vel) > 2.6) {
        // he slows down first
        b.vel.x *= Math.exp(-9 * dt);
        b.vel.z *= Math.exp(-9 * dt);
        b.danceWait = want;
        return false;
      }
      b.danceWait = null;
      begin(R);
      if (want === 'free') b.brk.free = true;
      else if (book.goalOf.has(want) && want !== b.brk.goal) go(b.brk, want);
      id = null;
      R.emit('break', { what: 'begin', move: want });
    }
    const D = b.brk;
    D.beat = !!b.danceBeat;
    D.hold = !!b.danceHold;
    if (id) ask(R, id);
    if (w.jump) ask(R, 'up');
    const C = () => book.clips[D.clip],
      M = () => book.move(D.move);
    D.jump.since += dt;
    D.hurry = (D.hurry || 0) + dt;
    if (D.over < 1) {
      D.over = Math.min(1, D.over + dt / 0.45);
      if (D.over >= 1) D.was = null;
    }

    // ---- where in which move
    const inside = book.inside(goalNo(D.goal), D.clip, D.t),
      now = book.moveAt(D.clip, D.t);
    if (
      inside &&
      !D.arrived &&
      (D.jump.since >= D.jump.T * 0.85 || (C().stay && !C().adv && D.t > C().stay[1] - 0.04))
    ) {
      D.arrived = true;
      D.round = 0;
      D.held = 0;
      D.move = now?.id || D.goal;
      D.goal = D.move;
      R.emit('break', { what: 'move', move: D.move, took: D.hurry });
    }
    const K = D.arrived ? kindOf(D.move) : null;
    if (D.arrived) {
      D.held += dt;
      const enough =
        K === 'freeze' ? 0.7 : K === 'up' ? 0.1 : K === 'power' ? Math.max(0.9, 0.95 * C().T) : K === 'floor' ? 1.5 : 1; // what was asked for is seen before the next
      if (D.leave && (K === 'top' || (K === 'up' && !inside && D.t > C().T - 0.12))) {
        end(R);
        return true;
      }
      if (D.queue.length && D.held >= enough && !flying(D)) go(D, D.queue.shift());
      else if (D.hold && K !== 'up') {
        /* a pad is held: he keeps doing it */
      } else if (D.free && D.held >= enough + (D.linger ?? 0.6)) {
        go(D, pick(R, D), true);
        D.linger = R.rand() * (kindOf(D.goal) === 'power' ? 2.4 : kindOf(D.goal) === 'floor' ? 2 : 0.9);
      } else if (K === 'up' && !inside) go(D, D.leave ? 'stand' : M().after || 'stand', true);
      else if (K === 'power' && D.round >= BREAK.rounds) go(D, 'freeze', true);
      else if (K === 'freeze' && D.held > BREAK.hold && !D.queue.length) go(D, 'stand', true);
    }
    // ---- how fast
    const pace = Math.min(BREAK.pace.length - 1, Math.max(D.pace, b.dancePace || 0)),
      flow = b.danceFlow || 1,
      bpm = bpmOf(R);
    let rate = D.arrived ? BREAK.pace[pace] : BREAK.hurry * flow;
    const T = C().T;
    if (D.beat && D.arrived && M()?.beats && C().adv) {
      // a whole or half number of beats a round, and the round begins on one
      const B = (beats[`${T}|${bpm}`] ||= beatPaces(T, bpm))[pace],
        m = B.q % 1 ? 0.5 : 1;
      rate = B.r;
      if (B.q && D.jump.since > D.jump.T) {
        let e = beatAt(R, R.simT + (R.beatShift || 0)) - (D.t / T) * B.q; // beatShift: the clock of a battle's beat (js/net/battle.js)
        e -= m * Math.round(e / m);
        rate = B.r * (1 + clamp(e * 0.35, -0.09, 0.09));
      }
    }
    D.rate += (rate - D.rate) * Math.min(1, 9 * dt);
    D.t += dt * D.rate;
    // ---- the way to the goal, or round and round
    const c = C(),
      stay = c.stay,
      round = D.arrived && stay && !c.adv && inside;
    if (c.adv && D.t >= c.T) {
      D.t -= c.T;
      const S = D.stage,
        s = Math.sin(S.yaw),
        k = Math.cos(S.yaw);
      S.x += c.adv[0] * k + c.adv[1] * s;
      S.z += c.adv[1] * k - c.adv[0] * s;
      S.yaw = wrap(S.yaw + c.adv[2]);
      D.round++;
    } else if (round && D.t >= stay[1]) {
      jump(D, book.node(D.clip, stay[0]), 0.3);
      D.round++;
    } else if (!D.arrived && D.jump.since >= D.jump.T * 0.6) {
      const g = goalNo(D.goal),
        n = book.node(D.clip, D.t),
        j = book.way(g, n);
      if (j >= 0) jump(D, j, book.blendOf(g, n) / flow);
    }
    if (!c.adv && D.t > C().T && C() === c) {
      D.t = c.T;
      if (D.arrived) go(D, 'stand', true);
      const g = goalNo(D.goal),
        n = book.node(D.clip, D.t),
        j = book.way(g, n);
      if (j >= 0) jump(D, j, Math.max(0.3, book.blendOf(g, n)));
    } // the end of a take

    // ---- where he is: the stick, the middle of the board, trunks
    const S = D.stage,
      V = BREAK.travel[kindOf(D.move)] || 0.4,
      m = w.mag > 0.15 ? w.mag : 0;
    let vx = m ? w.v.x * V : 0,
      vz = m ? w.v.z * V : 0;
    const F = D.floor,
      mid = D.mid,
      ox = mid.x - F.x,
      oz = mid.z - F.z,
      off = Math.hypot(ox, oz);
    if (!m && !F.deck && D.boards === 1 && kindOf(D.move) === 'top' && off > 0.3) {
      vx -= (ox / off) * BREAK.drift * Math.min(1, off);
      vz -= (oz / off) * BREAK.drift * Math.min(1, off);
    } // the board lies where the ground is best: he dances onto it
    D.vx = (D.vx || 0) + (vx - (D.vx || 0)) * Math.min(1, 6 * dt);
    D.vz = (D.vz || 0) + (vz - (D.vz || 0)) * Math.min(1, 6 * dt);
    S.x += D.vx * dt;
    S.z += D.vz * dt;
    if (m && kindOf(D.move) === 'top' && D.arrived) {
      const e = wrap(Math.atan2(w.v.x, w.v.z) - book.facing(D.clip, D.t, S));
      D.spin = (D.spin || 0) + (clamp(e * 2, -BREAK.turn, BREAK.turn) - (D.spin || 0)) * Math.min(1, 5 * dt);
    } else D.spin = (D.spin || 0) * Math.exp(-6 * dt);
    if (Math.abs(D.spin) > 1e-3) turnStage(S, D.spin * dt, mid);
    book.hips(D.clip, D.t, S, H);
    const k = 4.2,
      e = Math.exp(-k * dt),
      cx = mid.vx + k * (mid.x - H.x),
      cz = mid.vz + k * (mid.z - H.z),
      x0 = mid.x,
      z0 = mid.z;
    const nx = (mid.x - H.x + cx * dt) * e,
      nz = (mid.z - H.z + cz * dt) * e;
    mid.vx = (mid.vx - k * cx * dt) * e;
    mid.vz = (mid.vz - k * cz * dt) * e;
    mid.x = H.x + nx;
    mid.z = H.z + nz; // the middle follows the hips softly: the camera, the board and the others see this
    Q.x = mid.x;
    Q.y = b.pos.y;
    Q.z = mid.z;
    R.world.pushOutTrunks(Q);
    R.world.src.site()?.forest?.push?.(Q, 0.5);
    R.world.keepOnTile(Q, null);
    const qx = Q.x - mid.x,
      qz = Q.z - mid.z;
    if (qx || qz) {
      const q = Math.min(1, (1.5 * dt) / Math.hypot(qx, qz));
      S.x += qx * q;
      S.z += qz * q;
      mid.x += qx * q;
      mid.z += qz * q;
    }
    if (!F.deck && D.over >= 1 && off > BREAK.edge && (m || D.boards > 1 || off > 2.2)) {
      // near its edge: the next board, when there is room for one; else he stays on this one
      const l = hsp({ x: D.vx, z: D.vz }) || 1,
        N = layBoard(R.world, mid.x + (D.vx / l) * 0.7, mid.z + (D.vz / l) * 0.7, b.pos.y, 0.4),
        d = Math.hypot(mid.x - N.x, mid.z - N.z);
      if (d < off - 0.2) {
        D.was = F;
        D.floor = N;
        D.over = 0;
        D.boards++;
        R.emit('break', { what: 'board' });
      } else {
        const k = (Math.min(1, 2 * dt) * (off - BREAK.edge)) / off;
        S.x -= ox * k + D.vx * dt;
        S.z -= oz * k + D.vz * dt;
        mid.x -= ox * k;
        mid.z -= oz * k;
      }
    }
    if (F.deck) {
      const s = R.world.support(mid.x, mid.z, b.pos.y + 0.3, b.pos.y + 0.3, SUP);
      if (s.y < F.y - 0.5) {
        S.x -= D.vx * dt * 2;
        S.z -= D.vz * dt * 2;
        D.vx = D.vz = 0;
      }
    }
    floorAt(D, mid.x, mid.z, FL);
    b.pos.set(mid.x, FL.y, mid.z);
    b.vel.set((mid.x - x0) / dt, 0, (mid.z - z0) / dt);
    if (hsp(b.vel) > 3) b.vel.multiplyScalar(3 / hsp(b.vel));
    b.peakY = b.pos.y;
    if (kindOf(D.move) === 'top') b.yaw = book.facing(D.clip, D.t, S);
    steps(R, D);
    return true;
  }
  function turnStage(S, a, mid) {
    const s = Math.sin(a),
      c = Math.cos(a),
      x = S.x - mid.x,
      z = S.z - mid.z;
    S.x = mid.x + x * c + z * s;
    S.z = mid.z + z * c - x * s;
    S.yaw = wrap(S.yaw + a);
  }
  function steps(R, D) {
    // a foot or a hand comes down: for the ears
    const n = book.bear[book.node(D.clip, D.t)],
      was = D.down ?? n;
    D.down = n;
    const on = n & ~was;
    if (!on || D.jump.since < 0.05) return;
    if (on & 12)
      R.emit('footstep', {
        foot: on & 4 ? 'l' : 'r',
        speed: 1.6,
        surface: D.floor.deck || !D.floor.flat ? 'wood' : 'earth',
        state: 'break',
      });
    else if (on & 3)
      R.emit('footstep', {
        foot: on & 1 ? 'l' : 'r',
        speed: 1.1,
        surface: D.floor.deck || !D.floor.flat ? 'wood' : 'earth',
        state: 'break',
        hand: true,
      });
  }
  dance.stop = (R) => {
    const b = R.body;
    if (b?.state === 'break') end(R);
    if (b) delete b.danceWait;
    R.danceSeen = null;
  };
  dance.book = book;
  return dance;
}
