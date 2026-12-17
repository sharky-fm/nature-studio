// What one sees of the circus (js/move/circus.js has the numbers): a rigging frame of gold trusses with dark blue banners and
// lights, the flying trapeze's board, bars and net, silks, a trapeze and mats at its south end, the tightrope, three trampolines and
// the giant swing's A-frame. Only loaded where there is one (js/move/circus-page.js).
//   const L = new CircusLook(C);  scene.add(L.group);  L.frame(dt, body, hands, eye);  L.dispose()
//   hands: { id, p } the swing he holds and where his hands are on it, or null
// The bars of the trapezes, the beds of the trampolines and the nets move with him; everything else is merged into a few meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { defineMaterial, mat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { CATCH, RIG } from '../move/circus.js';

const { sin, cos, PI, hypot, max, min, exp } = Math,
  both = THREE.DoubleSide;
defineMaterial('circusGold', { type: 'standard', color: 0xd8a83c, roughness: 0.34, metalness: 0.75, shadow: 'both' });
defineMaterial('circusBlue', { type: 'standard', color: 0x16244f, roughness: 0.7, side: both, shadow: 'both' });
defineMaterial('circusDeep', { type: 'standard', color: 0x0d1534, roughness: 0.85, side: both, shadow: 'receive' });
defineMaterial('circusMat', { type: 'standard', color: 0x2a4a9a, roughness: 0.9, shadow: 'both' });
defineMaterial('circusSteel', { type: 'standard', color: 0xb8c0c6, roughness: 0.4, metalness: 0.6, shadow: 'both' });
defineMaterial('circusBed', { type: 'standard', color: 0x15171b, roughness: 0.95, side: both, shadow: 'receive' });
defineMaterial('circusWood', { type: 'standard', color: 0x8a5a32, roughness: 0.8, shadow: 'both' });
defineMaterial('circusSilk', { type: 'standard', color: 0xa3122d, roughness: 0.55, side: both, shadow: 'both' });
defineMaterial('circusBulb', { type: 'basic', color: 0xffe3a0 });
defineMaterial('circusRope', { type: 'standard', color: 0xd9cfb4, roughness: 0.9, shadow: 'both' });
defineMaterial('circusNet', { type: 'line', color: 0xe9e2d0, transparent: true, opacity: 0.8 });
defineMaterial('circusBeam', {
  type: 'basic',
  kind: 'helper',
  color: 0xffd98a,
  transparent: true,
  opacity: 0.07,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: both,
  shadow: 'none',
  fog: false,
});

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// a round bar between two points
function bar(a, b, r, n = 6) {
  const d = b.clone().sub(a),
    L = d.length() || 1e-3,
    g = new THREE.CylinderGeometry(r, r, L, n, 1, true);
  g.translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  return g.translate(a.x, a.y, a.z);
}
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const join = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
// a truss from a to b: four chords `s` apart and a zigzag on each side
function truss(out, a, b, s = 0.42) {
  const d = b.clone().sub(a),
    L = d.length(),
    u = d.clone().normalize(),
    p = V()
      .crossVectors(u, Math.abs(u.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0))
      .normalize(),
    q = V().crossVectors(u, p).normalize(),
    c = [
      [1, 1],
      [1, -1],
      [-1, -1],
      [-1, 1],
    ].map(([i, j]) =>
      p
        .clone()
        .multiplyScalar((i * s) / 2)
        .addScaledVector(q, (j * s) / 2),
    );
  for (const o of c) out.push(bar(a.clone().add(o), b.clone().add(o), 0.035, 5));
  const n = max(1, Math.round(L / s));
  for (let k = 0; k < n; k++)
    for (let f = 0; f < 4; f++) {
      const o1 = c[f],
        o2 = c[(f + 1) % 4],
        A = a.clone().addScaledVector(u, (L * k) / n),
        B = a.clone().addScaledVector(u, (L * (k + 1)) / n);
      out.push(bar(A.clone().add(k % 2 ? o1 : o2), B.clone().add(k % 2 ? o2 : o1), 0.016, 3));
    }
}

