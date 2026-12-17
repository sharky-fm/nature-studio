// What grows on the wood of the canopy: leaves in fans at the ends of the limbs and above them, ferns, orchids and moss on the thick
// ones, climbers on the trunks, palms on the ground. Plain numbers, no three.js, the same every time.
//
//   dress(plan, chunks, groundAt) → { near, long, far }, each a Cards: { n, f: Float32Array [x, y, z, length], q: Int16Array (turn),
//                                   k: Uint8Array [picture, droop, width, dew], leaf: Uint8Array, up: Int8Array, from: Uint32Array }
// A card is a picture from the sheet (cells.js) standing on a limb: a place, a length, a turn. from[i] .. from[i + 1] are the cards of chunk i.
//   near  sprays and small things, 2 bends;   long  straps, fronds, beards, 6 bends;   far  one heap of leaves in place of five sprays
import { rng } from '../grove-plan.js';
import { CELLS as C } from './cells.js';

const TAU = Math.PI * 2,
  clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  mix = (a, b, t) => a + (b - a) * t,
  sm = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

export class Cards {
  constructor(n, chunks) {
    this.n = 0;
    this.room(n);
    this.from = new Uint32Array(chunks + 1);
  }
  room(n) {
    const grow = (a, T, k) => {
      const b = new T(n * k);
      if (a) b.set(a);
      return b;
    };
    this.f = grow(this.f, Float32Array, 4);
    this.q = grow(this.q, Int16Array, 4);
    this.k = grow(this.k, Uint8Array, 4);
    this.leaf = grow(this.leaf, Uint8Array, 4);
    this.up = grow(this.up, Int8Array, 4);
    this.cap = n;
  }
  // at (x, y, z), pointing along d, its face turned by roll, `size` long; droop: how far its end hangs, share of its length; wide: × its width
  // up: the way the crown faces there; flex: how far the wind moves it, m; hue, deep (inside the crown), sun: 0..1 (js/render/look-materials.js 'leaf'); dew: how wet it shines
  put(
    cell,
    x,
    y,
    z,
    dx,
    dy,
    dz,
    size,
    {
      roll = 0,
      droop = 0.2,
      wide = 1,
      up = [0, 1, 0],
      flex = 0.1,
      hue = 0.5,
      deep = 0.2,
      sun = 0.6,
      dew = 0.5,
      own = 0,
    } = {},
  ) {
    if (this.n === this.cap) this.room(Math.ceil(this.cap * 1.6));
    let l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    // s: to its right, n: out of its face; turned about d by roll
    let sx = -dz,
      sy = 0,
      sz = dx;
    l = Math.hypot(sx, sz);
    if (l < 0.05) {
      sx = 1;
      sz = 0;
      l = 1;
    }
    sx /= l;
    sz /= l;
    let nx = sy * dz - sz * dy,
      ny = sz * dx - sx * dz,
      nz = sx * dy - sy * dx;
    const c = Math.cos(roll),
      s = Math.sin(roll),
      ax = sx * c + nx * s,
      ay = sy * c + ny * s,
      az = sz * c + nz * s;
    nx = ay * dz - az * dy;
    ny = az * dx - ax * dz;
    nz = ax * dy - ay * dx;
    // the turn whose columns are right, along, face
    const t = ax + dy + nz;
    let qx, qy, qz, qw;
    if (t > 0) {
      const e = Math.sqrt(t + 1) * 2;
      qw = e / 4;
      qx = (dz - ny) / e;
      qy = (nx - az) / e;
      qz = (ay - dx) / e;
    } else if (ax > dy && ax > nz) {
      const e = Math.sqrt(1 + ax - dy - nz) * 2;
      qw = (dz - ny) / e;
      qx = e / 4;
      qy = (dx + ay) / e;
      qz = (nx + az) / e;
    } else if (dy > nz) {
      const e = Math.sqrt(1 + dy - ax - nz) * 2;
      qw = (nx - az) / e;
      qx = (dx + ay) / e;
      qy = e / 4;
      qz = (ny + dz) / e;
    } else {
      const e = Math.sqrt(1 + nz - ax - dy) * 2;
      qw = (ay - dx) / e;
      qx = (nx + az) / e;
      qy = (ny + dz) / e;
      qz = e / 4;
    }
    const i = this.n++ * 4,
      b = (v) => Math.round(clamp(v, 0, 1) * 255);
    this.f[i] = x;
    this.f[i + 1] = y;
    this.f[i + 2] = z;
    this.f[i + 3] = size;
    this.q[i] = qx * 32767;
    this.q[i + 1] = qy * 32767;
    this.q[i + 2] = qz * 32767;
    this.q[i + 3] = qw * 32767;
    this.k[i] = cell;
    this.k[i + 1] = b(droop / 1.5);
    this.k[i + 2] = b(wide / 2);
    this.k[i + 3] = b(dew);
    this.leaf[i] = b(flex);
    this.leaf[i + 1] = b(hue);
    this.leaf[i + 2] = b(deep);
    this.leaf[i + 3] = b(sun);
    const u = Math.hypot(up[0], up[1], up[2]) || 1;
    this.up[i] = (up[0] / u) * 127;
    this.up[i + 1] = (up[1] / u) * 127;
    this.up[i + 2] = (up[2] / u) * 127;
    this.up[i + 3] = own * 127; // 1: lit by its own face, 0: as part of the crown
  }
  done() {
    const n = this.n;
    this.f = this.f.slice(0, n * 4);
    this.q = this.q.slice(0, n * 4);
    this.k = this.k.slice(0, n * 4);
    this.leaf = this.leaf.slice(0, n * 4);
    this.up = this.up.slice(0, n * 4);
    return this;
  }
}

