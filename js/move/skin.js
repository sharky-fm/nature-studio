// Any surface that can be climbed, and one way to ask about it: the rock of a place now, the bark of a tree later. Plain
// numbers, no DOM, no meshes, nothing allocated in a question. A World has its skins in `world.skins` (a list; empty on
// the places from LiDAR). What is drawn is made from the same points (js/world/cliffs.js), so the two agree.
//
//   skin.project(x, y, z, o, reach = 0.6)     the nearest point of the surface → o, or null when there is none within reach
//   skin.ray(ax, ay, az, bx, by, bz, o)       the first hit from a to b, on a side that faces a → o, or null
//   skin.walk(o, dx, dy, dz, step)            o (from project or ray) moved `step` metres along the surface, towards (dx, dy, dz);
//                                             its normal turns smoothly, round edges too. null = there is no surface to go on to.
//                                             o.dx o.dy o.dz: the same direction, turned along with the surface: pass it on next time
//   skin.solid(x, y, z)                       is this point in the rock?
//   skin.near(x, y, z, r)                     could there be any surface within r? Cheap: ask it first
//   skin.floor(x, z, top, bottom, o)          the first surface met on the way straight down from `top` → o, or null
//
// o: { x y z      the point
//      nx ny nz   the surface's normal there, out of the rock, even over edges and corners (for the pose of a body)
//      up         y of the flat piece it lies in: 1 = level ground, 0 = a wall, < 0 = a ceiling (for what can be stood on)
//      d          project: how far, NEGATIVE when the point asked for is in the rock.  ray, floor: how far along
//      kind       'rock' 'ledge' (flat enough to stand on) 'grass' (the same, grown over) 'wet' 'ice' ... 'bark'
//      hold       0..1 how good it is for a hand: edges, cracks and ledges up to 1, a smooth slab or a wet one near 0 }
// Make one with newHit() and use it again and again.
//
//   const data = await openSkin(bytes);   const skin = new Skin(data);       bytes: what tools/places/contour.mjs pack() wrote
export const newHit = () => ({
  x: 0,
  y: 0,
  z: 0,
  nx: 0,
  ny: 1,
  nz: 0,
  up: 1,
  d: 0,
  kind: 'rock',
  hold: 0,
  dx: 0,
  dy: 0,
  dz: 0,
});
export const KINDS = ['rock', 'grass', 'wet', 'rock']; // the vertex's third byte, low 4 bits (3: the foot of the rock, a little dirty); the high 4: how much

async function inflate(b) {
  return b[0] === 0x1f && b[1] === 0x8b
    ? new Uint8Array(
        await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
      )
    : b;
}
// → { ...info, levels: [{ h, i0, j0, k0, nx, ny, nz, blocks, verts, quads, pos, count, mask, signs, full, quad, p: [x, y, z], a: [4 lists] }] }
export async function openSkin(bytes) {
  const b = await inflate(bytes),
    dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (String.fromCharCode(...b.subarray(0, 4)) !== 'NSKN') throw new Error('not a skin file');
  const n = dv.getUint32(4, true),
    head = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n))),
    base = b.byteOffset + 8 + n;
  if (head.what !== 'nature-studio/skin@1') throw new Error(`skin: ${head.what}`);
  for (const L of head.levels) {
    const A = L.at,
      U8 = (o, k) => new Uint8Array(b.buffer, base + o, k),
      U16 = (o, k) => new Uint16Array(b.buffer, base + o, k);
    Object.assign(L, {
      pos: new Int16Array(b.buffer, base + A.pos, L.blocks * 3),
      count: U16(A.count, L.blocks),
      mask: U16(A.mask, L.blocks * 256),
      signs: A.signs < A.full ? U16(A.signs, L.blocks * 256) : null,
      full: U8(A.full, Math.ceil((L.nx * L.ny * L.nz) / 8)),
      quad: U8(A.quad, L.verts),
      p: A.p.map((o) => U8(o, L.verts)),
      a: A.a.map((o) => U8(o, L.verts)),
    });
  }
  return head;
}

