// Squirrel mode while it is on (js/move/squirrel-mode.js is the switch): the tree in the wood, the body, the lens, the flight of the lens from the person down to him and back, ten acorns, three lessons.
//
//   growTree(site)            → the close tree (js/world/close-tree), not yet in the scene
//   waiting(m)                → off(): the picture of the wait
//   figureFor(m, T)           → an animator: the true squirrel, or the simple one when his files cannot be had
//   new Stage(m, T, figure, site)   puts everything on;   .frame(dt) every frame;   .leave(fly, done) gives everything back as it was: at once, and the lens after it
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { makeAnimator } from '../anim/interface.js';
import { AO } from '../render/post/ao.js';
import { quality } from '../render/quality.js';
import { openCloseTree, tierOf } from '../world/close-tree/index.js';
import { soften } from '../world/close-tree/behind.js';
import { MODE } from './modes.js';
import { LOD } from '../world/forest/index.js';
import { Squirrel } from './squirrel.js';
import { SquirrelView, VIEW } from './squirrel-view.js';
import { TIME } from './squirrel-tune.js';
import { placeOf, acornsOf, waterOf, patchOf, ROOM, PATCH, TREE } from './squirrel-place.js';
import './squirrel-plain.js';

const FLY = 2.1,
  KEY = 'nature-studio:squirrel-done',
  NUT =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.500V6M5 10.500C5 7.500 8 6 12 6s7 1.500 7 4.500zM6.500 10.500c0 5 2.500 8.500 5.500 10.500 3-2 5.500-5.500 5.500-10.500"/></svg>'.replace(
      /(\.\d)00/g,
      '$1',
    );
const touch = () => document.documentElement.classList.contains('touch'),
  ease = (u) => u * u * u * (u * (6 * u - 15) + 10),
  clamp = THREE.MathUtils.clamp,
  small = () => matchMedia('(pointer: coarse)').matches;

export async function growTree(site) {
  const at = placeOf(site);
  if (!ctx.forest && ctx.forestReady) await ctx.forestReady.catch(() => null); // its trees go into his wood: wait for them
  const tier = tierOf(quality.tier);
  return openCloseTree({
    ...TREE,
    at,
    forest: patchOf(ctx.forest?.plan?.trees, at), // the trees round it: he climbs them too
    groundAt: (x, z) => site.groundAtWorld(x, z),
    ...tier,
    leaves: Math.min(tier.leaves, 0.8),
  });
}
export async function figureFor(m, T) {
  let f = null;
  try {
    await import('../anim/squirrel.js');
    f = makeAnimator('squirrel', m.group, { bark: T.bark, tree: T, world: m.world, phone: small(), say: () => {} });
    f.time = TIME; // the body lives by the same clock as the rules
    if (await Promise.race([f.ready, new Promise((r) => setTimeout(() => r(true), 6000))])) return f;
  } catch (e) {
    console.warn('squirrel: ' + e.message);
  }
  f?.dispose?.();
  return makeAnimator('squirrel-plain', m.group);
}

