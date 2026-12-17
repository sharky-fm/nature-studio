// The labels of Design mode: laid out for every frame, the most useful first, never two on top of each other, none
// through a trunk or a hill, all of one quiet size, fading with distance. ONE mesh draws them all, from ONE texture.
// While a tree is being picked, or with the Spots button on, every tree that will do has ONE mark: its number where there
// is one, else the ring on the ground while you stand near it (js/world/forest/design-view.js), else a small dot here,
// the same size from any height. overlay.ringReach (js/ui/overlay.js) says up to where the rings are drawn.
// Anchors are made by labelSprite() in js/ui/labels.js; ?classic=1 does not load this file.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { mat } from '../render/materials.js';
import { OBSTACLES, TYPES } from '../scene-format.js';
import { trunkRadius } from '../th-model.js';
import { modelOf } from '../world/trees.js';
import { inReach } from './pick-hover.js';
import { beforeDraw, eyeHeight, LAYER, labels, overlay, ringFor } from './overlay.js';

// ---------------------------------------------------------------- the anchor
let anchorMat = null;
export class Label extends THREE.Sprite {
  constructor(text, color, w) {
    super((anchorMat ||= mat('label')));
    this.isLabel = true;
    this.text = text;
    this.color = color;
    this.sort = w > 128 ? 'score' : /^H\d/.test(text) ? 'pair' : 'rank'; // who makes it: design/components.js, world/trees.js
    this.layers.set(LAYER.label);
    this.alpha = 0;
    this.want = 0;
    this.hidden = null;
    this.at = new THREE.Vector3();
    this.px = { x: 0, y: 0, w: 0, h: 0 };
  }
  raycast(ray, hits) {
    // a tap on the pill as it is on the screen
    if (this.alpha < 0.4) return;
    const { camera, renderer } = ctx,
      p = tmp.copy(this.at).project(camera),
      q = tmp2.copy(ray.ray.origin).add(ray.ray.direction).project(camera);
    const W = renderer.domElement.clientWidth,
      H = renderer.domElement.clientHeight;
    if ((Math.abs(p.x - q.x) * W) / 2 < this.px.w / 2 + 6 && (Math.abs(p.y - q.y) * H) / 2 < this.px.h / 2 + 8)
      hits.push({ distance: ray.ray.origin.distanceTo(this.at), point: this.at.clone(), object: this });
  }
}
const tmp = new THREE.Vector3(),
  tmp2 = new THREE.Vector3();

// ---------------------------------------------------------------- the atlas: every text once, in one texture
const SIZE = 1024,
  FONT = '600 13px Bahnschrift,"DIN Alternate","Roboto Condensed",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif',
  PILL = 21;
const DOT = 11; // px, with its dark rim
const FREE = '#f3ead9',
  TAKEN = '#f2b84b';
