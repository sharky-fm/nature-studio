// What stands in a real place besides its houses (fixtures.json, tools/places/real/fixtures.py): the bridges over its river where
// the surface model and the photo show them, fences along its fields, and the lamps, benches, bins, fountains and yellow hiking
// signposts of the village street. The shapes are baked (assets/real/props.bin, tools/places/real/props.mjs): KonstruktJS's
// fence, gate, bridges, bench and stone trough and AlltagJS's bin, poster column, bike rack and mailbox (both by Max Liebscher,
// MIT), our own lamp, signpost and concrete road bridge. One instanced mesh per shape: a fence bay is sheared so that its posts
// stand upright and its boards follow the ground; a bridge is stretched from bank to bank with its deck at the measured height.
//
//   const f = await loadFixtures(base, place)   → null if the place has none
//   buildFixtures(f, { tier })                  → { group, solids, bridges, fences, things, update(camera), dispose() }
// solids are what a body on foot meets (js/move/solids.js): the deck of a bridge to walk over, its railings, the fences.
import * as THREE from 'three';
import { newMat } from '../../render/materials.js';
import { parseShapes } from '../plants/shapes.js';
import { block, fence } from '../../move/solids.js';

const FAR = { low: 260, med: 420, high: 600 }; // m: the small things are drawn within this of the eye (bridges always)

async function unzip(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  const b = await r.arrayBuffer();
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
export async function loadFixtures(base, place) {
  if (!place.fixtures) return null;
  const [doc, buf] = await Promise.all([
    fetch(base + place.fixtures.file).then((r) =>
      r.ok ? r.json() : Promise.reject(new Error(`${r.status} fixtures`)),
    ),
    unzip(new URL('../../../assets/real/props.bin', import.meta.url).href),
  ]);
  return { doc, shapes: new Map(parseShapes(buf).map((s) => [s.name, s])) };
}

const m4 = new THREE.Matrix4();
// a matrix whose x axis runs from a to b (a shape built along +x over `len` m), y stays up, z across at `wide` times its width
function along(a, b, len, wide = 1) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2],
    L = Math.hypot(dx, dz) || 1e-6;
  return m4
    .set(dx / len, 0, (-dz / L) * wide, a[0], dy / len, 1, 0, a[1], dz / len, 0, (dx / L) * wide, a[2], 0, 0, 0, 1)
    .clone();
}
// a matrix that stands a shape at x, y, z, turned so that its front (+z) faces yaw, moved back by ox along its own x
function standing(x, y, z, yaw, ox = 0) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  return m4.set(c, 0, s, x - c * ox, 0, 1, 0, y, -s, 0, c, z + s * ox, 0, 0, 0, 1).clone();
}

