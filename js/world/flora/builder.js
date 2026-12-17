// Procedural 3D generator & 2D botanical thumbnail renderer for the creek & North American
// trees, shrubs, pinnate ferns, woodland/meadow flowers, prairie grass, and fungi.
// Leaf silhouettes, crown proportions, pinnate fronds, and flower geometry adapted from ProcThreeTree
// (https://github.com/SamG-Coder/ProcThreeTree, MIT License, Copyright (c) 2026 SamG-Coder and contributors)
// and wired into Nature Studio's bindAir / AgX / wind-sway / shadow pipeline.
import * as THREE from 'three';
import { bindAir } from '../../render/air.js';
import { addShaderHook, injectAfter } from '../../render/hooks.js';
import { setShadows } from '../../render/shadows.js';
import { DEFAULT_GROWTH, MIN_GROWTH, MAX_GROWTH, PLANT_SPECIES, growthToHeight, heightToGrowth } from './catalog.js';
import { buildTreeLabMesh, isTreeLabSpecies } from '../treelab/index.js';

const { sin, cos, PI, sqrt, max, min, pow, round } = Math;
const clamp = (x, a, b) => max(a, min(b, x));

function makeRng(seed) {
  let s = ((seed | 0) * 1664525 + 1013904223) >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// ---- Geometry accumulator (fast single-mesh merge per material) ----

class MeshBuf {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
  }
  get count() {
    return this.pos.length / 3;
  }
  v(x, y, z, nx, ny, nz, u, v, r, g, b) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(r, g, b);
    return this.pos.length / 3 - 1;
  }
  tri(a, b, c) {
    this.idx.push(a, b, c);
  }
  quad(a, b, c, d) {
    this.idx.push(a, b, c, a, c, d);
  }
  // Tapered cylinder / branch segment between two 3D points
  tube(a, b, r0, r1, sides, col0, col1 = col0, uvV0 = 0, uvV1 = 1) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 1e-4) return;
    dir.divideScalar(len);
    const ref = Math.abs(dir.y) < 0.92 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const uAxis = new THREE.Vector3().crossVectors(ref, dir).normalize();
    const vAxis = new THREE.Vector3().crossVectors(dir, uAxis).normalize();
    const base = this.count;
    for (let ring = 0; ring <= 1; ring++) {
      const p = ring ? b : a;
      const r = ring ? r1 : r0;
      const c = ring ? col1 : col0;
      const vCoord = ring ? uvV1 : uvV0;
      for (let i = 0; i <= sides; i++) {
        const ang = (i / sides) * PI * 2;
        const ca = cos(ang),
          sa = sin(ang);
        const nx = uAxis.x * ca + vAxis.x * sa;
        const ny = uAxis.y * ca + vAxis.y * sa;
        const nz = uAxis.z * ca + vAxis.z * sa;
        const shade = 0.86 + 0.14 * ny;
        this.v(
          p.x + nx * r,
          p.y + ny * r,
          p.z + nz * r,
          nx,
          ny,
          nz,
          i / sides,
          vCoord,
          c.r * shade,
          c.g * shade,
          c.b * shade,
        );
      }
    }
    const stride = sides + 1;
    for (let i = 0; i < sides; i++) {
      const i0 = base + i;
      const i1 = base + stride + i;
      this.quad(i0, i0 + 1, i1 + 1, i1);
    }
  }
  // Soft-lit angled foliage spray plane with spherical outward normal
  card(center, fwd, right, up, w, h, c, softNormal = null) {
    const hw = w * 0.5;
    const base = this.count;
    const n = softNormal || up;
    const nx = n.x,
      ny = n.y,
      nz = n.z;
    const p0x = center.x - right.x * hw,
      p0y = center.y - right.y * hw,
      p0z = center.z - right.z * hw;
    const p1x = center.x + right.x * hw,
      p1y = center.y + right.y * hw,
      p1z = center.z + right.z * hw;
    const tipX = fwd.x * h,
      tipY = fwd.y * h,
      tipZ = fwd.z * h;
    const cup = 0.08 * w;
    this.v(p0x, p0y, p0z, nx, ny, nz, 0, 0, c.r * 0.88, c.g * 0.88, c.b * 0.88);
    this.v(p1x, p1y, p1z, nx, ny, nz, 1, 0, c.r * 0.88, c.g * 0.88, c.b * 0.88);
    this.v(p1x + tipX + up.x * cup, p1y + tipY + up.y * cup, p1z + tipZ + up.z * cup, nx, ny, nz, 1, 1, c.r, c.g, c.b);
    this.v(p0x + tipX + up.x * cup, p0y + tipY + up.y * cup, p0z + tipZ + up.z * cup, nx, ny, nz, 0, 1, c.r, c.g, c.b);
    this.quad(base, base + 1, base + 2, base + 3);
  }
  build(computeNormals = false) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setIndex(this.idx);
    if (computeNormals) geo.computeVertexNormals();
    return geo;
  }
}

// ---- Procedural Leaf-Spray & Bark Textures (cached once per species/style, pure JS canvas) ----

const barkCache = new Map();
const sprayCache = new Map();

function getBarkMaterial(style, hexCol) {
  const key = style + ':' + hexCol;
  if (barkCache.has(key)) return barkCache.get(key);
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const cx = cv.getContext('2d');
  const rng = makeRng(key.length * 9173 + style.charCodeAt(0) * 31 + hexCol.charCodeAt(2) * 17);
  cx.fillStyle = style === 'mottled' ? '#ded8c7' : '#c8c4be';
  cx.fillRect(0, 0, S, S);

  if (style === 'mottled') {
    // American Sycamore camo patches: cream white, warm tan, and soft olive-brown plates
    for (let i = 0; i < 42; i++) {
      const x = rng() * S;
      const y = rng() * S;
      const rx = 14 + rng() * 30;
      const ry = 20 + rng() * 44;
      const tone = rng();
      cx.fillStyle =
        tone < 0.36
          ? `rgba(248,244,232,${0.48 + rng() * 0.3})`
          : tone < 0.72
            ? `rgba(132,124,96,${0.32 + rng() * 0.25})`
            : `rgba(92,78,62,${0.28 + rng() * 0.24})`;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          cx.beginPath();
          cx.ellipse(x + ox, y + oy, rx, ry, (rng() - 0.5) * 0.5, 0, PI * 2);
          cx.fill();
        }
      }
    }
  } else if (style === 'peeling') {
    // River Birch horizontal curling cinnamon/cream papery strips + lenticels
    for (let i = 0; i < 90; i++) {
      const x = rng() * S;
      const y = rng() * S;
      const w = 24 + rng() * 68;
      const h = 3 + rng() * 9;
      const light = rng() < 0.45;
      cx.fillStyle = light ? `rgba(246,225,204,${0.25 + rng() * 0.28})` : `rgba(108,58,38,${0.24 + rng() * 0.26})`;
      for (const ox of [-S, 0, S]) {
        if (x + ox + w < 0 || x + ox > S) continue;
        cx.fillRect(x + ox, y, w, h);
      }
    }
  } else if (style === 'shaggy') {
    // Shagbark Hickory bold peeling vertical plates with shadow gaps
    for (let i = 0; i < 120; i++) {
      const x = rng() * S;
      const y = rng() * S;
      const w = 6 + rng() * 14;
      const h = 42 + rng() * 96;
      const dark = rng() < 0.5;
      cx.fillStyle = dark ? `rgba(38,34,30,${0.28 + rng() * 0.26})` : `rgba(232,228,220,${0.18 + rng() * 0.22})`;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          if (x + ox + w < 0 || x + ox > S || y + oy + h < 0 || y + oy > S) continue;
          cx.fillRect(x + ox, y + oy, w, h);
        }
      }
    }
  } else {
    const strips = style === 'smooth' ? 45 : style === 'scaly' ? 140 : style === 'fibrous' ? 240 : 210;
    for (let i = 0; i < strips; i++) {
      const x = rng() * S;
      const y = rng() * S;
      const w =
        style === 'smooth'
          ? 12 + rng() * 28
          : style === 'scaly'
            ? 6 + rng() * 14
            : style === 'fibrous'
              ? 1.8 + rng() * 4.5
              : 2 + rng() * 7;
      const h =
        style === 'smooth'
          ? 3 + rng() * 6
          : style === 'scaly'
            ? 14 + rng() * 28
            : style === 'fibrous'
              ? 55 + rng() * 120
              : 35 + rng() * 90;
      const dark = rng() < 0.55;
      cx.fillStyle = dark
        ? `rgba(48,40,34,${style === 'smooth' ? 0.08 + rng() * 0.1 : 0.16 + rng() * 0.24})`
        : `rgba(245,240,230,${style === 'smooth' ? 0.08 + rng() * 0.1 : 0.1 + rng() * 0.16})`;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          if (x + ox + w < 0 || x + ox > S || y + oy + h < 0 || y + oy > S) continue;
          cx.fillRect(x + ox, y + oy, w, h);
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData.shared = true;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    color: new THREE.Color(hexCol),
    vertexColors: true,
    roughness: style === 'smooth' || style === 'mottled' ? 0.78 : 0.92,
    metalness: 0,
  });
  mat.userData = { role: 'floraBark', kind: 'world', shadow: 'both', shared: true };
  bindAir(mat);
  barkCache.set(key, mat);
  return mat;
}

