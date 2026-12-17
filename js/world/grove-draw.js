// Draws a planned grove (js/world/grove-plan.js), from exactly the points and radii the gibbon holds: round wood with moss on its
// upper side, root flares, ferns on the thick limbs, leaves at the ends of the limbs and above them, never hanging under them, so
// that the way through a storey stays open to the eye.
//
//   const g = growDrawing(plan, { groundAt, shade }); a generator: next() until done, its value is { group, update(camera), dispose() }
//   buildGrove(plan, opt) does it in one go.
//
// Wood and leaves, near and far, in seven batches, so seven draw calls, however many trees. A chunk is a trunk, or one limb with all
// that grows on it; each is near or far on its own and is left out when the camera does not see it. The leaves are cards, close
// by too: in here hundreds of sprays are within arm's reach, too many to draw leaf by leaf (js/world/forest/close-leaves.js does that on
// the app's own trees), and the camera is 4 m behind him.
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../render/hooks.js';
import { leafDepth } from '../render/look-materials.js';
import { tileUv } from './forest/spray.js';
import { newMat } from '../render/materials.js';
import { flagShadows } from '../render/shadows.js';
import { rng } from './grove-plan.js';
import { Buf, LAYER, TAU, buttress, clamp, mix, plateOf, sm, tube, twig } from './grove-shape.js';
export { COLLAR } from './grove-shape.js';

const NEAR = 9,
  BAND = 1;
const geometryOf = (B, leaf) => {
  const g = new THREE.BufferGeometry(),
    A = (a, k) => new THREE.BufferAttribute(a.slice(0, B.n * k), k);
  g.setAttribute('position', A(B.p, 3));
  g.setAttribute('normal', A(B.q, 3));
  g.setAttribute('uv', A(B.u, 2));
  if (!leaf) g.setAttribute('color', A(B.c, 3));
  if (B.g) g.setAttribute('graft', A(B.g, 3));
  g.setAttribute(leaf ? 'leaf' : 'bark', A(B.b, 4));
  g.setIndex(new THREE.BufferAttribute(B.i.slice(0, B.m), 1));
  return g;
};

// moss and lichen on what looks up, broken up by noise; how much is in bark.w (1 = none, 1.4 = thick)
let wood = null;
export const groveWood = () => (wood ??= mossyBark());
export function mossyBark() {
  return addShaderHook(newMat('bark'), 'grove-moss', (sh) => {
    const swap = (a, b) => {
      if (!sh.fragmentShader.includes(a)) throw new Error('grove: the bark shader has changed: ' + a);
      sh.fragmentShader = sh.fragmentShader.replaceAll(a, b);
    };
    injectAfter(sh, 'vertex', 'common', 'attribute vec3 graft; varying vec3 vGraft;');
    injectAfter(sh, 'vertex', 'begin_vertex', 'vGraft = graft;');
    injectAfter(sh, 'fragment', 'common', 'varying vec3 vGraft;');
    swap(
      'vec3 bN = texture( uBarkN, vec3( vUv, bLayer ) ).rgb;',
      'vec3 bN = texture( uBarkN, vec3( vUv, bLayer ) ).rgb; vec2 gX = dFdx( vGraft.xy ), gY = dFdy( vGraft.xy ); float gK = vGraft.z > 0.0 ? smoothstep( 0.25, 0.75, vGraft.z + ( bN.b - 0.5 ) * 0.5 * ( 1.0 - vGraft.z ) ) : 0.0; if ( gK > 0.0 ) bN = mix( bN, textureGrad( uBarkN, vec3( vGraft.xy, bLayer ), gX, gY ).rgb, gK );',
    );
    swap(
      'vec3 c = texture( uBarkA, vec3( vUv, bLayer ) ).rgb,',
      'vec3 c = gK > 0.0 ? mix( texture( uBarkA, vec3( vUv, bLayer ) ).rgb, textureGrad( uBarkA, vec3( vGraft.xy, bLayer ), gX, gY ).rgb, gK ) : texture( uBarkA, vec3( vUv, bLayer ) ).rgb,',
    );
    swap(
      'vec2 ux = dFdx( vUv ), uy = dFdy( vUv );',
      'vec2 ux = gK > 0.5 ? gX : dFdx( vUv ), uy = gK > 0.5 ? gY : dFdy( vUv );',
    );
    injectAfter(
      sh,
      'fragment',
      'common',
      `float gvH( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float gvN( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( mix( gvH( i ), gvH( i + vec3( 1, 0, 0 ) ), f.x ), mix( gvH( i + vec3( 0, 1, 0 ) ), gvH( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( gvH( i + vec3( 0, 0, 1 ) ), gvH( i + vec3( 1, 0, 1 ) ), f.x ), mix( gvH( i + vec3( 0, 1, 1 ) ), gvH( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }`,
    );
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      `{ float much = ( vBark.w - 1.0 ) * 2.5; if ( much > 0.02 ) { vec3 w = cameraPosition - vViewPosition * mat3( viewMatrix ); float up = ( vec4( normalize( vNormal ), 0.0 ) * viewMatrix ).y, n = gvN( w * 3.1 ) * 0.6 + gvN( w * 13.0 ) * 0.4, m = smoothstep( 0.42, 0.68, up * 0.34 + much * 0.42 + ( n - 0.5 ) * 0.75 );
      float l = 0.7 + 0.6 * gvN( w * 42.0 ); diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.075, 0.110, 0.026 ), vec3( 0.150, 0.180, 0.055 ), n ) * l, m * 0.9 ); normal = normalize( mix( normal, normalize( vNormal ), m * 0.6 ) ); } }`,
    );
  });
}