// ---------------------------------------------------------------- what is on the screen
const CSS = `.mode-squirrel #pstat, .mode-squirrel #pprompt { display:none !important; } .mode-squirrel #pfirst, .mode-squirrel #mAct, .mode-squirrel #mCrouch { display:none !important; }
#sqwait { position:absolute; left:50%; top:42%; transform:translate(-50%,-50%); display:grid; justify-items:center; gap:.5rem; padding:1rem 1.4rem .9rem; border-radius:18px; background:rgba(33,29,24,.86); animation:teachin2 .35s ease-out; } @keyframes teachin2 { from { opacity:0; } }
#play #sqwait svg { width:120px; height:120px; } #sqwait path { stroke:#d9c9a4; stroke-width:2.2; fill:none; stroke-linecap:round; stroke-dasharray:1; stroke-dashoffset:1; animation:sqgrow 5.5s ease-out forwards; } #sqwait path.leaf { stroke:#a9c777; animation:sqgrow 1.4s ease-out infinite alternate; } @keyframes sqgrow { to { stroke-dashoffset:0; } } #sqwait b { font-size:1.1rem; } #sqwait span { color:var(--hud-dim); font-size:.9rem; }
#sqnuts { position:absolute; right:var(--edge-r); top:var(--edge-t); display:flex; align-items:center; gap:.4rem; height:44px; padding:0 .85rem 0 .65rem; border-radius:12px; background:var(--hud); font-weight:650; font-size:1.05rem; } #sqnuts svg { color:#e0b45e; } #sqnuts.pop { animation:sqpop .45s ease-out; } @keyframes sqpop { 35% { transform:scale(1.22); background:var(--go); color:var(--on-sun); } }
#sqend { pointer-events:auto; position:absolute; left:50%; top:36%; transform:translate(-50%,-50%); text-align:center; padding:1.1rem 1.6rem 1rem; border-radius:18px; background:rgba(33,29,24,.93); animation:teachin2 .4s ease-out; } #sqend b { display:block; font-size:1.5rem; } #sqend p { margin:.3rem 0 .8rem; color:var(--hud-dim); } #play #sqend button { min-height:44px; padding:0 1.1rem; margin:0 .2rem; border:0; border-radius:12px; background:var(--bark-2); color:var(--hud-ink); font-weight:600; } #play #sqend button.go { background:var(--go); color:var(--on-sun); }
@media (max-width:640px) { .mode-squirrel #pteach { top:calc(var(--edge-t) + 54px); } } @media (prefers-reduced-motion: reduce) { #sqwait path { animation:none; stroke-dashoffset:0; } }`;
function style() {
  if (!document.getElementById('sqstyle'))
    document.head.append(Object.assign(document.createElement('style'), { id: 'sqstyle', textContent: CSS }));
}
export function waiting(m) {
  style();
  const d = document.createElement('div'),
    P = (p, c = '') => `<path pathLength="1" class="${c}" d="${p}"/>`;
  d.id = 'sqwait';
  d.setAttribute('role', 'status');
  d.innerHTML = `<svg viewBox="0 0 120 120">${P('M60 116C58 96 61 82 59 62') + P('M60 92C50 84 38 82 22 84') + P('M59 80C70 72 84 70 102 72') + P('M59 62C52 48 40 42 26 34') + P('M59 62C62 46 70 32 84 20') + P('M42 45C38 34 38 26 42 14') + P('M73 37C84 36 94 40 106 46')}${P('M22 84c-6-6-12-4-14 1 5 4 10 3 14-1', 'leaf') + P('M102 72c5-7 12-6 14-1-4 5-10 5-14 1', 'leaf') + P('M26 34c-8-1-12-7-10-12 7 0 10 5 10 12', 'leaf') + P('M84 20c0-8 5-13 11-12 1 7-4 12-11 12', 'leaf') + P('M42 14c-4-6-2-11 2-12 4 4 3 9-2 12', 'leaf')}</svg><b>A big oak grows</b><span>a few seconds</span>`;
  m.ui.dom.append(d);
  return () => d.remove();
}