// Draw one crisp botanical leaf silhouette onto 2D canvas
function drawLeafShape(cx, shape, len, wid, fill, veinCol) {
  cx.beginPath();
  if (shape === 'oak' || shape === 'red-oak') {
    const pointed = shape === 'red-oak';
    const lobes = 4;
    cx.moveTo(0, 0);
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const env = sin(PI * pow(t, 0.72));
      const wave = 0.5 + 0.5 * sin(t * lobes * 2 * PI - 0.8);
      const lobe = pointed ? pow(wave, 1.55) : sqrt(wave);
      cx.lineTo(-wid * (0.36 + 0.64 * lobe) * env, -len * t);
    }
    for (let i = 24; i >= 0; i--) {
      const t = i / 24;
      const env = sin(PI * pow(t, 0.72));
      const wave = 0.5 + 0.5 * sin(t * lobes * 2 * PI - 0.8);
      const lobe = pointed ? pow(wave, 1.55) : sqrt(wave);
      cx.lineTo(wid * (0.36 + 0.64 * lobe) * env, -len * t);
    }
    cx.closePath();
  } else if (shape === 'tulip') {
    cx.moveTo(0, 0);
    cx.bezierCurveTo(-wid * 0.9, -len * 0.08, -wid * 1.15, -len * 0.48, -wid * 0.72, -len * 0.56);
    cx.bezierCurveTo(-wid * 0.92, -len * 0.82, -wid * 0.52, -len * 1.02, -wid * 0.25, -len * 0.96);
    cx.quadraticCurveTo(0, -len * 0.76, wid * 0.25, -len * 0.96);
    cx.bezierCurveTo(wid * 0.52, -len * 1.02, wid * 0.92, -len * 0.82, wid * 0.72, -len * 0.56);
    cx.bezierCurveTo(wid * 1.15, -len * 0.48, wid * 0.9, -len * 0.08, 0, 0);
    cx.closePath();
  } else if (shape === 'maple' || shape === 'sycamore') {
    const broad = shape === 'sycamore' ? 1.18 : 1.0;
    const pts = [
      [0, 0],
      [-0.45 * broad, -0.18],
      [-0.95 * broad, -0.35],
      [-0.52 * broad, -0.45],
      [-0.86 * broad, -0.82],
      [-0.3 * broad, -0.7],
      [0, -1.04],
      [0.3 * broad, -0.7],
      [0.86 * broad, -0.82],
      [0.52 * broad, -0.45],
      [0.95 * broad, -0.35],
      [0.45 * broad, -0.18],
    ];
    cx.moveTo(0, 0);
    for (const [px, py] of pts) cx.lineTo(px * wid, py * len);
    cx.closePath();
  } else if (shape === 'heart') {
    // Eastern Redbud cordate heart-shaped leaf
    cx.moveTo(0, -len * 0.12);
    cx.bezierCurveTo(-wid * 0.55, len * 0.14, -wid * 1.15, -len * 0.32, -wid * 0.78, -len * 0.68);
    cx.quadraticCurveTo(-wid * 0.4, -len * 0.9, 0, -len);
    cx.quadraticCurveTo(wid * 0.4, -len * 0.9, wid * 0.78, -len * 0.68);
    cx.bezierCurveTo(wid * 1.15, -len * 0.32, wid * 0.55, len * 0.14, 0, -len * 0.12);
    cx.closePath();
  } else if (shape === 'willow') {
    // Long slender lance-shaped willow leaf
    const sw = wid * 0.34;
    cx.moveTo(0, 0);
    cx.bezierCurveTo(-sw, -len * 0.25, -sw * 0.9, -len * 0.72, 0, -len * 1.15);
    cx.bezierCurveTo(sw * 0.9, -len * 0.72, sw, -len * 0.25, 0, 0);
    cx.closePath();
  } else if (shape === 'compound') {
    // Shagbark Hickory 5-leaflet compound cluster
    const leaflets = [
      [0, -len * 0.52, 0, len * 0.56, wid * 0.42],
      [-wid * 0.22, -len * 0.44, -0.82, len * 0.44, wid * 0.34],
      [wid * 0.22, -len * 0.44, 0.82, len * 0.44, wid * 0.34],
      [-wid * 0.18, -len * 0.2, -1.08, len * 0.34, wid * 0.28],
      [wid * 0.18, -len * 0.2, 1.08, len * 0.34, wid * 0.28],
    ];
    cx.fillStyle = fill;
    for (const [lx, ly, ang, ll, lw] of leaflets) {
      cx.save();
      cx.translate(lx, ly);
      cx.rotate(ang);
      cx.beginPath();
      cx.moveTo(0, 0);
      cx.bezierCurveTo(-lw, -ll * 0.3, -lw * 0.8, -ll * 0.78, 0, -ll);
      cx.bezierCurveTo(lw * 0.8, -ll * 0.78, lw, -ll * 0.3, 0, 0);
      cx.closePath();
      cx.fill();
      cx.restore();
    }
    cx.strokeStyle = veinCol;
    cx.lineWidth = max(1, wid * 0.06);
    cx.beginPath();
    cx.moveTo(0, 0);
    cx.lineTo(0, -len * 0.95);
    cx.stroke();
    return;
  } else {
    // Beech / Dogwood / Birch / Ovate woodland leaf
    cx.moveTo(0, 0);
    cx.bezierCurveTo(-wid * 0.95, -len * 0.28, -wid * 0.82, -len * 0.78, 0, -len);
    cx.bezierCurveTo(wid * 0.82, -len * 0.78, wid * 0.95, -len * 0.28, 0, 0);
    cx.closePath();
  }
  cx.fillStyle = fill;
  cx.fill();
  cx.strokeStyle = veinCol;
  cx.lineWidth = max(1, wid * 0.07);
  cx.beginPath();
  cx.moveTo(0, 0);
  cx.lineTo(0, -len * 0.88);
  cx.stroke();
}

