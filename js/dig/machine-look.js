// The pictures of the bulldozer and the backhoe of js/dig/machines.js, made of plain boxes and cylinders so that every part that
// moves is a part of its own: the dozer's blade, the backhoe's loader, its boom, stick and bucket, its feet and front wheels.
//
//   const look = machineLook(machine);   scene.add(look.group);   look.update() once a frame (reads the machine);   look.dispose()
//
// Inside a machine's group: +x its left, +y up, +z forward, the middle of its footprint on the ground at 0. three.js only.
// It does not: turn the tracks or wheels with the ground, or bend hoses.
import * as THREE from 'three';
import { BACKHOE, DOZER } from './machines.js';

export const PAINT = {
  dozer: 0xf2b01e, // yellow
  backhoe: 0xf07c19, // orange
  steel: 0x2c2c2e,
  rubber: 0x1b1b1c,
  glass: 0x9cc8dc,
  dirt: 0x4a3524,
  light: 0xfff2c4,
};

function kit(colour) {
  return {
    paint: new THREE.MeshStandardMaterial({ color: colour, roughness: 0.55, metalness: 0.15 }),
    steel: new THREE.MeshStandardMaterial({ color: PAINT.steel, roughness: 0.6, metalness: 0.5 }),
    rubber: new THREE.MeshStandardMaterial({ color: PAINT.rubber, roughness: 0.95 }),
    glass: new THREE.MeshStandardMaterial({
      color: PAINT.glass,
      roughness: 0.1,
      metalness: 0.2,
      transparent: true,
      opacity: 0.45,
    }),
    dirt: new THREE.MeshStandardMaterial({ color: PAINT.dirt, roughness: 1 }),
    light: new THREE.MeshStandardMaterial({ color: PAINT.light, emissive: PAINT.light, emissiveIntensity: 0.6 }),
  };
}
// a box of w (x) × h (y) × l (z) with its middle at x, y, z
function box(parent, mat, w, h, l, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
// a wheel: a cylinder on its side (its axle along x)
function wheel(parent, mat, r, w, x, y, z, sides = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, sides), mat);
  m.rotation.z = Math.PI / 2;
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}
// a bar from a to b (points in the parent), t thick: placed again each frame by bar.set(a, b)
function bar(parent, mat, t) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(t, t, 1), mat);
  m.castShadow = true;
  m.userData.keep = true; // it moves by itself: never merged
  parent.add(m);
  const A = new THREE.Vector3(),
    B = new THREE.Vector3();
  m.set = (a, b) => {
    A.set(...a);
    B.set(...b);
    m.position.copy(A).add(B).multiplyScalar(0.5);
    const l = A.distanceTo(B);
    m.scale.z = Math.max(0.01, l);
    if (l > 1e-4) m.quaternion.setFromUnitVectors(ALONG, B.sub(A).multiplyScalar(1 / l));
  };
  return m;
}
// a cab: four posts, a roof and glass all round (its floor's middle at x, y, z)
function cab(parent, K, w, h, l, x, y, z) {
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) box(parent, K.paint, 0.09, h, 0.09, x + (sx * w) / 2, y + h / 2, z + (sz * l) / 2);
  box(parent, K.paint, w + 0.16, 0.1, l + 0.16, x, y + h, z);
  box(parent, K.glass, w - 0.05, h - 0.1, l - 0.05, x, y + h / 2, z);
  box(parent, K.rubber, 0.45, 0.5, 0.45, x, y + 0.25, z - l * 0.15); // the seat
}
// a pile of dirt in a bucket, shown as full as the load: a squashed half ball
function mound(parent, K, r) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), K.dirt);
  m.castShadow = true;
  m.userData.keep = true;
  parent.add(m);
  return m;
}

