// What is seen of the squirrel besides his place: up and the way of his spine, smoothed; how far his middle is lifted where he spans a crotch; how a twig gives under him; what he looks at.
// Parts of js/move/squirrel.js (me = the Squirrel): body(me, dt), mind(me, dt)
import { SQUIRREL as SIZE } from './squirrel-size.js';
import {
  GROUND,
  V,
  dot,
  set,
  copy,
  unit,
  flat,
  spin,
  bend,
  carry,
  toward,
  clamp,
  smooth,
  mix,
} from './squirrel-skin.js';

const G = 9.81,
  Y = { x: 0, y: 1, z: 0 },
  A = { ...V(), k: 0.5, r: 0.5, cx: 0.5, cy: 0.5, cz: 0.5 },
  F = V(),
  E = V(),
  N = V(),
  P = V(),
  U0 = V(),
  F0 = V();
const HALF = 0.037,
  THICK = 0.037,
  REACH = 0.088; // m: the middle of his body over the skin; half as thick as he is; how far before and behind his middle the ends of that thickness lie

export function body(me, dt) {
  const { S, c, up, face, sq } = me,
    skin = me.mode === 'skin',
    swing = me.mode === 'swing';
  copy(U0, up);
  copy(F0, face);
  if (skin || swing) {
    set(N, c.nx, c.ny, c.nz);
    let fl = -1,
      bl = -1,
      ml = -1,
      al = -1;
    if (skin) {
      // what is before his nose and at his hips turns him before he is there
      const h = HALF + sq.lift,
        x = c.x + up.x * h,
        y = c.y + up.y * h,
        z = c.z + up.z * h;
      copy(E, N);
      for (let i = 0; i < 4; i++) {
        // his hips, his nose, what comes next, his shoulders
        const s = i === 0 ? -REACH : i === 1 ? REACH : i === 2 ? REACH + 0.02 + me.v * 0.032 : 0.045;
        if (i === 2 && me.v < 1) continue;
        const D = S.field(x + face.x * s, y + face.y * s, z + face.z * s);
        if (S.limb < 0 || D > 0.09) continue;
        if (i === 0) bl = THICK - D;
        else if (i !== 2) fl = Math.max(fl, THICK - D);
        else al = THICK - D;
        if (i === 3) continue;
        const l = Math.sqrt(S.gx * S.gx + S.gy * S.gy + S.gz * S.gz) || 1,
          gx = S.gx / l,
          gy = S.gy / l,
          gz = S.gz / l;
        if (gx * N.x + gy * N.y + gz * N.z < -0.3) continue;
        const k = (i === 0 ? 0.45 : i === 1 ? 0.7 : 0.5) * (1 - smooth(0.045, 0.09, D));
        E.x += gx * k;
        E.y += gy * k;
        E.z += gz * k;
      }
      const D = S.field(x, y, z);
      if (S.limb >= 0) ml = THICK - D - 0.004;
      if (unit(E) > 0.1) copy(N, E);
    }
    me.tight += (clamp(Math.max(fl / 0.025, ml / 0.025, (al - 0.015) / 0.05), 0, 1) - me.tight) * Math.min(1, 40 * dt);
    const a = Math.acos(clamp(dot(up, N), -1, 1));
    toward(up, N, Math.min(a * Math.min(1, (swing ? 60 : 24) * dt), 0.2));
    const most = Math.max(fl, bl, ml),
      want = most > -0.004 ? clamp(sq.lift + most, 0, 0.125) : 0;
    sq.lift += (want - sq.lift) * Math.min(1, (want > sq.lift ? 110 : 9) * dt);
    carry(face, U0.x, U0.y, U0.z, up);
    flat(face, up);
    copy(P, me.dir);
    if (flat(P, up) > 0.15) {
      const t = bend(face, P, up);
      spin(face, up, clamp(t * Math.min(1, 26 * dt), -0.17, 0.17));
      flat(face, up);
    }
  } else {
    // in the air: along the arc, then ready for the place where he lands
    const nx = sq.next;
    sq.lift *= Math.exp(-10 * dt);
    copy(F, me.vel);
    if (unit(F) < 0.1) copy(F, face);
    if (nx) {
      const k = smooth(0.2, 0.02, nx.in);
      copy(N, me.n0.y > -0.2 ? Y : me.n0);
      N.x += me.n0.x * 0.4;
      N.z += me.n0.z * 0.4;
      flat(N, F);
      N.x = mix(N.x, nx.nx, k);
      N.y = mix(N.y, nx.ny, k);
      N.z = mix(N.z, nx.nz, k);
      if (unit(N) < 0.1) set(N, nx.nx, nx.ny, nx.nz);
    } else {
      // spread flat: the belly down, whatever way he falls
      const k = me.spread,
        d = -mix(0.85, 0.3, k);
      copy(N, Y);
      if (F.y < d) {
        const h = Math.sqrt(F.x * F.x + F.z * F.z),
          r = Math.sqrt(1 - d * d);
        if (h > 0.05) {
          F.x *= r / h;
          F.z *= r / h;
        } else {
          F.x = me.f0.x;
          F.z = me.f0.z;
        }
        F.y = d;
        unit(F);
      }
      if (me.airT > 0.3) sq.gait = 'fall';
    }
    const a = Math.acos(clamp(dot(up, N), -1, 1));
    toward(up, N, Math.min(a * Math.min(1, 14 * dt), 0.19));
    carry(face, U0.x, U0.y, U0.z, up);
    flat(face, up);
    if (flat(F, up) > 0.1) {
      const t = bend(face, F, up);
      spin(face, up, clamp(t * Math.min(1, 14 * dt), -0.17, 0.17));
      flat(face, up);
    }
  }
  // how fast he turns about up, and how the skin curves under him
  const t =
    ((F0.y * face.z - F0.z * face.y) * up.x +
      (F0.z * face.x - F0.x * face.z) * up.y +
      (F0.x * face.y - F0.y * face.x) * up.z) /
    dt;
  sq.turn += (t - sq.turn) * Math.min(1, 20 * dt);
  const way = me.v * dt,
    k =
      skin && way > 1e-4
        ? ((up.x - U0.x) * face.x + (up.y - U0.y) * face.y + (up.z - U0.z) * face.z) / Math.max(0.004, way)
        : 0;
  sq.bend += (clamp(k, -12, 12) - sq.bend) * Math.min(1, 14 * dt);
  // Thin wood gives under him: a spring with his weight on a rod that thick and that long (green oak, 1e10 N/m2). Kept to a third of it, for the drawing of the tree does not bend
  let want = 0;
  if (me.mode !== 'air' && c.limb < GROUND && c.r < 0.03 && S.limbs[c.limb].kind === 'limb') {
    const l = Math.min(1.3, c.s + 0.15),
      r = Math.max(0.005, c.r);
    want = Math.min(
      0.035,
      ((SIZE.mass * G * l * l * l) / (3 * 1e10 * 0.785 * r * r * r * r)) * 0.35 * (1 - 0.7 * Math.abs(S.axis(c, A).y)),
    );
  }
  if (want > 0) {
    me.sagV += ((want - sq.sag) * 900 - me.sagV * 11) * dt;
    sq.sag = clamp(sq.sag + me.sagV * dt, -0.03, 0.05);
  } else {
    sq.sag *= Math.exp(-12 * dt);
    me.sagV *= Math.exp(-12 * dt);
  }
}

