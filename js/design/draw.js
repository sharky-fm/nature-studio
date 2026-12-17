// Draws one placed component (platform, net, swing, ...) from its evaluation: one function per type.
// Each adds meshes and lines to the group `g`. What Move mode needs to stand on a thing is left in userData
// (walk = a floor, span = a line or net), see js/move.js rebuildWorld.
import * as THREE from 'three';
import * as DC from '../design-core.js';
import { ctx } from '../ctx.js';
import { rad, lvlColor } from '../util.js';
import { mat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { attachMarker, attachPos, box, deckMesh, ghostMarker, line, railing, tubeLine } from './parts.js';
import { addSwingRider, solidRope } from './swing-rider.js';
import { CLASSIC, NEW } from '../ui/flags.js';
import { SPAN_HALF, walkables } from '../move/design-world.js';
import { TYPES } from '../scene-format.js';
import { hostOf } from '../treehouse/ways.js';

const WAYS = CLASSIC.value ? null : await import('../move/blockers.js'); // where a rail has its gap and a cabin its door: what is drawn is what Move mode meets

const DRAW = {
  platform: drawPlatform,
  cabin: drawPlatform,
  deck: drawDeck,
  bridge: drawSpan,
  net: drawSpan,
  hammock: drawHammock,
  portaledge: drawPortaledge,
  swing: drawSwing,
  tarzan: drawTarzan,
  zipline: drawZip,
  ladder: drawWay,
  stair: drawWay,
  slide: drawWay,
  pole: drawWay,
};

const merging = () => !CLASSIC.value && !!NEW.mergeParts; // a node test that draws without js/new.js gets the plain parts, which stand in the same places

// c = the component, ev = its evaluation (js/design-core.js evalComp). An item that does not fit is drawn as a ghost.
export function drawComp(c, ev) {
  const g = new THREE.Group();
  g.userData.compId = c.id;
  if (ev.error) return g;
  const { o, A, B } = ev,
    k = { c, ev, g, o, A, B, p: c.params, ghost: !!o.nofit, rootA: A.root.position };
  DRAW[c.type]?.(k);
  if (c.type !== 'swing' && c.type !== 'tarzan') markers(k);
  if (!merging()) return setShadows(g);
  NEW.mergeParts(g); // one mesh per material instead of one per plank
  if (NEW.dress && !k.ghost) {
    // the default look: the plain parts stay for the tap and for Move mode, unseen
    for (const m of g.children)
      if (m.isMesh && !m.userData.anim && m.material.userData.kind === 'world') m.visible = false;
    for (const m of NEW.dress(k)) g.add(m);
  }
  return setShadows(g);
}
function markers({ g, o, ghost }) {
  if (!ghost) for (const a of o.attach) attachMarker(g, a);
}

const WALKED = new Set(['platform', 'cabin', 'deck', 'bridge', 'net']);
function evalQuietly(c) {
  // of a component that is still to be drawn; its tree keeps the partner it has now
  const r = ctx.site.trees.get(c.trees[0]),
    A = r && DC.modelOf(r, ctx.design),
    was = A?.spec.partner,
    ev = DC.evalComp(ctx.site, ctx.design, c);
  if (A) A.spec.partner = was;
  return ev;
}
// the rail, with its gaps: to step off at, where a bridge, a net or another deck begins, and where a ladder, stair, slide or pole arrives
function rail(k, deck, w, l) {
  const { c, ghost } = k;
  const all =
      WAYS && !ghost
        ? ctx.design.components.flatMap((x) =>
            WALKED.has(x.type) ? walkables(x, ctx.evals.get(x.id) || evalQuietly(x)) : [],
          )
        : null,
    own = all?.find((s) => s.compId === c.id) || null,
    gates = own
      ? ctx.design.components
          .filter((x) => TYPES[x.type]?.way && hostOf(ctx.design, x)?.id === c.id)
          .map((x) => (ctx.evals.get(x.id) || evalQuietly(x)).way?.gate)
          .filter(Boolean)
      : [];
  k.rail = WAYS ? (own ? WAYS.railOf(own, all, ctx.site.groundAtWorld, gates) : WAYS.railRuns(w, l, 'z+')) : null;
  railing(deck, w, l, k.rail);
}
function drawPlatform(k) {
  const { c, g, o, A, B, p, ghost, rootA } = k;
  let center,
    yaw = rad(p.rotDeg);
  if (c.type === 'cabin' && B) {
    center = rootA.clone().lerp(B.root.position, 0.5);
    center.y = rootA.y + p.y;
    yaw = A.spec.partner.az + Math.PI / 2;
  } else center = rootA.clone().add(new THREE.Vector3(0, p.y, 0));
  const deck = deckMesh(p.w, p.l, ghost ? mat('ghost') : mat('wood'));
  deck.position.copy(center);
  deck.rotation.y = yaw;
  g.add(deck);
  if (!ghost) deck.userData.walk = { w: p.w, l: p.l, top: 0.025 }; // Move mode: a floor the body can stand on
  if (c.type === 'platform' || p.timber) rail(k, deck, p.w, p.l);
  if (c.type === 'cabin') {
    const room = new THREE.Group();
    room.position.copy(center);
    room.rotation.y = yaw;
    g.add(room);
    const W = Math.min(2.4, p.w - 0.4),
      Lr = Math.min(3, p.l - 0.4),
      H = 2.2;
    const wallM = ghost ? mat('ghost') : mat('wall');
    if (WAYS)
      for (const [x0, z0, x1, z1, y0, y1] of WAYS.cabinPlan(p.w, p.l).walls) {
        const m = box(Math.abs(x1 - x0) || 0.08, y1 - y0, Math.abs(z1 - z0) || 0.08, wallM);
        m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        room.add(m);
      }
    else
      for (const [x, z, a, b] of [
        [0, -Lr / 2, W, 0.08],
        [0, Lr / 2, W, 0.08],
        [-W / 2, 0, 0.08, Lr],
        [W / 2, 0, 0.08, Lr],
      ]) {
        const m = box(a, H, b, wallM);
        m.position.set(x, H / 2, z);
        room.add(m);
      }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(W, Lr) / 2 + 0.3, 1.2, 4, 1, true), mat('roof'));
    roof.rotation.y = Math.PI / 4;
    roof.position.y = H + 0.6;
    roof.scale.set(W / Lr > 1 ? 1 : W / Lr, 1, 1);
    room.add(roof);
    const win = box(0.7, 0.55, 0.02, mat('window'));
    win.position.set(0, 1.35, Lr / 2 + 0.05);
    room.add(win);
  }
  if (!ghost && o.kind === 'suspended')
    o.attach.forEach((a, i) => {
      const cw = o.corners[i].clone().add(rootA);
      g.add(line([attachPos(a), cw]));
    });
  if (!ghost && (o.kind === 'tab' || o.kind === 'cabin') && !B) {
    // knee braces from the deck edge down to the lower TABs
    for (const a of o.attach.filter((t) => t.y < p.y - 0.5)) {
      const tp = attachPos(a),
        dir = tp.clone().sub(rootA).setY(0).normalize();
      const edge = rootA
        .clone()
        .add(dir.multiplyScalar(Math.min(p.w, p.l) / 2 - 0.1))
        .setY(rootA.y + p.y - 0.12);
      g.add(line([tp, edge], mat('woodLine')));
    }
  }
}