// The parts that never move against each other, one mesh per paint: a machine is drawn in about fifteen calls, not fifty
function merge(group) {
  const by = new Map();
  for (const o of group.children)
    if (o.isMesh && !o.userData.keep) by.set(o.material, [...(by.get(o.material) || []), o]);
  for (const [mat, list] of by) {
    if (list.length < 2) continue;
    const pos = [],
      nor = [],
      idx = [];
    for (const m of list) {
      m.updateMatrix();
      const g = m.geometry.clone().applyMatrix4(m.matrix),
        at = pos.length / 3;
      pos.push(...g.attributes.position.array);
      nor.push(...g.attributes.normal.array);
      for (const i of g.index.array) idx.push(at + i);
      g.dispose();
      m.geometry.dispose();
      group.remove(m);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    const one = new THREE.Mesh(g, mat);
    one.castShadow = one.receiveShadow = true;
    group.add(one);
  }
}
const mergeAll = (root) => {
  const groups = [];
  root.traverse((o) => !o.isMesh && groups.push(o));
  for (const g of groups) merge(g);
};

const ALONG = new THREE.Vector3(0, 0, 1),
  M = new THREE.Matrix4(),
  X = new THREE.Vector3(),
  Y = new THREE.Vector3(),
  Z = new THREE.Vector3();
// the group onto the machine: where it stands and how it lies
function placeGroup(g, m) {
  const { F, U, L } = m.basis;
  M.makeBasis(X.set(...L), Y.set(...U), Z.set(...F)).setPosition(m.x, m.y, m.z);
  g.matrix.copy(M);
  g.matrixWorldNeedsUpdate = true;
}

function dozerLook(m) {
  const K = kit(PAINT.dozer),
    S = DOZER,
    g = new THREE.Group();
  g.matrixAutoUpdate = false;
  g.name = 'dozer';
  const hw = S.gauge / 2;
  for (const s of [-1, 1]) {
    box(g, K.rubber, 0.62, 0.78, S.track + 0.5, s * hw, 0.39, 0); // the track
    for (let i = 0; i < 5; i++) wheel(g, K.steel, 0.22, 0.64, s * hw, 0.3, -1.5 + i * 0.75, 12);
    wheel(g, K.steel, 0.36, 0.66, s * hw, 0.62, -1.7, 16); // the sprocket at the back
  }
  box(g, K.paint, 1.7, 0.95, 2.6, 0, 1.2, 0.45); // the engine
  box(g, K.steel, 1.72, 0.25, 2.62, 0, 0.72, 0.45);
  box(g, K.steel, 1.2, 0.6, 0.12, 0, 1.25, 1.78); // the grille
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.8, 8), K.steel);
  pipe.position.set(-0.5, 2.0, 1.2);
  g.add(pipe);
  cab(g, K, 1.5, 1.35, 1.45, 0, 1.6, -0.75);
  box(g, K.paint, 1.9, 0.3, 1.0, 0, 1.45, -1.75); // the back
  box(g, K.light, 0.22, 0.12, 0.05, 0.55, 2.95, -0.02);
  box(g, K.light, 0.22, 0.12, 0.05, -0.55, 2.95, -0.02);
  // the blade, on two push arms from the tracks
  const blade = new THREE.Group(),
    B = S.blade;
  g.add(blade);
  box(blade, K.paint, B.w, B.h, 0.14, 0, B.h / 2, 0);
  box(blade, K.steel, B.w, 0.16, 0.2, 0, 0.08, 0.04); // the cutting edge
  for (const s of [-1, 1]) box(blade, K.paint, 0.12, B.h, 0.5, (s * B.w) / 2, B.h / 2, 0.15); // the side plates
  const arms = [-1, 1].map(() => bar(g, K.paint, 0.2)),
    rams = [-1, 1].map(() => bar(g, K.steel, 0.12));
  return {
    group: g,
    K,
    update() {
      placeGroup(g, m);
      const Bd = m.blade;
      blade.position.set(0, Bd.lift, B.ahead);
      blade.rotation.z = -Bd.tilt; // + tilt: its left edge lower (the floor of js/dig/machines.js cutBox)
      [-1, 1].forEach((s, i) => {
        arms[i].set([s * hw, 0.55, -0.6], [s * hw * 0.95, Bd.lift + 0.35, B.ahead - 0.1]);
        rams[i].set([s * 0.75, 1.55, 1.4], [s * 0.85, Bd.lift + B.h * 0.85, B.ahead - 0.1]);
      });
    },
  };
}

