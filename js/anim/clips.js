// The movement clips (assets/anim/athlete-clips.glb, clips.json) as plain numbers, read the same way in node and in the
// page: no GLTFLoader, no mixer. A clip is unpacked at its first use.
//
//   const C = new ClipSet(glbBytes, clipsJson, rig);
//   C.sample('jump_run', t, pose, mirrored)      a one-shot or a loop at time t (loops go round)
//   C.at('walk', phase, pose)                    a loop at a share of its cycle: equal phase = the same moment of a stride
//   C.info.walk                                  { duration, speed, contacts, root, ... } from clips.json, plus cycle (m per loop)
//   C.add(glb2, json2); C.has('rope_swing')      a second pack (Mesh2Motion's, fetched later): ask before using one of its clips
import { qlerp, clamp } from './quat.js';

export class ClipSet {
  constructor(glb, json, rig) {
    this.rig = rig;
    this.ready = new Map();
    this.twin = null;
    this.anims = new Map();
    this.info = {};
    this.add(glb, json);
  }
  // another pack of clips for the same skeleton (assets/anim/m2m-clips.glb): its clips are there from now on, by their names
  add(glb, json) {
    const bytes = glb instanceof Uint8Array ? glb : new Uint8Array(glb),
      view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0, true) !== 0x46546c67) throw new Error('the clips are not a GLB file');
    const len = view.getUint32(12, true),
      G = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + len))),
      pack = { G, view, bin: 28 + len, bone: G.nodes.map((n) => this.rig.names.indexOf(n.name)) };
    this.packs ||= [];
    this.packs.push(pack);
    if (!this.G) Object.assign(this, pack); // the first pack, as before
    for (const a of G.animations) this.anims.set(a.name, { a, pack });
    for (const [name, c] of Object.entries(json.clips))
      this.info[name] = { ...c, name, cycle: c.loop ? (c.speed || 0) * c.duration : 0 };
    return this;
  }
  has(name) {
    return this.anims.has(name);
  }
  numbers(i, pack = this) {
    const a = pack.G.accessors[i],
      v = pack.G.bufferViews[a.bufferView],
      n = a.count * { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type],
      o = pack.bin + (v.byteOffset || 0) + (a.byteOffset || 0),
      out = new Float32Array(n);
    for (let k = 0; k < n; k++)
      out[k] =
        a.componentType === 5126
          ? pack.view.getFloat32(o + k * 4, true)
          : Math.max(-1, pack.view.getInt16(o + k * 2, true) / 32767);
    return out;
  }
  // → { n frames, fps, r [n * bones * 4], p [n * 3] }: every bone at the same even times, neighbours on the same side of the sphere
  unpack(name) {
    const A = this.anims.get(name);
    if (!A) throw new Error(`no clip "${name}"`);
    const { a, pack } = A,
      rig = this.rig,
      ch = a.channels.map((c) => ({
        bone: pack.bone[c.target.node],
        path: c.target.path,
        t: this.numbers(a.samplers[c.sampler].input, pack),
        v: this.numbers(a.samplers[c.sampler].output, pack),
      }));
    const full = ch.reduce((m, c) => (c.t.length > m.t.length ? c : m)),
      n = full.t.length,
      T = full.t[n - 1],
      fps = n > 1 ? (n - 1) / T : 30,
      r = new Float32Array(n * rig.n * 4),
      p = new Float32Array(n * 3);
    for (let f = 0; f < n; f++) {
      r.set(rig.restR, f * rig.n * 4);
      p.set(rig.restT.subarray(3, 6), f * 3);
    }
    for (const c of ch) {
      if (c.bone < 0) continue;
      for (let f = 0, k = 0; f < n; f++) {
        const t = f / fps;
        while (k < c.t.length - 2 && c.t[k + 1] <= t + 1e-6) k++;
        const e = Math.min(k + 1, c.t.length - 1),
          u = clamp((t - c.t[k]) / (c.t[e] - c.t[k] || 1), 0, 1);
        if (c.path === 'rotation') {
          const o = (f * rig.n + c.bone) * 4;
          qlerp(r, o, c.v, k * 4, c.v, e * 4, u);
          const b = f ? o - rig.n * 4 : -1,
            d = b < 0 ? r[o + 3] + 1e-9 : r[o] * r[b] + r[o + 1] * r[b + 1] + r[o + 2] * r[b + 2] + r[o + 3] * r[b + 3];
          if (d < 0) for (let j = 0; j < 4; j++) r[o + j] *= -1;
        } else if (c.path === 'translation' && c.bone === 1)
          for (let j = 0; j < 3; j++) p[f * 3 + j] = c.v[k * 3 + j] + (c.v[e * 3 + j] - c.v[k * 3 + j]) * u;
      }
    }
    return { name, n, fps, T, r, p };
  }
  get(name) {
    let c = this.ready.get(name);
    if (!c) this.ready.set(name, (c = this.unpack(name)));
    return c;
  }
  sample(name, t, out, mirrored = false) {
    const c = this.get(name),
      I = this.info[name],
      N = this.rig.n * 4,
      x = (I.loop ? ((t % c.T) + c.T) % c.T : clamp(t, 0, c.T)) * c.fps,
      f = Math.min(c.n - 1, Math.floor(x)),
      g = Math.min(c.n - 1, f + 1),
      u = x - f;
    const to = mirrored ? (this.twin ||= { r: new Float64Array(N), p: new Float64Array(3) }) : out,
      r = to.r,
      A = f * N,
      B = g * N,
      s = 1 - u;
    for (let i = 0; i < N; i += 4) {
      // neighbours are close: straight between them
      const a = c.r[A + i] * s + c.r[B + i] * u,
        b = c.r[A + i + 1] * s + c.r[B + i + 1] * u,
        d = c.r[A + i + 2] * s + c.r[B + i + 2] * u,
        w = c.r[A + i + 3] * s + c.r[B + i + 3] * u,
        k = 1 / Math.sqrt(a * a + b * b + d * d + w * w);
      r[i] = a * k;
      r[i + 1] = b * k;
      r[i + 2] = d * k;
      r[i + 3] = w * k;
    }
    for (let j = 0; j < 3; j++) to.p[j] = c.p[f * 3 + j] * s + c.p[g * 3 + j] * u;
    if (mirrored) this.rig.mirror(to, out);
    return out;
  }
  at(name, phase, out, mirrored = false) {
    return this.sample(name, (phase - Math.floor(phase)) * this.get(name).T, out, mirrored);
  }
  // where the root of a one-shot is at time t → [x, z, yaw]
  root(name, t) {
    const R = this.info[name].root;
    if (!R) return [0, 0, 0];
    const x = clamp(t * R.fps, 0, R.x.length - 1),
      i = Math.min(R.x.length - 2, Math.floor(x)),
      u = x - i,
      at = (a) => (a ? a[i] + (a[i + 1] - a[i]) * u : 0);
    return [at(R.x), at(R.z), at(R.yaw)];
  }
}

