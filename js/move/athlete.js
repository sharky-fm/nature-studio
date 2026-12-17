// The body of the profiles that have a `pace` group (human, arcade, dials): walking, running, turning, stopping, taking
// off, flying and landing, with the limits a body has. The rules object (js/move/rules.js) calls these instead of its old
// code; every number is in js/move/tuning.js. No DOM, no meshes, and nothing is allocated in an ordinary step.
//
// Beside what every body has (pos, vel, yaw, state, ph, squat, bank) the animator can read:
//   b.fwdA, b.latA   m/s²: how hard it speeds up or brakes (negative), and pushes sideways (positive = toward larger yaw)
//   b.lean           rad, forward positive: what that and the speed do to the trunk;  b.bank  rad, as ever
//   b.plant          { t, foot 'l'|'r', dx, dz (the old way), v0, hold }   braking on a planted foot to turn back
//   b.prep           { t, T, run, short }   the dip before the feet leave the ground
//   b.absorb         { t, T, depth }        coming up again after a landing
//   b.act            { how: 'hurdle'|'step'|'speed'|'kong'|'dash'|'lazy' (vault), 'on'|'press'|'climbup'|'slab' (up onto), yaw (the way it goes: he may still be turning to it), ... }, see js/move/traverse.js
//   b.stick          a landing on both feet that stays: the hips come over them;  b.both  the jump was off both feet
//   b.kickAt         where a foot pushes off a trunk or a rock in the air;  b.push  while it does;  b.spin  the yaw he turns to in the air
//   b.climb          { t, ang, y } on a trunk, or { hang: 'edge'|'limb', x, y, z, nx, nz, s, sway } by the hands
//   b.climb.on       { u, T, ... } while he takes hold of a trunk: he comes to it from where he was
//   b.turnFor        { t, what: 'jump'|'action', yaw }: asked for something behind him; it happens when he has stopped and turned
//   b.fit            a factor on the stride: the last steps before something he is going to vault
//   b.scramble, b.slip   on a bank too steep to stand on: going up it on hands and toes (state 'crawl'), or sliding down it ('slide');  b.steep  rise over run there;  b.fall  the yaw down it
//   b.cycle          metres per gait cycle;  b.floorY  the surface under the feet (pos.y is eased over steps);  b.grade  the slope ahead
import * as THREE from 'three';
import { isBalanceSpan, G0, CRAWLY, clamp } from './common.js';
import { surfaceOf } from './events.js';
import { rampAt, slideShape } from '../treehouse/ways.js';
import { tryVault, tryMantle, tryKick, tryGrabOrClimb, vaultAhead, squareTo, meant } from './traverse.js';
import { tryDiveKong, trySpin, catLeap, stepWallRun } from './traverse.js';

const SUP = { y: 0, surf: null },
  FAR = { y: 0, surf: null },
  PSUP = { y: 0, surf: null },
  DIR = new THREE.Vector3(),
  PP = new THREE.Vector3(),
  PV = new THREE.Vector3(),
  AT = new THREE.Vector3();
const isBranch = (c) => c.kind === 'branch' || !!c.low; // low: a limb
const hypot = (a, b) => Math.sqrt(a * a + b * b),
  hsp = (v) => Math.sqrt(v.x * v.x + v.z * v.z); // Math.hypot leaves a boxed number behind every time
const angle = (d) => Math.atan2(Math.sin(d), Math.cos(d));
// a value from a table [[x, y], ...], straight between the points
export function table(T, x) {
  if (x <= T[0][0]) return T[0][1];
  for (let k = 1; k < T.length; k++)
    if (x <= T[k][0]) return T[k - 1][1] + ((T[k][1] - T[k - 1][1]) * (x - T[k - 1][0])) / (T[k][0] - T[k - 1][0]);
  return T[T.length - 1][1];
}
// A smooth curve through keys [[t, values...], ...] that never swings past them: cubic between neighbours, level at every turning point (Fritsch and Carlson)
export function spline(keys, size = keys[0].length - 1) {
  const n = keys.length,
    t = keys.map((k) => k[0]),
    C = [];
  for (let c = 0; c < size; c++) {
    const y = keys.map((k) => k[c + 1] ?? 0),
      d = [],
      m = Array(n).fill(0);
    for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / Math.max(1e-6, t[i + 1] - t[i]));
    if (n > 1) {
      m[0] = d[0];
      m[n - 1] = d[n - 2];
      for (let i = 1; i < n - 1; i++)
        if (d[i - 1] * d[i] > 0) {
          const a = t[i] - t[i - 1],
            b = t[i + 1] - t[i],
            w = 2 * b + a,
            v = b + 2 * a;
          m[i] = (w + v) / (w / d[i - 1] + v / d[i]);
        }
    }
    C.push({ y, m });
  }
  return { t, C, n };
}
export function along(S, u, c = 0) {
  // the value of curve c at u
  const { t, n } = S,
    { y, m } = S.C[c];
  if (u <= t[0] || n === 1) return y[0];
  if (u >= t[n - 1]) return y[n - 1];
  let i = 1;
  while (u > t[i]) i++;
  const h = t[i] - t[i - 1],
    x = (u - t[i - 1]) / h,
    x2 = x * x,
    x3 = x2 * x;
  return (
    y[i - 1] * (2 * x3 - 3 * x2 + 1) +
    m[i - 1] * h * (x3 - 2 * x2 + x) +
    y[i] * (3 * x2 - 2 * x3) +
    m[i] * h * (x3 - x2)
  );
}
// steps are shorter on a steep slope, and sideways or backward
export function shorter(b, sp) {
  const g = Math.abs(b.grade || 0),
    off = sp > 0.3 ? Math.abs(angle(Math.atan2(b.vel.x, b.vel.z) - b.yaw)) : 0,
    e = (x) => x * x * (3 - 2 * x);
  return (1 - 0.5 * e(clamp((g - 0.2) / 0.8, 0, 1))) * (1 - 0.4 * e(clamp((off - 0.6) / 0.7, 0, 1)));
}
const untable = (T, y) => {
  for (let k = 1; k < T.length; k++)
    if (y <= T[k][1]) return T[k - 1][0] + ((T[k][0] - T[k - 1][0]) * (y - T[k - 1][1])) / (T[k][1] - T[k - 1][1] || 1);
  return 1;
};

// the speed the stick asks for on flat ground
export function paceOf(T, w) {
  if (w.mag < 0.05) return 0;
  const P = T.pace;
  return w.run ? table(P.runCurve, w.mag) : w.analog ? table(P.tilt, w.mag) : P.walk * w.mag;
}
// the other way round: what to do with the stick for a speed → { push, run }, in any profile
export function stickFor(T, v) {
  if (T.pace) return v <= T.pace.walk ? { push: v / T.pace.walk } : { push: untable(T.pace.runCurve, v), run: true };
  return v <= T.move.walk ? { push: v / T.move.walk } : { push: Math.min(1, v / T.move.run), run: true };
}

