// What one sees of the wingsuit: cloth from each wrist along the arm to the side of the body down to the hip, and between the legs
// from the crotch to both ankles, taut and a little bellied out by the air, flapping at its trailing edges. It grows out as the
// suit spreads (body.trick.suit, js/move/wingsuit.js) and goes back when it folds.
//   dress(sink, performer)      once a frame after the figure was shown (js/anim/athlete.js); nothing while there is no suit
// Reads only the bones of the drawn body and body.trick, so another player's copy of him wears it too.
import * as THREE from 'three';
import { defineMaterial, newMat } from '../render/materials.js';

defineMaterial('suitCloth', {
  type: 'standard',
  vertexColors: true,
  roughness: 0.62,
  metalness: 0,
  side: THREE.DoubleSide,
  shadow: 'both',
});

// one wing: a strip of cloth between two lines of points (the leading edge on the limb, the trailing edge on the body), N pieces long
const N = 6;
const ORANGE = new THREE.Color('#f05a1a'),
  DARK = new THREE.Color('#1c1d22'),
  EDGE = new THREE.Color('#f2e9dc');
const V = () => new THREE.Vector3();
const P = Array.from({ length: 12 }, V),
  A = V(),
  B = V(),
  C = V(),
  D = V(),
  UPV = V();

class Suit {
  constructor(sink, rig) {
    this.root = sink.root;
    this.sink = sink;
    this.rig = rig;
    // three strips (left arm, right arm, legs), each (N + 1) x 3 points: leading edge, middle (bellied), trailing edge
    const n = 3 * (N + 1) * 3;
    this.pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3),
      idx = [];
    for (let w = 0; w < 3; w++)
      for (let i = 0; i <= N; i++)
        for (let r = 0; r < 3; r++) {
          const k = (w * (N + 1) + i) * 3 + r,
            c = r === 0 ? EDGE : w < 2 && i > N / 2 ? DARK : ORANGE;
          col.set([c.r, c.g, c.b], k * 3);
          if (i < N && r < 2) idx.push(k, k + 3, k + 1, k + 1, k + 3, k + 4);
        }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, newMat('suitCloth'));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.name = 'wingsuit';
    sink.group.add(this.mesh);
    this.mesh.visible = false;
  }
  bone(name, out) {
    return this.sink.bones[this.rig.b[name]].getWorldPosition(out);
  }
  // a strip from the line a0 → a1 (the limb) to b0 → b1 (the body), bellied by `belly` m along `up`, flapping at its edge
  strip(w, a0, a1, b0, b1, open, belly, t) {
    for (let i = 0; i <= N; i++) {
      const u = i / N,
        k = (w * (N + 1) + i) * 3;
      A.lerpVectors(a0, a1, u);
      B.lerpVectors(b0, b1, u);
      B.lerp(A, 1 - open); // folded: the cloth lies on the limb
      C.lerpVectors(A, B, 0.5).addScaledVector(
        UPV,
        belly * open * Math.sin(u * Math.PI) * (0.9 + 0.1 * Math.sin(t * 31 + i)),
      );
      D.copy(B).addScaledVector(UPV, 0.03 * open * Math.sin(t * 43 + i * 1.7));
      this.pos.set([A.x, A.y, A.z, C.x, C.y, C.z, D.x, D.y, D.z], k * 3);
    }
  }
  show(P0) {
    const b = P0.b,
      T = b?.state === 'skydive' && b.trick?.kind === 'skydive' ? b.trick : null,
      open = T?.suit ? Math.min(1, T.suit) : 0;
    this.mesh.visible = open > 0.02;
    if (!this.mesh.visible) return;
    this.root.updateMatrixWorld(true);
    const t = P0.t || 0,
      [ls, le, lw, rs, re, rw, lh, rh, hips, lk, rk, lf] = P,
      rf = A.clone();
    this.bone('lUpperArm', ls);
    this.bone('lForeArm', le);
    this.bone('lHand', lw);
    this.bone('rUpperArm', rs);
    this.bone('rForeArm', re);
    this.bone('rHand', rw);
    this.bone('lThigh', lh);
    this.bone('rThigh', rh);
    this.bone('hips', hips);
    this.bone('lShin', lk);
    this.bone('rShin', rk);
    this.bone('lFoot', lf);
    this.bone('rFoot', rf);
    // "up" of the cloth: away from the ground side of him, i.e. the back; the air pushes it that way
    UPV.copy(ls).sub(lh).cross(rs.clone().sub(ls)).normalize();
    if (UPV.y < 0) UPV.negate();
    const s = Math.min(1, open * 1.2);
    // arm wings: the limb from shoulder to wrist; the body from the armpit down to the hip
    const la = ls.clone().lerp(lh, 0.12),
      ra = rs.clone().lerp(rh, 0.12);
    this.strip(0, ls, lw, la, lh, s, 0.08, t);
    this.strip(1, rs, rw, ra, rh, s, 0.08, t + 1.3);
    // the leg wing: across, from the left ankle to the right ankle (leading: the crotch line, trailing: the feet)
    const crotch = hips.clone().lerp(lk.clone().lerp(rk, 0.5), 0.25);
    this.strip(2, lk.clone().lerp(crotch, 0.5), rk.clone().lerp(crotch, 0.5), lf, rf, s, 0.06, t + 2.1);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

export function dress(sink, P0) {
  const on = P0.b?.state === 'skydive' && !!P0.b.trick?.suit;
  if (!sink.bones) return;
  if (!on && !sink.suit) return;
  if (sink.suit?.root !== sink.root) {
    if (sink.suit) sink.group.remove(sink.suit.mesh);
    sink.suit = new Suit(sink, P0.rig);
  }
  sink.suit.show(P0);
}
