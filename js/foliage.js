// Lush procedural forest-floor detail + GPU-instanced swaying 3D grass, woodland ferns,
// and mossy pebbles streamed deterministically around the camera/character.
// Only 3 InstancedMesh draw calls total — fast at 60+ FPS with zero world-position swimming.
import * as THREE from 'three';
import { newMat } from './render/materials.js';
import { addShaderHook, injectAfter } from './render/hooks.js';
import { setShadows } from './render/shadows.js';
import { buildFernGeometry, buildWildflowerGeometry } from './world/flora/builder.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Deterministic fast 2D integer hash → [0, 1)
function hash2(ix, iz, salt = 0) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(salt, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ------------------------------------------------------------------ 1. Seamless procedural forest-floor detail texture
// Blends crisp grass blades, moss speckles, and leaf-litter grain onto the terrain at close range
// so Esri z18 aerial imagery never looks like smeared mud when standing at eye level.
export function createGroundDetailTexture() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const cx = cv.getContext('2d');

  // Neutral mid-light base (around 218) so multiplicative blending preserves aerial photo brightness
  cx.fillStyle = 'rgb(212, 222, 198)';
  cx.fillRect(0, 0, S, S);

  // Subtle organic mossy / loamy patches (wrapped seamlessly across edges)
  let seed = 1337;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 180; i++) {
    const x = rnd() * S,
      y = rnd() * S,
      r = 6 + rnd() * 22;
    const moss = rnd() > 0.38;
    const col = moss
      ? `rgba(${145 + Math.floor(rnd() * 45)}, ${185 + Math.floor(rnd() * 45)}, ${118 + Math.floor(rnd() * 35)}, 0.14)`
      : `rgba(${155 + Math.floor(rnd() * 45)}, ${138 + Math.floor(rnd() * 35)}, ${105 + Math.floor(rnd() * 30)}, 0.12)`;
    cx.fillStyle = col;
    for (const ox of [-S, 0, S])
      for (const oy of [-S, 0, S]) {
        if (x + ox + r < 0 || x + ox - r > S || y + oy + r < 0 || y + oy - r > S) continue;
        cx.beginPath();
        cx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        cx.fill();
      }
  }

  // Crisp tiny grass strokes & fallen-leaf flecks
  for (let i = 0; i < 2400; i++) {
    const x = rnd() * S,
      y = rnd() * S;
    const len = 2.5 + rnd() * 6.5,
      ang = rnd() * Math.PI * 2;
    const dx = Math.cos(ang) * len,
      dy = Math.sin(ang) * len;
    const t = rnd();
    cx.strokeStyle =
      t < 0.65
        ? `rgba(${115 + Math.floor(rnd() * 55)}, ${165 + Math.floor(rnd() * 60)}, ${85 + Math.floor(rnd() * 40)}, 0.34)`
        : t < 0.88
          ? `rgba(${195 + Math.floor(rnd() * 40)}, ${218 + Math.floor(rnd() * 32)}, ${145 + Math.floor(rnd() * 35)}, 0.28)`
          : `rgba(${148 + Math.floor(rnd() * 45)}, ${118 + Math.floor(rnd() * 35)}, ${82 + Math.floor(rnd() * 25)}, 0.28)`;
    cx.lineWidth = 0.8 + rnd() * 1.1;
    for (const ox of [-S, 0, S])
      for (const oy of [-S, 0, S]) {
        if (x + ox < -10 || x + ox > S + 10 || y + oy < -10 || y + oy > S + 10) continue;
        cx.beginPath();
        cx.moveTo(x + ox, y + oy);
        cx.lineTo(x + ox + dx, y + oy + dy);
        cx.stroke();
      }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Adds close-up ground detail in two octaves to a lit material, placed by world position (no UVs needed).
export function applyGroundDetailShader(mat, detailTex, isAerial = false) {
  return addShaderHook(mat, isAerial ? 'ns-ground-aerial-v1' : 'ns-ground-plain-v1', (shader) => {
    shader.uniforms.uDetailTex = { value: detailTex };
    shader.uniforms.uDetailAmt = { value: isAerial ? 0.78 : 0.65 };
    injectAfter(shader, 'vertex', 'common', 'varying vec3 vGroundWPos;');
    injectAfter(shader, 'vertex', 'worldpos_vertex', 'vGroundWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    injectAfter(
      shader,
      'fragment',
      'common',
      'uniform sampler2D uDetailTex;\nuniform float uDetailAmt;\nvarying vec3 vGroundWPos;',
    );
    injectAfter(
      shader,
      'fragment',
      'map_fragment',
      `
        {
          float camD = length(cameraPosition - vGroundWPos);
          float closeF = clamp(1.0 - (camD - 10.0) / 72.0, 0.14, 1.0);
          vec2 uv1 = vGroundWPos.xz * 0.24;
          vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * (vGroundWPos.xz * 0.068);
          vec3 d1 = texture2D(uDetailTex, uv1).rgb;
          vec3 d2 = texture2D(uDetailTex, uv2).rgb;
          vec3 detail = mix(d1, d2, 0.35);
          // Normalize around 0.84 so close-up detail adds rich grass texture & slight fresh green vitality
          vec3 modCol = clamp(detail * 1.18, 0.58, 1.32);
          diffuseColor.rgb *= mix(vec3(1.0), modCol, closeF * uDetailAmt);
        }`,
    );
  });
}

// ------------------------------------------------------------------ 2. Custom multi-blade grass tuft geometry
// 5 curved tapered blades per tuft (15 triangles total per cluster) with vertex colors (dark root → sunlit tip).
function makeGrassTuftGeo() {
  const pos = [],
    nor = [],
    col = [],
    idx = [];
  const blades = [
    { ox: 0.0, oz: 0.0, ang: 0.2, h: 0.42, w: 0.048, lean: 0.12 },
    { ox: 0.07, oz: 0.04, ang: 1.45, h: 0.35, w: 0.042, lean: 0.15 },
    { ox: -0.06, oz: 0.05, ang: 2.7, h: 0.38, w: 0.044, lean: 0.14 },
    { ox: 0.03, oz: -0.07, ang: 4.1, h: 0.31, w: 0.04, lean: 0.16 },
    { ox: -0.07, oz: -0.04, ang: 5.3, h: 0.36, w: 0.042, lean: 0.13 },
  ];
  const rootC = [0.36, 0.48, 0.28];
  const midC = [0.64, 0.82, 0.46];
  const tipC = [0.92, 1.0, 0.62];

  for (const b of blades) {
    const base = pos.length / 3;
    const ca = Math.cos(b.ang),
      sa = Math.sin(b.ang);
    // Blade tangent (width axis) and bend direction (perpendicular)
    const tx = -sa,
      tz = ca;
    const bx = ca,
      bz = sa;
    const w0 = b.w,
      w1 = b.w * 0.55;
    // Bottom pair (y = 0)
    pos.push(b.ox - tx * w0, -0.03, b.oz - tz * w0);
    nor.push(bx, 0.4, bz);
    col.push(...rootC);
    pos.push(b.ox + tx * w0, -0.03, b.oz + tz * w0);
    nor.push(bx, 0.4, bz);
    col.push(...rootC);
    // Mid pair (y = 0.55 h)
    const mx = b.ox + bx * b.lean * 0.38,
      mz = b.oz + bz * b.lean * 0.38,
      my = b.h * 0.55;
    pos.push(mx - tx * w1, my, mz - tz * w1);
    nor.push(bx * 0.5, 0.85, bz * 0.5);
    col.push(...midC);
    pos.push(mx + tx * w1, my, mz + tz * w1);
    nor.push(bx * 0.5, 0.85, bz * 0.5);
    col.push(...midC);
    // Tip vertex (y = h)
    pos.push(b.ox + bx * b.lean, b.h, b.oz + bz * b.lean);
    nor.push(0, 1, 0);
    col.push(...tipC);

    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// Woodland fern rosette (6 arching diamond fronds, 12 triangles total)
function makeFernGeo() {
  const pos = [],
    nor = [],
    col = [],
    idx = [];
  const rootC = [0.22, 0.4, 0.2];
  const tipC = [0.48, 0.72, 0.32];
  for (let f = 0; f < 6; f++) {
    const base = pos.length / 3;
    const ang = (f / 6) * Math.PI * 2 + (f % 2) * 0.18;
    const bx = Math.cos(ang),
      bz = Math.sin(ang),
      tx = -bz,
      tz = bx;
    const len = 0.48 + (f % 2) * 0.1,
      hMid = 0.24 + (f % 2) * 0.05,
      hTip = 0.12;
    pos.push(0, 0.02, 0);
    nor.push(0, 1, 0);
    col.push(...rootC);
    pos.push(bx * len * 0.48 - tx * 0.12, hMid, bz * len * 0.48 - tz * 0.12);
    nor.push(0, 1, 0);
    col.push(...tipC);
    pos.push(bx * len * 0.48 + tx * 0.12, hMid, bz * len * 0.48 + tz * 0.12);
    nor.push(0, 1, 0);
    col.push(...tipC);
    pos.push(bx * len, hTip, bz * len);
    nor.push(bx * 0.3, 0.9, bz * 0.3);
    col.push(...tipC);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// ------------------------------------------------------------------ 3. ForestFoliage controller
export class ForestFoliage {
  constructor({ lightMode = false } = {}) {
    this.group = new THREE.Group();
    this.visible = true;
    this.lightMode = lightMode;

    this.uTime = { value: 0 };
    this._lastCellX = 1e9;
    this._lastCellZ = 1e9;
    this._site = null;

    // Grid spacing & patch radius (world-locked cells so tufts never swim!)
    this.grassCell = lightMode ? 1.55 : 0.92;
    this.grassRadius = lightMode ? 24 : 36;
    const maxGrass = lightMode ? 900 : 4800;

    this.fernCell = 3.2;
    this.fernRadius = lightMode ? 26 : 42;
    const maxFerns = lightMode ? 180 : 620;

    this.flowerCell = 4.6;
    this.flowerRadius = lightMode ? 22 : 34;
    const maxFlowers = lightMode ? 70 : 220;

    this.rockCell = 3.8;
    this.rockRadius = lightMode ? 26 : 42;
    const maxRocks = lightMode ? 140 : 450;

    // Wind-swaying grass and ferns: the same clock, another bend
    const wind = (role, id, code) =>
      addShaderHook(newMat(role), id, (shader) => {
        shader.uniforms.uTime = this.uTime;
        injectAfter(shader, 'vertex', 'common', 'uniform float uTime;');
        injectAfter(shader, 'vertex', 'begin_vertex', code);
      });
    const grassMat = wind(
      'grass',
      'ns-grass-wind-v1',
      `
          {
            vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
            float bend = max(0.0, position.y) * max(0.0, position.y);
            float gust = sin(uTime * 1.9 + instPos.x * 0.28 + instPos.z * 0.22)
                       + 0.45 * sin(uTime * 3.3 + instPos.x * 0.65 - instPos.z * 0.5);
            transformed.x += gust * bend * 0.34;
            transformed.z += gust * bend * 0.22;
          }`,
    );
    const fernMat = wind(
      'fern',
      'ns-fern-wind-v1',
      `
          {
            vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
            float tip = length(position.xz);
            float sway = sin(uTime * 1.45 + instPos.x * 0.22 + instPos.z * 0.27);
            transformed.y += sway * tip * 0.06;
            transformed.x += sway * tip * 0.04;
          }`,
    );
    const rockMat = newMat('stone');

    this.grassGeo = makeGrassTuftGeo();
    this.fernGeo = buildFernGeometry({ height: 0.56, spread: 1.08, fronds: 9, pairs: 8, seed: 13 });
    this.flowerGeo = buildWildflowerGeometry({ height: 0.42, clusters: 5, seed: 29 });
    this.rockGeo = new THREE.DodecahedronGeometry(0.18, 0);

    this.grassMesh = new THREE.InstancedMesh(this.grassGeo, grassMat, maxGrass);
    this.fernMesh = new THREE.InstancedMesh(this.fernGeo, fernMat, maxFerns);
    this.flowerMesh = new THREE.InstancedMesh(this.flowerGeo, fernMat, maxFlowers);
    this.rockMesh = new THREE.InstancedMesh(this.rockGeo, rockMat, maxRocks);
    this.grassMesh.frustumCulled = false;
    this.fernMesh.frustumCulled = false;
    this.flowerMesh.frustumCulled = false;
    this.rockMesh.frustumCulled = false;
    this.grassMesh.count = 0;
    this.fernMesh.count = 0;
    this.flowerMesh.count = 0;
    this.rockMesh.count = 0;

    this.group.add(this.grassMesh, this.fernMesh, this.flowerMesh, this.rockMesh);
    setShadows(this.group);

    this._dummy = new THREE.Object3D();
    this._col = new THREE.Color();
  }

  setSite(site) {
    this._site = site;
    this._lastCellX = 1e9;
    this._lastCellZ = 1e9;
    // Cache trunk positions for clean clearing right inside trunks
    this._trunks = [];
    if (site?.trees) {
      for (const r of site.trees.values()) this._trunks.push({ x: r.pos.x, z: r.pos.z });
    }
  }

  setVisible(v) {
    this.visible = !!v;
    this.group.visible = this.visible;
  }

  _nearTrunk(x, z, r2) {
    for (let i = 0; i < this._trunks.length; i++) {
      const dx = x - this._trunks[i].x,
        dz = z - this._trunks[i].z;
      if (dx * dx + dz * dz < r2) return true;
    }
    return false;
  }

  update(focusPos, cameraPos, dt) {
    if (!this.visible || !this._site?.groundAtWorld) {
      this.group.visible = false;
      return;
    }
    this.uTime.value += Math.min(dt, 0.08);

    // Hide close-up foliage automatically when zoomed way out in Google Earth overview
    const alt = Math.max(0, cameraPos.y - this._site.groundAtWorld(cameraPos.x, cameraPos.z));
    if (alt > 95) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    // Re-populate deterministic world-grid cells only when focus moves > 4 m
    const snap = 4.0;
    const cx = Math.round(focusPos.x / snap);
    const cz = Math.round(focusPos.z / snap);
    if (cx === this._lastCellX && cz === this._lastCellZ) return;
    this._lastCellX = cx;
    this._lastCellZ = cz;

    this._populate(cx * snap, cz * snap);
  }

  _populate(cx, cz) {
    const site = this._site;
    const gAt = site.groundAtWorld;
    const B = site.bounds;
    const dummy = this._dummy,
      col = this._col;

    // ---- 1. Swaying 3D grass clusters
    {
      const step = this.grassCell,
        R = this.grassRadius,
        R2 = R * R;
      const gx0 = Math.floor((cx - R) / step),
        gx1 = Math.ceil((cx + R) / step);
      const gz0 = Math.floor((cz - R) / step),
        gz1 = Math.ceil((cz + R) / step);
      const maxN = this.grassMesh.instanceMatrix.count;
      let n = 0;
      for (let gx = gx0; gx <= gx1 && n < maxN; gx++) {
        for (let gz = gz0; gz <= gz1 && n < maxN; gz++) {
          const jx = (hash2(gx, gz, 1) - 0.5) * step * 0.92;
          const jz = (hash2(gx, gz, 2) - 0.5) * step * 0.92;
          const x = gx * step + jx,
            z = gz * step + jz;
          const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
          if (d2 > R2) continue;
          if (B && (x < B.x0 + 1 || x > B.x1 - 1 || z < B.z0 + 1 || z > B.z1 - 1)) continue;

          // Patchy natural clumping (low-frequency noise so forest floor has meadows + clearings!)
          const clump =
            0.5 + 0.5 * Math.sin(x * 0.11 + Math.cos(z * 0.09) * 1.7) * Math.cos(z * 0.13 - Math.sin(x * 0.07));
          const keep = hash2(gx, gz, 3);
          if (keep > 0.36 + 0.58 * clump) continue;
          if (this._nearTrunk(x, z, 0.55)) continue;

          const y = gAt(x, z);
          // Slope check: sparser & shorter on steep rocky banks
          const sx = gAt(x + 0.6, z) - y,
            sz = gAt(x, z + 0.6) - y;
          const slope = Math.hypot(sx, sz) / 0.6;
          if (slope > 0.95) continue;

          const dist = Math.sqrt(d2);
          const edgeFade = dist > R * 0.72 ? clamp((R - dist) / (R * 0.28), 0.05, 1) : 1;
          const hScale = (0.68 + 0.78 * hash2(gx, gz, 4) * (0.6 + 0.4 * clump)) * (1 - slope * 0.35) * edgeFade;
          const wScale = (0.85 + 0.55 * hash2(gx, gz, 5)) * edgeFade;

          dummy.position.set(x, y, z);
          dummy.rotation.set(0, hash2(gx, gz, 6) * Math.PI * 2, 0);
          dummy.scale.set(wScale, hScale, wScale);
          dummy.updateMatrix();
          this.grassMesh.setMatrixAt(n, dummy.matrix);

          // Rich woodland green / golden-olive variation
          const cVar = hash2(gx, gz, 7);
          const dry = clamp(slope * 0.6 + (1 - clump) * 0.35, 0, 1);
          col.setRGB(0.4 + 0.24 * dry + 0.1 * cVar, 0.58 - 0.08 * dry + 0.14 * cVar, 0.26 + 0.05 * cVar);
          this.grassMesh.setColorAt(n, col);
          n++;
        }
      }
      this.grassMesh.count = n;
      this.grassMesh.instanceMatrix.needsUpdate = true;
      if (this.grassMesh.instanceColor) this.grassMesh.instanceColor.needsUpdate = true;
    }

    // ---- 2. Woodland ferns (clustered in shadier / flatter spots and near tree bases!)
    {
      const step = this.fernCell,
        R = this.fernRadius,
        R2 = R * R;
      const gx0 = Math.floor((cx - R) / step),
        gx1 = Math.ceil((cx + R) / step);
      const gz0 = Math.floor((cz - R) / step),
        gz1 = Math.ceil((cz + R) / step);
      const maxN = this.fernMesh.instanceMatrix.count;
      let n = 0;
      for (let gx = gx0; gx <= gx1 && n < maxN; gx++) {
        for (let gz = gz0; gz <= gz1 && n < maxN; gz++) {
          if (hash2(gx, gz, 11) > 0.28) continue;
          const x = gx * step + (hash2(gx, gz, 12) - 0.5) * step * 0.85;
          const z = gz * step + (hash2(gx, gz, 13) - 0.5) * step * 0.85;
          const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
          if (d2 > R2) continue;
          if (B && (x < B.x0 + 1 || x > B.x1 - 1 || z < B.z0 + 1 || z > B.z1 - 1)) continue;
          if (this._nearTrunk(x, z, 0.7)) continue;

          const y = gAt(x, z);
          const dist = Math.sqrt(d2);
          const edgeFade = dist > R * 0.75 ? clamp((R - dist) / (R * 0.25), 0.1, 1) : 1;
          const sc = (0.75 + 0.75 * hash2(gx, gz, 14)) * edgeFade;

          dummy.position.set(x, y, z);
          dummy.rotation.set(0, hash2(gx, gz, 15) * Math.PI * 2, 0);
          dummy.scale.set(sc, sc * (0.85 + 0.3 * hash2(gx, gz, 16)), sc);
          dummy.updateMatrix();
          this.fernMesh.setMatrixAt(n, dummy.matrix);

          const cv = hash2(gx, gz, 17);
          col.setRGB(0.84 + 0.16 * cv, 0.9 + 0.14 * cv, 0.8 + 0.14 * cv);
          this.fernMesh.setColorAt(n, col);
          n++;
        }
      }
      this.fernMesh.count = n;
      this.fernMesh.instanceMatrix.needsUpdate = true;
      if (this.fernMesh.instanceColor) this.fernMesh.instanceColor.needsUpdate = true;
    }

    // ---- 2b. Native woodland wildflowers (white Trillium & violet Asters in sunlit dapple)
    {
      const step = this.flowerCell,
        R = this.flowerRadius,
        R2 = R * R;
      const gx0 = Math.floor((cx - R) / step),
        gx1 = Math.ceil((cx + R) / step);
      const gz0 = Math.floor((cz - R) / step),
        gz1 = Math.ceil((cz + R) / step);
      const maxN = this.flowerMesh.instanceMatrix.count;
      let n = 0;
      for (let gx = gx0; gx <= gx1 && n < maxN; gx++) {
        for (let gz = gz0; gz <= gz1 && n < maxN; gz++) {
          if (hash2(gx, gz, 31) > 0.24) continue;
          const x = gx * step + (hash2(gx, gz, 32) - 0.5) * step * 0.82;
          const z = gz * step + (hash2(gx, gz, 33) - 0.5) * step * 0.82;
          const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
          if (d2 > R2) continue;
          if (B && (x < B.x0 + 1 || x > B.x1 - 1 || z < B.z0 + 1 || z > B.z1 - 1)) continue;
          if (this._nearTrunk(x, z, 0.85)) continue;

          const y = gAt(x, z);
          const dist = Math.sqrt(d2);
          const edgeFade = dist > R * 0.72 ? clamp((R - dist) / (R * 0.28), 0.1, 1) : 1;
          const sc = (0.78 + 0.52 * hash2(gx, gz, 34)) * edgeFade;

          dummy.position.set(x, y, z);
          dummy.rotation.set(0, hash2(gx, gz, 35) * Math.PI * 2, 0);
          dummy.scale.set(sc, sc * (0.88 + 0.25 * hash2(gx, gz, 36)), sc);
          dummy.updateMatrix();
          this.flowerMesh.setMatrixAt(n, dummy.matrix);

          const cv = hash2(gx, gz, 37);
          col.setRGB(0.92 + 0.08 * cv, 0.92 + 0.08 * cv, 0.92 + 0.08 * cv);
          this.flowerMesh.setColorAt(n, col);
          n++;
        }
      }
      this.flowerMesh.count = n;
      this.flowerMesh.instanceMatrix.needsUpdate = true;
      if (this.flowerMesh.instanceColor) this.flowerMesh.instanceColor.needsUpdate = true;
    }

    // ---- 3. Forest-floor mossy stones & pebbles
    {
      const step = this.rockCell,
        R = this.rockRadius,
        R2 = R * R;
      const gx0 = Math.floor((cx - R) / step),
        gx1 = Math.ceil((cx + R) / step);
      const gz0 = Math.floor((cz - R) / step),
        gz1 = Math.ceil((cz + R) / step);
      const maxN = this.rockMesh.instanceMatrix.count;
      let n = 0;
      for (let gx = gx0; gx <= gx1 && n < maxN; gx++) {
        for (let gz = gz0; gz <= gz1 && n < maxN; gz++) {
          if (hash2(gx, gz, 21) > 0.24) continue;
          const x = gx * step + (hash2(gx, gz, 22) - 0.5) * step * 0.85;
          const z = gz * step + (hash2(gx, gz, 23) - 0.5) * step * 0.85;
          const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
          if (d2 > R2) continue;
          if (B && (x < B.x0 + 1 || x > B.x1 - 1 || z < B.z0 + 1 || z > B.z1 - 1)) continue;
          if (this._nearTrunk(x, z, 0.7)) continue;

          const y = gAt(x, z);
          const sc = 0.65 + 1.3 * hash2(gx, gz, 24);
          dummy.position.set(x, y - 0.03 * sc, z);
          dummy.rotation.set(hash2(gx, gz, 25) * 3, hash2(gx, gz, 26) * 6, hash2(gx, gz, 27) * 3);
          dummy.scale.set(sc * (0.9 + 0.5 * hash2(gx, gz, 28)), sc * 0.55, sc);
          dummy.updateMatrix();
          this.rockMesh.setMatrixAt(n, dummy.matrix);

          const cv = hash2(gx, gz, 29);
          col.setRGB(0.48 + 0.16 * cv, 0.51 + 0.15 * cv, 0.44 + 0.12 * cv);
          this.rockMesh.setColorAt(n, col);
          n++;
        }
      }
      this.rockMesh.count = n;
      this.rockMesh.instanceMatrix.needsUpdate = true;
      if (this.rockMesh.instanceColor) this.rockMesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    this.grassGeo.dispose();
    this.fernGeo.dispose();
    this.flowerGeo.dispose();
    this.rockGeo.dispose();
  }
}
