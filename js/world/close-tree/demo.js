// ?closetree=1 (hidden): one close tree on clear ground near the intro course, and a camera that goes round it, up the trunk, out along a limb and into the twigs.
//   ?closetree=beech|tulip   another kind;  &seed=3;  ?closetree=grove: the limbs of the gibbon's grove, dressed (dressLimbs), where js/world/grove.js is there
//   view options hide, only, without (a part of a mesh's name), unlit: for measuring what costs what; push: something is in the leaves
//   ctx.closeTree = { T, view(name, options), path(t), stop(), home }      for tools/trees/shots.mjs: view holds the camera still
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { Q } from '../../ui/flags.js';
import { onFrame, ORDER } from '../../loop.js';
import { status, toast } from '../../ui/dom.js';
import { openCloseTree, dressLimbs, tierOf } from './index.js';
import { quality } from '../../render/quality.js';
import { along } from './grow.js';
import { soften } from './behind.js';

const START = [179.2, 254.8]; // the start of the intro course, scene x and z
const ORDER_LAST = ORDER.world - 1; // after the app's own camera, before whatever looks at the camera

// the widest gap between the trees not far from the course
function clearing(site, forest, wide) {
  const trees = forest?.plan.trees.filter((t) => t.kind !== 'app') || [],
    own = [...site.trees.values()].map((t) => t.pos);
  let best = null;
  const dry = site.groundAtWorld(START[0], START[1]) + 0.5; // the creek lies below that
  for (let a = -44; a <= 44; a += 4)
    for (let b = -44; b <= 44; b += 4) {
      const x = START[0] + a,
        z = START[1] + b;
      let d = wide;
      for (const t of own) d = Math.min(d, Math.hypot(t.x - x, t.z - z));
      if (d < 5) continue;
      let n = 0;
      for (const t of trees) {
        const q = Math.hypot(t.x - x, t.z - z);
        if (q < wide) n += ((t.H || 10) / 20) * (1 - q / wide);
      }
      const h = [
          [0, 0],
          [3, 0],
          [-3, 0],
          [0, 3],
          [0, -3],
        ].map(([u, v]) => site.groundAtWorld(x + u, z + v)),
        slope = Math.max(...h) - Math.min(...h),
        wet = Math.min(...h) < dry ? 9 + dry - Math.min(...h) : 0,
        v = n + wet + slope * 3 - d * 0.1 + Math.hypot(a, b) * 0.01;
      if (!best || v < best.v) best = { v, x, z };
    }
  return best || { x: START[0], z: START[1] };
}