// ---------------------------------------------------------------- leaves: cards as js/world/tree-grow.js makes them
// The app's two leaf materials (js/render/look-materials.js: the outline into the depth buffer first, then its light), but the cards stay until the
// camera is 1.3 m away: nothing is drawn leaf by leaf in their place.
let green = null,
  outline = null;
const STAY = { value: 1.4 };
export function groveLeaf() {
  return (green ??= addShaderHook(newMat('leaf'), 'grove-leaf', (sh) => {
    sh.uniforms.uClose = STAY;
  }));
}
export function groveFirst() {
  return (outline ??= addShaderHook(newMat('leafFirst'), 'grove-first', (sh) => {
    if (!sh.uniforms.uClose) throw new Error('grove: the leaf shader has changed');
    sh.uniforms.uClose = STAY;
  }));
}
// the same batch with the other material, as js/world/tree-look.js outlineOf does it
const firstOf = (b) =>
  Object.create(b, {
    material: { value: groveFirst() },
    renderOrder: { value: b.renderOrder - 2 },
    castShadow: { value: false },
    receiveShadow: { value: false },
    name: { value: b.name + ', outline' },
  });
// the pictures of sprays: [left, tip, right, stem], half a texel and more inside their tile
const cellOf = (name) => {
  const [u, v, w, h] = tileUv(name);
  return [u, v + h - 0.007, u + w, v + 0.002];
};
const SPRAYS = { oak: ['oak0', 'oak1'], poplar: ['tulip0', 'tulip1'], beech: ['beech0', 'beech1'] },
  FERN = cellOf('hickory0'),
  cells = new Map(),
  cellsOf = (species) => cells.get(species) || cells.set(species, SPRAYS[species].map(cellOf)).get(species);
const X = new THREE.Vector3(),
  D = new THREE.Vector3(),
  S = new THREE.Vector3(),
  UP = new THREE.Vector3(0, 1, 0),
  E = new THREE.Vector3(1, 0, 0);
function card(B, cell, at, dir, size, roll, rows, up) {
  D.copy(dir).normalize();
  S.crossVectors(D, Math.abs(D.y) > 0.95 ? E : UP)
    .normalize()
    .applyAxisAngle(D, roll);
  B.room(rows * 2 + 2, rows * 6);
  const b = B.n,
    [u0, v0, u1, v1] = cell,
    st = (size * 1.1) / rows,
    nl = Math.hypot(up.x + D.x * 0.5, 1 + D.y * 0.3, up.z + D.z * 0.5),
    nx = (up.x + D.x * 0.5) / nl,
    ny = (1 + D.y * 0.3) / nl,
    nz = (up.z + D.z * 0.5) / nl;
  let x = at.x,
    y = at.y,
    z = at.z;
  for (let r = 0; r <= rows; r++) {
    for (const k of [-1, 1])
      B.v(
        x + S.x * k * size * 0.44,
        y + S.y * k * size * 0.44,
        z + S.z * k * size * 0.44,
        nx,
        ny,
        nz,
        k < 0 ? u0 + 0.004 : u1 - 0.004,
        mix(v1, v0 + 0.004, r / rows),
        0,
        0,
        0,
        up.flex,
        up.hue,
        up.deep,
        up.sun,
      );
    x += D.x * st;
    y += D.y * st;
    z += D.z * st;
    D.y -= 0.22;
    D.normalize();
  }
  for (let r = 0; r < rows; r++) {
    const a = b + r * 2;
    B.t(a, a + 1, a + 2);
    B.t(a + 1, a + 3, a + 2);
  }
}

