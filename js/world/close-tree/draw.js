// Draws one close tree (build.js): drawCloseTree(R) → { group, focus(p, reach), push(i, p, r, strength), shake(v), update(camera, dt), set(options), stats, dispose() }
//
//   wood     the skin once for the whole tree (its corners live in a texture, skin.js); round him the same quads again as finer patches whose points sink into the
//            cracks of the bark; the coarse ones lie a little deeper there, so what is seen is always the patch
//   leaves   every leaf of the tree is a leaf, cut from its true outline, no cards: near ones with a bent blade and every lobe, from 1.8 m on simpler, and far ones
//            fewer and larger. Each shape has slid into the next simpler one before it is exchanged, and a leaf that is left out has shrunk to nothing: no pop.
//   light    sun and sky of the app's look; how much of both gets through the crown comes from a block of numbers (dress.js); round him a shadow map of its own
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { AIR } from '../../render/air.js';
import { PICTURES, FLOOR } from '../../render/look-materials.js';
import { pixels } from '../../render/textures.js';
import { SHAPES, FIT, FOOT } from './leaf-shapes.js';
import { NEAR_CELL } from './skin.js';
import { LEAF } from './dress.js';
import * as G from './glsl.js';

// layer: which bark of assets/bark/bark-a; kind: from what radius on it is old (begins, done), how wide its picture is; its colour, that of young wood; how much moss, lichen; how deep its cracks;
// cell: where its leaves are in the picture, share of the first of two, how far the second is; green; stalk; twigs: colour at the foot, at the end
const LOOKS = {
  oak: {
    layer: 0,
    kind: [0.016, 0.05, 0.46],
    tint: [0.72, 0.71, 0.68],
    young: [0.6, 0.585, 0.545],
    moss: [1, 1],
    deep: 0.008,
    crown: 1.16,
    cell: [0, 0, 1.1, 0],
    shape: 'oak',
    green: [1, 1, 1],
    stalk: 0.012,
    twig: [
      [0.17, 0.15, 0.12],
      [0.2, 0.145, 0.095],
    ],
  },
  beech: {
    layer: 2,
    kind: [9, 10, 0.5],
    tint: [1, 1, 1],
    young: [0.72, 0.79, 0.86],
    moss: [0.6, 0.5],
    deep: 0.002,
    crown: 1.2,
    cell: [0, 0.5, 1.1, 0],
    shape: 'beech',
    green: [1.05, 1.06, 0.95],
    stalk: 0.007,
    twig: [
      [0.22, 0.2, 0.17],
      [0.19, 0.14, 0.09],
    ],
  },
  tulip: {
    layer: 1,
    kind: [0.03, 0.085, 0.42],
    tint: [0.98, 0.97, 0.94],
    young: [0.86, 0.8, 0.7],
    moss: [0.7, 0.9],
    deep: 0.005,
    crown: 1.1,
    cell: [0.5, 0.5, 1.1, 0],
    shape: 'tulip',
    green: [1, 1, 0.95],
    stalk: 0.07,
    twig: [
      [0.22, 0.17, 0.12],
      [0.25, 0.14, 0.085],
    ],
  },
};
// what a quality tier (js/render/quality.js) can afford: openCloseTree({ ...tierOf('low') })
export const tierOf = (tier) =>
  ({
    low: { leaves: 0.34, shadow: 1024, relief: false, coarse: true },
    med: { leaves: 0.65, shadow: 1024, relief: true },
  })[tier] || { leaves: 1, shadow: 2048, relief: true };
const DETAIL = 1.15,
  HI = 1.8,
  MID = 7.0,
  TWIGS = 7.5; // metres: round him the bark has real cracks; from the lens leaves have every lobe; some of them; twigs are drawn
const url = (p) => new URL('../../../' + p, import.meta.url).href,
  V3 = (a) => new THREE.Vector3(...a),
  HUGE = () => new THREE.Sphere(new THREE.Vector3(), 1e6);

let shared = null;
async function pictures() {
  const tex = async (p, srgb, repeat) => {
    const d = await pixels(url(p)),
      t = new THREE.DataTexture(new Uint8Array(d.data.buffer), d.width, d.height, THREE.RGBAFormat);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    t.userData.shared = true;
    return t;
  };
  const [height, smooth, leaf] = await Promise.all([
    tex('assets/close-tree/bark-height.webp', false, true),
    tex('assets/close-tree/bark-smooth.webp', true, true),
    tex('assets/close-tree/leaf.webp', true, false),
  ]);
  return { height, smooth, leaf };
}