// ---------------------------------------------------------------- on the ground
export function stepFooted(R, dt, w) {
  const b = R.body,
    W = R.world,
    { move: M, ground: K } = R.T,
    sp0 = hsp(b.vel),
    onLine = b.state === 'balance' || b.state === 'line';
  if (b.fit !== 1 && !(b.fitOn-- > 0)) b.fit = 1;
  if (b.floorY === undefined || b.settled !== true) {
    b.floorY = b.pos.y;
    b.lift = 0;
    b.settled = true;
  }
  if (!b.prep) {
    if (w.crouch && !CRAWLY.has(b.state) && !onLine) R.duck(sp0, false);
    else if (!CRAWLY.has(b.state) && sp0 > K.duckMin && R.branchAhead(K.duckLook + K.duckLookV * sp0))
      R.duck(sp0, true);
  }
  const banked = bank(R, dt, w),
    crawly = CRAWLY.has(b.state);
  recover(R, dt);
  b.grade = (b.grade || 0) + (gradeAhead(R, w, sp0) - (b.grade || 0)) * Math.min(1, K.gradeRate * dt);

  WAS.vx = b.vel.x;
  WAS.vz = b.vel.z;
  WAS.sp = sp0;
  if (banked);
  else if (b.surf?.ride) ride(R, dt, w, sp0);
  else if (b.state === 'slide') slide(R, dt, w, sp0);
  else if (b.state === 'balance') {
    if (balance(R, dt, w)) return;
  } else drive(R, dt, w, sp0);
  b.vel.y = 0;
  b.meet = 9;
  if (W.real && !crawly) seeIt(R, dt, w);

  const walled = !b.surf && !b.slip && bankAhead(W, b, K);
  // ---- move, and what is in the way. A thing lower than a step is no obstacle: the body is lifted over it.
  WAS.x = b.pos.x;
  WAS.z = b.pos.z;
  b.pos.x += b.vel.x * dt;
  b.pos.z += b.vel.z * dt;
  const trunk = stopAtTrunk(W, b);
  W.keepOnTile(b.pos, b.vel);
  const hit = bump(W, b, dt, crawly ? M.crawlH : M.bodyH, b.surf?.c || null, b.floorY + M.obsStep);
  contact(W, b, dt, w, hit, trunk, walled, crawly);
  felt(b, K, dt); // after the contact: who pushes against a wall goes nowhere, and does not lean into it
  const lost = sp0 - hsp(b.vel);
  if (lost > 1.2 && lost > 12 * dt * K.brake) {
    R.emit('bump', { speed: lost, yaw: Math.atan2(WAS.vx, WAS.vz) });
    b.fwdA = -9;
  } // ran into something: the trunk is thrown back, not through it
  const sup = W.support(b.pos.x, b.pos.z, b.floorY + M.stepUp, b.floorY + M.obsStep, SUP);
  if (sup.y < b.floorY - K.dropOff) {
    if (b.prep) {
      b.prep = null;
      return leap(R, w);
    }
    R.toAir();
    b.coyote = M.coyote;
    return;
  } // over an edge
  const sp = hsp(b.vel),
    prevState = b.state,
    prevSurf = b.surf;
  level(W, b, M, K, dt, sup);
  b.surf = sup.surf;
  if (sup.surf?.compId) R.out.use(sup.surf.compId);
  if (!CRAWLY.has(b.state)) b.state = R.footState(sup.surf);
  if (b.state === 'balance' || b.state === 'line') {
    if (b.surf !== prevSurf || prevState !== b.state) {
      b.balDist = 0;
      b.balDone = false;
    }
    b.balDist += sp * dt;
    if (b.balDist > K.balanceFor && !b.balDone) {
      b.balDone = true;
      R.move('balance');
    }
  }
  face(R, dt, w, sp);
  b.startRun = w.run;
  R.stride(dt, sp);
  if (crawly) creeping(R, b, w, sp, banked);

  // ---- what the hands ask for, then what the body does by itself
  if (b.prep) return dip(R, dt, w);
  if (b.turnFor && turned(R, dt, w)) return;
  if (b.wall) {
    b.wall.t += dt;
    if (w.mag < 0.3 || b.wall.t > 0.6 || sp < 1.5) b.wall = null;
    else {
      const d0 = wishOr(w, b.yaw);
      if (b.wall.t < 0.5 && upWall(R, d0, sp)) return;
    }
  }
  if (w.jump) return jump(R, w);
  if (b.spinAsk) {
    // Grab was pressed running at something (js/move/traverse.js askSpin): over it with a turn, or under it, once near enough
    if ((b.spinAsk.t += dt) > 1.2 || w.mag < 0.3) b.spinAsk = null;
    else if (trySpin(R, wishOr(w, b.yaw))) {
      b.spinAsk = null;
      return;
    }
  }
  if (w.action) b.askA = M.grabBuf;
  else if (b.askA > 0) b.askA -= dt;
  if (b.askA > 0 && tryGrabOrClimb(R, w, M.reach, !w.action)) {
    b.askA = 0;
    return;
  } // asked for a moment too early: the hands keep trying
  if (crawly && (hit || b.against > 0) && !banked && w.mag > 0.3 && hsp(b.vel) < 0.3) {
    b.pushT = (b.pushT || 0) + dt;
    if (b.pushT > 0.6) {
      b.pushT = 0;
      tryMantle(R, DIR.copy(w.v).normalize(), 0.15, R.T.acts.runUpMax);
    }
    return;
  } // crept under something that comes down to the ground: up onto it
  if (crawly || !(w.mag > 0.3)) {
    b.pushT = 0;
    return;
  }
  onto(R, b, dt, w, hit);
}
// The parts of a step on foot. Apart, because a new situation makes the engine build the code of that part again, not of everything
const WAS = { x: 0.5, z: 0.5, vx: 0.5, vz: 0.5, sp: 0.5 }; // the body before this step
function contact(W, b, dt, w, hit, trunk, walled, crawly) {
  const x0 = WAS.x,
    z0 = WAS.z;
  // pushing against it: he stands there, he does not bounce off it and come back 20 times a second
  const still =
    b.against > 0.06 &&
    w.mag > 0.05 &&
    Math.abs(angle(Math.atan2(w.v.x, w.v.z) - b.againstYaw)) < 0.6 &&
    (walled || w.v.x * W.touch.x + w.v.z * W.touch.z < -0.1);
  if (hit) b.hitC = hit;
  b.hitT = hit || trunk || walled || still ? 0 : (b.hitT ?? 9) + dt; // touch: really into it, for one may touch a rock and want away from it
  const loose = still && !hit && !trunk && !walled;
  b.loose = loose ? (b.loose || 0) + dt : 0; // nothing there any more (he stands higher now, or it is past): after a moment he feels his way forward, and if he still meets nothing he goes
  if (b.loose > 0.6) {
    b.against = b.loose = 0;
    b.goX = w.v.x;
    b.goZ = w.v.z;
  }
  if (still) {
    if (b.loose < 0.3 && (b.pos.x - x0) * W.touch.x + (b.pos.z - z0) * W.touch.z < 0.004) {
      b.pos.x = x0;
      b.pos.z = z0;
    }
    b.vel.x = b.vel.z = 0;
  } // (what moves him out of a thing may)
  else if (b.hitT < 0.06 && w.mag > 0.05) {
    const k = 1 - Math.exp(-12 * dt);
    b.goX = (b.goX || 0) + ((b.pos.x - x0) / dt - (b.goX || 0)) * k;
    b.goZ = (b.goZ || 0) + ((b.pos.z - z0) / dt - (b.goZ || 0)) * k;
    b.against = hypot(b.goX, b.goZ) < 0.2 && hsp(b.vel) < 0.6 ? (b.against || 0) + dt : 0;
    b.againstYaw = Math.atan2(w.v.x, w.v.z);
  } else {
    b.against = 0;
    b.goX = b.vel.x;
    b.goZ = b.vel.z;
  }
  if (crawly && W.real && b.state === 'crawl' && !b.scramble) {
    // on hands and knees he is longer than he is high: his head and shoulders do not go into a wall or a trunk either
    const fx = Math.sin(b.yaw),
      fz = Math.cos(b.yaw),
      lie = b.surf?.c || null;
    W.ballIn(b.pos.x + fx * 0.5, b.pos.y + 0.5, b.pos.z + fz * 0.5, 0.22, FRONT, lie);
    if (FRONT.d > 0) {
      let go = clamp(FRONT.d - 0.002, 0, 0.04);
      if (FRONT.nx * fx + FRONT.nz * fz > 0.05) {
        FRONT.nx = -FRONT.nx;
        FRONT.nz = -FRONT.nz;
        go = 0.04;
      } // his head is past the middle of a thin wall: back, not on through it
      b.pos.x += FRONT.nx * go;
      b.pos.z += FRONT.nz * go;
      const n = b.vel.x * FRONT.nx + b.vel.z * FRONT.nz;
      if (n < 0) {
        b.vel.x -= n * FRONT.nx;
        b.vel.z -= n * FRONT.nz;
      }
    }
  }
}
function level(W, b, M, K, dt, sup) {
  // up and down with the ground: over edges the body takes a moment to follow
  const jumpY = sup.y - b.floorY,
    slopeY = Math.abs(b.grade) * WAS.sp * dt * 2 + 0.02,
    sp = hsp(b.vel);
  b.floorY = sup.y;
  if ((sup.surf !== b.surf || sup.surf?.kind === 'obs' || sup.surf?.kind === 'skin') && Math.abs(jumpY) > slopeY)
    b.lift = clamp((b.lift || 0) - jumpY, -0.6, 0.95); // an edge, not a slope: the body takes a moment to follow
  let want = 0;
  if (sp > 0.5) {
    const f =
      W.support(
        b.pos.x + b.vel.x * K.stepLook,
        b.pos.z + b.vel.z * K.stepLook,
        b.floorY + M.stepUp,
        b.floorY + M.obsStep,
        FAR,
      ).y - b.floorY;
    if (FAR.surf && FAR.surf !== sup.surf && f > 0.04) want = Math.min(f, M.stepUp);
  }
  if (b.lift || want) {
    const d = want - (b.lift || 0),
      s = clamp(d * K.stepRate * dt, -K.climbRate * dt, K.climbRate * dt);
    b.lift = (b.lift || 0) + s;
    if (!want && Math.abs(b.lift) < 1e-3) b.lift = 0;
  }
  b.pos.y = b.floorY + (b.lift || 0);
}
function creeping(R, b, w, sp, banked) {
  const W = R.world,
    M = R.T.move,
    K = R.T.ground; // out from under the branch: the move counts, and the body stands up when there is room
  const under = !!W.overlapsAt(b.pos, M.bodyH, isBranch);
  if (b.under && !under) R.move(b.state === 'slide' ? 'slide' : 'crawl');
  b.under = under;
  if (
    !banked &&
    (!w.crouch || b.autoCrouch) &&
    !W.overlapsAt(b.pos, M.bodyH) &&
    !(b.autoCrouch && R.branchAhead(K.standLook + K.standLookV * sp))
  ) {
    b.state = R.footState(b.surf);
    b.autoCrouch = false;
    b.under = false;
  }
}
function onto(R, b, dt, w, hit) {
  // over, up onto, or under what he runs or pushes into
  const { move: M, ground: K } = R.T,
    sp = hsp(b.vel);
  const met = hit || (b.against > 0 ? b.hitC : null);
  // The next tread is part of this flight. Leaning on a guard is not a request to climb over it.
  if (b.surf?.stair || (b.surf?.kind === 'span' && met?.kind === 'rail')) {
    b.pushT = 0;
    return;
  }
  b.pushT = met ? (b.pushT || 0) + dt : 0;
  if (sp < K.vaultFrom && b.pushT <= K.pushT) return;
  const l = hypot(w.v.x, w.v.z) || 1,
    dir = DIR.set(w.v.x / l, 0, w.v.z / l),
    along = sp > 0.1 ? (b.vel.x * dir.x + b.vel.z * dir.z) / sp : 1;
  if (sp >= K.vaultFrom && along > 0.5) {
    if (tryVault(R, dir, K.vaultLook + K.vaultLookV * sp)) return;
    rhythm(R, dir, sp);
    let big = false;
    for (const o of R.world.obs)
      if (o.kind === 'boulder' && hypot(o.cx - b.pos.x, o.cz - b.pos.z) < o.R + 1) {
        big = true;
        break;
      }
    const rock = big && R.world.findLedge(b.pos, dir, M.stepUp, R.T.acts.runUpMax, 0.9),
      c = rock && rock.surf?.c;
    if (
      c?.kind === 'boulder' &&
      rock.up >= 0.8 &&
      hypot(c.cx - b.pos.x, c.cz - b.pos.z) - c.R < 0.4 + 0.05 * sp &&
      tryMantle(R, dir, 0, 0, rock)
    )
      return; // a round rock: he is on it a step earlier
    if (tryMantle(R, dir, M.stepUp, R.T.acts.runUpMax, 0.35 + 0.06 * sp)) return; // the end of a log, a low wall too deep to vault: up onto it without stopping
  }
  if (b.pushT > K.pushT) {
    b.pushT = 0;
    if (met.limb && tryMantle(R, dir, 0.15, R.T.acts.runUpMax)) return; // a limb no higher than the waist: onto it
    if (isBranch(met)) return R.duck(0, true);
    if (tryMantle(R, dir, 0.15, R.T.acts.runUpMax)) return;
    if (!R.hintT || R.simT - R.hintT > 3) {
      R.hintT = R.simT;
      R.emit('hint', { key: met.vaultable && met.topMax - b.pos.y <= M.vaultMax ? 'vault' : 'pullup' });
    }
  }
}