function getFoliageMaterial(spec) {
  const key = `${spec.leafShape || 'ovate'}:${spec.leaf}:${spec.tips}:${spec.bloom || ''}:${spec.accent || ''}`;
  if (sprayCache.has(key)) return sprayCache.get(key);
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const cx = cv.getContext('2d');
  const rng = makeRng(key.length * 7331 + (spec.id?.charCodeAt(0) || 1) * 97);
  const baseC = new THREE.Color(spec.leaf);
  const tipC = new THREE.Color(spec.tips || spec.leaf);

  if (spec.leafShape === 'needle' || spec.leafShape === 'scale') {
    const isScale = spec.leafShape === 'scale';
    cx.strokeStyle = '#534132';
    cx.lineWidth = 3.2;
    cx.beginPath();
    cx.moveTo(S * 0.5, S * 0.96);
    cx.quadraticCurveTo(S * 0.48, S * 0.52, S * 0.51, S * 0.08);
    cx.stroke();
    const branches = isScale ? 15 : 13;
    for (let b = 0; b < branches; b++) {
      const t = 0.08 + (b / (branches - 1)) * 0.86;
      const y = S * (0.93 - t * 0.82);
      const span = S * ((isScale ? 0.34 : 0.42) * (1 - t * 0.56) * (0.78 + rng() * 0.36));
      for (const side of [-1, 1]) {
        const lift = span * ((isScale ? 0.72 : 0.38) + rng() * 0.22);
        const endX = S * 0.5 + side * span;
        const endY = y - lift;
        cx.strokeStyle = '#513f30';
        cx.lineWidth = 1.6;
        cx.beginPath();
        cx.moveTo(S * 0.5, y);
        cx.quadraticCurveTo(S * 0.5 + side * span * 0.5, y - lift * 0.35, endX, endY);
        cx.stroke();
        const count = isScale ? 18 : 20;
        for (let k = 0; k < count; k++) {
          const u = (k + 0.3 + rng() * 0.4) / count;
          const nx = S * 0.5 + (endX - S * 0.5) * u;
          const ny = y + (endY - y) * u;
          const col = baseC.clone().lerp(tipC, clamp(u * 0.65 + (1 - t) * 0.12 + rng() * 0.25, 0, 1));
          cx.strokeStyle = '#' + col.getHexString();
          cx.lineWidth = isScale ? 3.2 + rng() * 1.4 : 1.9 + rng() * 0.9;
          for (const ns of [-1, 1]) {
            const ang = (side > 0 ? -0.38 : PI + 0.38) + ns * (isScale ? 0.32 : 0.48 + rng() * 0.42);
            const nl = (isScale ? 6 + rng() * 6 : 7 + rng() * 9) * (1 - u * 0.35);
            cx.beginPath();
            cx.moveTo(nx, ny);
            cx.lineTo(nx + cos(ang) * nl, ny + sin(ang) * nl);
            cx.stroke();
          }
        }
      }
    }
  } else if (spec.leafShape === 'pine') {
    // Eastern White Pine: soft radiating 5-needle fascicle bursts along woody shoots
    cx.strokeStyle = '#5e4c3b';
    cx.lineWidth = 3.4;
    cx.beginPath();
    cx.moveTo(S * 0.5, S * 0.95);
    cx.lineTo(S * 0.5, S * 0.2);
    cx.stroke();
    for (let f = 0; f < 16; f++) {
      const fx = S * (0.24 + rng() * 0.52);
      const fy = S * (0.18 + rng() * 0.66);
      const nNeedles = 11;
      for (let n = 0; n < nNeedles; n++) {
        const ang = (n / nNeedles) * PI * 2 + rng() * 0.35;
        const len = 26 + rng() * 24;
        const col = baseC.clone().lerp(tipC, clamp(rng() * 0.85, 0, 1));
        cx.strokeStyle = '#' + col.getHexString();
        cx.lineWidth = 1.65;
        cx.beginPath();
        cx.moveTo(fx, fy);
        cx.lineTo(fx + cos(ang) * len, fy + sin(ang) * len);
        cx.stroke();
      }
    }
  } else {
    // Broadleaf twig spray: woody stem + layered botanical leaves + optional blooms
    cx.strokeStyle = '#5c4938';
    cx.lineWidth = 3.5;
    cx.beginPath();
    cx.moveTo(S * 0.5, S * 0.96);
    cx.quadraticCurveTo(S * 0.48, S * 0.55, S * 0.51, S * 0.14);
    cx.stroke();
    const isWillow = spec.leafShape === 'willow';
    const nLeaves = isWillow ? 18 : spec.leafShape === 'oak' || spec.leafShape === 'tulip' ? 11 : 14;
    for (let i = 0; i < nLeaves; i++) {
      const t = 0.08 + (i / (nLeaves - 1)) * 0.84;
      const side = i === nLeaves - 1 ? 0 : i % 2 === 0 ? -1 : 1;
      const px = S * 0.5 + side * (isWillow ? 5 + rng() * 8 : 8 + rng() * 14);
      const py = S * (0.92 - t * 0.76);
      const ang = side === 0 ? (rng() - 0.5) * 0.25 : side * (isWillow ? 0.28 + rng() * 0.32 : 0.45 + rng() * 0.65);
      const len = S * (isWillow ? 0.34 + rng() * 0.14 : 0.28 + rng() * 0.14) * (1 - 0.16 * t);
      const wid =
        len *
        (spec.leafShape === 'maple' || spec.leafShape === 'tulip' || spec.leafShape === 'sycamore'
          ? 0.58
          : spec.leafShape === 'heart'
            ? 0.62
            : 0.46);
      const col = baseC.clone().lerp(tipC, clamp(t * 0.65 + rng() * 0.35, 0, 1));
      const vein = col.clone().lerp(new THREE.Color(0xdce8a8), 0.32);
      cx.save();
      cx.translate(px, py);
      cx.rotate(ang);
      drawLeafShape(cx, spec.leafShape || 'beech', len, wid, '#' + col.getHexString(), '#' + vein.getHexString());
      cx.restore();
    }
    // Optional flowering bracts / spring blossoms
    if (spec.bloom) {
      const isRedbud = spec.leafShape === 'heart';
      const isDogwood = spec.leafShape === 'dogwood';
      const bCount = isRedbud ? 14 : isDogwood ? 5 : 4;
      for (let i = 0; i < bCount; i++) {
        const bx = S * (0.2 + rng() * 0.6);
        const by = S * (0.16 + rng() * 0.64);
        const br = isRedbud ? 10 + rng() * 6 : isDogwood ? 18 + rng() * 7 : 13 + rng() * 5;
        cx.save();
        cx.translate(bx, by);
        cx.rotate(rng() * PI);
        cx.fillStyle = spec.bloom;
        const petals = isRedbud ? 5 : 4;
        for (let p = 0; p < petals; p++) {
          cx.rotate((PI * 2) / petals);
          cx.beginPath();
          cx.ellipse(0, -br * 0.58, br * 0.42, br * 0.58, 0, 0, PI * 2);
          cx.fill();
        }
        cx.fillStyle = isRedbud ? '#f2a8cf' : '#c8bd44';
        cx.beginPath();
        cx.arc(0, 0, br * 0.22, 0, PI * 2);
        cx.fill();
        cx.restore();
      }
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData.shared = true;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    vertexColors: true,
    side: THREE.DoubleSide,
    alphaTest: 0.42,
    roughness: 0.72,
    metalness: 0,
  });
  mat.userData = { role: 'floraLeaf', kind: 'world', shadow: 'both', shared: true };
  bindAir(mat);
  addShaderHook(
    mat,
    'ns-flora-wind-v1',
    (sh) => {
      injectAfter(
        sh,
        'vertex',
        'begin_vertex',
        `{
          vec4 flW = modelMatrix * vec4( transformed, 1.0 );
          float flFlex = clamp( position.y * 0.14, 0.0, 1.0 );
          float flSway = sin( uNsTime * 1.7 + flW.x * 0.45 + flW.z * 0.35 ) * 0.075
                       + sin( uNsTime * 3.4 + flW.x * 1.2 - flW.z * 0.9 ) * 0.028;
          transformed.x += flSway * ( 0.35 + flFlex );
          transformed.z += flSway * 0.6 * ( 0.35 + flFlex );
        }`,
      );
      injectAfter(
        sh,
        'fragment',
        'lights_physical_pars_fragment',
        `
        void RE_Direct_FloraLeaf(
          const in IncidentLight directLight,
          const in vec3 geometryPosition,
          const in vec3 geometryNormal,
          const in vec3 geometryViewDir,
          const in vec3 geometryClearcoatNormal,
          const in PhysicalMaterial material,
          inout ReflectedLight reflectedLight
        ) {
          float nl = dot( geometryNormal, directLight.direction );
          vec3 diff = material.diffuseColor * RECIPROCAL_PI;
          reflectedLight.directDiffuse += directLight.color * diff * saturate( nl * 0.65 + 0.35 ) * 0.88;
          float back = saturate( 0.32 - nl * 0.68 );
          float glow = pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 3.5 );
          reflectedLight.directDiffuse += directLight.color * diff * vec3( 0.72, 0.95, 0.30 ) * ( back * 0.55 + glow * 0.55 );
          vec3 h = normalize( directLight.direction + geometryViewDir );
          reflectedLight.directSpecular += directLight.color * saturate( abs( nl ) ) * 0.025 * pow( saturate( dot( geometryNormal, h ) ), 14.0 );
        }
        #undef RE_Direct
        #define RE_Direct RE_Direct_FloraLeaf`,
      );
    },
    { order: 5 },
  );
  sprayCache.set(key, mat);
  return mat;
}

let vertexFloraMat = null;
function getVertexFloraMaterial() {
  if (vertexFloraMat) return vertexFloraMat;
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.76,
    metalness: 0,
  });
  mat.userData = { role: 'floraVertex', kind: 'world', shadow: 'both', shared: true };
  bindAir(mat);
  addShaderHook(
    mat,
    'ns-flora-vertex-wind-v1',
    (sh) => {
      injectAfter(
        sh,
        'vertex',
        'begin_vertex',
        `{
          vec4 fvW = modelMatrix * vec4( transformed, 1.0 );
          float fvLift = max( 0.0, position.y );
          float fvSway = sin( uNsTime * 1.65 + fvW.x * 0.6 + fvW.z * 0.5 ) * 0.045;
          transformed.x += fvSway * fvLift;
          transformed.z += fvSway * 0.7 * fvLift;
        }`,
      );
    },
    { order: 5 },
  );
  vertexFloraMat = mat;
  return mat;
}

// ---- 1. Procedural Tree Builder (True Growth Sapling -> Mature Giant) ----