// a mat: one soft block that follows the ground, its top a grid of about a metre, its sides 0.55 m deep
function matTop(b) {
  const nx = max(1, Math.round(b.x1 - b.x0)),
    nz = max(1, Math.round(b.z1 - b.z0)),
    P = (i, j) => {
      const x = b.x0 + ((b.x1 - b.x0) * i) / nx,
        z = b.z0 + ((b.z1 - b.z0) * j) / nz;
      return [x, b.top(x, z), z];
    },
    pos = [],
    quad = (a, c, d, e) => pos.push(...a, ...c, ...d, ...a, ...d, ...e);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) quad(P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j));
  const down = (p) => [p[0], p[1] - 0.55, p[2]];
  for (let i = 0; i < nx; i++) {
    const a = P(i, 0),
      c = P(i + 1, 0),
      d = P(i, nz),
      e = P(i + 1, nz);
    quad(a, c, down(c), down(a));
    quad(e, d, down(d), down(e));
  }
  for (let j = 0; j < nz; j++) {
    const a = P(0, j),
      c = P(0, j + 1),
      d = P(nx, j),
      e = P(nx, j + 1);
    quad(c, a, down(a), down(c));
    quad(d, e, down(e), down(d));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
// a thin gold seam over a mat from (x0, z0) to (x1, z1), following its top
function seam(b, x0, z0, x1, z1) {
  const n = max(1, Math.round(hypot(x1 - x0, z1 - z0))),
    out = [];
  for (let k = 0; k < n; k++) {
    const p = (u) => {
      const x = x0 + (x1 - x0) * u,
        z = z0 + (z1 - z0) * u;
      return V(x, b.top(x, z) + 0.012, z);
    };
    out.push(bar(p(k / n), p((k + 1) / n), 0.025, 4));
  }
  return out;
}

export class CircusLook {
  constructor(C) {
    this.C = C;
    this.t = 0;
    const G = (this.group = new THREE.Group()),
      gold = [],
      blue = [],
      deep = [],
      mats = [],
      steel = [],
      wood = [],
      bulbs = [],
      beams = [],
      silk = [],
      X = C.x,
      Z = C.z,
      { w, l } = RIG,
      top = C.top;
    G.name = 'circus';
    // ---- the rigging frame: six towers, the long trusses on top, the cross trusses and those the bars hang from
    for (const [x, z, g, y, tx, tz] of C.posts) {
      if (tx != null)
        gold.push(bar(V(x, g, z), V(tx, y, tz), 0.09, 8)); // a leg of the giant swing's A-frame
      else if (y > top - 0.5) truss(gold, V(x, g, z), V(x, y, z));
      else gold.push(bar(V(x, g, z), V(x, y, z), 0.07, 8));
    }
    for (const sx of [-1, 1]) truss(gold, V(X + (sx * w) / 2, top, Z - l / 2), V(X + (sx * w) / 2, top, Z + l / 2));
    const across = new Set([-l / 2, 0, l / 2]);
    for (const s of C.swings) if (s.compId !== 'circus-giant') across.add(+(s.top.z - Z).toFixed(2));
    across.add(+(C.silks.z - Z).toFixed(2));
    for (const z of across) truss(gold, V(X - w / 2, top, Z + z), V(X + w / 2, top, Z + z), 0.3);
    // banners and pennants on the long sides, bulbs along the top, spotlights and their beams
    for (const sx of [-1, 1]) {
      for (let z = -l / 2 + 2; z <= l / 2 - 2; z += 4) {
        const x = X + (sx * w) / 2 + sx * 0.25;
        blue.push(box(0.04, 3.2, 1.5, x, top - 1.9, Z + z));
        gold.push(box(0.05, 0.12, 1.5, x, top - 3.45, Z + z));
        gold.push(box(0.05, 0.12, 1.5, x, top - 0.36, Z + z));
      }
      for (let z = -l / 2; z <= l / 2; z += 1)
        bulbs.push(new THREE.SphereGeometry(0.07, 6, 4).translate(X + (sx * w) / 2, top - 0.3, Z + z));
    }
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
      [-1, 0],
      [1, 0],
    ]) {
      const p = V(X + (sx * w) / 2, top - 0.4, Z + (sz * l) / 2.4),
        aim = V(X - sx * 1.5, C.board.y - 6, Z + sz * 3),
        d = aim.clone().sub(p);
      steel.push(bar(p, p.clone().addScaledVector(d.clone().normalize(), 0.5), 0.16, 10));
      const cone = new THREE.ConeGeometry(2.4, d.length(), 20, 1, true);
      cone.translate(0, -d.length() / 2, 0);
      cone.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), d.clone().normalize()));
      beams.push(cone.translate(p.x, p.y, p.z));
    }
    // ---- the board of the flying trapeze, its ladder
    const B = C.board;
    wood.push(box(B.w, 0.12, B.l, B.x, B.y - 0.06, B.z));
    gold.push(box(B.w + 0.08, 0.05, 0.06, B.x, B.y, B.z + B.l / 2));
    for (const sx of [-1, 1])
      gold.push(
        bar(V(B.x + (sx * B.w) / 2, B.y, B.z - B.l / 2), V(B.x + (sx * B.w) / 2, B.y + 1.1, B.z - B.l / 2), 0.03),
      );
    for (const t of C.climbs) {
      if (t.silks) continue;
      const half = 0.24,
        f = t.face,
        sx = -sin(f),
        sz = cos(f);
      for (const s of [-1, 1])
        steel.push(
          bar(
            V(t.x + sx * half * s, t.base, t.z + sz * half * s),
            V(t.x + sx * half * s, t.base + t.top - 0.6, t.z + sz * half * s),
            0.025,
          ),
        );
      for (let y = t.base + 0.3; y < t.base + t.top - 0.7; y += 0.3)
        steel.push(bar(V(t.x - sx * half, y, t.z - sz * half), V(t.x + sx * half, y, t.z + sz * half), 0.018));
    }
    // ---- mats, trampolines (frame, pads, legs), the tightrope's decks and wire
    this.beds = [];
    for (const b of C.beds) {
      if (b.kind === 'mat') {
        mats.push(matTop(b));
        // a gold seam every two metres across it, and round its edge
        for (let z = b.z0; z <= b.z1 + 1e-6; z += 2) gold.push(...seam(b, b.x0, z, b.x1, z));
        for (const x of [b.x0, b.x1]) gold.push(...seam(b, x, b.z0, x, b.z1));
      } else if (b.push) {
        const y = b.level,
          W = b.x1 - b.x0,
          D = b.z1 - b.z0;
        for (const [a, c] of [
          [V(b.x0, y, b.z0), V(b.x1, y, b.z0)],
          [V(b.x1, y, b.z0), V(b.x1, y, b.z1)],
          [V(b.x1, y, b.z1), V(b.x0, y, b.z1)],
          [V(b.x0, y, b.z1), V(b.x0, y, b.z0)],
        ]) {
          steel.push(bar(a.clone().add(V(0, -0.05, 0)), c.clone().add(V(0, -0.05, 0)), 0.045));
          blue.push(bar(a, c, 0.16, 8)); // the pad over the springs
        }
        for (const [x, z] of [
          [b.x0, b.z0],
          [b.x1, b.z0],
          [b.x0, b.z1],
          [b.x1, b.z1],
        ]) {
          const g = C.groundAt(x, z) - 0.2;
          steel.push(bar(V(x, g, z), V(x, y - 0.05, z), 0.04));
        }
        this.beds.push(this.bedMesh(b, W - 0.5, D - 0.5));
      } else this.beds.push(this.netMesh(b));
    }
    const wire = C.wire;
    steel.push(bar(wire.P1, wire.P2, 0.012, 5));
    for (const P of [wire.P1, wire.P2]) {
      const z = P.z + (P === wire.P1 ? -0.65 : 0.65);
      blue.push(box(1.4, 0.14, 1.4, P.x, wire.y - 0.07, z));
      gold.push(box(1.44, 0.04, 1.44, P.x, wire.y - 0.15, z));
    }
    // ---- the giant swing's top beam
    const gs = C.giant.top;
    truss(gold, V(gs.x - 2, C.giantTop, gs.z), V(gs.x + 2, C.giantTop, gs.z), 0.3);
    // ---- silks: two long ribbons from the frame to the mat
    const S = C.silks;
    for (const s of [-1, 1]) {
      const g = new THREE.PlaneGeometry(0.17, S.top, 1, 24);
      g.rotateY(s * 0.5);
      g.translate(s * 0.16, S.base + S.top / 2, 0);
      silk.push(g.translate(S.x, 0, S.z));
    }
    // ---- merged, one mesh a material
    const put = (list, role) => {
      if (!list.length) return null;
      const m = new THREE.Mesh(join(list), mat(role));
      G.add(m);
      return m;
    };
    put(gold, 'circusGold');
    put(blue, 'circusBlue');
    put(deep, 'circusDeep');
    put(mats, 'circusMat');
    put(steel, 'circusSteel');
    this.board = put(wood, 'circusWood'); // only the board of the flying trapeze is wood: it steps aside for a camera right behind it
    put(bulbs, 'circusBulb');
    this.silk = put(silk, 'circusSilk');
    const beam = put(beams, 'circusBeam');
    if (beam) beam.raycast = () => {};
    // ---- the bars of the trapezes: two ropes and a bar each, placed every frame
    this.bars = C.swings
      .filter((s) => s.own === 'trapeze')
      .map((s) => {
        const g = new THREE.Group(),
          rope = mat('circusRope'),
          r1 = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 5, 1, true).translate(0, 0.5, 0), rope),
          r2 = r1.clone(),
          b = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.62, 8).rotateZ(PI / 2), mat('circusSteel'));
        g.add(r1, r2, b);
        G.add(g);
        return { s, g, r1, r2, b, at: s.dock ? V(s.dock.x, s.dock.y + CATCH.hands - 0.05, s.dock.z) : null }; // the fly bar waits at the board
      });
    setShadows(G);
    this.frame(0, null, null);
  }
  // a trampoline's bed: a grid that sinks where he is in it
  bedMesh(b, W, D) {
    const g = new THREE.PlaneGeometry(W, D, 16, 16).rotateX(-PI / 2),
      m = new THREE.Mesh(g, mat('circusBed'));
    m.position.set(b.cx, b.level - 0.02, b.cz);
    this.group.add(m);
    return { b, m, rest: g.attributes.position.array.slice(), sag: 0 };
  }
  // a net: lines along and across that follow the ground under it, and sink where he is
  netMesh(b) {
    const pts = [],
      nx = Math.round((b.x1 - b.x0) / 0.5),
      nz = Math.round((b.z1 - b.z0) / 0.5),
      at = (i, j) => {
        const x = b.x0 + ((b.x1 - b.x0) * i) / nx,
          z = b.z0 + ((b.z1 - b.z0) * j) / nz;
        return [x, b.top(x, z) - 0.06, z];
      };
    for (let j = 0; j <= nz; j++) for (let i = 0; i < nx; i++) pts.push(...at(i, j), ...at(i + 1, j));
    for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) pts.push(...at(i, j), ...at(i, j + 1));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const m = new THREE.LineSegments(g, mat('circusNet'));
    this.group.add(m);
    return { b, m, rest: Float32Array.from(pts), sag: 0, world: true };
  }
  frame(dt, body, hands, eye) {
    this.t += dt;
    const Bd = this.C.board;
    if (this.board && eye)
      this.board.visible = !(Math.hypot(eye.x - Bd.x, eye.z - Bd.z) < 3.2 && eye.y < Bd.y + 1.4 && eye.y > Bd.y - 6);
    // the bars: in his hands, at the board waiting, or hanging still
    const flying = body?.state === 'air' && body.swungFrom?.compId === this.C.fly.compId;
    for (const B of this.bars) {
      const s = B.s,
        held = hands && hands.id === s.compId;
      // the catcher's bar swings to meet the flyer (js/move/circus.js tryCatch: its arc)
      let want = 0;
      if (s === this.C.catch && flying)
        want = Math.max(
          -CATCH.arc,
          Math.min(CATCH.arc, Math.atan2(body.pos.z - s.top.z, s.top.y - body.pos.y - CATCH.hands)),
        );
      B.ang = (B.ang || 0) + (want - (B.ang || 0)) * min(1, dt * 3);
      const p = held ? hands.p : B.at || V(s.top.x, s.top.y - s.L * cos(B.ang), s.top.z + s.L * sin(B.ang));
      for (const [r, k] of [
        [B.r1, -1],
        [B.r2, 1],
      ]) {
        const a = V(s.top.x + k * 0.3, s.top.y, s.top.z),
          e = V(p.x + k * 0.3, p.y, p.z),
          d = e.clone().sub(a);
        r.position.copy(a);
        r.scale.set(1, d.length(), 1);
        r.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
      }
      B.b.position.set(p.x, p.y, p.z);
    }
    // the beds and nets sink under him
    for (const D of this.beds) {
      const b = D.b,
        on = body?.bounce?.B === b || (body && body.surf?.c?.own === b.solid.own && body.surf?.c === b.solid),
        want = on ? max(0, b.top(body.pos.x, body.pos.z) - body.pos.y) + (body.bounce ? 0 : 0.05) : 0;
      D.sag += (want - D.sag) * min(1, dt * 30 + (on ? 1 : 0));
      if (D.sag < 1e-3 && !D.dirty) continue;
      D.dirty = D.sag > 1e-3;
      const pos = D.m.geometry.attributes.position,
        a = pos.array,
        R = D.rest,
        ox = D.world ? 0 : D.m.position.x,
        oz = D.world ? 0 : D.m.position.z,
        px = on ? body.pos.x : 0,
        pz = on ? body.pos.z : 0,
        spread = b.push ? 0.9 : 1.4;
      for (let i = 0; i < a.length; i += 3) {
        const x = R[i] + ox,
          z = R[i + 2] + oz,
          d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
        a[i + 1] = R[i + 1] - D.sag * exp(-d2 / (spread * spread));
      }
      pos.needsUpdate = true;
      D.m.geometry.computeBoundingSphere();
    }
  }
  dispose() {
    this.group.parent?.remove(this.group);
    this.group.traverse((o) => o.geometry?.dispose());
  }
}