// Several poses into one, by weight: add each, then finish
export class Mixer {
  constructor(rig) {
    this.n = rig.n * 4;
    this.r = new Float64Array(this.n);
    this.p = new Float64Array(3);
    this.w = 0;
  }
  begin() {
    this.r.fill(0);
    this.p.fill(0);
    this.w = 0;
    return this;
  }
  add(P, w) {
    const a = this.r,
      b = P.r,
      first = this.w === 0;
    for (let i = 0; i < this.n; i += 4) {
      const k = !first && a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3] < 0 ? -w : w;
      a[i] += b[i] * k;
      a[i + 1] += b[i + 1] * k;
      a[i + 2] += b[i + 2] * k;
      a[i + 3] += b[i + 3] * k;
    }
    for (let j = 0; j < 3; j++) this.p[j] += P.p[j] * w;
    this.w += w;
    return this;
  }
  finish(out) {
    const a = this.r,
      o = out.r;
    for (let i = 0; i < this.n; i += 4) {
      const k = 1 / (Math.sqrt(a[i] * a[i] + a[i + 1] * a[i + 1] + a[i + 2] * a[i + 2] + a[i + 3] * a[i + 3]) || 1);
      o[i] = a[i] * k;
      o[i + 1] = a[i + 1] * k;
      o[i + 2] = a[i + 2] * k;
      o[i + 3] = a[i + 3] * k;
    }
    for (let j = 0; j < 3; j++) out.p[j] = this.p[j] / this.w;
    return out;
  }
}
