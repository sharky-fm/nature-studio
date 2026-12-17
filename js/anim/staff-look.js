// What one sees of the staff: a bo of turned wood, a little thicker in the middle, darker where the hands have worn it, its ends capped.
//
//   const look = new StaffLook(parent);           parent: a three.js group in world space (the Mover's)
//   look.show(A, alpha)                           once a frame: A = the Performer (js/anim/performer.js) with A.staff and A.staffWas
//                                                 of js/anim/staff.js; alpha (0..1) = how far between its last two ticks this frame is
//   look.hide();  look.dispose()
// In: metres; the staff's middle and the way it points, as js/anim/staff.js leaves them. Out: a mesh in parent. Nothing else.
import * as THREE from 'three';
import { defineMaterial, mat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';

// ---------------------------------------------------------------- the numbers one would want to change
export const WOOD = {
  length: 1.9, // m, as js/move/staff.js STAFF.length
  radius: 0.019, // m in the middle (a real bo is thinner; this one is still seen from the chase camera); the ends a little thinner
  ends: 0.016, // m, the radius at its ends
  colour: 0x8b6a44, // oiled ash
  worn: 0x5d4630, // where the hands hold it most
  cap: 0x2d2620, // the ends
};
defineMaterial('staffWood', { type: 'standard', vertexColors: true, roughness: 0.62, metalness: 0, shadow: 'both' });

// a turned staff along +Y, its middle at 0, coloured by vertex: ends, worn grips, plain wood
function staffGeometry() {
  const rings = 24,
    side = 10,
    P = [],
    C = [],
    I = [],
    c = new THREE.Color(),
    wood = new THREE.Color(WOOD.colour),
    worn = new THREE.Color(WOOD.worn),
    cap = new THREE.Color(WOOD.cap),
    h = WOOD.length / 2;
  for (let i = 0; i <= rings; i++) {
    const u = i / rings,
      y = -h + u * WOOD.length,
      m = 1 - Math.abs(2 * u - 1), // 0 at the ends, 1 in the middle
      r = WOOD.ends + (WOOD.radius - WOOD.ends) * Math.sqrt(m),
      grip = Math.max(0, 1 - Math.abs(Math.abs(y) - 0.3) / 0.22) * 0.55; // where the hands are, a third of the way from the middle
    c.copy(wood).lerp(worn, grip);
    if (u < 0.03 || u > 0.97) c.copy(cap);
    for (let j = 0; j <= side; j++) {
      const a = (j / side) * Math.PI * 2;
      P.push(Math.cos(a) * r, y, Math.sin(a) * r);
      C.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < side; j++) {
      const a = i * (side + 1) + j,
        b = a + side + 1;
      I.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

const UP = new THREE.Vector3(0, 1, 0),
  D0 = new THREE.Vector3(),
  D1 = new THREE.Vector3(),
  Q0 = new THREE.Quaternion(),
  Q1 = new THREE.Quaternion();
export class StaffLook {
  constructor(parent) {
    this.mesh = new THREE.Mesh(staffGeometry(), mat('staffWood'));
    this.mesh.name = 'staff';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    setShadows(this.mesh);
    parent.add(this.mesh);
  }
  // between the last two ticks: the middle along a line, the way it points turned the short way round
  show(A, alpha = 1) {
    const S1 = A?.staff,
      S0 = A?.staffWas || S1;
    if (!S1) return this.hide();
    const a = Math.min(1, Math.max(0, alpha));
    this.mesh.position.set(
      S0.c[0] + (S1.c[0] - S0.c[0]) * a,
      S0.c[1] + (S1.c[1] - S0.c[1]) * a,
      S0.c[2] + (S1.c[2] - S0.c[2]) * a,
    );
    Q0.setFromUnitVectors(UP, D0.set(S0.d[0], S0.d[1], S0.d[2]).normalize());
    Q1.setFromUnitVectors(UP, D1.set(S1.d[0], S1.d[1], S1.d[2]).normalize());
    this.mesh.quaternion.slerpQuaternions(Q0, Q1, a);
    this.mesh.visible = true;
  }
  hide() {
    this.mesh.visible = false;
  }
  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry.dispose();
  }
}
