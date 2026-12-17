// What lies and grows on the ground around the camera in the default look: dead leaves, grass, low plants, ferns, twigs
// and stones, and over the whole site the odd fallen log, stump and boulder. It stands in for js/foliage.js (which is
// ?classic=1) and answers to the same calls: group, setSite(site), setVisible(on), update(focus, camera, dt).
//
// Every place is worked out from its own square on the ground, so a thing is always in the same spot. Each kind is one
// instanced mesh that is filled again when the camera has moved a few metres. In between the shader does the rest: the
// farther a thing is, the fewer of its kind stand there, and each shrinks into the ground on its own, so nothing pops.
//
// site.props = the logs, stumps and boulders as obstacles in the scene format ({ id, kind, at, params }), the same
// shapes js/parkour.js colliderOf() understands, so that Move mode can treat them like placed ones.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ctx } from '../ctx.js';
import { AIR } from '../render/air.js';
import { addShaderHook, injectAfter } from '../render/hooks.js';
import { FLOOR, THROUGH, WIND_GLSL, uniforms } from '../render/look-materials.js';
import { defineMaterial, newMat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { cutoutTexture } from '../render/textures.js';
import { GROUND_TONE } from './ground-look.js';
import { hash, placeProps } from './floor-props.js';
import { KINDS_MORE, PLANTS, PROFILES, ROCKS, profileOf, shapesOf } from './plants/kinds.js';
import { loadShapes } from './plants/shapes.js';
import { registerFlag } from '../ui/flags.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const noise = (x, z) =>
  0.5 + 0.25 * (Math.sin(x * 0.31 + 1.7 * Math.sin(z * 0.23)) + Math.sin(z * 0.37 + 1.3 * Math.sin(x * 0.19 + 2))); // slow patches, 0..1

// ---------------------------------------------------------------- shapes made here: cards drawn with cover.webp (one cell per instance), and grass, flowers and ferns as real blades without a picture
class Cards {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.i = [];
  }
  // rows of points, each [left, right]; v runs from the stem (1) to the tip (0)
  strip(rows, normal) {
    const b = this.p.length / 3;
    rows.forEach(([a, c], r) => {
      for (const [q, u] of [
        [a, 0.02],
        [c, 0.98],
      ]) {
        this.p.push(q.x, q.y, q.z);
        this.n.push(normal.x, normal.y, normal.z);
        this.uv.push(u, 0.985 - (0.97 * r) / (rows.length - 1));
      }
    });
    for (let r = 0; r < rows.length - 1; r++) {
      const a = b + r * 2;
      this.i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  done() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.i);
    return g;
  }
}
// grass: n real blades that arch out of a spot as wide as the tuft is tall, 1 high, no picture. side = which way a blade is wide,
// so that the shader can keep a far one as wide as a pixel; uv.y = how far up the blade
function blades(n, seed, width, spread) {
  const p = [],
    nor = [],
    side = [],
    uv = [],
    ix = [];
  for (let k = 0; k < n; k++) {
    const r = (i) => hash(k, seed, i),
      a = r(1) * 6.283,
      d = Math.sqrt(r(2)) * spread,
      h = 0.55 + 0.45 * r(3),
      f = r(4) * 6.283,
      out = 0.1 + 0.42 * r(5) * r(5),
      q = V(Math.cos(a) * d, 0, Math.sin(a) * d),
      s = V(Math.cos(f), 0, Math.sin(f)),
      o = V(-s.z, 0, s.x),
      N = V(o.x * 0.35, 1, o.z * 0.35).normalize(),
      base = p.length / 3;
    for (const [t, w] of [
      [0, 1],
      [0.5, 0.8],
      [1, 0],
    ])
      for (const e of w ? [-1, 1] : [0]) {
        const c = q
          .clone()
          .addScaledVector(o, out * t * t)
          .setY(h * (t - 0.12 * t * t * out));
        p.push(c.x + (s.x * e * w * width) / 2, c.y, c.z + (s.z * e * w * width) / 2);
        nor.push(N.x, N.y, N.z);
        side.push(s.x * e * w, 0, s.z * e * w);
        uv.push(r(6), t * h);
      }
    ix.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('side', new THREE.Float32BufferAttribute(side, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  return g;
}
// a few clover and buttercup heads on thin stalks: the blades' shader paints uv.x = 2 white, 3 yellow
function flowers(n, seed) {
  const g = blades(n, seed, 0.05, 1.5),
    P = Array.from(g.attributes.position.array),
    N = Array.from(g.attributes.normal.array),
    S = Array.from(g.attributes.side.array),
    U = Array.from(g.attributes.uv.array),
    I = Array.from(g.index.array),
    kind = seed % 2 ? 2 : 3;
  for (let k = 0; k < n; k++) {
    const t = (k * 5 + 4) * 3,
      b = P.length / 3,
      r = kind === 2 ? 0.085 : 0.11;
    P.push(P[t], P[t + 1] + 0.05, P[t + 2]);
    N.push(0, 1, 0);
    S.push(0, 0, 0);
    U.push(kind, 1);
    for (let i = 0; i < 5; i++) {
      const a = i * 1.2566;
      P.push(P[t] + Math.cos(a) * r, P[t + 1] + (kind === 2 ? -0.06 : 0.06), P[t + 2] + Math.sin(a) * r);
      N.push(Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4);
      S.push(Math.cos(a), 0, Math.sin(a));
      U.push(kind, 0.85);
      I.push(b, b + 1 + i, b + 1 + ((i + 1) % 5));
    }
  }
  const o = new THREE.BufferGeometry();
  for (const [k, a, w] of [
    ['position', P, 3],
    ['normal', N, 3],
    ['side', S, 3],
    ['uv', U, 2],
  ])
    o.setAttribute(k, new THREE.Float32BufferAttribute(a, w));
  o.setIndex(I);
  return o;
}
// a wood fern, 1 wide: fronds that rise out of one point and arch over, each with two rows of leaflets that get shorter to the tip
function fern(fronds, seed) {
  const p = [],
    nor = [],
    uv = [],
    ix = [],
    tri = (pts, n, v) => {
      const b = p.length / 3;
      for (const q of pts) {
        p.push(q.x, q.y, q.z);
        nor.push(n.x, n.y, n.z);
      }
      uv.push(...v);
      return b;
    };
  for (let f = 0; f < fronds; f++) {
    const r = (i) => hash(f, seed, i),
      a = (f * 6.283) / fronds + r(1) * 0.7,
      d = V(Math.cos(a), 0, Math.sin(a)),
      s = V(-d.z, 0, d.x),
      L = 0.42 + 0.2 * r(2),
      rise = 0.75 + 0.5 * r(3),
      at = (t) =>
        d
          .clone()
          .multiplyScalar(L * (0.1 * t + 1.02 * t * t * 0.9))
          .setY(L * rise * (1.5 * t - 0.95 * t * t)),
      M = 19,
      shade = r(4);
    for (let k = 0; k < M; k++) {
      const t = 0.16 + (0.82 * k) / (M - 1),
        o = at(t),
        along = at(t + 0.03)
          .sub(o)
          .normalize(),
        up = V().crossVectors(s, along).normalize(),
        w = L * 0.4 * Math.sin(Math.PI * Math.min(1, 0.22 + 0.8 * t)) ** 0.8 * (1 - 0.35 * t),
        h = ((L * 0.82) / M) * 0.5;
      if (up.y < 0) up.negate();
      for (const e of [-1, 1]) {
        const out = s
            .clone()
            .multiplyScalar(e)
            .addScaledVector(along, 0.38)
            .addScaledVector(up, -0.12 - 0.2 * hash(k, f, e + 20))
            .normalize(),
          m = o.clone().addScaledVector(out, w * 0.3),
          b = tri(
            [
              o,
              m.clone().addScaledVector(along, h),
              m.clone().addScaledVector(along, -h),
              o
                .clone()
                .addScaledVector(out, w)
                .addScaledVector(up, -w * 0.12),
            ],
            up.clone().addScaledVector(out, 0.35).normalize(),
            [shade, 0.55, shade, 0.85, shade, 0.75, shade, 1],
          );
        ix.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    for (let k = 0; k < 4; k++) {
      const o = at(k / 4),
        q = at((k + 1) / 4),
        w = s.clone().multiplyScalar(0.006 * (1.2 - k / 4)),
        b = tri([o.clone().sub(w), o.clone().add(w), q.clone().sub(w), q.clone().add(w)], V(0, 1, 0), [
          shade,
          0.2,
          shade,
          0.2,
          shade,
          0.4,
          shade,
          0.4,
        ]);
      ix.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  return g;
}
function leaf() {
  // one dead leaf, curled, lying almost flat; unit size
  const c = new Cards(),
    w = 0.5,
    z = (t) => t - 0.5;
  c.strip(
    [0, 0.5, 1].map((t) => {
      const y = 0.02 + 0.26 * (2 * t - 1) ** 2;
      return [V(-w, y + 0.1, z(t)), V(w, y + 0.05, z(t))];
    }),
    V(0, 1, 0),
  );
  return c.done();
}
function herb(n, stalks, seed) {
  // a low woodland plant, 1 high: a few thin stalks with small leaves in steps up them, the top ones smallest
  const c = new Cards();
  for (let k = 0; k < n; k++) {
    const r = (i) => hash(k, seed, i),
      j = k % stalks,
      t = 0.3 + (0.7 * Math.floor(k / stalks)) / Math.max(1, Math.ceil(n / stalks) - 1),
      b = j * 2.4 + seed,
      lean = 0.12 + 0.42 * hash(j, seed, 9),
      tall = 0.62 + 0.38 * hash(j, seed, 8),
      at = V(Math.cos(b) * lean * t, tall * t, Math.sin(b) * lean * t);
    const a = k * 2.39996 + r(1),
      d = V(Math.cos(a), 0.1 + 0.35 * r(2) + 0.25 * t, Math.sin(a)).normalize(),
      side = V(-Math.sin(a), (r(3) - 0.5) * 0.5, Math.cos(a)).normalize(),
      L = (0.42 - 0.17 * t) * (0.8 + 0.4 * r(4)),
      q = (u, w) => {
        const p = at.clone().addScaledVector(d, L * u);
        p.y -= L * 0.55 * u * u;
        return [p.clone().addScaledVector(side, -w * L), p.addScaledVector(side, w * L)];
      };
    c.strip([q(0, 0.42), q(0.5, 0.44), q(1, 0.4)], V(d.x * 0.5, 1, d.z * 0.5).normalize());
    if (t < 0.5) {
      const f = V(Math.cos(b) * lean * 0.9, tall * 0.9, Math.sin(b) * lean * 0.9),
        w = V(-Math.sin(b), 0, Math.cos(b)).multiplyScalar(0.012);
      c.strip(
        [
          [w.clone().negate(), w.clone()],
          [f.clone().sub(w), f.clone().add(w)],
        ],
        V(0, 1, 0),
      );
      for (let i = 0; i < 4; i++) {
        c.uv[c.uv.length - 8 + i * 2] = 0.5;
        c.uv[c.uv.length - 7 + i * 2] = 0.9;
      }
    }
  }
  return c.done();
}
function seedling() {
  // a young tree: three leafy twigs, upright and out
  const c = new Cards();
  for (let k = 0; k < 3; k++) {
    const a = k * 2.1 + 0.4,
      d = V(Math.cos(a), 0, Math.sin(a)),
      s = V(-d.z, 0, d.x).multiplyScalar(0.42),
      at = (t) =>
        d
          .clone()
          .multiplyScalar(0.05 + 0.42 * t * t)
          .setY(0.95 * t);
    c.strip(
      [0, 0.5, 1].map((t) => [at(t).sub(s), at(t).add(s)]),
      d.clone().multiplyScalar(0.5).setY(1).normalize(),
    );
  }
  return c.done();
}

// ---------------------------------------------------------------- materials
// Instances carry `aMore` = (cell of the picture: column, row; its own random number; bend in the wind, metres)
const uFocus = { value: new THREE.Vector3() };
export const uBare = { value: new THREE.Vector3(1e6, 1e6, 0) }; // a round place where nothing grows: x, z, radius (the board of a breakdancer, js/move/break-mode.js)
// band: a kind drawn in two levels of detail hands over at this many metres from the focus: > 0 the fine level (gone
// beyond it), < 0 the coarse one (gone within it), over 2 m, each shrinking as the other grows
const FADE = (reach, band = 0) => `
  attribute vec4 aMore; uniform vec3 uFocus; uniform vec3 uBare;
  float nsStand( vec3 at ) { float d = distance( at.xz, uFocus.xz ) / ${reach.toFixed(1)}; return smoothstep( 0.0, 0.16, 1.0 - d * ( 0.35 + 0.65 * d ) - aMore.z * 0.84 ) * smoothstep( 0.0, 0.3, distance( at.xz, uBare.xy ) - uBare.z )${
    band
      ? ` * ${band > 0 ? '( 1.0 - ' : '( '}smoothstep( ${(Math.abs(band) - 1).toFixed(1)}, ${(Math.abs(band) + 1).toFixed(1)}, d * ${reach.toFixed(1)} ) )`
      : ''
  }; }`;
const PLACE = (
  wind,
) => `{ vec3 at = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz; transformed *= nsStand( at );
  ${wind ? 'float h = max( transformed.y, 0.0 ); float tall = length( instanceMatrix[ 1 ].xyz ); vec3 push = nsWindAt( at, aMore.w * h * h * tall ) * 1.6; transformed += push * mat3( instanceMatrix ) / max( dot( instanceMatrix[ 0 ].xyz, instanceMatrix[ 0 ].xyz ), 1e-6 );' : ''} }`;
function standing(
  m,
  id,
  reach,
  { wind = false, cells = false, through = 0, glow = 0, flatNormal = false, band = 0 } = {},
) {
  return addShaderHook(m, `ns-floor-${id}-${reach}`, (sh) => {
    uniforms(sh, { uBare, uFocus });
    injectAfter(
      sh,
      'vertex',
      'common',
      FADE(reach, band) + (wind ? WIND_GLSL : '') + (cells ? '\nvarying float vTip;' : ''),
    );
    injectAfter(sh, 'vertex', 'begin_vertex', PLACE(wind) + (cells ? ' vTip = 1.0 - uv.y;' : ''));
    if (cells) {
      injectAfter(sh, 'vertex', 'uv_vertex', 'vMapUv = ( aMore.xy + uv ) / 4.0;');
      injectAfter(sh, 'fragment', 'common', `varying float vTip;\n#define NS_THROUGH ${through.toFixed(2)}`);
    }
    if (glow) {
      injectAfter(sh, 'fragment', 'common', `#define NS_THROUGH ${glow.toFixed(2)}`);
      injectAfter(sh, 'fragment', 'lights_fragment_end', THROUGH);
    }
    if (flatNormal)
      injectAfter(
        sh,
        'fragment',
        'normal_fragment_begin',
        'normal = normalize( vNormal ); nonPerturbedNormal = normal;',
      );
    if (through) {
      injectAfter(sh, 'fragment', 'lights_fragment_end', THROUGH);
      injectAfter(
        sh,
        'fragment',
        'map_fragment',
        'diffuseColor.rgb *= mix( 0.62, 1.08, smoothstep( 0.0, 0.6, vTip ) );',
      );
    }
    injectAfter(
      sh,
      'fragment',
      'lights_physical_fragment',
      'material.specularColor *= 0.5; material.specularColorBlended = material.specularColor; material.specularF90 = 0.25;',
    );
  });
}
// blades of grass take their colour from the ground they stand on (the same sums as js/world/ground-look.js), dark at the root
function grassy(m, id, reach, maps) {
  return addShaderHook(m, `ns-floor-${id}-${reach}`, (sh) => {
    uniforms(sh, { uBare, uFocus, uFloorA: FLOOR.a, uTint: maps.tint, uRect: maps.rect });
    injectAfter(
      sh,
      'vertex',
      'common',
      FADE(reach) +
        WIND_GLSL +
        GROUND_TONE +
        'precision highp sampler2DArray; attribute vec3 side; uniform sampler2DArray uFloorA; uniform sampler2D uTint; uniform vec4 uRect; varying vec3 vGrass; varying vec2 vBlade;',
    );
    injectAfter(
      sh,
      'vertex',
      'begin_vertex',
      PLACE(true) +
        `{ vec4 w = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ); float px = distance( w.xyz, cameraPosition ) * 0.00085; transformed += side * max( 0.0, px - 0.005 ) / length( instanceMatrix[ 0 ].xyz ) * nsStand( w.xyz );
      vec2 p = w.xz; vec4 t = textureLod( uTint, ( p - uRect.xy ) * uRect.zw, 0.0 ); vGrass = textureLod( uFloorA, vec3( p * 0.55, 5.0 ), 5.5 ).rgb * gMeadow( p ) * gTone( p, gWide( p ), t.rgb, 0.45 ); vBlade = uv; }`,
    );
    injectAfter(sh, 'fragment', 'common', 'varying vec3 vGrass; varying vec2 vBlade;\n#define NS_THROUGH 0.45');
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `diffuseColor.rgb = vGrass * mix( vec3( 0.66, 0.68, 0.64 ), vec3( 1.42, 1.32, 1.12 ), smoothstep( 0.0, 0.85, vBlade.y ) ) * ( 0.80 + 0.40 * vBlade.x ); diffuseColor.rgb = mix( diffuseColor.rgb, dot( diffuseColor.rgb, vec3( 0.333 ) ) * vec3( 1.45, 1.15, 0.55 ), 0.6 * smoothstep( 0.80, 0.95, vBlade.x ) );   // a few dry ones
      if ( vBlade.x > 1.5 ) diffuseColor.rgb = vBlade.x > 2.5 ? vec3( 0.70, 0.46, 0.02 ) : vec3( 0.42, 0.41, 0.35 );`,
    );
    injectAfter(sh, 'fragment', 'normal_fragment_begin', 'normal = normalize( vNormal ); nonPerturbedNormal = normal;');
    injectAfter(
      sh,
      'fragment',
      'lights_physical_fragment',
      'material.specularColor *= 0.5; material.specularColorBlended = material.specularColor; material.specularF90 = 0.2;',
    );
    injectAfter(
      sh,
      'fragment',
      'lights_fragment_end',
      THROUGH + ' reflectedLight.indirectDiffuse *= mix( 0.68, 1.0, smoothstep( 0.0, 0.6, vBlade.y ) );',
    );
  });
}
// a fern: fresh green, paler at the tips, yellower where its frond is old
const ferny = (m, reach) =>
  addShaderHook(standing(m, 'fern', reach, { wind: true, glow: 0.6, flatNormal: true }), 'ns-fern', (sh) => {
    injectAfter(sh, 'vertex', 'common', 'varying vec2 vFrond;');
    injectAfter(sh, 'vertex', 'begin_vertex', 'vFrond = uv;');
    injectAfter(sh, 'fragment', 'common', 'varying vec2 vFrond;');
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      'diffuseColor.rgb = mix( vec3( 0.058, 0.098, 0.022 ), vec3( 0.125, 0.160, 0.038 ), vFrond.x * 0.7 + 0.3 * vFrond.y ) * mix( 0.55, 1.15, vFrond.y );',
    );
  });
// the photographed stones are nearly black; here they get the tone of the stone of this valley, with their own pattern in it
const stoneTone = (m, mean, tone, moss = 0.5) =>
  addShaderHook(m, `ns-stone-${tone.join('-')}-${moss}`, (sh) => {
    injectAfter(sh, 'fragment', 'common', GROUND_TONE);
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `{ vec3 mean = vec3( ${mean.join(', ')} ); float l = dot( diffuseColor.rgb, vec3( 0.333 ) ) / dot( mean, vec3( 0.333 ) ); diffuseColor.rgb = vec3( ${tone.join(', ')} ) * mix( vec3( pow( l, 0.8 ) ), diffuseColor.rgb / mean, 0.30 );
  // moss and dust on what looks up, the more the darker the place
  vec3 w = cameraPosition - vViewPosition * mat3( viewMatrix ); float up = normalize( vNormal * mat3( viewMatrix ) ).y, g = gV( w.xz * 3.0 ) * 0.6 + gV( w.xz * 11.0 ) * 0.4; diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.062, 0.078, 0.026 ) * ( 0.7 + 0.6 * l ), ${moss.toFixed(2)} * smoothstep( 0.35, 0.75, up * 0.6 + g * 0.6 ) ); }`,
    );
  });
// the dark where a thing touches the ground: a soft flat patch under it, no light in it and no haze on it
function contactMaterial(reach) {
  const m = newMat('contact');
  return addShaderHook(m, `ns-floor-contact-${reach}`, (sh) => {
    uniforms(sh, { uBare, uFocus });
    injectAfter(sh, 'vertex', 'common', FADE(reach) + 'varying vec2 vSpot; varying float vShow;');
    injectAfter(
      sh,
      'vertex',
      'begin_vertex',
      'vSpot = uv * 2.0 - 1.0; vShow = nsStand( ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz ) * aMore.w;',
    );
    injectAfter(sh, 'fragment', 'common', 'varying vec2 vSpot; varying float vShow;');
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      '{ float r = length( vSpot ); diffuseColor = vec4( 0.012, 0.010, 0.006, vShow * pow( 1.0 - smoothstep( 0.20, 1.0, r ), 1.5 ) ); }',
    );
  });
}
let depthOf = null;

// ---------------------------------------------------------------- the wild plants and stones of js/world/plants/ (WeedsJS, GeoloJS)
// ?plants=0, or the row in the settings: only the grass, the leaves and the stones above (faster on an old phone)
export const MORE = registerFlag({
  name: 'plants',
  type: 'switch',
  def: true,
  label: 'Wild flowers and stones',
  help: 'Flowers, ferns, reeds and scree on the ground. Off is faster on an old phone.',
  onChange: (on) => ctx.foliage?.setMore?.(on),
});
// a plant: the colours of its own points, a little light through its leaves, darker low down where the grass shades it;
// green parts a little deeper, to sit with the grass of the place (flowers keep their colour)
const wildPlant = (reach, band) =>
  addShaderHook(
    standing(newMat('blade', { vertexColors: true }), `more-plant-${band}`, reach, { wind: true, glow: 0.22, band }),
    'ns-more-plant',
    (sh) => {
      injectAfter(sh, 'vertex', 'common', 'varying float vLow;');
      injectAfter(sh, 'vertex', 'begin_vertex', 'vLow = position.y;');
      injectAfter(sh, 'fragment', 'common', 'varying float vLow;');
      injectAfter(
        sh,
        'fragment',
        'color_fragment',
        'diffuseColor.rgb *= mix( 0.45, 1.0, smoothstep( 0.0, 0.45, vLow ) ) * mix( 1.0, 0.64, smoothstep( 0.0, 0.06, vColor.g - max( vColor.r, vColor.b ) ) );',
      );
    },
  );
const uRockTone = { value: 0.55 }; // js/world/plants/kinds.js profile.tone
// a stone: its own colours (GeoloJS's beds and grain), moss and dust on what looks up where it is patchy
const wildRock = (reach, band, moss) =>
  addShaderHook(
    standing(newMat('prop', { vertexColors: true }), `more-rock-${band}`, reach, { band }),
    `ns-more-rock-${moss.toFixed(2)}`,
    (sh) => {
      uniforms(sh, { uRockTone });
      injectAfter(sh, 'vertex', 'common', 'varying float vLow;');
      injectAfter(sh, 'vertex', 'begin_vertex', 'vLow = position.y;');
      injectAfter(sh, 'fragment', 'common', GROUND_TONE + 'uniform float uRockTone; varying float vLow;');
      injectAfter(
        sh,
        'fragment',
        'color_fragment',
        `{ vec3 w = cameraPosition - vViewPosition * mat3( viewMatrix ); float up = normalize( vNormal * mat3( viewMatrix ) ).y, g = gV( w.xz * 3.0 ) * 0.6 + gV( w.xz * 11.0 ) * 0.4;
  diffuseColor.rgb *= uRockTone * mix( 0.55, 1.0, smoothstep( 0.0, 0.3, vLow ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.062, 0.078, 0.026 ) * ( 0.8 + 0.5 * g ), ${moss.toFixed(2)} * smoothstep( 0.45, 0.8, up * 0.6 + g * 0.6 ) ); }`,
      );
    },
  );
// share of a kind's spots a species can take in any place (its largest weight in a mix)
function shareOf(kind, name) {
  let most = 0;
  for (const P of Object.values(PROFILES)) {
    const mix = P[kind];
    if (!mix || !P.density[kind] || !(name in mix)) continue;
    const sum = Object.values(mix).reduce((a, b) => a + b, 0);
    most = Math.max(most, mix[name] / sum);
  }
  return most;
}

// ---------------------------------------------------------------- the kinds
// step = size of a square in metres, reach = how far from the camera, room = most of them at once, tilt = lies on the slope (1) or stands up (0)
// grow(c, r) → size in metres, or 0 for nothing here. c = what the ground is like (maps.at), r = its random numbers
const lawn = (c) => {
  const open = Math.max(c.grass * (1 - c.closed * 0.45), (1 - c.closed) * 0.8) * (1 - c.path);
  return c.brim > -0.05
    ? 0
    : open > 0.22
      ? Math.min(1, open * (0.75 + 0.5 * c.patch))
      : 0.12 * (c.patch > 0.6) * c.sun * (1 - c.path);
};
const unmown = (c) => Math.min(1, 4 * c.closed * (1 - c.closed) + c.brush + c.steep * 1.5 + 0.5 * c.damp);
const grassHeight = (c, r) => (0.075 + 0.06 * r(4) + 0.05 * c.patch) * (1 + 0.9 * unmown(c));
const KINDS = {
  litter: {
    step: 0.235,
    reach: 14,
    room: 13000,
    tilt: 1,
    toss: 0.9,
    cell: (r) => [Math.floor(r(1) * 4), 2 + Math.floor(r(2) * 2)],
    grow: (c, r) =>
      r(3) < (0.16 + 0.84 * c.closed) * (1 - c.path * 0.85) * (1 - c.grass) * 0.92 ? 0.05 + 0.06 * r(4) : 0,
    lift: 0.016,
  },
  // a lawn is short; towards the trees, where nobody mows, it stands higher. `open` grass in the sun, thin under closed trees
  grass: {
    step: 0.185,
    reach: 13,
    room: 8500,
    tilt: 0.25,
    bend: 0.35,
    blades: [9, 0.05, 0.75],
    wide: 1.25,
    grow: (c, r) => (r(3) < lawn(c) ? grassHeight(c, r) : 0),
  },
  sward: {
    step: 0.45,
    reach: 40,
    room: 13000,
    tilt: 0.25,
    bend: 0.35,
    blades: [6, 0.1, 1.5],
    wide: 1.3,
    grow: (c, r) => (r(3) < lawn(c) ? grassHeight(c, r) * 1.08 : 0),
  },
  tussock: {
    step: 0.9,
    reach: 40,
    room: 2600,
    tilt: 0.1,
    bend: 0.4,
    blades: [30, 0.05, 0.45],
    wide: 1.9,
    grow: (c, r) => {
      const e = unmown(c);
      return r(3) < lawn(c) * (0.05 + 0.55 * e) * (0.3 + c.patch) ? (0.2 + 0.22 * r(4)) * (0.8 + 0.5 * e) : 0;
    },
  },
  herb: {
    step: 0.95,
    reach: 38,
    room: 5200,
    tilt: 0.6,
    bend: 0.25,
    cell: (r) => [Math.floor(r(1) * 3), 1],
    grow: (c, r) => {
      const p = c.closed * (1 - c.path) * Math.max(0, c.patch * 1.7 - 0.62) + 0.35 * c.damp * (1 - c.path);
      return r(3) < p ? 0.16 + 0.22 * r(4) * r(5) + 0.08 * c.damp : 0;
    },
  },
  seedling: {
    step: 2.1,
    reach: 48,
    room: 1500,
    tilt: 0.1,
    bend: 0.6,
    cell: () => [3, 1],
    grow: (c, r) =>
      r(3) < c.closed * (1 - c.path) * (0.1 + 0.34 * c.brush + 0.16 * (1 - c.patch)) ? 0.28 + 0.5 * r(4) * r(5) : 0,
  },
  flower: {
    step: 0.75,
    reach: 22,
    room: 1400,
    tilt: 0.1,
    bend: 0.3,
    blades: [5],
    wide: 1.2,
    grow: (c, r) =>
      r(3) < lawn(c) * c.open * 0.8 * Math.max(0, noise(c.x * 1.7 + 40, c.z * 1.7) * 2 - 1) ? 0.1 + 0.08 * r(4) : 0,
  },
  fern: {
    steep: true,
    step: 1.7,
    reach: 38,
    room: 340,
    tilt: 0.45,
    bend: 0.2,
    grow: (c, r) =>
      r(3) <
      c.closed *
        (1 - c.path) *
        (c.brim > -0.1 ? 0 : 1) *
        Math.max(0, (1 - c.patch) * 1.5 - 0.72 + 0.5 * c.damp + 0.6 * c.steep)
        ? 0.75 + 0.65 * r(4)
        : 0,
  },
  twig: {
    tone: 0xfff0dd,
    boost: 1.9,
    step: 3.1,
    reach: 34,
    room: 130,
    tilt: 1,
    file: 'branches-lod1',
    grow: (c, r) => (r(3) < 0.2 * c.closed * (1 - c.path) ? 0.7 + 0.8 * r(4) : 0),
    lift: -0.02,
  },
  // sink = the share of its height that is in the ground
  stone: {
    steep: true,
    step: 3.6,
    reach: 70,
    room: 330,
    tilt: 0.7,
    file: 'rocks-mossy-lod1',
    mean: [0.078, 0.05, 0.021],
    stone: [0.13, 0.122, 0.096],
    moss: 0.8,
    grow: (c, r) =>
      r(3) <
      (0.05 + 0.3 * c.damp + 0.4 * c.steep * c.steep) * (1 - 0.94 * Math.max(c.grass, c.open * 0.8) * (1 - c.steep))
        ? 0.16 + 0.5 * r(4) ** 3 + 0.2 * c.damp * r(5)
        : 0,
    sink: 0.34,
  },
  shore: {
    step: 1.1,
    reach: 60,
    room: 620,
    tilt: 0.6,
    file: 'rocks-grey-lod1',
    mean: [0.091, 0.08, 0.049],
    stone: [0.105, 0.102, 0.088],
    moss: 0.15,
    wet: true,
    grow: (c, r) => (c.water > -5 && c.brim > -0.45 && c.brim < 0.22 && r(3) < 0.46 ? 0.1 + 0.55 * r(4) ** 3 : 0),
    sink: 0.36,
  },
  // big stones that hold a steep bank over the water
  bank: {
    steep: true,
    step: 1.7,
    reach: 75,
    room: 260,
    tilt: 0.5,
    file: 'boulder-lod1',
    mean: [0.175, 0.116, 0.072],
    stone: [0.125, 0.116, 0.094],
    moss: 0.65,
    wet: true,
    grow: (c, r) => (c.water > -6 && c.water < 0.8 && c.steep > 0.42 && r(3) < 0.42 ? 0.35 + 0.65 * r(4) ** 2 : 0),
    sink: 0.42,
  },
};
// the big things: fixed for a site
const PROPS = {
  log: { files: ['log-large-lod1', 'log-thin-lod1'] },
  stump: { files: ['stump-a-lod1', 'stump-b-lod1'] },
  boulder: { files: ['boulder-lod1'] },
};
const PROP_TONE = {
  'log-thin-lod1': [[0.042, 0.029, 0.013], [0.1, 0.08, 0.058], 0.45],
  'boulder-lod1': [[0.175, 0.116, 0.072], [0.125, 0.116, 0.094], 0.8],
  'log-large-lod1': [[0.146, 0.093, 0.046], [0.125, 0.098, 0.07], 0.6],
  'stump-a-lod1': [[0.121, 0.083, 0.042], [0.12, 0.096, 0.068], 0.6],
  'stump-b-lod1': [[0.12, 0.079, 0.039], [0.12, 0.096, 0.068], 0.6],
};
const propMaterial = (f, s) => {
  const m = standing(
    newMat('prop', { map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap }),
    'big',
    PROP_REACH,
  );
  return stoneTone(m, ...PROP_TONE[f]);
};
const PROP_REACH = 95,
  MARGIN = 0.14; // plants are placed this share farther out than they show, so that a walk has time to place the next ones

export class ForestFloor {
  constructor({ lightMode = false } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'forest floor';
    this.visible = true;
    this.light = lightMode;
    this.kinds = [];
    this.props = [];
    this.queue = [];
    this.site = null;
    this.dense = [1, 1, 1];
    this.nearOn = true;
    this.moreOn = MORE.value;
    this.profile = profileOf('');
    this.maps = { tint: { value: null }, rect: { value: new THREE.Vector4() } };
  }

  // loads the pictures and models; resolves when everything can be drawn
  async load() {
    const shapes = loadShapes();
    shapes.catch(() => {});
    defineMaterial('cover', {
      type: 'standard',
      roughness: 0.85,
      metalness: 0,
      side: THREE.DoubleSide,
      alphaTest: 0.45,
      shadow: 'receive',
    });
    defineMaterial('prop', { type: 'standard', roughness: 0.92, metalness: 0, shadow: 'both' });
    defineMaterial('blade', {
      type: 'standard',
      roughness: 0.8,
      metalness: 0,
      side: THREE.DoubleSide,
      shadow: 'receive',
    });
    defineMaterial('contact', {
      type: 'basic',
      fog: false,
      toneMapped: false,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      shadow: 'none',
    });
    const files = [
        ...new Set(
          [...Object.values(KINDS).map((k) => k.file), ...Object.values(PROPS).flatMap((p) => p.files)].filter(Boolean),
        ),
      ],
      gltf = new GLTFLoader();
    const [map, ...models] = await Promise.all([
      cutoutTexture('assets/ground/cover.webp', { cells: 4, cut: 0.45 }),
      ...files.map((f) => gltf.loadAsync(new URL(`../../assets/props/${f}.glb`, import.meta.url).href)),
    ]);
    const parts = Object.fromEntries(files.map((f, i) => [f, partsOf(models[i].scene)]));
    for (const [name, K] of Object.entries(KINDS)) {
      const shapes = K.file
        ? parts[K.file]
        : name === 'litter'
          ? [{ g: leaf() }]
          : name === 'fern'
            ? [1, 2, 3].map((s) => ({ g: fern(6 + s, s * 11) }))
            : name === 'flower'
              ? [1, 2].map((s) => ({ g: flowers(K.blades[0], s) }))
              : K.blades
                ? [1, 2, 3].map((s) => ({ g: blades(K.blades[0], s * 7, K.blades[1], K.blades[2]) }))
                : name === 'herb'
                  ? [{ g: herb(15, 4, 1) }, { g: herb(21, 5, 4) }, { g: herb(11, 3, 7) }]
                  : [{ g: seedling() }];
      const plant = !K.file || name === 'fern',
        reach = K.reach,
        use = this.light ? Math.ceil(K.room / 5) : K.room;
      const meshes = shapes.map((s) => {
        let m;
        if (K.blades) m = grassy(newMat('blade'), name, reach, this.maps);
        else if (name === 'fern') m = ferny(newMat('blade'), reach);
        else if (!K.file) {
          m = newMat('cover', {
            map,
            color: name === 'litter' ? new THREE.Color(0.8, 0.92, 1.02) : new THREE.Color(1, 1, 1),
          });
          m.alphaToCoverage = true;
          standing(m, name, reach, {
            wind: !!K.bend,
            cells: true,
            through: name === 'litter' ? 0 : 0.5,
            flatNormal: true,
          });
        } else
          m = standing(
            newMat('prop', {
              map: s.m.map,
              normalMap: s.m.normalMap,
              roughnessMap: s.m.roughnessMap,
              color: new THREE.Color(K.tone ?? 0xffffff).multiplyScalar(K.boost ?? 1),
            }),
            name,
            reach,
          );
        if (K.stone) stoneTone(m, K.mean, K.stone, K.moss);
        const room = Math.ceil((use / shapes.length) * 1.5),
          o = this.instanced(s.g, m, room);
        o.name = 'floor ' + name;
        o.userData.size = s.size;
        if (!plant && name !== 'twig') o.castShadow = true;
        return o;
      });
      this.kinds.push({ name, K, meshes, at: null, spots: K.sink ? this.spots(use, 30) : null });
    }
    try {
      const S = await shapes;
      for (const [name, K] of Object.entries(KINDS_MORE)) this.kinds.push(this.moreKind(name, K, S));
    } catch (e) {
      this.moreTrouble = e.message; // the page goes on with the grass and the leaves
    }
    this.propMeshes = {};
    this.propSpots = this.spots(600, 60);
    for (const [kind, p] of Object.entries(PROPS))
      this.propMeshes[kind] = p.files.map((f) => {
        const s = parts[f][0],
          o = this.instanced(s.g, propMaterial(f, s.m), 160);
        o.name = 'floor ' + f;
        o.castShadow = true;
        o.userData.size = s.size;
        return o;
      });
    return this;
  }
  // one kind of js/world/plants/kinds.js: for every shape it may take, its meshes far off and (K.near) close up
  moreKind(name, K, S) {
    const use = this.light ? K.room / 5 : K.room,
      meshes = [],
      sets = new Map(),
      mats = {},
      names = [...new Set(Object.values(PROFILES).flatMap((P) => (P.density[name] ? shapesOf(name, P) : [])))];
    const material = (band) =>
      (mats[band] ??= K.flora ? wildPlant(K.reach, band) : wildRock(K.reach, band, K.moss ?? 0.4));
    for (const n of names) {
      const set = { far: [], near: [] },
        share = K.flora ? shareOf(name, n) : ROCKS.liths.length / names.length;
      for (const lod of K.near ? ['far', 'near'] : ['far']) {
        const key = lod === 'far' ? 'far' : 'mid',
          geos = K.flora
            ? Array.from({ length: PLANTS[n][lod === 'far' ? 0 : 1] }, (_, v) => S.get(`${n}:${key}${v}`))
            : [S.get(`${n}:${key}`)];
        for (const g of geos) {
          if (!g) continue;
          const room =
              Math.ceil((use * (lod === 'near' ? 0.25 : 1) * Math.min(1, share * 1.8 + 0.04)) / geos.length) + 8,
            o = this.instanced(g, material(K.near ? (lod === 'near' ? K.near : -K.near) : 0), room, !!K.cast);
          o.name = `floor ${name} ${n} ${lod}`;
          o.userData.size = g.userData.size;
          o.castShadow = !!K.cast;
          set[lod].push(meshes.push(o) - 1);
        }
      }
      sets.set(n, set);
    }
    return { name, K, meshes, sets, more: true, at: null, spots: K.cast ? this.spots(Math.ceil(use / 2), 30) : null };
  }
  // the foot of a wall of rock (a place this repository made, js/world/place/): scree gathers there
  footAt(x, y, z) {
    const sk = this.site.skins?.[0];
    return !!sk && sk.near(x, y + 0.8, z, 2.4);
  }
  setMore(on) {
    this.moreOn = !!on;
    for (const k of this.kinds) if (k.more) k.at = null;
  }
  // `room` flat dark patches for what touches the ground
  spots(room, reach) {
    const o = this.instanced(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), contactMaterial(reach), room, false);
    o.name = 'floor contact';
    o.renderOrder = 3;
    return o;
  }
  instanced(g, m, room, cast = true) {
    const geo = g.clone(),
      o = new THREE.InstancedMesh(geo, m, room),
      more = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4);
    geo.setAttribute('aMore', more);
    more.setUsage(THREE.DynamicDrawUsage);
    o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    o.count = 0;
    o.frustumCulled = false;
    o.raycast = () => {};
    setShadows(o);
    if (cast) o.customDepthMaterial = depthFor(m);
    this.group.add(o);
    return o;
  }

  // how much of it there is, 0..1 (quality tiers): plants and litter, stones and twigs, wild flowers and ferns (flora);
  // near: the finer shapes close up (js/world/plants/)
  setDensity(cover, props, flora = cover, near = true) {
    this.dense = [cover, props, flora];
    this.nearOn = near;
    this.work = null;
    this.queue.length = 0;
    for (const k of this.kinds) k.at = null;
  }
  setVisible(on) {
    this.visible = !!on;
    this.group.visible = this.visible;
  }
  setSite(site) {
    this.site = site;
    this.profile = profileOf(site?.name || '');
    uRockTone.value = this.profile.tone;
    if (site?.maps) {
      this.maps.tint.value = site.maps.tint;
      this.maps.rect.value = site.maps.rect;
    }
    for (const k of this.kinds) k.at = null;
    this.queue.length = 0;
    this.work = null;
    this.propAt = null;
    this.forest = null;
    this.trunks = new Map();
    for (const r of site?.trees?.values() || []) {
      const foot = Math.max(0.2, ((r.dbhCm || 50) / 200) * 1.3);
      this.addTrunk(r.pos.x, r.pos.z, Math.max(r.kind === 'trunk' ? 0.3 : 0.6, foot), foot);
    }
    for (const r of site?.rocks?.rocks || [])
      this.addTrunk(r.x, r.z, r.k * 0.72, r.water > r.ground + 0.02 ? 0.02 : r.k * 0.5); // the creek's rocks (js/world/creek): nothing grows through them
    if (site?.maps) this.placeProps();
  }
  // other things that stand on the ground (the forest's trunks): nothing grows through them
  addTrunk(x, z, r, dark = r) {
    const k = Math.floor(x / 4) * 4096 + Math.floor(z / 4);
    (this.trunks.get(k) || this.trunks.set(k, []).get(k)).push(x, z, r, dark);
  } // dark: the trunk's own radius, for the dark at its foot
  blocked(x, z, room) {
    const a = Math.floor(x / 4),
      b = Math.floor(z / 4);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const t = this.trunks.get((a + i) * 4096 + b + j);
        if (t)
          for (let k = 0; k < t.length; k += 4)
            if ((x - t[k]) ** 2 + (z - t[k + 1]) ** 2 < (t[k + 2] + room) ** 2) return true;
      }
    return false;
  }

  // what the ground is like at a place, for the rules above
  look(x, z, o = {}, slope = true) {
    const B = this.site.bounds;
    if (x < B.x0 + 1 || x > B.x1 - 1 || z < B.z0 + 1 || z > B.z1 - 1) return null;
    const c = this.site.maps.at(x, z, o);
    if (c.built) return null;
    c.patch = noise(x, z);
    c.damp = Math.max(0, Math.min(1, 1 + c.water / 6)) * (c.water < 0.2 ? 1 : 0);
    c.steep = 0;
    c.x = x;
    c.z = z;
    if (slope) this.slope(c, x, z);
    return c;
  }
  slope(c, x, z) {
    const g = this.site.groundAtWorld;
    c.y = g(x, z);
    c.sx = g(x + 0.5, z) - g(x - 0.5, z);
    c.sz = g(x, z + 0.5) - g(x, z - 0.5);
    c.steep = Math.min(1, Math.hypot(c.sx, c.sz));
  }

  update(focus, camera, dt) {
    const on = this.visible && !!this.site?.maps,
      up = on ? camera.y - this.site.groundAtWorld(camera.x, camera.z) : 0;
    this.group.visible = on && up < 110;
    if (!this.group.visible) return;
    if (ctx.forest?.trunks && this.forest !== ctx.forest) {
      this.forest = ctx.forest;
      for (const t of ctx.forest.trunks.trunks) this.addTrunk(t.x, t.z, t.r, t.r);
      for (const k of this.kinds) k.at = null;
      this.propAt = null;
    } // the forest stands later than the floor
    // in between the camera and what it looks at, nearer to the camera: that is where the ground fills the picture
    const at = uFocus.value.copy(camera),
      d = Math.hypot(focus.x - camera.x, focus.z - camera.z),
      k = d > 0.1 ? Math.min(0.75, 7 / d) : 0;
    at.x += (focus.x - camera.x) * k;
    at.z += (focus.z - camera.z) * k;
    for (const q of this.kinds) {
      const s = Math.max(1.6, q.K.reach * (q.K.margin ?? MARGIN)) * 0.6;
      if ((!q.at || Math.hypot(q.at.x - at.x, q.at.z - at.z) > s) && !this.queue.includes(q)) this.queue.push(q);
    }
    const all = this.kinds.some((q) => !q.at) || ctx.SHOT; // at first, and for a still picture, everything at once; then one kind a frame
    // a kind is placed over several frames, two thousandths of a second at a time, beside the old set, which stands until the new one is whole
    const until = performance.now() + 2;
    while (this.queue.length || this.work) {
      this.work ??= this.fill(this.queue.shift(), at);
      if (this.work.next(all ? Infinity : until).done) this.work = null;
      if (!all && performance.now() >= until) break;
    }
    if (!this.propAt || Math.hypot(this.propAt.x - at.x, this.propAt.z - at.z) > 9) this.fillProps(at);
  }

  *fill(q, at) {
    const K = q.K,
      step = K.step * (this.light ? 2 : 1),
      spare = Math.max(1.6, K.reach * (K.margin ?? MARGIN)),
      R = K.reach + spare,
      slack = spare / K.reach,
      n = q.meshes.map(() => 0),
      salt = q.name.length * 100 + q.name.charCodeAt(0) + (q.more ? 7919 : 0);
    at = q.at = at.clone();
    let until = yield,
      spots = 0;
    let most = this.dense[K.file && q.name !== 'fern' ? 1 : 0];
    if (q.more) {
      most = this.moreOn ? this.dense[K.flora ? 2 : 1] : 0;
      if (most < (K.least || 0)) most = 0;
    }
    const x0 = Math.floor((at.x - R) / step),
      x1 = Math.ceil((at.x + R) / step),
      z0 = Math.floor((at.z - R) / step),
      z1 = Math.ceil((at.z + R) / step);
    let ix, iz;
    const r = (k) => hash(ix, iz, salt + k);
    for (ix = x0; ix <= x1; ix++) {
      if (performance.now() >= until) until = yield;
      for (iz = z0; iz <= z1; iz++) {
        const x = (ix + r(11)) * step,
          z = (iz + r(12)) * step,
          dx = x - at.x,
          dz = z - at.z,
          d = Math.hypot(dx, dz) / K.reach,
          own = r(13);
        if (own > most) continue;
        if (d > R / K.reach || 1 - Math.max(0, d - slack) * (0.35 + 0.65 * Math.max(0, d - slack)) < own * 0.84)
          continue; // the shader would hide it: the same rule, with the distance the camera may still go
        const c = this.look(x, z, _c, !!K.steep);
        if (!c || (!K.wet && c.brim > -0.04)) continue;
        if (this.site.rocks && !q.more && (K.wet || (K.stone && c.water > -4))) continue; // there the creek has its own (js/world/creek)
        if (q.more) {
          // a wild plant or stone (js/world/plants/kinds.js): the kind says if and what; the finer shape close up, the
          // coarser one farther off, both in the 2 m where one hands over to the other
          c.P = this.profile;
          if (K.foot) c.foot = this.footAt(x, c.y, z);
          if (!K.grow(c, r)) continue;
          const name = K.pick(c, r),
            set = q.sets.get(K.rock ? c.P.rock + ':' + name : name);
          if (!set) continue;
          const size = K.size(name, c, r);
          if (this.blocked(x, z, size * 0.3)) continue;
          if (!K.steep) this.slope(c, x, z);
          const m = d * K.reach,
            fine = K.near && this.nearOn && set.near.length,
            turn = r(15) * 6.283,
            high = K.rock ? 0.8 + 0.4 * r(16) : 0.85 + 0.3 * r(16);
          let B = null;
          for (const list of fine ? [set.near, set.far] : [set.far]) {
            if (fine && (list === set.near ? m > K.near + 1 + spare : m < K.near - 1 - spare)) continue;
            const j = list[Math.floor(r(14) * list.length)],
              o = q.meshes[j],
              i = n[j];
            if (i >= o.instanceMatrix.count) continue;
            n[j]++;
            const N = (o.userData.next ??= {
              m: new Float32Array(o.instanceMatrix.array.length),
              a: new Float32Array(o.instanceMatrix.count * 4),
            });
            B = o.userData.size;
            const y =
              c.y - (K.sink ? (K.sink + 0.45 * Math.max(0, 1 - B.y / Math.max(B.x, B.z) / 0.45)) * B.y * size : 0);
            put(N, i, x, y, z, size, turn, c, K.tilt, 1, high);
            N.a.set([0, 0, own, K.bend || 0], i * 4);
          }
          if (B && q.spots && spots < q.spots.instanceMatrix.count && size > 0.25) {
            put(
              { m: q.spots.instanceMatrix.array },
              spots,
              x,
              c.y + 0.025,
              z,
              0.62 * Math.max(B.x, B.z) * size + 0.05,
              0,
              c,
              1,
              1,
              1,
            );
            q.spots.geometry.attributes.aMore.setXYZW(spots++, 0, 0, own, 0.5);
          }
          continue;
        }
        const size = K.grow(c, r);
        if (!size || this.blocked(x, z, size * 0.3)) continue;
        if (!K.steep) this.slope(c, x, z);
        if (K.toss) {
          const k = K.toss * r(17) ** 2;
          c.sx += (r(18) * 2 - 1) * k;
          c.sz += (r(19) * 2 - 1) * k;
        } // most dead leaves lie, some are propped up by others
        const j = Math.floor(r(14) * q.meshes.length),
          o = q.meshes[j],
          i = n[j];
        if (i >= o.instanceMatrix.count) continue;
        n[j]++;
        const N = (o.userData.next ??= {
          m: new Float32Array(o.instanceMatrix.array.length),
          a: new Float32Array(o.instanceMatrix.count * 4),
        });
        const B = o.userData.size,
          y =
            c.y +
            (K.sink
              ? -(K.sink + 0.45 * Math.max(0, 1 - B.y / Math.max(B.x, B.z) / 0.45)) * B.y * size
              : (K.lift || 0) * (K.file ? size : 1));
        put(
          N,
          i,
          x,
          y,
          z,
          size,
          r(15) * 6.283,
          c,
          K.tilt,
          (K.wide || 1) * (K.blades ? GRASS_WIDE / size : 1),
          0.85 + 0.3 * r(16),
        );
        if (q.spots && spots < q.spots.instanceMatrix.count) {
          const k = 0.62 * Math.max(B.x, B.z) * size + 0.05;
          put({ m: q.spots.instanceMatrix.array }, spots, x, c.y + 0.025, z, k, 0, c, 1, 1, 1);
          q.spots.geometry.attributes.aMore.setXYZW(spots++, 0, 0, own, c.brim > 0.02 || size < 0.2 ? 0 : 0.6);
        }
        const cell = K.cell ? K.cell(r) : [0, 0],
          A = N.a;
        A[i * 4] = cell[0];
        A[i * 4 + 1] = cell[1];
        A[i * 4 + 2] = own;
        A[i * 4 + 3] = K.bend || 0;
      }
    }
    if (q.spots) send(q.spots, spots);
    q.meshes.forEach((o, j) => {
      const N = o.userData.next,
        M = o.instanceMatrix,
        A = o.geometry.attributes.aMore;
      if (N) {
        [M.array, N.m] = [N.m, M.array];
        [A.array, N.a] = [N.a, A.array];
      }
      send(o, n[j]);
    });
  }

  // ---------------------------------------------------------------- logs, stumps, boulders
  placeProps() {
    // js/world/floor-props.js says where; site.floor is what Move mode bumps into and stands on
    const site = this.site,
      trees = [...site.trees.values()].map((r) => ({ x: r.pos.x, z: r.pos.z, r: r.kind === 'trunk' ? 0.3 : 0.6 }));
    for (const r of site.rocks?.rocks || []) trees.push({ x: r.x, z: r.z, r: r.k }); // no log through a rock of the creek
    this.props = site.floor = placeProps({
      bounds: site.bounds,
      groundAt: site.groundAtWorld,
      at: (x, z) => site.maps.at(x, z),
      trees,
    });
    site.props = this.props
      .filter((p) => p.kind !== 'log' || p.params.diam > 0.3)
      .map(({ id, kind, at, params }) => ({ id, kind, at, params }));
  }
  fillProps(at) {
    this.propAt = at.clone();
    const n = {},
      S = this.propSpots;
    let spots = 0;
    const spot = (x, z, k, long, turn, dark, own, lift = 0.03) => {
      if (spots >= S.instanceMatrix.count) return;
      const c = {};
      this.slope(c, x, z);
      _n.set(-c.sx, 1, -c.sz).normalize();
      _q.setFromUnitVectors(UP, _n).multiply(_q2.setFromAxisAngle(UP, turn));
      _m.compose(_p.set(x, c.y + lift, z), _q, _s.set(k * long, 1, k));
      S.setMatrixAt(spots, _m);
      S.geometry.attributes.aMore.setXYZW(spots++, 0, 0, own, dark);
    };
    for (const t of this.trunks.values())
      for (let k = 0; k < t.length; k += 4)
        if (Math.hypot(t[k] - at.x, t[k + 1] - at.z) < 45)
          spot(t[k], t[k + 1], t[k + 3] * 2.1 + 0.25, 1, 0, 0.45, 0.3, 0.008); // low, or its edge is seen across the foot of the trunk as a grey band
    for (const p of this.props) {
      const x = p.at[0],
        z = -p.at[1],
        d = Math.hypot(x - at.x, z - at.z);
      if (d > PROP_REACH + 10) continue;
      const o = this.propMeshes[p.kind][p.v],
        k = p.kind + p.v,
        i = n[k] || 0;
      if (i >= o.instanceMatrix.count) continue;
      n[k] = i + 1;
      if (p.kind === 'log') {
        const L = p.params.length,
          pitch = Math.atan2(p.y1 - p.y0, L);
        _q.setFromAxisAngle(V(0, 1, 0), p.turn).multiply(_q2.setFromAxisAngle(V(0, 0, 1), pitch));
        _m.compose(_p.set(x, (p.y0 + p.y1) / 2 + (p.v === 0 ? 0.1 : 0.02) * p.scale, z), _q, _s.setScalar(p.scale));
        o.setMatrixAt(i, _m);
      } else put({ m: o.instanceMatrix.array }, i, x, p.c.y - 0.04, z, p.scale, p.turn * 2, p.c, 0.6, 1, 1);
      o.geometry.attributes.aMore.setXYZW(i, 0, 0, p.own * 0.55, 0);
      if (d < 60)
        spot(
          x,
          z,
          p.kind === 'log' ? p.params.diam * 0.8 + 0.1 : p.kind === 'stump' ? p.params.diam * 0.85 : p.params.h * 1.25,
          p.kind === 'log' ? (p.params.length * 0.6) / (p.params.diam * 0.8 + 0.1) : 1,
          p.turn,
          0.62,
          p.own * 0.55,
        );
    }
    for (const kind in this.propMeshes) this.propMeshes[kind].forEach((o, v) => send(o, n[kind + v] || 0));
    send(S, spots);
  }
  dispose() {
    for (const o of this.group.children) {
      o.geometry.dispose();
      o.dispose();
    }
  }
}