function drawDeck(k) {
  const { g, A, B, p, ghost, rootA } = k;
  const center = rootA.clone().lerp(B.root.position, 0.5);
  center.y = rootA.y + p.y; // level deck at the main tree's height
  const len = A.spec.partner.dist + 1.2;
  const deck = deckMesh(p.w, len, ghost ? mat('ghost') : mat('wood'));
  deck.position.copy(center);
  deck.rotation.y = A.spec.partner.az;
  g.add(deck);
  if (!ghost) deck.userData.walk = { w: p.w, l: len, top: 0.025 };
  rail(k, deck, p.w, len);
}

// a rope bridge (one line to walk along) or a net: both hang between two attachment points with a sag
function drawSpan({ c, g, o, p, ghost }) {
  const [a1, a2] = o.attach,
    P1 = attachPos(a1),
    P2 = attachPos(a2);
  const span = P1.distanceTo(P2),
    sag = (p.sagPct / 100) * span;
  const along = P2.clone().sub(P1).setY(0).normalize(),
    side = new THREE.Vector3(-along.z, 0, along.x);
  if (!ghost)
    g.userData.span = {
      P1: P1.clone(),
      P2: P2.clone(),
      sag,
      half: c.type === 'net' ? p.width / 2 : SPAN_HALF[p.style] || 0.42,
      net: c.type === 'net',
    }; // Move mode: walkable line / net
  const at = (u, off = 0, extraY = 0) =>
    P1.clone()
      .lerp(P2, u)
      .add(side.clone().multiplyScalar(off))
      .add(new THREE.Vector3(0, -sag * 4 * u * (1 - u) + extraY, 0));
  if (c.type === 'bridge') {
    const n = Math.max(6, Math.round(span / 0.35));
    for (let k = 1; k < n; k++) {
      const u = k / n,
        q = at(u);
      const pl = box(0.75, 0.04, 0.16, mat('wood'));
      pl.position.copy(q);
      pl.lookAt(q.clone().add(along));
      g.add(pl);
    }
    for (const s of [-0.4, 0.4]) {
      const pts = [],
        hand = [];
      for (let k = 0; k <= 24; k++) {
        pts.push(at(k / 24, s));
        hand.push(at(k / 24, s, 1.0));
      }
      g.add(line(pts));
      g.add(line(hand));
    }
  } else {
    const wdt = p.width,
      nL = 7,
      nT = Math.max(8, Math.round(span / 0.5));
    for (let i = 0; i < nL; i++) {
      const off = -wdt / 2 + (wdt * i) / (nL - 1),
        pts = [];
      for (let k = 0; k <= 24; k++) {
        const u = k / 24,
          taper = Math.min(1, 4 * u * (1 - u) * 1.6 + 0.08);
        pts.push(at(u, off * taper, -0.15 * Math.sin(Math.PI * u) * (1 - Math.abs(off) / (wdt / 2))));
      }
      g.add(line(pts, mat('net')));
    }
    for (let k = 1; k < nT; k++) {
      const u = k / nT,
        taper = Math.min(1, 4 * u * (1 - u) * 1.6 + 0.08),
        pts = [];
      for (let i = 0; i <= 10; i++) {
        const off = (-wdt / 2 + (wdt * i) / 10) * taper;
        pts.push(at(u, off, -0.15 * Math.sin(Math.PI * u) * (1 - Math.abs(off) / (wdt / 2))));
      }
      g.add(line(pts, mat('net')));
    }
  }
}