const atlas = { cv: null, x: null, tex: null, cells: new Map(), density: 0, px: 0, py: 0 };
function cellFor(text, color, sort) {
  const density = Math.min(3, Math.max(1, ctx.renderer.getPixelRatio()));
  if (!atlas.cv) {
    atlas.cv = document.createElement('canvas');
    atlas.cv.width = atlas.cv.height = SIZE;
    atlas.x = atlas.cv.getContext('2d');
    atlas.tex = new THREE.CanvasTexture(atlas.cv);
    atlas.tex.generateMipmaps = false;
    atlas.tex.minFilter = THREE.LinearFilter;
    atlas.tex.colorSpace = THREE.SRGBColorSpace;
    atlas.tex.userData.shared = true;
  }
  if (Math.abs(density - atlas.density) > 0.05) wipe(density);
  const key = sort + text + color;
  let c = atlas.cells.get(key);
  if (c) return c;
  const x = atlas.x,
    picked = /^picked/.test(sort),
    dot = sort === 'score' ? 11 : sort === 'picked score' ? 14 : 0,
    spot = sort === 'dot',
    h = spot ? DOT : PILL;
  x.font = FONT;
  const w = spot ? DOT : Math.max(PILL, Math.ceil(x.measureText(text).width) + 12 + dot),
    W = Math.ceil(w * density) + 4,
    H = Math.ceil(PILL * density) + 4;
  if (atlas.px + W > SIZE) {
    atlas.px = 0;
    atlas.py += H;
  }
  if (atlas.py + H > SIZE) {
    wipe(density);
    return cellFor(text, color, sort);
  } // full (a long session of changing scores): start over
  x.setTransform(density, 0, 0, density, atlas.px + 2, atlas.py + 2);
  if (spot) {
    x.fillStyle = 'rgba(16,24,19,.8)';
    x.beginPath();
    x.arc(DOT / 2, DOT / 2, DOT / 2, 0, 7);
    x.fill();
    x.fillStyle = color;
    x.beginPath();
    x.arc(DOT / 2, DOT / 2, DOT / 2 - 1.75, 0, 7);
    x.fill();
  } else {
    x.fillStyle = picked ? TAKEN : '#211d18';
    x.beginPath();
    x.roundRect(0, 0, w, PILL, PILL / 2);
    x.fill();
    if (dot && picked) {
      x.fillStyle = '#211d18';
      x.beginPath();
      x.arc(10, PILL / 2, 5.5, 0, 7);
      x.fill();
    }
    if (dot) {
      x.fillStyle = color;
      x.beginPath();
      x.arc(10, PILL / 2, 3.5, 0, 7);
      x.fill();
    }
    x.fillStyle = picked ? '#251a06' : sort === 'rank' && color === '#e3b341' ? '#f2b84b' : '#f3ead9';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(text, (w + dot) / 2 - (dot ? 0.5 : 0), PILL / 2 + 1);
  }
  c = {
    w,
    h,
    u: [(atlas.px + 2) / SIZE, 1 - (atlas.py + 2 + h * density) / SIZE, (w * density) / SIZE, (h * density) / SIZE],
  };
  atlas.px += W;
  atlas.cells.set(key, c);
  atlas.tex.needsUpdate = true;
  return c;
}
function wipe(density) {
  atlas.x.setTransform(1, 0, 0, 1, 0, 0);
  atlas.x.clearRect(0, 0, SIZE, SIZE);
  atlas.cells.clear();
  atlas.px = atlas.py = 0;
  atlas.density = density;
  atlas.tex.needsUpdate = true;
}

// ---------------------------------------------------------------- the one mesh
const MAX = 256; // labels and dots
let mesh = null,
  aAt,
  aRect,
  aUv;
function makeMesh() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  aAt = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  aRect = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  aUv = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  g.setAttribute('aAt', aAt);
  g.setAttribute('aRect', aRect);
  g.setAttribute('aUv', aUv);
  g.instanceCount = 0;
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    fog: false,
    uniforms: { map: { value: null }, uHalf: { value: new THREE.Vector2() } },
    // aAt.xy = the middle of the pill in pixels from the top left, snapped so that the text stays sharp
    vertexShader:
      'attribute vec4 aAt; attribute vec2 aRect; attribute vec4 aUv; uniform vec2 uHalf; varying vec2 vUv; varying float vA; void main(){ vUv = aUv.xy + position.xy * aUv.zw; vA = aAt.w; vec2 p = aAt.xy + (position.xy - 0.5) * vec2(aRect.x, -aRect.y); gl_Position = vec4(p.x / uHalf.x - 1.0, 1.0 - p.y / uHalf.y, 0.0, 1.0); }',
    fragmentShader:
      'uniform sampler2D map; varying vec2 vUv; varying float vA; void main(){ vec4 c = texture2D(map, vUv); gl_FragColor = vec4(c.rgb, c.a * vA); if (gl_FragColor.a < 0.004) discard; gl_FragColor = linearToOutputTexel(gl_FragColor); }',
  });
  mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  mesh.layers.set(LAYER.design);
  mesh.name = 'labels';
  ctx.scene.add(mesh);
}