function buildTree(spec, seed, H, age) {
  const rng = makeRng(seed);
  const wood = new MeshBuf();
  const leaves = new MeshBuf();
  const hScale = H / spec.height;
  // Saplings have slender trunks; mature trees thicken & develop buttressed root flare!
  const maturityThick = 0.54 + 0.58 * pow(age, 0.85);
  const rBase = spec.trunkR * hScale * maturityThick;
  const flare = 1.14 + 0.52 * age;
  const barkCol = new THREE.Color(0xffffff);
  const darkBark = new THREE.Color(0xd2cbc2);
  const leafTintA = new THREE.Color(0xf6faf0);
  const leafTintB = new THREE.Color(0xcde0b4);

  const cr = spec.crown;
  const isConiferLike = cr.form === 'conifer' || cr.form === 'pine' || cr.form === 'column';
  const crownCenter = new THREE.Vector3(0, H * (cr.start + 0.34), 0);

  const addFoliageCluster = (tip, dir, size, densityBoost = 1) => {
    const ref = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const side = new THREE.Vector3().crossVectors(ref, dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, side).normalize();
    const baseCount = isConiferLike ? 4 : 5;
    const count = max(3, round((baseCount - 1 + age * 2.4) * densityBoost));
    const softN = tip
      .clone()
      .sub(crownCenter)
      .add(new THREE.Vector3(0, H * 0.14, 0))
      .normalize();
    for (let k = 0; k < count; k++) {
      const ang = (k / count) * PI * 2 + rng() * 0.6;
      const tilt = (rng() - 0.32) * 0.55;
      const f = new THREE.Vector3()
        .copy(dir)
        .multiplyScalar(0.55)
        .addScaledVector(side, cos(ang) * 0.8)
        .addScaledVector(up, sin(ang) * 0.48 + tilt)
        .normalize();
      const rAxis = new THREE.Vector3().crossVectors(f, up).normalize();
      if (rAxis.lengthSq() < 0.01) rAxis.set(1, 0, 0);
      const nAxis = new THREE.Vector3().crossVectors(rAxis, f).normalize();
      const s = size * (0.72 + rng() * 0.42);
      const c = leafTintA.clone().lerp(leafTintB, rng() * 0.55);
      const origin = tip.clone().addScaledVector(f, -s * 0.22);
      leaves.card(origin, f, rAxis, nAxis, s * 0.95, s * 1.08, c, softN);
      leaves.card(origin, f, nAxis, rAxis, s * 0.86, s * 1.0, c.clone().multiplyScalar(0.95), softN);
    }
  };

  if (isConiferLike) {
    const isPine = cr.form === 'pine';
    const isCol = cr.form === 'column';
    const segs = 10;
    let prev = new THREE.Vector3(0, -0.15 * hScale, 0);
    const leanX = (rng() - 0.5) * (isPine ? 0.05 : 0.03);
    const leanZ = (rng() - 0.5) * (isPine ? 0.05 : 0.03);
    const spine = [prev.clone()];
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const next = new THREE.Vector3(leanX * H * t * t, H * t, leanZ * H * t * t);
      const r0 = rBase * pow(1 - (i - 1) / segs, 1.15) * (i === 1 ? flare : 1);
      const r1 = max(0.018 * hScale, rBase * pow(1 - t, 1.15));
      wood.tube(prev, next, r0, r1, i < 4 ? 7 : 5, i === 1 ? darkBark : barkCol, barkCol, (i - 1) * 1.5, i * 1.5);
      spine.push(next.clone());
      prev = next;
    }
    // Dynamic growth: saplings have fewer whorls/tiers, mature giants build lush full tiered spires!
    const maxTiers = cr.tiers || 12;
    const tiers = max(4, round(maxTiers * (0.42 + 0.68 * age)));
    const startFrac = isPine ? cr.start * (0.65 + 0.4 * age) : cr.start;
    for (let tier = 0; tier < tiers; tier++) {
      const u = tiers > 1 ? tier / (tiers - 1) : 0.5;
      const hFrac = startFrac + u * (0.96 - startFrac);
      const idxF = hFrac * segs;
      const i0 = min(segs - 1, Math.floor(idxF));
      const basePos = spine[i0].clone().lerp(spine[i0 + 1], idxF - i0);
      const profile = isCol
        ? sin(PI * (0.15 + u * 0.82)) * 0.85 + 0.25
        : isPine
          ? (0.55 + 0.55 * sin(PI * (0.2 + u * 0.78))) * (1 - u * 0.45)
          : pow(1 - u * 0.88, 0.85);
      const reach = H * cr.spread * (0.72 + 0.34 * age) * profile * (0.85 + rng() * 0.3);
      const bCount = max(3, round((isPine ? 4 : 5) + (1 - u) * (1.8 + 1.8 * age)));
      const phase = tier * 2.39996 + rng() * 0.3;
      for (let b = 0; b < bCount; b++) {
        const ang = phase + (b / bCount) * PI * 2 + (rng() - 0.5) * 0.28;
        const dx = cos(ang),
          dz = sin(ang);
        const dropMid = isCol ? reach * 0.25 : -reach * cr.droop * 0.45;
        const dropTip = isCol ? reach * 0.52 : -reach * cr.droop * 0.22 + reach * (isPine ? 0.16 : 0.08 * u);
        const mid = basePos.clone().add(new THREE.Vector3(dx * reach * 0.55, dropMid, dz * reach * 0.55));
        const tip = basePos.clone().add(new THREE.Vector3(dx * reach, dropTip, dz * reach));
        const br = max(0.014 * hScale, rBase * 0.22 * (1 - u * 0.65));
        wood.tube(basePos, mid, br, br * 0.55, 4, barkCol);
        wood.tube(mid, tip, br * 0.55, br * 0.22, 4, barkCol);
        const dir = new THREE.Vector3().subVectors(tip, mid).normalize();
        const sz = (1.08 - 0.32 * u) * (H / 16) * (0.85 + 0.25 * age);
        if (!isPine) addFoliageCluster(basePos.clone().lerp(mid, 0.55), dir, sz * 0.9);
        addFoliageCluster(mid.clone().lerp(tip, 0.45), dir, sz * (isPine ? 1.15 : 1.0));
        addFoliageCluster(tip, dir, sz * (isPine ? 1.08 : 0.88));
      }
    }
    addFoliageCluster(spine[segs], new THREE.Vector3(0, 1, 0), 1.15 * (H / 16));
  } else {
    // Broadleaf species: sapling (fewer levels, narrow upward shoots) -> mature giant (full tiered limbs & wide crown!)
    const effLevels = age < 0.26 ? max(1, (cr.levels || 3) - 1) : cr.levels || 3;
    const spreadGrow = 0.66 + 0.4 * age;
    const isWeeping = cr.form === 'weeping';
    const isMulti = cr.form === 'multi';

    const growBranch = (origin, dir, len, r, depth) => {
      const segs = depth === 0 ? 3 : 2;
      let p = origin.clone();
      let d = dir.clone().normalize();
      for (let s = 1; s <= segs; s++) {
        const f = s / segs;
        const r0 = r * (1 - ((s - 1) / segs) * 0.38);
        const r1 = r * (1 - f * 0.38);
        d.y += (depth === 0 ? 0.08 * cr.fork : -cr.droop * (0.24 + 0.22 * age)) * 0.42;
        d.x += (rng() - 0.5) * 0.16;
        d.z += (rng() - 0.5) * 0.16;
        d.normalize();
        const next = p.clone().addScaledVector(d, len / segs);
        wood.tube(p, next, r0, r1, depth === 0 ? 5 : 4, barkCol);
        p = next;
        if (depth >= 1 && s === segs - 1) {
          addFoliageCluster(p, d, H * (0.135 + 0.025 * age) * (depth === 1 ? 1.04 : 0.92));
        }
      }
      if (depth >= effLevels - 1) {
        addFoliageCluster(p, d, H * (0.145 + 0.03 * age));
        // Weeping Willow hanging curtain tendrils!
        if (isWeeping) {
          const curtains = age < 0.35 ? 1 : 2;
          for (let c = 0; c < curtains; c++) {
            const drop = H * (0.18 + 0.26 * age) * (0.7 + rng() * 0.5);
            const wx = (rng() - 0.5) * H * 0.08;
            const wz = (rng() - 0.5) * H * 0.08;
            const mid = p.clone().add(new THREE.Vector3(wx * 0.5, -drop * 0.5, wz * 0.5));
            const bot = p.clone().add(new THREE.Vector3(wx, -drop, wz));
            wood.tube(p, mid, max(0.01, r * 0.35), max(0.006, r * 0.18), 3, barkCol);
            addFoliageCluster(mid, new THREE.Vector3(0, -1, 0), H * 0.13, 0.75);
            addFoliageCluster(bot, new THREE.Vector3(0, -1, 0), H * 0.12, 0.7);
          }
        }
        return;
      }
      const kids = depth === 0 ? (age < 0.3 ? 2 : 3) : 2;
      const baseAng = rng() * PI * 2;
      for (let k = 0; k < kids; k++) {
        const ang = baseAng + (k / kids) * PI * 2 + (rng() - 0.5) * 0.5;
        const out = (0.42 + rng() * 0.35) * spreadGrow;
        const nd = d
          .clone()
          .add(
            new THREE.Vector3(
              cos(ang) * out * cr.spread,
              0.25 * cr.fork - cr.droop * (0.2 + 0.2 * age),
              sin(ang) * out * cr.spread,
            ),
          )
          .normalize();
        growBranch(p, nd, len * (0.64 + rng() * 0.16), r * 0.58, depth + 1);
      }
    };

    const buildTrunkAndCrown = (baseOff, leanDir, trunkScale, hMul, branchMul) => {
      const myH = H * hMul;
      const trunkTop = myH * cr.start;
      const trunkSegs = 4;
      let cur = baseOff.clone();
      let curDir = leanDir.clone().normalize();
      const tr = rBase * trunkScale;
      for (let i = 1; i <= trunkSegs; i++) {
        const t = i / trunkSegs;
        const stepLen = trunkTop / trunkSegs;
        const next = cur.clone().addScaledVector(curDir, stepLen);
        const r0 = tr * (i === 1 ? flare : 1 - (i - 1) * 0.08);
        const r1 = tr * (1 - t * 0.24);
        wood.tube(cur, next, r0, r1, 7, i === 1 ? darkBark : barkCol, barkCol, (i - 1) * 1.4, i * 1.4);
        cur = next;
        curDir.x += (rng() - 0.5) * 0.08;
        curDir.z += (rng() - 0.5) * 0.08;
        curDir.normalize();
      }
      const rawMain = (cr.branches || 6) * branchMul;
      const mainCount = max(3, round(rawMain * (0.5 + 0.58 * age)));
      const phase = rng() * PI * 2;
      for (let i = 0; i < mainCount; i++) {
        const ang = phase + (i / mainCount) * PI * 2 + (rng() - 0.5) * 0.35;
        const lowTier = i % 2 === 0;
        const reach = (lowTier ? cr.lower : cr.upper) * cr.spread * spreadGrow;
        const rise = (lowTier ? 0.46 : 0.78) * cr.fork * (1.22 - 0.26 * age);
        const d = new THREE.Vector3(cos(ang) * reach, rise, sin(ang) * reach).normalize();
        const bLen = myH * (lowTier ? 0.35 : 0.41) * (0.85 + rng() * 0.24);
        growBranch(cur.clone().add(new THREE.Vector3(0, lowTier ? -myH * 0.04 : myH * 0.02, 0)), d, bLen, tr * 0.56, 0);
      }
      growBranch(
        cur,
        new THREE.Vector3((rng() - 0.5) * 0.15, 1, (rng() - 0.5) * 0.15).normalize(),
        myH * 0.44,
        tr * 0.58,
        0,
      );
    };

    if (isMulti) {
      // River Birch graceful 2-3 clustered leaning stems
      const stems = age < 0.32 ? 2 : 3;
      for (let s = 0; s < stems; s++) {
        const a = (s / stems) * PI * 2 + rng() * 0.6;
        const tilt = 0.14 + rng() * 0.1;
        buildTrunkAndCrown(
          new THREE.Vector3(cos(a) * rBase * 0.45, -0.12 * hScale, sin(a) * rBase * 0.45),
          new THREE.Vector3(cos(a) * tilt, 1, sin(a) * tilt),
          0.74 - s * 0.06,
          0.92 + (s === 0 ? 0.08 : -0.06 * s),
          0.62,
        );
      }
    } else {
      buildTrunkAndCrown(
        new THREE.Vector3(0, -0.15 * hScale, 0),
        new THREE.Vector3((rng() - 0.5) * 0.06, 1, (rng() - 0.5) * 0.06),
        1,
        1,
        1,
      );
    }
  }

  const group = new THREE.Group();
  const barkMesh = new THREE.Mesh(wood.build(), getBarkMaterial(spec.barkStyle, spec.bark));
  const leafMesh = new THREE.Mesh(leaves.build(), getFoliageMaterial(spec));
  group.add(barkMesh, leafMesh);
  setShadows(group);
  return group;
}

// ---- 2. Multi-Stem Woodland Shrub Builder ----