function drawHammock({ g, o, ghost, rootA }) {
  if (!ghost) {
    const [a1, a2] = o.attach,
      P1 = attachPos(a1),
      P2 = attachPos(a2);
    let e1, e2;
    const gy = Math.min(ctx.site.groundAtWorld(P1.x, P1.z), ctx.site.groundAtWorld(P2.x, P2.z));
    if (o.mode === 'two') {
      e1 = P1.clone().lerp(P2, 0.14);
      e2 = P1.clone().lerp(P2, 0.86);
      e1.y -= 0.35;
      e2.y -= 0.35;
    } else {
      e1 = P1.clone();
      e2 = P2.clone();
      e1.y = e2.y = gy + 1.25;
    }
    g.add(line([P1, e1]));
    g.add(line([P2, e2]));
    const n = 18,
      side = new THREE.Vector3(-(e2.z - e1.z), 0, e2.x - e1.x).normalize().multiplyScalar(0.55),
      pos = [],
      idx = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1),
        q = e1.clone().lerp(e2, t);
      q.y -= Math.sin(Math.PI * t) * 0.5;
      const wd = Math.sin(Math.PI * t) ** 0.6;
      pos.push(q.x + side.x * wd, q.y, q.z + side.z * wd, q.x - side.x * wd, q.y, q.z - side.z * wd);
    }
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, mat('fabric')));
  } else g.add(ghostMarker(rootA));
}