// shade: in the open the leaves cast shadows of their own; in a closed wood the baked shade of its crowns lies there already (js/render/look.js)
export function* growDrawing(plan, { groundAt, shade = false }) {
  const trees = new Map(plan.trees.map((t) => [t.id, t])),
    chunks = new Map(),
    L = plan.limbs;
  let joined = 0;
  for (const l of L) {
    const t = trees.get(l.tree);
    let q = l;
    while (q.kind === 'limb' && q.parent !== null && L[q.parent] !== t.trunk) q = L[q.parent];
    const k =
      t.id +
      (q === t.trunk || l.kind === 'vine' ? '.trunk' : q.storey === 9 ? `.crown${Math.floor(q.id / 5)}` : '.' + q.id);
    (chunks.get(k) || chunks.set(k, { t, limbs: [], id: k }).get(k)).limbs.push(l);
  }
  const parts = [],
    skins = new Map(),
    cardAt = new THREE.Vector3(),
    dir = new THREE.Vector3();
  for (const c of chunks.values()) {
    const { t } = c,
      B = { nb: new Buf(1200, true), fb: new Buf(400), nl: new Buf(600), fl: new Buf(300) },
      box = new THREE.Box3(),
      R = rng(plan.seed * 977 + parts.length * 31 + 5),
      pics = cellsOf(t.species);
    for (const l of c.limbs)
      for (let i = 0; i < l.pts.length; i += 4) box.expandByPoint(X.set(l.pts[i], l.pts[i + 1], l.pts[i + 2]));
    c.box = box.expandByScalar(1.1);
    const layer = LAYER[t.species],
      hue = t.hue * 0.6;
    const leaf = (x, y, z, dx, dy, dz, size, deep, out) => {
      const sun = clamp(0.3 + 0.75 * sm(5, 19, y - t.y) - deep * 0.2, 0.15, 1),
        q = {
          x: out[0] * 0.8,
          z: out[1] * 0.8,
          flex: 0.07 + 0.06 * R(),
          hue: clamp(hue + R() * 0.45, 0, 1),
          deep,
          sun,
        },
        roll = R.range(-0.65, 0.65);
      cardAt.set(x, y, z);
      dir.set(dx, dy, dz);
      card(B.nl, pics[R() < 0.5 ? 0 : 1], cardAt, dir, size, roll, 2, q);
      far3(x, y, z, size, roll, q);
    };
    // from afar one big spray looks like one giant leaf: three small ones in its place, each turned its own way, of other pictures, some mirrored
    const other = (c) => (R() < 0.5 ? c : [c[2] - 0.008, c[1], c[0] + 0.008, c[3]]),
      far3 = (x, y, z, size, roll, q) => {
        const d = dir.clone().normalize(),
          sx = -d.z,
          sz = d.x,
          l = Math.hypot(sx, sz) || 1;
        for (const [along, side, big] of size < 0.4
          ? [[0, 0, 1]]
          : [
              [0.02, -0.24, 0.6],
              [0.06, 0.26, 0.58],
              [0.42, R.range(-0.14, 0.14), 0.6],
            ]) {
          const k = big * size * R.range(0.88, 1.15);
          cardAt.set(
            x + (d.x * along + (sx / l) * side * 0.5) * size,
            y + (d.y * along + R.range(-0.08, 0.08)) * size,
            z + (d.z * along + (sz / l) * side * 0.5) * size,
          );
          dir.set(d.x + (sx / l) * side * 2.2, d.y + R.range(-0.25, 0.25), d.z + (sz / l) * side * 2.2);
          card(B.fl, other(pics[R() < 0.5 ? 0 : 1]), cardAt, dir, k, roll + R.range(-0.8, 0.8), 1, q);
        }
      };
    let done = 0;
    for (const l of c.limbs) {
      if (++done % 5 === 0) yield;
      const parent = l.parent !== null && l.kind !== 'vine' ? L[l.parent] : null;
      const w = l.kind === 'vine' && l.parent !== null && l.to === undefined ? hanging(l) : l;
      if (tube(B.nb, w, { near: true, tree: t, parent, skins })) joined++;
      tube(B.fb, w, { near: false, tree: t, parent });
      if (l.kind !== 'limb' || t.kind === 'fallen') {
        if (t.kind === 'fallen') fernsOn(l, 5);
        continue;
      }
      const P = l.pts,
        n = P.length / 4,
        crown = l.storey === 9 || l.storey === 4,
        len = (n - 1) * 0.32,
        T = (i, f) => {
          const a = Math.max(0, i - 1) * 4,
            b = Math.min(n - 1, i + 1) * 4,
            x = P[b] - P[a],
            y = P[b + 1] - P[a + 1],
            z = P[b + 2] - P[a + 2],
            q = Math.hypot(x, y, z) || 1;
          return f(x / q, y / q, z / q);
        };
      if (l === t.trunk || l.storey < 0) {
        if (l.storey < 0) fernsOn(l, 1);
        continue;
      }
      const outX = P[(n - 1) * 4] - t.x,
        outZ = P[(n - 1) * 4 + 2] - t.z,
        ol = Math.hypot(outX, outZ) || 1,
        out = [outX / ol, outZ / ol],
        e = (n - 1) * 4;
      // the end: a fan of sprays that goes on where the wood stops
      T(n - 1, (x, y, z) => {
        const k = crown ? 5 : 4;
        for (let i = 0; i < k; i++) {
          const s = ((i - (k - 1) / 2) / k) * 2.1 + R.range(-0.2, 0.2);
          leaf(
            P[e],
            P[e + 1] + 0.02,
            P[e + 2],
            x + z * s,
            Math.max(0, y) * 0.6 + R.range(0.08, 0.5),
            z - x * s,
            (crown ? 0.85 : 0.68) * R.range(0.8, 1.2),
            0.1,
            out,
          );
        }
      });
      // along the outer half, to the sides and up
      const from = crown ? 0.3 : 0.5,
        step = crown ? 0.42 : 0.62;
      let side = R.sign();
      for (let s = len * from; s < len - 0.25; s += step * R.range(0.7, 1.3)) {
        const i = Math.min(n - 1, Math.round(s / 0.32));
        side = -side;
        T(i, (x, y, z) =>
          leaf(
            P[i * 4],
            P[i * 4 + 1] + P[i * 4 + 3] * 0.5,
            P[i * 4 + 2],
            x * 0.65 + z * side * R.range(0.6, 1),
            R.range(0.25, 0.8),
            z * 0.65 - x * side * R.range(0.6, 1),
            (crown ? 0.9 : 0.66) * R.range(0.75, 1.2),
            0.25,
            out,
          ),
        );
      }
      // sprigs that stand up from it, each with a clump over the limb
      const sprigs = Math.floor(len * (crown ? 0.5 : 0.34) + R());
      for (let q = 0; q < sprigs; q++) {
        const i = Math.floor(mix(crown ? 0.25 : 0.34, 0.93, R()) * n),
          r = P[i * 4 + 3];
        if (i < 2 || r > 0.1) continue;
        side = R.sign();
        T(i, (x, y, z) => {
          const d = new THREE.Vector3(
              x * 0.5 + z * side * 0.55,
              R.range(0.75, 1.1),
              z * 0.5 - x * side * 0.55,
            ).normalize(),
            h = R.range(0.45, 0.95);
          twig(B.nb, { x: P[i * 4], y: P[i * 4 + 1], z: P[i * 4 + 2] }, d, h, 0.009, layer);
          const m = crown ? 5 : 4;
          for (let j = 0; j < m; j++) {
            const a = (j / m) * TAU + q;
            leaf(
              P[i * 4] + d.x * h,
              P[i * 4 + 1] + d.y * h,
              P[i * 4 + 2] + d.z * h,
              Math.cos(a) + d.x * 0.7,
              R.range(0.15, 0.75),
              Math.sin(a) + d.z * 0.7,
              (crown ? 0.9 : 0.7) * R.range(0.8, 1.2),
              0.35,
              out,
            );
          }
        });
      }
      if (P[3] > 0.07 && l.storey < 3) fernsOn(l, 1);
    }
    // a hanging vine ends in a curl with a tuft of leaves, has a few on the way and a thinner one wound round it
    function hanging(l) {
      const P = l.pts,
        e = P.length - 4,
        r = P[e + 3],
        a = R() * TAU,
        c = Math.cos(a),
        s = Math.sin(a),
        pts = [...P],
        big = R.range(0.09, 0.14);
      for (let i = 1; i <= 7; i++) {
        const w = (i / 7) * 4.1,
          k = big * (1 - i * 0.06);
        pts.push(
          P[e] + c * k * (1 - Math.cos(w)),
          P[e + 1] - Math.sin(w) * k,
          P[e + 2] + s * k * (1 - Math.cos(w)),
          r * (1 - 0.09 * i),
        );
      }
      const tuft = (x, y, z, n, size) => {
        const a0 = R() * TAU;
        for (let i = 0; i < n; i++) {
          const b = a0 + (i / n) * TAU + R.range(-0.4, 0.4);
          leaf(x, y, z, Math.cos(b), R.range(-0.35, 0.45), Math.sin(b), size * R.range(0.8, 1.2), 0.3, [
            Math.cos(b),
            Math.sin(b),
          ]);
        }
      };
      tuft(P[e], P[e + 1], P[e + 2], 3, 0.3);
      for (let i = 3; i < P.length / 4 - 2; i += 2 + Math.floor(R() * 3))
        tuft(P[i * 4], P[i * 4 + 1], P[i * 4 + 2], 1 + Math.floor(R() * 2), 0.3);
      const b = [],
        n = Math.floor((P.length / 4 - 2) * 3),
        turn = R.sign() * R.range(0.5, 0.8);
      for (let i = 0; i <= n; i++) {
        const j = Math.floor(i / 3),
          u = i / 3 - j,
          k = j * 4,
          w = a + i * turn,
          q = mix(P[k + 3], P[k + 7], u);
        b.push(
          mix(P[k], P[k + 4], u) + Math.cos(w) * q * 1.15,
          mix(P[k + 1], P[k + 5], u),
          mix(P[k + 2], P[k + 6], u) + Math.sin(w) * q * 1.15,
          q * mix(0.6, 0.3, i / n),
        );
      }
      tube(B.nb, { ...l, pts: b }, { near: true, tree: t });
      return { ...l, pts };
    }
    // ferns sit on thick mossy wood: a rosette of fronds
    function fernsOn(l, many) {
      const P = l.pts,
        n = P.length / 4;
      for (let k = 0; k < many; k++) {
        if (many === 1 && R() < 0.35) continue;
        const i = 2 + Math.floor(R() * (n * (many > 1 ? 0.85 : 0.5) - 2)),
          r = P[i * 4 + 3];
        if (!(r > 0.045)) continue;
        const m = 6 + Math.floor(R() * 3),
          a0 = R() * TAU,
          y = P[i * 4 + 1] + r * 0.85,
          size = R.range(0.26, 0.42);
        for (let j = 0; j < m; j++) {
          const a = a0 + (j / m) * TAU + R() * 0.4,
            q = {
              x: Math.cos(a) * 0.3,
              z: Math.sin(a) * 0.3,
              flex: 0.01,
              hue: 0.75 + 0.25 * R(),
              deep: 0.15,
              sun: 0.5,
            };
          cardAt.set(P[i * 4], y, P[i * 4 + 2]);
          dir.set(Math.cos(a) * 0.8, 1.0, Math.sin(a) * 0.8);
          card(B.nl, FERN, cardAt, dir, size * R.range(0.8, 1.15), R.range(-0.2, 0.2), 2, q);
          if (j % 2 === 0) card(B.fl, FERN, cardAt, dir, size * 1.2, 0, 1, q);
        }
      }
    }
    if (t.kind === 'fallen' && c.limbs.includes(t.trunk))
      plateOf(t, R).forEach((l) => {
        tube(B.nb, l, { near: true, tree: t });
        tube(B.fb, l, { near: false, tree: t });
      });
    if (c.limbs.includes(t.trunk))
      for (const r of plan.roots)
        if (r.tree === t.id) {
          buttress(B.nb, r, t, groundAt, true);
          buttress(B.fb, r, t, groundAt, false);
        }
    c.geo = {
      nb: geometryOf(B.nb),
      fb: geometryOf(B.fb),
      nl: B.nl.n ? geometryOf(B.nl, true) : null,
      fl: B.fl.n ? geometryOf(B.fl, true) : null,
    };
    parts.push(c);
    yield;
  }
  // ---- the batches: the near wood in three and the near leaves in two, so that none is too big to be sent to the graphics card within a frame
  const group = new THREE.Group(),
    batch = { nb: [], fb: [], nl: [], fl: [] },
    tris = {},
    SPLIT = { nb: 3, fb: 1, nl: 2, fl: 1 };
  group.name = 'grove';
  for (const [k, material] of [
    ['nb', groveWood()],
    ['fb', groveWood()],
    ['nl', groveLeaf()],
    ['fl', groveLeaf()],
  ]) {
    const all = parts.filter((c) => c.geo[k]),
      total = all.reduce((a, c) => a + c.geo[k].index.count, 0),
      shares = Array.from({ length: SPLIT[k] }, () => []);
    tris[k] = total / 3;
    {
      let a = 0;
      for (const c of all) {
        shares[Math.min(SPLIT[k] - 1, Math.floor((a / total) * SPLIT[k]))].push(c);
        a += c.geo[k].index.count;
      }
    }
    for (const G of shares) {
      let v = 0,
        i = 0;
      for (const c of G) {
        v += c.geo[k].attributes.position.count;
        i += c.geo[k].index.count;
      }
      const b = new THREE.BatchedMesh(G.length, v, i, material),
        id4 = new THREE.Matrix4();
      b.name = 'grove ' + k;
      b.raycast = () => {};
      b.renderOrder = { nb: -9, fb: -8, nl: -6, fl: -5 }[k];
      batch[k].push(b); // before the forest (js/world/forest/index.js: -4 to -1): what they hide of it need not be drawn
      flagShadows(b, k[1] === 'b' ? 'both' : shade ? 'cast' : 'receive');
      if (shade && k[1] === 'l') b.customDepthMaterial = leafDepth(); // (what casts does not receive: cards would speckle themselves)
      for (const c of G) {
        const id = b.addInstance(b.addGeometry(c.geo[k]));
        b.setMatrixAt(id, id4);
        (c.in ||= {})[k] = [b, id];
        c.geo[k].dispose();
        delete c.geo[k];
        yield;
      }
      group.add(b);
      if (k[1] === 'l') group.add(firstOf(b));
      yield;
    }
  }
  const P = new THREE.Vector3();
  let seen = null;
  const update = (camera) => {
    const at = camera.position;
    if (seen && seen.distanceToSquared(at) < 0.25) return;
    (seen ||= new THREE.Vector3()).copy(at);
    for (const c of parts) {
      const d = c.box.clampPoint(at, P).distanceTo(at),
        near = d < NEAR + (c.near ? BAND : -BAND);
      if (near === c.near) continue;
      c.near = near;
      for (const k in c.in) c.in[k][0].setVisibleAt(c.in[k][1], k[0] === 'n' ? near : !near);
    }
  };
  // sends it to the graphics card one batch a frame, unseen (every chunk switched off), so that no single frame carries all of it
  const warm = async (scene, frame) => {
    const M = Object.values(batch).flat();
    for (const b of M) {
      for (let i = 0; i < b.instanceCount; i++) b.setVisibleAt(i, false);
      b.visible = false;
      b.frustumCulled = false;
    }
    scene.add(group);
    for (const b of M) {
      b.visible = true;
      await frame();
      b.visible = false;
    }
    group.removeFromParent();
    for (const b of M) {
      b.visible = true;
      b.frustumCulled = true;
    }
    seen = null;
    for (const c of parts) c.near = undefined;
  };
  const dispose = () => {
    group.removeFromParent();
    for (const b of Object.values(batch).flat()) b.dispose();
  };
  return { group, batches: batch, update, warm, dispose, tris, parts, joined };
}
export function buildGrove(plan, opt) {
  const g = growDrawing(plan, opt);
  let r;
  do r = g.next();
  while (!r.done);
  return r.value;
}