function buildShrub(spec, seed, H, age) {
  const rng = makeRng(seed);
  const wood = new MeshBuf();
  const leaves = new MeshBuf();
  const accents = new MeshBuf();
  const hScale = H / spec.height;
  const barkCol = new THREE.Color(0xffffff);
  const accentCol = new THREE.Color(spec.accent || 0xffffff);
  const leafTint = new THREE.Color(0xf4fae8);

  const stems = max(4, round((spec.stems || 9) * (0.48 + 0.62 * age)));
  for (let i = 0; i < stems; i++) {
    const ang = (i / stems) * PI * 2 + (rng() - 0.5) * 0.4;
    const len = H * (0.65 + rng() * 0.42);
    const lean = (0.32 + rng() * 0.45) * spec.spread * (0.76 + 0.3 * age);
    const p0 = new THREE.Vector3(cos(ang) * 0.06 * hScale, -0.04, sin(ang) * 0.06 * hScale);
    const p1 = new THREE.Vector3(cos(ang) * len * lean * 0.42, len * 0.55, sin(ang) * len * lean * 0.42);
    const p2 = new THREE.Vector3(cos(ang) * len * lean * 0.78, len * 0.92, sin(ang) * len * lean * 0.78);
    wood.tube(p0, p1, 0.024 * hScale, 0.014 * hScale, 4, barkCol);
    wood.tube(p1, p2, 0.014 * hScale, 0.007 * hScale, 4, barkCol);

    const sprayCount = age < 0.35 ? 3 : 4;
    for (let k = 0; k < sprayCount; k++) {
      const origin = k < 2 ? p1.clone().lerp(p2, 0.45 + rng() * 0.35) : p2.clone();
      const sa = ang + (rng() - 0.5) * 1.4;
      const fwd = new THREE.Vector3(cos(sa), 0.35 + rng() * 0.5, sin(sa)).normalize();
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
      const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
      const sz = (0.55 + rng() * 0.28) * hScale;
      const c = leafTint.clone().multiplyScalar(0.86 + rng() * 0.18);
      const softN = origin
        .clone()
        .sub(new THREE.Vector3(0, H * 0.35, 0))
        .add(new THREE.Vector3(0, H * 0.3, 0))
        .normalize();
      leaves.card(origin, fwd, right, up, sz, sz * 1.08, c, softN);
      leaves.card(origin, fwd, up, right, sz * 0.9, sz, c.clone().multiplyScalar(0.95), softN);
    }

    if (spec.accentKind === 'berries') {
      for (let b = 0; b < 3; b++) {
        const bp = p1.clone().lerp(p2, 0.35 + rng() * 0.55);
        bp.x += (rng() - 0.5) * 0.14 * hScale;
        bp.z += (rng() - 0.5) * 0.14 * hScale;
        accents.tube(
          bp,
          bp.clone().add(new THREE.Vector3(0, 0.044 * hScale, 0)),
          0.026 * hScale,
          0.022 * hScale,
          5,
          accentCol,
        );
      }
    } else if (spec.accentKind === 'umbel') {
      const up = new THREE.Vector3(0, 1, 0);
      const fwd = new THREE.Vector3(cos(ang), 0.15, sin(ang)).normalize();
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
      const top = p2.clone().add(new THREE.Vector3(0, 0.08 * hScale, 0));
      const sz = 0.24 * hScale;
      accents.card(top, fwd, right, up, sz, sz, accentCol);
      accents.card(
        top.clone().add(new THREE.Vector3(0, 0.03 * hScale, 0)),
        right,
        fwd,
        up,
        sz * 0.85,
        sz * 0.85,
        accentCol,
      );
    } else if (spec.accentKind === 'blossom') {
      for (let b = 0; b < 3; b++) {
        const bp = p1.clone().lerp(p2, 0.45 + rng() * 0.55);
        const sa = ang + b * 2.1;
        const fwd = new THREE.Vector3(cos(sa), 0.35, sin(sa)).normalize();
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
        const up = new THREE.Vector3(0, 1, 0);
        const sz = 0.2 * hScale;
        accents.card(bp, fwd, right, up, sz, sz * 1.1, accentCol);
        accents.card(bp, right, fwd, up, sz * 0.9, sz, accentCol);
      }
    }
  }

  const group = new THREE.Group();
  group.add(
    new THREE.Mesh(wood.build(), getBarkMaterial('fine', spec.bark)),
    new THREE.Mesh(leaves.build(), getFoliageMaterial({ ...spec, leafShape: 'beech' })),
  );
  if (accents.count > 0) group.add(new THREE.Mesh(accents.build(true), getVertexFloraMaterial()));
  setShadows(group);
  return group;
}

// ---- 3. Arching Pinnate Fern Builder ----

export function buildFernGeometry(opts = {}) {
  const {
    height = 0.72,
    spread = 1.12,
    fronds = 13,
    pairs = 11,
    leaf = '#265d34',
    tips = '#659e44',
    vase = 0.45,
    stemColor = null,
    fertile = null,
    broadPinna = false,
    seed = 7,
  } = opts;
  const rng = makeRng(seed);
  const buf = new MeshBuf();
  const baseC = new THREE.Color(leaf);
  const tipC = new THREE.Color(tips);
  const stemC = stemColor ? new THREE.Color(stemColor) : baseC.clone().multiplyScalar(0.55);

  for (let f = 0; f < fronds; f++) {
    const a = f * 2.39996 + (rng() - 0.5) * 0.25;
    const len = height * spread * (0.78 + rng() * 0.36);
    const lift = height * (0.72 + rng() * 0.35);
    const dx = cos(a),
      dz = sin(a);
    const rx = -dz,
      rz = dx;

    const pt = (t) => {
      const arch = sin(t * PI * (0.82 - vase * 0.22));
      const r = len * pow(t, 0.92) * (1 - vase * 0.28 * (1 - t));
      const y = max(0.02, lift * (vase * t + (1 - vase) * arch * 0.95));
      return new THREE.Vector3(dx * r, y, dz * r);
    };

    let prev = new THREE.Vector3(dx * 0.02, 0.01, dz * 0.02);
    for (let s = 1; s <= 4; s++) {
      const next = pt(s / 4);
      buf.tube(prev, next, 0.008 * (1.2 - s * 0.2), 0.004 * (1.1 - s * 0.18), 3, stemC);
      prev = next;
    }

    for (let p = 0; p < pairs; p++) {
      const t = 0.16 + (p / max(1, pairs - 1)) * 0.8;
      const root = pt(t);
      const env = sin(PI * pow((t - 0.1) / 0.92, 0.72));
      const pinLen = len * (broadPinna ? 0.26 : 0.175) * max(0.22, env);
      const pinW = pinLen * (broadPinna ? 0.56 : 0.34);
      const col = baseC.clone().lerp(tipC, t * 0.75 + rng() * 0.15);
      for (const side of [-1, 1]) {
        const px = rx * side * 0.88 + dx * 0.45;
        const pz = rz * side * 0.88 + dz * 0.45;
        const base = buf.count;
        const tipX = root.x + px * pinLen;
        const tipY = root.y + 0.015 * env - 0.02 * t;
        const tipZ = root.z + pz * pinLen;
        const midX = (root.x + tipX) * 0.5;
        const midY = (root.y + tipY) * 0.5 + 0.012;
        const midZ = (root.z + tipZ) * 0.5;
        buf.v(root.x, root.y, root.z, 0, 1, 0, 0, 0, col.r * 0.8, col.g * 0.8, col.b * 0.8);
        buf.v(midX - dx * pinW * 0.5, midY, midZ - dz * pinW * 0.5, 0, 1, 0, 0.5, 0, col.r, col.g, col.b);
        buf.v(midX + dx * pinW * 0.5, midY, midZ + dz * pinW * 0.5, 0, 1, 0, 0.5, 1, col.r, col.g, col.b);
        buf.v(tipX, tipY, tipZ, px * 0.25, 0.95, pz * 0.25, 1, 0.5, col.r * 1.1, col.g * 1.1, col.b * 1.1);
        buf.tri(base, base + 1, base + 2);
        buf.tri(base + 1, base + 3, base + 2);
      }
    }
  }

  // Cinnamon Fern central fertile cinnamon-bronze spikes
  if (fertile) {
    const fCol = new THREE.Color(fertile);
    const fTip = fCol.clone().multiplyScalar(1.25);
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1 + rng() * 0.5;
      const p0 = new THREE.Vector3(cos(a) * 0.03, 0.01, sin(a) * 0.03);
      const p1 = new THREE.Vector3(cos(a) * height * 0.08, height * (0.72 + rng() * 0.14), sin(a) * height * 0.08);
      const pMid = p0.clone().lerp(p1, 0.52);
      buf.tube(p0, pMid, 0.014 * height, 0.012 * height, 4, stemC);
      buf.tube(pMid, p1, 0.024 * height, 0.008 * height, 5, fCol, fTip);
    }
  }

  return buf.build(true);
}

function buildFern(spec, seed, H, age) {
  const geo = buildFernGeometry({
    height: H,
    spread: spec.spread,
    fronds: max(5, round(spec.fronds * (0.48 + 0.62 * age))),
    pairs: max(5, round(spec.pairs * (0.62 + 0.45 * age))),
    leaf: spec.leaf,
    tips: spec.tips,
    vase: spec.vase,
    stemColor: spec.stemColor,
    fertile: spec.fertile,
    broadPinna: spec.broadPinna,
    seed,
  });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, getVertexFloraMaterial()));
  setShadows(group);
  return group;
}

// ---- 4. Woodland & Meadow Wildflowers + Native Prairie Grass Builder ----