function drawPortaledge({ g, o, ghost, rootA }) {
  if (!ghost) {
    const a = o.attach[0],
      P = attachPos(a),
      gy = ctx.site.groundAtWorld(P.x, P.z);
    const led = new THREE.Group();
    led.position.set(P.x, Math.max(gy + 2, P.y - 1.6), P.z);
    led.rotation.y = a.limb.az + Math.PI / 2;
    g.add(led);
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.75).rotateX(-Math.PI / 2), mat('ledge'));
    led.add(bed);
    const frame = [
      [-1.05, -0.375],
      [1.05, -0.375],
      [1.05, 0.375],
      [-1.05, 0.375],
    ].map(([x, z]) => new THREE.Vector3(x, 0, z));
    frame.push(frame[0].clone());
    led.add(line(frame, mat('steelLine')));
    led.updateMatrixWorld(true);
    const hub = led.localToWorld(new THREE.Vector3(0, 1, 0));
    g.add(line([P, hub]));
    for (const f of frame.slice(0, 4)) g.add(line([hub, led.localToWorld(f.clone())]));
  } else g.add(ghostMarker(rootA));
}

function drawSwing(k) {
  const { c, g, ev, ghost, rootA } = k;
  if (ghost || !ev.swing) {
    g.add(ghostMarker(rootA));
    return;
  }
  markers(k); // first, so the arcs are drawn after them
  const { geo, res, verdict } = ev.swing,
    W = geo.W;
  g.add(
    tubeLine(
      res.arc.map((f) => W(f.b[0][0], f.b[0][1])),
      0xffd27a,
      0.04,
    ),
  );
  g.add(
    tubeLine(
      res.arc.map((f) => W(f.b[4][0], f.b[4][1])),
      0xff9d3c,
      0.06,
    ),
  );
  const fl = res.run.filter((f) => !f.att).map((f) => W(f.b[2][0], f.b[2][1]));
  if (fl.length > 1) g.add(tubeLine(fl, 0x8fd6ff, 0.05));
  if (res.landing) {
    const x = res.landing.x,
      q = W(x, geo.ground(x) + 0.08);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 1.0, 32).rotateX(-Math.PI / 2),
      mat('spot', { color: lvlColor[verdict.rows[verdict.rows.length - 1].lvl] }),
    );
    ring.renderOrder = 4;
    ring.position.copy(q);
    g.add(ring);
  }
  // the animated rider (replays the simulated run: swing, let go, land)
  const rope = line([geo.anchor, geo.anchor], mat('rope')),
    body = line([geo.anchor, geo.anchor, geo.anchor, geo.anchor, geo.anchor], mat('rider'));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), mat('skin'));
  rope.userData.anim = body.userData.anim = head.userData.anim = true;
  const anchor = new THREE.Vector3(geo.anchor.x, geo.ya, geo.anchor.z);
  if (merging()) {
    const solid = NEW.swingRope ? NEW.swingRope(res.L) : solidRope(),
      low = anchor.clone().add(new THREE.Vector3(0, -res.L, 0));
    solid.userData.anim = true;
    rope.geometry.setFromPoints([anchor, low]);
    rope.visible = false; // the line is for the tap
    g.add(solid, rope, body, head);
    addSwingRider({ compId: c.id, frames: res.run, W, solid, low, body, head, anchor });
    return;
  }
  g.add(rope, body, head);
  addSwingRider({ compId: c.id, frames: res.run, W, rope, body, head, anchor });
}

