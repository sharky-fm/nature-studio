// The map: a whole region seen like Google Earth, over the places one can go into. Opened from the Map button of the design screen
// (js/region/index.js) when this copy has a region (sites/private-places.json: one entry with map: true); a copy without one has no
// button and never loads this file.
//
//   openMap({ url, here, go })     url: the region's folder (sites/<name>/); here: the place open now (its site name); go(site): open
//                                  that place (the place menu's own path). → { close() }
//
// What it draws, all from the region's folder: the ground in tiles of every fineness with the aerial photo on them (real/index.json,
// tools/places/real/README.md), the water and the roads (map.json, tools/places/real/region_map.py), the names of towns and waters,
// and each place one can go into as a bright outline with its name. A tap on the name, or inside the outline, goes there.
// Drag: move; wheel or pinch: nearer and further; right-drag or two fingers: turn and tilt (js/earth-controls.js, as the design screen).
// Its own renderer on its own canvas, drawn only when something changed; on a phone fewer and coarser tiles. The app's own frame is
// not drawn while the map is open (js/loop.js).
import * as THREE from 'three';
import { EarthControls } from '../earth-controls.js';
import { decodeHeights, RealGround } from '../world/real/heights.js';

export const EX = 1.5; // the heights drawn 1.5 times: a valley 100 m deep under a camera 10 km away is still a valley
const phone = () => matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 560;
const getJSON = async (u) => {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${r.status} for ${u}`);
  return r.json();
};

// ---------------------------------------------------------------- lines a few pixels wide, whatever the distance
const LINE_V = `attribute vec3 other; attribute float side; uniform vec2 uRes; uniform float uWidth, uFar; varying float vFade;
void main() {
  vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ), o = projectionMatrix * modelViewMatrix * vec4( other, 1.0 );
  vec2 a = p.xy / max( p.w, 1e-3 ) * uRes, b = o.xy / max( o.w, 1e-3 ) * uRes, d = b - a;
  d = length( d ) > 1e-4 ? normalize( d ) : vec2( 1.0, 0.0 );
  p.xy += vec2( -d.y, d.x ) * side * 0.5 * uWidth / uRes * p.w;   // uRes is half the screen: uWidth is the whole width in pixels
  p.z -= 0.002 * p.w;
  gl_Position = p;
  vFade = 1.0 - smoothstep( uFar * 0.55, uFar, length( ( modelViewMatrix * vec4( position, 1.0 ) ).xyz ) );
}`;
const LINE_F = `uniform vec3 uColor; uniform float uAlpha; varying float vFade; void main() { if ( vFade <= 0.0 ) discard; gl_FragColor = vec4( uColor, uAlpha * vFade ); }`;

function lineMesh(lists, { color, width, alpha = 1, far = 1e6, order = 2 }) {
  let n = 0;
  for (const p of lists) n += Math.max(0, p.length / 3 - 1);
  const pos = new Float32Array(n * 12),
    oth = new Float32Array(n * 12),
    side = new Float32Array(n * 4),
    idx = new Uint32Array(n * 6);
  let s = 0;
  for (const p of lists)
    for (let k = 0; k + 5 < p.length; k += 3) {
      const A = [p[k], p[k + 1], p[k + 2]],
        B = [p[k + 3], p[k + 4], p[k + 5]];
      // two corners at A looking at B, two at B looking back at A: the side flips with the look, so it is said twice
      const v = [
        [A, B, 1],
        [A, B, -1],
        [B, A, -1],
        [B, A, 1],
      ];
      v.forEach(([P, O, sd], c) => {
        pos.set(P, (s * 4 + c) * 3);
        oth.set(O, (s * 4 + c) * 3);
        side[s * 4 + c] = sd;
      });
      idx.set([s * 4, s * 4 + 1, s * 4 + 2, s * 4, s * 4 + 2, s * 4 + 3], s * 6);
      s++;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('other', new THREE.BufferAttribute(oth, 3));
  g.setAttribute('side', new THREE.BufferAttribute(side, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  const m = new THREE.ShaderMaterial({
    vertexShader: LINE_V,
    fragmentShader: LINE_F,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uRes: { value: new THREE.Vector2(1, 1) },
      uWidth: { value: width },
      uFar: { value: far },
      uColor: { value: new THREE.Color(color) },
      uAlpha: { value: alpha },
    },
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}

function areaMesh(rings, color, alpha) {
  const pos = [],
    idx = [];
  for (const r of rings) {
    const pts = [];
    for (let k = 0; k < r.length; k += 3) pts.push(new THREE.Vector2(r[k], r[k + 2]));
    if (pts.length > 3 && pts[0].distanceTo(pts[pts.length - 1]) < 0.01) pts.pop();
    const o = pos.length / 3;
    for (let k = 0; k < pts.length * 3; k++) pos.push(r[k]);
    for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) idx.push(o + t[0], o + t[1], o + t[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const m = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: alpha,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 1;
  return mesh;
}

// ---------------------------------------------------------------- the ground: a tree of tiles, the sharp ones near the camera
class MapGround {
  constructor(url, index, { finest, cells, split, onChange }) {
    Object.assign(this, { url, I: index, finest, cells, split, onChange });
    this.ground = new RealGround(index, () => 0);
    this.group = new THREE.Group();
    this.nodes = new Map();
    this.busy = 0;
    this.queue = [];
    this.top = index.levels.length - 1;
    this.roots = Object.keys(index.levels[this.top].h).map((t) => t.split('_').map(Number));
    this.loader = new THREE.TextureLoader();
    this.grid = this.gridIndex(cells);
  }
  has(L, i, j) {
    const l = this.I.levels[L];
    return !!(l && l.h[`${i}_${j}`] && l.p[`${i}_${j}`]);
  }
  outside(L, i, j) {
    const S = this.I.levels[L].size,
      B = this.I.box;
    return this.I.x0 + i * S >= B.x1 || this.I.z0 + j * S >= B.z1;
  }
  node(L, i, j) {
    const k = `${L}/${i}/${j}`;
    let n = this.nodes.get(k);
    if (!n) {
      const S = this.I.levels[L].size;
      n = { k, L, i, j, S, x0: this.I.x0 + i * S, z0: this.I.z0 + j * S, state: 0, mesh: null, mid: 0, used: 0 };
      this.nodes.set(k, n);
    }
    return n;
  }
  gridIndex(k) {
    // a k x k grid of cells, and a skirt hanging from its four edges so that two levels side by side leave no crack
    const w = k + 1,
      idx = [];
    for (let r = 0; r < k; r++)
      for (let c = 0; c < k; c++) {
        const a = r * w + c;
        idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      }
    const s0 = w * w,
      edges = [
        Array.from({ length: w }, (_, c) => c),
        Array.from({ length: w }, (_, r) => r * w + k),
        Array.from({ length: w }, (_, c) => k * w + k - c),
        Array.from({ length: w }, (_, r) => (k - r) * w),
      ];
    edges.forEach((e, n) => {
      for (let t = 0; t < k; t++) {
        const a = e[t],
          b = e[t + 1],
          A = s0 + n * w + t,
          B = A + 1;
        idx.push(a, A, b, b, A, B, a, b, A, b, B, A);
      }
    });
    return { idx, edges, w };
  }
  load(n) {
    n.state = 1;
    this.queue.push(n);
  }
  pump(cam) {
    this.queue.sort((a, b) => a.L - b.L || dist(cam, a) - dist(cam, b)); // coarse first: the whole map is there at once
    while (this.busy < 6 && this.queue.length) {
      const n = this.queue.shift();
      this.busy++;
      const [base, q] = this.I.levels[n.L].h[`${n.i}_${n.j}`];
      Promise.all([
        fetch(`${this.url}real/h${n.L}/${n.i}_${n.j}.png`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
          .then((b) => decodeHeights(new Uint8Array(b), base, q)),
        this.loader.loadAsync(`${this.url}real/p${n.L}/${n.i}_${n.j}.webp`),
      ])
        .then(([h, tex]) => {
          if (this.gone) return tex.dispose();
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          this.ground.put(n.L, n.i, n.j, h);
          n.mesh = this.mesh(n, h, tex);
          n.state = 2;
          this.onChange();
        })
        .catch((e) => {
          n.state = 3;
          console.warn('map tile', n.k, e.message);
        })
        .finally(() => this.busy--);
    }
  }
  mesh(n, h, tex) {
    const N = this.I.n,
      B = this.I.box,
      k = this.cells,
      st = N / k,
      w = k + 1,
      step = this.I.levels[n.L].step,
      pos = new Float32Array((w * w + 4 * w) * 3),
      uv = new Float32Array((w * w + 4 * w) * 2);
    let lo = 1e9,
      hi = -1e9;
    for (let r = 0; r < w; r++)
      for (let c = 0; c < w; c++) {
        const v = h[r * st * (N + 1) + c * st] * EX,
          o = r * w + c;
        // past the edge of the data the photo is its last row carried on: folded flat onto the edge, out of sight
        pos.set([Math.min(n.x0 + c * st * step, B.x1), v, Math.min(n.z0 + r * st * step, B.z1)], o * 3);
        uv.set([c / k, 1 - r / k], o * 2);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    const drop = Math.max(4, n.S * 0.03);
    this.grid.edges.forEach((e, m) =>
      e.forEach((a, t) => {
        const o = w * w + m * w + t;
        pos.set([pos[a * 3], pos[a * 3 + 1] - drop, pos[a * 3 + 2]], o * 3);
        uv.set([uv[a * 2], uv[a * 2 + 1]], o * 2);
      }),
    );
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(this.grid.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    // the relief lit from the north-west, as on a printed map: the photo's own colours times a little light and shade
    const nr = g.attributes.normal.array,
      col = new Float32Array(nr.length);
    for (let k = 0; k < nr.length; k += 3) {
      const l = Math.min(
        1.12,
        Math.max(0.55, 0.86 + 0.42 * (nr[k] * SUN[0] + nr[k + 1] * SUN[1] + nr[k + 2] * SUN[2] - 0.62)),
      );
      col[k] = col[k + 1] = col[k + 2] = l;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    n.mid = (lo + hi) / 2;
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, vertexColors: true }));
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
  // which tiles to draw from where the camera is; the ones not ready yet are asked for, their parent stands in
  update(cam, frustum) {
    this.frame = (this.frame || 0) + 1;
    const show = [];
    const visit = (L, i, j) => {
      const n = this.node(L, i, j);
      n.used = this.frame;
      if (!n.state) this.load(n);
      if (n.state !== 2) return false;
      // its four children, but for those wholly past the edge of the data (the coarse tiles reach past it; nothing is baked there)
      const all = [0, 1, 2, 3].map((c) => [L - 1, 2 * i + (c & 1), 2 * j + (c >> 1)]),
        here = all.filter(([l, a, b]) => !this.outside(l, a, b));
      const kids = L > this.finest && dist(cam, n) < n.S * this.split && here.every((t) => this.has(...t));
      if (kids) {
        const ks = here.map((t) => this.node(...t));
        for (const c of ks) {
          c.used = this.frame;
          if (!c.state) this.load(c);
        }
        if (ks.every((c) => c.state === 2 || c.state === 3)) {
          ks.forEach((c) => (c.state === 2 ? visit(c.L, c.i, c.j) : show.push(n)));
          return true;
        }
      }
      if (frustum.intersectsBox(box(n))) show.push(n);
      return true;
    };
    for (const [i, j] of this.roots) visit(this.top, i, j);
    const want = new Set(show);
    for (const c of [...this.group.children]) if (!want.has(c.userData.node)) this.group.remove(c);
    for (const n of want)
      if (n.mesh && n.mesh.parent !== this.group) {
        n.mesh.userData.node = n;
        this.group.add(n.mesh);
      }
    // tiles not seen for a while are let go (not the top ones: they are the whole map at once)
    if (this.frame % 120 === 0)
      for (const n of this.nodes.values())
        if (n.L < this.top && n.state === 2 && this.frame - n.used > 240) {
          n.mesh.geometry.dispose();
          n.mesh.material.map.dispose();
          n.mesh.material.dispose();
          n.mesh = null;
          n.state = 0;
          this.ground.drop(n.L, n.i, n.j);
        }
    return show.length;
  }
  dispose() {
    this.gone = true;
    for (const n of this.nodes.values())
      if (n.mesh) {
        n.mesh.geometry.dispose();
        n.mesh.material.map?.dispose();
        n.mesh.material.dispose();
      }
    this.nodes.clear();
  }
}
const SUN = new THREE.Vector3(-0.55, 0.62, -0.55).normalize().toArray();
const _b = new THREE.Box3();
function box(n) {
  return _b.set(new THREE.Vector3(n.x0, -50, n.z0), new THREE.Vector3(n.x0 + n.S, 400 * EX, n.z0 + n.S));
}
function dist(cam, n) {
  const x = Math.max(n.x0 - cam.x, 0, cam.x - (n.x0 + n.S)),
    z = Math.max(n.z0 - cam.z, 0, cam.z - (n.z0 + n.S));
  return Math.hypot(x, z, cam.y - n.mid);
}

// ---------------------------------------------------------------- the page
const CSS = `#nsMap{position:fixed;inset:0;z-index:60;background:#a9c3d6;touch-action:none;font:13px/1.25 system-ui,sans-serif;color:#1d2621}
#nsMap canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
#nsMap .bar{position:absolute;left:10px;top:10px;display:flex;gap:8px;align-items:center;z-index:2}
#nsMap .bar b{background:rgba(20,26,22,.82);color:#f3ead9;padding:7px 12px;border-radius:9px;font-weight:600}
#nsMap button{font:inherit;border:0;border-radius:9px;background:rgba(20,26,22,.82);color:#f3ead9;min-width:38px;height:38px;padding:0 12px;cursor:pointer}
#nsMap .tools{position:absolute;right:10px;bottom:28px;display:flex;flex-direction:column;gap:6px;z-index:2}
#nsMap .labels{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:1}
#nsMap .lb{position:absolute;transform:translate(-50%,-50%);white-space:nowrap;text-shadow:0 0 3px #fff,0 0 6px #fff;font-weight:600;letter-spacing:.02em}
#nsMap .lb.water{color:#0d4f86;font-style:italic;font-weight:500}
#nsMap .lb.park{color:#24561f}
#nsMap .lb.trail,#nsMap .lb.mark{font-size:11px;font-weight:500;color:#3b2a10}
#nsMap .lb.mark{color:#5a1f5a;font-style:italic}
#nsMap .pl{position:absolute;transform:translate(-50%,-100%);pointer-events:auto;background:#ffd34d;color:#1d1a10;border-radius:14px;padding:5px 11px 5px 9px;box-shadow:0 2px 8px rgba(0,0,0,.35);font-weight:700;height:auto;min-width:0;line-height:1.2;text-align:left}
#nsMap .pl{white-space:nowrap}
#nsMap .pl small{display:block;font-weight:500;opacity:.75;font-size:11px}
@media (max-width:560px){#nsMap .pl small{display:none}#nsMap .pl{padding:4px 9px;font-size:12px}#nsMap .lb{font-size:11px}}
#nsMap .pl.here{background:#7dff9a}
#nsMap .pl:after{content:'';position:absolute;left:50%;bottom:-6px;margin-left:-6px;border:6px solid transparent;border-bottom:0;border-top-color:inherit}
#nsMap .credit{position:absolute;right:8px;bottom:4px;font-size:11px;color:rgba(255,255,255,.9);text-shadow:0 1px 2px #000;z-index:2}`;

let open = null;
export async function openMap({ url, here, go, extra = null }) {
  if (open) return open;
  const small = phone();
  const [index, M, T] = await Promise.all([
    getJSON(url + 'real/index.json'),
    getJSON(url + 'map.json'),
    extra ? getJSON(extra).catch(() => null) : null, // the trails, where this machine has them (a private file, not in git)
  ]);
  const root = document.createElement('div');
  root.id = 'nsMap';
  root.innerHTML = `<style>${CSS}</style><canvas></canvas><div class="labels"></div>
    <div class="bar"><button data-a="close" title="Back to the place (Esc)" aria-label="Close the map">✕</button><b>${esc(M.title || 'Map')}</b></div>
    <div class="tools"><button data-a="in" title="Nearer (+)" aria-label="Nearer">+</button><button data-a="out" title="Further (-)" aria-label="Further">−</button><button data-a="tilt" title="From above, or tilted" aria-label="Tilt">3D</button><button data-a="north" title="North up" aria-label="North up">N</button><button data-a="all" title="The whole map" aria-label="The whole map">⤢</button></div>
    <div class="credit">${esc(M.credit || index.credit || '')}${T ? '; ' + esc(T.credit) : ''}</div>`;
  document.body.appendChild(root);
  const canvas = root.querySelector('canvas'),
    labels = root.querySelector('.labels');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !small, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(48, 1, 5, 90000);
  scene.background = new THREE.Color('#a9c3d6');
  scene.fog = new THREE.Fog('#a9c3d6', 30000, 70000);
  let dirty = true,
    redraw = 0; // when the sharper ground came under the outlines
  const B = index.box,
    span = Math.max(B.x1 - B.x0, B.z1 - B.z0);
  const ground = new MapGround(url, index, {
    finest: small ? 3 : 1,
    cells: small ? 32 : 64,
    split: small ? 2.2 : 3.4, // a tile gives way to its four when it stands nearer than this many times its size: about a texel a pixel
    onChange: () => {
      dirty = true;
      redraw ||= performance.now();
    },
  });
  scene.add(ground.group);
  // the water and the roads (map.json heights are true metres: drawn as high as the ground)
  const lift = new THREE.Group();
  lift.scale.set(1, EX, 1);
  scene.add(lift);
  if (M.water.areas.length) lift.add(areaMesh(M.water.areas, '#3d8fd1', 0.45));
  const W = (w) => M.water.lines.filter((l) => l.w === w).map((l) => l.p),
    R = (k) => M.roads.filter((r) => r.k === k).map((r) => r.p);
  const lines = [
    lineMesh(R(3), { color: '#ffffff', width: small ? 1.6 : 1.3, alpha: 0.75, far: 4500 }),
    lineMesh(R(4), { color: '#5d5750', width: 1.2, alpha: 0.7, far: 7000 }),
    lineMesh(W(1), { color: '#2f7fd0', width: 1.4, alpha: 0.85, far: 9000, order: 3 }),
    lineMesh(W(2), { color: '#2a78d6', width: 2.4, alpha: 0.95, order: 3 }),
    lineMesh(W(3), { color: '#2a78d6', width: 3.2, alpha: 0.9, order: 3 }),
    lineMesh(R(2), { color: '#fff3c2', width: 2.6, alpha: 0.95, order: 4 }),
    lineMesh(R(1), { color: '#f2a93b', width: 3.6, alpha: 1, order: 4 }),
  ];
  // the trails of the parks (private: tools/places/real/trails.py): the drive, the blazed main trails in their colour, the side trails
  if (T) {
    const tr = (f) => T.trails.filter(f).map((t) => t.p),
      BLAZE = { orange: '#ff9638', yellow: '#ffdb3a', white: '#f4f4f4', lavender: '#c8a3ff', '': '#f0cf7a' };
    lines.push(
      lineMesh(
        tr((t) => t.k === 'minor'),
        { color: '#e9d7ae', width: 1.4, alpha: 0.85, far: 6000, order: 4 },
      ),
    );
    for (const [c, hex] of Object.entries(BLAZE))
      lines.push(
        lineMesh(
          tr((t) => t.k === 'major' && (t.c || '') === c),
          { color: hex, width: 2.2, alpha: 0.95, far: 12000, order: 4 },
        ),
      );
    lines.push(
      lineMesh(
        tr((t) => t.k === 'drive'),
        { color: '#fff1cf', width: 3.4, alpha: 1, order: 5 },
      ),
    );
    for (const L of T.labels) M.labels.push({ ...L, k: L.k === 'monument' ? 'mark' : 'trail' });
  }
  // the places: a dark band under a bright one round each, the one open now in green
  const ring = (o) => {
    const p = [];
    for (let k = 0; k < o.length; k += 2) {
      const a = [o[k], o[k + 1]],
        b = [o[(k + 2) % o.length], o[(k + 3) % o.length]];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]),
        n = Math.max(1, Math.ceil(L / 15));
      for (let t = 0; t < n; t++) {
        const x = a[0] + ((b[0] - a[0]) * t) / n,
          z = a[1] + ((b[1] - a[1]) * t) / n;
        p.push(x, 0, z);
      }
    }
    p.push(p[0], 0, p[2]);
    return p;
  };
  const places = M.places.map((P) => ({ ...P, ring: ring(P.o) })),
    trueGround = (x, z) => ground.ground.height(x, z); // the tiles hold true metres; they are drawn EX times
  let outlines = [];
  const drawOutlines = () => {
    for (const m of outlines) {
      lift.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
    // a few metres over the sharpest ground held (true metres: the outline sits in \`lift\`, drawn EX times like the ground)
    for (const P of places)
      for (let k = 0; k < P.ring.length; k += 3) P.ring[k + 1] = trueGround(P.ring[k], P.ring[k + 2]) + 3;
    const own = places.filter((P) => P.site === here),
      rest = places.filter((P) => P.site !== here);
    outlines = [
      lineMesh(
        places.map((P) => P.ring),
        { color: '#000000', width: 6, alpha: 0.45, order: 5 },
      ),
      lineMesh(
        rest.map((P) => P.ring),
        { color: '#ffd34d', width: 3.2, alpha: 1, order: 6 },
      ),
      lineMesh(
        own.map((P) => P.ring),
        { color: '#7dff9a', width: 3.6, alpha: 1, order: 6 },
      ),
    ];
    for (const m of outlines) lift.add(m);
  };
  drawOutlines();
  for (const m of lines) lift.add(m);
  // the names
  const tags = [];
  for (const L of M.labels) {
    const el = document.createElement('div');
    el.className = `lb ${L.k}`;
    el.textContent = L.t;
    labels.appendChild(el);
    tags.push({ el, x: L.x, y: L.y, z: L.z, k: L.k });
  }
  for (const P of places) {
    const el = document.createElement('button');
    el.className = `pl${P.site === here ? ' here' : ''}`;
    el.dataset.site = P.site;
    el.innerHTML = `${esc(P.title)}${P.site === here ? ' · here' : ''}<small>${esc(P.sub || '')}</small>`;
    el.onclick = (e) => {
      e.stopPropagation();
      choose(P);
    };
    labels.appendChild(el);
    tags.push({ el, x: P.x, y: P.y, z: P.z, k: 'place', P });
  }
  // a wheel turned over a name zooms the map all the same
  labels.addEventListener('wheel', (e) => canvas.dispatchEvent(new WheelEvent('wheel', e)), { passive: true });
  // a tap inside an outline goes there too
  const inside = (P, x, z) => {
    let c = false;
    const o = P.o;
    for (let a = 0, b = o.length - 2; a < o.length; b = a, a += 2)
      if (o[a + 1] > z !== o[b + 1] > z && x < ((o[b] - o[a]) * (z - o[a + 1])) / (o[b + 1] - o[a + 1]) + o[a]) c = !c;
    return c;
  };
  // the controls of the design screen, on this canvas
  const controls = new EarthControls(camera, canvas);
  controls.setGroundFn((x, z) => ground.ground.height(x, z) * EX);
  controls.setBounds(B);
  controls.minDistance = 60;
  controls.maxDistance = span * 1.6;
  controls.minGroundClearance = 20;
  controls.addEventListener('change', () => (dirty = true));
  controls.setKeyEnabled(() => true);
  let down = null;
  canvas.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const r = controls._raycastWorld(e.clientX, e.clientY, { fallbackY: controls.target.y });
    if (!r) return;
    const P = places.find((p) => inside(p, r.point.x, r.point.z));
    if (P) choose(P);
  });
  const fit = () => {
    const w = root.clientWidth,
      h = root.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    for (const m of [...lines, ...outlines]) m.material.uniforms.uRes.value.set(w / 2, h / 2);
    dirty = true;
  };
  addEventListener('resize', fit);
  fit();
  // in: from just over the place open now, out to the whole region
  const mid = new THREE.Vector3((B.x0 + B.x1) / 2, 40 * EX, (B.z0 + B.z1) / 2),
    whole = (instant) =>
      controls.flyTo({
        target: mid,
        distance: span * (camera.aspect < 1 ? 1.5 : 1.05),
        tilt: camera.aspect < 1 ? 12 : 28, // a phone held upright: nearly from above, so that the map fills the screen
        heading: 0,
        duration: 1.6,
        instant,
      });
  const start = places.find((P) => P.site === here);
  controls.flyTo({
    target: start ? new THREE.Vector3(start.x, start.y * EX, start.z) : mid,
    distance: start ? 900 : span,
    tilt: 35,
    heading: 0,
    instant: true,
  });
  // the coarsest tiles first; then out
  const waitTop = () => [...ground.nodes.values()].filter((n) => n.L === ground.top && n.state < 2).length === 0;
  setTimeout(() => whole(false), 350);

  const frustum = new THREE.Frustum(),
    pv = new THREE.Matrix4(),
    seen = new THREE.Matrix4(),
    v = new THREE.Vector3();
  let raf = 0,
    last = performance.now(),
    heldTop = false,
    shown = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const now = performance.now(),
      dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    controls.update(dt);
    camera.near = Math.max(2, controls.getDistance() * 0.01);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pv);
    shown = ground.update(camera.position, frustum);
    ground.pump(camera.position);
    // the outlines laid again on the sharper ground that came, now and then (a gorge is deeper than its coarse tile says)
    if ((!heldTop && waitTop()) || (heldTop && redraw && now - redraw > 700)) {
      heldTop = true;
      redraw = 0;
      drawOutlines();
      fit();
    }
    if (!dirty && pv.equals(seen)) return;
    seen.copy(pv);
    dirty = false;
    renderer.render(scene, camera);
    // the names over the picture; the far streets and brooks are not named
    const w = root.clientWidth / 2,
      h = root.clientHeight / 2,
      d = controls.getDistance();
    for (const t of tags) {
      v.set(t.x, (t.k === 'place' ? t.y + 3 : t.y) * EX, t.z).project(camera);
      const off =
        v.z > 1 ||
        v.x < -1.1 ||
        v.x > 1.1 ||
        v.y < -1.1 ||
        v.y > 1.1 ||
        (t.k === 'water' && d > 16000) ||
        ((t.k === 'trail' || t.k === 'mark') && d > 3500); // trailheads and monuments only near
      t.el.style.display = off ? 'none' : '';
      if (!off) t.el.style.left = `${(v.x + 1) * w}px`;
      if (!off) t.el.style.top = `${(1 - v.y) * h}px`;
    }
  };
  frame();
  const keys = (e) => {
    if (e.key === 'Escape') close();
  };
  addEventListener('keydown', keys);
  root.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') close();
    else if (a === 'in') controls.zoomStep(0.5);
    else if (a === 'out') controls.zoomStep(2);
    else if (a === 'tilt') controls.toggle2D3D();
    else if (a === 'north') controls.resetNorth();
    else if (a === 'all') whole(false);
  });
  function choose(P) {
    close();
    if (P.site !== here) go(P.site);
  }
  function close() {
    if (!open) return;
    open = null;
    cancelAnimationFrame(raf);
    removeEventListener('resize', fit);
    removeEventListener('keydown', keys);
    for (const [t, f] of [
      ['keydown', controls._onKeyDown],
      ['keyup', controls._onKeyUp],
      ['blur', controls._onBlur],
    ])
      removeEventListener(t, f);
    ground.dispose();
    scene.traverse((o) => {
      if (o.isMesh && o.geometry) o.geometry.dispose();
      if (o.isMesh && o.material) o.material.dispose();
    });
    renderer.dispose();
    renderer.forceContextLoss();
    root.remove();
    onClose?.();
  }
  let onClose = null;
  open = {
    close,
    onClose: (f) => (onClose = f),
    // for tests and pictures
    state: () => ({
      tiles: shown,
      held: [...ground.nodes.values()].filter((n) => n.state === 2).length,
      levels: [...new Set(ground.group.children.map((m) => m.userData.node.L))].sort(),
      distance: Math.round(controls.getDistance()),
      tilt: Math.round(controls.getTilt()),
      places: places.map((P) => P.site),
      busy: ground.busy + ground.queue.length,
    }),
    view: (x, z, distance, tilt = 35, heading = 0) =>
      controls.flyTo({
        target: new THREE.Vector3(x, trueGround(x, z) * EX, z),
        distance,
        tilt,
        heading,
        instant: true,
      }),
    whole: () => whole(true),
    place: (site) => places.find((P) => P.site === site),
    screenOf: (site) => {
      const t = tags.find((t) => t.P?.site === site);
      if (!t || t.el.style.display === 'none') return null;
      const r = t.el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },
  };
  return open;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