export function buildWildflowerGeometry(opts = {}) {
  const {
    height = 0.48,
    leaf = '#3a6c2d',
    petalA = '#fffbf0',
    petalB = '#9e7be6',
    center = '#f2b729',
    clusters = 7,
    flowerForm = 'trillium',
    seed = 19,
  } = opts;
  const rng = makeRng(seed);
  const buf = new MeshBuf();
  const leafC = new THREE.Color(leaf);
  const stemC = leafC.clone().multiplyScalar(0.76);
  const colA = new THREE.Color(petalA);
  const colB = new THREE.Color(petalB);
  const discC = new THREE.Color(center);
  const hUnit = height / 0.55;

  if (flowerForm === 'grass') {
    // Little Bluestem clumping blue-green arching blades + warm coppery seed plumes
    const blades = max(18, clusters * 3);
    for (let i = 0; i < blades; i++) {
      const a = i * 2.39996 + (rng() - 0.5) * 0.45;
      const rad = (0.02 + rng() * 0.14) * hUnit;
      const len = height * (0.65 + rng() * 0.45);
      const arch = 0.32 + rng() * 0.46;
      const dx = cos(a),
        dz = sin(a);
      const rx = -dz,
        rz = dx;
      const w = 0.016 * hUnit;
      const p0 = new THREE.Vector3(dx * rad, 0, dz * rad);
      const p1 = new THREE.Vector3(dx * (rad + len * arch * 0.55), len * 0.56, dz * (rad + len * arch * 0.55));
      const p2 = new THREE.Vector3(dx * (rad + len * arch), len * 0.86, dz * (rad + len * arch));
      const c0 = leafC.clone().multiplyScalar(0.84 + rng() * 0.25);
      const c1 = i % 3 === 0 ? colA : leafC.clone().lerp(colA, 0.35 + rng() * 0.35);
      const base = buf.count;
      buf.v(p0.x - rx * w, p0.y, p0.z - rz * w, 0, 1, 0, 0, 0, c0.r, c0.g, c0.b);
      buf.v(p0.x + rx * w, p0.y, p0.z + rz * w, 0, 1, 0, 1, 0, c0.r, c0.g, c0.b);
      buf.v(p1.x + rx * w * 0.65, p1.y, p1.z + rz * w * 0.65, 0, 1, 0, 1, 0.5, c0.r, c0.g, c0.b);
      buf.v(p1.x - rx * w * 0.65, p1.y, p1.z - rz * w * 0.65, 0, 1, 0, 0, 0.5, c0.r, c0.g, c0.b);
      buf.v(p2.x, p2.y, p2.z, dx * 0.3, 0.9, dz * 0.3, 0.5, 1, c1.r, c1.g, c1.b);
      buf.quad(base, base + 1, base + 2, base + 3);
      buf.tri(base + 3, base + 2, base + 4);
      if (i % 5 === 0) {
        const seedTop = p2.clone().add(new THREE.Vector3(dx * 0.08 * hUnit, 0.16 * height, dz * 0.08 * hUnit));
        buf.tube(p2, seedTop, 0.008 * hUnit, 0.015 * hUnit, 4, colA, colB);
      }
    }
    return buf.build(true);
  }

  for (let i = 0; i < clusters; i++) {
    const ang = i * 2.39996 + rng() * 0.5;
    const rad = i === 0 ? 0.02 : (0.1 + rng() * 0.32) * hUnit;
    const ox = cos(ang) * rad;
    const oz = sin(ang) * rad;
    const h = height * (0.72 + rng() * 0.36);
    const p0 = new THREE.Vector3(ox, 0, oz);
    const pTop = new THREE.Vector3(ox + (rng() - 0.5) * 0.09 * hUnit, h, oz + (rng() - 0.5) * 0.09 * hUnit);
    buf.tube(p0, pTop, 0.009 * hUnit, 0.005 * hUnit, 4, stemC);

    const isTrillium = flowerForm === 'trillium';
    const leafY = p0.clone().lerp(pTop, isTrillium ? 0.72 : 0.42);
    const lCount = isTrillium ? 3 : 4;
    for (let l = 0; l < lCount; l++) {
      const la = ang + (l / lCount) * PI * 2;
      const fwd = new THREE.Vector3(cos(la), 0.22, sin(la)).normalize();
      const side = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
      const up = new THREE.Vector3(0, 1, 0);
      const lLen = (isTrillium ? 0.15 : 0.13) * hUnit;
      const lWid = lLen * (isTrillium ? 0.72 : 0.34);
      buf.card(leafY, fwd, side, up, lWid, lLen, leafC);
    }

    if (flowerForm === 'plume') {
      // Canada Goldenrod arching feathery golden plumes
      for (let s = 0; s < 5; s++) {
        const sa = ang + (s / 5) * PI * 2;
        const fDir = new THREE.Vector3(cos(sa) * 0.65, 0.55 - s * 0.06, sin(sa) * 0.65).normalize();
        const tip = pTop.clone().addScaledVector(fDir, (0.16 - s * 0.018) * hUnit);
        buf.tube(pTop, tip, 0.026 * hUnit, 0.008 * hUnit, 5, colA, colB);
      }
    } else if (flowerForm === 'umbel') {
      // Swamp Milkweed rounded dome umbel of rosy florets
      for (let f = 0; f < 7; f++) {
        const fa = (f / 7) * PI * 2 + rng() * 0.4;
        const fr = (f === 0 ? 0 : 0.048) * hUnit;
        const fp = pTop.clone().add(new THREE.Vector3(cos(fa) * fr, (f === 0 ? 0.036 : 0.016) * hUnit, sin(fa) * fr));
        buf.tube(
          fp,
          fp.clone().add(new THREE.Vector3(0, 0.032 * hUnit, 0)),
          0.028 * hUnit,
          0.018 * hUnit,
          5,
          f % 2 ? colB : colA,
          discC,
        );
      }
    } else if (flowerForm === 'starburst') {
      // Wild Bergamot mop-head lavender starburst petals
      for (let p = 0; p < 12; p++) {
        const pa = ang + (p / 12) * PI * 2;
        const lift = 0.25 + (p % 3) * 0.25;
        const fwd = new THREE.Vector3(cos(pa), lift, sin(pa)).normalize();
        const side = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
        const up = new THREE.Vector3(0, 1, 0);
        buf.card(pTop, fwd, side, up, 0.026 * hUnit, 0.095 * hUnit, p % 2 ? colB : colA);
      }
      buf.tube(pTop, pTop.clone().add(new THREE.Vector3(0, 0.028 * hUnit, 0)), 0.024 * hUnit, 0.016 * hUnit, 5, discC);
    } else {
      // Trillium (3 snowy petals) or Daisy (Aster / Black-Eyed Susan radiating rays + cone disc)
      const pCount = isTrillium ? 3 : 10;
      const pCol = i % 2 === 0 ? colA : colB;
      const pLen = (isTrillium ? 0.095 : 0.075) * hUnit;
      const pWid = pLen * (isTrillium ? 0.64 : 0.3);
      for (let p = 0; p < pCount; p++) {
        const pa = ang + (p / pCount) * PI * 2 + 0.4;
        const fwd = new THREE.Vector3(cos(pa), isTrillium ? 0.34 : 0.1, sin(pa)).normalize();
        const side = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
        const up = new THREE.Vector3(0, 1, 0);
        buf.card(pTop, fwd, side, up, pWid, pLen, pCol);
      }
      const discH = (isTrillium ? 0.02 : 0.032) * hUnit;
      const discR = (isTrillium ? 0.02 : 0.028) * hUnit;
      buf.tube(
        pTop.clone().add(new THREE.Vector3(0, -0.004, 0)),
        pTop.clone().add(new THREE.Vector3(0, discH, 0)),
        discR,
        discR * 0.6,
        6,
        discC,
      );
    }
  }
  return buf.build(true);
}

function buildWildflowers(spec, seed, H, age) {
  const geo = buildWildflowerGeometry({
    height: H,
    leaf: spec.leaf,
    petalA: spec.petalA,
    petalB: spec.petalB,
    center: spec.center,
    clusters: max(4, round((spec.clusters || 8) * (0.48 + 0.68 * age))),
    flowerForm: spec.flowerForm || 'trillium',
    seed,
  });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, getVertexFloraMaterial()));
  setShadows(group);
  return group;
}

// ---- 5. Woodland Fungi Cluster Builder ----

function buildFungi(spec, seed, H, age) {
  const rng = makeRng(seed);
  const buf = new MeshBuf();
  const capA = new THREE.Color(spec.capA);
  const capB = new THREE.Color(spec.capB);
  const stemC = new THREE.Color(spec.stem);
  const hScale = H / spec.height;
  const count = max(4, round(9 * (0.48 + 0.72 * age)));

  if (spec.fungiForm === 'shelf') {
    // Tiered oyster & turkey-tail woodland rosette shelves
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996 + rng() * 0.4;
      const tierY = (0.04 + (i / count) * 0.85) * H;
      const rad = (0.08 + rng() * 0.16) * hScale;
      const ox = cos(a) * rad * 0.35;
      const oz = sin(a) * rad * 0.35;
      const fwd = new THREE.Vector3(cos(a), 0.08 + rng() * 0.1, sin(a)).normalize();
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
      const up = new THREE.Vector3(0, 1, 0);
      const col = i % 2 === 0 ? capA : capB;
      buf.card(new THREE.Vector3(ox, tierY, oz), fwd, right, up, rad * 1.4, rad * 1.25, col);
      buf.tube(new THREE.Vector3(0, 0, 0), new THREE.Vector3(ox, tierY, oz), 0.02 * hScale, 0.015 * hScale, 4, stemC);
    }
  } else {
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996 + rng() * 0.4;
      const rad = i === 0 ? 0.01 : (0.06 + rng() * 0.24) * hScale;
      const h = H * (0.45 + rng() * 0.72);
      const capR = h * (0.46 + rng() * 0.24);
      const ox = cos(a) * rad,
        oz = sin(a) * rad;
      const leanX = cos(a) * h * 0.22,
        leanZ = sin(a) * h * 0.22;
      const p0 = new THREE.Vector3(ox, -0.01, oz);
      const p1 = new THREE.Vector3(ox + leanX, h, oz + leanZ);
      buf.tube(p0, p1, capR * 0.26, capR * 0.18, 6, stemC);
      const col = i % 3 === 0 ? capB : capA;
      const rim = p1.clone().add(new THREE.Vector3(0, capR * 0.14, 0));
      const crown = p1.clone().add(new THREE.Vector3(0, capR * 0.38, 0));
      buf.tube(p1, rim, capR * 0.25, capR, 8, stemC.clone().lerp(col, 0.5), col);
      buf.tube(rim, crown, capR, capR * 0.22, 8, col, col.clone().multiplyScalar(1.12));
    }
  }
  const group = new THREE.Group();
  group.add(new THREE.Mesh(buf.build(true), getVertexFloraMaterial()));
  setShadows(group);
  return group;
}