export function buildFixtures(F, { tier = 'high' } = {}) {
  const { doc, shapes } = F,
    group = new THREE.Group(),
    lists = new Map(), // shape → [matrix, ...]
    solids = [],
    put = (name, m, near = true) => {
      if (!shapes.has(name)) return;
      const k = name + (near ? '' : ':far');
      (lists.get(k) || lists.set(k, []).get(k)).push(m);
    };
  group.name = 'fixtures';
  // ---- bridges: stretched from bank to bank, the deck at its measured height
  for (const [i, b] of doc.bridges.entries()) {
    const name = { foot: 'footbridge', lane: 'lanebridge', road: 'roadbridge', covered: 'covered' }[b.kind],
      s = shapes.get(name);
    if (!s) continue;
    const deck = s.deck ?? 0,
      a = [b.a[0], b.a[1] - deck, b.a[2]],
      e = [b.b[0], b.b[1] - deck, b.b[2]],
      wide = b.kind === 'road' ? b.w / (s.w || 7) : 1;
    put(name, along(a, e, s.len, wide), false);
    // what one walks on: the deck (a flat block whose top is the deck), and a railing along each side
    const L = Math.hypot(e[0] - a[0], e[2] - a[2]),
      tx = (e[0] - a[0]) / L,
      tz = (e[2] - a[2]) / L,
      half = b.kind === 'road' ? b.w / 2 : b.kind === 'lane' ? 1.5 : b.kind === 'covered' ? 1.2 : 0.8,
      nx = -tz * half,
      nz = tx * half,
      y = b.a[1],
      o = [a[0] + nx, a[2] + nz, e[0] + nx, e[2] + nz, e[0] - nx, e[2] - nz, a[0] - nx, a[2] - nz];
    solids.push(
      block(
        `bridge${i}`,
        o,
        y - 1.5,
        [y, y, y, y],
        [o[0], y, o[1], o[2], y, o[3], o[4], y, o[5], o[0], y, o[1], o[4], y, o[5], o[6], y, o[7]],
      ),
    );
    for (const sg of [1, -1])
      solids.push(
        fence(
          `bridge${i}rail${sg}`,
          'rail',
          a[0] + nx * sg,
          a[2] + nz * sg,
          e[0] + nx * sg,
          e[2] + nz * sg,
          0.05,
          y,
          y + 1.0,
        ),
      );
  }
  // ---- fences: bays of about 2.5 m from post to post along each run, a gate where the run has one
  let fenceM = 0;
  for (const [i, f] of doc.fences.entries()) {
    const p = f.p;
    let run = 0,
      gated = f.gate == null;
    for (let k = 0; k + 3 < p.length; k += 3) {
      const A = [p[k], p[k + 1], p[k + 2]],
        B = [p[k + 3], p[k + 4], p[k + 5]],
        L = Math.hypot(B[0] - A[0], B[2] - A[2]),
        n = Math.max(1, Math.round(L / 2.5));
      for (let j = 0; j < n; j++) {
        const u0 = j / n,
          u1 = (j + 1) / n,
          a = A.map((v, q) => v + (B[q] - v) * u0),
          b = B.map((v, q) => A[q] + (v - A[q]) * u1),
          gate = !gated && run + (L * (j + 1)) / n >= f.gate;
        if (gate) gated = true;
        put(gate ? 'gate' : 'fence', along(a, b, 2.5));
        if (!gate)
          solids.push(
            fence(
              `fence${i}.${k}.${j}`,
              'rail',
              a[0],
              a[2],
              b[0],
              b[2],
              0.06,
              (u) => a[1] + (b[1] - a[1]) * u - 0.2,
              (u) => a[1] + (b[1] - a[1]) * u + 1.15,
              { vaultable: true },
            ),
          );
      }
      run += L;
      fenceM += L;
    }
  }
  // ---- the things of the street
  const centred = { bench: true, fountain: true };
  for (const t of doc.things) {
    const s = shapes.get(t.k === 'bikes' ? 'bikes' : t.k);
    if (!s) continue;
    put(t.k, standing(t.x, t.y, t.z, t.yaw, centred[t.k] ? s.len / 2 : 0));
  }
  // ---- one instanced mesh per shape
  const mat = newMat('wood', { color: 0xffffff, vertexColors: true, side: THREE.DoubleSide });
  const meshes = [];
  for (const [key, mats] of lists) {
    const name = key.split(':')[0],
      s = shapes.get(name),
      g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(s.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(s.normal, 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(s.color, 3));
    g.setIndex(new THREE.BufferAttribute(s.index, 1));
    const me = new THREE.InstancedMesh(g, mat, mats.length);
    mats.forEach((m, i) => me.setMatrixAt(i, m));
    me.instanceMatrix.needsUpdate = true;
    me.computeBoundingSphere();
    me.name = 'fixture ' + name;
    me.castShadow = me.receiveShadow = true;
    me.raycast = () => {};
    me.userData.near = !key.endsWith(':far');
    me.userData.at = me.boundingSphere.center.clone();
    me.userData.r = me.boundingSphere.radius;
    meshes.push(me);
    group.add(me);
  }
  const far = FAR[tier] ?? FAR.high;
  const count = (k) => doc.things.filter((t) => t.k === k).length;
  return {
    group,
    solids,
    bridges: doc.bridges.length,
    list: doc.bridges,
    fences: Math.round(fenceM),
    things: Object.fromEntries(['lamp', 'bench', 'bin', 'fountain', 'sign'].map((k) => [k, count(k)])),
    meshes,
    // the small things only near the eye (a whole kind at once: they stand within a kilometre of each other)
    update(camera) {
      const p = camera.position;
      for (const me of meshes) if (me.userData.near) me.visible = me.userData.at.distanceTo(p) < far + me.userData.r;
    },
    dispose() {
      for (const me of meshes) {
        me.geometry.dispose();
        me.dispose();
      }
      mat.dispose();
    },
  };
}