function backhoeLook(m) {
  const K = kit(PAINT.backhoe),
    S = BACKHOE,
    g = new THREE.Group();
  g.matrixAutoUpdate = false;
  g.name = 'backhoe';
  const hb = S.base / 2,
    hw = S.gauge / 2;
  for (const s of [-1, 1]) wheel(g, K.rubber, 0.78, 0.5, s * (hw + 0.05), 0.78, -hb - 0.1);
  const front = [-1, 1].map((s) => {
    const w = new THREE.Group();
    w.position.set(s * hw, 0.52, hb + 0.2);
    g.add(w);
    wheel(w, K.rubber, 0.52, 0.36, 0, 0, 0);
    return w;
  });
  box(g, K.paint, 1.5, 0.6, 4.3, 0, 1.0, 0); // the frame
  box(g, K.paint, 1.25, 0.75, 1.7, 0, 1.55, 1.25); // the hood
  box(g, K.steel, 1.0, 0.5, 0.1, 0, 1.5, 2.12);
  for (const s of [-1, 1]) box(g, K.paint, 0.5, 0.12, 1.4, s * (hw + 0.05), 1.62, -hb - 0.1); // the fenders
  cab(g, K, 1.55, 1.45, 1.6, 0, 1.3, -0.75);
  box(g, K.light, 0.22, 0.12, 0.05, 0.55, 2.8, 0.06);
  box(g, K.light, 0.22, 0.12, 0.05, -0.55, 2.8, 0.06);
  const P = S.arm.pivot;
  box(g, K.paint, 1.2, 0.5, 0.6, 0, P[1] - 0.2, P[2] + 0.35); // where the arm hangs on
  // the feet that hold it while it digs
  const legs = [-1, 1].map((s) => {
    const leg = new THREE.Group();
    leg.position.set(s * 0.95, 1.1, P[2] + 0.4);
    g.add(leg);
    const b = box(leg, K.paint, 0.18, 1.1, 0.25, 0, -0.55, 0);
    const foot = box(leg, K.steel, 0.45, 0.08, 0.45, 0, -1.1, 0);
    return { leg, b, foot, s };
  });
  // the loader in front: two arms from beside the cab to the bucket
  const L = S.loader,
    bucket = new THREE.Group();
  g.add(bucket);
  box(bucket, K.paint, L.w, 0.08, L.depth, 0, 0.04, L.depth / 2 - 0.2); // its floor
  box(bucket, K.paint, L.w, 0.75, 0.08, 0, 0.4, -0.2); // its back
  for (const s of [-1, 1]) box(bucket, K.paint, 0.07, 0.6, L.depth, (s * L.w) / 2, 0.3, L.depth / 2 - 0.2);
  box(bucket, K.steel, L.w, 0.05, 0.12, 0, 0.03, L.depth - 0.18); // the lip
  const loaderDirt = mound(bucket, K, 0.6);
  loaderDirt.position.set(0, 0.08, L.depth / 2 - 0.2);
  const lift = [-1, 1].map(() => bar(g, K.paint, 0.18));
  // the digging arm at the back: post (swings), boom, stick, bucket
  const A = S.arm,
    post = new THREE.Group(),
    boom = new THREE.Group(),
    stick = new THREE.Group(),
    hoe = new THREE.Group();
  post.position.set(...P);
  g.add(post);
  box(post, K.steel, 0.5, 0.5, 0.5, 0, 0, 0);
  post.add(boom);
  box(boom, K.paint, 0.32, 0.42, A.boom, 0, 0, A.boom / 2);
  boom.add(stick);
  stick.position.z = A.boom;
  box(stick, K.paint, 0.24, 0.3, A.stick, 0, 0, A.stick / 2);
  stick.add(hoe);
  hoe.position.z = A.stick;
  // the bucket: from the wrist to the teeth along +z, open on its top side (+y in its own frame)
  box(hoe, K.paint, 0.8, 0.09, A.bucket, 0, -0.26, A.bucket / 2);
  box(hoe, K.paint, 0.8, 0.55, 0.1, 0, 0, 0.05);
  for (const s of [-1, 1]) box(hoe, K.paint, 0.07, 0.55, A.bucket, s * 0.4, 0, A.bucket / 2);
  for (let i = -3; i <= 3; i++) box(hoe, K.steel, 0.08, 0.08, 0.2, i * 0.11, -0.26, A.bucket + 0.06);
  const hoeDirt = mound(hoe, K, 0.38);
  hoeDirt.position.set(0, -0.22, A.bucket / 2);
  return {
    group: g,
    K,
    update() {
      placeGroup(g, m);
      for (const w of front) w.rotation.y = m.steer;
      for (const l of legs) {
        l.leg.rotation.z = l.s * (0.5 - 0.5 * m.legs); // folded up out, down and spread when it digs
        l.leg.scale.y = 0.75 + 0.45 * m.legs;
      }
      const Ld = m.loader;
      bucket.position.set(0, Ld.lift, L.ahead - 0.3);
      bucket.rotation.x = -Ld.curl; // + curl: tipped back, the lip up
      loaderDirt.visible = Ld.load > 0.01;
      loaderDirt.scale.set(1, Math.max(0.05, Ld.load / L.cap), 1);
      [-1, 1].forEach((s, i) =>
        lift[i].set([s * 0.85, 2.0, -0.2], [s * (L.w / 2 - 0.15), Ld.lift + 0.35, L.ahead - 0.4]),
      );
      const R = m.arm;
      post.rotation.y = Math.PI + R.swing;
      boom.rotation.x = -R.a1;
      stick.rotation.x = -(R.a2 - R.a1);
      hoe.rotation.x = -(R.a3 - R.a2);
      hoeDirt.visible = R.load > 0.01;
      hoeDirt.scale.set(1, Math.max(0.05, R.load / A.cap), 1);
    },
  };
}

export function machineLook(m) {
  const look = m.kind === 'dozer' ? dozerLook(m) : backhoeLook(m);
  mergeAll(look.group);
  look.update();
  look.dispose = () => {
    look.group.traverse((o) => o.geometry?.dispose());
    for (const mat of Object.values(look.K)) mat.dispose();
  };
  return look;
}
