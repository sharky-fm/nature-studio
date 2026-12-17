// What one sees of the parachute: a ram-air canopy of nine cells over him, its lines down to his shoulders, the brake lines to his hands.
// It fills as it opens, its tail goes down where a hand pulls, it swings with him, and when he lands it falls down ahead of him and is gone.
//   dress(sink, performer)      once a frame, after the figure was shown (js/anim/athlete.js); does nothing while there is no canopy
// Reads only what the figure shows (the bones of the drawn body) and body.trick of a body under a canopy (js/move/chute.js).
// Metres, seconds, radians, Y up. The canopy's own frame: +X to his left, +Y up, +Z ahead.
import * as THREE from 'three';
import { defineMaterial, mat, newMat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { patchShader, addShaderHook } from '../render/hooks.js';
import { bindAir } from '../render/air.js';

defineMaterial('canopy', {
  type: 'standard',
  vertexColors: true,
  roughness: 0.78,
  metalness: 0,
  side: THREE.DoubleSide,
  shadow: 'both',
});
defineMaterial('canopyLine', { type: 'line', color: 0x2b2b2b, transparent: true, opacity: 0.8 });

const SPAN = 7.6, // m, tip to tip along the arc
  CHORD = 2.7, // m at the middle
  ARC = 0.58, // rad from the middle to a tip: the canopy is curved down at its ends
  THICK = 0.16, // of the chord, the thickest of the wing
  CELLS = 9,
  LINE = 6.2, // m from his shoulders to the canopy (the rules' CHUTE.line)
  RISER = 0.5, // m from a shoulder to where its lines meet
  BRAKE = 0.55, // m the tail goes down at a full pull
  NS = CELLS * 6, // pieces along the span
  NC = 16; // pieces along the chord
// colours cell by cell, the same on both sides
const COLOURS = ['#264f8f', '#f2efe6', '#e2582c', '#f2efe6', '#e2582c', '#f2efe6', '#e2582c', '#f2efe6', '#264f8f'].map(
  (c) => new THREE.Color(c),
);
const R0 = SPAN / 2 / ARC; // radius of the arc (m)

// the wing at span s (-1 right tip .. 1 left tip) and chord c (0 the nose .. 1 the tail), top (1) or bottom (-1)
function surf(s, c, side, out) {
  const phi = s * ARC,
    nx = Math.sin(phi),
    ny = Math.cos(phi),
    chord = CHORD * (1 - 0.2 * s * s),
    cell = (((s + 1) / 2) * CELLS) % 1,
    tip = 1 - s ** 8,
    t = // thickness, the NACA way
      THICK *
      chord *
      5 *
      (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4) *
      tip,
    puff = Math.sin(cell * Math.PI) * (0.05 + 0.04 * Math.sin(c * Math.PI)) * tip,
    h = side > 0 ? 0.65 * t + puff * Math.sqrt(c + 0.02) : -0.35 * t - 0.35 * puff * Math.sqrt(c + 0.02),
    camber = 0.04 * chord * Math.sin(c * Math.PI);
  out.set(R0 * nx + nx * (h + camber), R0 * (ny - 1) + ny * (h + camber), chord * (0.42 - c) - 0.12 * s * s);
  return out;
}
function canopyGeometry() {
  const pos = [],
    col = [],
    left = [],
    right = [],
    idx = [],
    v = new THREE.Vector3(),
    n = new THREE.Vector3();
  for (const side of [1, -1])
    for (let i = 0; i <= NS; i++)
      for (let j = 0; j <= NC; j++) {
        const s = -1 + (2 * i) / NS,
          c = (j / NC) ** 1.4; // more near the nose
        surf(s, c, side, v);
        pos.push(v.x, v.y, v.z);
        const k = Math.min(CELLS - 1, Math.floor(((s + 1) / 2) * CELLS)),
          shade = side > 0 ? 1 : 0.72;
        col.push(COLOURS[k].r * shade, COLOURS[k].g * shade, COLOURS[k].b * shade);
        // the tail goes down where a hand pulls: down along the arc's normal
        const pull = BRAKE * Math.max(0, (c - 0.55) / 0.45) ** 2,
          phi = s * ARC;
        n.set(-Math.sin(phi) * pull, -Math.cos(phi) * pull, -0.25 * pull);
        const wl = Math.min(1, Math.max(0, (s + 0.15) / 1.0)),
          wr = Math.min(1, Math.max(0, (-s + 0.15) / 1.0));
        left.push(n.x * wl, n.y * wl, n.z * wl);
        right.push(n.x * wr, n.y * wr, n.z * wr);
      }
  const row = NC + 1,
    half = (NS + 1) * row;
  for (let o = 0; o < 2; o++)
    for (let i = 0; i < NS; i++)
      for (let j = 0; j < NC; j++) {
        const a = o * half + i * row + j,
          b = a + row;
        if (o === 0) idx.push(a, b, a + 1, b, b + 1, a + 1);
        else idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.morphAttributes.position = [new THREE.Float32BufferAttribute(left, 3), new THREE.Float32BufferAttribute(right, 3)];
  g.morphTargetsRelative = true;
  g.computeVertexNormals();
  return g;
}
// where the lines take hold under the canopy, in its own frame: [x, y, z, side (1 left, -1 right), brake line?]
function holds() {
  const out = [],
    v = new THREE.Vector3();
  for (let r = 0; r <= CELLS; r++) {
    const s = -1 + (2 * r) / CELLS;
    if (Math.abs(s) > 0.999) continue;
    for (const c of [0.06, 0.32, 0.6]) {
      surf(s, c, -1, v);
      out.push([v.x, v.y, v.z, s > 0 ? 1 : -1, false, s]);
    }
    if (Math.abs(s) > 0.45) {
      surf(s, 1, -1, v);
      out.push([v.x, v.y, v.z, s > 0 ? 1 : -1, true, s]);
    }
  }
  return out;
}

let geometry = null,
  HOLDS = null,
  cloth = null;
// thin nylon: the sun comes through it, so from below it glows in its own colours instead of going dark
function clothMat() {
  const m = newMat('canopy');
  bindAir(m); // the haze of the place, as on everything else
  addShaderHook(m, 'ns-canopy-cloth-v1', (sh) => {
    sh.fragmentShader = patchShader(sh.fragmentShader, [
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * 0.42;',
    ]);
  });
  return m;
}
const V = new THREE.Vector3(),
  A = new THREE.Vector3(),
  B = new THREE.Vector3(),
  UP = new THREE.Vector3(),
  Qy = new THREE.Quaternion(),
  Qt = new THREE.Quaternion(),
  Qp = new THREE.Quaternion(),
  Qr = new THREE.Quaternion(),
  E = new THREE.Euler(),
  X = new THREE.Vector3(1, 0, 0),
  Z = new THREE.Vector3(0, 0, 1),
  Y = new THREE.Vector3(0, 1, 0);
const smooth = (x) => {
  x = Math.min(1, Math.max(0, x));
  return x * x * (3 - 2 * x);
};

class Canopy {
  constructor(sink, rig) {
    geometry ||= canopyGeometry();
    HOLDS ||= holds();
    this.root = sink.root;
    this.sink = sink;
    this.rig = rig;
    this.group = new THREE.Group();
    this.mesh = new THREE.Mesh(geometry, (cloth ||= clothMat()));
    this.mesh.morphTargetInfluences = [0, 0];
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    setShadows(this.group);
    const lp = new Float32Array((HOLDS.length + 2) * 6);
    this.lineGeo = new THREE.BufferGeometry();
    this.lineGeo.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    this.lines = new THREE.LineSegments(this.lineGeo, mat('canopyLine'));
    this.lines.frustumCulled = false;
    sink.group.add(this.group, this.lines);
    this.group.visible = this.lines.visible = false;
    this.down = null; // after the landing: { t, from position, from turn, way }
    this.was = 0;
  }
  bone(name, out) {
    return this.sink.bones[this.rig.b[name]].getWorldPosition(out);
  }
  show(P, now) {
    const b = P.b,
      T = b?.state === 'chute' && b.trick?.kind === 'chute' ? b.trick : null;
    if (T) {
      this.down = null;
      this.hang(P, b, T, now);
      return;
    }
    if (!this.group.visible) return;
    // ---- he is down: the canopy goes on a little, sinks ahead of him and lies there, then it is packed away
    const D = (this.down ||= {
      t0: now,
      p: this.group.position.clone(),
      q: this.group.quaternion.clone(),
      s: this.group.scale.clone(),
      way: this.way || 0,
    });
    D.t = Math.max(0, now - D.t0);
    this.lines.visible = false;
    const u = smooth(D.t / 1.6),
      fx = Math.sin(D.way),
      fz = Math.cos(D.way),
      x = D.p.x + fx * 2.5 * u,
      z = D.p.z + fz * 2.5 * u,
      ground = P.groundAt ? P.groundAt(x, z) : D.p.y - LINE;
    this.group.position.set(x, D.p.y + (ground + 0.15 - D.p.y) * u * u, z);
    Qy.setFromAxisAngle(Y, D.way);
    Qp.setFromAxisAngle(X, 1.35);
    Qt.copy(Qy).multiply(Qp);
    this.group.quaternion.copy(D.q).slerp(Qt, u);
    const gone = smooth((D.t - 3.2) / 1.2);
    this.group.scale.set(
      D.s.x * (1 - 0.3 * u) * (1 - gone),
      Math.max(0.05, D.s.y * (1 - 0.88 * u)),
      D.s.z * (1 - gone),
    );
    this.mesh.morphTargetInfluences[0] = this.mesh.morphTargetInfluences[1] = 1 - u;
    if (gone >= 1) this.group.visible = false;
  }
  hang(P, b, T, now) {
    const open = Math.min(1, Math.max(0, T.open ?? 1)),
      sw = T.swing || { p: 0, r: 0 };
    this.group.visible = this.lines.visible = true;
    this.root.updateMatrixWorld(true);
    const L = this.bone('lUpperArm', new THREE.Vector3()),
      R = this.bone('rUpperArm', new THREE.Vector3()),
      lh = this.bone('lHand', new THREE.Vector3()),
      rh = this.bone('rHand', new THREE.Vector3());
    // the line he hangs on: up from him, turned with him, as far over as his swing (the same turn as his pose, js/anim/chute.js)
    this.way = b.yaw;
    Qy.setFromAxisAngle(Y, b.yaw);
    Qr.setFromAxisAngle(Z, -(sw.r || 0));
    Qp.setFromAxisAngle(X, -(sw.p || 0) * 0.9);
    Qt.copy(Qy).multiply(Qr).multiply(Qp);
    UP.set(0, 1, 0).applyQuaternion(Qt);
    // filling: a long bag first, then it spreads out to its whole span, and it flutters while it does
    const fill = smooth((open - 0.12) / 0.75),
      flap = (1 - fill) * Math.sin(now * 23) * 0.12;
    E.set(flap, 0, flap * 0.6);
    Qp.setFromEuler(E);
    Qt.multiply(Qp);
    const mid = V.copy(L).add(R).multiplyScalar(0.5),
      far = LINE * (0.72 + 0.28 * smooth(open / 0.6));
    this.group.position.copy(mid).addScaledVector(UP, far);
    this.group.quaternion.copy(Qt);
    this.group.scale.set(0.12 + 0.88 * fill, 1.9 - 0.9 * smooth(open / 0.5), 0.35 + 0.65 * smooth(open / 0.6));
    // the tail goes down where a hand pulls
    const pull = (s) =>
      Math.min(1, 0.5 * (T.brake || 0) + (T.flare || 0) + Math.max(0, s * (T.bank || 0)) * 0.75) * fill;
    this.mesh.morphTargetInfluences[0] = pull(-1); // left side: a left turn (bank < 0)
    this.mesh.morphTargetInfluences[1] = pull(1);
    // ---- lines: from each hold to where the lines of that side meet over the shoulder, risers down to the shoulders, brake lines to the hands
    this.group.updateMatrixWorld(true);
    const p = this.lineGeo.attributes.position.array,
      meetL = A.copy(L).addScaledVector(UP, RISER),
      meetR = B.copy(R).addScaledVector(UP, RISER),
      tail = new THREE.Vector3();
    let k = 0;
    for (const h of HOLDS) {
      V.set(h[0], h[1], h[2]);
      if (h[4]) {
        const w = this.mesh.morphTargetInfluences[h[3] > 0 ? 0 : 1],
          d = BRAKE * w,
          phi = h[5] * ARC;
        V.x -= Math.sin(phi) * d;
        V.y -= Math.cos(phi) * d;
        V.z -= 0.25 * d;
      }
      tail.copy(V).applyMatrix4(this.group.matrixWorld);
      const to = h[4] ? (h[3] > 0 ? lh : rh) : h[3] > 0 ? meetL : meetR;
      p.set([tail.x, tail.y, tail.z, to.x, to.y, to.z], k);
      k += 6;
    }
    p.set([meetL.x, meetL.y, meetL.z, L.x, L.y, L.z], k);
    k += 6;
    p.set([meetR.x, meetR.y, meetR.z, R.x, R.y, R.z], k);
    this.lineGeo.attributes.position.needsUpdate = true;
  }
}

export function dress(sink, P) {
  const on = P.b?.state === 'chute';
  if (!sink.own?.size && !sink.bones) return;
  if (!on && !sink.canopy) return;
  if (sink.canopy?.root !== sink.root) {
    if (sink.canopy) sink.group.remove(sink.canopy.group, sink.canopy.lines); // another person was chosen: a new body
    sink.canopy = new Canopy(sink, P.rig);
  }
  sink.canopy.show(P, P.t || 0); // the game's own clock (s): a pause holds the canopy where it is
}