// A runner fits his last steps to what he is going to leave the ground for: a little longer or shorter, so that the right foot is under him there.
// b.fit: a factor on the length of the stride (js/move/rules.js, strideFrom)
const LEAVE = 0.22; // the share of a cycle after a foot has landed at which it leaves for a jump
function rhythm(R, dir, sp) {
  const b = R.body;
  b.fitOn = 2;
  if ((b.fitT = !b.fitT)) return;
  const cycle = (b.cycle || 3) / (b.fit || 1),
    A = vaultAhead(R, dir, sp, 2.1 * cycle);
  if (!A || A.d < 0) {
    b.fit = 1;
    return;
  }
  if (A.d < 0.12 * cycle) return;
  const ph = b.ph / (2 * Math.PI),
    step = A.foot ? 1 : 0.5,
    n0 = A.d / cycle;
  let best = 1,
    off = 9;
  for (let k = LEAVE + (A.foot === 'r' ? 0.5 : 0) - 1; k < ph - Math.floor(ph) + 3.5; k += step) {
    const n = k - (ph - Math.floor(ph));
    if (n < 0.1) continue;
    const f = n0 / n,
      e = Math.abs(Math.log(f));
    if (e < off) {
      off = e;
      best = f;
    }
  }
  b.fit = clamp(best, 0.72, 1.36);
}

// Running straight at a trunk or a wall: he sees it. The speed comes off before he is there, and the hands go up (b.meet: s until he touches it, 9 = nothing;
// b.meetYaw: the way into it). Whoever turns away, or jumps, keeps his run
const MEET = { gap: 0.5, yaw: 0.5 },
  FRONT = { d: 0.5, nx: 0.5, nz: 0.5 };
function seeIt(R, dt, w) {
  const b = R.body,
    K = R.T.ground,
    sp = hsp(b.vel);
  if (sp < 0.8 || w.mag < 0.3 || b.prep) return;
  const ux = b.vel.x / sp,
    uz = b.vel.z / sp;
  if ((w.v.x * ux + w.v.z * uz) / w.mag < 0.8) return;
  const a = R.world.meets(
    b.pos,
    DIR.set(ux, 0, uz),
    0.25 + Math.max(0.28 * sp, (sp * sp - K.meetV * K.meetV) / (2 * K.meetBrake)),
    R.T.move.vaultMax,
    b.surf?.c,
    MEET,
  );
  if (!a) return;
  b.meet = a.gap / sp;
  b.meetYaw = a.yaw;
  const most = Math.sqrt(K.meetV * K.meetV + 2 * K.meetBrake * a.gap);
  if (sp > most) {
    const k = Math.max(most, sp - 1.4 * K.meetBrake * dt) / sp;
    b.vel.x *= k;
    b.vel.z *= k;
  }
}
// Out of a trunk, and what went into it is gone: he goes round it, or stands before it
function stopAtTrunk(W, b) {
  W.touch.x = W.touch.z = 0;
  if (W.real) return !!W.pushOutTrunks(b.pos, b.vel); // the world does it: he slides off it with the shoulder
  const x = b.pos.x,
    z = b.pos.z;
  W.pushOutTrunks(b.pos);
  const dx = b.pos.x - x,
    dz = b.pos.z - z,
    d = hypot(dx, dz);
  if (d < 1e-5) return false;
  W.touch.x = dx / d;
  W.touch.z = dz / d;
  const v = (b.vel.x * dx + b.vel.z * dz) / d;
  if (v < 0) {
    b.vel.x -= (v * dx) / d;
    b.vel.z -= (v * dz) / d;
  }
  return true;
}
// The last word of a step (real): whatever he does, his head does not go through boards, a net or a roof. In the air it stops there; on his feet he
// goes down on hands and knees; where there is no room for that either, he stays where he was
export function headroom(R, was) {
  const b = R.body,
    W = R.world,
    M = R.T.move,
    st = b.state;
  if (st === 'swing' || st === 'mantle' || st === 'vault' || st === 'climb') return; // those look where they go before they begin
  const low = CRAWLY.has(st) || st === 'roll',
    rim = low ? -0.06 : 0.1,
    top = W.ceiling(b.pos, null, rim);
  if (top === Infinity) return;
  const H = low ? M.crawlH : st === 'air' ? M.bodyH + 0.12 : M.bodyH,
    over = b.pos.y + H - top;
  if (over <= 0.01) return;
  const { x: x0, y: y0, z: z0 } = was;
  if (st === 'air') {
    if (b.vel.y > 0) b.vel.y = 0;
    const y = Math.max(
      b.pos.y - Math.min(over, 0.06),
      Math.min(b.pos.y, W.support(b.pos.x, b.pos.z, b.pos.y + 0.02, undefined, SUP).y),
    );
    if (y + H - top < 0.02) {
      b.pos.y = y;
      return;
    }
    PP.set(x0, y0, z0);
    if (W.ceiling(PP) - y0 > top - b.pos.y + 1e-4) {
      b.pos.x = x0;
      b.pos.z = z0;
      b.vel.x = b.vel.z = 0;
    }
    b.pos.y = y;
    return; // into a place too low for him: back, and down
  }
  if (!low && b.pos.y + M.crawlH < top - 0.02) {
    if (!b.prep || st !== 'ground') R.duck(hsp(b.vel), true);
    b.prep = null;
    return;
  }
  PP.set(x0, y0, z0);
  const high = W.ceiling(PP, null, rim) - y0;
  if (high <= top - b.pos.y + 1e-4) return; // it was no better there
  b.pos.set(x0, y0, z0);
  b.vel.x = b.vel.z = 0;
  b.floorY = y0 - (b.lift || 0);
}
// Ground that stands up like a wall: he stops before it, or goes along it
function bankAhead(W, b, K, y = b.floorY) {
  const v = hsp(b.vel);
  if (v < 0.05) return false;
  const far = 0.36 + 0.035 * v,
    x = b.pos.x + (b.vel.x / v) * far,
    z = b.pos.z + (b.vel.z / v) * far,
    rise = W.terrainY(x, z) - y;
  if (rise < far * K.bankMax) return false;
  const e = 0.3,
    gx = W.terrainY(x + e, z) - W.terrainY(x - e, z),
    gz = W.terrainY(x, z + e) - W.terrainY(x, z - e),
    g = hypot(gx, gz) || 1,
    n = (b.vel.x * gx + b.vel.z * gz) / g;
  if (n <= 0) return false;
  b.vel.x -= (n * gx) / g;
  b.vel.z -= (n * gz) / g;
  return true;
}
// Out of what the body runs into, but never by a leap: deep inside something (stepping down beside it) it is moved out over a few steps
function bump(W, b, dt, H, skip, over) {
  const x = b.pos.x,
    z = b.pos.z,
    hit = W.collideObs(b.pos, b.vel, H, skip, over);
  if (!hit) return hit;
  const dx = b.pos.x - x,
    dz = b.pos.z - z,
    d = hypot(dx, dz),
    most = Math.max(3.5, hsp(b.vel) * 0.45) * dt;
  if (d > most) {
    b.pos.x = x + (dx * most) / d;
    b.pos.z = z + (dz * most) / d;
  }
  return hit;
}
// The slope in the direction of the wish (or of the movement): rise over run, smoothed. Steps and obstacles are not slopes.
function gradeAhead(R, w, sp) {
  const b = R.body,
    s = b.surf;
  let dx, dz;
  if (sp > 0.5) {
    dx = b.vel.x / sp;
    dz = b.vel.z / sp;
  } else if (w.mag > 0.05) {
    const l = hypot(w.v.x, w.v.z) || 1;
    dx = w.v.x / l;
    dz = w.v.z / l;
  } else return 0;
  if (s) {
    if (s.kind === 'skin') {
      const at = (k) => R.world.surfY(s, b.pos.x + dx * k, b.pos.z + dz * k),
        a = at(0),
        c = at(0.3),
        e = at(0.6);
      if (a == null || c == null || e == null) return 0;
      const u = (c - a) / 0.3,
        v = (e - c) / 0.3;
      return Math.abs(u) < Math.abs(v) ? u : v;
    } // on rock: a step, or an edge behind him, is not a slope
    if (s.kind !== 'span') return 0;
    const a = R.world.surfY(s, b.pos.x - dx * 0.2, b.pos.z - dz * 0.2),
      c = R.world.surfY(s, b.pos.x + dx * 0.3, b.pos.z + dz * 0.3);
    return a == null || c == null ? 0 : (c - a) / 0.5;
  }
  return (
    (R.world.terrainY(b.pos.x + dx * 0.5, b.pos.z + dz * 0.5) -
      R.world.terrainY(b.pos.x - dx * 0.3, b.pos.z - dz * 0.3)) /
    0.8
  );
}
// up is slower, down is a little faster, steep down is taken with care
function slopePace(K, g, vt, walk) {
  if (g > 0) return vt <= walk * 1.2 ? vt * Math.max(K.steepWalkMin, 1 - K.steepWalk * g) : vt; // running uphill: the push itself runs out (drive)
  const steep = Math.max(0, -g - K.careful);
  return vt * Math.max(0.4, Math.min(K.downMax, 1 - 0.3 * g) - 1.2 * steep);
}

