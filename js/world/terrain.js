// The ground: the LiDAR terrain mesh, its plain colours and the aerial photo draped over it.
// The mesh keeps both materials in userData (plainMat, imgMat); the Photo button swaps them.
import { b64i16, clamp } from '../util.js';
import * as DC from '../design-core.js';
import { PUBLIC } from '../public.js';
import { ctx } from '../ctx.js';
import * as THREE from 'three';
import { applyGroundDetailShader, createGroundDetailTexture } from '../foliage.js';
import { Q } from '../ui/flags.js';
import { newMat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { disposeMaterial } from '../render/dispose.js';

export function buildTerrain(park) {
  const q = park.q,
    T = park.terrain,
    zq = b64i16(T.z),
    nx = T.nx,
    ny = T.ny;
  {
    const ts = DC.terrainSampler(park);
    ctx.site.terrainH = ts.terrainH;
    ctx.site.groundAtWorld = ts.groundAtWorld;
    ctx.site.extent = ts.extent;
    ctx.site.bounds = ts.bounds;
  } // js/design-core.js (shared with the CLI)
  const pos = new Float32Array(nx * ny * 3),
    col = new Float32Array(nx * ny * 3),
    ll = new Float32Array(nx * ny * 2);
  const C = T.corners_latlon;
  for (let r = 0; r < ny; r++)
    for (let c = 0; c < nx; c++) {
      const i = r * nx + c,
        x = T.x0 + c * T.step,
        y = T.y_top - r * T.step,
        z = zq[i] * q;
      pos[i * 3] = x;
      pos[i * 3 + 1] = z;
      pos[i * 3 + 2] = -y;
      const u = c / (nx - 1),
        v = r / (ny - 1);
      ll[i * 2 + 1] = C.nw[0] * (1 - u) * (1 - v) + C.ne[0] * u * (1 - v) + C.sw[0] * (1 - u) * v + C.se[0] * u * v;
      ll[i * 2] = C.nw[1] * (1 - u) * (1 - v) + C.ne[1] * u * (1 - v) + C.sw[1] * (1 - u) * v + C.se[1] * u * v;
    }
  const idx = [];
  for (let r = 0; r < ny - 1; r++)
    for (let c = 0; c < nx - 1; c++) {
      const a = r * nx + c,
        b = a + 1,
        d = a + nx,
        e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.setAttribute('ll', new THREE.BufferAttribute(ll, 2));
  if (ctx.site.maps) {
    showGround(g, ctx.site.maps.material());
    return;
  } // the default look (js/world/ground-look.js): no shade painted into the ground
  const nrm = g.attributes.normal.array;
  let zMin = 1e9,
    zMax = -1e9;
  for (let i = 0; i < nx * ny; i++) {
    const z = pos[i * 3 + 1];
    if (z < zMin) zMin = z;
    if (z > zMax) zMax = z;
  }
  const zSpan = Math.max(1, zMax - zMin);
  for (let i = 0; i < nx * ny; i++) {
    const elev = (pos[i * 3 + 1] - zMin) / zSpan;
    const slope = 1 - clamp(nrm[i * 3 + 1], 0, 1);
    const shade = 0.52 + 0.48 * Math.max(0, nrm[i * 3] * -0.45 + nrm[i * 3 + 1] * 0.82 + nrm[i * 3 + 2] * 0.35);
    // Natural forest floor: mossy valley greens blending to warm sunlit ridge earth
    const r = (0.29 + 0.14 * elev + 0.15 * slope) * shade;
    const gg = (0.41 + 0.08 * elev - 0.08 * slope) * shade;
    const b = (0.25 + 0.05 * elev + 0.03 * slope) * shade;
    col[i * 3] = r;
    col[i * 3 + 1] = gg;
    col[i * 3 + 2] = b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const plainMat = applyGroundDetailShader(
    newMat('terrain'),
    (ctx.groundDetailTex ??= createGroundDetailTexture()),
    false,
  );
  showGround(g, plainMat);
}
function showGround(g, plainMat) {
  ctx.terrainMesh = new THREE.Mesh(g, plainMat);
  ctx.terrainMesh.userData.plainMat = plainMat;
  if (ctx.site.maps) ctx.terrainMesh.renderOrder = 2; // after what stands on it, so that only the ground that shows is worked out
  ctx.siteGroup.add(setShadows(ctx.terrainMesh));
  if (ctx.view.img && (!ctx.SHOT || (ctx.RENDER && Q.get('img') !== '0')))
    ctx.imageryReady = loadPhoto(ctx.terrainMesh);
}

// The top-bar Photo button: the aerial photo, or the plain coloured ground.
export function showPhoto(on) {
  const t = ctx.terrainMesh;
  if (!on) t.material = t.userData.plainMat;
  else if (t.userData.imgMat) t.material = t.userData.imgMat;
  else loadPhoto(t);
}
// The photo is fetched once per ground, however often the button is pressed; after a failure the next press tries again.
function loadPhoto(mesh) {
  return (mesh.userData.photo ??= drapeImagery().finally(() => {
    if (!mesh.userData.imgMat) mesh.userData.photo = null;
  }));
}

// Frees the material the ground is not showing right now (disposeTree on the site frees the one it is).
export function disposeSpareGround(mesh) {
  for (const m of [mesh.userData.plainMat, mesh.userData.imgMat]) if (m !== mesh.material) disposeMaterial(m);
}

// The photo that came with the place (naip.webp: USDA NAIP, public domain), half a metre to the pixel
async function ownPhoto() {
  const mesh = ctx.terrainMesh,
    B = ctx.site.bundle,
    r = B?.info.rasters?.naip;
  if (!r) return;
  const g = B.info.grids[r.grid],
    P = mesh.geometry.attributes.position,
    uv = new Float32Array(P.count * 2),
    tex = await new THREE.TextureLoader().loadAsync(B.url('naip'));
  if (mesh !== ctx.terrainMesh) return tex.dispose();
  for (let i = 0; i < P.count; i++) {
    uv[2 * i] = ((P.getX(i) - g.x0) / g.step + 0.5) / g.nx;
    uv[2 * i + 1] = 1 - ((P.getZ(i) - g.z0) / g.step + 0.5) / g.nz;
  }
  showDraped(mesh, uv, tex);
}
async function drapeImagery() {
  if (PUBLIC) return ownPhoto();
  // Tree Finder's approach: Esri World Imagery z18 tiles mosaicked into one texture
  const mesh = ctx.terrainMesh,
    ll = mesh.geometry.attributes.ll.array;
  let la0 = 90,
    la1 = -90,
    lo0 = 180,
    lo1 = -180;
  for (let i = 0; i < ll.length; i += 2) {
    lo0 = Math.min(lo0, ll[i]);
    lo1 = Math.max(lo1, ll[i]);
    la0 = Math.min(la0, ll[i + 1]);
    la1 = Math.max(la1, ll[i + 1]);
  }
  const z = 18,
    N = 2 ** z;
  const mx = (lon) => ((lon + 180) / 360) * N,
    my = (lat) => {
      const r = (lat * Math.PI) / 180;
      return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N;
    };
  const tx0 = Math.floor(mx(lo0)),
    tx1 = Math.floor(mx(lo1)),
    ty0 = Math.floor(my(la1)),
    ty1 = Math.floor(my(la0));
  const W = (tx1 - tx0 + 1) * 256,
    H = (ty1 - ty0 + 1) * 256;
  if (W * H > 4096 * 4096) return;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const cx = cv.getContext('2d');
  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++)
    for (let tx = tx0; tx <= tx1; tx++)
      jobs.push(
        new Promise((res) => {
          const im = new Image();
          im.crossOrigin = 'anonymous';
          im.onload = () => {
            cx.drawImage(im, (tx - tx0) * 256, (ty - ty0) * 256);
            res(1);
          };
          im.onerror = () => res(0);
          im.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
        }),
      );
  const ok = (await Promise.all(jobs)).reduce((a, b) => a + b, 0);
  if (!ok || mesh !== ctx.terrainMesh) return;
  const uvs = new Float32Array(ll.length);
  for (let i = 0; i < ll.length; i += 2) {
    uvs[i] = ((mx(ll[i]) - tx0) * 256) / W;
    uvs[i + 1] = 1 - ((my(ll[i + 1]) - ty0) * 256) / H;
  }
  showDraped(mesh, uvs, new THREE.CanvasTexture(cv));
}
function showDraped(mesh, uvs, tex) {
  mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  mesh.userData.imgMat = ctx.site.maps
    ? ctx.site.maps.material(tex)
    : applyGroundDetailShader(newMat('terrainPhoto', { map: tex }), ctx.groundDetailTex, true);
  if (ctx.view.img) mesh.material = mesh.userData.imgMat;
}
