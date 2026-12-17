// What is drawn around the body: its contact shadow, dust, the ropes (hanging, and the one in the hands), the ring on a
// rope in reach, the landing marker, and the path of a replayed run. Meshes only; nothing here is read by the rules.
import * as THREE from 'three';
import { ContactShadow, DustPool } from '../character.js';
import { fromData } from './common.js';
import { dustFor } from './dust.js';
import { seeded } from '../clock.js';
import { disposeTree } from '../render/dispose.js';
import { CLASSIC } from '../ui/flags.js';

const UP = new THREE.Vector3(0, 1, 0);
// a 3D cylinder rope segment between two points
const ROPE_GEO = new THREE.CylinderGeometry(0.026, 0.026, 1, 7);
ROPE_GEO.translate(0, 0.5, 0);
const ROPE_MAT = new THREE.MeshStandardMaterial({ color: 0xe8d4ae, roughness: 0.88 });
const TAIL = CLASSIC.value ? 0 : 0.13; // m: a rope in the hands goes on through them, to just below the lower one (further down is his head)
function updateRopeMesh(mesh, A, B, more = 0) {
  const d = new THREE.Vector3().subVectors(B, A);
  const len = Math.max(0.01, d.length());
  mesh.position.copy(A);
  mesh.scale.set(1, len + more, 1);
  mesh.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / len));
}

// A line of spider mode. It shoots out, and when he lets go its end drops away behind him. web: body.web of js/move/web.js, or null
export class WebLine {
  constructor(parent) {
    this.line = new THREE.Mesh(ROPE_GEO, new THREE.MeshBasicMaterial({ color: 0xf1f5f2, transparent: true }));
    this.knot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), this.line.material);
    this.line.frustumCulled = false;
    this.parent = parent;
    parent.add(this.line, this.knot);
    this.a = new THREE.Vector3();
    this.h = new THREE.Vector3();
    this.tip = new THREE.Vector3();
    this.hide();
  }
  hide() {
    this.gone = 9;
    this.line.visible = this.knot.visible = false;
  }
  update(web, palm, dt) {
    const W = this;
    if (web) {
      W.a.copy(web.a);
      W.h.copy(palm);
      W.tip.lerpVectors(W.h, W.a, Math.min(1, web.age / 0.11 + 0.15));
      W.gone = 0;
      W.line.material.opacity = 0.95;
    } else {
      if (W.gone > 0.45) return;
      W.gone += dt;
      W.h.lerp(W.a, 1 - Math.exp(-5 * dt));
      W.h.y -= 5 * dt;
      W.tip.copy(W.a);
      W.line.material.opacity = 0.95 * Math.max(0, 1 - W.gone / 0.45);
    }
    W.line.visible = W.knot.visible = W.gone < 0.45;
    if (!W.line.visible) return;
    updateRopeMesh(W.line, W.h, W.tip);
    const far = 0.5 + Math.min(1, W.h.distanceTo(W.tip) / 30) * 0.4;
    W.line.scale.x = W.line.scale.z = far;
    W.knot.position.copy(W.tip);
  }
  dispose() {
    this.parent.remove(this.line, this.knot);
    this.line.material.dispose();
    this.knot.geometry.dispose();
  }
}

