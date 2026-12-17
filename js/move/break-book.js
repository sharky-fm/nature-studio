// The book of breakdance moves (made by tools/anim/bake_break.py): what the clips are, where ten points of the body are at every
// moment, and for every move that can be asked for the way there from every moment of every other. No DOM; runs in node.
//   await openBook()      once; the private set (assets/private, only where somebody has put it by hand) when it is there, else the free one (assets/break)
//   await openFreeBook()  the free one, always
//   B.moves  B.clips      the JSON's lists;  B.bytes = the GLB with the poses, for js/anim/break.js
//   B.node(clip, t)       the number of a moment;  B.way(move, node) → the moment to go over to now, or -1: go on
// Only loaded by breakdance mode (js/move/break-mode.js), or when another player breaks.
const K = 11,
  W = [2, 2, 1.4, 0.8, 0.8, 1.1, 1.1, 1.1, 1.1, 0.8, 0.8],
  BEAR = [-1, -1, -1, -1, -1, 0, 1, 2, 3, -1, -1],
  TWIN = [0, 1, 2, 4, 3, 6, 5, 8, 7, 10, 9]; // pelvis chest head shoulders hands feet knees; which of them can bear weight
const bytesOf = (b64) => {
  if (typeof Buffer !== 'undefined') {
    const b = Buffer.from(b64, 'base64');
    return new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  }
  const s = atob(b64),
    o = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i);
  return o;
};