// ---------------------------------------------------------------- which ones, and where
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const shown = (o) => {
  for (let p = o; p; p = p.parent) {
    if (!p.visible) return false;
    if (p === ctx.siteGroup) return true;
  }
  return false;
};

// Something solid between the camera and the label? Trunks as thick as they are drawn, the ground by a few samples.
// own = the id of the tree it names (it stands just in front of that one); half = half its width on the screen in m at 1 m, so that a trunk in front does not
// carry half of it either.
function blocked(from, to, own, half) {
  const dx = to.x - from.x,
    dy = to.y - from.y,
    dz = to.z - from.z,
    L2 = dx * dx + dz * dz,
    L = Math.sqrt(L2 + dy * dy),
    end = 1 - 0.35 / Math.sqrt(L2); // end: what is round the trunk itself (a platform) is not behind it
  if (L2 > 4) {
    for (const r of ctx.site.trees.values()) {
      if (r.id === own) continue;
      const px = r.pos.x - from.x,
        pz = r.pos.z - from.z,
        t = (px * dx + pz * dz) / L2;
      if (t < 0.02 || t > end) continue;
      const ex = px - t * dx,
        ez = pz - t * dz,
        off = ex * ex + ez * ez;
      if (off > 2.5) continue;
      const y = from.y + dy * t - r.pos.y;
      if (y < -1 || y > (r.kind === 'trunk' ? 4.5 : r.H * 0.85)) continue;
      if (off < (trunkRadius(modelOf(r), Math.max(0, y)) + half * t * L * 0.6) ** 2) return true;
    }
    const F = ctx.forest?.trunks; // the rest of the forest (js/world/forest/trunks.js), for the first 70 m
    if (F)
      for (let s = 3, flat = Math.sqrt(L2), far = Math.min(flat - 1, 70); s < far; s += 6) {
        const u = s / flat;
        if (from.y + dy * u - ctx.site.groundAtWorld(from.x + dx * u, from.z + dz * u) > 22) continue; // over the trunks
        for (const k of F.near(from.x + dx * u, from.z + dz * u, 5)) {
          const px = k.x - from.x,
            pz = k.z - from.z,
            t = (px * dx + pz * dz) / L2;
          if (t < 0.01 || t > end || (px - t * dx) ** 2 + (pz - t * dz) ** 2 > 9) continue;
          const h = from.y + dy * t - k.y;
          if (h < -0.5 || h > k.H * 0.7) continue;
          const a = F.at(k, Math.max(0, h)),
            ax = a.x - from.x,
            az = a.z - from.z,
            w = (ax * dx + az * dz) / L2;
          if ((ax - w * dx) ** 2 + (az - w * dz) ** 2 < (a.r + half * t * L * 0.6) ** 2) return true;
        }
      }
  }
  for (let k = 1; k < 14; k++) {
    const t = k / 14;
    if (ctx.site.groundAtWorld(from.x + dx * t, from.z + dz * t) > from.y + dy * t + 0.15) return true;
  }
  return false;
}