const GRASS_WIDE = 0.145; // a tuft is this wide for each metre of its `wide`, however tall it stands
const _c = {},
  _m = new THREE.Matrix4(),
  _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _p = new THREE.Vector3(),
  _s = new THREE.Vector3(),
  UP = V(0, 1, 0),
  _n = new THREE.Vector3();
function put(to, i, x, y, z, size, turn, c, tilt, wide, high) {
  _n.set(-c.sx * tilt, 1, -c.sz * tilt).normalize();
  _q.setFromUnitVectors(UP, _n).multiply(_q2.setFromAxisAngle(UP, turn));
  _m.compose(_p.set(x, y, z), _q, _s.set(size * wide, size * high, size * wide)).toArray(to.m, i * 16);
}
function send(o, n) {
  o.count = n;
  o.visible = n > 0;
  const a = o.geometry.attributes.aMore;
  for (const b of [o.instanceMatrix, a]) {
    b.clearUpdateRanges();
    b.addUpdateRange(0, n * b.itemSize);
    b.needsUpdate = true;
  }
}
function depthFor(m) {
  // in the shadow map a thing shrinks away as in the picture
  const id = 'ns-floor-depth';
  if (!depthOf) depthOf = new Map();
  const key = m.customProgramCacheKey();
  if (depthOf.has(key)) return depthOf.get(key);
  const reach = +/-(\d+)$/.exec(key.split('|').find((k) => k.startsWith('ns-floor')))[1],
    d = addShaderHook(newMat('treeShadow'), `${id}-${reach}`, (sh) => {
      uniforms(sh, { uBare, uFocus });
      injectAfter(sh, 'vertex', 'common', FADE(reach));
      injectAfter(sh, 'vertex', 'begin_vertex', PLACE(false));
    });
  depthOf.set(key, d);
  return d;
}
// a loaded model's separate stones, ferns or branches: each with its own middle at 0 and its lowest point on the ground
function partsOf(scene) {
  const out = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = new THREE.BufferGeometry(),
      src = o.geometry,
      v = V(),
      N = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
    for (const [k, n] of [
      ['position', 3],
      ['normal', 3],
      ['uv', 2],
    ]) {
      const a = src.attributes[k],
        b = new Float32Array(a.count * n);
      for (let i = 0; i < a.count; i++) {
        if (n === 2) {
          b[i * 2] = a.getX(i);
          b[i * 2 + 1] = a.getY(i);
          continue;
        }
        v.fromBufferAttribute(a, i);
        if (k === 'position') v.applyMatrix4(o.matrixWorld);
        else v.applyMatrix3(N).normalize();
        b.set([v.x, v.y, v.z], i * 3);
      }
      g.setAttribute(k, new THREE.BufferAttribute(b, n));
    }
    if (src.index) g.setIndex(src.index.clone());
    g.computeBoundingBox();
    const B = g.boundingBox,
      c = B.getCenter(V()),
      size = B.getSize(V());
    const low = B.min.y < -0.15 ? 0 : B.min.y;
    g.translate(-c.x, -low, -c.z);
    for (const t of ['map', 'normalMap', 'roughnessMap']) if (o.material[t]) o.material[t].userData.shared = true;
    out.push({ g, m: o.material, size });
  });
  return out;
}