export class Book {
  constructor(json, bytes) {
    this.json = json;
    this.bytes = bytes;
    this.hz = json.hz;
    this.private = !!json.private;
    this.clips = json.clips;
    this.moves = json.moves.filter((m) => m.kind !== 'help');
    this.goals = json.moves;
    this.index = new Map(json.clips.map((c, i) => [c.name, i]));
    this.goalOf = new Map(json.moves.map((m, i) => [m.id, i]));
    this.P = new Int16Array(bytesOf(json.nodes).buffer);
    this.bear = bytesOf(json.bear);
    this.n = this.bear.length;
    this.go = new Uint16Array(bytesOf(json.go).buffer);
    this.blend = bytesOf(json.blend);
    this.clipOf = new Uint16Array(this.n);
    for (const [i, c] of this.clips.entries()) {
      c.i = i;
      c.base = c.of || c.name;
      c.mirror = !!c.of;
      this.clipOf.fill(i, c.start, c.start + c.n);
    }
    this.A = new Float64Array(K * 2);
    this.B = new Float64Array(K * 2);
  }
  move(id) {
    return this.goals[this.goalOf.get(id)];
  }
  node(clip, t) {
    const c = this.clips[clip];
    return c.start + Math.max(0, Math.min(c.n - 1, Math.floor(t * this.hz + 1e-4)));
  }
  timeOf(node) {
    return (node - this.clips[this.clipOf[node]].start) / this.hz;
  }
  way(goal, node) {
    const j = this.go[goal * this.n + node];
    return j === 65535 ? -1 : j;
  }
  blendOf(goal, node) {
    return this.blend[goal * this.n + node] / 100;
  }
  // is this moment part of the move?  goals that stand for several moves ('freeze') are any of them
  inside(goal, clip, t) {
    const m = this.goals[goal];
    if (m.of) return m.of.some((id) => this.inside(this.goalOf.get(id), clip, t));
    for (const [name, a, z] of m.at) if (this.index.get(name) === clip && t >= a - 1e-3 && t <= z + 1e-3) return true;
    return false;
  }
  moveAt(clip, t) {
    for (const m of this.moves) if (this.inside(this.goalOf.get(m.id), clip, t)) return m;
    return null;
  }
  // the ten points (m, on the floor of the stage) at a moment of a clip; s: a stage { x, z, yaw } to put them on
  points(clip, t, out, s = null) {
    const c = this.clips[clip],
      f = Math.max(0, Math.min(c.n - 1, t * this.hz)),
      i = Math.floor(f),
      j = c.adv ? i : Math.min(c.n - 1, i + 1),
      u = c.adv ? 0 : f - i,
      a = (c.start + i) * K * 2,
      b = (c.start + j) * K * 2,
      si = s ? Math.sin(s.yaw) : 0,
      co = s ? Math.cos(s.yaw) : 1;
    for (let k = 0; k < K; k++) {
      const x = (this.P[a + k * 2] * (1 - u) + this.P[b + k * 2] * u) / 1000,
        z = (this.P[a + k * 2 + 1] * (1 - u) + this.P[b + k * 2 + 1] * u) / 1000;
      out[k * 2] = s ? s.x + x * co + z * si : x;
      out[k * 2 + 1] = s ? s.z - x * si + z * co : z;
    }
    return out;
  }
  // where the stage of `node` has to stand so that the body goes over to it with the least change, from clip at t on stage s; hands and feet that stay planted count most
  lay(clip, t, s, node, out) {
    const A = this.points(clip, t, this.A, s),
      B = this.points(this.clipOf[node], this.timeOf(node), this.B),
      both = this.bear[this.node(clip, t)] & this.bear[node];
    let w = 0,
      ax = 0,
      az = 0,
      bx = 0,
      bz = 0,
      re = 0,
      im = 0;
    const wt = (k) => W[k] * (BEAR[k] >= 0 && both & (1 << BEAR[k]) ? 4.5 : 1);
    for (let k = 0; k < K; k++) {
      const q = wt(k);
      w += q;
      ax += q * A[k * 2];
      az += q * A[k * 2 + 1];
      bx += q * B[k * 2];
      bz += q * B[k * 2 + 1];
    }
    ax /= w;
    az /= w;
    bx /= w;
    bz /= w;
    for (let k = 0; k < K; k++) {
      const q = wt(k),
        x = A[k * 2] - ax,
        z = A[k * 2 + 1] - az,
        u = B[k * 2] - bx,
        v = B[k * 2 + 1] - bz;
      re += q * (x * u + z * v);
      im += q * (x * v - z * u);
    }
    const yaw = Math.atan2(im, re),
      si = Math.sin(yaw),
      co = Math.cos(yaw);
    out.yaw = yaw;
    out.x = ax - (bx * co + bz * si);
    out.z = az - (-bx * si + bz * co);
    return out;
  }
  // the way the shoulders look (yaw), and the place of the hips, on a stage
  facing(clip, t, s) {
    const P = this.points(clip, t, this.A, s);
    return Math.atan2(-(P[7] - P[9]), P[6] - P[8]);
  }
  hips(clip, t, s, o) {
    const P = this.points(clip, t, this.A, s);
    o.x = P[0];
    o.z = P[1];
    return o;
  }
}

let open = null,
  free = null;
export const giveBook = (b) => {
  open = Promise.resolve(b);
  if (!b.private) free = open;
  return b;
}; // node: the files from the disk
export const giveFreeBook = (b) => {
  free = Promise.resolve(b);
  return b;
}; // node: the free set from the disk, for the slide, without changing the set of breakdance mode
const get = async (dir) => {
  const base = new URL('../../assets/', import.meta.url),
    r = await fetch(new URL(dir + '/break.json', base));
  if (!r.ok) return null;
  const g = await fetch(new URL(dir + '/break.glb', base));
  if (!g.ok) return null;
  return new Book(await r.json(), new Uint8Array(await g.arrayBuffer()));
};
// the free set alone, whatever else there is: the slide downhill is made of its moves (js/anim/slide.js; the private set has no headspin)
export const openFreeBook = () =>
  (free ||= (async () => {
    const b = await get('break');
    if (!b) {
      free = null;
      throw new Error('the breakdance moves could not be loaded');
    }
    return b;
  })());
export const openBook = () =>
  (open ||= (async () => {
    const b = (await get('private').catch(() => null)) || (await openFreeBook());
    if (!b) {
      open = null;
      throw new Error('the breakdance moves could not be loaded');
    }
    return b;
  })());
