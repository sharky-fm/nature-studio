// A simple squirrel of a few round pieces, put together from b.sq alone: what one gets when the files of the true one (js/anim/squirrel.js) cannot be had. The face of js/anim/interface.js.
import * as THREE from 'three';
import { registerAnimator } from '../anim/interface.js';

const MAT = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }),
  V = () => new THREE.Vector3(),
  Y = new THREE.Vector3(0, 1, 0),
  Q = new THREE.Quaternion();
export class PlainSquirrel {
  constructor(parent) {
    this.fig = { group: new THREE.Group() };
    this.ghost = { group: new THREE.Group() };
    this.fig.group.visible = this.ghost.group.visible = false;
    parent.add(this.fig.group, this.ghost.group);
    this.legLength = 0.12;
    this.ready = Promise.resolve(true);
    const m = [MAT(0x7a7064), MAT(0x96704e), MAT(0x5a5249), MAT(0xc4bcae)],
      rod = (r, l, k) => {
        const o = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 4, 10), m[k]);
        this.fig.group.add(o);
        return o;
      };
    this.trunk = rod(0.034, 0.09, 0);
    this.head = rod(0.021, 0.03, 1);
    this.tail = [0, 1, 2, 3, 4].map((i) => rod(0.018 + 0.006 * Math.sin(i * 0.8), 0.04, 2));
    this.legs = [0, 1, 2, 3].map(() => rod(0.007, 0.04, 3));
    this.a = this.b = null;
  }
  snap(b) {
    const q = b.sq,
      c = (o) => V().set(o.x, o.y, o.z);
    return {
      p: b.pos.clone(),
      up: c(q.up),
      face: c(q.face),
      lift: q.lift || 0,
      gait: q.gait,
      foot: q.foot.map((f) => ({ on: f.on, p: c(f) })),
    };
  }
  update(b, { snap = false } = {}) {
    if (!b.sq) return;
    this.a = snap ? null : this.b;
    this.b = this.snap(b);
    this.a ||= this.b;
  }
  lay(o, a, b) {
    o.position.addVectors(a, b).multiplyScalar(0.5);
    const d = b.clone().sub(a),
      l = d.length() || 1;
    o.quaternion.copy(Q.setFromUnitVectors(Y, d.divideScalar(l)));
  }
  draw(alpha = 1) {
    const { a, b } = this;
    if (!b) return;
    const p = a.p.clone().lerp(b.p, alpha),
      u = a.up.clone().lerp(b.up, alpha).normalize(),
      f = a.face.clone().lerp(b.face, alpha).normalize(),
      s = V().crossVectors(f, u),
      sit = b.gait === 'sit',
      low = b.gait === 'cling' || b.gait === 'fall' ? 0.026 : 0.037,
      h = low + a.lift + (b.lift - a.lift) * alpha,
      at = (x, y, z = 0) =>
        p
          .clone()
          .addScaledVector(f, x)
          .addScaledVector(u, y + h)
          .addScaledVector(s, z);
    this.at = p.clone().addScaledVector(u, h);
    this.eye = at(sit ? 0.03 : 0.1, sit ? 0.11 : 0.02);
    if (sit) {
      this.lay(this.trunk, at(-0.05, 0), at(-0.01, 0.07));
      this.lay(this.head, at(0.015, 0.115), at(0.035, 0.112));
    } else {
      this.lay(this.trunk, at(-0.055, 0), at(0.04, 0.004));
      this.lay(this.head, at(0.085, 0.022), at(0.115, 0.012));
    }
    let t = at(-0.09, 0);
    const flag = sit || b.gait === 'cling';
    this.tail.forEach((o, i) => {
      const w = flag ? -0.6 + i * 0.75 : 0.35 + i * 0.05,
        n = t
          .clone()
          .addScaledVector(f, -0.045 * Math.cos(w))
          .addScaledVector(u, 0.045 * Math.sin(w));
      this.lay(o, t, n);
      t = n;
    });
    this.legs.forEach((o, i) => {
      const r = i < 2 ? at(0.05, -0.012, i % 2 ? 0.02 : -0.02) : at(-0.045, -0.01, i % 2 ? 0.024 : -0.024),
        k = b.foot[i];
      this.lay(
        o,
        r,
        k.on
          ? k.p
          : r
              .clone()
              .addScaledVector(f, i < 2 ? 0.05 : -0.05)
              .addScaledVector(u, -0.015),
      );
    });
  }
  anchor(name) {
    return (name === 'eyes' || name === 'head' ? this.eye : this.at)?.clone() || V();
  }
  joints() {
    return {};
  }
  updateGhost() {}
  dispose() {
    this.fig.group.removeFromParent();
    this.ghost.group.removeFromParent();
    this.fig.group.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  }
}
registerAnimator('squirrel-plain', (parent) => new PlainSquirrel(parent));
