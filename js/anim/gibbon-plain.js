// The simplest gibbon on the screen: capsules on the joints of js/move/gibbon-pose.js. Registered as 'gibbon-plain'; shown when the real
// figure (js/anim/gibbon.js, 'gibbon') cannot be loaded. What the methods mean: js/anim/interface.js.
import * as THREE from 'three';
import { registerAnimator } from './interface.js';
import { GibbonPose, BONES } from '../move/gibbon-pose.js';

const ANCHOR = {
    pelvis: 'hips',
    chest: 'chest',
    head: 'head',
    eyes: 'head',
    lHand: 'lHa',
    rHand: 'rHa',
    lFoot: 'lFt',
    rFoot: 'rFt',
  },
  A = new THREE.Vector3(),
  B = new THREE.Vector3(),
  UP = new THREE.Vector3(0, 1, 0);
export class PlainGibbon {
  constructor(parent) {
    this.pose = new GibbonPose();
    this.alpha = 1;
    this.legLength = 0.45;
    this.now = null;
    this.was = null;
    this.fig = { group: new THREE.Group() };
    this.ghost = { group: new THREE.Group() };
    for (const f of [this.fig, this.ghost]) {
      f.group.visible = false;
      parent.add(f.group);
    }
    const coat = new THREE.MeshStandardMaterial({ color: 0x3a332c, roughness: 0.95 }),
      skin = new THREE.MeshStandardMaterial({ color: 0x1d1a18, roughness: 0.8 });
    this.mats = [coat, skin];
    this.parts = BONES.map(([a, b, r]) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 8, 1, true).translate(0, 0.5, 0), coat),
        j = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), /(Ha|Ft)$/.test(b) ? skin : coat);
      m.castShadow = j.castShadow = true;
      this.fig.group.add(m, j);
      return { a, b, m, j };
    });
    this.skull = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 10), coat);
    this.face = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), skin);
    this.skull.castShadow = true;
    this.fig.group.add(this.skull, this.face);
  }
  update(b, { dt = 1 / 60, snap = false } = {}) {
    if (!b.gib) return;
    this.was = snap ? null : this.now;
    const J = this.pose.step(b, dt, snap);
    this.now = Object.fromEntries(Object.entries(J).map(([k, v]) => [k, new THREE.Vector3(v.x, v.y, v.z)]));
    this.way = b.gib.way;
    this.alpha = 1;
  }
  at(k, o) {
    return this.alpha < 1 && this.was ? o.lerpVectors(this.was[k], this.now[k], this.alpha) : o.copy(this.now[k]);
  }
  draw(alpha = 1) {
    if (!this.now) return;
    this.alpha = alpha;
    for (const p of this.parts) {
      this.at(p.a, A);
      this.at(p.b, B);
      p.m.position.copy(A);
      p.j.position.copy(B);
      B.sub(A);
      const d = B.length() || 1e-3;
      p.m.scale.set(1, d, 1);
      p.m.quaternion.setFromUnitVectors(UP, B.multiplyScalar(1 / d));
    }
    this.at('head', A);
    this.skull.position.copy(A);
    this.face.position.set(A.x + Math.sin(this.way) * 0.05, A.y - 0.01, A.z + Math.cos(this.way) * 0.05);
  }
  anchor(name) {
    const k = ANCHOR[name];
    if (!k) throw new Error(`no anchor "${name}"`);
    return this.now ? this.at(k, new THREE.Vector3()) : new THREE.Vector3();
  }
  joints() {
    const n = this.now;
    return n && { ...n, pelvis: n.hips };
  }
  updateGhost() {
    this.ghost.group.visible = false;
  }
  firstPerson(on) {
    this.skull.visible = this.face.visible = !on;
  }
  dispose() {
    this.fig.group.removeFromParent();
    this.ghost.group.removeFromParent();
    for (const p of this.parts) {
      p.m.geometry.dispose();
      p.j.geometry.dispose();
    }
    for (const o of [this.skull, this.face]) o.geometry.dispose();
    for (const m of this.mats) m.dispose();
  }
}
registerAnimator('gibbon-plain', (parent) => new PlainGibbon(parent));
