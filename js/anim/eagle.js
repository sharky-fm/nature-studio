// Procedural Golden Eagle mesh, painted feather atlas, relief self-shadowing, and articulated wing/tail/talon rig.
// Ported from cdmx-eagle (https://github.com/nim442/cdmx-eagle, MIT License, Copyright (c) 2026 nim442)
// and adapted to Nature Studio's shader hook chain (bindAir, AgX tone curve, shadows).
import * as THREE from 'three';
import { bindAir } from '../render/air.js';
import { patchShader, addShaderHook } from '../render/hooks.js';
import { setShadows } from '../render/shadows.js';

const { sin, cos, abs, PI, pow, min, max } = Math;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const damp = (a, b, k, dt) => mix(a, b, 1 - Math.exp(-k * dt));
const vec = (x, y, z) => new THREE.Vector3(x, y, z);
const hex = (c) => new THREE.Color(c);

function randomSequence() {
  let seed = 478913;
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// Four naturally varying examples of each feather tract painted into an RGBA atlas.
function plumage(height) {
  const rand = randomSequence();
  const atlas = document.createElement('canvas');
  const W = 192,
    H = 384;
  atlas.width = W * 8;
  atlas.height = H * 4;
  const c = atlas.getContext('2d');
  const palette = [
    ['302723', '5b5148', 'b49a78', '907e6a', '493b35', '2a2426', '675243'],
    ['271d19', '3e332e', '564943', '766758', '705d4e', '443832', '856751'],
    ['33251e', '57463a', 'c1ab8d', 'd4c1ab', 'b6a18a', '312729', '625044'],
    ['24180e', '39291d', '482f21', '4f3324', '5a3923', '855f3f', 'd3a573'],
    ['302213', '462f1f', '754b2f', '895432', '936033', 'b58659', 'ebc78f'],
    ['261b12', '35271e', '422c20', '482e22', '523425', '75503b', 'a57d54'],
    ['412615', '754723', 'ae6f35', 'bd8343', 'db9a49', 'f1c67b', 'ffedc4'],
  ];
  for (let variant = 0; variant < 4; variant++) {
    for (let tile = 0; tile < 8; tile++) {
      c.save();
      c.translate(tile * W, variant * H);
      c.beginPath();
      c.rect(0, 0, W, H);
      c.clip();
      if (tile === 7) {
        c.fillStyle = '#fff';
        c.fillRect(0, 0, W, H);
        c.restore();
        continue;
      }
      const major = tile < 3;
      const tip = 0.68 + rand() * 0.054;
      const g = c.createLinearGradient(0, 0, 0, H);
      palette[tile].forEach((color, i) => {
        g.addColorStop(
          [0, 0.24, 0.44, 0.56, tile === 2 ? tip : 0.761, tile === 2 ? tip + 0.037 : 0.956, 1][i],
          '#' + color,
        );
      });
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
      if (major) {
        for (let i = 0; i < 6; i++) {
          const y = H * (0.3 + i * 0.086 + rand() * 0.021);
          c.beginPath();
          c.moveTo(-5, y + 20);
          c.quadraticCurveTo(W * 0.43, y - 19, W + 5, y + 13);
          c.lineWidth = 6 + rand() * 13;
          c.strokeStyle = tile === 2 ? 'rgba(38,19,14,.24)' : 'rgba(32,15,10,.27)';
          c.stroke();
        }
      }
      const f = c.createLinearGradient(0, 0, W, 0);
      for (const [t, a] of [
        [0, 0.03],
        [0.03, 0.22],
        [0.14, 0.39],
        [0.4, 0.06],
        [0.498, 0.11],
        [0.515, 0.21],
        [0.72, 0.03],
        [0.95, 0.14],
        [1, 0.0],
      ]) {
        f.addColorStop(t, 'rgba(12,6,4,' + a + ')');
      }
      c.fillStyle = f;
      c.fillRect(0, 0, W, H);
      for (const side of [-1, 1]) {
        for (let j = 0; j < 405; j++) {
          const y = -146 + rand() * (H + 146);
          const dy = (major ? 46 : 106) + rand() * 24 + 95 * clamp(y / H) ** 4;
          c.lineWidth = rand() < 0.028 ? 2.8 + rand() * 4 : 0.3 + rand() * 1.7;
          c.strokeStyle =
            rand() < 0.46 ? 'rgba(255,232,188,' + rand() * 0.195 + ')' : 'rgba(6,4,4,' + rand() * 0.51 + ')';
          c.beginPath();
          c.moveTo(W * 0.5, y);
          c.quadraticCurveTo(W * 0.5 + W * side * 0.39, y + 0.48 * dy, W * 0.5 + side * W * 0.52, y + dy);
          c.stroke();
        }
        c.save();
        c.globalCompositeOperation = 'destination-out';
        for (let j = 0; j < 76; j++) {
          const y = (j < 23 ? 0.73 + rand() * 0.36 : rand()) * H;
          const torn = j < (variant === 0 ? 1 : variant === 3 ? 3 : 2);
          const x = (torn ? 0.067 : 0.013) + rand() * (torn ? 0.19 : 0.089);
          const dx = (0.5 - x) * W * side;
          const dy = (major ? 102 : 191) * x;
          c.beginPath();
          c.moveTo(W * 0.5 + dx, y - dy);
          c.lineTo(W * 0.5 + W * side * 0.54, y);
          c.lineTo(W * 0.5 + W * side * 0.54, y + (torn ? 3 + rand() * 11 : 1 + rand() * 7));
          c.closePath();
          c.fillStyle = '#000';
          c.fill();
        }
        c.restore();
      }
      const shaft = major ? 2.48 : 1.9;
      for (const [width, color, shift] of [
        [shaft * 1.88, 'rgba(24,11,6,.6)', 1.1],
        [shaft, 'rgba(200,153,98,.62)', 0],
        [shaft * 0.36, 'rgba(255,234,196,.55)', -0.78],
      ]) {
        c.fillStyle = color;
        c.beginPath();
        c.moveTo(W * 0.5 + shift - width, 0);
        c.lineTo(W * 0.5 + shift + width, 0);
        c.lineTo(W * 0.5 + shift + 0.15, H - 0.5);
        c.lineTo(W * 0.5 + shift - 0.15, H - 0.5);
        c.fill();
      }
      c.restore();
    }
  }
  const tex = new THREE.CanvasTexture(atlas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({
    map: tex,
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.82,
    alphaTest: 0.46,
    alphaToCoverage: true,
  });
  material.userData = { role: 'eagle', kind: 'world', shadow: 'both' };
  bindAir(material);
  addShaderHook(
    material,
    'ns-eagle-plumage-v1',
    (program) => {
      program.uniforms.coverHeight = { value: height };
      const defs = `
        varying vec3 plumeRest;
        varying vec3 plumeX;
        varying vec3 plumeY;
      `;
      program.vertexShader =
        defs +
        patchShader(program.vertexShader, [
          '#include <project_vertex>',
          `
          #include <project_vertex>
          plumeRest = position;
          mat3 plumeFrame = mat3( modelViewMatrix );
          #ifdef USE_SKINNING
            plumeFrame *= mat3( skinMatrix );
          #endif
          plumeX = normalize( plumeFrame[0] );
          plumeY = normalize( plumeFrame[1] );
        `,
        ]);
      program.fragmentShader =
        defs +
        `
        uniform sampler2D coverHeight;
        float eagleRelief( vec2 p ) {
          return texture2D( coverHeight, ( p + vec2( 1.4, 0.48 ) ) / vec2( 2.8, 1.12 ) ).r * 0.34 - 0.17;
        }
      ` +
        patchShader(program.fragmentShader, [
          '#include <opaque_fragment>',
          `
          #if NUM_DIR_LIGHTS > 0
            vec3 eL = directionalLights[0].direction;
            vec3 eV = normalize( vViewPosition );
            vec3 eH = normalize( eL + eV + vec3( 0.00001 ) );
            vec3 eSun = directionalLights[0].color * 0.35;
            vec3 eK = vec3( dot( eL, plumeX ), dot( eL, plumeY ), dot( eL, cross( plumeX, plumeY ) ) );
            float eNl = dot( eL, normal );
            vec2 eSt = vec2( vMapUv.x * 8.0, ( 1.0 - vMapUv.y ) * 4.0 );
            float eTile = floor( eSt.x );
            vec2 eVane = fract( eSt );
            float eOcc = 0.0;
            float eTop = smoothstep( -0.14, 0.41, dot( normal, plumeY ) );
            if ( eK.y > -0.03 && eTop > 0.01 ) {
              float reach = 0.0047;
              for ( int j = 0; j < 7; j++ ) {
                vec3 q = plumeRest + reach * eK;
                float h = eagleRelief( q.xz ) - q.y;
                float soft = 0.0019 + 0.06 * reach;
                eOcc = max( eOcc, ( 1.0 - 0.053 * float( j ) ) * smoothstep( 0.0013, 0.0016 + soft, h ) );
                reach *= 1.82;
              }
              eOcc *= eTop * smoothstep( -0.03, 0.17, eK.y );
            }
            float eVis = 1.0 - 0.72 * eOcc;
            float eAlbedo = dot( diffuseColor.rgb, vec3( 0.34, 0.51, 0.15 ) );
            vec3 eStrand = normalize( dFdx( vViewPosition ) * dFdy( eSt.x ) - dFdy( vViewPosition ) * dFdx( eSt.x ) + vec3( 1.e-9 ) );
            float eHs = dot( eH, eStrand );
            float eLobe = pow( max( 0.0001, 1.0 - eHs * eHs ), 14.0 );
            float eThin = smoothstep( 0.405, 0.499, abs( eVane.x - 0.5 ) ) + 0.31 * smoothstep( 0.72, 0.988, eVane.y );
            float eRim = pow( 1.0 - clamp( dot( normal, eV ), 0.0, 1.0 ), 3.0 );
            vec2 eSunward = plumeRest.xz + 0.009 * eK.xz;
            float eFineEdge = ( 1.0 - smoothstep( -0.018, -0.006, eagleRelief( eSunward ) - plumeRest.y ) ) * ( eTile == 2.0 ? 0.035 : 1.0 );
            eFineEdge *= eTop * smoothstep( -0.18, 0.26, eK.y ) * smoothstep( -0.45, 0.36, eNl );
            float eThrough = pow( max( 0.0, -dot( eL, eV ) ), 3.0 );
            float eLit = smoothstep( 0.002, 0.057, dot( reflectedLight.directDiffuse, vec3( 0.65, 1.0, 0.45 ) ) );
            float eGlint = pow( max( 0.0, dot( normal, eH ) ), 6.0 ) * ( 0.13 + 0.87 * eLobe );
            float eFade = smoothstep( 0.008, 0.12, eAlbedo );
            float eSplit = ( 1.0 - smoothstep( 0.006, 0.035, abs( eVane.x - 0.5 ) ) ) * smoothstep( 0.29, 0.81, eVane.y );
            outgoingLight = reflectedLight.directDiffuse * eVis + reflectedLight.indirectDiffuse * ( 1.12 - 0.30 * eOcc )
              + totalSpecular * eVis * 0.52 + diffuseColor.rgb * vec3( 0.08, 0.08, 0.10 );
            if ( eTile < 7.0 ) {
              vec3 eVelvet = mix( vec3( 0.29, 0.19, 0.12 ), vec3( 0.94, 0.73, 0.53 ), eFade );
              outgoingLight += eSun * eVelvet * eVis * eLit * eGlint * ( 0.045 + 0.075 * eRim );
              outgoingLight += eSun * eVelvet * eVis * eLit * eSplit * 0.008;
              outgoingLight += eSun * vec3( 0.95, 0.53, 0.24 ) * eThrough * eVis * ( 0.54 + 0.46 * eFade )
                * ( 0.006 + 0.050 * eRim + 0.026 * eThin + 0.016 * max( 0.0, -eNl ) );
              outgoingLight += eSun * vec3( 0.96, 0.72, 0.41 ) * eThrough * eVis * eFineEdge * ( 0.11 + 0.24 * eFade );
            }
          #endif
          #include <opaque_fragment>
        `,
        ]);
    },
    { order: 5 },
  );
  return { material, atlasTex: tex };
}

// Rasterize overlapping feather surfaces at rest into a compact elevation map for self-shadowing.
function reliefMap(parts) {
  const w = 1024,
    h = 416;
  const values = new Uint8Array(w * h);
  const scale = w / 2.8;
  for (const { positions: p, indices: ix } of parts) {
    for (let j = 0; j < ix.length; j += 3) {
      const a = ix[j] * 3,
        b = ix[j + 1] * 3,
        c = ix[j + 2] * 3;
      const x = (p[a] + 1.4) * scale - 0.5,
        y = (p[a + 2] + 0.48) * scale - 0.5;
      const u = (p[b] - p[a]) * scale,
        v = (p[b + 2] - p[a + 2]) * scale;
      const s = (p[c] - p[a]) * scale,
        t = (p[c + 2] - p[a + 2]) * scale;
      const det = u * t - v * s;
      if (abs(det) < 0.005) continue;
      const l = Math.max(0, Math.ceil(x + min(0, u, s))),
        r = Math.min(w - 1, Math.floor(x + max(0, u, s)));
      const top = Math.max(0, Math.ceil(y + min(0, v, t))),
        bottom = Math.min(h - 1, Math.floor(y + max(0, v, t)));
      for (let py = top; py <= bottom; py++) {
        for (let px = l; px <= r; px++) {
          const l1 = ((px - x) * t - (py - y) * s) / det;
          const l2 = ((py - y) * u - (px - x) * v) / det;
          if (l1 < 0 || l2 < 0 || l1 + l2 > 1) continue;
          const z = p[a + 1] * (1 - l1 - l2) + p[b + 1] * l1 + p[c + 1] * l2;
          const id = py * w + px;
          values[id] = max(values[id], Math.min(255, Math.max(0, Math.round((z + 0.17) * 750))));
        }
      }
    }
  }
  const map = new THREE.DataTexture(values, w, h, THREE.RedFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

class Surface {
  constructor() {
    this.positions = [];
    this.uv = [];
    this.colors = [];
    this.indices = [];
    this.joints = [];
    this.weights = [];
    this.bones = [];
  }
  bone(x = 0, y = 0, z = 0) {
    const b = new THREE.Bone();
    b.position.set(x, y, z);
    this.bones.push(b);
    return b;
  }
  grid(across, along, tile, fn, reverse = false) {
    const nx = across + 1,
      variant = ((this.indices.length / 6) * 7 + (this.positions.length / 3) * 3) % 4;
    for (let j = 0; j <= along; j++) {
      for (let i = 0; i <= across; i++) {
        const u = i / across,
          v = j / along;
        const [x, y, z, c, bi = this.joint ?? 0, bj = 0, t = 0] = fn(u, v, i, j);
        const k = this.positions.length / 3;
        this.positions.push(x, y, z);
        this.colors.push(c.r, c.g, c.b);
        this.uv.push((tile + 0.027 + u * 0.946) / 8, 1 - (variant + 0.01 + v * 0.98) / 4);
        if (this.bones.length) {
          this.joints.push(bi, bj, 0, 0);
          this.weights.push(1 - t, t, 0, 0);
        }
        if (i && j) {
          if (reverse) this.indices.push(k - nx - 1, k - nx, k, k - nx - 1, k, k - 1);
          else this.indices.push(k - nx - 1, k, k - nx, k - nx - 1, k - 1, k);
        }
      }
    }
  }
  mesh(material) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setIndex(this.indices);
    geo.computeVertexNormals();
    let mesh;
    if (this.bones.length) {
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.joints, 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.weights, 4));
      mesh = new THREE.SkinnedMesh(geo, material);
      for (const bone of this.bones) if (!bone.parent) mesh.add(bone);
      mesh.bind(new THREE.Skeleton(this.bones));
    } else mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    return mesh;
  }
}

const stations = [
  [0, -0.175, 0.208, 0.067],
  [0.16, -0.153, 0.294, 0.072],
  [0.32, -0.136, 0.341, 0.057],
  [0.535, -0.198, 0.32, 0.05],
  [0.67, -0.254, 0.272, 0.041],
  [0.795, -0.246, 0.274, 0.034],
  [0.94, -0.207, 0.32, 0.022],
  [1.11, -0.172, 0.32, 0.01],
  [1.35, -0.15, 0.15, 0.0],
];
function wingProfile(x) {
  let n = 1;
  while (n < stations.length - 1 && stations[n][0] < x) n++;
  const a = stations[n - 1],
    b = stations[n],
    before = stations[max(0, n - 2)],
    after = stations[min(stations.length - 1, n + 1)];
  const length = b[0] - a[0],
    t = clamp((x - a[0]) / length);
  const spline = (k) =>
    mix(a[k], b[k], t * t * (3 - 2 * t)) +
    length *
      t *
      (1 - t) *
      (((1 - t) * (b[k] - before[k])) / (b[0] - before[0]) - (t * (after[k] - a[k])) / (after[0] - a[0]));
  return [spline(1), spline(2), spline(3)];
}
function airfoil(x, z) {
  const [front, back, h] = wingProfile(x);
  const chord = clamp((z - front) / (back - front));
  return h * (0.2 + 0.78 * sin(PI * pow(chord, 0.59))) - chord ** 2 * 0.027;
}

const spanStart = 0.058,
  step = 0.077,
  last = 17;
const fingers = [
  [0.795, -0.203, 1.118, -0.189, 0.063, 0.097],
  [0.799, -0.181, 1.25, -0.114, 0.084, 0.082],
  [0.792, -0.168, 1.309, -0.015, 0.099, 0.067],
  [0.77, -0.148, 1.321, 0.106, 0.109, 0.059],
  [0.745, -0.112, 1.295, 0.23, 0.105, 0.038],
  [0.721, -0.09, 1.201, 0.318, 0.107, 0.018],
  [0.706, -0.071, 1.103, 0.353, 0.119, 0.008],
  [0.688, -0.051, 0.998, 0.34, 0.123, 0.003],
  [0.674, -0.032, 0.91, 0.318, 0.125, 0.0],
  [0.657, -0.013, 0.842, 0.299, 0.119, 0],
  [0.632, -0.006, 0.769, 0.288, 0.104, 0],
];

function wings(surface, rand, hand) {
  for (const sign of [-1, 1]) {
    const start = surface.bones.length;
    const arm = [],
      tips = [];
    for (let i = 0; i <= last; i++) arm.push(surface.bone(sign * (spanStart + step * i), 0, -0.092));
    for (let i = 0; i < 7; i++) tips.push(surface.bone(sign * (spanStart + step * 12), 0, -0.092));
    hand.push({ sign, arm, tips });
    function vertex(x, y, z, value, f = -1) {
      const along = clamp((x - spanStart) / step, 0, last - 0.001);
      const i = Math.floor(along);
      let skin = [start + i, start + i + 1, along - i];
      if (f >= 0 && f < 7 && along > 11) {
        skin = [start + 11, start + last + 1 + f, ease(11, 13, along)];
      }
      return [x * sign, y, z, value.isColor ? value : new THREE.Color(value, value, value), ...skin];
    }

    surface.grid(
      20,
      34,
      7,
      (u, v) => {
        const a = u * 2 * PI;
        const x = 0.028 + v * 0.892;
        const [front, back, h] = wingProfile(x);
        const chord = (1 - cos(a)) * 0.5,
          span = mix(0.56, 0.38, ease(0.59, 0.92, x));
        const z = mix(front, back, chord * span);
        const y = h * (0.06 + 0.66 * sin(a) + 0.055 * chord) * mix(1, 0.11, ease(0.78, 0.92, x));
        return vertex(x, y, z, hex(0x302118));
      },
      sign > 0,
    );

    for (let j = 0; j < 39; j++) {
      const x0 = 0.041 + j * 0.022;
      const shade = 0.52 + rand() * 0.31;
      surface.grid(
        4,
        8,
        5,
        (u, t) => {
          const du = 2 * u - 1;
          const x = x0 + 0.028 * t + du * 0.021 * (1 - 0.989 * t ** 5) ** 0.5;
          const [front, back, h] = wingProfile(x);
          const a = 0.89 * PI * (0.5 - t);
          const r = h * 0.62 * (1 - 0.17 * du * du);
          const y = h * 0.07 + sin(a) * r;
          const z = front + (back - front) * (0.141 - 0.164 * cos(a));
          return vertex(x, y, z, shade);
        },
        sign < 0,
      );
    }

    function quill(x0, z0, x1, z1, width, tile, lift, tone, bend = 0, f = -1, curl = 0) {
      const dx = x1 - x0,
        dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      const major = tile < 2,
        primary = f >= 0;
      const angleOffset = rand() * 0.045 - 0.022;
      const col = tone * (0.69 + 0.53 * rand());
      const worn = rand(),
        skew = rand() - 0.5;
      const underside = lift < 0;
      surface.grid(
        major ? 8 : 4,
        major ? 20 : 8,
        tile,
        (u, v) => {
          const t = v + 0.32 * v * (1 - v);
          const du = 2 * u - 1;
          const notch = primary ? 1 - (0.38 + 0.128 * worn) * ease(0.43, 0.7, t) * clamp((8 - f) / 3) : 1;
          const tipWidth = (1 - 0.998 * pow(t, major ? (primary ? 10 : 14) : 6)) ** 0.54;
          const vane = (0.32 + 0.68 * ease(0, 0.32, t)) * tipWidth;
          const fringe = 1 + 0.048 * sin(t * 63 + worn * 23 + du * 4) + 0.029 * sin(t * 35 + du * 2 - worn * 8);
          const w = width * 0.5 * du * vane * notch * (1 - (primary ? 0.36 : 0.14) * du) * fringe;
          const bow = bend * sin(t * PI) + angleOffset * t * (1 - t) + 0.013 * skew * t * t;
          const x = x0 + dx * t + (dz / len) * (w + bow);
          const z = z0 + dz * t - (dx / len) * (w + bow);
          let y = airfoil(x, z) + lift + curl * pow(t, 2.8) + 0.008 * skew * t;
          y += ((1 - du * du) * width * (major ? 0.044 : 0.051) + du * width * (primary ? 0.074 : 0.034)) * tipWidth;
          y += major ? -0.005 * sin(PI * t) : 0.002 * sin(PI * t);
          if (underside) y = -airfoil(x, z) * 0.62 + lift - 0.004 * (1 - du * du);
          const baseAO = major ? 0.31 + 0.69 * ease(0.4, 0.8, t) : 0.48 + 0.52 * ease(0.22, 0.77, t);
          const shadeAO = 1 - 0.33 * ease(0.07, 0.79, -du) * ease(0, 0.58, t);
          const scale = col * baseAO * shadeAO;
          return vertex(x, y, z, scale, f);
        },
        sign < 0,
      );
    }

    for (let i = 0; i < fingers.length; i++) {
      const [x, z, tx, tz, w, y] = fingers[i];
      const molt = i === 6 && sign === 1 ? 0.038 : 0;
      quill(
        x,
        z,
        tx - molt + rand() * 0.019 - 0.009,
        tz + rand() * 0.016 - 0.008,
        w,
        0,
        0,
        0.87 + 0.2 * rand(),
        0.032 - 0.007 * rand(),
        i,
        y,
      );
    }
    for (let i = 0; i < 16; i++) {
      const t = i / 15;
      const x = 0.096 + 0.622 * t + 0.008 * (rand() - 0.5);
      const [front, back] = wingProfile(x);
      const abraded = i === (sign === -1 ? 7 : 4) ? 0.024 : 0;
      const z = back + 0.007 * sin(t * PI) + rand() * 0.021 - abraded;
      quill(0.061 + 0.569 * t, front + 0.089, x, z, 0.092, 1, 0.0002, 0.74 + 0.27 * t, 0.016 + 0.013 * sin(5 * t));
    }
    for (let row = 0; row < 5; row++) {
      const count = [21, 26, 32, 40, 52][row];
      for (let i = 0; i < count; i++) {
        const t = (i + 0.2 + rand() * 0.36) / count;
        const x = 0.053 + t * (0.99 - row * 0.031);
        const [lead, trail] = wingProfile(x);
        const reach = [0.617, 0.492, 0.34, 0.23, 0.136][row];
        const handPart = ease(0.67, 1.05, x);
        const z =
          mix(lead, trail, reach * (1 - 0.59 * handPart)) + 0.021 * sin(t * 12 + row * 0.68) + 0.043 * (rand() - 0.5);
        const x0 = x - 0.016 - 0.227 * handPart - 0.073 * sin(PI * t);
        const z0 = mix(wingProfile(x0)[0], z, [0.194, 0.16, 0.091, 0.036, 0.005][row]);
        const width = (1.89 + 0.38 * rand()) / count;
        const color = row === 0 ? (rand() > 0.26 ? 3 : 5) : row < 3 && rand() > 0.42 ? 4 : 5;
        const shade = (0.56 + 0.32 * sin(t * PI)) * (1 - 0.16 * handPart) * (0.79 + 0.25 * rand());
        quill(x0, z0, x, z, width, color, 0.005 + row * 0.0037, shade, 0.008 * rand());
        if (row === 0) quill(x0, z0 + 0.012, x, z + 0.024, width, 3, -0.005, 0.93, 0.005);
        if (row === 2) quill(x0, z0, x, z + 0.029, width, 5, -0.009, 0.87, 0.004);
      }
    }
    for (let row = 0; row < 3; row++) {
      const count = 7 + 3 * row;
      for (let i = 0; i < count; i++) {
        const u = i / count;
        const x0 = 0.028 + u * 0.128,
          z0 = -0.145 + 0.018 * rand();
        const tx = 0.085 + u * (0.187 + 0.024 * row),
          tz = 0.283 - 0.075 * u - 0.091 * row + 0.036 * (rand() - 0.5);
        const width = (0.047 + rand() * 0.015) * (1 - 0.08 * row);
        const shade = 0.78 + 0.49 * rand();
        const tile = rand() > (row === 2 ? 0.61 : 0.82) ? 3 : 5;
        surface.grid(
          4,
          9,
          tile,
          (v, t) => {
            const du = v * 2 - 1;
            const x = mix(x0, tx, t) + 0.028 * sin(t * PI) + du * width * 0.5 * (1 - 0.998 * t ** 5) ** 0.6;
            const z = mix(z0, tz, t);
            const base = airfoil(x, z);
            const y = base + 0.015 + 0.0047 * row + 0.007 * sin(t * PI) - 0.0023 * du * du - 0.016 * t ** 3;
            return vertex(x, y, z, shade * (0.48 + 0.52 * t) * (1 - 0.24 * du * du));
          },
          sign < 0,
        );
      }
    }
    for (let i = 0; i < 4; i++) {
      quill(0.59, -0.192 + i * 0.01, 0.843 - 0.009 * i, -0.233 + 0.017 * i, 0.041, 5, 0.017 + i * 0.001, 0.86, 0.009);
    }
  }
}

const hull = [
  [-0.273, 0.018, 0.003, 0.003],
  [-0.231, 0.014, 0.057, 0.056],
  [-0.19, 0.011, 0.071, 0.069],
  [-0.115, 0.002, 0.098, 0.088],
  [-0.032, -0.003, 0.106, 0.093],
  [0.051, -0.006, 0.106, 0.091],
  [0.136, -0.008, 0.091, 0.066],
  [0.202, -0.011, 0.076, 0.047],
  [0.262, -0.01, 0.047, 0.024],
  [0.296, -0.012, 0.002, 0.002],
];
const skull = [
  [-0.357, 0.017, 0.008, 0.014],
  [-0.348, 0.022, 0.032, 0.029],
  [-0.33, 0.027, 0.043, 0.043],
  [-0.298, 0.033, 0.052, 0.05],
  [-0.274, 0.036, 0.053, 0.051],
  [-0.235, 0.028, 0.055, 0.055],
  [-0.2, 0.026, 0.055, 0.051],
  [-0.164, 0.019, 0.024, 0.022],
  [-0.157, 0.018, 0.001, 0.001],
];
function section(data, z, angle, extra = 0) {
  let i = 1;
  while (i < data.length - 1 && data[i][0] < z) i++;
  const a = data[i - 1],
    b = data[i],
    t = clamp((z - a[0]) / (b[0] - a[0]));
  return [(mix(a[2], b[2], t) + extra) * sin(angle), mix(a[1], b[1], t) + (mix(a[3], b[3], t) + extra) * cos(angle), z];
}
function mantle(surface, data, rand, isHead = false) {
  const start = data[0][0],
    end = data[data.length - 1][0];
  surface.grid(28, 26, 7, (u, t) => [
    ...section(data, mix(start, end, t), u * PI * 2),
    hex(isHead ? 0x4b2f20 : 0x35251b),
  ]);
  const rows = isHead ? 8 : 13;
  for (let j = 0; j < rows; j++) {
    const count = isHead ? 30 : 29;
    for (let i = 0; i < count; i++) {
      const a = ((i + (j % 2) * 0.5 + 0.35 * rand()) * PI * 2) / count;
      const crown = cos(a);
      let tile = isHead ? (crown > 0.19 && j > 0 ? 6 : 5) : 5;
      if (!isHead && j < 2 && crown > 0.31 && rand() > 0.44 * j) tile = 6;
      if (!isHead && j >= 8 && crown > 0.39 && rand() > 0.9) tile = 3;
      const z0 = (isHead ? -0.347 : -0.221) + (isHead ? 0.0166 : 0.034) * j + rand() * 0.01;
      const z1 = min(end - 0.009, z0 + (isHead ? 0.054 : 0.096) * (1 + rand() * 0.29));
      const width = (isHead ? 0.195 : 0.226) * (0.8 + 0.3 * rand());
      const shade = (0.68 + 0.65 * rand()) * (tile === 6 ? 0.99 : 1);
      const dir = (rand() - 0.5) * 0.37;
      if (isHead && j === 0 && abs(crown) < 0.48) continue;
      if (isHead && j === 0 && crown > 0.66) tile = 4;
      surface.grid(4, 6, tile, (u, t) => {
        const du = u * 2 - 1;
        const w = width * du * pow(1 - 0.997 * t ** 4, tile === 6 ? 0.8 : 0.46);
        const angle = a + w + dir * t * t;
        const h = (isHead ? 0.011 : 0.012) * (0.16 + 0.98 * t + 0.13 * sin(t * PI) - 0.29 * du ** 2);
        const p = section(data, mix(z0, z1, t), angle, h);
        const fade = tile === 6 ? (isHead ? 0.98 : 1 - 0.22 * j) : 1;
        const l = shade * (0.57 + 0.43 * t) * (1 - 0.3 * du ** 2) * fade * (!isHead && j >= 8 ? 0.65 : 1);
        return [...p, new THREE.Color(l, l, l)];
      });
    }
  }
}
function hackles(surface, rand) {
  for (let row = 0; row < 3; row++) {
    const count = 22 + row * 3;
    for (let i = 0; i < count; i++) {
      const f = (2 * i) / (count - 1) - 1;
      const a = f * 1.18 + 0.083 * (rand() - 0.5);
      const z0 = -0.248 - 0.012 * row + 0.012 * (rand() - 0.5);
      const z1 = -0.084 - 0.041 * row - 0.061 * f * f + 0.032 * (rand() - 0.5);
      const width = 0.009 + 0.008 * rand();
      const color = abs(f) < 0.8 && rand() > 0.14 ? 6 : 4;
      const shade = (0.92 + 0.44 * rand()) * (1 - 0.43 * abs(f)) * (0.79 + 0.14 * row);
      surface.grid(4, 8, color, (u, t) => {
        const du = 2 * u - 1;
        const z = mix(z0, z1, t);
        const r = ease(-0.271, -0.089, z);
        const x = (0.042 + 0.044 * r) * sin(a) + du * width * (1 - 0.997 * t ** 4) ** 0.68;
        const y =
          0.032 +
          (0.064 + 0.006 * r) * cos(a) +
          0.0019 * row +
          0.003 * sin(PI * t) -
          0.0023 * du * du -
          0.031 * (1 - ease(0, 0.38, t));
        const value = shade * (0.68 + 0.32 * t) * (1 - 0.24 * du * du) * (1 - 0.44 * r);
        return [x, y, z, new THREE.Color(value, value, value)];
      });
    }
  }
}
function oval(surface, center, size, color, angle = 0) {
  const [x0, y0, z0] = center,
    [rx, ry, rz] = size;
  surface.grid(12, 9, 7, (u, t) => {
    const a = u * PI * 2,
      b = PI * (t - 0.5);
    const y = ry * cos(a) * cos(b),
      z = rz * sin(b);
    return [
      x0 + rx * sin(a) * cos(b),
      y0 + y * cos(angle) - z * sin(angle),
      z0 + z * cos(angle) + y * sin(angle),
      hex(color),
    ];
  });
}
function sweep(surface, points, colors, axis = vec(1, 0, 0)) {
  const path = points.map(([x, y, z]) => vec(x, y, z));
  surface.grid(10, path.length - 1, 7, (u, t, i, j) => {
    const a = u * PI * 2;
    const center = path[j],
      forward = path[min(path.length - 1, j + 1)]
        .clone()
        .sub(path[max(0, j - 1)])
        .normalize();
    const up = forward.clone().cross(axis).normalize();
    const r = points[j][3],
      h = points[j][4] ?? r;
    const p = center
      .clone()
      .addScaledVector(axis, r * sin(a))
      .addScaledVector(up, h * cos(a));
    return [p.x, p.y, p.z, hex(colors[min(j, colors.length - 1)])];
  });
}
function face(head) {
  sweep(
    head,
    [
      [0, 0.005, -0.328, 0.029, 0.018],
      [0, -0.0005, -0.356, 0.02, 0.01],
      [0, -0.003, -0.38, 0.012, 0.006],
      [0, 0.004, -0.393, 0.002, 0.003],
    ],
    [0xbe701b, 0xaa6e2d, 0x524331, 0x1e1917],
  );
  sweep(
    head,
    [
      [0, 0.016, -0.326, 0.03, 0.022],
      [0, 0.016, -0.347, 0.024, 0.024],
      [0, 0.015, -0.363, 0.018, 0.021],
      [0, 0.012, -0.381, 0.015, 0.017],
      [0, 0.007, -0.392, 0.011, 0.013],
      [0, -0.001, -0.401, 0.008, 0.01],
      [0, -0.014, -0.401, 0.005, 0.005],
      [0, -0.025, -0.394, 0.0005, 0.0006],
    ],
    [0xd8902b, 0xf6b635, 0xe4aa4a, 0x78665a, 0x393537, 0x1d1b1c],
  );
  for (const s of [-1, 1]) {
    oval(head, [s * 0.021, 0.022, -0.356], [0.0026, 0.0022, 0.005], 0x4c321a, 0.26);
    oval(head, [s * 0.044, 0.035, -0.321], [0.007, 0.014, 0.018], 0x2a170f);
    oval(head, [s * 0.049, 0.034, -0.323], [0.0044, 0.008, 0.009], 0xc98b28);
    oval(head, [s * 0.052, 0.034, -0.324], [0.003, 0.006, 0.0058], 0x110d0d);
    oval(head, [s * 0.054, 0.036, -0.326], [0.001, 0.00145, 0.0014], 0xf8ecda);
    oval(head, [s * 0.041, 0.045, -0.319], [0.009, 0.005, 0.024], 0x714325, -0.21);
  }
  for (let i = 0; i < 9; i++) {
    const a = (i - 4) * 0.18;
    head.grid(4, 5, 5, (u, v) => {
      const w = (u * 2 - 1) * 0.15 * (1 - 0.99 * v ** 3);
      const z = -0.349 + v * 0.036 - abs(a) * 0.004;
      const p = section(skull, z, a + w, 0.003 + 0.002 * v);
      return [...p, new THREE.Color(0.87, 0.78, 0.65)];
    });
  }
}
function feet(legs) {
  const pairs = [];
  const newJoint = (p, parent) => {
    legs.joint = legs.bones.length;
    const joint = legs.bone(...p);
    if (parent) parent.add(joint);
    return joint;
  };
  for (const sign of [-1, 1]) {
    const x = sign * 0.053;
    const hip = newJoint([x, -0.048, 0.068]);
    oval(legs, [x, -0.05, 0.122], [0.033, 0.033, 0.068], 0x402719, 0.16);
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * PI * 2;
      legs.grid(4, 6, 5, (u, t) => {
        const du = 2 * u - 1;
        const a = angle + du * 0.45 * (1 - 0.979 * t ** 4) ** 0.51;
        const z = 0.072 + 0.127 * t;
        const radius = 0.038 + 0.008 * sin(PI * t) - 0.013 * t - 0.003 * du * du;
        return [x + sin(a) * radius, -0.044 - 0.027 * t + cos(a) * radius, z, new THREE.Color(0.77, 0.71, 0.63)];
      });
    }
    const hock = newJoint([0, -0.022, 0.108], hip);
    sweep(
      legs,
      [
        [x, -0.07, 0.163, 0.026],
        [x, -0.07, 0.197, 0.024],
        [x, -0.07, 0.222, 0.018],
        [x, -0.07, 0.245, 0.013],
        [x, -0.07, 0.257, 0.011],
      ],
      [0x70452a, 0x644125, 0x775132, 0x956336, 0xbc772c],
    );
    for (let i = 0; i < 10; i++) {
      const angle = (i / 10) * PI * 2;
      legs.grid(4, 5, 3, (u, t) => {
        const du = 2 * u - 1;
        const a = angle + du * 0.47 * (1 - 0.99 * t ** 4) ** 0.53;
        const radius = 0.026 - 0.012 * t + 0.002 * sin(PI * t) - 0.002 * du * du;
        return [x + sin(a) * radius, -0.07 + cos(a) * radius, 0.175 + 0.072 * t, new THREE.Color(0.87, 0.83, 0.74)];
      });
    }
    const foot = newJoint([0, 0, 0.082], hock);
    oval(legs, [x, -0.07, 0.258], [0.016, 0.012, 0.014], 0xb87323);
    for (let i = -1; i <= 1; i++) {
      const offset = i * 0.015,
        z = 0.289 - 0.007 * abs(i);
      sweep(
        legs,
        [
          [x + offset * 0.56, -0.076, 0.256, 0.0065],
          [x + offset, -0.079, z - 0.009, 0.0058],
          [x + offset * 1.19, -0.078, z, 0.0058],
          [x + offset * 1.26, -0.076, z + 0.006, 0.0048],
          [x + offset * 1.27, -0.073, z + 0.012, 0.0042],
          [x + offset * 1.26, -0.064, z + 0.019, 0.0029],
          [x + offset * 1.24, -0.056, z + 0.021, 0.0016],
          [x + offset * 1.22, -0.051, z + 0.02, 0.0002],
        ],
        [0xbb741b, 0xebad42, 0xbf7d2d, 0x594834, 0x251d17, 0x1a1411],
      );
    }
    sweep(
      legs,
      [
        [x, -0.063, 0.254, 0.007],
        [x, -0.051, 0.266, 0.006],
        [x, -0.045, 0.278, 0.0055],
        [x, -0.047, 0.288, 0.0039],
        [x, -0.052, 0.294, 0.002],
        [x, -0.058, 0.295, 0.0002],
      ],
      [0xac6720, 0xdba043, 0x372d25, 0x1b1612],
    );
    pairs.push({ hip, hock, foot, sign });
  }
  return (flair, time, bank) => {
    const drop = ease(0.04, 0.9, flair);
    for (const { hip, hock, foot, sign } of pairs) {
      const angle = 0.548 + 0.026 * sin(time * 4.55 + sign) - 0.24 * sign * bank;
      hip.rotation.set(angle * drop, 0.12 * sign * drop, 0);
      hock.rotation.x = 0.78 * ease(0.02, 0.8, flair);
      foot.rotation.set(1.22 - 0.39 * drop, 0.05 * sign * drop, 0);
    }
  };
}