// ---------------------------------------------------------------- a dot on every tree that will do
// Which trees the next tap can take: the same rules as the hover tip (js/ui/pick-hover.js) and the items themselves.
function usable() {
  const type = ctx.moveMode ? ctx.design.components.find((c) => c.id === ctx.moveMode.id)?.type : ctx.armed,
    T = TYPES[type];
  const first = ctx.site.trees.get(
    ctx.pairPick
      ? ctx.sel.trees[0]
      : ctx.moveMode
        ? ctx.moveMode.need === 2
          ? ctx.moveMode.picked[0]
          : null
        : T?.trees[0] === 2
          ? ctx.pending[0]
          : null,
  );
  if (first) return (r) => inReach(r, first);
  if (type === 'swing' || type === 'portaledge') return (r) => r.kind === 'scan'; // they hang from a limb, and the trunks of the hammock pairs have none on record
  return () => true;
}
// The laser's crowns sometimes hold one trunk twice (Hill Wood: 3 and 29 are 0.7 m apart). Only the better one gets a mark.
const twins = new WeakMap(); // site trees → the ids that are a second entry of a better tree
export function isTwin(r) {
  const T = ctx.site.trees;
  let set = twins.get(T);
  if (!set) {
    twins.set(T, (set = new Set()));
    const list = [...T.values()].sort((a, b) => (a.rank ?? 1e3) - (b.rank ?? 1e3));
    list.forEach((a, i) => {
      if (!set.has(a.id))
        for (let k = i + 1; k < list.length; k++)
          if (Math.hypot(a.lx - list[k].lx, a.ly - list[k].ly) < 1.5) set.add(list[k].id);
    });
  }
  return set.has(r.id);
}
const dots = new WeakMap(); // tree record → { alpha, hidden, at }
let dotsUp = false;
// beside the trunk at your own eye height, or over the crown when you look from above
function standPoint(r, cam, out, beside) {
  const h = Math.min(r.H + 1.5, Math.max(2.4, cam.y - r.pos.y + 0.4)),
    off = beside * (1 - smooth(r.H * 0.5, r.H, h));
  tmp.set(cam.x - r.pos.x, 0, cam.z - r.pos.z).normalize();
  out.copy(r.pos).addScaledVector(tmp, off);
  out.y += h;
  return out;
}
// The tree whose dot or number is under (x, y), CSS pixels in the canvas, while one is being picked: people aim at the mark,
// which stands over the crown, and not at the trunk far below it. reach: px round the mark.
const marked = [];
export const marksNow = () => marked; // for tests/ui-check.mjs
export function markAt(x, y, reach = 5) {
  if (!overlay.pickingTrees()) return null;
  let best = null,
    least = Infinity;
  for (const m of marked) {
    const d = Math.hypot(m.x - x, m.y - y);
    if (d < m.w + reach && d < least) {
      least = d;
      best = m.id;
    }
  }
  return best;
}
function drawDots(n, { cam, W, H, dpr, k, half, put, fits }) {
  if (!fits && !dotsUp) return n;
  dotsUp = false;
  marked.length = 0;
  if (fits) for (const l of put) if (l.rec) marked.push({ id: l.rec.id, x: l.px.x, y: l.px.y, w: l.px.w / 2 });
  const named = new Set(put.map((l) => l.rec?.id));
  let i = 0;
  for (const r of ctx.site.trees.values()) {
    let s = dots.get(r);
    if (!s) dots.set(r, (s = { alpha: 0, hidden: null, at: new THREE.Vector3() }));
    i++;
    standPoint(r, cam.position, s.at, trunkRadius(modelOf(r), 2) + 0.1);
    const p = tmp.copy(s.at).project(cam),
      on =
        p.z < 1 &&
        Math.abs(p.x) < 1.02 &&
        Math.abs(p.y) < 1.02 &&
        !underUi({ x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H, w: DOT, h: DOT }, performance.now());
    let want = 0;
    const taken = fits && ctx.sel.trees.includes(r.id); // the first tree of two
    if (fits && on && !named.has(r.id) && (taken || (fits(r) && !isTwin(r)))) {
      if ((i + turn) % 16 === 0 || ctx.SHOT || s.hidden === null)
        s.hidden = blocked(cam.position, s.at, r.id, (half * DOT) / 2);
      const ringed = r.pos.distanceTo(cam.position) < (taken ? Math.max(30, overlay.ringReach) : overlay.ringReach); // it has a ring on the ground (the first tree of two: its own)
      want = !ringed && (taken || !s.hidden) ? 1 : 0;
    }
    s.alpha += (want - s.alpha) * k;
    if (s.alpha < 0.02) {
      s.alpha = want ? s.alpha : 0;
      if (want) dotsUp = true;
      continue;
    }
    dotsUp = true;
    if (!on || n >= MAX - 48) continue;
    if (want) marked.push({ id: r.id, x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H, w: DOT / 2 });
    const big = taken || ctx.hoverInfo.treeId === r.id ? 1.5 : 1;
    n = write(n, cellFor('', taken ? TAKEN : FREE, 'dot'), ((p.x + 1) / 2) * W, ((1 - p.y) / 2) * H, dpr, s.alpha, big);
  }
  return n;
}
// one rectangle of the mesh: x, y = its middle in CSS pixels, on whole pixels of the canvas so that the text stays sharp
function write(n, c, x, y, dpr, alpha, size = 1) {
  const w = Math.round(c.w * dpr * size),
    h = Math.round(c.h * dpr * size);
  aAt.setXYZW(n, Math.round(x * dpr - w / 2) + w / 2, Math.round(y * dpr - h / 2) + h / 2, 0, alpha * 0.96);
  aRect.setXY(n, w, h);
  aUv.setXYZW(n, ...c.u);
  return n + 1;
}