export const BITS = new Uint8Array(65536);
for (let i = 1; i < 65536; i++) BITS[i] = BITS[i >> 1] + (i & 1);
const UX = [0, 0, 1],
  UY = [1, 0, 0],
  UZ = [0, 1, 0],
  VX = [0, 1, 0],
  VY = [0, 0, 1],
  VZ = [1, 0, 0]; // a quad along axis a has its other cells one step back along u = (a + 1) % 3 and v = (a + 2) % 3

// One level with its points found by place: who draws it and who asks it both start here.
export class SkinGrid {
  constructor(L) {
    this.L = L;
    this.h = L.h;
    this.q = L.h / 255;
    const { nx, ny, nz } = L;
    this.nx = nx;
    this.ny = ny;
    this.nz = nz;
    this.mask = L.mask;
    this.quad = L.quad;
    this.PX = L.p[0];
    this.PY = L.p[1];
    this.PZ = L.p[2];
    this.block = new Int32Array(nx * ny * nz).fill(-1); // -1 air, -2 rock, else which
    if (L.signs) for (let i = 0; i < this.block.length; i++) if ((L.full[i >> 3] >> (i & 7)) & 1) this.block[i] = -2;
    this.base = new Uint32Array(L.blocks + 1);
    this.rank = new Uint16Array(L.blocks * 256);
    for (let b = 0, v = 0; b < L.blocks; b++) {
      this.block[L.pos[b * 3] + nx * (L.pos[b * 3 + 1] + ny * L.pos[b * 3 + 2])] = b;
      this.base[b] = v;
      let r = 0;
      for (let i = b * 256, e = i + 256; i < e; i++) {
        this.rank[i] = r;
        r += BITS[L.mask[i]];
      }
      v += r;
      this.base[b + 1] = v;
    }
  }
  // the vertex of cell (x, y, z), counted from the grid's low corner, or -1
  at(x, y, z) {
    const i = x >> 4,
      j = y >> 4,
      k = z >> 4;
    if (i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz) return -1;
    const b = this.block[i + this.nx * (j + this.ny * k)];
    if (b < 0) return -1;
    const r = b * 256 + (y & 15) + 16 * (z & 15),
      m = this.mask[r],
      t = x & 15;
    return (m >> t) & 1 ? this.base[b] + this.rank[r] + BITS[m & ((1 << t) - 1)] : -1;
  }
  get x0() {
    return this.L.i0 * 16 * this.h;
  }
  get y0() {
    return this.L.j0 * 16 * this.h;
  }
  get z0() {
    return this.L.k0 * 16 * this.h;
  }
  // normals of all vertices, 3 signed bytes each: the mean of the quads round it, by size
  normals() {
    const L = this.L,
      n = new Float32Array(L.verts * 3),
      { h, q } = this,
      [PX, PY, PZ] = L.p;
    for (let b = 0; b < L.blocks; b++) {
      const X = L.pos[b * 3] * 16,
        Y = L.pos[b * 3 + 1] * 16,
        Z = L.pos[b * 3 + 2] * 16;
      let v = this.base[b];
      for (let r = 0; r < 256; r++)
        for (let m = L.mask[b * 256 + r]; m; m &= m - 1, v++) {
          let c = L.quad[v];
          if (!c) continue;
          const x = X + 31 - Math.clz32(m & -m),
            y = Y + (r & 15),
            z = Z + (r >> 4);
          for (let a = 0; a < 3; a++, c = (c / 5) | 0) {
            const t = c % 5;
            if (!t) continue;
            const v1 = this.at(x - UX[a], y - UY[a], z - UZ[a]),
              v2 = this.at(x - UX[a] - VX[a], y - UY[a] - VY[a], z - UZ[a] - VZ[a]),
              v3 = this.at(x - VX[a], y - VY[a], z - VZ[a]),
              s = t < 3 ? 1 : -1;
            // the cross of the two diagonals: twice the quad's area
            const ax = (-UX[a] - VX[a]) * h + (PX[v2] - PX[v]) * q,
              ay = (-UY[a] - VY[a]) * h + (PY[v2] - PY[v]) * q,
              az = (-UZ[a] - VZ[a]) * h + (PZ[v2] - PZ[v]) * q,
              bx = (UX[a] - VX[a]) * h + (PX[v3] - PX[v1]) * q,
              by = (UY[a] - VY[a]) * h + (PY[v3] - PY[v1]) * q,
              bz = (UZ[a] - VZ[a]) * h + (PZ[v3] - PZ[v1]) * q;
            const gx = (ay * bz - az * by) * s,
              gy = (az * bx - ax * bz) * s,
              gz = (ax * by - ay * bx) * s;
            for (const i of [v, v1, v2, v3]) {
              n[i * 3] += gx;
              n[i * 3 + 1] += gy;
              n[i * 3 + 2] += gz;
            }
          }
        }
    }
    const o = new Int8Array(L.verts * 3);
    for (let i = 0; i < n.length; i += 3) {
      const l = 127 / (Math.hypot(n[i], n[i + 1], n[i + 2]) || 1);
      o[i] = Math.round(n[i] * l);
      o[i + 1] = Math.round(n[i + 1] * l);
      o[i + 2] = Math.round(n[i + 2] * l);
    }
    return o;
  }
}