// Running, walking, stopping and turning: the velocity toward what the stick asks, with no more push in any direction
// than legs have. The push ahead falls with speed, braking and turning share one grip, a turn right back is a planted foot.
function drive(R, dt, w, sp) {
  const b = R.body,
    T = R.T,
    K = T.ground,
    gf = R.gf,
    grip = Math.min(1, Math.sqrt(gf)),
    g = b.grade,
    sin = g / Math.sqrt(1 + g * g),
    pull = G0 * gf * sin; // pull: what the slope takes (+ uphill), m/s²
  const soft =
    (b.absorb ? 1 - T.land.soft * Math.min(1, (b.squat || 0) / T.land.depthMax) : 1) * (b.prep ? T.jump.dipAcc : 1);
  let vt = slopePace(K, g, paceOf(T, w), T.pace.walk);
  if (T.ground.flowRun && w.run) vt += K.flowRun * Math.min(R.flow.chain, K.flowRunMax);
  if (b.state === 'crawl') vt = Math.min(vt, T.move.crawl);
  else if (b.state === 'line') vt = Math.min(vt, w.run ? K.balanceRun : K.balanceWalk);
  const tilt = pull > 0 ? pull : pull * 0.6,
    plantA = Math.max(K.brakeMin, K.plantBrake * grip + tilt),
    brake = Math.max(K.brakeMin, K.brake * grip + tilt),
    ease = Math.max(K.brakeMin, K.ease * grip + tilt); // braking: the slope helps on the way up and hinders on the way down

  if (b.stick) {
    const K = b.stick;
    K.t += dt;
    const s = Math.max(0, sp - K.a * dt);
    b.vel.x = K.dx * s;
    b.vel.z = K.dz * s;
    if (s < 0.05 && (K.t > T.land.stickHold || w.mag < 0.05)) b.stick = null;
    return;
  }
  if (b.plant) {
    const P = b.plant;
    P.t += dt;
    if (w.mag < 0.05 || (w.v.x * P.dx + w.v.z * P.dz) / w.mag > 0.2)
      b.plant = null; // changed their mind
    else if (sp > 0.25) {
      sink(b, K.plantSink, dt);
      const s = Math.max(0, sp - plantA * dt);
      b.vel.x = P.dx * s;
      b.vel.z = P.dz * s;
      return;
    } else if ((P.hold += dt) < K.plantHold) {
      b.vel.x = b.vel.z = 0;
      return;
    } else b.plant = null;
  }
  if (sp > 1.8 && vt > 0 && b.state === 'ground' && !b.wall && !b.prep) {
    if ((b.seen = !b.seen)) b.heed = heed(R, w, sp);
    const most = b.heed ?? 99;
    if (most < sp) {
      sink(b, K.brakeSink, dt);
      const k = Math.max(most, sp - 2 * K.brake * grip * dt) / sp;
      b.vel.x *= k;
      b.vel.z *= k;
      return;
    }
  }
  if (vt <= 0) {
    if (sp > 2.5) sink(b, K.brakeSink, dt);
    const s = Math.max(0, sp - brake * dt),
      k = sp > 1e-6 ? s / sp : 0;
    b.vel.x *= k;
    b.vel.z *= k;
    return;
  }
  const l = hypot(w.v.x, w.v.z) || 1,
    dx = w.v.x / l,
    dz = w.v.z / l;
  const cliff = clamp((g - K.steepest) / 0.4, 0, 1),
    full =
      (K.acc * grip * soft * Math.max(0, 1 - sp / K.top) - (pull > 0 ? pull * K.up : pull * K.down)) * (1 - cliff) -
      cliff * (8 + 24 * clamp((g - K.steepest - 0.4) / 0.4, 0, 1)); // the push there is
  if (sp < K.pivot) {
    // slow: the feet can go anywhere. Setting off backward starts with a turn
    const face = Math.max(K.faceMin, dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw)),
      ex = dx * vt - b.vel.x,
      ez = dz * vt - b.vel.z,
      e = hypot(ex, ez),
      push = ex * dx + ez * dz >= 0;
    const a = push ? full * face : brake * soft;
    if (a <= 0) {
      b.vel.x *= 0.9;
      b.vel.z *= 0.9;
      return;
    }
    const k = e > a * dt ? (a * dt) / e : 1;
    b.vel.x += ex * k;
    b.vel.z += ez * k;
    return;
  }
  const hx = b.vel.x / sp,
    hz = b.vel.z / sp,
    c = hx * dx + hz * dz,
    s = hz * dx - hx * dz,
    off = Math.atan2(Math.abs(s), c); // s > 0: toward larger yaw
  if (c < K.plantCos && sp > K.plantFrom && b.state === 'ground') {
    b.plant = { t: 0, foot: Math.sin(b.ph) > 0 ? 'l' : 'r', dx: hx, dz: hz, v0: sp, hold: 0 };
    R.emit('plant', { foot: b.plant.foot, speed: sp, dir: { x: dx, z: dz }, surface: surfaceOf(b.surf) });
    return;
  }
  const want =
      off <= K.cutFree
        ? vt
        : vt * Math.max(0, Math.cos(((off - K.cutFree) * (Math.PI / 2)) / (Math.PI / 2 - K.cutFree))),
    du = want - sp,
    side = K.lateral * grip * Math.max(0.5, soft);
  let au = du > 0 ? Math.min(du / dt, full) : Math.max(du / dt, -(off > K.cutFree ? brake : ease)),
    al = clamp((sp * Math.sin(off) * Math.sign(s)) / dt, -side, side);
  if (off > Math.PI / 2) al = side * Math.sign(s || 1);
  if (au < 0) {
    const e = hypot(au / brake, al / side);
    if (e > 1) {
      au /= e;
      al /= e;
    }
  }
  let v = Math.max(0, sp + au * dt),
    q = (al * dt) / Math.max(0.5, sp);
  if (Math.abs(q) > off) q = off * Math.sign(q);
  const cq = Math.cos(q),
    sq = Math.sin(q); // turn the heading by q toward larger yaw
  b.vel.x = (hx * cq + hz * sq) * v;
  b.vel.z = (hz * cq - hx * sq) * v;
}
// He sees what he runs at: a trunk or a rock too high to go over, straight before him. He does not run into it, he brakes and comes to it at a walk,
// the hands first. (Past the side of it he just goes on; with Jump he goes up it.) → the most he may have now, m/s
function heed(R, w, sp) {
  const b = R.body,
    W = R.world,
    hx = b.vel.x / sp,
    hz = b.vel.z / sp,
    slow = 1.6 * R.T.ground.brake,
    l = hypot(w.v.x, w.v.z) || 1;
  if ((w.v.x * hx + w.v.z * hz) / l < 0.85) return 99;
  for (let k = 0.28; k < (sp * sp) / (2 * slow) + 0.3; k += 0.1) {
    const x = b.pos.x + hx * k,
      z = b.pos.z + hz * k;
    let nx = 0,
      nz = 0,
      in_ = false;
    let t = null;
    for (const q of W.trunks)
      if (Math.abs(q.x - x) < 1.2 && Math.abs(q.z - z) < 1.2) {
        t = W.nearTrunk(AT.set(x, b.pos.y, z), 0.2);
        break;
      }
    if (t) {
      in_ = true;
      nx = Math.cos(t.ang);
      nz = Math.sin(t.ang);
    }
    if (!in_)
      for (const c of W.obs) {
        if (
          c === b.surf?.c ||
          isBranch(c) ||
          c.low ||
          c.topMax < b.pos.y + (c.kind === 'boulder' ? 1.6 : R.T.move.vaultMax)
        )
          continue;
        const dx = x - c.cx,
          dz = z - c.cz,
          r = c.far + 0.2;
        if (dx * dx + dz * dz > r * r) continue;
        const n = c.near(x, z, NEAR);
        if (n.d > (c.vary ? n.r : c.R) + 0.2) continue;
        in_ = true;
        nx = n.nx;
        nz = n.nz;
        break;
      }
    if (in_) return -(nx * hx + nz * hz) > 0.8 ? Math.sqrt(1 + 2 * slow * Math.max(0, k - 0.3)) : 99;
  }
  return 99;
}
function sink(b, to, dt) {
  if ((b.squat || 0) < to) b.squat = Math.min(to, (b.squat || 0) + 3 * dt);
} // the hips go down into a brake (recover() lets them up again)
// A bank too steep to stand on. Up it: on hands and knees, as long as they hold. Otherwise he sits down and slides, as fast as the slope
// and the leaves allow. b.scramble, b.slip say which; → true while one of them has the body
const GRAD = { x: 0.5, z: 0.5 },
  gradient = (W, p, e = 0.35) => {
    GRAD.x = (W.terrainY(p.x + e, p.z) - W.terrainY(p.x - e, p.z)) / (2 * e);
    GRAD.z = (W.terrainY(p.x, p.z + e) - W.terrainY(p.x, p.z - e)) / (2 * e);
    return GRAD;
  };