// nothing half under a button: where the page's own things lie, looked up a few times a second
let covers = [],
  coverT = -1e9;
function underUi(p, now) {
  if (now - coverT > 400) {
    coverT = now;
    const o = ctx.renderer.domElement.getBoundingClientRect();
    covers = [...document.querySelectorAll('#top > *, #panel, #palette, #navCompass, .nav-pill, #hint, #toast')]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 4 && r.height > 4)
      .map((r) => [r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top]);
  }
  return covers.some(
    (r) => p.x + p.w / 2 > r[0] && p.x - p.w / 2 < r[2] && p.y + p.h / 2 > r[1] && p.y - p.h / 2 < r[3],
  );
}
// ---------------------------------------------------------------- pins: where the obstacles and the course are, seen from above
// From high up a log is a pixel under the crowns. So over 20 m every obstacle has a dot and every point of the course its name,
// and the one that is selected has its name from any height, also from the ground when it is far off.
const pins = [];
export function pinAt(x, y, reach = 5) {
  let best = null,
    least = Infinity;
  for (const p of pins) {
    const d = Math.hypot(p.px.x - x, p.px.y - y);
    if (Math.abs(p.px.x - x) < p.px.w / 2 + reach && Math.abs(p.px.y - y) < p.px.h / 2 + reach && d < least) {
      least = d;
      best = p;
    }
  }
  return best;
}
function findPins(up, cam, W, H, now) {
  pins.length = 0;
  const s = ctx.sel,
    d = ctx.design;
  if (!d || ctx.pairPick || ctx.moveMode || (ctx.armed && !/^(obs|course):/.test(ctx.armed))) return;
  const high = smooth(14, 22, up),
    C = d.course,
    all = [];
  if (C?.start) all.push({ course: 'start', text: 'Start', at: C.start.at, picked: s.course === 'start' });
  (C?.checkpoints || []).forEach((c, i, l) =>
    all.push({
      course: 'cp:' + i,
      text: `Gate ${i + 1}`,
      at: c.at,
      picked: s.course === 'cp:' + i || (s.course === 'cp' && i === l.length - 1),
    }),
  );
  if (C?.finish) all.push({ course: 'finish', text: 'Finish', at: C.finish.at, picked: s.course === 'finish' });
  for (const o of d.obstacles || [])
    all.push({ obs: o.id, text: s.obs === o.id ? OBSTACLES[o.kind].short : '', at: o.at, picked: s.obs === o.id });
  all.sort((a, b) => b.picked - a.picked || !!b.text - !!a.text);
  for (const p of all) {
    const y = ctx.site.groundAtWorld(p.at[0], -p.at[1]) + (p.obs ? 1.6 : 2.9);
    tmp.set(p.at[0], y, -p.at[1]);
    p.alpha = p.picked ? Math.max(high, smooth(25, 40, tmp.distanceTo(cam.position))) : high;
    if (p.alpha < 0.05) continue;
    tmp.project(cam);
    if (tmp.z > 1 || Math.abs(tmp.x) > 1 || Math.abs(tmp.y) > 1) continue;
    p.cell = cellFor(p.text, FREE, p.picked ? 'picked' : p.text ? 'pin' : 'dot');
    p.px = { x: ((tmp.x + 1) / 2) * W, y: ((1 - tmp.y) / 2) * H, w: p.cell.w, h: p.cell.h };
    if (
      (!p.picked &&
        pins.some(
          (q) =>
            Math.abs(q.px.x - p.px.x) < (q.px.w + p.px.w) / 2 + 3 &&
            Math.abs(q.px.y - p.px.y) < (q.px.h + p.px.h) / 2 + 3,
        )) ||
      underUi(p.px, now)
    )
      continue;
    pins.push(p);
  }
}
// the colour of a score in the picture: a swing that must not hang like this is not green, however gentle it is on the tree
const WORSE = { bad: '#ef6f5e', warn: '#ffd27a' };
function scoreLook(l) {
  const w = ctx.evals.get(l.userData.compId)?.swing?.verdict.worst;
  return w === 'bad'
    ? [l.text + ' unsafe', WORSE.bad]
    : [l.text, w === 'warn' && l.color !== WORSE.bad ? WORSE.warn : l.color];
}