const C = { x: 0, y: 0, z: 0, u: 0, v: 0, w: 0 }; // scratch: the nearest point of a triangle and its three shares
function nearest(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz) {
  const abx = bx - ax,
    aby = by - ay,
    abz = bz - az,
    acx = cx - ax,
    acy = cy - ay,
    acz = cz - az,
    apx = px - ax,
    apy = py - ay,
    apz = pz - az,
    d1 = abx * apx + aby * apy + abz * apz,
    d2 = acx * apx + acy * apy + acz * apz;
  let v, w;
  if (d1 <= 0 && d2 <= 0) {
    v = 0;
    w = 0;
  } else {
    const bpx = px - bx,
      bpy = py - by,
      bpz = pz - bz,
      d3 = abx * bpx + aby * bpy + abz * bpz,
      d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) {
      v = 1;
      w = 0;
    } else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) {
        v = d1 / (d1 - d3);
        w = 0;
      } else {
        const cpx = px - cx,
          cpy = py - cy,
          cpz = pz - cz,
          d5 = abx * cpx + aby * cpy + abz * cpz,
          d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) {
          v = 0;
          w = 1;
        } else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) {
            v = 0;
            w = d2 / (d2 - d6);
          } else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
              w = (d4 - d3) / (d4 - d3 + d5 - d6);
              v = 1 - w;
            } else {
              const k = 1 / (va + vb + vc || 1e-12);
              v = vb * k;
              w = vc * k;
            }
          }
        }
      }
    }
  }
  C.u = 1 - v - w;
  C.v = v;
  C.w = w;
  C.x = ax + abx * v + acx * w;
  C.y = ay + aby * v + acy * w;
  C.z = az + abz * v + acz * w;
  const x = C.x - px,
    y = C.y - py,
    z = C.z - pz;
  return x * x + y * y + z * z;
}