// ---------------------------------------------------------------- the shapes of a leaf
// Three of them from one outline; `next` = where each point lies on the next simpler shape. position.z = 1: a point of the stalk.
function leafShapes(S) {
  const P = S.p,
    n = P.length,
    tip = S.tip,
    top = P[tip][1],
    len = (a, b) => {
      let d = 0;
      for (let i = a; i !== b; i = (i + 1) % n) {
        const q = P[i],
          r = P[(i + 1) % n];
        d += Math.hypot(r[0] - q[0], r[1] - q[1]);
      }
      return d;
    };
  const sets = [P.map((_, i) => i), S.mid, S.lo],
    mids = [[0.16, 0.33, 0.5, 0.67, 0.84], [0.33, 0.67], [0.5]];
  const onto = (i, keep) => {
    if (keep.includes(i)) return P[i];
    let k = keep.length - 1;
    while (k > 0 && keep[k] > i) k--;
    const a = keep[k],
      b = keep[(k + 1) % keep.length],
      t = len(a, i) / (len(a, b) || 1);
    return [P[a][0] + (P[b][0] - P[a][0]) * t, P[a][1] + (P[b][1] - P[a][1]) * t];
  };
  return sets.map((set, l) => {
    const at = [],
      next = [],
      index = [],
      nx = sets[Math.min(2, l + 1)],
      mm = mids[Math.min(2, l + 1)],
      put = (p, q, s = 0) => {
        at.push(p[0], p[1], s);
        next.push(q[0], q[1]);
        return at.length / 3 - 1;
      };
    const edge = new Map(set.map((i) => [i, put(P[i], onto(i, nx))])),
      mid = mids[l].map((y) =>
        put([0, y * top], [0, mm.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a)) * top]),
      );
    for (const rightSide of [true, false]) {
      // the two halves meet in the middle vein
      const e = rightSide ? set.filter((i) => i <= tip) : [...set.filter((i) => i >= tip), 0],
        ids = [...e.map((i) => edge.get(i)), ...(rightSide ? [...mid].reverse() : mid)],
        pts = ids.map((i) => new THREE.Vector2(at[i * 3], at[i * 3 + 1]));
      for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) index.push(ids[t[0]], ids[t[1]], ids[t[2]]);
    }
    if (l < 2) {
      const a = put([-0.09, -1], [-0.09, -1], 1),
        b = put([0.09, -1], [0.09, -1], 1),
        c = put([-0.07, 0.35], [-0.07, 0.35], 1),
        d = put([0.07, 0.35], [0.07, 0.35], 1);
      index.push(a, b, c, b, d, c);
    }
    return { at: new Float32Array(at), next: new Float32Array(next), index: new Uint16Array(index) };
  });
}
const list = (n) => new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
const send = (attr, n) => {
  if (!n) return;
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, n * attr.itemSize);
  attr.needsUpdate = true;
};
// numbers → a texture `wide` texels wide
function table(data, wide = 2048) {
  const h = Math.ceil(data.length / 4 / wide);
  let d = data;
  if (data.length !== wide * h * 4) {
    d = new Float32Array(wide * h * 4);
    d.set(data);
  }
  const t = new THREE.DataTexture(d, wide, h, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}

export async function drawCloseTree(R, { leaves: amount = 1, shadow = 2048, groundY = 0, relief = true } = {}) {
  const pic = await (shared ??= pictures()),
    look = LOOKS[R.tree.kind],
    { skin, tree } = R,
    group = new THREE.Group(),
    dark = new THREE.Scene(),
    free = [],
    own = (o) => {
      free.push(o);
      return o;
    };
  group.name = 'close tree';
  group.matrixAutoUpdate = dark.matrixAutoUpdate = false;
  // ---------------------------------------------------------------- what all of it knows
  const eye = new THREE.Vector3(0, 1e4, 0),
    focus = new THREE.Vector3(0, -1e4, 0),
    S = tree.shade,
    n3 = R.noise.n,
    linear = {
      magFilter: THREE.LinearFilter,
      minFilter: THREE.LinearFilter,
      type: THREE.UnsignedByteType,
      needsUpdate: true,
    };
  const noise = own(new THREE.Data3DTexture(R.noise.data, n3, n3, n3));
  Object.assign(noise, linear, {
    format: THREE.RGBAFormat,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    wrapR: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter,
    generateMipmaps: true,
  });
  const sh = new Uint8Array(S.nx * S.ny * S.nz * 2);
  for (let j = 0; j < S.ny; j++)
    for (let k = 0; k < S.nz; k++)
      for (let i = 0; i < S.nx; i++) {
        const a = (j * S.nz + k) * S.nx + i,
          b = ((k * S.ny + j) * S.nx + i) * 2;
        sh[b] = S.sun[a] * 255;
        sh[b + 1] = S.sky[a] * 255;
      }
  const shade = own(new THREE.Data3DTexture(sh, S.nx, S.ny, S.nz));
  Object.assign(shade, linear, { format: THREE.RGFormat, unpackAlignment: 1 });
  const depth = own(new THREE.DepthTexture(shadow, shadow, THREE.UnsignedIntType));
  depth.compareFunction = THREE.LessEqualCompare;
  depth.magFilter = depth.minFilter = THREE.LinearFilter;
  const near = own(
      new THREE.WebGLRenderTarget(shadow, shadow, { depthTexture: depth, depthBuffer: true, generateMipmaps: false }),
    ),
    sunCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  sunCam.matrixAutoUpdate = false;
  sunCam.matrixWorldAutoUpdate = false;
  const U = {
    ...AIR,
    uEye: { value: eye },
    uFocus: { value: focus },
    uPush: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, -1e4, 0, 1)) },
    uPushBy: { value: new Float32Array(6) },
    uSee: { value: new THREE.Vector4() },
    uShake: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    uShakeT: { value: new THREE.Vector2(9, 9) },
    uSun: { value: new THREE.Vector3() },
    uShade: { value: shade },
    uShadeAt: { value: V3([S.x, S.y, S.z]) },
    uShadeSize: { value: V3([S.nx, S.ny, S.nz]).multiplyScalar(S.size) },
    uNoise: { value: noise },
    uNear: { value: depth },
    uNearMatrix: { value: new THREE.Matrix4() },
    uNearBox: { value: new THREE.Vector4(0, 0, 1, 0) },
    uOutside: { value: 0 },
  };
  const mat = (vert, frag, uniforms, o = {}) =>
      own(
        new THREE.ShaderMaterial({
          vertexShader: vert,
          fragmentShader: frag,
          uniforms: { ...U, ...uniforms },
          side: THREE.FrontSide,
          ...o,
        }),
      ),
    shut = { side: THREE.DoubleSide, colorWrite: false };
  const mesh = (g, m, name, scene = group, always = true) => {
    const o = new THREE.Mesh(g, m);
    o.name = 'close tree ' + name;
    o.matrixAutoUpdate = false;
    o.raycast = () => {};
    o.castShadow = o.receiveShadow = false;
    o.frustumCulled = !always;
    scene.add(o);
    return o;
  };
  // ---------------------------------------------------------------- wood
  const skinTable = own(table(skin.data));
  skinTable.onUpdate = () => {
    skinTable.source.data = { data: null, width: skinTable.image.width, height: skinTable.image.height };
    skinTable.onUpdate = null;
  }; // 55 MB that only the graphics card needs
  const W = {
    uSkin: { value: skinTable },
    uRelief: { value: new THREE.Vector2(relief ? DETAIL : 0.01, look.deep) },
    uHeight: { value: pic.height },
    uSmooth: { value: pic.smooth },
    uKind: { value: new THREE.Vector4(...look.kind, 0) },
    uBarkA: { value: PICTURES.barkA },
    uBarkN: { value: PICTURES.barkN },
    uFloorA: FLOOR.a,
    uTint: { value: V3(look.tint) },
    uYoung: { value: V3(look.young) },
    uMoss: { value: new THREE.Vector4(...look.moss, 0, 0) },
    uGround: { value: groundY },
  };
  const kindOf = {
      ...(relief ? {} : { PLAIN: '' }),
      LAYER: look.layer.toFixed(1),
      ['KIND_' + tree.kind.toUpperCase()]: '',
    },
    wood = mat(G.WOOD_VERT, G.WOOD_FRAG, W, { defines: kindOf }),
    woodDark = mat(G.WOOD_VERT, G.WOOD_SHADE, W, { defines: kindOf, ...shut }),
    Q = skin.quads,
    all = [];
  let thick = null; // in the near shadow map: all wood, or from farther off only what is thicker than 3 cm
  for (const g of skin.groups) {
    const I = new Uint32Array(g.count * 6);
    let w = 0;
    for (let q = g.start * 4; q < (g.start + g.count) * 4; q += 4) {
      const a = Q[q],
        b = Q[q + 1],
        c = Q[q + 2],
        d = Q[q + 3];
      I[w++] = a;
      I[w++] = b;
      I[w++] = c;
      if (d !== c) {
        I[w++] = b;
        I[w++] = d;
        I[w++] = c;
      }
    }
    const geo = own(new THREE.BufferGeometry());
    geo.setIndex(new THREE.BufferAttribute(I.subarray(0, w), 1));
    geo.boundingSphere = new THREE.Sphere(V3([g.x, g.y, g.z]), g.r);
    mesh(geo, wood, 'wood', group, false);
    all.push(mesh(geo, woodDark, 'wood', dark, false));
  }
  const PATCHES = [20, 10, 5].map((n, i) => {
    // grids of n x n points; the first for big quads
    const geo = own(new THREE.InstancedBufferGeometry()),
      I = [];
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const a = y * (n + 1) + x,
          b = a + 1,
          c = a + n + 1,
          d = c + 1;
        I.push(a, b, c, b, d, c);
      }
    geo.setIndex(I);
    const room = [1400, 2600, 5200][i],
      q = new THREE.InstancedBufferAttribute(new Uint32Array(room * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aQuad', q);
    geo.instanceCount = 0;
    geo.boundingSphere = HUGE();
    const m = mesh(
      geo,
      mat(
        G.WOOD_VERT,
        G.WOOD_FRAG,
        { ...W, uGrid: { value: n }, uLod: { value: [0.0032, 0.0035, 0.004][i] } },
        { defines: { ...kindOf, PATCH: '' } },
      ),
      'bark near by',
    );
    return { geo, q, room, n: 0, m };
  });
  const key = (x, y, z) => ((x + 8192) * 16384 + (y + 8192)) * 16384 + (z + 8192),
    cellsOf = new Map();
  for (let i = 0; i < skin.runs.length; i += 5) {
    const k = key(skin.runs[i], skin.runs[i + 1], skin.runs[i + 2]);
    let a = cellsOf.get(k);
    if (!a) cellsOf.set(k, (a = []));
    a.push(skin.runs[i + 3], skin.runs[i + 4]);
  }
  const lastFocus = new THREE.Vector3(1e9, 0, 0),
    lastEye = new THREE.Vector3(1e9, 0, 0);
  function pickPatches() {
    if (lastFocus.distanceToSquared(focus) < 0.0036 && lastEye.distanceToSquared(eye) < 0.0016) return;
    lastFocus.copy(focus);
    lastEye.copy(eye);
    for (let reach = DETAIL; !gather(reach); reach *= 0.82); // where wood is very thick together, not quite as far
    for (const P of PATCHES) {
      P.geo.instanceCount = P.n;
      P.m.visible = P.n > 0;
      send(P.q, P.n);
    }
  }
  function gather(reach) {
    // false: more than there is room for
    for (const P of PATCHES) P.n = 0;
    W.uRelief.value.x = relief ? reach : 0.01;
    const f = (v) => Math.floor(v / NEAR_CELL),
      { mid, face } = skin,
      R1 = reach + 0.06,
      r2 = R1 * R1;
    const deep = relief ? 1 - THREE.MathUtils.smoothstep(eye.distanceTo(focus), 1.8, 2.8) : 0;
    W.uRelief.value.y = look.deep * deep; // from farther off nobody sees it
    if (deep > 0)
      for (let x = f(focus.x - R1); x <= f(focus.x + R1); x++)
        for (let y = f(focus.y - R1); y <= f(focus.y + R1); y++)
          for (let z = f(focus.z - R1); z <= f(focus.z + R1); z++) {
            const a = cellsOf.get(key(x, y, z));
            if (a)
              for (let i = 0; i < a.length; i += 2)
                for (let q = a[i]; q < a[i] + a[i + 1]; q++) {
                  const o = q * 4,
                    mx = mid[o],
                    my = mid[o + 1],
                    mz = mid[o + 2],
                    dx = mx - focus.x,
                    dy = my - focus.y,
                    dz = mz - focus.z;
                  if (dx * dx + dy * dy + dz * dz > r2) continue;
                  const ex = eye.x - mx,
                    ey = eye.y - my,
                    ez = eye.z - mz,
                    s = mid[o + 3];
                  if (ex * face[o] + ey * face[o + 1] + ez * face[o + 2] < -127 * (0.35 * Math.hypot(ex, ey, ez) + s))
                    continue; // it looks away
                  const need = s / (0.002 + 0.0028 * Math.hypot(ex, ey, ez)),
                    P = PATCHES[need > 12 ? 0 : need > 5 ? 1 : 2],
                    A = P.q.array; // as fine as the eye can tell
                  if (P.n >= P.room) {
                    if (reach > 0.5) return false;
                    continue;
                  }
                  const w = P.n++ * 4;
                  A[w] = Q[o];
                  A[w + 1] = Q[o + 1];
                  A[w + 2] = Q[o + 2];
                  A[w + 3] = Q[o + 3];
                }
          }
    return true;
  }
  // ---------------------------------------------------------------- leaves
  const LF = tree.leaves,
    total = LF.n,
    shapes = leafShapes(SHAPES[look.shape]),
    far = new THREE.Vector4(6, 0.85, 0.22, 0),
    few = new THREE.Vector3(),
    howMany = () => {
      few.set(amount < 1 ? Math.max(amount, 0.62) : amount, amount, amount < 1 ? 0.45 : 0);
    };
  howMany(); // from 6 m on fewer, this fast, never less than this share; few: how many at all, close by and from 5 m on (fewer ones are larger)
  const leafU = {
    uLeaves: { value: own(table(LF.data)) },
    uLeaf: { value: pic.leaf },
    uCell: { value: new THREE.Vector4(...look.cell) },
    uGreen: { value: V3(look.green) },
    uFit: { value: new THREE.Vector2(FIT, FOOT) },
    uStalk: { value: look.stalk },
    uFar: { value: far },
    uFew: { value: few },
    uSwell: { value: 1 },
    uCrown: { value: look.crown },
  };
  const leafGeo = (s, room) => {
    const g = own(new THREE.InstancedBufferGeometry()),
      a = list(room);
    g.setAttribute('position', new THREE.BufferAttribute(s.at, 3));
    g.setAttribute('next', new THREE.BufferAttribute(s.next, 2));
    g.setIndex(new THREE.BufferAttribute(s.index, 1));
    g.setAttribute('aLeaf', a);
    g.instanceCount = 0;
    g.boundingSphere = HUGE();
    return { g, a, n: 0, room };
  };
  const MORPH = [
      [HI * 0.55, HI - 0.12],
      [MID * 0.6, MID - 0.25],
      [1e8, 1e9],
    ],
    both = { side: THREE.DoubleSide };
  const LEVELS = shapes.map((s, i) => {
    const L = leafGeo(s, Math.min(total, [6000, 40000, total][i]));
    L.m = mesh(
      L.g,
      mat(G.LEAF_VERT, G.LEAF_FRAG, { ...leafU, uMorph: { value: new THREE.Vector2(...MORPH[i]) } }, both),
      'leaves ' + i,
    );
    L.m.renderOrder = i;
    return L;
  });
  const inDark = leafGeo(shapes[1], 14000);
  mesh(
    inDark.g,
    mat(G.LEAF_VERT, G.WOOD_SHADE, { ...leafU, uMorph: { value: new THREE.Vector2(1.5, 2.5) } }, shut),
    'leaves',
    dark,
  );
  // ---------------------------------------------------------------- its shade on everything else: thick wood and a third of the leaves, larger, go into the app's own shadow map
  const unseen = own(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })),
    caster = (g, n, depthMat, name, count) => {
      const m = mesh(g, unseen, name);
      m.castShadow = true;
      m.customDepthMaterial = depthMat;
      m.onBeforeRender = () => count(0);
      m.onAfterRender = () => count(n);
      m.onBeforeShadow = () => count(n);
    };
  {
    const D = skin.data,
      I = [];
    for (let q = 0; q < Q.length; q += 4)
      if (D[Q[q] * 16 + 6] > 0.032) {
        I.push(Q[q], Q[q + 1], Q[q + 2]);
        if (Q[q + 3] !== Q[q + 2]) I.push(Q[q + 1], Q[q + 3], Q[q + 2]);
      }
    const g = own(new THREE.BufferGeometry());
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(I), 1));
    g.boundingSphere = HUGE();
    const g2 = own(new THREE.BufferGeometry());
    g2.setIndex(g.index);
    g2.boundingSphere = HUGE();
    thick = mesh(g2, woodDark, 'thick wood', dark);
    caster(
      g,
      Infinity,
      mat(G.WOOD_VERT, G.CAST, W, { defines: kindOf, side: THREE.DoubleSide }),
      'shade of the wood',
      (n) => g.setDrawRange(0, n),
    );
    const L = leafGeo(shapes[2], Math.ceil(total * 0.4));
    let n = 0;
    for (let i = 0; i < total && n < L.room; i++) if (LF.data[i * LEAF + 14] < 0.36 * amount) L.a.array[n++] = i;
    L.a.needsUpdate = true;
    caster(
      L.g,
      n,
      mat(
        G.LEAF_VERT,
        G.CAST,
        {
          ...leafU,
          uMorph: { value: new THREE.Vector2(1e8, 1e9) },
          uFar: { value: new THREE.Vector4(1e9, 0, 1, 0) },
          uFew: { value: new THREE.Vector3(0.36 * amount, 0.36 * amount, 0) },
          uSwell: { value: 1.6 * Math.min(1.5, Math.pow(amount, -0.4)) },
          uCrown: { value: 1 },
          uSee: { value: new THREE.Vector4() },
        },
        both,
      ),
      'shade of the leaves',
      (k) => {
        L.g.instanceCount = k;
      },
    );
  }
  skin.data = null;
  // ---------------------------------------------------------------- twigs, acorns
  const ringsToTube = (sides, rings) => {
    const at = [],
      uv = [],
      ix = [];
    rings.forEach(([y, r], j) => {
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * 6.2832;
        at.push(Math.cos(a), y, Math.sin(a));
        uv.push(r, 0);
        if (j) {
          const p = (j - 1) * sides + k,
            q = (j - 1) * sides + ((k + 1) % sides),
            c = j * sides + k,
            d = j * sides + ((k + 1) % sides);
          ix.push(p, c, q, q, c, d);
        }
      }
    });
    const g = own(new THREE.InstancedBufferGeometry()),
      a = list(tree.twigs.n);
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    g.setAttribute('aLeaf', a);
    g.instanceCount = 0;
    g.boundingSphere = HUGE();
    return { g, a, n: 0 };
  };
  const tw = ringsToTube(5, [
      [0, 1.5],
      [0.06, 1.05],
      [0.3, 1],
      [0.55, 1],
      [0.8, 1],
      [0.97, 1.05],
      [1.0, 1.45],
      [1.35, 1.75],
      [1.8, 1.1],
      [2.1, 0.05],
    ]),
    tw2 = ringsToTube(3, [
      [0, 1.3],
      [0.5, 1.1],
      [1, 1.2],
      [1.7, 0.4],
    ]),
    twigU = {
      uTwigs: { value: own(table(tree.twigs.data, 2046)) },
      uFade: { value: TWIGS - 0.5 },
      uTwigA: { value: V3(look.twig[0]) },
      uTwigB: { value: V3(look.twig[1]) },
    };
  const twigLit = mat(G.TWIG_VERT, G.TWIG_FRAG, twigU, both),
    twigDark = mat(G.TWIG_VERT, G.WOOD_SHADE, twigU, shut);
  for (const t of [tw, tw2]) {
    t.m = mesh(t.g, twigLit, 'twigs');
    mesh(t.g, twigDark, 'twigs', dark);
  }
  if (tree.fruit.n) {
    const line = [
        [0.0007, -12],
        [0.0009, 4],
        [0.005, 5],
        [0.0078, 8],
        [0.0085, 12],
        [0.0082, 15.5],
        [0.007, 15.2],
        [0.0071, 19],
        [0.0064, 25],
        [0.004, 30],
        [0.001, 32],
        [0.0008, 34],
        [0.00001, 34.5],
      ].map(([x, y]) => new THREE.Vector2(x, y / 1000)),
      l = own(new THREE.LatheGeometry(line, 14)),
      g = own(new THREE.InstancedBufferGeometry()),
      n = tree.fruit.n,
      a = new Float32Array(n * 4),
      b = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      a.set(tree.fruit.data.subarray(i * 8, i * 8 + 4), i * 4);
      b.set(tree.fruit.data.subarray(i * 8 + 4, i * 8 + 8), i * 4);
    }
    g.setAttribute('position', l.attributes.position);
    g.setAttribute('normal', l.attributes.normal);
    g.setIndex(l.index);
    g.setAttribute('aNut', new THREE.InstancedBufferAttribute(a, 4));
    g.setAttribute('aNut2', new THREE.InstancedBufferAttribute(b, 4));
    g.instanceCount = n;
    mesh(g, mat(G.NUT_VERT, G.NUT_FRAG, {}, both), 'acorns');
    mesh(g, mat(G.NUT_VERT, G.WOOD_SHADE, {}, shut), 'acorns', dark);
  }
  // ---------------------------------------------------------------- which leaves and twigs this camera gets, the nearest first
  const frustum = new THREE.Frustum(),
    pv = new THREE.Matrix4(),
    lastPv = new THREE.Matrix4(),
    ball = new THREE.Sphere(),
    order = [];
  function pickLeaves(camera) {
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    let same = true;
    for (let i = 0; i < 16 && same; i++) if (Math.abs(pv.elements[i] - lastPv.elements[i]) > 0.004) same = false;
    if (same) return;
    lastPv.copy(pv);
    frustum.setFromProjectionMatrix(pv);
    order.length = 0;
    for (const L of LEVELS) L.n = 0;
    const D = LF.data;
    for (const c of R.leafCells) {
      ball.center.set(c.x, c.y, c.z);
      ball.radius = c.r;
      if (!frustum.intersectsSphere(ball)) continue;
      c.d = ball.center.distanceTo(eye);
      order.push(c);
    }
    order.sort((a, b) => a.d - b.d);
    for (const c of order) {
      const most =
          Math.min(1, Math.max(far.z, Math.pow(far.x / Math.max(far.x, c.d - c.r), far.y))) *
          (few.x + (few.y - few.x) * THREE.MathUtils.smoothstep(c.d - c.r, 2, 5)) *
          1.1,
        sure = c.d - c.r > MID;
      for (let i = c.start; i < c.start + c.count; i++) {
        const o = i * LEAF;
        if (D[o + 14] > most) break;
        let l = 2;
        if (!sure) {
          const x = D[o] - eye.x,
            y = D[o + 1] - eye.y,
            z = D[o + 2] - eye.z,
            d = x * x + y * y + z * z;
          l = d < HI * HI ? 0 : d < MID * MID ? 1 : 2;
        }
        while (l < 2 && LEVELS[l].n >= LEVELS[l].room) l++;
        const L = LEVELS[l];
        if (L.n < L.room) L.a.array[L.n++] = i;
      }
    }
    for (const L of LEVELS) {
      L.g.instanceCount = L.n;
      L.m.visible = L.n > 0;
      send(L.a, L.n);
    }
    tw.n = tw2.n = 0;
    for (const c of R.twigCells) {
      ball.center.set(c.x, c.y, c.z);
      ball.radius = c.r;
      const d = ball.center.distanceTo(eye) - c.r;
      if (d > TWIGS * Math.min(3.5, Math.max(1, c.thick / 0.0022)) || !frustum.intersectsSphere(ball)) continue;
      const t = d < 1.2 ? tw : tw2;
      for (let i = c.start; i < c.start + c.count; i++) t.a.array[t.n++] = i;
    }
    for (const t of [tw, tw2]) {
      t.g.instanceCount = t.n;
      t.m.visible = t.n > 0;
      send(t.a, t.n);
    }
  }
  // ---------------------------------------------------------------- the shadows round him: a box along the sun's rays, that moves in whole pixels of its map
  const right = new THREE.Vector3(),
    upv = new THREE.Vector3(),
    c = new THREE.Vector3();
  let half = 0;
  function shadows() {
    const r = ctx.renderer,
      L = AIR.uNsSunDir.value,
      want = THREE.MathUtils.clamp(eye.distanceTo(focus) * 1.25, 1.5, 11),
      h = 1.5 * 1.35 ** Math.ceil(Math.log(want / 1.5) / Math.log(1.35) - 1e-6),
      tall = Math.max(2.2, h * 1.2),
      low = h * 1.3,
      texel = (2 * h) / shadow;
    right.set(L.z, 0, -L.x).normalize();
    upv.crossVectors(L, right);
    if (h !== half) {
      half = h;
      Object.assign(sunCam, { left: -h, right: h, top: h, bottom: -h, near: 0, far: tall + low });
      sunCam.updateProjectionMatrix();
    }
    c.set(0, 0, 0)
      .addScaledVector(right, Math.round(focus.dot(right) / texel) * texel)
      .addScaledVector(upv, Math.round(focus.dot(upv) / texel) * texel)
      .addScaledVector(L, focus.dot(L) + tall);
    sunCam.matrix.makeBasis(right, upv, L).setPosition(c);
    sunCam.matrixWorld.copy(sunCam.matrix);
    sunCam.matrixWorldInverse.copy(sunCam.matrixWorld).invert();
    U.uNearMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(sunCam.projectionMatrix)
      .multiply(sunCam.matrixWorldInverse);
    U.uNearBox.value.set(
      Math.max(0.0025, texel * 1.3),
      Math.max(0.0016, texel * 1.1) / (2 * h),
      tall * 0.9,
      0.0012 / (tall + low),
    );
    let n = 0;
    const D = LF.data,
      A = inDark.a.array,
      part = h > 5 ? amount * 0.45 : few.x;
    for (const q of R.leafCells) {
      const x = q.x - focus.x,
        y = q.y - focus.y,
        z = q.z - focus.z,
        e = x * L.x + y * L.y + z * L.z;
      if (
        Math.abs(x * right.x + z * right.z) > h + q.r ||
        Math.abs(x * upv.x + y * upv.y + z * upv.z) > h + q.r ||
        e < -low - q.r ||
        e > tall + q.r
      )
        continue;
      for (let i = q.start; i < q.start + q.count && n < inDark.room; i++) {
        if (D[i * LEAF + 14] > part) break;
        A[n++] = i;
      }
    }
    thick.visible = h > 5;
    for (const m of all) m.visible = h <= 5;
    inDark.n = n;
    inDark.g.instanceCount = n;
    send(inDark.a, n);
    const was = r.getRenderTarget(),
      auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(near);
    r.clear(true, true, false);
    r.render(dark, sunCam);
    r.setRenderTarget(was);
    r.shadowMap.autoUpdate = auto;
  }
  const pushers = Array.from({ length: 6 }, () => ({ t: 9, s: 0, on: false })),
    options = { shadow: true };
  const out = {
    group,
    uniforms: { ...U, ...W, ...leafU },
    stats: {},
    options,
    // where he is; reach: how wide the way from the lens to him is kept free of leaves (0: not)
    focus(p, reach = 0.1) {
      focus.set(p.x, p.y, p.z);
      U.uSee.value.w = reach;
    },
    // something at p pushes the leaves within r aside (i: 0..5, strength 0..1); strength 0 lets go and they swing back
    push(i, p, r = 0.14, strength = 1) {
      const P = pushers[i];
      if (strength > 0) {
        U.uPush.value[i].set(p.x, p.y, p.z, r);
        P.s = strength;
        P.t = 0;
        P.on = true;
      } else P.on = false;
    },
    shake(v = 1) {
      const t = U.uShakeT.value,
        i = t.x >= t.y ? 0 : 1;
      U.uShake.value[i].set(focus.x, focus.y, focus.z, Math.min(v, 1.5));
      t.setComponent(i, 0);
    }, // the older of two goes
    set(o) {
      if (o.amount !== undefined) {
        amount = o.amount;
        howMany();
        lastPv.elements[0] = 1e9;
      }
      Object.assign(options, o);
    },
    update(camera, dt = 1 / 60) {
      camera.updateMatrixWorld();
      eye.setFromMatrixPosition(camera.matrixWorld);
      if (focus.y < -9e3) {
        camera.getWorldDirection(c);
        out.focus(c.multiplyScalar(1.2).add(eye), 0);
      }
      const s = ctx.sun;
      if (s) U.uSun.value.set(s.color.r, s.color.g, s.color.b).multiplyScalar(s.intensity);
      pushers.forEach((P, i) => {
        if (!P.on) P.t += dt;
        U.uPushBy.value[i] = P.on ? P.s : P.t > 1.6 ? 0 : P.s * Math.exp(-P.t * 3.2) * Math.cos(P.t * 13);
      });
      for (let i = 0; i < 2; i++) {
        const t = U.uShakeT.value.getComponent(i) + dt;
        U.uShakeT.value.setComponent(i, t);
        if (t > 4) U.uShake.value[i].w = 0;
      }
      pickPatches();
      pickLeaves(camera);
      if (options.shadow && ctx.renderer) shadows();
      out.stats = {
        leaves: LEVELS.map((L) => L.n),
        twigs: tw.n + tw2.n,
        patches: PATCHES.map((P) => P.n),
        dark: inDark.n,
        half,
      };
    },
    dispose() {
      group.removeFromParent();
      for (const o of free) o.dispose?.();
    },
  };
  return out;
}