export class Effects {
  // events: js/move/events.js, which raise the dust; T(): the profile in use
  constructor(parent, events, T) {
    this.shadow = new ContactShadow(parent);
    this.dust = new DustPool(parent, 40, seeded(7));
    events?.on('*', (e) => {
      const d = dustFor(e, T());
      if (d) this.dust.burst(...d);
    });
    this.ropeLine = new THREE.Mesh(ROPE_GEO, ROPE_MAT);
    this.ropeLine.visible = false;
    parent.add(this.ropeLine);
    this.ropesGroup = new THREE.Group();
    parent.add(this.ropesGroup);
    this.ropeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.045, 8, 24).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x46e4ca, transparent: true, opacity: 0.85, depthTest: false }),
    );
    this.ropeRing.renderOrder = 9;
    this.ropeRing.visible = false;
    parent.add(this.ropeRing);
    this.pathGroup = new THREE.Group();
    parent.add(this.pathGroup);
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.36, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false }),
    );
    this.marker.renderOrder = 8;
    this.marker.visible = false;
    parent.add(this.marker);
  }
  noBody() {
    this.shadow.update(0, 0, 0, 0, false);
    this.ropeRing.visible = false;
    this.web?.hide();
  }

  // one hanging rope per swing of the world, in its order
  buildRopes(swings) {
    this.ropesGroup.clear();
    for (const s of swings) {
      const m = new THREE.Mesh(ROPE_GEO, ROPE_MAT);
      updateRopeMesh(m, s.top, s.top.clone().add(new THREE.Vector3(0, -s.L, 0)));
      m.visible = s.own !== 'trapeze'; // a trapeze draws its own two ropes and its bar (js/world/circus-look.js)
      this.ropesGroup.add(m);
    }
  }
  // while the body swings, its rope runs to the hands instead of hanging; b = the body as it is drawn (js/move/view.js)
  updateRopes(b, swings) {
    const held = b.state === 'swing' ? b.swing.s : null;
    this.ropeLine.visible = !!held && held.own !== 'trapeze';
    if (held) updateRopeMesh(this.ropeLine, held.top, b.hands, TAIL);
    swings.forEach((s, k) => {
      const l = this.ropesGroup.children[k];
      if (l) l.visible = s.own !== 'trapeze' && s.compId !== (held ? held.compId : null);
    });
  }
  // the line of spider mode: from the palm to the tree
  updateWeb(web, palm, dt) {
    if (web || this.web) (this.web ||= new WebLine(this.ropeLine.parent)).update(web, palm, dt);
  }
  ghostRope(grip) {
    // the rope a ghost swings on, to its hands: { top, hands } or null
    if (!grip) {
      if (this.ghostLine) this.ghostLine.visible = false;
      return;
    }
    if (!this.ghostLine) {
      this.ghostLine = new THREE.Mesh(ROPE_GEO, ROPE_MAT);
      this.ropeLine.parent.add(this.ghostLine);
    }
    this.ghostLine.visible = true;
    updateRopeMesh(this.ghostLine, grip.top, grip.hands, TAIL);
  }
  updateRing(near, t) {
    // the glowing grab ring at the end of the rope in reach (world.ropeInReach), or none
    this.ropeRing.visible = !!near;
    if (!near) return;
    this.ropeRing.position.set(near.s.top.x, near.s.top.y - near.s.L + 0.15, near.s.top.z);
    this.ropeRing.scale.setScalar(1 + 0.15 * Math.sin(t * 8));
  }
  updateMarker(P, t) {
    // where a jump comes down (rules.pred)
    const m = this.marker;
    if (!P || (P.pre && !P.top)) {
      m.visible = false;
      return;
    } // before a jump, only when it would land on something
    m.visible = true;
    m.position.copy(P.p).add(new THREE.Vector3(0, 0.04, 0));
    m.material.color.set(P.top ? 0x8fd694 : 0xffffff);
    m.material.opacity = P.pre ? 0.45 : 0.9;
    const s = P.pre ? 0.8 : 1 + 0.25 * Math.sin(t * 12);
    m.scale.set(s, 1, s);
  }
  clearPath() {
    disposeTree(this.pathGroup);
    this.pathGroup.clear();
  }
  drawPath(run) {
    this.clearPath();
    const pts = run.frames.map((f) => fromData(f, 1).add(new THREE.Vector3(0, 0.08, 0)));
    if (pts.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(pts);
    this.pathGroup.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(curve, Math.min(800, pts.length * 2), 0.045, 5, false),
        new THREE.MeshBasicMaterial({ color: 0xc8a2ff, transparent: true, opacity: 0.8 }),
      ),
    );
  }
}