export async function startCloseTree() {
  const site = ctx.site,
    what = Q.get('closetree'),
    kind = ['beech', 'tulip', 'oak'].includes(what) ? what : 'oak',
    seed = +(Q.get('seed') || { oak: 7, beech: 1, tulip: 1 }[kind]),
    forest = await ctx.forestReady?.catch?.(() => null);
  status('Growing one good tree…');
  const p = clearing(site, forest, 13),
    at = { x: p.x, y: site.groundAtWorld(p.x, p.z), z: p.z },
    tier = tierOf(quality.tier);
  let T;
  if (what === 'grove') {
    // the gibbon's trees, dressed; &limbs=<file>.json: any list of limbs, round 0, 0, 0
    const file = Q.get('limbs');
    let limbs;
    if (file && /^[\w./-]+\.json$/.test(file) && !file.includes('..')) {
      limbs = await (await fetch(file)).json();
      for (const l of limbs)
        for (let i = 0; i < l.pts.length; i += 4) {
          l.pts[i] += at.x;
          l.pts[i + 1] += at.y;
          l.pts[i + 2] += at.z;
        }
    } else
      limbs = (await import('../grove.js')).planGrove({ seed, groundAt: (x, z) => site.groundAtWorld(x, z), at }).limbs;
    T = await dressLimbs(limbs, { seed, kind, groundY: at.y, ...tier });
  } else T = await openCloseTree({ seed, kind, at, groundAt: (x, z) => site.groundAtWorld(x, z), ...tier });
  if (forest) {
    const { X, plan } = forest;
    plan.trees.forEach((t, i) => {
      if (Math.hypot(t.x - at.x, t.z - at.z) < 9) X[i] = 1e7;
    });
    forest.makeCells?.();
    forest.dirty = true;
  } // room for its crown
  ctx.siteGroup.add(T.group);
  console.info('close tree', T.ms, T.tree.limbs.length, 'limbs');
  status('');

  const B = T.bark,
    L = T.tree.limbs,
    cam = ctx.camera,
    o = B.contact(),
    v = new THREE.Vector3(),
    w = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);
  const boughs = L.filter((l) => l.order === 1 && l.kind === 'limb' && !l.part).sort(
      (a, b) => B.length[b.id] - B.length[a.id],
    ),
    low = boughs.filter((l) => l.pts[1] - at.y < 6).sort((a, b) => b.pts[7] - a.pts[7])[0] || boughs[0] || L[0];
  // a place on top of a limb (turn: that many radians round it), and the limb's way there
  const on = (l, s, turn = 0) => {
    const q = along(L[l], Math.min(s, B.length[l] - 0.02)),
      t = new THREE.Vector3(q[4], q[5], q[6]).normalize(),
      a = new THREE.Vector3(0, 1, 0).addScaledVector(t, -t.y);
    if (a.lengthSq() < 0.05) a.set(1, 0, 0).addScaledVector(t, -t.x);
    a.normalize().applyAxisAngle(t, turn);
    B.project({ x: q[0] + a.x * (q[3] + 0.04), y: q[1] + a.y * (q[3] + 0.04), z: q[2] + a.z * (q[3] + 0.04) }, o);
    return { p: new THREE.Vector3(o.x, o.y, o.z), n: new THREE.Vector3(o.nx, o.ny, o.nz), t };
  };
  const place = (eye, look, focus, reach = 0, fov = 55) => {
    for (let k = 0; k < 3 && B.project(eye, o) && o.d < 0.06; k++)
      eye.set(o.x + o.nx * 0.07, o.y + o.ny * 0.07, o.z + o.nz * 0.07);
    cam.position.copy(eye);
    cam.up.copy(up);
    cam.lookAt(look);
    if (cam.fov !== fov || cam.near !== 0.02) {
      cam.fov = fov;
      cam.near = 0.02;
      cam.updateProjectionMatrix();
    }
    ctx.controls.target.copy(look);
    cam.updateMatrixWorld();
    T.focus(focus || look, reach);
    soften(Q.get('soft') !== '0' && eye.distanceTo(look) < 2.4);
  };
  const ring = (dist, az, h, aim) => {
    v.set(at.x + Math.sin(az) * dist, 0, at.z + Math.cos(az) * dist);
    v.y = Math.max(site.groundAtWorld(v.x, v.z) + 0.3, at.y + h);
    w.set(at.x, at.y + aim, at.z);
    place(v, w, w);
  };
  // from behind somebody who sits at s on a limb: dist behind, high above, side to the side
  const follow = (l, s, { dist = 0.45, high = 0.16, side = 0.05, turn = 0, back = 1, ahead = 0.12 } = {}) => {
    const q = on(l, s, turn),
      e = q.p
        .clone()
        .addScaledVector(q.t, -dist * back)
        .addScaledVector(q.n, high)
        .addScaledVector(w.crossVectors(q.t, q.n), side),
      f = q.p.clone().addScaledVector(q.n, 0.04);
    B.project(e, o) && o.d < 0.05 && e.addScaledVector(v.set(o.nx, o.ny, o.nz), 0.05 - o.d);
    place(e, f.clone().addScaledVector(q.t, ahead * back), f, 0.09);
  };
  const ends = L.filter((l) => !l.part && B.length[l.id] > 0.9 && l.pts[l.pts.length - 1] < 0.0055)
      .sort((a, b) => a.pts[a.pts.length - 3] - b.pts[b.pts.length - 3])
      .slice(0, 300),
    tip = (k) => ends[Math.floor(k * 7919) % ends.length] || low; // the lowest ones
  const views = {
    whole: (q) => ring(q.dist || 27, q.az || 0.6, q.high || 2.0, 7.2),
    ten: (q) => ring(q.dist || 10, q.az || 0.6, 1.7, q.aim || 4.6),
    three: (q) => ring(q.dist || 3.2, q.az || 0.6, q.high || 1.6, q.aim || 1.9),
    trunk: (q) => {
      const r = B.ray(
        { x: at.x + Math.sin(q.az || 0.6) * 4, y: at.y + (q.high || 1.5), z: at.z + Math.cos(q.az || 0.6) * 4 },
        { x: at.x, y: at.y + (q.high || 1.5), z: at.z },
        o,
      );
      v.set(r.x, r.y, r.z);
      w.set(r.nx, r.ny, r.nz);
      const d = q.dist || 0.6,
        f = v.clone(),
        s = new THREE.Vector3().crossVectors(up, w).normalize();
      place(
        v
          .clone()
          .addScaledVector(w, d * 0.9)
          .addScaledVector(s, d * (q.side ?? 0.35))
          .add(new THREE.Vector3(0, -d * (q.low ?? 0.25), 0)),
        f,
        f.clone().addScaledVector(w, 0.04),
        0.09,
      );
    },
    limb: (q) => follow(q.limb ?? low.id, q.s ?? 2.6, q),
    twig: (q) => {
      const l = q.limb ?? tip(q.k ?? 0.37).id;
      follow(l, B.length[l] - (q.from ?? 0.12), { dist: 0.6, high: 0.2, side: 0.22, ahead: 0.05, ...q });
    },
    fork: (q) => {
      const l = L[q.limb ?? low.id],
        g = on(l.id, q.s ?? B.spot(Math.max(0, l.parent), l.s0).r * 1.2 + 0.1, q.turn || 0),
        d = q.dist || 0.9;
      place(
        g.p
          .clone()
          .addScaledVector(g.t, d * 0.75)
          .addScaledVector(g.n, d * (q.high ?? 0.45))
          .addScaledVector(w.crossVectors(g.t, g.n), d * (q.side ?? 0.5)),
        g.p,
        g.p,
        0.05,
      );
    },
    mark: (q) => {
      const M = T.tree.marks.find((m) => m.kind === (q.kind || 'hole')) || T.tree.marks[0],
        d = q.dist || 0.6;
      v.set(M.x, M.y, M.z);
      w.set(M.nx, M.ny, M.nz);
      place(
        v
          .clone()
          .addScaledVector(w, d)
          .add(new THREE.Vector3(-w.z * d * (q.side ?? 0.4), d * 0.1, w.x * d * (q.side ?? 0.4))),
        v,
        v.clone().addScaledVector(w, 0.05),
        0.05,
      );
    },
    foot: (q) => {
      const a = q.az || 0.9,
        d = q.dist || 1.7;
      v.set(at.x + Math.sin(a) * d, 0, at.z + Math.cos(a) * d);
      v.y = site.groundAtWorld(v.x, v.z) + (q.high || 0.35);
      w.set(at.x + Math.sin(a) * 0.5, at.y + 0.25, at.z + Math.cos(a) * 0.5);
      place(v, w, w, 0);
    },
  };
  let held = null,
    t = 0;
  // the round: 20 s at 10 m, 14 s up the trunk, 16 s out along a limb, 10 s in the twigs
  const path = (s) => {
    s %= 60;
    if (s < 20) views.ten({ az: (s / 20) * 6.283, aim: 4.8 });
    else if (s < 34)
      views.trunk({
        az: 0.6 + (s - 20) * 0.05,
        high: 0.5 + ((s - 20) / 14) * (Math.max(1.5, L[low.id].pts[1] - at.y) - 0.9),
        low: 0.5,
      });
    else if (s < 50) follow(low.id, 0.7 + ((s - 34) / 16) * (B.length[low.id] - 1.2), { dist: 0.4, high: 0.14 });
    else views.twig({ k: 0.37, dist: 0.55, side: 0.2 + 0.1 * Math.sin(s), from: 0.35 - (s - 50) * 0.03 });
  };
  onFrame(
    'close tree',
    (dt) => {
      if (held) held();
      else if (Q.get('walk') !== '0') path((t += dt));
      T.update(cam, dt);
    },
    ORDER_LAST,
  );
  ctx.closeTree = {
    T,
    home: at,
    low: low.id,
    views: Object.keys(views),
    view: (name, q = {}) => {
      T.group.visible = !q.hide;
      T.group.traverse((o) => {
        if (o.isMesh)
          o.layers.set((q.only && !o.name.includes(q.only)) || (q.without && o.name.includes(q.without)) ? 9 : 0);
      });
      T.set({ shadow: !q.hide && !q.unlit });
      held = () => {
        views[name](q);
        T.push(0, T.uniforms.uFocus.value, 0.28, q.push ? 1 : 0);
      };
      held();
    },
    path: (s) => {
      held = () => path(s);
      held();
    },
    run: (s0 = 0) => {
      held = null;
      t = s0;
    },
    stop: () => {
      held = () => {};
    },
  };
  if (what === 'oak' || what === '1') toast('Drag does nothing here: the camera goes round by itself', 2500);
  return ctx.closeTree;
}