// A zip line: its cable (js/treehouse/zipline.js cableOf); Move mode rides it from the evaluation (js/move/world.js zips)
function drawZip({ g, ev, ghost, rootA }) {
  const C = ev.zip;
  if (ghost || !C) {
    g.add(ghostMarker(rootA));
    return;
  }
  const pts = Array.from({ length: 41 }, (_, i) => C.at(i / 40));
  g.add(tubeLine(pts, 0x9aa3ab, 0.025));
  const t = box(0.12, 0.1, 0.22, mat('steel'));
  t.position.copy(C.at(Math.min(0.3, 1.2 / C.L))).add(new THREE.Vector3(0, -0.08, 0));
  g.add(t);
}
// A Tarzan swing: its cable, and the rope as a rope swing has it
function drawTarzan(k) {
  const { g, ev, ghost } = k;
  if (!ghost && ev.swing?.geo?.cable) {
    const C = ev.swing.geo.cable;
    g.add(
      tubeLine(
        Array.from({ length: 21 }, (_, i) => C.at(i / 20)),
        0x9aa3ab,
        0.025,
      ),
    );
  }
  drawSwing(k);
}

// A ladder, stair, slide or fire pole (js/treehouse/ways.js): plain parts for the tap and for ?classic=1, the surfaces it carries for
// Move mode in userData.surfs. js/treehouse/ways-look.js dresses it.
function drawWay({ c, g, ev, ghost, rootA }) {
  const way = ev.way;
  if (ghost || !way) {
    g.add(ghostMarker(rootA));
    return;
  }
  g.userData.surfs = way.surfs;
  const L = way.look,
    beam = (a, b, wd, h, m = mat('wood')) => {
      const d = b.clone().sub(a),
        bx = box(wd, h, d.length(), m);
      bx.position.copy(a).lerp(b, 0.5);
      bx.lookAt(b);
      g.add(bx);
      return bx;
    };
  if (c.type === 'ladder') {
    const s = c.params.style === 'rope' ? 0.22 : 0.25;
    for (const k of [-1, 1])
      beam(L.from.clone().addScaledVector(way.t, k * s), L.to.clone().addScaledVector(way.t, k * s), 0.05, 0.05);
    const n = Math.max(2, Math.round((L.to.y - L.from.y) / 0.3));
    for (let i = 1; i < n; i++) {
      const p = L.from.clone().lerp(L.to, i / n);
      beam(p.clone().addScaledVector(way.t, -s), p.clone().addScaledVector(way.t, s), 0.04, 0.04);
    }
  } else if (c.type === 'pole') {
    beam(L.from, L.to, 0.09, 0.09, mat('steel'));
    beam(L.post.clone().setY(way.Y), L.post.clone().setY(L.to.y + 0.1), 0.1, 0.1);
  } else if (c.type === 'stair' && c.params.style === 'straight') beam(L.low, L.high, 0.86, 0.06);
  else if (c.type === 'stair') {
    beam(L.C.clone(), L.C.clone().setY(L.Y + 1), 0.2, 0.2);
    const n = Math.max(3, Math.round((L.Y - L.y0) / 0.38));
    for (let i = 1; i <= n; i++) {
      const a = L.a0 + (L.sweep * i) / n,
        y = L.y0 + ((L.Y - L.y0) * i) / n;
      beam(
        new THREE.Vector3(L.C.x, y, L.C.z),
        new THREE.Vector3(L.C.x + Math.cos(a) * L.R, y, L.C.z + Math.sin(a) * L.R),
        0.34,
        0.05,
      );
    }
  } else if (c.type === 'slide') beam(L.start.clone().setY(L.bottom + 0.2), L.end, 0.62, 0.05);
}