// ---------------------------------------------------------------- the acorns
const line = [
  [0.0004, -11],
  [0.0007, 2],
  [0.0052, 3],
  [0.008, 7],
  [0.0088, 11],
  [0.0084, 14.5],
  [0.0071, 14.2],
  [0.0073, 18],
  [0.0066, 24],
  [0.0042, 29],
  [0.001, 31.5],
  [0.00001, 32.5],
].map(([x, y]) => new THREE.Vector2(x * 1.35, y * 0.00135));
class Nuts {
  constructor(list, group) {
    this.list = list;
    this.group = group;
    this.geo = new THREE.LatheGeometry(line, 16);
    const c = new Float32Array(this.geo.attributes.position.count * 3),
      p = this.geo.attributes.position,
      A = new THREE.Color(0x7a5630),
      B = new THREE.Color(0xb98238),
      k = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      k.copy(p.getY(i) < 0.0198 ? A : B).toArray(c, i * 3);
    }
    this.geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      emissive: 0x5a3a10,
      emissiveIntensity: 0.5,
    });
    this.glow = new THREE.SpriteMaterial({
      map: spot(),
      color: 0xffcf6a,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.all = list.map((a) => {
      const o = new THREE.Group(),
        nut = new THREE.Mesh(this.geo, this.mat),
        s = new THREE.Sprite(this.glow);
      nut.rotation.z = Math.PI - 0.5;
      nut.position.y = 0.022;
      s.scale.setScalar(0.16);
      s.position.y = 0.02;
      o.add(nut, s);
      o.position.set(a.x, a.y, a.z);
      o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(a.nx, a.ny, a.nz));
      group.add(o);
      return { a, o, s, t: -1 };
    });
  }
  frame(dt, time, eye, mouth) {
    for (const n of this.all) {
      const { a, o, s } = n;
      if (a.got) {
        if (n.t < 0) {
          n.t = 0;
          n.from = o.position.clone();
        }
        n.t += dt;
        const u = Math.min(1, n.t / 0.22);
        o.position.lerpVectors(n.from, mouth, u);
        o.scale.setScalar(1 - 0.6 * u);
        o.visible = u < 1;
      } else {
        n.t = -1;
        o.visible = true;
        const d = eye.distanceTo(o.position);
        s.scale.setScalar(clamp(0.05 * d, 0.07, 0.5) * (1 + 0.12 * Math.sin(time * 2.6 + a.x * 9)));
      }
    }
  }
  again() {
    for (const n of this.all) {
      n.a.got = false;
      n.t = -1;
      n.o.position.set(n.a.x, n.a.y, n.a.z);
      n.o.scale.setScalar(1);
    }
  }
  dispose() {
    for (const n of this.all) n.o.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    this.glow.map.dispose();
    this.glow.dispose();
  }
}
function spot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'),
    g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,.75)');
  g.addColorStop(0.35, 'rgba(255,255,255,.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------- the whole of it
export class Stage {
  constructor(m, T, figure, site) {
    Object.assign(this, { m, T, figure, site, time: 0, rustle: 0, done: null, state: 'on' });
    style();
    const { camera, controls } = m.api,
      b = m.body;
    this.ao = [AO.radius, AO.power];
    AO.radius = 0.16;
    AO.power = 1.4; // soft shade in corners as large as he is: a hand wide, not a metre
    const home = (this.home = {
      animator: m.animator,
      chase: m.rig.chase,
      cam: m.rig.cam,
      pos: b.pos.clone(),
      yaw: b.yaw,
      ring: m.ring,
      shadow: m.effects.shadow,
      near: camera.near,
      fov: camera.fov,
      enabled: controls.enabled,
      up: camera.up.clone(),
    });
    m.stopRecord?.(true);
    m.run = null;
    m.stopReplay?.();
    m.endTape?.();
    if (home.cam === 'first') m.rig.setCam('follow');
    this.keepOut();
    this.fly = this.from();
    this.room(true);
    (ctx.siteGroup || ctx.scene).add(T.group);
    // ---- his world: the skin of the tree, the ground with what lies on it, the trunks near by
    const F = site.forest?.trunks || ctx.forest?.trunks || site.forest,
      W = m.world,
      ground = (x, z) => {
        const y = site.groundAtWorld(x, z);
        return W.real ? Math.max(y, W.support(x, z, y + 0.9).y) : y;
      },
      tree = T.tree,
      mine = new Set((T.wood || []).map((l) => l.tree)); // the forest's trees that are in his wood: not as plain trunks once more
    const me = (this.me = new Squirrel({
      bark: T.bark,
      ground,
      water: waterOf(site),
      home: tree.at,
      trunks: F?.near
        ? (x, z, r) =>
            F.near(x, z, r).filter((t) => Math.hypot(t.x - tree.at.x, t.z - tree.at.z) >= ROOM && !mine.has(t.id))
        : null,
      trunkAt: F?.at ? (t, h, o) => F.at(t, h, o) : null,
      roam: T.wood?.length ? [PATCH - 6, PATCH] : null, // with the forest's trees round his tree he may go out to the last of them
    }));
    me.acorns = acornsOf(me.S, tree, TREE.seed);
    me.asleep = true;
    this.nuts = new Nuts(me.acorns, m.group);
    const to = new THREE.Vector3().subVectors(camera.position, tree.at).setY(0).normalize(),
      hole = T.tree.anchors.hole;
    if (hole) {
      const a = Math.atan2(to.x, to.z),
        h = Math.atan2(hole.nx, hole.nz);
      if (Math.abs(Math.atan2(Math.sin(a - h), Math.cos(a - h))) < 0.5)
        to.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.9);
    }
    // ---- the person steps aside
    this.put(home.animator, true);
    m.rules.pred = null;
    m.rules.squirrel = me;
    b.vel.set(0, 0, 0);
    const start = { x: tree.at.x + to.x * 0.62, y: tree.at.y + 1.15, z: tree.at.z + to.z * 0.62 };
    me.begin(m.rules, start);
    me.again = () => {
      if (this.fly || this.state !== 'on' || m.paused) return;
      me.begin(m.rules, start);
      view.reset();
      m.view.cut(b);
    }; // R: back to where he began
    m.animator = figure;
    m.posed = false;
    m.ring = null;
    m.effects.shadow = { mesh: home.shadow.mesh, update() {}, drape() {} };
    home.shadow.update(0, 0, 0, 0, false);
    m.effects.noBody();
    const view = (this.view = new SquirrelView(m.rig, me));
    m.rig.chase = view;
    m.pad.eye = () => view.L.eye;
    figure.fig.group.visible = true;
    m.pose(0, true);
    view.reset();
    m.view.cut(b);
    this.hands();
    this.hud();
    this.off = m.rules.events.on('squirrel', (e) => this.hear(e));
    this.aim = new THREE.Mesh(
      new THREE.RingGeometry(0.02, 0.032, 28),
      new THREE.MeshBasicMaterial({
        color: 0xfff1c8,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -8,
        side: THREE.DoubleSide,
      }),
    );
    this.aim.renderOrder = 6;
    m.group.add(this.aim);
    if (ctx.SHOT) this.fly.t = FLY;
  }
  // what is the person's alone is shut while he is a squirrel: his own eyes, the course and its clock, the lessons of the first visit
  keepOut() {
    const { m } = this,
      { rig, course } = m,
      run = course.startCourse,
      demo = m.api.demo,
      own = Object.hasOwn(course, 'startCourse'),
      box = document.getElementById('pteach');
    rig.setCam = (c) => {
      if (c === 'first') m.say('A squirrel is seen from behind', 2500);
    };
    const walk =
      (f, o) =>
      (...a) => {
        MODE.set('run');
        return f?.apply(o, a);
      };
    course.startCourse = walk(run, course);
    if (demo) m.api.demo = walk(demo, m.api);
    if (box) {
      box.id = 'pteach-later';
      box.style.display = 'none';
      document.documentElement.classList.remove('teaching');
    }
    this.letIn = () => {
      delete rig.setCam;
      if (own) course.startCourse = run;
      else delete course.startCourse;
      if (demo) m.api.demo = demo;
      if (box) {
        box.id = 'pteach';
        box.style.display = '';
        if (box.isConnected) document.documentElement.classList.add('teaching');
      }
    };
  }
  // what lies behind, while the lens is down here: hazier (js/world/close-tree/behind.js), and simpler still than that, for this tree stands by the water
  behind(on) {
    if (on === !!this.soft) return;
    this.soft = on;
    soften(on);
    if (on) {
      LOD.near = Math.min(LOD.near, 6);
      LOD.middle = Math.min(LOD.middle, 20);
    }
  }
  // the figure of the person: there while the lens leaves him, and when it comes back
  put(a, on) {
    a.fig.group.visible = on;
    if (a.ghost) a.ghost.group.visible = false;
  }
  // room for the crown: the trees of the forest that stand in it are left out
  room(on) {
    const f = ctx.forest;
    if (!f) return;
    if (on) {
      const at = this.T.tree.at,
        out = [];
      f.plan.trees.forEach((t, i) => {
        if (t.kind !== 'app' && Math.hypot(t.x - at.x, t.z - at.z) < ROOM) out.push([i, f.X[i]]);
      });
      this.cut = { f, out };
      if (f.hide) {
        const h = new Uint8Array(f.plan.trees.length);
        for (const [i] of out) h[i] = 1;
        f.hide(h);
      } else {
        for (const [i] of out) f.X[i] = 1e7;
        f.makeCells?.();
      }
    } else if (this.cut) {
      const { f: g, out } = this.cut;
      if (g.hide) g.hide(null);
      else {
        for (const [i, x] of out) g.X[i] = x;
        g.makeCells?.();
      }
      this.cut = null;
    }
    f.dirty = true;
  }

  // ---------------------------------------------------------------- the flight of the lens
  from() {
    const { camera, controls } = this.m.api;
    return {
      t: 0,
      C: camera.position.clone(),
      F: controls.target.clone(),
      up: camera.up.clone(),
      fov: camera.fov,
      near: camera.near,
    };
  }
  // from the picture A to the one the camera has now: along one line, the distance shrinking (or growing) by the same share in every moment
  glide(dt) {
    const A = this.fly,
      { camera, controls } = this.m.api,
      u = clamp((A.t += dt) / FLY, 0, 1);
    if (u >= 1) {
      this.fly = null;
      return false;
    }
    const on = this.state === 'on',
      s = ease(on ? clamp((u - 0.16) / 0.84, 0, 1) : clamp(u * 1.3, 0, 1)),
      F1 = (this.F1 ||= new THREE.Vector3()),
      C1 = (this.C1 ||= new THREE.Vector3()),
      D0 = new THREE.Vector3(),
      D1 = new THREE.Vector3();
    C1.copy(camera.position);
    if (this.state === 'on') F1.set(this.view.L.x.F.x, this.view.L.x.F.y, this.view.L.x.F.z);
    else F1.copy(controls.target);
    D0.subVectors(A.C, A.F);
    D1.subVectors(C1, F1);
    const l0 = D0.length(),
      l1 = D1.length(),
      go = ease(on ? clamp(u * 1.55, 0, 1) : clamp((u - 0.22) / 0.78, 0, 1)),
      l = Math.exp(Math.log(l0) + (Math.log(l1) - Math.log(l0)) * s),
      F = A.F.clone().lerp(F1, go);
    D0.divideScalar(l0);
    D1.divideScalar(l1);
    const q = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(D0, D1), s);
    D0.applyQuaternion(q);
    const hop = Math.sin(Math.PI * s) * Math.min(1.5, A.F.distanceTo(F1) * 0.08);
    camera.position.copy(F).addScaledVector(D0, l);
    camera.position.y = Math.max(
      camera.position.y + hop,
      this.site.groundAtWorld(camera.position.x, camera.position.z) + 0.1,
    );
    camera.up
      .copy(A.up)
      .lerp(
        this.state === 'on'
          ? new THREE.Vector3(this.view.L.x.up.x, this.view.L.x.up.y, this.view.L.x.up.z)
          : new THREE.Vector3(0, 1, 0),
        s,
      )
      .normalize();
    camera.lookAt(F);
    const fov = this.state === 'on' ? this.view.L.fov : camera.fov;
    camera.fov = A.fov + (fov - A.fov) * s;
    camera.near = clamp(l * 0.05, VIEW.near, 0.2);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return true;
  }

  // ---------------------------------------------------------------- every frame, after the app has moved its camera
  frame(dt) {
    const { m, T, me } = this,
      { camera, controls } = m.api;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const mid = (this.mid ||= new THREE.Vector3());
    if (this.state === 'on') {
      controls.enabled = false;
      if (m.body && m.body.sq !== me.sq) me.begin(m.rules, me.at, me.dir);
      this.view.draw(camera, m.paused ? 1 : m.clock.alpha);
      const was = !!this.fly;
      if (this.fly) this.glide(dt);
      if (was && !this.fly) {
        me.asleep = false;
        this.put(this.home.animator, false);
        this.teach();
      }
      const a = m.view.at(m.body, m.clock.alpha).pos;
      mid.set(a.x + me.up.x * 0.045, a.y + me.up.y * 0.045, a.z + me.up.z * 0.045);
      const near = camera.position.distanceTo(mid) < 2.6;
      this.behind(near);
      T.focus(mid, near ? 0.1 : 0);
      T.push(0, mid, 0.15, near ? clamp(0.25 + me.v / 3, 0, 1) : 0);
      const q = me.sq.aim,
        A = this.aim.material;
      A.opacity += ((q ? 0.62 : 0) - A.opacity) * Math.min(1, 14 * dt);
      this.aim.visible = A.opacity > 0.02;
      if (q) {
        this.aim.position.set(q.x + q.nx * 0.006, q.y + q.ny * 0.006, q.z + q.nz * 0.006);
        this.aim.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(q.nx, q.ny, q.nz));
      }
      this.lesson(dt);
    } else if (this.fly) {
      if (!this.glide(dt)) {
        this.gone();
        return;
      }
    } else {
      this.gone();
      return;
    }
    const mouth = new THREE.Vector3(mid.x + me.face.x * 0.1, mid.y + me.face.y * 0.1, mid.z + me.face.z * 0.1);
    this.nuts.frame(dt, this.time, camera.position, mouth);
    T.update(camera, dt);
  }
  hear(e) {
    const T = this.T;
    if (e.what === 'land') {
      T.shake(clamp(0.35 + (e.speed || 0) * 0.12, 0, 1.2));
      if (this.L && e.limb !== 1e6) this.L.lands++;
    } else if (e.what === 'leap') T.shake(0.4);
    else if (e.what === 'acorn') {
      const n = this.me.acorns.filter((a) => a.got).length,
        c = this.count;
      c.lastChild.textContent = `${n} / ${this.me.acorns.length}`;
      c.classList.remove('pop');
      void c.offsetWidth;
      c.classList.add('pop');
      if (n === 1) this.t0 = this.time;
      if (n === this.me.acorns.length) setTimeout(() => this.state === 'on' && this.finish(), 700);
    }
  }

  // ---------------------------------------------------------------- the eyes by hand: a drag, the wheel, two fingers (the right stick: squirrel-view.js)
  hands() {
    const el = this.m.api.renderer.domElement,
      P = new Map(),
      V2 = this.view;
    let wide = 0;
    const on = (t, f, o) => {
      el.addEventListener(t, f, o);
      this.undo.push(() => el.removeEventListener(t, f, o));
    };
    this.undo = [];
    on('pointerdown', (e) => {
      P.set(e.pointerId, [e.clientX, e.clientY]);
      wide = 0;
    });
    const up = (e) => {
      P.delete(e.pointerId);
      wide = 0;
    };
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    this.undo.push(() => {
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
    });
    on('pointermove', (e) => {
      const p = P.get(e.pointerId);
      if (!p) return;
      const x = e.clientX - p[0],
        y = e.clientY - p[1];
      p[0] = e.clientX;
      p[1] = e.clientY;
      if (P.size === 1) V2.turn(-x * 0.0055, y * 0.0045);
      else if (P.size === 2) {
        const [a, b] = [...P.values()],
          d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (wide) V2.hand.zoom *= clamp(wide / d, 0.8, 1.25);
        wide = d;
      }
    });
    on(
      'wheel',
      (e) => {
        e.preventDefault();
        V2.hand.zoom *= Math.exp(clamp(e.deltaY * (e.deltaMode === 1 ? 24 : 1), -220, 220) * 0.0012);
      },
      { passive: false },
    );
  }
  hud() {
    const c = (this.count = document.createElement('div'));
    c.id = 'sqnuts';
    c.setAttribute('aria-live', 'polite');
    c.title = 'Acorns found';
    c.innerHTML = `${NUT}<span>0 / ${this.me.acorns.length}</span>`;
    this.m.ui.dom.append(c);
  }
  finish() {
    const d = (this.card = document.createElement('div')),
      s = Math.round(this.time - (this.t0 || 0));
    d.id = 'sqend';
    d.innerHTML = `<b>All ten acorns</b><p>${s >= 60 ? Math.floor(s / 60) + ' min ' : ''}${s % 60} s from the first to the last. Enough for the winter.</p><button class="go">Hide them again</button><button>Stay in the tree</button>`;
    const [a, b] = d.querySelectorAll('button');
    a.onclick = () => {
      d.remove();
      this.nuts.again();
      this.count.lastChild.textContent = `0 / ${this.me.acorns.length}`;
    };
    b.onclick = () => d.remove();
    this.m.ui.dom.append(d);
    this.T.shake(1.3);
    this.me.tell('chatter');
  }

  // ---------------------------------------------------------------- three lessons the first time, the way of js/ui/intro.js
  teach() {
    try {
      if (localStorage.getItem(KEY) === '1') return;
    } catch {
      /* private mode */
    }
    const box = document.createElement('div');
    box.id = 'pteach';
    box.setAttribute('aria-live', 'polite');
    box.innerHTML = '<div class="dots"></div><b></b><p></p><button>Skip</button>';
    box.querySelector('button').onclick = () => this.learnt();
    this.m.ui.dom.append(box);
    document.documentElement.classList.add('teaching');
    this.L = { box, i: -1 };
    this.next();
  }
  next() {
    const L = this.L,
      s = STEPS[++L.i];
    if (!s) {
      this.learnt();
      this.m.say('Ten acorns lie on this tree', 4500);
      return;
    }
    Object.assign(L, { t: 0, way: 0, limb: 0, lands: 0, ok: 0 });
    L.box.classList.remove('in', 'ok');
    void L.box.offsetWidth;
    L.box.classList.add('in');
    L.box.querySelector('.dots').innerHTML = STEPS.map(
      (_, k) => `<i class="${k < L.i ? 'was' : k === L.i ? 'now' : ''}"></i>`,
    ).join('');
    L.box.querySelector('b').textContent = s.head;
    L.touch = touch();
    L.box.querySelector('p').innerHTML = L.touch ? s.touch : s.keys;
    document.getElementById('mJump')?.classList.toggle('teach', !!s.lit);
  }
  lesson(dt) {
    const L = this.L;
    if (!L || this.m.paused || this.fly) return;
    const s = STEPS[L.i],
      t = touch();
    if (t !== L.touch) {
      L.touch = t;
      L.box.querySelector('p').innerHTML = t ? s.touch : s.keys;
    }
    L.t += dt;
    L.way += this.me.v * dt;
    if (this.me.mode === 'skin' && this.me.c.limb > 0 && this.me.c.limb < 1e6) L.limb += this.me.v * dt;
    if (L.ok) {
      if ((L.ok += dt) > 1.6) this.next();
    } else if (L.t > 0.6 && s.when(L)) {
      L.ok = 1;
      L.box.classList.add('ok');
    }
  }
  learnt() {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* private mode */
    }
    this.L?.box.remove();
    this.L = null;
    document.getElementById('mJump')?.classList.remove('teach');
    document.documentElement.classList.remove('teaching');
  }

  // ---------------------------------------------------------------- and back: the person at once, so that whatever comes next finds everything as it was; the lens and the tree after it
  leave(fly, done) {
    const { m, home, figure } = this,
      { camera, controls } = m.api,
      here = m.on && ctx.site === this.site && !!m.body;
    this.done = done;
    this.fly = fly && here ? this.from() : null;
    if (this.fly) {
      const x = this.view.L.x;
      this.fly.F.set(x.F.x, x.F.y, x.F.z);
    }
    this.state = 'leaving';
    this.off?.();
    for (const f of this.undo) f();
    this.L && this.L.box.remove();
    this.L = null;
    document.documentElement.classList.remove('teaching');
    document.getElementById('mJump')?.classList.remove('teach');
    this.letIn();
    this.count.remove();
    this.card?.remove();
    this.aim.removeFromParent();
    this.aim.geometry.dispose();
    this.aim.material.dispose();
    this.behind(false);
    m.rules.squirrel = null;
    m.pad.eye = null;
    m.animator = home.animator;
    m.posed = false;
    m.ring = home.ring;
    m.ring?.cut();
    m.effects.shadow = home.shadow;
    m.rig.chase = home.chase;
    if (home.chase) home.chase.on = false;
    controls.enabled = true;
    camera.up.set(0, 1, 0);
    if (m.body) m.body.sq = null;
    camera.near = home.near;
    camera.fov = home.fov;
    camera.updateProjectionMatrix();
    if (here) {
      const b = m.dropAt(home.pos.clone().setY(home.pos.y + 0.02));
      b.yaw = home.yaw;
      b.vel.set(0, 0, 0);
      m.look.yaw = home.yaw;
      m.pose(0, true);
      m.applyCam(true);
      this.put(home.animator, true);
      if (home.cam === 'first') this.first = true;
    } else if (m.body && ctx.site === this.site) {
      const b = m.rules.spawn(home.pos);
      b.yaw = home.yaw;
      m.view.cut(b);
      this.put(home.animator, m.on);
    }
    if (!this.fly) this.gone();
    else figure.fig.group.visible = true;
  }
  gone() {
    if (this.state === 'gone') return;
    this.state = 'gone';
    [AO.radius, AO.power] = this.ao;
    const { m } = this,
      { camera } = m.api;
    this.fly = null;
    this.nuts.dispose();
    this.figure.fig.group.visible = false;
    this.figure.dispose?.();
    this.room(false);
    this.T.group.removeFromParent();
    camera.near = this.home.near;
    camera.up.set(0, 1, 0);
    camera.updateProjectionMatrix();
    if (this.first && m.on && m.rig.chase === this.home.chase) m.rig.setCam('first');
    this.done?.();
  }
}

const STEPS = [
  {
    head: 'Up the trunk',
    touch: 'Push the stick up: up the trunk. To the side: round it.',
    keys: '<kbd>W</kbd> runs up the trunk, <kbd>A</kbd> and <kbd>D</kbd> round it.',
    when: (L) => L.way > 3.5,
  },
  {
    head: 'Out along a limb',
    touch: 'Steer onto a limb and run out on it. The stick means what you see.',
    keys: 'Steer onto a limb and run out on it. The keys mean what you see.',
    when: (L) => L.limb > 2.2 || L.t > 25,
  },
  {
    head: 'Leap',
    touch: 'Tap <b>Jump</b> as you run. Hold it to see where you would land, let go and leap.',
    keys: 'Tap <kbd>Space</kbd> as you run. Hold it to see where you would land, let go and leap.',
    when: (L) => L.lands >= 2,
    lit: true,
  },
];