// what he minds: the next acorn, the place he will land; now and then, sitting still, he scolds
export function mind(me, dt) {
  const { sq, c, up, face, at } = me,
    still = me.mode === 'skin' && me.v < 0.05;
  me.calm = still ? me.calm + dt : 0;
  me.flatHere = me.mode === 'skin' && c.ny > 0.72 && (c.r > 0.028 || c.limb >= GROUND) && sq.hold === 0;
  const a = sq.hold > 0 ? 1 : still ? clamp(1 - (me.calm - 1.2) * 0.25, 0.35, 1) : me.mode === 'skin' ? 0.45 : 0.9;
  sq.alert += (a - sq.alert) * Math.min(1, 6 * dt);
  const aim = sq.next || sq.aim;
  if (aim) set(E, aim.x, aim.y, aim.z);
  else {
    let d = 0.8,
      n = null;
    for (let i = 0; i < me.acorns.length; i++) {
      const q = me.acorns[i];
      if (q.got) continue;
      const x = q.x - at.x,
        y = q.y - at.y,
        z = q.z - at.z,
        e = Math.sqrt(x * x + y * y + z * z);
      if (e < d) {
        d = e;
        n = q;
      }
    }
    if (n) set(E, n.x, n.y, n.z);
    else {
      const k = still ? Math.sin(Math.floor(me.t / 1.7) * 2.4) * 0.9 : 0;
      set(
        E,
        at.x + face.x + (up.y * face.z - up.z * face.y) * k + up.x * 0.12,
        at.y + face.y + (up.z * face.x - up.x * face.z) * k + up.y * 0.12,
        at.z + face.z + (up.x * face.y - up.y * face.x) * k + up.z * 0.12,
      );
    }
  }
  const k = Math.min(1, 14 * dt),
    L = sq.look;
  L.x += (E.x - L.x) * k;
  L.y += (E.y - L.y) * k;
  L.z += (E.z - L.z) * k;
  if (!still) me.chat = 4.5;
  else if ((me.chat -= dt) < 0) {
    me.chat = 7 + 5 * Math.abs(Math.sin(me.t * 7.3));
    me.tell('chatter');
  }
}