let turn = 0,
  lastT = 0;
// something hangs between these two already: its own score says so, a second label would lie on top of it
const builtOn = (h) => !!h && ctx.design.components.some((c) => h.ids.every((id) => c.trees.includes(id)));
function layOut() {
  if (!mesh) makeMesh();
  const g = mesh.geometry,
    cam = ctx.camera,
    el = ctx.renderer.domElement,
    dpr = ctx.renderer.getPixelRatio(),
    W = el.clientWidth || innerWidth,
    H = el.clientHeight || innerHeight;
  const now = performance.now(),
    dt = Math.min(0.1, Math.max(0, (now - lastT) / 1000));
  lastT = now;
  if (ctx.mode === 'move' || ctx.treeWorkshop || !ctx.site?.trees) {
    g.instanceCount = 0;
    return;
  }
  cam.updateMatrixWorld();
  const fits = overlay.pickingTrees() ? usable() : null,
    list = [],
    small = W < 820,
    up = eyeHeight(),
    half = (2 * Math.tan((cam.fov * Math.PI) / 360)) / H;
  turn++; // half: m per pixel at 1 m
  findPins(up, cam, W, H, now);
  let i = 0;
  for (const l of labels) {
    i++;
    l.want = 0;
    if (
      !shown(l) ||
      (l.sort === 'pair' && ((!fits && !ctx.sel.trees.includes(l.userData.ham?.ids[0])) || builtOn(l.userData.ham)))
    )
      continue;
    const rec = l.sort === 'rank' ? recOf(l) : null,
      sel = rec
        ? (!ctx.sel.comp && ctx.sel.trees.includes(rec.id)) || ctx.hoverInfo.treeId === rec.id
        : l.sort === 'score' && (ctx.sel.comp === l.userData.compId || ctx.hoverInfo.compId === l.userData.compId);
    if (rec) standPoint(rec, cam.position, l.at, 0.8);
    else {
      const tie = l.sort === 'score' && ctx.evals.get(l.userData.compId)?.swing?.geo;
      if (tie) l.at.set(tie.anchor.x, tie.ya + 0.4, tie.anchor.z);
      else l.at.setFromMatrixPosition(l.matrixWorld);
      if (l.sort === 'pair') l.at.y -= 1.6;
    } // a swing's score sits where the rope is tied
    const d = l.at.distanceTo(cam.position),
      p = tmp.copy(l.at).project(cam);
    if (p.z > 1 || Math.abs(p.x) > 1.02 || Math.abs(p.y) > 1.02) continue;
    if (rec && !sel && ((fits && !fits(rec)) || isTwin(rec))) continue; // a tree is being picked: only those that will do
    const far =
        l.sort === 'pair' ? 45 : l.sort === 'score' ? 160 + 12 * Math.max(0, up - 8) : 55 + 12 * Math.max(0, up - 8),
      fade = sel
        ? 1
        : (l.sort === 'rank' && !fits ? 1 - 0.45 * smooth(50, 320, d) : 1) * (1 - smooth(far * 0.7, far, d));
    if (fade < 0.03) continue;
    l.look =
      l.sort === 'score'
        ? [...scoreLook(l), ctx.sel.comp === l.userData.compId ? 'picked score' : 'score']
        : [l.text, l.color, l.sort];
    const c = cellFor(...l.look);
    if ((i + turn) % 8 === 0 || ctx.SHOT || l.hidden === null)
      l.hidden = blocked(cam.position, l.at, rec?.id, (half * c.w) / 2); // a few a frame
    if (l.hidden && !sel) continue;
    l.px.x = ((p.x + 1) / 2) * W;
    l.px.y = ((1 - p.y) / 2) * H;
    l.px.w = c.w;
    l.px.h = c.h;
    if (underUi(l.px, now)) continue;
    const worth = sel
      ? l.sort === 'score'
        ? 2e6
        : 1e6
      : l.sort === 'score'
        ? 500 - d
        : l.sort === 'rank'
          ? 300 - 6 * rec.rank - 0.7 * d
          : 60 - d;
    list.push({ l, fade, worth: worth + (l.alpha > 0.3 ? 25 : 0) }); // what is up stays up
  }
  list.sort((a, b) => b.worth - a.worth);
  const put = [],
    gap = small ? 26 : 34,
    most = small ? 6 : 12;
  for (const { l, fade } of list) {
    if (put.length >= most) break;
    if (
      pins.some(
        (o) =>
          Math.abs(o.px.x - l.px.x) < (o.px.w + l.px.w) / 2 + 4 &&
          Math.abs(o.px.y - l.px.y) < (o.px.h + l.px.h) / 2 + 4,
      )
    )
      continue;
    if (
      put.some(
        (o) =>
          Math.abs(o.px.x - l.px.x) < (o.px.w + l.px.w) / 2 + gap &&
          Math.abs(o.px.y - l.px.y) < (o.px.h + l.px.h) / 2 + gap * 0.5,
      )
    )
      continue;
    l.want = fade;
    put.push(l);
  }
  // fade in and out; write the ones that can be seen
  const k = ctx.SHOT ? 1 : 1 - Math.exp(-dt * 9);
  let n = drawDots(0, { cam, W, H, dpr, k, half, put, fits }); // the dots first, the labels over them
  for (const l of labels) {
    l.alpha += (l.want - l.alpha) * k;
    if (l.alpha < 0.02) {
      if (!l.want) l.alpha = 0;
      continue;
    }
    if (n >= MAX || !l.look) continue;
    if (!l.want) {
      const p = tmp.copy(l.at).project(cam);
      if (p.z > 1) continue;
      l.px.x = ((p.x + 1) / 2) * W;
      l.px.y = ((1 - p.y) / 2) * H;
    }
    n = write(n, cellFor(...l.look), l.px.x, l.px.y, dpr, l.alpha);
  }
  for (const p of pins)
    if (n < MAX)
      n = write(
        n,
        cellFor(p.text, FREE, p.picked ? 'picked' : p.text ? 'pin' : 'dot'),
        p.px.x,
        p.px.y,
        dpr,
        p.alpha,
        p.picked && !p.text ? 1.5 : 1,
      );
  g.instanceCount = n;
  aAt.needsUpdate = aRect.needsUpdate = aUv.needsUpdate = true;
  mesh.material.uniforms.map.value = atlas.tex;
  mesh.material.uniforms.uHalf.value.set((W * dpr) / 2, (H * dpr) / 2);
}
function recOf(l) {
  if (l.rec === undefined) {
    const r = [...ctx.site.trees.values()].find((x) => x.group === l.parent);
    if (!r) return null;
    l.rec = r;
  }
  return l.rec;
}

beforeDraw(layOut);
ringFor((r) => !isTwin(r));
