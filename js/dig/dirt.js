// Dirt that can be dug and piled: a patch of ground made of points a few decimetres apart, each with a height over or under the
// place's own ground. A bulldozer's blade, a loader's bucket and a backhoe's bucket cut dirt out of it and put it down again;
// nothing is made or lost. Loose dirt slides until no slope is steeper than its angle of repose (about 35 degrees for dry dirt),
// so a dumped load becomes a cone, a pushed load a ridge, and the walls of a hole fall in until they stand at that angle.
//
//   const F = new DirtField({ x0, z0, size: 36, cell: 0.4, ground: (x, z) => y });   // ground: the place's own, metres
//   F.height(x, z)     the top of the ground there, with the dirt (the same triangles the picture draws); outside: null
//   F.cutBox(...)      cut what lies above a floor in a turned rectangle → m³ cut;   F.cutDisc(...) the same in a circle
//   F.depositBox(...)  / F.deposit(x, z, m³, r): put dirt down;   F.settle(n): n sweeps of the sliding;   F.volume(): m³ moved in
//   F.dirty            { r0, r1, c0, c1 } the rows and columns changed since the picture last looked (null: none); F.clean()
//   F.save() → string;  F.load(string);  F.reset()
//
// Metres, Y up, x east, z south (three.js). Pure rules: no page, no meshes, imports nothing; runs in plain node.
// The method of the sliding is the "thermal erosion" of heightfields (talus angle), Musgrave, Kolb and Mace, SIGGRAPH 1989: a
// published method, written here from scratch. It does not: pack dirt down, make it wet, or let it hang over (one height a point).

export const DIRT = {
  repose: 35, // degrees: dry loose dirt stands no steeper than this
  give: 0.5, // of what is too steep, the share that slides in one sweep (0.5 = half way, never past the angle)
  edge: 2, // points round the edge that never change: the patch meets the place's ground there
  holeEdge: 7, // points from the edge before a hole may go below the place's ground (the ground's own triangles are under it there)
  deep: 2.6, // m: deepest a hole goes below the place's ground (rock under it)
  rest: 2e-4, // m: a sweep that moves less than this anywhere has nothing more to do
};

const { abs, cos, sin, sqrt, tan, floor, ceil, max, min, PI } = Math;