// ---- Public 3D Entry Point (backward compatible with { scale }, native { growth }) ----

export function buildPlantMesh(
  speciesId,
  { seed = 1, scale = null, growth = null, preview = false, worldPos = null, onReady = null } = {},
) {
  const spec = PLANT_SPECIES[speciesId];
  if (!spec) throw new Error(`flora: unknown species "${speciesId}"`);
  let g, H;
  if (growth != null) {
    g = clamp(growth, MIN_GROWTH, MAX_GROWTH);
    H = growthToHeight(spec, g);
  } else if (scale != null) {
    H = spec.height * scale;
    g = heightToGrowth(spec, H);
  } else {
    g = DEFAULT_GROWTH;
    H = growthToHeight(spec, g);
  }
  const age = clamp((g - MIN_GROWTH) / (MAX_GROWTH - MIN_GROWTH), 0, 1);

  if (isTreeLabSpecies(speciesId)) {
    return buildTreeLabMesh(speciesId, { seed, growth: g, targetHeight: H, preview, worldPos, onReady });
  }
  if (spec.group === 'tree') return buildTree(spec, seed, H, age);
  if (spec.group === 'shrub') return buildShrub(spec, seed, H, age);
  if (spec.group === 'fern') return buildFern(spec, seed, H, age);
  if (spec.group === 'flower') return buildWildflowers(spec, seed, H, age);
  return buildFungi(spec, seed, H, age);
}

// ---- 6. Crisp Procedural 2D Botanical Thumbnails (lazy cached per species & brush!) ----

const thumbCache = new Map();

function drawThumbBackdrop(cx, W, H, tint = '#352e26') {
  const bg = cx.createRadialGradient(W * 0.5, H * 0.42, 6, W * 0.5, H * 0.5, W * 0.72);
  bg.addColorStop(0, tint);
  bg.addColorStop(1, '#1d1914');
  cx.fillStyle = bg;
  cx.fillRect(0, 0, W, H);
  // Subtle mossy earth arc at bottom
  cx.fillStyle = 'rgba(72, 92, 54, 0.28)';
  cx.beginPath();
  cx.ellipse(W * 0.5, H * 0.94, W * 0.46, H * 0.14, 0, 0, PI * 2);
  cx.fill();
}

function drawMiniTree(cx, spec, x, baseY, h, rng) {
  const form = spec.crown?.form || 'dome';
  const leaf = spec.leaf || '#3e6d2c';
  const tips = spec.tips || '#78a346';
  const bark = spec.bark || '#7a6c5d';

  if (form === 'conifer' || form === 'pine' || form === 'column') {
    cx.strokeStyle = bark;
    cx.lineWidth = max(2, h * 0.075);
    cx.lineCap = 'round';
    cx.beginPath();
    cx.moveTo(x, baseY);
    cx.lineTo(x, baseY - h * 0.88);
    cx.stroke();
    const tiers = form === 'pine' ? 5 : 8;
    const start = form === 'pine' ? 0.36 : 0.14;
    for (let i = 0; i < tiers; i++) {
      const u = i / (tiers - 1);
      const y = baseY - h * (start + u * (0.86 - start));
      const w =
        h *
        (form === 'column'
          ? 0.2 * (1 - u * 0.45)
          : form === 'pine'
            ? 0.36 * (0.75 + 0.35 * sin(u * PI))
            : 0.42 * (1 - u * 0.78));
      cx.fillStyle = i % 2 === 0 ? leaf : tips;
      cx.beginPath();
      cx.moveTo(x, y - h * 0.12);
      cx.lineTo(x - w, y + (form === 'column' ? -h * 0.04 : h * 0.06));
      cx.lineTo(x + w, y + (form === 'column' ? -h * 0.04 : h * 0.06));
      cx.closePath();
      cx.fill();
    }
    return;
  }

  // Broadleaf trunk(s)
  cx.strokeStyle = bark;
  cx.lineCap = 'round';
  const trunks = form === 'multi' ? [-0.14, 0, 0.13] : [0];
  for (const lean of trunks) {
    cx.lineWidth = max(2, h * (form === 'multi' ? 0.055 : 0.085));
    cx.beginPath();
    cx.moveTo(x + lean * h * 0.25, baseY);
    cx.quadraticCurveTo(x + lean * h * 0.5, baseY - h * 0.26, x + lean * h * 0.85, baseY - h * 0.46);
    cx.stroke();
    if (spec.barkStyle === 'mottled') {
      cx.strokeStyle = '#ece6d6';
      cx.lineWidth = max(1.2, h * 0.045);
      cx.beginPath();
      cx.moveTo(x, baseY - h * 0.22);
      cx.lineTo(x, baseY - h * 0.44);
      cx.stroke();
      cx.strokeStyle = bark;
    }
  }

  // Crown canopy clouds matched to crown architecture
  const cy = baseY - h * (form === 'tall' ? 0.64 : form === 'layered' ? 0.56 : 0.6);
  const rx = h * (form === 'tall' ? 0.28 : form === 'weeping' || form === 'layered' || form === 'dome' ? 0.46 : 0.38);
  const ry = h * (form === 'tall' ? 0.34 : form === 'layered' ? 0.26 : 0.32);

  // Dark leaf base puffs
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * PI * 2 + rng() * 0.4;
    const d = i === 0 ? 0 : 0.42 + rng() * 0.42;
    const px = x + cos(a) * rx * d;
    const py = cy + sin(a) * ry * d;
    const pr = h * (0.14 + rng() * 0.09);
    cx.fillStyle = i % 3 === 0 ? tips : leaf;
    cx.beginPath();
    cx.arc(px, py, pr, 0, PI * 2);
    cx.fill();
  }
  // Sunlit crown highlights
  cx.fillStyle = tips;
  cx.globalAlpha = 0.72;
  for (let i = 0; i < 5; i++) {
    const px = x + (rng() - 0.5) * rx * 1.1;
    const py = cy - ry * (0.2 + rng() * 0.5);
    cx.beginPath();
    cx.arc(px, py, h * (0.09 + rng() * 0.06), 0, PI * 2);
    cx.fill();
  }
  cx.globalAlpha = 1;

  // Weeping Willow vertical drape curtains
  if (form === 'weeping') {
    cx.strokeStyle = tips;
    cx.lineWidth = 1.6;
    for (let i = -4; i <= 4; i++) {
      const wx = x + i * rx * 0.21;
      const topY = cy + absOffset(i) * 3;
      cx.beginPath();
      cx.moveTo(wx, topY);
      cx.quadraticCurveTo(wx + (rng() - 0.5) * 4, topY + h * 0.25, wx, baseY - h * 0.08);
      cx.stroke();
    }
  }

  // Flowering blooms (Dogwood white, Redbud vivid magenta, Tulip gold, Black Cherry white)
  if (spec.bloom) {
    cx.fillStyle = spec.bloom;
    const n = spec.id === 'redbud' ? 22 : spec.id === 'dogwood' ? 14 : 9;
    for (let i = 0; i < n; i++) {
      const a = rng() * PI * 2;
      const d = sqrt(rng());
      const bx = x + cos(a) * rx * d * 0.92;
      const by = cy + sin(a) * ry * d * 0.88;
      cx.beginPath();
      cx.arc(bx, by, spec.id === 'dogwood' ? 2.8 : 2.3, 0, PI * 2);
      cx.fill();
    }
  }
}

const absOffset = (i) => Math.abs(i);