function bank(R, dt, w) {
  const b = R.body,
    K = R.T.ground,
    on = b.slip || b.scramble;
  if (b.surf || b.prep) {
    b.slip = b.scramble = false;
    return false;
  }
  const { x: gx, z: gz } = gradient(R.world, b.pos),
    S0 = hypot(gx, gz),
    ux = gx / (S0 || 1),
    uz = gz / (S0 || 1),
    climbs = w.mag > 0.2 && (w.v.x * ux + w.v.z * uz) / w.mag > (b.scramble ? 0.2 : 0.35);
  const S =
    climbs || (S0 < 0.6 && !on)
      ? S0
      : Math.min(
          S0,
          (Math.max(
            0,
            R.world.terrainY(b.pos.x, b.pos.z) - R.world.terrainY(b.pos.x - ux * 0.45, b.pos.z - uz * 0.45),
          ) /
            0.45) *
            1.15,
        ); // at the foot of a wall one can stand
  b.steep = !(b.steep >= 0) ? S : b.steep + (S - b.steep) * Math.min(1, 14 * dt);
  if (on ? b.steep < K.bankOut : b.steep < K.bankIn) {
    if (b.scramble) b.state = 'ground';
    b.slip = b.scramble = false;
    return false;
  }
  const up = climbs && b.steep < K.bankMax && (!b.slip || hsp(b.vel) < 2);
  b.autoCrouch = true;
  b.plant = b.absorb = null;
  b.squat = 0;
  if (up) {
    b.scramble = true;
    b.slip = false;
    b.state = 'crawl';
    const l = hypot(w.v.x, w.v.z) || 1,
      v = K.scramble * Math.min(1, w.mag * 1.5),
      ex = (w.v.x / l) * v - b.vel.x,
      ez = (w.v.z / l) * v - b.vel.z,
      n = hypot(ex, ez),
      k = n > 16 * dt ? (16 * dt) / n : 1;
    b.vel.x += ex * k;
    b.vel.z += ez * k;
  } else {
    b.slip = true;
    b.scramble = false;
    b.state = 'slide';
    b.fall = Math.atan2(-ux, -uz);
    const down = G0 * R.gf * Math.max(0.15, (S - K.bankGrip) / (1 + S * S)),
      side = Math.exp(-2.5 * dt),
      v = -(b.vel.x * ux + b.vel.z * uz),
      sx = b.vel.x + ux * v,
      sz = b.vel.z + uz * v,
      n = Math.min(K.bankTop, v + down * dt * (v < 0 ? 2 : 1)); // v: along the fall line
    b.vel.x = sx * side - ux * n;
    b.vel.z = sz * side - uz * n;
    if (R.rand() < dt * 14 && n > 1.2) R.emit('slide', { on: 'go', speed: n });
  }
  return true;
}
// Down a playground slide (js/treehouse/ways.js): gravity along it less a little friction, straight down it, kept between its sides
const RIDE = { mu: 0.24, max: 7.5, push: 0.9 }; // friction of a polished chute; m/s at most; m/s of the push off at the top
function ride(R, dt, w, sp) {
  const b = R.body,
    s = b.surf,
    [t, side] = rampAt(s, b.pos.x, b.pos.z),
    u = clamp((t - 0.1) / 0.83, 0, 1),
    g = ((s.y1 - s.y0) * (6 * u * (1 - u))) / 0.83 / s.l, // rise per metre here (the slope of slideShape)
    n = Math.sqrt(1 + g * g),
    a = (G0 * R.gf * (g - RIDE.mu)) / n;
  let v = Math.max(RIDE.push, b.vel.x * s.dx + b.vel.z * s.dz);
  v = Math.min(RIDE.max, Math.max(0, v + a * dt));
  b.vel.x = s.dx * v;
  b.vel.z = s.dz * v;
  const room = s.w / 2 - 0.14;
  if (Math.abs(side) > room) {
    const k = (Math.sign(side) * room - side) * (t >= 0 && t <= 1 ? 1 : 0),
      c = Math.cos(s.yaw),
      sn = Math.sin(s.yaw);
    b.pos.x += k * c;
    b.pos.z -= k * sn;
  } // the sides of the chute keep him in
  b.grade = -g;
  b.state = 'slide';
  b.yaw = Math.atan2(s.dx, s.dz);
  if (slideShape(t) > 0.02 && R.rand() < dt * 10 && v > 1.8) R.emit('slide', { on: 'go', speed: v });
}
function slide(R, dt, w, sp) {
  // on the hip: friction and the slope, hardly any steering
  const b = R.body,
    K = R.T.ground,
    g = b.grade,
    s = Math.max(0, sp - Math.max(0.4, K.slideBleed + (G0 * R.gf * g) / Math.sqrt(1 + g * g)) * dt);
  if (sp > 0.01) {
    let hx = b.vel.x / sp,
      hz = b.vel.z / sp;
    if (w.mag > 0.3) {
      const k = Math.min(1, K.slideTurn * dt),
        x = hx + (w.v.x / w.mag - hx) * k,
        z = hz + (w.v.z / w.mag - hz) * k,
        l = hypot(x, z) || 1;
      hx = x / l;
      hz = z / l;
    }
    b.vel.x = hx * s;
    b.vel.z = hz * s;
  }
  if (R.rand() < dt * 14 && sp > 1.8) R.emit('slide', { on: 'go', speed: sp });
  if (s < K.slideEnd) b.state = 'crawl';
}
function balance(R, dt, w) {
  // along the log only; pushing sideways steps off. → true when the body left it
  const b = R.body,
    K = R.T.ground,
    c = b.surf.c,
    ax = c.dx,
    az = c.dz,
    along = w.v.x * ax + w.v.z * az,
    lat = w.v.x * -az + w.v.z * ax;
  const cur = b.vel.x * ax + b.vel.z * az,
    want = along * (w.run ? K.balanceRun : K.balanceWalk),
    nv = cur + clamp(want - cur, -K.balanceAcc * dt, K.balanceAcc * dt);
  b.vel.x = ax * nv;
  b.vel.z = az * nv;
  const side =
    (c.aside ? c.aside(b.pos.x, b.pos.z) : (b.pos.x - c.cx) * -az + (b.pos.z - c.cz) * ax) *
    Math.min(1, K.balancePull * dt);
  b.pos.x -= -az * side;
  b.pos.z -= ax * side; // back over the middle, never back along it
  b.offT = Math.abs(lat) > 0.75 && Math.abs(along) < 0.4 ? (b.offT || 0) + dt : 0;
  if (b.offT > K.balanceOffT) {
    b.offT = 0;
    b.vel.set(-az * Math.sign(lat) * K.balanceOffV, K.balanceOffUp, ax * Math.sign(lat) * K.balanceOffV);
    R.toAir();
    return true;
  }
  return false;
}
const NEAR = {};