export class DirtField {
  // x0, z0: the north-west corner (m); size: the side (m); cell: between points (m); ground(x, z): the place's ground (m)
  constructor({ x0, z0, size = 36, cell = 0.4, ground = () => 0, deep = DIRT.deep } = {}) {
    this.x0 = x0;
    this.z0 = z0;
    this.cell = cell;
    this.n = Math.round(size / cell) + 1; // points along a side
    this.size = (this.n - 1) * cell;
    const N = this.n * this.n;
    this.base = new Float32Array(N); // the place's ground at each point
    this.d = new Float64Array(N); // the dirt over (+) or under (-) it
    this.floor = new Float32Array(N); // the lowest d may go: 0 near the edge, -deep inside
    this.free = new Uint8Array(N); // 1: may change
    this.talus = [cell * tan((DIRT.repose * PI) / 180), cell * Math.SQRT2 * tan((DIRT.repose * PI) / 180)];
    const n = this.n,
      e = DIRT.edge,
      h = DIRT.holeEdge;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        const i = r * n + c,
          k = min(r, c, n - 1 - r, n - 1 - c);
        this.base[i] = ground(x0 + c * cell, z0 + r * cell);
        this.free[i] = k >= e ? 1 : 0;
        this.floor[i] = k >= h ? -deep : 0;
      }
    this.dirty = null;
    this.moving = null; // the rows and columns where dirt may still be sliding
    this.changes = 0; // counts every change (for whoever keeps it)
  }

  inside(x, z) {
    return x >= this.x0 && z >= this.z0 && x <= this.x0 + this.size && z <= this.z0 + this.size;
  }
  // the top of the ground at x, z, with the dirt, on the triangles the picture draws (a-b-d, b-d-e of each square); null outside
  height(x, z) {
    const fc = (x - this.x0) / this.cell,
      fr = (z - this.z0) / this.cell,
      n = this.n;
    if (fc < 0 || fr < 0 || fc > n - 1 || fr > n - 1) return null;
    const c = min(n - 2, floor(fc)),
      r = min(n - 2, floor(fr)),
      u = fc - c,
      v = fr - r,
      a = r * n + c,
      b = a + 1,
      dd = a + n,
      ee = dd + 1,
      A = this.base[a] + this.d[a],
      B = this.base[b] + this.d[b],
      D = this.base[dd] + this.d[dd];
    if (u + v <= 1) return A + u * (B - A) + v * (D - A);
    const E = this.base[ee] + this.d[ee];
    return E + (1 - u) * (D - E) + (1 - v) * (B - E);
  }
  // the dirt over the place's ground at a point (m), 0 outside
  over(x, z) {
    const c = Math.round((x - this.x0) / this.cell),
      r = Math.round((z - this.z0) / this.cell);
    return c < 0 || r < 0 || c >= this.n || r >= this.n ? 0 : this.d[r * this.n + c];
  }
  // m³ of dirt over the place's ground, less the holes: stays the same whatever is done (only cut and put down again)
  volume() {
    let s = 0;
    for (let i = 0; i < this.d.length; i++) s += this.d[i];
    return s * this.cell * this.cell;
  }

  // ---------------------------------------------------------------- the tools
  // Cuts what lies above `floorY` (and below floorY + high) in a rectangle round cx, cz turned by yaw (its long side across:
  // halfW, its depth along yaw: halfL), at most `most` m³. tilt: the floor rises tilt m per m to the right. → m³ cut
  cutBox(cx, cz, yaw, halfW, halfL, floorY, most = Infinity, high = Infinity, tilt = 0) {
    const s = sin(yaw),
      co = cos(yaw);
    return this.cutWhere(
      cx,
      cz,
      halfW + halfL,
      most,
      (x, z) => {
        const dx = x - cx,
          dz = z - cz,
          along = dx * s + dz * co,
          across = dx * co - dz * s; // + to the right of the way it faces
        if (abs(along) > halfL || abs(across) > halfW) return null;
        return floorY - across * tilt;
      },
      high,
    );
  }
  // the same in a circle of radius r: what lies above floorY
  cutDisc(cx, cz, r, floorY, most = Infinity) {
    return this.cutWhere(cx, cz, r, most, (x, z) => ((x - cx) ** 2 + (z - cz) ** 2 > r * r ? null : floorY), Infinity);
  }
  cutWhere(cx, cz, reach, most, floorAt, high) {
    if (!(most > 0)) return 0;
    const L = this.box(cx, cz, reach);
    if (!L) return 0;
    const a = this.cell * this.cell,
      n = this.n;
    let want = 0;
    // first how much there is, then cut it evenly when there is more than may be taken
    for (let r = L.r0; r <= L.r1; r++)
      for (let c = L.c0; c <= L.c1; c++) {
        const i = r * n + c;
        if (!this.free[i]) continue;
        const f = floorAt(this.x0 + c * this.cell, this.z0 + r * this.cell);
        if (f == null) continue;
        const top = this.base[i] + this.d[i],
          lo = max(f, this.base[i] + this.floor[i]);
        want += max(0, min(top, f + high) - lo) * a; // a slab: what lies over the top of it falls down onto the floor
      }
    if (want <= 1e-9) return 0;
    const k = min(1, most / want);
    let got = 0;
    for (let r = L.r0; r <= L.r1; r++)
      for (let c = L.c0; c <= L.c1; c++) {
        const i = r * n + c;
        if (!this.free[i]) continue;
        const f = floorAt(this.x0 + c * this.cell, this.z0 + r * this.cell);
        if (f == null) continue;
        const top = this.base[i] + this.d[i],
          lo = max(f, this.base[i] + this.floor[i]);
        const cut = max(0, min(top, f + high) - lo) * k;
        if (cut <= 0) continue;
        this.d[i] -= cut;
        got += cut * a;
        this.touch(r, c);
      }
    return got;
  }
  // Puts `vol` m³ down evenly in a turned rectangle (see cutBox). What falls on the fixed edge goes to the nearest free points.
  depositBox(cx, cz, yaw, halfW, halfL, vol) {
    const s = sin(yaw),
      co = cos(yaw);
    return this.spread(cx, cz, halfW + halfL, vol, (x, z) => {
      const dx = x - cx,
        dz = z - cz;
      return abs(dx * s + dz * co) <= halfL && abs(dx * co - dz * s) <= halfW ? 1 : 0;
    });
  }
  // Puts `vol` m³ down round x, z, most in the middle, nothing past r (a load tipped out of a bucket)
  deposit(x, z, vol, r = 0.8) {
    return this.spread(x, z, r, vol, (px, pz) => max(0, 1 - sqrt((px - x) ** 2 + (pz - z) ** 2) / r));
  }
  spread(cx, cz, reach, vol, weight) {
    if (!(vol > 0)) return 0;
    let L = this.box(cx, cz, reach),
      sum = 0;
    const n = this.n,
      list = [];
    if (L)
      for (let r = L.r0; r <= L.r1; r++)
        for (let c = L.c0; c <= L.c1; c++) {
          const i = r * n + c;
          if (!this.free[i]) continue;
          const w = weight(this.x0 + c * this.cell, this.z0 + r * this.cell);
          if (w > 0) {
            list.push(i, w);
            sum += w;
          }
        }
    if (!sum) {
      // nowhere free under it (over the edge, or too small to hit a point): the nearest free point takes it all
      const e = DIRT.edge,
        c = max(e, min(n - 1 - e, Math.round((cx - this.x0) / this.cell))),
        r = max(e, min(n - 1 - e, Math.round((cz - this.z0) / this.cell)));
      list.push(r * n + c, 1);
      sum = 1;
    }
    const h = vol / (this.cell * this.cell) / sum;
    for (let j = 0; j < list.length; j += 2) {
      const i = list[j];
      this.d[i] += h * list[j + 1];
      this.touch(floor(i / n), i % n);
    }
    return vol;
  }

  // ---------------------------------------------------------------- the sliding
  // n sweeps over where something changed: dirt that stands steeper than the angle of repose slides down to the neighbour
  // (the four sides and the four corners). → true while something still moves
  settle(n = 2) {
    let any = false;
    for (let k = 0; k < n && this.moving; k++) any = this.sweep(k & 1) || any;
    return !!this.moving;
  }
  sweep(back) {
    const M = this.moving,
      N = this.n,
      d = this.d,
      base = this.base,
      floorD = this.floor,
      free = this.free,
      give = DIRT.give,
      [t1, t2] = this.talus;
    this.moving = null;
    let most = 0;
    const r0 = max(1, M.r0 - 1),
      r1 = min(N - 2, M.r1 + 1),
      c0 = max(1, M.c0 - 1),
      c1 = min(N - 2, M.c1 + 1);
    // one pair of points: the higher gives to the lower what is too steep, no more than it has over its floor
    const pair = (i, j, t, r, c) => {
      if (!free[i] || !free[j]) return;
      const hi = base[i] + d[i],
        hj = base[j] + d[j],
        diff = hi - hj;
      let from, to, m;
      if (diff > t) {
        from = i;
        to = j;
        m = (diff - t) * give * 0.5;
      } else if (diff < -t) {
        from = j;
        to = i;
        m = (-diff - t) * give * 0.5;
      } else return;
      m = min(m, d[from] - floorD[from]);
      if (m <= 0) return;
      d[from] -= m;
      d[to] += m;
      if (m > most) most = m;
      if (m > DIRT.rest * 0.25) {
        this.stir(r, c);
        this.mark(r, r + 1, c - 1, c + 1); // its neighbour too (smaller moves are not drawn again: under 0.05 mm)
      }
    };
    for (let rr = r0; rr <= r1; rr++) {
      const r = back ? r1 + r0 - rr : rr;
      for (let cc = c0; cc <= c1; cc++) {
        const c = back ? c1 + c0 - cc : cc,
          i = r * N + c;
        pair(i, i + 1, t1, r, c);
        pair(i, i + N, t1, r, c);
        pair(i, i + N + 1, t2, r, c);
        pair(i, i + N - 1, t2, r, c);
      }
    }
    if (most < DIRT.rest) this.moving = null;
    return most > 0;
  }
  // the steepest slope between two neighbours anywhere (degrees), for tests
  steepest() {
    const N = this.n;
    let s = 0;
    for (let r = 0; r < N - 1; r++)
      for (let c = 0; c < N - 1; c++) {
        const i = r * N + c,
          h = this.base[i] + this.d[i];
        s = max(
          s,
          abs(h - this.base[i + 1] - this.d[i + 1]) / this.cell,
          abs(h - this.base[i + N] - this.d[i + N]) / this.cell,
        );
      }
    return (Math.atan(s) * 180) / PI;
  }

  // ---------------------------------------------------------------- bookkeeping
  box(cx, cz, reach) {
    const n = this.n,
      c0 = max(0, floor((cx - reach - this.x0) / this.cell)),
      c1 = min(n - 1, ceil((cx + reach - this.x0) / this.cell)),
      r0 = max(0, floor((cz - reach - this.z0) / this.cell)),
      r1 = min(n - 1, ceil((cz + reach - this.z0) / this.cell));
    return c0 > c1 || r0 > r1 ? null : { r0, r1, c0, c1 };
  }
  touch(r, c) {
    this.stir(r, c);
    this.changes++;
  }
  stir(r, c) {
    const m = (this.moving ||= { r0: r, r1: r, c0: c, c1: c });
    if (r < m.r0) m.r0 = r;
    if (r > m.r1) m.r1 = r;
    if (c < m.c0) m.c0 = c;
    if (c > m.c1) m.c1 = c;
    this.mark(r, r, c, c);
  }
  mark(r0, r1, c0, c1) {
    const n = this.n - 1,
      D = (this.dirty ||= { r0, r1, c0, c1 });
    D.r0 = max(0, min(D.r0, r0));
    D.r1 = min(n, max(D.r1, r1));
    D.c0 = max(0, min(D.c0, c0));
    D.c1 = min(n, max(D.c1, c1));
  }
  clean() {
    const D = this.dirty;
    this.dirty = null;
    return D;
  }
  edited() {
    for (let i = 0; i < this.d.length; i++) if (abs(this.d[i]) > 1e-4) return true;
    return false;
  }
  // the dirt as a short string: millimetres, only where something changed (to keep on the device)
  save() {
    const out = [];
    for (let i = 0; i < this.d.length; i++) {
      const mm = Math.round(this.d[i] * 1000);
      if (mm) out.push(i.toString(36) + ':' + mm.toString(36));
    }
    return `${this.n};${this.cell};${out.join(',')}`;
  }
  load(s) {
    const [n, cell, list] = String(s || '').split(';');
    if (+n !== this.n || +cell !== this.cell) return false;
    this.d.fill(0);
    for (const p of (list || '').split(',')) {
      if (!p) continue;
      const [i, mm] = p.split(':').map((v) => parseInt(v, 36));
      if (Number.isFinite(i) && Number.isFinite(mm) && i >= 0 && i < this.d.length && this.free[i])
        this.d[i] = max(this.floor[i], mm / 1000);
    }
    this.mark(0, this.n - 1, 0, this.n - 1);
    this.moving = { r0: 0, r1: this.n - 1, c0: 0, c1: this.n - 1 };
    return true;
  }
  reset() {
    this.d.fill(0);
    this.moving = null;
    this.mark(0, this.n - 1, 0, this.n - 1);
    this.changes++;
  }
}