export function renderPlantThumb(spec) {
  if (!spec) return '';
  const key = 'sp:' + spec.id;
  if (thumbCache.has(key)) return thumbCache.get(key);
  const W = 120,
    H = 92;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const cx = cv.getContext('2d');
  const rng = makeRng(spec.id.length * 419 + spec.id.charCodeAt(0) * 97 + spec.id.charCodeAt(spec.id.length - 1) * 31);
  drawThumbBackdrop(cx, W, H);

  const midX = W * 0.5;
  const baseY = H * 0.86;

  if (spec.group === 'tree' || spec.group === 'hero') {
    if (spec.group === 'hero') {
      // Subtle warm hero-grade golden glow behind Tree Lab showcase specimens
      const g = cx.createRadialGradient(midX, H * 0.4, 4, midX, H * 0.45, W * 0.48);
      g.addColorStop(0, 'rgba(242, 184, 75, 0.24)');
      g.addColorStop(1, 'rgba(242, 184, 75, 0)');
      cx.fillStyle = g;
      cx.fillRect(0, 0, W, H);
    }
    drawMiniTree(cx, spec, midX, baseY, H * 0.78, rng);
    if (spec.id === 'tl_banyan') {
      // Iconic descending aerial prop roots
      cx.strokeStyle = spec.bark;
      cx.lineWidth = 1.6;
      for (const ox of [-20, -11, 11, 20]) {
        cx.beginPath();
        cx.moveTo(midX + ox, baseY - H * 0.36);
        cx.lineTo(midX + ox * 1.06, baseY);
        cx.stroke();
      }
    } else if (spec.id === 'tl_baobab') {
      // Swollen bottle trunk silhouette
      cx.fillStyle = spec.bark;
      cx.beginPath();
      cx.ellipse(midX, baseY - H * 0.26, 13, H * 0.27, 0, 0, PI * 2);
      cx.fill();
    }
  } else if (spec.group === 'shrub') {
    // Woody stems
    cx.strokeStyle = spec.bark || '#6b5742';
    cx.lineWidth = 2.2;
    for (let i = -2; i <= 2; i++) {
      cx.beginPath();
      cx.moveTo(midX, baseY);
      cx.lineTo(midX + i * 11, baseY - 26 - (2 - Math.abs(i)) * 4);
      cx.stroke();
    }
    // Layered foliage cloud
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * PI * 2 + rng() * 0.4;
      const px = midX + cos(a) * (10 + rng() * 20);
      const py = baseY - 28 + sin(a) * (8 + rng() * 12);
      cx.fillStyle = i % 3 === 0 ? spec.tips : spec.leaf;
      cx.beginPath();
      cx.arc(px, py, 10 + rng() * 6, 0, PI * 2);
      cx.fill();
    }
    if (spec.accent) {
      cx.fillStyle = spec.accent;
      for (let i = 0; i < 12; i++) {
        const px = midX + (rng() - 0.5) * 46;
        const py = baseY - 18 - rng() * 30;
        cx.beginPath();
        cx.arc(px, py, spec.accentKind === 'umbel' ? 3.8 : 2.6, 0, PI * 2);
        cx.fill();
      }
    }
  } else if (spec.group === 'fern') {
    const fCount = 7;
    for (let i = 0; i < fCount; i++) {
      const frac = i / (fCount - 1) - 0.5;
      const ang = -PI * 0.5 + frac * (spec.vase > 0.6 ? 1.15 : 1.75);
      const len = 46 - Math.abs(frac) * 14;
      const ex = midX + cos(ang) * len;
      const ey = baseY + sin(ang) * len;
      const cpx = midX + cos(ang) * len * 0.42;
      const cpy = baseY + sin(ang) * len * 0.65 - 8;
      cx.strokeStyle = spec.stemColor || spec.leaf;
      cx.lineWidth = 1.6;
      cx.beginPath();
      cx.moveTo(midX, baseY);
      cx.quadraticCurveTo(cpx, cpy, ex, ey);
      cx.stroke();
      for (let p = 1; p <= 8; p++) {
        const t = p / 9;
        const px = (1 - t) * (1 - t) * midX + 2 * (1 - t) * t * cpx + t * t * ex;
        const py = (1 - t) * (1 - t) * baseY + 2 * (1 - t) * t * cpy + t * t * ey;
        const pw = (spec.broadPinna ? 7.5 : 5) * sin(t * PI);
        cx.fillStyle = t > 0.55 ? spec.tips : spec.leaf;
        cx.beginPath();
        cx.ellipse(px, py, pw, pw * 0.45, ang + PI * 0.5, 0, PI * 2);
        cx.fill();
      }
    }
    if (spec.fertile) {
      cx.strokeStyle = spec.fertile;
      cx.lineWidth = 3.2;
      for (const ox of [-3, 0, 3]) {
        cx.beginPath();
        cx.moveTo(midX + ox, baseY - 2);
        cx.lineTo(midX + ox * 1.4, baseY - 40);
        cx.stroke();
      }
    }
  } else if (spec.group === 'flower') {
    const form = spec.flowerForm || 'trillium';
    if (form === 'grass') {
      for (let i = -7; i <= 7; i++) {
        const lean = i * 4.5;
        const h = 44 + (7 - Math.abs(i)) * 2.5;
        cx.strokeStyle = i % 3 === 0 ? spec.petalA : spec.leaf;
        cx.lineWidth = 2;
        cx.beginPath();
        cx.moveTo(midX + i * 1.6, baseY);
        cx.quadraticCurveTo(midX + lean * 0.55, baseY - h * 0.6, midX + lean, baseY - h);
        cx.stroke();
        if (i % 3 === 0) {
          cx.fillStyle = spec.petalB;
          cx.beginPath();
          cx.ellipse(midX + lean, baseY - h, 2.5, 6, lean * 0.02, 0, PI * 2);
          cx.fill();
        }
      }
    } else {
      const stems = [-22, -8, 6, 21];
      for (let idx = 0; idx < stems.length; idx++) {
        const ox = stems[idx];
        const topY = baseY - (34 + (idx % 2) * 14);
        cx.strokeStyle = spec.leaf;
        cx.lineWidth = 2;
        cx.beginPath();
        cx.moveTo(midX + ox * 0.5, baseY);
        cx.quadraticCurveTo(midX + ox * 0.75, (baseY + topY) * 0.5, midX + ox, topY);
        cx.stroke();
        // Leaves
        cx.fillStyle = spec.leaf;
        cx.beginPath();
        cx.ellipse(midX + ox * 0.75 - 6, baseY - 14, 7, 3.2, -0.4, 0, PI * 2);
        cx.ellipse(midX + ox * 0.75 + 6, baseY - 14, 7, 3.2, 0.4, 0, PI * 2);
        cx.fill();
        // Blossom head
        const fx = midX + ox;
        if (form === 'plume') {
          cx.fillStyle = spec.petalA;
          for (let k = 0; k < 7; k++) {
            cx.beginPath();
            cx.arc(fx + (k - 3) * 2.5, topY + absOffset(k - 3) * 2 - 4, 4.2, 0, PI * 2);
            cx.fill();
          }
        } else if (form === 'umbel') {
          cx.fillStyle = spec.petalA;
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * PI * 2;
            cx.beginPath();
            cx.arc(fx + cos(a) * 5, topY + sin(a) * 4, 3.6, 0, PI * 2);
            cx.fill();
          }
          cx.fillStyle = spec.center;
          cx.beginPath();
          cx.arc(fx, topY, 3, 0, PI * 2);
          cx.fill();
        } else {
          const petals = form === 'trillium' ? 3 : form === 'starburst' ? 9 : 8;
          cx.fillStyle = idx % 2 ? spec.petalB : spec.petalA;
          for (let p = 0; p < petals; p++) {
            const pa = (p / petals) * PI * 2 - PI * 0.5;
            cx.beginPath();
            cx.ellipse(
              fx + cos(pa) * 6.5,
              topY + sin(pa) * 6.5,
              form === 'trillium' ? 5.8 : 4.6,
              form === 'trillium' ? 3.8 : 2.1,
              pa,
              0,
              PI * 2,
            );
            cx.fill();
          }
          cx.fillStyle = spec.center;
          cx.beginPath();
          cx.arc(fx, topY, form === 'trillium' ? 2.6 : 4, 0, PI * 2);
          cx.fill();
        }
      }
    }
  } else {
    // Woodland Fungi
    if (spec.fungiForm === 'shelf') {
      const tiers = [
        [midX - 14, baseY - 12, 18, 8, spec.capA],
        [midX + 10, baseY - 18, 20, 9, spec.capB],
        [midX - 6, baseY - 28, 22, 9, spec.capA],
        [midX + 8, baseY - 38, 16, 7, spec.capB],
      ];
      for (const [x, y, rx, ry, col] of tiers) {
        cx.fillStyle = col;
        cx.beginPath();
        cx.ellipse(x, y, rx, ry, 0, 0, PI * 2);
        cx.fill();
        cx.strokeStyle = spec.stem;
        cx.lineWidth = 1.4;
        cx.stroke();
      }
    } else {
      const shrooms = [
        [midX - 20, 26, 13, spec.capB],
        [midX, 38, 18, spec.capA],
        [midX + 19, 28, 14, spec.capA],
        [midX + 7, 20, 10, spec.capB],
      ];
      for (const [x, h, r, col] of shrooms) {
        cx.fillStyle = spec.stem;
        cx.fillRect(x - r * 0.22, baseY - h, r * 0.44, h);
        cx.fillStyle = col;
        cx.beginPath();
        cx.ellipse(x, baseY - h, r, r * 0.58, 0, PI, PI * 2);
        cx.closePath();
        cx.fill();
      }
    }
  }

  const url = cv.toDataURL('image/png');
  thumbCache.set(key, url);
  return url;
}

export function renderBrushThumb(brush) {
  if (!brush) return '';
  const key = 'br:' + brush.id;
  if (thumbCache.has(key)) return thumbCache.get(key);
  const W = 120,
    H = 92;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const cx = cv.getContext('2d');
  const rng = makeRng(brush.id.length * 733 + brush.id.charCodeAt(0) * 53);
  drawThumbBackdrop(cx, W, H, '#323a2c');

  // Subtle green brush radius ring indicator
  cx.strokeStyle = 'rgba(116, 219, 136, 0.55)';
  cx.lineWidth = 1.5;
  cx.setLineDash([4, 3]);
  cx.beginPath();
  cx.ellipse(W * 0.5, H * 0.84, W * 0.42, H * 0.11, 0, 0, PI * 2);
  cx.stroke();
  cx.setLineDash([]);

  const baseY = H * 0.84;
  if (brush.id === 'meadow') {
    const spots = [
      [22, '#f5b81d', '#3a2216', 38],
      [38, '#8e5ce0', '#f2a922', 48],
      [54, '#f2c41e', '#d69e12', 52],
      [70, '#e472a8', '#ffd9eb', 46],
      [86, '#c397e8', '#8b5fb0', 42],
      [100, '#c48358', '#e2cba8', 44],
    ];
    for (const [x, col, ctr, h] of spots) {
      cx.strokeStyle = '#4b7a38';
      cx.lineWidth = 2;
      cx.beginPath();
      cx.moveTo(x, baseY);
      cx.lineTo(x + (rng() - 0.5) * 6, baseY - h);
      cx.stroke();
      cx.fillStyle = col;
      cx.beginPath();
      cx.arc(x, baseY - h, 7, 0, PI * 2);
      cx.fill();
      cx.fillStyle = ctr;
      cx.beginPath();
      cx.arc(x, baseY - h, 2.8, 0, PI * 2);
      cx.fill();
    }
  } else {
    const picks = brush.entries
      .map((e) => PLANT_SPECIES[e.id])
      .filter((s) => s && s.group === 'tree')
      .slice(0, 3);
    const xs = [32, 62, 90];
    const hs = [56, 68, 52];
    picks.forEach((sp, i) => drawMiniTree(cx, sp, xs[i], baseY, hs[i], rng));
    // Understory fern/flower accents
    for (let i = 0; i < 5; i++) {
      cx.fillStyle = brush.palette[i % brush.palette.length];
      cx.beginPath();
      cx.arc(24 + i * 18, baseY - 6 - rng() * 6, 5.5, 0, PI * 2);
      cx.fill();
    }
  }

  const url = cv.toDataURL('image/png');
  thumbCache.set(key, url);
  return url;
}