// what the pushes of this step look like from outside: lean and bank
function felt(b, K, dt) {
  const vx0 = WAS.vx,
    vz0 = WAS.vz,
    sp0 = WAS.sp;
  const ax = clamp((b.vel.x - vx0) / dt, -12, 12),
    az = clamp((b.vel.z - vz0) / dt, -12, 12),
    sp = hsp(b.vel),
    r = Math.min(1, K.leanRate * dt);
  let hx, hz;
  if (sp > 0.05) {
    hx = b.vel.x / sp;
    hz = b.vel.z / sp;
  } else if (sp0 > 0.05) {
    hx = vx0 / sp0;
    hz = vz0 / sp0;
  } else {
    hx = Math.sin(b.yaw);
    hz = Math.cos(b.yaw);
  }
  b.fwdA = (b.fwdA || 0) + (ax * hx + az * hz - (b.fwdA || 0)) * r;
  b.latA = (b.latA || 0) + (ax * hz - az * hx - (b.latA || 0)) * r;
  const facing = hx * Math.sin(b.yaw) + hz * Math.cos(b.yaw); // braking while already turned round leans the other way
  b.lean = clamp(
    (0.02 * Math.min(sp, 6) +
      K.leanAcc * Math.atan(b.fwdA / G0) +
      K.leanGrade * Math.atan(b.grade || 0) * Math.min(1, sp)) *
      facing,
    -K.leanMax,
    K.leanMax,
  );
  b.bank = clamp(-K.bankGain * Math.atan(b.latA / G0) * Math.sign(facing || 1), -K.bankMax, K.bankMax);
}
// the body turns to where it goes; standing or turning back, to where it wants to go; in first person the view turns it
function face(R, dt, w, sp) {
  const b = R.body,
    K = R.T.ground;
  if (w.look != null) return;
  let want;
  const back = b.plant && sp < 3;
  if (b.slip) want = b.fall;
  else if (back || (sp < 0.6 && w.mag > 0.05)) want = Math.atan2(w.v.x, w.v.z);
  else if (sp > 0.15) {
    want = Math.atan2(b.vel.x, b.vel.z);
    if (w.mag > 0.05 && !b.plant) want += clamp(angle(Math.atan2(w.v.x, w.v.z) - want), -K.lead, K.lead);
  } // the trunk leads into a turn
  else return;
  b.yaw += clamp(angle(want - b.yaw) * Math.min(1, K.turn * dt), -K.turnMax * dt, K.turnMax * dt);
}
// the knees after a landing: quickly down, slowly up
export function recover(R, dt) {
  const b = R.body,
    A = b.absorb,
    L = R.T.land;
  if (!A) {
    if (!b.prep && b.squat) b.squat = Math.max(0, b.squat - 1.35 * dt);
    return;
  }
  A.t += dt;
  const u = A.t / A.T;
  if (u >= 1) {
    b.absorb = null;
    b.squat = 0;
    return;
  }
  b.squat =
    A.depth *
    (u < L.down
      ? Math.sin(((u / L.down) * Math.PI) / 2)
      : 0.5 + 0.5 * Math.cos(((u - L.down) / (1 - L.down)) * Math.PI));
}

// ---------------------------------------------------------------- leaving the ground
function wishOr(w, yaw) {
  return w.mag > 0.2 ? DIR.copy(w.v).normalize() : DIR.set(Math.sin(yaw), 0, Math.cos(yaw));
}
// Jump is pressed: the move that fits what is in front, or bend the knees
export function jump(R, w) {
  const b = R.body,
    T = R.T,
    M = T.move,
    J = T.jump,
    sp = hsp(b.vel),
    dir = wishOr(w, b.yaw),
    square = squareTo(b, dir, sp);
  if (!square && w.mag > 0.2 && w.look == null && meant(R, dir)) {
    b.turnFor = { t: 0, what: 'jump', yaw: Math.atan2(dir.x, dir.z) };
    return;
  } // over or up what is behind him: he stops and turns first
  if (sp > 1.2 && (tryDiveKong(R, dir) || tryVault(R, dir, 0.6 + 0.2 * sp, true))) return;
  b.ticWant = sp > 3 && w.mag > 0.3 && glances(R, dir, sp);
  if (!b.ticWant && square && (sp > T.acts.wallFrom ? upWall(R, dir, sp) : tryMantle(R, dir, 0.9, M.mantleMax))) return;
  if (CRAWLY.has(b.state) && R.world.real && R.world.overlapsAt(b.pos, M.bodyH - 0.1)) return; // under boards or a limb there is no room to jump
  const run = clamp(sp / J.runAt, 0, 1),
    dipT = J.dipStand + (J.dipRun - J.dipStand) * run;
  b.stick = null;
  b.prep = { t: 0, T: dipT, short: !!w.jumpEnd, from: b.squat || 0 };
  b.absorb = null;
  b.plant = null;
  if (dipT <= 0) return leap(R, w);
  if (sp > 2) {
    const ph = b.ph / (2 * Math.PI),
      to = ph - LEAVE,
      n = Math.ceil((to - 0.12) * 2) / 2;
    b.prep.dph = (2 * Math.PI * Math.max(0, n + LEAVE - ph)) / dipT;
  } // which foot: the one that is down, or the next one, which hurries
}
// b.turnFor { t, what: 'jump' | 'action', yaw }: asked for something behind him. The stick stays there, he brakes, turns and goes; when he faces it, it happens
function turned(R, dt, w) {
  const b = R.body,
    F = b.turnFor,
    M = R.T.move;
  if (
    (F.t += dt) > 1.3 ||
    w.mag < 0.3 ||
    w.jump ||
    w.action ||
    Math.abs(angle(Math.atan2(w.v.x, w.v.z) - F.yaw)) > 0.7
  ) {
    b.turnFor = null;
    return false;
  }
  const dir = wishOr(w, b.yaw),
    sp = hsp(b.vel);
  if (b.plant || !squareTo(b, dir, sp)) return false;
  const done =
    F.what === 'action'
      ? tryGrabOrClimb(R, w, M.reach, true)
      : (sp > 1.2 && tryVault(R, dir, 0.6 + 0.2 * sp, true)) ||
        (sp > R.T.acts.wallFrom ? upWall(R, dir, sp) : tryMantle(R, dir, 0.9, M.mantleMax));
  if (done) b.turnFor = null;
  return done;
}
// Is he about to run past the side of a trunk or a high rock, near enough to put a foot on it? Then the jump goes by way of it (a tic-tac).
// Square onto it is not that: there he stops, or climbs
function glances(R, dir, sp) {
  const b = R.body,
    W = R.world,
    C = R.T.acts,
    far = C.ticLook + C.ticLookV * sp,
    glancing = (nx, nz, most = 0.88) => {
      const c = -(dir.x * nx + dir.z * nz);
      return c > 0.12 && c < most;
    };
  if (W.nearTrunk(b.pos, 0.45)) return false;
  for (let k = 0.5; k < far; k += 0.12) {
    AT.copy(b.pos).addScaledVector(dir, k);
    const t = W.nearTrunk(AT, 0.42);
    if (t) return glancing(Math.cos(t.ang), Math.sin(t.ang));
    for (const c of R.world.obs) {
      if (c.kind === 'branch' || c.low || c === b.surf?.c) continue;
      const dx = AT.x - c.cx,
        dz = AT.z - c.cz,
        r = c.far + 0.5;
      if (dx * dx + dz * dz > r * r) continue;
      const n = c.near(AT.x, AT.z, NEAR);
      if (n.d > (c.vary ? n.r : c.R) + 0.36) continue;
      const s = c.span(Math.max(0, n.d - 0.36), n);
      if (s && s[1] > b.pos.y + 1.25 && s[0] < b.pos.y + 0.6) return glancing(n.nx, n.nz, 0.7);
    }
  }
  return false;
}
// Running at something too high to jump onto: he keeps running until he is a step before it, then a foot goes on it and the hands to its edge. → true: taken care of
function upWall(R, dir, sp) {
  const b = R.body,
    C = R.T.acts,
    look = C.wallLook + C.wallLookV * sp,
    far = look + 0.34 * sp;
  let L = null,
    off = 0;
  for (; off <= far && !L; off += 0.4) {
    AT.copy(b.pos).addScaledVector(dir, off);
    L = R.world.findLedge(AT, dir, 0.9, C.wallMax, 0.64);
  }
  if (!L) {
    b.wall = null;
    return false;
  }
  const d = (L.q.x - b.pos.x) * dir.x + (L.q.z - b.pos.z) * dir.z - 0.3;
  for (let k = 0.3; k < d - 0.2; k += 0.3) {
    AT.copy(b.pos).addScaledVector(dir, k);
    if (R.world.support(AT.x, AT.z, b.pos.y + 0.3, b.pos.y + 0.3, SUP).y < b.pos.y - 0.6) {
      b.wall = null;
      return false;
    }
  } // a gap before the wall: no running up it, he jumps (and may catch its top: a cat leap)
  const k = L.surf?.c,
    rock = k?.kind === 'boulder' && hypot(k.cx - b.pos.x, k.cz - b.pos.z) - k.R > 0.4 + 0.05 * sp;
  if (d > look + 0.3 || rock) {
    b.wall = { t: 0, d };
    return true;
  }
  b.wall = null;
  return tryMantle(R, dir, 0.9, C.wallMax, L);
}
function dip(R, dt, w) {
  const b = R.body,
    P = b.prep;
  P.t += dt;
  if (w.jumpEnd) P.short = true;
  const u = Math.min(1, P.t / P.T);
  b.squat = P.from * (1 - u) + R.T.jump.dipDepth * Math.sin(Math.PI * Math.min(1, u * 0.8));
  if (P.t >= P.T) leap(R, w);
}
// The feet leave. Upward speed by run-up, less for a tap; off the spot the legs also throw the body ahead.
function leap(R, w) {
  const b = R.body,
    { move: M, jump: J } = R.T,
    sp = hsp(b.vel),
    run = clamp(sp / J.runAt, 0, 1),
    short = !!b.prep?.short;
  b.prep = null;
  b.absorb = null;
  b.plant = null;
  const vy = M.jumpV + (M.jumpRunV - M.jumpV) * run;
  b.vel.y = vy * (short ? J.tap : 1);
  b.vel.x *= 1 - (1 - J.keep) * run;
  b.vel.z *= 1 - (1 - J.keep) * run;
  if (w.mag > 0.2) {
    const d = wishOr(w, b.yaw),
      cur = b.vel.x * d.x + b.vel.z * d.z,
      out = J.standOut * w.mag * (short ? 0.6 : 1) * Math.min(1, M.jumpV / 2.97);
    if (cur < out && cur > sp * 0.5) {
      b.vel.x += d.x * (out - cur);
      b.vel.z += d.z * (out - cur);
    }
  }
  const ph = b.ph / (2 * Math.PI),
    at = ph - Math.floor(ph),
    both = sp < J.bothFrom;
  b.takeoff = both ? null : at > 0.8 || at < 0.32 ? 'l' : 'r'; // the foot that is down, or about to be; off the spot both
  if (J.aim && w.mag > 0.2) aim(R, both);
  b.both = both && hsp(b.vel) > 1;
  R.toAir();
  b.tic = b.ticWant ? { t: 0 } : null;
  b.ticWant = false;
  b.push = b.kickAt = b.spin = null;
  b.jumpFrom = b.pos.y;
  b.fromJump = true;
  b.coyote = 0;
  b.squat = 0;
  b.stick = null;
  b.cut = short ? 0 : vy * (1 - J.tap);
  R.emit('jump', { vy: b.vel.y, speed: hsp(b.vel), run: run > 0.6, short, both });
  R.out.stat('jumps');
}