const DIP = [C.dip0, C.dip1, C.dip0, C.dip1, C.dip2],
  FIG = [C.fig0, C.fig1, C.fig0];

export function dress(plan, chunks, groundAt) {
  const near = new Cards(220000, chunks.length),
    long = new Cards(40000, chunks.length),
    far = new Cards(60000, chunks.length),
    top = new Map(); // how high the crowns of a tree reach
  chunks.forEach((c, ci) => {
    near.from[ci] = near.n;
    long.from[ci] = long.n;
    far.from[ci] = far.n;
    const { tree: t } = c,
      R = rng(plan.seed * 977 + ci * 31 + 5),
      fig = t.fig || t.species === 'poplar',
      young = t.hue > 0.72 && !fig, // a tree in new leaf: red and bronze at the ends
      kinds = fig ? FIG : DIP,
      heaps = fig ? [C.clumpfig] : young ? [C.clump0, C.clump1] : [C.clump0, C.clump2],
      pick = (a) => a[Math.floor(R() * a.length)],
      hue0 = t.hue * 0.55;
    top.set(t.id, t.H);
    const light = (y) => sm(0.25, 0.8, (y - t.y) / 42); // 0 low in the shade .. 1 up where the sun is
    const spray = (x, y, z, dx, dy, dz, size, deep, out, end = false) =>
      near.put(young && end && R() < 0.45 ? C.flush : pick(kinds), x, y, z, dx, dy, dz, size, {
        roll: R.range(-1.15, 1.15),
        droop: R.range(0.2, 0.75),
        up: [out[0] * 0.8 + dx * 0.5, 1 + dy * 0.3, out[1] * 0.8 + dz * 0.5],
        flex: 0.06 + 0.07 * R(),
        hue: clamp(hue0 + R() * 0.45, 0, 1),
        deep,
        sun: clamp(0.3 + 0.75 * light(y) - deep * 0.3, 0.12, 1),
        dew: 0.35 + 0.5 * R(),
      });
    const heap = (x, y, z, size, out, deep, side = 0) =>
      far.put(
        pick(heaps),
        x - out[0] * size * 0.2,
        y - size * 0.34,
        z - out[1] * size * 0.2,
        out[0] * 0.25 + R.range(-0.3, 0.3),
        1,
        out[1] * 0.25 + R.range(-0.3, 0.3),
        size,
        {
          roll: side + R.range(-0.5, 0.5),
          droop: 0.1,
          wide: R.range(1.0, 1.3),
          up: [out[0] * 0.9, 1, out[1] * 0.9],
          flex: 0.06,
          hue: clamp(hue0 + R() * 0.4, 0, 1),
          deep: deep * 0.8,
          sun: clamp(0.3 + 0.75 * light(y) - deep * 0.3, 0.12, 1),
          dew: 0.2,
        },
      );

    for (const l of c.limbs) {
      const P = l.pts,
        n = P.length / 4,
        at = (s) => Math.min(n - 1, Math.max(0, Math.round(s))) * 4,
        T = (i) => {
          const a = Math.max(0, i - 1) * 4,
            b = Math.min(n - 1, i + 1) * 4,
            x = P[b] - P[a],
            y = P[b + 1] - P[a + 1],
            z = P[b + 2] - P[a + 2],
            q = Math.hypot(x, y, z) || 1;
          return [x / q, y / q, z / q];
        };
      if (l.kind === 'trunk') {
        climbers(l, T);
        continue;
      }
      if (l.kind === 'liana' || l.kind === 'vine') {
        // a few leaves on the way, most of them where there is light; some carry a curtain of moss
        for (let i = 1; i < n - 1; i += 1 + Math.floor(R() * (l.kind === 'vine' ? 4 : 3))) {
          if (R() > 0.35 + 0.5 * light(P[i * 4 + 1])) continue;
          const a = R() * TAU;
          for (let k = 0; k < 2; k++)
            near.put(
              R() < 0.5 ? C.fig1 : C.dip2,
              P[i * 4],
              P[i * 4 + 1],
              P[i * 4 + 2],
              Math.cos(a + k * 2.4),
              R.range(-0.4, 0.3),
              Math.sin(a + k * 2.4),
              R.range(0.22, 0.42),
              {
                droop: 0.6,
                flex: 0.05,
                hue: R(),
                deep: 0.3,
                sun: 0.3 + 0.5 * light(P[i * 4 + 1]),
              },
            );
        }
        continue;
      }
      if (l.kind === 'fig' || l.storey < 0) {
        if (l.storey < 0 && l.kind === 'limb') garden(l, T, 1.6);
        continue;
      }
      // ---- a limb in leaf
      const crown = l.storey === 9 || l.storey === 5,
        len = (n - 1) * 0.32,
        e = (n - 1) * 4,
        ox = P[e] - t.x,
        oz = P[e + 2] - t.z,
        ol = Math.hypot(ox, oz) || 1,
        out = [ox / ol, oz / ol],
        [tx, ty, tz] = T(n - 1),
        big = t.kind === 'giant' ? 1.12 : t.kind === 'tree' ? 1 : 0.85,
        fan = crown ? 6 : 5;
      for (let i = 0; i < fan; i++) {
        const s = ((i - (fan - 1) / 2) / fan) * 2.3 + R.range(-0.2, 0.2);
        spray(
          P[e],
          P[e + 1] + 0.02,
          P[e + 2],
          tx + tz * s,
          Math.max(0, ty) * 0.6 + R.range(0.05, 0.55),
          tz - tx * s,
          (crown ? 0.98 : 0.78) * big * R.range(0.8, 1.2),
          0.1,
          out,
          true,
        );
      }
      heap(
        P[e] + tx * 0.35,
        P[e + 1] + 0.25,
        P[e + 2] + tz * 0.35,
        (crown ? 2.1 : 1.6) * big * R.range(0.85, 1.15),
        out,
        0.1,
      );
      const from = crown ? 0.22 : 0.45,
        step = crown ? 0.36 : 0.5;
      let side = R.sign(),
        since = 0;
      for (let s = len * from; s < len - 0.2; s += step * R.range(0.7, 1.3)) {
        const i = at(s / 0.32),
          [x, , z] = T(i / 4);
        side = -side;
        spray(
          P[i],
          P[i + 1] + P[i + 3] * 0.5,
          P[i + 2],
          x * 0.65 + z * side * R.range(0.6, 1),
          R.range(0.2, 0.85),
          z * 0.65 - x * side * R.range(0.6, 1),
          (crown ? 0.98 : 0.74) * big * R.range(0.7, 1.2),
          0.25,
          out,
        );
        if ((since += step) > (crown ? 0.85 : 1.1)) {
          since = 0;
          heap(
            P[i] + z * side * 0.4,
            P[i + 1] + 0.3,
            P[i + 2] - x * side * 0.4,
            (crown ? 2.0 : 1.4) * big * R.range(0.8, 1.15),
            out,
            0.3,
            R() * 3,
          );
        }
      }
      // sprigs that stand up from it, each with a clump over the limb
      const sprigs = Math.floor(len * (crown ? 0.75 : 0.4) + R());
      for (let q = 0; q < sprigs; q++) {
        const i = at(mix(crown ? 0.2 : 0.32, 0.93, R()) * n),
          r = P[i + 3];
        if (i < 8 || r > 0.11) continue;
        side = R.sign();
        const [x, , z] = T(i / 4),
          h = R.range(0.4, 0.95),
          X = P[i] + (x * 0.5 + z * side * 0.55) * h,
          Y = P[i + 1] + h * 0.85,
          Z = P[i + 2] + (z * 0.5 - x * side * 0.55) * h,
          m = crown ? 5 : 4;
        for (let j = 0; j < m; j++) {
          const a = (j / m) * TAU + q;
          spray(
            X - (X - P[i]) * 0.4,
            Y - h * 0.3,
            Z - (Z - P[i + 2]) * 0.4,
            Math.cos(a) + x * 0.3,
            R.range(0.25, 0.95),
            Math.sin(a) + z * 0.3,
            (crown ? 1 : 0.8) * big * R.range(0.8, 1.2),
            0.35,
            out,
          );
        }
        heap(X, Y + 0.1, Z, (crown ? 2.0 : 1.5) * big * R.range(0.85, 1.2), out, 0.35, R() * 3);
      }
      if (l.storey < 9) garden(l, T, 1);
    }
    if (c.trunk) undergrowth();
    for (const q of c.ground || []) plant(q[0], q[1], groundAt(q[0], q[1]));

    // ---- the garden on a thick mossy limb
    function garden(l, T, many) {
      const P = l.pts,
        n = P.length / 4,
        high = l.storey >= 2;
      for (let i = 1; i < n - 1; i++) {
        const o = i * 4,
          r = P[o + 3];
        if (r < 0.032) break;
        const x = P[o],
          y = P[o + 1],
          z = P[o + 2],
          [tx, ty, tz] = T(i),
          thick = sm(0.035, 0.11, r),
          shade = { deep: 0.15, sun: 0.35 + 0.5 * light(y), hue: R() };
        // moss stands up from it all along
        if (R() < 0.5 + 0.5 * thick)
          for (let k = 0; k < 2; k++) {
            const a = R.range(-0.9, 0.9) + (k ? 0.9 : -0.3),
              s = Math.sin(a) * r * 0.8;
            near.put(
              C.moss,
              x + tz * s + R.range(-0.12, 0.12),
              y + Math.cos(a) * r * 0.75 - 0.015,
              z - tx * s + R.range(-0.12, 0.12),
              tz * Math.sin(a) * 0.8,
              1,
              -tx * Math.sin(a) * 0.8,
              (0.07 + 0.5 * r) * R.range(0.8, 1.3),
              {
                roll: R() * TAU,
                droop: 0,
                wide: 1.35,
                flex: 0,
                ...shade,
                hue: 0.4 + 0.6 * R(),
                dew: 0.15,
              },
            );
          }
        const luck = R();
        if (thick > 0.25 && luck < 0.055 * many)
          nest(x, y + r * 0.8, z, (0.55 + 0.55 * R()) * (0.7 + 0.5 * thick), shade);
        else if (thick > 0.1 && luck < 0.15 * many) ferns(x, y + r * 0.8, z, R.range(0.3, 0.62), shade);
        else if (high && luck < 0.158 * many) orchids(x, y + r * 0.8, z, shade);
        else if (high && luck < 0.195 * many) staghorn(x, y, z, tz, tx, r, shade);
        else if (luck < 0.215 * many && high) pitchers(x, y - r * 0.7, z, shade);
        // and beards hang under it, where the air is wettest
        if (r > 0.04 && R() < 0.075 && l.storey >= 1) {
          const a = R() * TAU;
          for (let k = 0; k < 2; k++)
            long.put(C.beard, x, y - r * 0.6, z, 0.03, -1, 0.03, R.range(0.45, 1.5), {
              roll: Math.atan2(tx, tz) + R.range(-0.3, 0.3) + k * 1.1 + a * 0.1,
              droop: 0,
              wide: R.range(0.8, 1.4),
              flex: 0.09,
              ...shade,
              dew: 0.1,
            });
        }
      }
    }
    function nest(x, y, z, size, shade, lean = null) {
      // a bird's-nest fern: a funnel of bright straps
      const m = 11 + Math.floor(R() * 6),
        a0 = R() * TAU;
      for (let j = 0; j < m; j++) {
        const a = a0 + j * 2.39996,
          u = j / m,
          el = mix(0.45, 2.2, u);
        long.put(
          R() < 0.65 ? C.strap0 : C.strap1,
          x + Math.cos(a) * 0.04,
          y,
          z + Math.sin(a) * 0.04,
          Math.cos(a) + (lean ? lean[0] : 0),
          el,
          Math.sin(a) + (lean ? lean[1] : 0),
          size * R.range(0.8, 1.1),
          {
            droop: mix(0.75, 0.25, u) * R.range(0.8, 1.2),
            wide: R.range(0.85, 1.1),
            flex: 0.03,
            up: [Math.cos(a), 1, Math.sin(a)],
            own: 0.75,
            ...shade,
            hue: 0.35 + 0.5 * R(),
            deep: 0.05,
            dew: 0.9,
          },
        );
      }
    }
    function ferns(x, y, z, size, shade, m = 7) {
      const a0 = R() * TAU;
      for (let j = 0; j < m; j++) {
        const a = a0 + (j / m) * TAU + R() * 0.4;
        long.put(C.fern, x, y, z, Math.cos(a) * 0.9, R.range(0.6, 1.3), Math.sin(a) * 0.9, size * R.range(0.8, 1.2), {
          droop: 0.55,
          wide: 1.2,
          flex: 0.02,
          up: [Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5],
          own: 0.5,
          ...shade,
          hue: 0.5 + 0.5 * R(),
          dew: 0.3,
        });
      }
    }
    function orchids(x, y, z, shade) {
      const m = 1 + Math.floor(R() * 2),
        h = R();
      for (let j = 0; j < m; j++) {
        const a = R() * TAU;
        near.put(
          C.orchid,
          x + R.range(-0.08, 0.08),
          y - 0.02,
          z + R.range(-0.08, 0.08),
          Math.cos(a) * 0.35,
          1,
          Math.sin(a) * 0.35,
          R.range(0.28, 0.46),
          { roll: R() * TAU, droop: 0.12, wide: 1.2, flex: 0.02, ...shade, hue: h, deep: 0, sun: 0.9, dew: 0.4 },
        );
      }
    }
    function staghorn(x, y, z, sx, sz, r, shade) {
      const s = R.sign();
      for (let j = 0; j < 3; j++)
        near.put(
          C.stag,
          x + sx * s * r,
          y + 0.05,
          z - sz * s * r,
          sx * s * 0.8 + R.range(-0.3, 0.3),
          R.range(-0.5, 0.25),
          -sz * s * 0.8 + R.range(-0.3, 0.3),
          R.range(0.5, 0.85),
          { roll: R.range(-0.5, 0.5), droop: 0.75, flex: 0.02, own: 0.5, ...shade, hue: 0.6 },
        );
    }
    function pitchers(x, y, z, shade) {
      for (let j = 0, m = 2 + Math.floor(R() * 3); j < m; j++)
        near.put(
          C.pitcher,
          x + R.range(-0.22, 0.22),
          y,
          z + R.range(-0.22, 0.22),
          R.range(-0.1, 0.1),
          -1,
          R.range(-0.1, 0.1),
          R.range(0.24, 0.36),
          { roll: R() * TAU, droop: 0, flex: 0.05, ...shade, hue: 0.5, deep: 0, sun: 0.8, dew: 0.8 },
        );
    }
    // ---- climbers flat on the bark, big cut leaves and hearts, thickest low down; straps and ferns that sit on the side of a giant
    function climbers(l) {
      const P = l.pts,
        n = P.length / 4,
        giant = t.kind === 'giant',
        lush = t.kind === 'under' ? 0.3 : R() < (giant ? 0.9 : 0.65) ? R.range(0.5, 1) : 0.1,
        reach = giant ? R.range(12, 34) : R.range(7, 22),
        a0 = R() * TAU,
        kind = R() < 0.6 ? C.rhaph : C.philo,
        tw = R.range(-0.14, 0.14);
      for (let i = 3; i < n - 2; i++) {
        const o = i * 4,
          h = P[o + 1] - t.y,
          r = P[o + 3],
          here = lush * sm(reach, reach * 0.4, h),
          m = Math.floor(here * (giant ? 7 : 4) + R());
        for (let k = 0; k < m; k++) {
          const a = a0 + tw * h + R.range(-1, 1) * (giant ? 1.25 : 1.6),
            u = R(),
            x = mix(P[o], P[o + 4], u) + Math.sin(a) * r,
            y = mix(P[o + 1], P[o + 5], u),
            z = mix(P[o + 2], P[o + 6], u) + Math.cos(a) * r,
            size = R.range(0.3, 0.62) * (giant ? 1.1 : 0.8) * (0.8 + 0.4 * sm(2, 14, h));
          near.put(
            kind,
            x,
            y,
            z,
            Math.sin(a) * 1.1 + R.range(-0.4, 0.4),
            R.range(-0.2, 0.55),
            Math.cos(a) * 1.1 + R.range(-0.4, 0.4),
            size,
            {
              roll: R.range(-0.35, 0.35),
              droop: R.range(0.6, 1.0),
              flex: 0.015,
              up: [Math.sin(a), 0.9, Math.cos(a)],
              own: 0.8,
              hue: 0.2 + 0.6 * R(),
              deep: 0.1,
              sun: 0.25 + 0.6 * light(y),
              dew: 0.95,
            },
          );
        }
        if (m >= 2)
          far.put(
            C.clumpfig,
            P[o] + Math.sin(a0 + tw * h) * r,
            P[o + 1] - 0.5,
            P[o + 2] + Math.cos(a0 + tw * h) * r,
            Math.sin(a0) * 0.2,
            1,
            Math.cos(a0) * 0.2,
            1.5,
            {
              roll: -a0 - tw * h,
              droop: 0,
              flex: 0.01,
              up: [Math.sin(a0), 0.6, Math.cos(a0)],
              hue: 0.3,
              deep: 0.3,
              sun: 0.25 + 0.6 * light(P[o + 1]),
            },
          );
        if (giant && h > 5 && h < t.H * 0.72 && R() < 0.2) {
          const a = R() * TAU,
            s = { deep: 0.1, sun: 0.3 + 0.5 * light(P[o + 1]), hue: 0.5 };
          (R() < 0.6 ? nest : ferns)(
            P[o] + Math.sin(a) * r * 0.98,
            P[o + 1],
            P[o + 2] + Math.cos(a) * r * 0.98,
            R.range(0.6, 1.15),
            s,
            [Math.sin(a) * 0.8, Math.cos(a) * 0.8],
          );
        }
      }
    }
    // ---- on the ground round its foot: palms without a trunk, fans, big ferns
    function undergrowth() {
      for (let k = 0, m = t.kind === 'giant' ? 9 : 5; k < m; k++) {
        const a = R() * TAU,
          d = t.r + R.range(1.2, t.kind === 'giant' ? 9 : 5),
          x = t.x + Math.sin(a) * d,
          z = t.z + Math.cos(a) * d,
          g = groundAt(x, z);
        plant(x, z, g);
      }
    }
    function plant(x, z, g) {
      {
        if (plan.wet?.(x, z)) return;
        const k = R() * 6,
          what = R(),
          shade = { deep: 0.25, sun: 0.35, hue: R() };
        if (what < 0.42) {
          const f = 7 + Math.floor(R() * 6),
            size = R.range(1.6, 3.4);
          for (let j = 0; j < f; j++) {
            const b = j * 2.39996 + k;
            long.put(C.palm, x, g - 0.05, z, Math.cos(b), mix(0.9, 3, j / f), Math.sin(b), size * R.range(0.8, 1.15), {
              droop: mix(0.75, 0.4, j / f),
              wide: 1.05,
              flex: 0.05,
              up: [Math.cos(b) * 0.6, 1, Math.sin(b) * 0.6],
              own: 0.55,
              ...shade,
              dew: 0.6,
            });
          }
        } else if (what < 0.72) {
          const f = 6 + Math.floor(R() * 7),
            size = R.range(0.9, 1.7);
          for (let j = 0; j < f; j++) {
            const b = j * 2.39996 + k;
            near.put(
              C.fan,
              x,
              g - 0.05,
              z,
              Math.cos(b) * 0.9,
              mix(0.8, 2.4, j / f),
              Math.sin(b) * 0.9,
              size * R.range(0.8, 1.15),
              {
                roll: R.range(-0.3, 0.3),
                droop: 0.45,
                flex: 0.03,
                up: [Math.cos(b) * 0.6, 1, Math.sin(b) * 0.6],
                own: 0.6,
                ...shade,
                dew: 0.6,
              },
            );
          }
        } else ferns(x, g - 0.05, z, R.range(0.8, 1.5), shade, 10);
        far.put(C.palmtop, x, g + 0.9, z, 1, 0.12, 0, 2.6, {
          roll: 0,
          droop: 0,
          flex: 0.03,
          hue: 0.4,
          deep: 0.3,
          sun: 0.35,
        });
      }
    }
  });
  for (const S of [near, long, far]) {
    S.from[chunks.length] = S.n;
    S.done();
  }
  return { near, long, far };
}
