// The course as things that stand in the forest: two slim poles with a small flag each for a checkpoint, a finish banner
// between two, a line on the ground at the start. Lit and shaded like everything else, no floating rings.
// Same answer as courseMesh in js/parkour.js, which ?classic=1 still draws: { group, gates }, gates in running order,
// userData.courseKey on every mesh. colourGate(gate, state) is for js/design/parkour-edit.js highlightGate.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GATE_R } from '../parkour.js';
import { defineMaterial, mat, newMat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';

defineMaterial('gatePole', { type: 'standard', color: 0xc9b48c, roughness: 0.8 });
defineMaterial('gateFlag', { type: 'standard', roughness: 0.9, color: 0xe0d8c4, side: THREE.DoubleSide });
defineMaterial('finishBanner', { type: 'standard', roughness: 0.9, side: THREE.DoubleSide });
const NEXT = 0xff9a2e,
  WAIT = 0xe6dcc6;
export function colourGate(gate, next) {
  if (gate.material.userData.role === 'gateFlag') gate.material.color.set(next ? NEXT : WAIT);
}

let checks = null;
function checker() {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 32;
  const x = cv.getContext('2d');
  for (let i = 0; i < 32; i++)
    for (let j = 0; j < 4; j++) {
      x.fillStyle = (i + j) % 2 ? '#22251f' : '#f1ecdd';
      x.fillRect(i * 8, j * 8, 8, 8);
    }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.userData.shared = true;
  return t;
}

export function courseMarks(course, groundAt) {
  const g = new THREE.Group(),
    gates = [];
  if (!course || !(course.start || course.finish || course.checkpoints?.length)) return { group: g, gates };
  const P = (at) => new THREE.Vector3(at[0], groundAt(at[0], -at[1]), -at[1]);
  const stops = [
    course.start && { key: 'start', at: course.start.at },
    ...(course.checkpoints || []).map((c, i) => ({ key: 'cp:' + i, at: c.at })),
    course.finish && { key: 'finish', at: course.finish.at },
  ]
    .filter(Boolean)
    .map((s) => ({ ...s, p: P(s.at) }));
  const half = Math.min(1.7, GATE_R * 0.8);
  stops.forEach((s, k) => {
    const a = stops[Math.max(0, k - 1)].p,
      b = stops[Math.min(stops.length - 1, k + 1)].p,
      d = new THREE.Vector3(b.x - a.x, 0, b.z - a.z);
    if (d.lengthSq() < 1e-4) d.set(0, 0, -1);
    d.normalize();
    const side = new THREE.Vector3(-d.z, 0, d.x),
      grp = new THREE.Group(),
      tall = s.key === 'finish' ? 2.9 : s.key === 'start' ? 0.9 : 2.3,
      poles = [],
      flags = [],
      tops = [];
    for (const e of [-1, 1]) {
      const q = s.p.clone().addScaledVector(side, e * half),
        y = groundAt(q.x, q.z),
        top = Math.max(s.p.y, y) + tall,
        h = top - y + 0.3;
      poles.push(new THREE.CylinderGeometry(0.022, 0.03, h, 7).translate(q.x, y - 0.3 + h / 2, q.z));
      tops.push(new THREE.Vector3(q.x, top, q.z));
      if (s.key !== 'finish') {
        // a pennant that points outwards, hanging a little
        const f = new THREE.BufferGeometry(),
          L = s.key === 'start' ? 0.3 : 0.52,
          w = s.key === 'start' ? 0.2 : 0.34,
          o = side
            .clone()
            .multiplyScalar(e * L)
            .addScaledVector(d, -0.08);
        f.setAttribute('position', new THREE.Float32BufferAttribute([0, -0.02, 0, 0, -w, 0, o.x, -w * 0.62, o.z], 3));
        f.setIndex([0, 1, 2]);
        f.computeVertexNormals();
        flags.push(f.translate(q.x, top, q.z));
      }
    }
    grp.add(new THREE.Mesh(mergeGeometries(poles), mat('gatePole')));
    let gate;
    if (s.key === 'finish') {
      const w = half * 2,
        n = 12,
        pos = [],
        uv = [],
        idx = []; // a strip that sags between the poles
      for (let i = 0; i <= n; i++) {
        const u = i / n,
          c = tops[0].clone().lerp(tops[1], u),
          sag = 0.12 * 4 * u * (1 - u);
        for (const v of [1, 0]) {
          pos.push(c.x, c.y - 0.04 - sag - (1 - v) * 0.42, c.z);
          uv.push(u, v);
        }
        if (i < n) {
          const q = i * 2;
          idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
        }
      }
      const f = new THREE.BufferGeometry();
      f.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      f.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      f.setIndex(idx);
      f.computeVertexNormals();
      gate = new THREE.Mesh(f, newMat('finishBanner', { map: (checks ||= checker()) }));
    } else gate = new THREE.Mesh(mergeGeometries(flags), newMat('gateFlag'));
    grp.add(gate);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(half * 2, tall, 0.5), mat('pick'));
    hit.position.copy(s.p);
    hit.position.y += tall / 2;
    hit.rotation.y = Math.atan2(d.x, d.z);
    grp.add(hit); // what a tap finds
    grp.traverse((o) => {
      o.userData.courseKey = s.key;
    });
    g.add(grp);
    if (s.key !== 'start') gates.push(gate);
  });
  return { group: setShadows(g), gates };
}