// Who jumps at a rock, a stump or a log means its middle: he puts as much into it as it takes, as far as his legs go. Only the push-off is fitted;
// in the air he goes where he threw himself
const AIM = {};
function aim(R, both) {
  const b = R.body,
    K = R.T.jump.aim,
    g = G0 * R.gf,
    v = hsp(b.vel),
    hx = b.vel.x / (v || 1),
    hz = b.vel.z / (v || 1);
  let best = null;
  if (v < 0.5) return;
  for (const c of R.world.obs) {
    if (!c.small || c.kind === 'branch' || c === b.surf?.c) continue;
    const dx0 = c.cx - b.pos.x,
      dz0 = c.cz - b.pos.z,
      r = c.far + 6;
    if (dx0 * dx0 + dz0 * dz0 > r * r) continue;
    let tx = c.cx,
      tz = c.cz;
    if (c.kind === 'log') {
      const s = c.dx * hz - c.dz * hx;
      if (Math.abs(s) < 0.4) continue;
      const k = (dx0 * hz - dz0 * hx) / s;
      if (Math.abs(k) > c.L / 2 - 0.2) continue;
      tx = c.cx - c.dx * k;
      tz = c.cz - c.dz * k;
    } // a log: where he would cross it
    const n = c.near(tx, tz, AIM),
      top = c.kind === 'log' ? n.y0 + c.R : c.topMax,
      up = top - b.pos.y,
      h = up > 0 ? Math.max(Math.min(up, 0.05), up - R.T.air.tuck * 0.8) : up,
      q = b.vel.y * b.vel.y - 2 * g * h;
    if (q <= 0.3) continue;
    const dx = tx - b.pos.x,
      dz = tz - b.pos.z,
      d = hypot(dx, dz),
      t = (b.vel.y + Math.sqrt(q)) / g,
      before = clamp((c.kind === 'stump' ? c.R : c.R * 0.75) - 0.12, 0.04, K.before) * (both ? 1 : 0.5),
      need = (d - before) / t,
      off = Math.abs(angle(Math.atan2(dx, dz) - Math.atan2(hx, hz)));
    if (off > K.cone || need < (both ? 0.9 : v * K.less) || need > (both ? K.both : v * K.more)) continue;
    const cost = off * 2 + Math.abs(need - v) / v;
    if (!best || cost < best.cost) best = { cost, before, x: (dx / d) * need, z: (dz / d) * need };
  }
  if (best) {
    b.vel.x = best.x;
    b.vel.z = best.z;
    b.aimed = best.before;
  } else b.aimed = 0;
}
// ---------------------------------------------------------------- in the air
export function stepAir(R, dt, w, g) {
  const b = R.body,
    W = R.world,
    { move: M, air: A, jump: J } = R.T;
  b.settled = false;
  b.lift = 0;
  b.turnFor = null;
  b.against = 0;
  if (b.wallRun && stepWallRun(R, dt, w, g)) return; // steps along a wall (js/move/traverse.js)
  if (b.cut && b.airT <= J.tapWin && w.jumpEnd && b.vel.y > b.cut) {
    b.vel.y -= b.cut;
    b.cut = 0;
  } // the button let go while the toes still push: a small jump
  if (b.kickAt && (b.kickAt.t += dt) > 0.3) b.kickAt = null;
  if (b.push) {
    const P = b.push,
      v = Math.min(1, (P.t += dt) / P.T),
      e = v * v * (3 - 2 * v);
    b.vel.set(P.x0 + (P.x1 - P.x0) * e, P.y0 + (P.y1 - P.y0) * e, P.z0 + (P.z1 - P.z0) * e);
    if (v >= 1) b.push = null;
  } else b.vel.y -= g * dt; // a foot is on the trunk and pushes
  if (b.spin != null) {
    const d = angle(b.spin - b.yaw),
      q = R.T.acts.spin * dt;
    if (Math.abs(d) <= q) {
      b.yaw = b.spin;
      b.spin = null;
    } else b.yaw += Math.sign(d || 1) * q;
  }
  if (b.tic && ((b.tic.t += dt) > 0.7 || (b.tic.t > 0.09 && b.vel.y > -1.5 && tryKick(R, 0.34)))) b.tic = null;
  if (b.airT > 0.12 && catLeap(R, w)) return; // at the face of a wall with its top in reach of the hands: they catch it
  const k = Math.exp(-A.bankEase * dt);
  b.bank = (b.bank || 0) * k;
  b.lean = (b.lean || 0) * k;
  b.fwdA = b.latA = 0;
  b.squat = 0;
  if (w.mag > 0.05) {
    // a body in the air goes where it was thrown: only a nudge
    const cur = Math.max(hsp(b.vel), Math.min(paceOf(R.T, w), M.run) * Math.min(1, A.nudge / 4)),
      l = hypot(w.v.x, w.v.z) || 1,
      ex = (w.v.x / l) * cur - b.vel.x,
      ez = (w.v.z / l) * cur - b.vel.z,
      e = hypot(ex, ez),
      n = e > A.nudge * dt ? (A.nudge * dt) / e : 1;
    b.vel.x += ex * n;
    b.vel.z += ez * n;
    if (w.look == null && b.spin == null && !b.kickAt)
      b.yaw += clamp(angle(Math.atan2(w.v.x, w.v.z) - b.yaw), -A.yaw * dt, A.yaw * dt);
  } else if (b.fromJump && A.stop) {
    const s = Math.exp(-A.stop * dt);
    b.vel.x *= s;
    b.vel.z *= s;
  }
  if (A.magnet && R.pred?.magnet && b.vel.y < 0) {
    const m = R.pred.magnet,
      q = Math.min(1, A.magnet * dt);
    const v0 = Math.max(hsp(b.vel), M.maxSp);
    b.vel.x += m.x * q;
    b.vel.z += m.z * q;
    const v1 = hsp(b.vel);
    if (v1 > v0) {
      b.vel.x *= v0 / v1;
      b.vel.z *= v0 / v1;
    }
  }
  const prevY = b.pos.y,
    tuck = b.fromJump ? A.tuck : 0.1;
  bankAhead(W, b, R.T.ground, b.pos.y); // no flying into a wall of earth
  b.pos.addScaledVector(b.vel, dt);
  W.pushOutTrunks(b.pos, b.vel);
  W.keepOnTile(b.pos, b.vel);
  bump(W, b, dt, M.bodyH, null, b.pos.y + tuck);
  b.airT += dt;
  if (b.pos.y > b.peakY) b.peakY = b.pos.y;
  R.out.statMax('maxAir', b.airT);
  b.coyote = Math.max(0, (b.coyote || 0) - dt);
  b.jumpBuf = Math.max(0, (b.jumpBuf || 0) - dt);
  b.grabT = Math.max(0, (b.grabT || 0) - dt);
  if (w.jump) {
    if (b.coyote > 0) {
      b.vel.y = 0;
      b.prep = null;
      return leap(R, w);
    }
    if ((b.vel.y < -1 && R.pred && R.pred.t < 0.14) || !tryKick(R)) {
      b.jumpBuf = M.jumpBuf;
      b.bufShort = false;
    }
  }
  if (w.jumpEnd && b.jumpBuf > 0) b.bufShort = true;
  const sp = hsp(b.vel);
  if (
    A.ledge &&
    b.vel.y < A.ledgeVy &&
    (w.mag > 0.3 || sp > A.ledgeSp) &&
    tryMantle(R, w.mag > 0.3 ? wishOr(w, b.yaw) : DIR.set(b.vel.x, 0, b.vel.z).normalize(), tuck, M.airMantleMax)
  )
    return;
  if (w.action) b.grabT = M.grabBuf; // asked for a moment too early: the hands keep trying
  if (b.grabT > 0 && tryGrabOrClimb(R, w, A.reach, !w.action)) {
    b.grabT = 0;
    return;
  }
  const sup = W.support(b.pos.x, b.pos.z, Math.max(prevY, b.pos.y) + tuck, undefined, SUP);
  if (b.pos.y > sup.y) return;
  if (b.vel.y <= 0) return land(R, sup, w);
  const ty = W.terrainY(b.pos.x, b.pos.z);
  if (b.pos.y < ty) {
    if (b.airT < 0.12) b.pos.y = ty;
    else land(R, sup, w);
  } // jumped into the hillside: along it while the feet push, else that is the landing
}
// Coming down. The drop decides: nothing, a deep bend, a roll, or a stumble.
function land(R, sup, w) {
  const b = R.body,
    { move: M, land: L } = R.T,
    vy = Math.max(0, -b.vel.y),
    drop = (vy * vy) / (2 * G0),
    sp = hsp(b.vel),
    airT = b.airT,
    surf = sup.surf;
  const tell = (how) => R.emit('land', { how, drop, vy, speed: sp, surface: surfaceOf(surf), airT });
  b.push = b.kickAt = b.spin = b.tic = b.wallRun = null;
  b.lift = clamp(b.pos.y - sup.y, surf ? -0.6 : -0.05, 0);
  b.floorY = sup.y;
  b.settled = true;
  b.surf = surf;
  if (surf?.compId) R.out.use(surf.compId); // feet pulled up over an edge: the body follows
  b.pos.y = sup.y + b.lift;
  b.cut = 0;
  b.prep = null;
  b.plant = null;
  b.grabT = 0;
  R.lastLanding = { drop, vy, gf: R.gf, onNet: !!surf?.net, fall: b.peakY - sup.y };
  R.out.statMax('hardestLanding', drop);
  R.out.stat('airTime', airT);
  if (surf?.net && vy > L.netFrom) {
    b.vel.y = vy * L.netBounce;
    b.peakY = b.pos.y;
    b.airT = 0;
    tell('net');
    return;
  }
  if (!surf) {
    // onto a bank too steep to stand on: no landing, he goes on down it
    const { x: gx, z: gz } = gradient(R.world, b.pos),
      S = hypot(gx, gz);
    if (S > R.T.ground.bankIn) {
      const n = 1 + S * S,
        out = (b.vel.x * gx + b.vel.z * gz - b.vel.y) / n;
      b.vel.x -= gx * out * 0.8;
      b.vel.z -= gz * out * 0.8;
      b.vel.y = 0;
      b.steep = S;
      b.slip = true;
      b.fall = Math.atan2(-gx, -gz);
      b.scramble = false;
      b.autoCrouch = true;
      b.absorb = null;
      b.squat = 0;
      b.state = 'slide';
      b.lift = 0;
      b.pos.y = sup.y;
      b.fromJump = false;
      b.jumpBuf = 0;
      tell('feet');
      return;
    }
  }
  b.vel.y = 0;
  const timed = w.crouch || R.simT - (b.crouchAt ?? -9) < M.rollWin;
  if (drop >= M.rollMin && timed && drop <= L.rollMax && !(drop < L.rollNeed && noRoom(R, sp))) {
    const f = sp > 0.5 ? DIR.set(b.vel.x / sp, 0, b.vel.z / sp) : DIR.set(Math.sin(b.yaw), 0, Math.cos(b.yaw)),
      v = Math.max(sp * L.rollKeep, L.rollMinV);
    b.state = 'roll';
    b.lift = 0;
    b.pos.y = sup.y;
    b.absorb = null;
    b.act = { t: 0, T: L.rollT, vOut: f.clone().multiplyScalar(v), yaw: Math.atan2(f.x, f.z) };
    tell('roll');
    R.emit('roll', { speed: v, T: L.rollT });
    R.move('roll');
    return;
  }
  if (drop >= L.rollNeed) {
    b.state = 'stun';
    b.lift = 0;
    b.pos.y = sup.y;
    b.absorb = null;
    b.act = { t: 0, T: Math.min(L.stunMax, L.stunT + L.stunPer * (drop - L.rollNeed)), vOut: null };
    b.squat = L.depthMax;
    b.vel.multiplyScalar(L.stunKeep);
    R.flow.brk();
    R.out.stat('hardLandings');
    tell('hard');
    return;
  }
  tell('feet');
  if (b.fromJump && b.takeoff && sp > 1) {
    const first = b.takeoff === 'l' ? 0.5 : 0;
    b.ph = 2 * Math.PI * (Math.ceil(b.ph / (2 * Math.PI) - first - 1e-6) + first);
  } // it comes down on the other foot and runs on from there
  b.state = R.footState(surf);
  b.absorb = { t: 0, T: L.absorbT + L.absorbPer * drop, depth: Math.min(L.depthMax, L.depth + L.perDrop * drop) };
  const small = surf && (surf.kind === 'obs' || isBalanceSpan(surf)),
    keep = drop <= L.easy ? 1 : Math.max(L.keepMin, 1 - L.keepPer * (drop - L.easy));
  const meant = small && b.fromJump && airT > L.precisionAir,
    stay = sp > 0.5 && sp < L.stickV && (w.mag < 0.3 ? meant || b.both : meant && b.both && b.aimed);
  if (meant) R.move('precision');
  if (stay) {
    b.stick = { t: 0, a: (sp * sp) / (2 * (b.aimed || L.stickIn)), dx: b.vel.x / sp, dz: b.vel.z / sp };
    b.absorb.T = Math.max(b.absorb.T, L.stickT);
    b.absorb.depth = Math.max(b.absorb.depth, L.stickDepth);
  } // a jump that was meant for this spot sticks: the feet stay, the hips come over them
  b.both = false;
  if (!stay) {
    b.vel.x *= keep;
    b.vel.z *= keep;
  }
  b.fromJump = false;
  if (b.jumpBuf > 0) {
    b.jumpBuf = 0;
    jump(R, w);
    if (b.prep && b.bufShort) b.prep.short = true;
  }
}

