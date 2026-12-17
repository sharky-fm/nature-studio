// What one sees of the rollerblades: the skates on a figure, the wooden ramps and the rail, leaves that fly from a stop. Loaded with the mode.
//   dress(sink, performer)      once a frame, after the figure was shown: skates on while he skates, shoes back when not (js/anim/athlete.js)
//   parkMesh(park)              a group for the colliders of js/move/blade-park.js
//   new Leaves(parent)          .burst(at, way, speed, n)  .tick(dt)
import * as THREE from 'three';
import { defineMaterial, mat, newMat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { seeded } from '../clock.js';
import { join, mounts, shoeless, skateParts, WHEEL_R } from './blade-skate.js';

defineMaterial('skate', { type: 'standard', vertexColors: true, roughness: 0.5, metalness: 0.08, shadow: 'both' });
defineMaterial('parkWood', {
  type: 'standard',
  vertexColors: true,
  roughness: 0.86,
  metalness: 0,
  shadow: 'both',
  side: THREE.DoubleSide,
});
defineMaterial('flungLeaf', { type: 'standard', roughness: 0.9, side: THREE.DoubleSide, shadow: 'none' });

// ---------------------------------------------------------------- the skates
let parts = null,
  body = null;
const M4 = new THREE.Matrix4(),
  TURN = new THREE.Matrix4();
const bares = new WeakMap(),
  bare = (g) => {
    let b = bares.get(g);
    if (!b) {
      b = new THREE.BufferGeometry();
      for (const k of Object.keys(g.attributes)) b.setAttribute(k, g.attributes[k]);
      b.setIndex(shoeless(g.index.array, g.attributes.position));
      bares.set(g, b);
    }
    return b;
  }; // once per body
class Skates {
  constructor(sink, rig) {
    this.root = sink.root;
    this.cloth = [];
    sink.root.traverse((o) => {
      if (o.isMesh && o.material === sink.own.get('clothes'))
        this.cloth.push({ o, whole: o.geometry, bare: bare(o.geometry) });
    }); // before the skates hang there
    parts ||= skateParts();
    body ||= join([parts.boot, parts.frame]);
    this.on = null;
    this.feet = mounts(rig).map((m) => {
      const foot = new THREE.Group(),
        cuff = new THREE.Group(),
        material = mat('skate');
      foot.quaternion.copy(m.footQ);
      cuff.quaternion.copy(m.shinQ);
      cuff.position.copy(m.ankle);
      const wheels = new THREE.InstancedMesh(parts.wheel, material, 4);
      for (const o of [new THREE.Mesh(body, material), wheels]) {
        o.frustumCulled = false;
        foot.add(o);
      }
      const c = new THREE.Mesh(parts.cuff, material);
      c.frustumCulled = false;
      cuff.add(c);
      sink.bones[m.foot].add(foot);
      sink.bones[m.shin].add(cuff);
      setShadows(foot);
      setShadows(cuff);
      return { foot, cuff, wheels };
    });
  }
  show(on, feet) {
    if (on !== this.on) {
      this.on = on;
      for (const f of this.feet) f.foot.visible = f.cuff.visible = on;
      for (const c of this.cloth) c.o.geometry = on ? c.bare : c.whole;
    }
    if (on)
      this.feet.forEach((f, i) => {
        TURN.makeRotationX((feet?.[i].spin || 0) % (Math.PI * 2));
        parts.wheels.forEach(([y, z], k) => f.wheels.setMatrixAt(k, M4.copy(TURN).setPosition(0, y, z)));
        f.wheels.instanceMatrix.needsUpdate = true;
      });
  }
}
export function dress(sink, P) {
  const b = P.b,
    on =
      P.key === 'blade' ||
      ((P.key === 'bdslide' || P.key === 'skydive' || P.key === 'chute') && !!(b?.skate || b?.trick?.skates)); // they stay on while he slides on his back, falls or hangs
  if (!sink.own.size || (!on && !sink.skates)) return; // a see-through ghost keeps his shoes
  if (sink.skates?.root !== sink.root) sink.skates = new Skates(sink, P.rig);
  sink.skates.show(on, P.blade?.f); // another person was chosen: a new body, and new skates for it
}
export const SPIN = 1 / WHEEL_R;

// ---------------------------------------------------------------- ramps and rail
const WOOD = [0xa38f74, 0x97836a, 0xac997e, 0x9d8a70, 0x8f7c63]; // boards that have been out in the rain
export function parkMesh(park) {
  const g = new THREE.Group(),
    P = [],
    C = [],
    c = new THREE.Color();
  const quad = (a, b, d, e, colour, k = 1) => {
      c.set(colour).multiplyScalar(k);
      for (const v of [a, b, d, a, d, e]) {
        P.push(...v);
        C.push(c.r, c.g, c.b);
      }
    },
    box = (o, u, v, w, colour) => {
      const at = (i, j, k) => [0, 1, 2].map((n) => o[n] + u[n] * i + v[n] * j + w[n] * k);
      for (const [a, b, d, e] of [
        [
          [0, 0, 0],
          [1, 0, 0],
          [1, 1, 0],
          [0, 1, 0],
        ],
        [
          [0, 0, 1],
          [1, 0, 1],
          [1, 1, 1],
          [0, 1, 1],
        ],
        [
          [0, 0, 0],
          [0, 0, 1],
          [0, 1, 1],
          [0, 1, 0],
        ],
        [
          [1, 0, 0],
          [1, 0, 1],
          [1, 1, 1],
          [1, 1, 0],
        ],
        [
          [0, 1, 0],
          [1, 1, 0],
          [1, 1, 1],
          [0, 1, 1],
        ],
      ])
        quad(at(...a), at(...b), at(...d), at(...e), colour);
    };
  let n = 0;
  for (const o of park) {
    const w = [o.dz, 0, -o.dx],
      d = [o.dx, 0, o.dz]; // to its left when one comes; along it
    if (o.kind === 'ramp') {
      // boards across, one beside the other; a panel on each side down into the ground
      const at = (a, q, y) => [o.x0 + d[0] * a + w[0] * q, y, o.z0 + d[2] * a + w[2] * q],
        H = o.half,
        board = 0.145;
      for (let a = 0; a < o.L - 1e-6; a += board) {
        const b = Math.min(o.L, a + board - 0.006),
          ya = o.y(a),
          yb = o.y(b),
          colour = WOOD[(n = (n * 7 + 3) % 31) % 5];
        quad(at(a, H, ya), at(b, H, yb), at(b, -H, yb), at(a, -H, ya), colour);
        for (const s of [1, -1]) {
          const low = Math.min(o.ya, o.yb) - 0.15,
            e = Math.min(o.L, a + board),
            q = s * (H - 0.02);
          quad(at(a, q, low), at(e, q, low), at(e, q, o.y(e) - 0.025), at(a, q, ya - 0.025), 0x6f5f4c);
          quad(
            at(a, s * H, ya),
            at(e, s * H, o.y(e)),
            at(e, s * H, o.y(e) - 0.03),
            at(a, s * H, ya - 0.03),
            colour,
            0.8,
          );
        }
      }
    } else {
      // the rail: a beam on posts
      const t = 0.1,
        at = (a, y) => [o.ax + d[0] * a - (w[0] * t) / 2, y, o.az + d[2] * a - (w[2] * t) / 2],
        rise = (o.yb - o.ya) / o.L;
      box(
        at(0, o.ya + o.r - 0.09),
        w.map((x) => x * t),
        [0, 0.09, 0],
        [d[0] * o.L, rise * o.L, d[2] * o.L],
        0x9c886c,
      );
      for (const a of [0.25, o.L / 2 - 0.04, o.L - 0.33]) {
        const y = o.ya + rise * a + o.r - 0.09;
        box(
          at(a, y - 0.5),
          w.map((x) => x * t),
          [0, 0.5, 0],
          d.map((x) => x * 0.08),
          0x6b5a46,
        );
        box(
          [at(a, 0)[0] - w[0] * 0.17, y - o.h + 0.06, at(a, 0)[2] - w[2] * 0.17],
          w.map((x) => x * 0.44),
          [0, 0.07, 0],
          d.map((x) => x * 0.08),
          0x6b5a46,
        );
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  geo.computeVertexNormals();
  g.add(new THREE.Mesh(geo, newMat('parkWood')));
  return setShadows(g);
}

// ---------------------------------------------------------------- leaves and crumbs
const MANY = 180,
  COLOURS = [0xb08a4c, 0x8a683c, 0xc79a4e, 0x7a6038, 0x97944c, 0xb5683a],
  Q = new THREE.Quaternion(),
  V = new THREE.Vector3(),
  S3 = new THREE.Vector3(),
  AX = new THREE.Vector3();
export class Leaves {
  constructor(parent) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, -1, 0.55, 0.12, 0, 0, 0, 1, -0.55, 0.12, 0], 3),
    );
    geo.setIndex([0, 2, 1, 0, 3, 2]);
    geo.computeVertexNormals();
    this.m = new THREE.InstancedMesh(geo, newMat('flungLeaf'), MANY);
    this.m.frustumCulled = false;
    this.m.count = 0;
    this.rand = seeded(11);
    this.list = [];
    this.parent = parent;
    parent.add(this.m);
    const c = new THREE.Color();
    for (let i = 0; i < MANY; i++) this.m.setColorAt(i, c.set(COLOURS[i % COLOURS.length]));
  }
  // from `at`, the way he slides (a yaw) and to both sides of it
  burst(at, way, speed, n, floor) {
    const R = this.rand;
    for (let i = 0; i < n; i++) {
      const a = way + (R() - 0.5) * 1.5,
        v = speed * (0.25 + 0.6 * R());
      this.list.push({
        x: at.x + (R() - 0.5) * 0.4,
        y: at.y + 0.03,
        z: at.z + (R() - 0.5) * 0.4,
        vx: Math.sin(a) * v,
        vy: 0.8 + R() * (0.9 + speed * 0.28),
        vz: Math.cos(a) * v,
        t: 0,
        T: 0.9 + R() * 0.9,
        s: 0.026 + R() * 0.03,
        a: R() * 6,
        w: (R() - 0.5) * 22,
        ax: R() - 0.5,
        az: R() - 0.5,
        floor: floor ?? at.y,
      });
    }
    while (this.list.length > MANY) this.list.shift();
  }
  tick(dt) {
    if (!this.list.length) {
      if (this.m.count) this.m.count = 0;
      return;
    }
    this.list = this.list.filter((p) => (p.t += dt) < p.T);
    this.list.forEach((p, i) => {
      const k = Math.exp(-2.6 * dt);
      p.vx *= k;
      p.vz *= k;
      p.vy = p.vy * k - 6.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < p.floor + 0.015) {
        p.y = p.floor + 0.015;
        p.vx *= 0.8;
        p.vz *= 0.8;
        p.vy = 0;
        p.w *= 0.8;
      }
      p.a += p.w * dt;
      const s = p.s * Math.min(1, (p.T - p.t) / 0.25);
      this.m.setMatrixAt(
        i,
        M4.compose(V.set(p.x, p.y, p.z), Q.setFromAxisAngle(AX.set(p.ax, 0.5, p.az).normalize(), p.a), S3.setScalar(s)),
      );
    });
    this.m.count = this.list.length;
    this.m.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    this.parent.remove(this.m);
    this.m.geometry.dispose();
    this.m.material.dispose();
    this.m.dispose();
  }
}