function tailFan(surface, rand) {
  for (let i = 0; i < 12; i++) {
    const v = i / 5.5 - 1;
    const x0 = 0.033 * v,
      z0 = 0.156;
    const len = 0.47 - 0.018 * v ** 2 + rand() * 0.015;
    const shade = 0.8 + rand() * 0.23;
    surface.bone(x0, -0.014, z0);
    surface.grid(6, 15, 2, (u, t) => {
      const du = 2 * u - 1;
      const width = 0.036 * (0.42 + 0.58 * ease(0.04, 0.39, t)) * (1 - 0.996 * t ** 14) ** 0.52;
      const x = x0 + du * width;
      const z = z0 + len * t;
      const y = -0.015 - 0.009 * v * v * t - 0.026 * t ** 2 + ((-0.006 * du ** 2 + 0.006 * du * v) * width) / 0.035;
      const value = shade * (0.35 + 0.67 * ease(0.28, 0.66, t)) * (1 - 0.37 * du ** 2);
      return [x, y, z, new THREE.Color(value, value, value), i];
    });
  }
}

export function createEagle() {
  const root = new THREE.Group();
  root.name = 'Golden eagle';
  const frame = new THREE.Group();
  root.add(frame);
  const rand = randomSequence();
  const hand = [];
  const spread = new Surface(),
    body = new Surface(),
    head = new Surface(),
    tail = new Surface();
  wings(spread, rand, hand);
  mantle(body, hull, rand);
  hackles(body, rand);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i <= 8; i++) {
      const v = (i - 4) / 4;
      const start = 0.137 - 0.052 * row + rand() * 0.024;
      const end = 0.353 - 0.054 * v * v - 0.048 * row + rand() * 0.025;
      const shade = 0.67 + 0.55 * rand();
      const width = 0.017 + rand() * 0.006;
      body.grid(4, 8, row === 0 ? 3 : 5, (u, t) => {
        const du = 2 * u - 1;
        const x = v * (0.069 + 0.018 * sin(t * PI) - 0.019 * t * t) + du * width * (1 - 0.998 * t ** 6) ** 0.49;
        const z = mix(start, end, t);
        const y =
          0.056 +
          0.021 * row -
          0.067 * ease(0, 1, t) -
          0.024 * v * v -
          0.005 * du * du +
          0.022 * sin(PI * t) -
          0.028 * (1 - ease(0, 0.34, t));
        const l = shade * (0.52 + 0.48 * t) * (1 - 0.22 * du * du);
        return [x, y, z, new THREE.Color(l, l, l)];
      });
    }
  }
  const legs = new Surface();
  const extendFeet = feet(legs);
  mantle(head, skull, rand, true);
  face(head);
  tailFan(tail, rand);
  const heightMap = reliefMap([spread, body, head]);
  const { material, atlasTex } = plumage(heightMap);
  const tailRoot = new THREE.Group(),
    neck = new THREE.Group();
  tailRoot.position.set(0, -0.014, 0.17);
  neck.position.set(0, 0.017, -0.213);
  const bodyMesh = body.mesh(material);
  const wingMesh = spread.mesh(material);
  const legMesh = legs.mesh(material);
  const tailMesh = tail.mesh(material);
  const headMesh = head.mesh(material);
  tailMesh.position.copy(tailRoot.position).negate();
  headMesh.position.copy(neck.position).negate();
  tailRoot.add(tailMesh);
  neck.add(headMesh);
  frame.add(bodyMesh, wingMesh, legMesh, neck, tailRoot);
  setShadows(root);

  let phase = 0.22,
    power = 0,
    swept = 0,
    lift = 0,
    roll = 0,
    flair = 0;
  let prevPitch = 0,
    prevBank = 0,
    sensePitch = 0,
    senseRoll = 0;
  const q = new THREE.Quaternion(),
    direction = vec(),
    point = vec();

  function update(dt, { time = 0, speed = 18, bank = 0, pitch = 0, flap = 0, tuck = 0, skim = 0 } = {}) {
    dt = clamp(dt, 0, 0.09);
    const fast = ease(17, 52, speed);
    swept = damp(swept, clamp(tuck), 8.7, dt);
    if (power < 0.028 && flap > 0.08) phase = 0.215;
    power = damp(power, clamp(flap) * (1 - 0.91 * swept) * (1 - 0.68 * skim), flap > power ? 10 : 5.6, dt);
    phase = (phase + dt * 2 * PI * (1.53 + 0.58 * power + 0.33 * fast)) % (2 * PI);
    roll = damp(roll, bank, 8.7, dt);
    lift = damp(lift, pitch, 7.3, dt);
    flair = damp(flair, clamp(skim), 11, dt);
    extendFeet(flair, time, roll);
    const rate = Math.max(0.006, dt);
    sensePitch = damp(sensePitch, clamp((pitch - prevPitch) / rate, -2, 2), 6, dt);
    senseRoll = damp(senseRoll, clamp((bank - prevBank) / rate, -3, 3), 8, dt);
    prevPitch = pitch;
    prevBank = bank;
    const gust = 0.021 * sin(1.74 * time) + 0.009 * sin(4.91 * time) + 0.005 * sin(8.3 * time);
    const load = clamp(0.48 * abs(roll) + 0.65 * max(lift, 0) + 0.24 * max(sensePitch, 0));

    for (const { sign, arm, tips } of hand) {
      point.set(sign * spanStart, 0, -0.092);
      const steering = sign * (0.032 * senseRoll + 0.051 * roll);
      for (let i = 0; i <= last; i++) {
        const x = i / last;
        const elbow = ease(0.09, 0.38, x),
          wrist = ease(0.36, 0.65, x),
          tip = ease(0.58, 0.94, x);
        const theta = phase - 0.19 * elbow - 0.82 * wrist - 0.43 * tip;
        const upstroke = ease(-0.52, 0.64, cos(phase - 0.28));
        const stroke = 0.137 + 0.81 * sin(theta) + 0.093 * sin(2 * theta + 0.33);
        const camber = 0.227 - 0.246 * elbow + 0.097 * wrist + 0.165 * tip;
        const breeze = gust + 0.012 * sin(time * 2.4 + x * 2.2 + sign) + 0.009 * sin(time * 7.9 - x * 4 + sign) * tip;
        const float =
          camber + breeze + (0.13 * load + 0.082 * flair) * (1 - elbow + 0.53 * tip) - steering * (1.1 - wrist);
        let elevation = mix(float, stroke - 0.29 * wrist * upstroke + 0.083 * tip, power);
        elevation = mix(elevation, 0.11 - 0.43 * elbow + 0.23 * wrist + 0.055 * tip, swept);
        const fold = 0.079 + 0.65 * ease(0, 0.24, x) - 0.38 * elbow + 0.98 * wrist + 0.038 * tip;
        const sweep =
          swept * fold +
          0.095 * fast * wrist +
          0.035 * load * tip +
          0.35 * power * upstroke * wrist -
          steering * 1.12 * x +
          0.017 * sin(1.8 * time + 2 * x) * tip;
        const twist =
          0.012 +
          0.075 * tip +
          0.056 * fast +
          0.049 * load +
          steering * 1.7 * elbow +
          power * (0.23 * wrist * cos(theta) + 0.065 * sin(theta)) +
          0.17 * swept * wrist;
        q.setFromEuler(arm[i].rotation.set(twist, -sign * sweep, sign * elevation, 'YZX'));
        arm[i].position.copy(point);
        arm[i].scale.z = 1 - swept * (0.37 + 0.13 * wrist);
        direction.set(sign * step, 0, 0).applyQuaternion(q);
        point.add(direction);
      }
      for (let j = 0; j < tips.length; j++) {
        const bone = tips[j],
          v = j / 6;
        bone.position.copy(arm[12].position);
        bone.scale.copy(arm[12].scale);
        bone.quaternion.copy(arm[12].quaternion);
        const wave = sin(time * (8.1 + v * 1.7) + j * 0.91 + sign * 0.76) + 0.33 * sin(time * 22 + j + sign);
        bone.rotateZ(sign * (0.041 * (1 - v) + 0.021 * wave * (0.59 + fast) + 0.081 * power * cos(phase - v * 0.41)));
        bone.rotateY(sign * ((v - 0.5) * (0.27 * swept + 0.073 * fast - 0.062 * load) + 0.013 * sin(time * 3.9 + j)));
      }
    }
    const fan = clamp(
      0.381 - 0.176 * fast + 0.189 * load + 0.052 * power + 0.035 * flair + 0.012 * sin(2 * time) - 0.32 * swept,
      0.046,
      0.54,
    );
    for (let i = 0; i < tail.bones.length; i++) {
      const v = i / 5.5 - 1;
      tail.bones[i].rotation.set(
        0.018 * sin(time * 5.1 + v * 1.7),
        fan * v + 0.008 * sin(2.14 * time + i * 0.52),
        0.043 * v,
        'YXZ',
      );
    }
    tailRoot.rotation.set(
      0.042 -
        0.042 * swept +
        0.13 * lift +
        0.096 * sensePitch -
        0.13 * flair +
        0.073 * power * sin(phase - 0.98) +
        0.021 * sin(time * 1.91),
      0.125 * roll + 0.034 * senseRoll + 0.016 * sin(1.36 * time),
      -0.18 * roll - 0.056 * senseRoll,
      'YXZ',
    );
    neck.rotation.set(
      -0.37 * lift - 0.035 * sin(1.61 * time),
      0.34 * roll + 0.046 * senseRoll + 0.074 * sin(time * 1.16) * sin(time * 0.77),
      -0.68 * roll,
      'YXZ',
    );
    frame.position.y = -0.031 * power * sin(phase - 0.48) + 0.004 * sin(time * 2.53);
    frame.rotation.x = 0.034 * power * sin(phase - 1.11) + 0.008 * sin(time * 2.53);
  }

  function reset() {
    phase = 0.22;
    power = swept = lift = roll = flair = prevPitch = prevBank = sensePitch = senseRoll = 0;
    update(0, {});
  }

  function dispose() {
    for (const m of [bodyMesh, wingMesh, legMesh, tailMesh, headMesh]) m.geometry.dispose();
    atlasTex.dispose();
    heightMap.dispose();
    material.dispose();
  }

  update(0, {});
  return { root, update, reset, dispose };
}