// a roll needs a body's length of free ground: with a rock or a trunk right before him he lands on his feet
function noRoom(R, sp) {
  const b = R.body,
    W = R.world,
    hx = sp > 0.5 ? b.vel.x / sp : Math.sin(b.yaw),
    hz = sp > 0.5 ? b.vel.z / sp : Math.cos(b.yaw);
  DIR.set(hx, 0, hz);
  const L = R.T.land,
    way = Math.max(1.2, Math.max(sp * L.rollKeep, L.rollMinV) * L.rollT * 0.8 + 0.4),
    pr = W.probeObs(b.pos, DIR, way, b.surf?.c);
  if (pr && pr.up > 0.25 && pr.lo < 1) return true;
  for (let k = 0.4; k <= way; k += 0.35) if (W.trunkAt(AT.copy(b.pos).addScaledVector(DIR, k))) return true;
  return false;
}
// ---------------------------------------------------------------- where a jump comes down (as Rules.predict, for these profiles)
const PRED = { p: new THREE.Vector3(), t: 0, top: false, pre: false, magnet: null },
  MAG = { x: 0, z: 0 };
export function predict(R) {
  const b = R.body,
    { move: M, jump: J, air: A } = R.T,
    sp = hsp(b.vel);
  R.pred = null;
  if (b.state === 'air') {
    PP.copy(b.pos);
    PV.copy(b.vel);
  } else if ((b.state === 'ground' || b.state === 'balance') && sp > J.predictFrom) {
    const run = clamp(sp / J.runAt, 0, 1);
    PP.copy(b.pos);
    PV.copy(b.vel).multiplyScalar(1 - (1 - J.keep) * run);
    PV.y = M.jumpV + (M.jumpRunV - M.jumpV) * run;
  } else return;
  const g = G0 * R.gf,
    dt = 1 / 30;
  for (let i = 0; i < 90; i++) {
    const py = PP.y;
    PV.y -= g * dt;
    PP.addScaledVector(PV, dt);
    const sup = R.world.support(PP.x, PP.z, Math.max(py, PP.y) + A.tuck, undefined, PSUP);
    if (PP.y > sup.y || PV.y > 0) continue;
    const s = sup.surf;
    PRED.p.set(PP.x, sup.y, PP.z);
    PRED.t = (i + 1) * dt;
    PRED.top = !!(s && (s.kind === 'obs' || s.kind === 'floor' || s.kind === 'span'));
    PRED.pre = b.state !== 'air';
    PRED.magnet = null;
    if (b.state === 'air' && A.magnet > 0 && PRED.t > A.magnetMinT) {
      let best = null,
        be = Infinity,
        bx = 0,
        bz = 0;
      for (const c of R.world.obs) {
        if (!c.small || c.topMax > b.pos.y + 0.05) continue;
        const n = c.near(PP.x, PP.z, NEAR),
          cx = c.kind === 'log' ? n.qx : c.cx,
          cz = c.kind === 'log' ? n.qz : c.cz,
          e = hypot(cx - PP.x, cz - PP.z);
        if (e < A.magnetR + c.R * 0.3 && e < be) {
          best = c;
          be = e;
          bx = cx - PP.x;
          bz = cz - PP.z;
        }
      }
      if (best) {
        const q = Math.max(0.25, PRED.t);
        MAG.x = bx / q;
        MAG.z = bz / q;
        PRED.magnet = MAG;
      }
    }
    R.pred = PRED;
    return;
  }
}