export class Skin extends SkinGrid {
  constructor(data) {
    super(data.levels[0]);
    this.data = data;
    this.nor = this.normals();
    this.best = { a: 0, b: 0, c: 0, u: 0, v: 0, w: 0, x: 0, y: 0, z: 0, up: 0, t: 0 };
    this.ox = this.x0;
    this.oy = this.y0;
    this.oz = this.z0;
  }
  near(x, y, z, r) {
    const L = this.L,
      s = 1 / (16 * this.h),
      i0 = Math.max(0, Math.floor((x - r - this.ox) * s)),
      i1 = Math.min(L.nx - 1, Math.floor((x + r - this.ox) * s)),
      j0 = Math.max(0, Math.floor((y - r - this.oy) * s)),
      j1 = Math.min(L.ny - 1, Math.floor((y + r - this.oy) * s)),
      k0 = Math.max(0, Math.floor((z - r - this.oz) * s)),
      k1 = Math.min(L.nz - 1, Math.floor((z + r - this.oz) * s));
    for (let k = k0; k <= k1; k++)
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) if (this.block[i + L.nx * (j + L.ny * k)] !== -1) return true;
    return false;
  }
  // best holds the answer: the triangle (three vertices, their shares), the point; → its squared distance or 1e9
  quadsOf(v, x, y, z, px, py, pz, d2) {
    const h = this.h,
      q = this.q,
      ox = this.ox,
      oy = this.oy,
      oz = this.oz,
      PX = this.PX,
      PY = this.PY,
      PZ = this.PZ;
    let c = this.quad[v];
    for (let a = 0; a < 3; a++, c = (c / 5) | 0) {
      const t = c % 5;
      if (!t) continue;
      // the box its four cells fill
      const lx = ox + (x - UX[a] - VX[a]) * h,
        ly = oy + (y - UY[a] - VY[a]) * h,
        lz = oz + (z - UZ[a] - VZ[a]) * h,
        hx = ox + (x + 1) * h,
        hy = oy + (y + 1) * h,
        hz = oz + (z + 1) * h,
        ex = px < lx ? lx - px : px > hx ? px - hx : 0,
        ey = py < ly ? ly - py : py > hy ? py - hy : 0,
        ez = pz < lz ? lz - pz : pz > hz ? pz - hz : 0;
      if (ex * ex + ey * ey + ez * ez >= d2) continue;
      const v1 = this.at(x - UX[a], y - UY[a], z - UZ[a]),
        v2 = this.at(x - UX[a] - VX[a], y - UY[a] - VY[a], z - UZ[a] - VZ[a]),
        v3 = this.at(x - VX[a], y - VY[a], z - VZ[a]);
      const x0 = ox + x * h + PX[v] * q,
        y0 = oy + y * h + PY[v] * q,
        z0 = oz + z * h + PZ[v] * q,
        x1 = ox + (x - UX[a]) * h + PX[v1] * q,
        y1 = oy + (y - UY[a]) * h + PY[v1] * q,
        z1 = oz + (z - UZ[a]) * h + PZ[v1] * q;
      const x2 = lx + PX[v2] * q,
        y2 = ly + PY[v2] * q,
        z2 = lz + PZ[v2] * q,
        x3 = ox + (x - VX[a]) * h + PX[v3] * q,
        y3 = oy + (y - VY[a]) * h + PY[v3] * q,
        z3 = oz + (z - VZ[a]) * h + PZ[v3] * q,
        other = !(t & 1);
      let e = other
        ? nearest(px, py, pz, x0, y0, z0, x1, y1, z1, x3, y3, z3)
        : nearest(px, py, pz, x0, y0, z0, x1, y1, z1, x2, y2, z2);
      if (e < d2) {
        d2 = e;
        this.keep(
          v,
          v1,
          other ? v3 : v2,
          other ? x1 - x0 : x1 - x0,
          y1 - y0,
          z1 - z0,
          other ? x3 - x0 : x2 - x0,
          other ? y3 - y0 : y2 - y0,
          other ? z3 - z0 : z2 - z0,
          t < 3,
        );
      }
      e = other
        ? nearest(px, py, pz, x1, y1, z1, x2, y2, z2, x3, y3, z3)
        : nearest(px, py, pz, x0, y0, z0, x2, y2, z2, x3, y3, z3);
      if (e < d2) {
        d2 = e;
        if (other) this.keep(v1, v2, v3, x2 - x1, y2 - y1, z2 - z1, x3 - x1, y3 - y1, z3 - z1, t < 3);
        else this.keep(v, v2, v3, x2 - x0, y2 - y0, z2 - z0, x3 - x0, y3 - y0, z3 - z0, t < 3);
      }
    }
    return d2;
  }
  keep(a, b, c, ux, uy, uz, vx, vy, vz, plus) {
    const o = this.best;
    o.a = a;
    o.b = b;
    o.c = c;
    o.u = C.u;
    o.v = C.v;
    o.w = C.w;
    o.x = C.x;
    o.y = C.y;
    o.z = C.z;
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx,
      l = (plus ? 1 : -1) / (Math.sqrt(x * x + y * y + z * z) || 1);
    o.up = y * l;
    o.fx = x * l;
    o.fz = z * l;
  }
  // from `best` to an answer
  tell(o) {
    const B = this.best,
      N = this.nor,
      A = this.L.a,
      a = B.a * 3,
      b = B.b * 3,
      c = B.c * 3;
    let x = N[a] * B.u + N[b] * B.v + N[c] * B.w,
      y = N[a + 1] * B.u + N[b + 1] * B.v + N[c + 1] * B.w,
      z = N[a + 2] * B.u + N[b + 2] * B.v + N[c + 2] * B.w,
      l = Math.sqrt(x * x + y * y + z * z);
    if (l < 1) {
      x = B.fx;
      y = B.up;
      z = B.fz;
      l = 1;
    }
    o.x = B.x;
    o.y = B.y;
    o.z = B.z;
    o.nx = x / l;
    o.ny = y / l;
    o.nz = z / l;
    o.up = B.up;
    o.hold = (A[3][B.a] * B.u + A[3][B.b] * B.v + A[3][B.c] * B.w) / 255;
    const k = A[2][B.u > B.v ? (B.u > B.w ? B.a : B.c) : B.v > B.w ? B.b : B.c] & 15;
    o.kind = k ? (k === 1 && B.up < 0.35 ? 'rock' : KINDS[k]) : B.up > 0.68 ? 'ledge' : 'rock';
    return o;
  }
  project(x, y, z, o, reach = 0.6) {
    const L = this.L,
      { h, ox, oy, oz } = this,
      s = 1 / h;
    let d2 = reach * reach;
    const i0 = Math.max(0, Math.floor((x - reach - ox) * s)),
      i1 = Math.min(L.nx * 16 - 1, Math.floor((x + reach - ox) * s) + 1),
      j0 = Math.max(0, Math.floor((y - reach - oy) * s)),
      j1 = Math.min(L.ny * 16 - 1, Math.floor((y + reach - oy) * s) + 1),
      k0 = Math.max(0, Math.floor((z - reach - oz) * s)),
      k1 = Math.min(L.nz * 16 - 1, Math.floor((z + reach - oz) * s) + 1),
      was = d2;
    // row by row from the middle out: what is found first shuts out most of the rest
    const fy = (y - oy) * s,
      fz = (z - oz) * s,
      jm = Math.floor(fy + 0.5),
      km = Math.floor(fz + 0.5),
      hh = h * h,
      ba = i0 >> 4,
      bb = i1 >> 4,
      nj = Math.max(jm - j0, j1 - jm) * 2 + 1,
      nk = Math.max(km - k0, k1 - km) * 2 + 1;
    for (let kk = 0; kk <= nk; kk++) {
      const k = kk & 1 ? km - ((kk + 1) >> 1) : km + (kk >> 1);
      if (k < k0 || k > k1) continue;
      const ez = fz < k - 1 ? k - 1 - fz : fz > k + 1 ? fz - k - 1 : 0,
        ez2 = ez * ez * hh;
      if (ez2 >= d2) continue;
      for (let jj = 0; jj <= nj; jj++) {
        const j = jj & 1 ? jm - ((jj + 1) >> 1) : jm + (jj >> 1);
        if (j < j0 || j > j1) continue;
        const ey = fy < j - 1 ? j - 1 - fy : fy > j + 1 ? fy - j - 1 : 0;
        if (ez2 + ey * ey * hh >= d2) continue;
        const row = L.nx * ((j >> 4) + L.ny * (k >> 4)),
          rr = (j & 15) + 16 * (k & 15);
        for (let bi = ba; bi <= bb; bi++) {
          const b = this.block[bi + row];
          if (b < 0) continue;
          const r = b * 256 + rr,
            all = L.mask[r];
          if (!all) continue;
          const xa = bi === ba ? i0 & 15 : 0,
            xb = bi === bb ? i1 & 15 : 15;
          let m = all & ((2 << xb) - 1) & ~((1 << xa) - 1);
          for (; m; m &= m - 1) {
            const low = m & -m,
              v = this.base[b] + this.rank[r] + BITS[all & (low - 1)];
            if (L.quad[v]) d2 = this.quadsOf(v, (bi << 4) + 31 - Math.clz32(low), j, k, x, y, z, d2);
          }
        }
      }
    }
    if (d2 === was) return null;
    this.tell(o);
    const d = Math.sqrt(d2);
    o.d =
      (x - o.x) * o.nx + (y - o.y) * o.ny + (z - o.z) * o.nz < 0 &&
      (x - o.x) * this.best.fx + (y - o.y) * this.best.up + (z - o.z) * this.best.fz < 1e-6
        ? -d
        : d;
    return o;
  }
  bit(x, y, z) {
    const L = this.L,
      i = x >> 4,
      j = y >> 4,
      k = z >> 4;
    if (x < 0 || y < 0 || z < 0 || i >= L.nx || j >= L.ny || k >= L.nz) return 0;
    const b = this.block[i + L.nx * (j + L.ny * k)];
    return b < 0 ? (b === -2 ? 1 : 0) : (L.signs[b * 256 + (y & 15) + 16 * (z & 15)] >> (x & 15)) & 1;
  }
  solid(x, y, z) {
    const s = 1 / this.h,
      i = Math.floor((x - this.ox) * s),
      j = Math.floor((y - this.oy) * s),
      k = Math.floor((z - this.oz) * s),
      L = this.L;
    if (i < 0 || j < 0 || k < 0 || i >= L.nx * 16 || j >= L.ny * 16 || k >= L.nz * 16) return false;
    const b = this.block[(i >> 4) + L.nx * ((j >> 4) + L.ny * (k >> 4))];
    if (b < 0) return b === -2;
    let n = 0;
    for (let c = 0; c < 8; c++) n += this.bit(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2));
    if (n === 0) return false;
    if (n === 8) return true;
    return this.project(x, y, z, SCRATCH, this.h * 1.8) ? SCRATCH.d < 0 : n > 4;
  }
  ray(ax, ay, az, bx, by, bz, o, back = false) {
    const L = this.L,
      h = this.h,
      s = 1 / h,
      X = L.nx * 16,
      Y = L.ny * 16,
      Z = L.nz * 16;
    let x = (ax - this.ox) * s,
      y = (ay - this.oy) * s,
      z = (az - this.oz) * s;
    const dx = (bx - ax) * s,
      dy = (by - ay) * s,
      dz = (bz - az) * s,
      len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-9) return null;
    // the part of the way that lies in the grid, as shares of it
    let t0 = 0,
      t1 = 1;
    for (let a = 0; a < 3; a++) {
      const p = a === 0 ? x : a === 1 ? y : z,
        d = a === 0 ? dx : a === 1 ? dy : dz,
        e = a === 0 ? X : a === 1 ? Y : Z;
      if (Math.abs(d) < 1e-12) {
        if (p < 0 || p >= e) return null;
        continue;
      }
      let u = -p / d,
        v = (e - p) / d;
      if (u > v) {
        const w = u;
        u = v;
        v = w;
      }
      if (u > t0) t0 = u;
      if (v < t1) t1 = v;
    }
    if (t0 >= t1) return null;
    const sx = dx > 0 ? 1 : -1,
      sy = dy > 0 ? 1 : -1,
      sz = dz > 0 ? 1 : -1,
      ix = 1 / Math.max(Math.abs(dx), 1e-12),
      iy = 1 / Math.max(Math.abs(dy), 1e-12),
      iz = 1 / Math.max(Math.abs(dz), 1e-12),
      zx = dx ? 0 : 1,
      zy = dy ? 0 : 1,
      zz = dz ? 0 : 1,
      E = (1e-7 / len) * 10;
    let t = t0 + E;
    for (let guard = 0; guard < 4000 && t < t1; guard++) {
      const px = x + dx * t,
        py = y + dy * t,
        pz = z + dz * t,
        i = Math.floor(px),
        j = Math.floor(py),
        k = Math.floor(pz);
      if (i < 0 || j < 0 || k < 0 || i >= X || j >= Y || k >= Z) return null;
      const b = this.block[(i >> 4) + L.nx * ((j >> 4) + L.ny * (k >> 4))];
      if (b < 0) {
        const ex = sx > 0 ? ((i >> 4) + 1) * 16 - px : px - (i >> 4) * 16,
          ey = sy > 0 ? ((j >> 4) + 1) * 16 - py : py - (j >> 4) * 16,
          ez = sz > 0 ? ((k >> 4) + 1) * 16 - pz : pz - (k >> 4) * 16;
        t += Math.max(0, Math.min((ex + zx) * ix, (ey + zy) * iy, (ez + zz) * iz)) + E;
        continue;
      }
      const u =
        t +
        Math.min(
          (sx > 0 ? i + 1 - px : px - i + zx) * ix,
          (sy > 0 ? j + 1 - py : py - j + zy) * iy,
          (sz > 0 ? k + 1 - pz : pz - k + zz) * iz,
        );
      if ((L.mask[b * 256 + (j & 15) + 16 * (k & 15)] >> (i & 15)) & 1) {
        const hit = this.cellRay(i, j, k, ax, ay, az, bx - ax, by - ay, bz - az, back);
        if (hit < 1.0000001) {
          this.tell(o);
          o.d = hit * len * h;
          return o;
        }
      }
      t = u + E;
    }
    return null;
  }
  // the first of the up to twelve quads that meet in a cell's vertex which the ray goes through (they lie in their four cells) → its share of the way, or 2
  cellRay(i, j, k, ax, ay, az, dx, dy, dz, back) {
    const L = this.L;
    let best = 2;
    for (let a = 0; a < 3; a++)
      for (let e = 0; e < 4; e++) {
        const x = i + (e & 1 ? UX[a] : 0) + (e & 2 ? VX[a] : 0),
          y = j + (e & 1 ? UY[a] : 0) + (e & 2 ? VY[a] : 0),
          z = k + (e & 1 ? UZ[a] : 0) + (e & 2 ? VZ[a] : 0),
          v = this.at(x, y, z);
        if (v < 0) continue;
        const c = L.quad[v],
          t = a === 0 ? c % 5 : a === 1 ? ((c / 5) | 0) % 5 : (c / 25) | 0;
        if (!t) continue;
        best = this.quadRay(v, x, y, z, a, t, ax, ay, az, dx, dy, dz, best, back);
      }
    return best;
  }
  quadRay(v, x, y, z, a, t, ax, ay, az, dx, dy, dz, best, back) {
    const h = this.h,
      q = this.q,
      ox = this.ox,
      oy = this.oy,
      oz = this.oz,
      PX = this.PX,
      PY = this.PY,
      PZ = this.PZ,
      v1 = this.at(x - UX[a], y - UY[a], z - UZ[a]),
      v2 = this.at(x - UX[a] - VX[a], y - UY[a] - VY[a], z - UZ[a] - VZ[a]),
      v3 = this.at(x - VX[a], y - VY[a], z - VZ[a]);
    const x0 = ox + x * h + PX[v] * q,
      y0 = oy + y * h + PY[v] * q,
      z0 = oz + z * h + PZ[v] * q,
      x1 = ox + (x - UX[a]) * h + PX[v1] * q,
      y1 = oy + (y - UY[a]) * h + PY[v1] * q,
      z1 = oz + (z - UZ[a]) * h + PZ[v1] * q;
    const x2 = ox + (x - UX[a] - VX[a]) * h + PX[v2] * q,
      y2 = oy + (y - UY[a] - VY[a]) * h + PY[v2] * q,
      z2 = oz + (z - UZ[a] - VZ[a]) * h + PZ[v2] * q,
      x3 = ox + (x - VX[a]) * h + PX[v3] * q,
      y3 = oy + (y - VY[a]) * h + PY[v3] * q,
      z3 = oz + (z - VZ[a]) * h + PZ[v3] * q,
      plus = t < 3;
    if (t & 1) {
      best = this.triRay(
        v,
        v1,
        v2,
        x0,
        y0,
        z0,
        x1 - x0,
        y1 - y0,
        z1 - z0,
        x2 - x0,
        y2 - y0,
        z2 - z0,
        plus,
        ax,
        ay,
        az,
        dx,
        dy,
        dz,
        best,
        back,
      );
      return this.triRay(
        v,
        v2,
        v3,
        x0,
        y0,
        z0,
        x2 - x0,
        y2 - y0,
        z2 - z0,
        x3 - x0,
        y3 - y0,
        z3 - z0,
        plus,
        ax,
        ay,
        az,
        dx,
        dy,
        dz,
        best,
        back,
      );
    }
    best = this.triRay(
      v,
      v1,
      v3,
      x0,
      y0,
      z0,
      x1 - x0,
      y1 - y0,
      z1 - z0,
      x3 - x0,
      y3 - y0,
      z3 - z0,
      plus,
      ax,
      ay,
      az,
      dx,
      dy,
      dz,
      best,
      back,
    );
    return this.triRay(
      v1,
      v2,
      v3,
      x1,
      y1,
      z1,
      x2 - x1,
      y2 - y1,
      z2 - z1,
      x3 - x1,
      y3 - y1,
      z3 - z1,
      plus,
      ax,
      ay,
      az,
      dx,
      dy,
      dz,
      best,
      back,
    );
  }
  triRay(a, b, c, x, y, z, ux, uy, uz, vx, vy, vz, plus, ax, ay, az, dx, dy, dz, best, back) {
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx,
      s = plus ? 1 : -1,
      det = -(dx * nx + dy * ny + dz * nz);
    if (back ? Math.abs(det) < 1e-12 : det * s < 1e-12) return best;
    const k = 1 / det,
      px = ax - x,
      py = ay - y,
      pz = az - z,
      t = (px * nx + py * ny + pz * nz) * k;
    if (t < -1e-7 || t >= best) return best;
    const ex = py * dz - pz * dy,
      ey = pz * dx - px * dz,
      ez = px * dy - py * dx,
      v = (vx * ex + vy * ey + vz * ez) * k,
      w = -(ux * ex + uy * ey + uz * ez) * k;
    if (v < -1e-5 || w < -1e-5 || v + w > 1.00001) return best;
    const o = this.best,
      l = s / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    o.a = a;
    o.b = b;
    o.c = c;
    o.u = 1 - v - w;
    o.v = v;
    o.w = w;
    o.x = ax + dx * t;
    o.y = ay + dy * t;
    o.z = az + dz * t;
    o.up = ny * l;
    o.fx = nx * l;
    o.fz = nz * l;
    return t;
  }
  floor(x, z, top, bottom, o) {
    return this.ray(x, top, z, x, bottom, z, o);
  }
  walk(o, dx, dy, dz, step) {
    let left = step,
      l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l < 1e-9 || !(step > 0)) return o;
    dx /= l;
    dy /= l;
    dz /= l;
    const T = SCRATCH;
    while (left > 1e-6) {
      const s = Math.min(left, 0.12);
      left -= s;
      let { nx, ny, nz } = o,
        k = dx * nx + dy * ny + dz * nz,
        tx = dx - nx * k,
        ty = dy - ny * k,
        tz = dz - nz * k;
      l = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (l < 1e-6) return o;
      tx /= l;
      ty /= l;
      tz /= l;
      // a little off the rock, on, and back down to it; where the rock falls away, farther in
      const rise = s * 0.45;
      if (!this.project(o.x + tx * s + nx * rise, o.y + ty * s + ny * rise, o.z + tz * s + nz * rise, T, 0.75))
        return null;
      const e = 1 - Math.exp(-s / 0.16);
      let ax = nx + (T.nx - nx) * e,
        ay = ny + (T.ny - ny) * e,
        az = nz + (T.nz - nz) * e;
      l = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
      ax /= l;
      ay /= l;
      az /= l;
      // the direction turns with the normal: the shortest rotation from the old one to the new one
      const c = nx * ax + ny * ay + nz * az,
        rx = ny * az - nz * ay,
        ry = nz * ax - nx * az,
        rz = nx * ay - ny * ax,
        f = (rx * tx + ry * ty + rz * tz) / (1 + Math.max(c, -0.99));
      const qx = tx * c + ry * tz - rz * ty + rx * f,
        qy = ty * c + rz * tx - rx * tz + ry * f,
        qz = tz * c + rx * ty - ry * tx + rz * f;
      o.x = T.x;
      o.y = T.y;
      o.z = T.z;
      o.nx = ax;
      o.ny = ay;
      o.nz = az;
      o.up = T.up;
      o.kind = T.kind;
      o.hold = T.hold;
      o.d = 0;
      dx = qx;
      dy = qy;
      dz = qz;
    }
    o.dx = dx;
    o.dy = dy;
    o.dz = dz;
    return o;
  }
}
const SCRATCH = newHit();
