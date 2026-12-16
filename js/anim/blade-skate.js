// The inline skate: our own simple model, made of numbers. Geometry only (three.js, no material, no page), so node can draw it too.
//   shoeless(index, position) → the clothes without the shoes      mounts(rig)
//   skateParts() → { shell, frame, cuff, wheel, wheels: [[y, z] x 4], flat(rig, sample) }
// shell, frame, wheels: in the frame of a flat foot, origin in the ankle, y up, z to the toes; the wheels touch at y = -0.172.
// cuff: on the shin, origin in the ankle, y up along the shin, z ahead. Colours are per vertex.
import * as THREE from 'three';

export const WHEEL_R = 0.04,
  FLOOR = -0.172;
const SHELL = new THREE.Color(0x2b3137),
  DARK = new THREE.Color(0x15181b),
  TRIM = new THREE.Color(0xd9643a),
  METAL = new THREE.Color(0x6a747c),
  TYRE = new THREE.Color(0xe9e4d4),
  HUB = new THREE.Color(0x3a4046);

// a body from rings: [z or y, half width, low, high] ..., closed at both ends
function loft(rings, n, point, colour) {
  const P = [],
    C = [],
    I = [],
    c = new THREE.Color();
  rings.forEach((r, j) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2,
        p = point(r, Math.cos(a), Math.sin(a));
      P.push(...p);
      c.copy(colour(p, j));
      C.push(c.r, c.g, c.b);
    }
  });
  for (let j = 0; j < rings.length - 1; j++)
    for (let i = 0; i < n; i++) {
      const a = j * n + i,
        b = j * n + ((i + 1) % n);
      I.push(a, b, a + n, b, b + n, a + n);
    }
  for (const [j, flip] of [
    [0, true],
    [rings.length - 1, false],
  ]) {
    const k = P.length / 3,
      o = j * n;
    let m = [0, 0, 0];
    for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) m[q] += P[(o + i) * 3 + q] / n;
    P.push(...m);
    c.copy(colour(m, j));
    C.push(c.r, c.g, c.b);
    for (let i = 0; i < n; i++) {
      const a = o + i,
        b = o + ((i + 1) % n);
      I.push(...(flip ? [k, b, a] : [k, a, b]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
const round = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p); // a rounder square
function paint(g, colour) {
  const n = g.attributes.position.count,
    a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = colour.r;
    a[i * 3 + 1] = colour.g;
    a[i * 3 + 2] = colour.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
export function join(list) {
  // several pieces as one
  const P = [],
    N = [],
    C = [],
    I = [];
  let at = 0;
  for (const g of list) {
    const k = g.index ? [...g.index.array] : [...Array(g.attributes.position.count).keys()];
    P.push(...g.attributes.position.array);
    N.push(...g.attributes.normal.array);
    C.push(...g.attributes.color.array);
    for (const i of k) I.push(i + at);
    at += g.attributes.position.count;
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  o.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  o.setIndex(I);
  return o;
}

export function skateParts() {
  // the boot: rings from heel to toe, [z, half width, sole, top]
  const boot = loft(
    [
      [-0.083, 0.02, -0.075, 0.0],
      [-0.072, 0.034, -0.088, 0.05],
      [-0.045, 0.044, -0.094, 0.075],
      [0, 0.05, -0.094, 0.072],
      [0.04, 0.051, -0.094, 0.03],
      [0.085, 0.053, -0.094, -0.008],
      [0.13, 0.053, -0.094, -0.03],
      [0.165, 0.047, -0.092, -0.042],
      [0.19, 0.034, -0.088, -0.054],
      [0.203, 0.016, -0.08, -0.066],
    ],
    18,
    (r, x, y) => [r[1] * round(x, 0.8), (r[2] + r[3]) / 2 + ((r[3] - r[2]) / 2) * round(y, 0.75), r[0]],
    () => SHELL,
  );
  // straps over the instep and round the ankle, a little wider than the boot there
  const strap = (rings) =>
      loft(
        rings,
        18,
        (r, x, y) => [
          r[1] * round(x, 0.8),
          (r[2] + r[3]) / 2 + ((r[3] - r[2]) / 2) * round(y, 0.75) - (r[4] || 0) * y,
          r[0],
        ],
        () => TRIM,
      ),
    straps = [
      strap([
        [0.052, 0.0545, -0.07, 0.027],
        [0.056, 0.0555, -0.07, 0.026],
        [0.074, 0.0562, -0.07, 0.009],
        [0.078, 0.0552, -0.07, 0.004],
      ]),
      strap([
        [0.125, 0.0555, -0.07, -0.023],
        [0.129, 0.0565, -0.07, -0.023],
        [0.143, 0.056, -0.07, -0.029],
        [0.147, 0.0545, -0.07, -0.032],
      ]),
    ];
  // the frame: two plates, cut out between the wheels, a bridge under the boot
  const shape = new THREE.Shape(
    [
      [-0.082, -0.092],
      [0.175, -0.092],
      [0.19, -0.135],
      [0.17, -0.141],
      [0.137, -0.117],
      [0.096, -0.137],
      [0.055, -0.115],
      [0.014, -0.137],
      [-0.027, -0.117],
      [-0.06, -0.141],
      [-0.078, -0.135],
    ].map(([z, y]) => new THREE.Vector2(z, y)),
  );
  const plates = [1, -1].map((s) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: false });
    g.rotateY(-Math.PI / 2);
    g.translate(s * 0.0165 + 0.002, 0, 0);
    return paint(g, METAL);
  });
  const frame = join([
    ...plates,
    paint(new THREE.BoxGeometry(0.037, 0.01, 0.24).translate(0, -0.096, 0.048), METAL),
    paint(new THREE.BoxGeometry(0.03, 0.026, 0.022).translate(0, -0.122, -0.104), DARK),
  ]); // and the brake block behind the heel
  // the cuff, round the shin: most of it is inside the trouser leg
  const cuff = loft(
    [
      [-0.03, 0.046, -0.06, 0.046],
      [0.02, 0.048, -0.058, 0.05],
      [0.07, 0.047, -0.055, 0.048],
      [0.09, 0.043, -0.05, 0.044],
    ],
    18,
    (r, x, y) => [r[1] * x, r[0], (r[2] + r[3]) / 2 + ((r[3] - r[2]) / 2) * y],
    () => SHELL,
  );
  const prof = [
      [0.009, -0.011],
      [0.022, -0.012],
      [0.032, -0.0115],
      [0.0385, -0.007],
      [WHEEL_R, 0],
      [0.0385, 0.007],
      [0.032, 0.0115],
      [0.022, 0.012],
      [0.009, 0.011],
    ].map(([r, x]) => new THREE.Vector2(r, x)),
    wheel = new THREE.LatheGeometry(prof, 20).rotateZ(Math.PI / 2);
  paint(wheel, TYRE);
  {
    const p = wheel.attributes.position,
      c = wheel.attributes.color;
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getY(i), p.getZ(i)),
        a = Math.atan2(p.getY(i), p.getZ(i)),
        k = r < 0.026 ? (Math.sin(a * 5) > 0.2 ? HUB : METAL) : TYRE;
      c.setXYZ(i, k.r, k.g, k.b);
    }
  } // spokes, so that one sees it turn
  return {
    boot: join([boot, ...straps]),
    frame,
    cuff,
    wheel,
    wheels: [-0.067, 0.014, 0.096, 0.177].map((z) => [FLOOR + WHEEL_R, z]),
  };
}
// The clothes without the shoes: they are on one sheet with the trousers and the shirt, but pieces of their own, and the only ones that end below the ankle
// (the body at rest: metres, y up, soles at 0). → the triangles that stay, as an index
export const SHOE_TOP = 0.15;
export function shoeless(index, pos) {
  const ids = new Map(),
    n = pos.count,
    id = new Int32Array(n),
    up = [];
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`;
    let q = ids.get(k);
    if (q === undefined) {
      ids.set(k, (q = up.length));
      up.push(q);
    }
    id[i] = q;
  }
  const find = (x) => {
    while (up[x] !== x) x = up[x] = up[up[x]];
    return x;
  };
  for (let t = 0; t < index.length; t += 3) {
    const a = find(id[index[t]]);
    up[find(id[index[t + 1]])] = a;
    up[find(id[index[t + 2]])] = a;
  }
  const top = new Float32Array(up.length).fill(-1);
  for (const i of index) {
    const r = find(id[i]);
    top[r] = Math.max(top[r], pos.getY(i));
  }
  const out = [];
  for (let t = 0; t < index.length; t += 3)
    if (top[find(id[index[t]])] > SHOE_TOP) out.push(index[t], index[t + 1], index[t + 2]);
  return out;
}
// How the parts hang on the bones: a flat foot's turn in its own axes, and the shin's
export function mounts(rig) {
  const G = { q: new Float64Array(rig.n * 4), p: new Float64Array(rig.n * 3) };
  rig.fk({ r: rig.restR, p: rig.restT.subarray(3, 6) }, G);
  const inv = (i) => new THREE.Quaternion(G.q[i * 4], G.q[i * 4 + 1], G.q[i * 4 + 2], G.q[i * 4 + 3]).invert();
  // the shin's bone points down to the ankle (+Y): the cuff's up is the other way, its front the way the foot points
  return ['l', 'r'].map((s) => {
    const foot = rig.b[s + 'Foot'],
      shin = rig.b[s + 'Shin'];
    return {
      foot,
      shin,
      footQ: inv(foot),
      shinQ: inv(shin),
      ankle: new THREE.Vector3(rig.restT[foot * 3], rig.restT[foot * 3 + 1], rig.restT[foot * 3 + 2]),
    };
  });
}
