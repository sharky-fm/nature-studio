// The picture of a DirtField (js/dig/dirt.js): one mesh over the whole patch, bare earth where nothing was done, darker loose
// dirt on a heap, darker and damper still down in a hole. Only the rows that changed are worked out and sent again.
//
//   const look = dirtLook(field);   scene.add(look.mesh);   look.update() once a frame;   look.dispose()
//
// Metres, Y up. three.js only. It does not: draw grass, stones or tracks in the dirt.
import * as THREE from 'three';

export const DIRT_LOOK = {
  over: 0.02, // m: drawn this much over the place's ground, so that it is seen over the ground's own triangles at the edge
  yard: [0.56, 0.46, 0.34], // trodden bare earth of the site
  heap: [0.44, 0.32, 0.21], // loose dirt pushed up or tipped out
  hole: [0.3, 0.21, 0.14], // freshly cut, damp
  deep: [0.22, 0.16, 0.11], // a metre or more down
  grain: 2.2, // m the crumbly pattern repeats
};

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const hash = (i) => {
  const s = Math.sin(i * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

// a small seamless picture of crumbs and clods, grey (the colours come from the points)
function grainTexture() {
  const N = 128,
    data = new Uint8Array(N * N * 4);
  const v = (x, y, s) => hash((((x % s) + s) % s) + (((y % s) + s) % s) * 977 + s * 31);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      // three sizes of crumbs, each repeating with the picture
      let g = 0;
      for (const [s, w] of [
        [8, 0.45],
        [32, 0.35],
        [128, 0.2],
      ]) {
        const k = N / s,
          fx = x / k,
          fy = y / k,
          ix = Math.floor(fx),
          iy = Math.floor(fy),
          u = fx - ix,
          t = fy - iy,
          a = v(ix, iy, s),
          b = v(ix + 1, iy, s),
          c = v(ix, iy + 1, s),
          d = v(ix + 1, iy + 1, s);
        g += w * (a + (b - a) * u + (c - a) * t + (a - b - c + d) * u * t);
      }
      const l = Math.round(150 + (g - 0.5) * 150 + (hash(x * 131 + y * 7) - 0.5) * 40),
        i = (y * N + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.max(60, Math.min(255, l));
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export function dirtLook(field) {
  const F = field,
    n = F.n,
    N = n * n,
    pos = new Float32Array(N * 3),
    nor = new Float32Array(N * 3),
    col = new Float32Array(N * 3),
    uv = new Float32Array(N * 2),
    idx = new (N > 65535 ? Uint32Array : Uint16Array)((n - 1) * (n - 1) * 6),
    L = DIRT_LOOK;
  let k = 0;
  for (let r = 0; r < n - 1; r++)
    for (let c = 0; c < n - 1; c++) {
      const a = r * n + c,
        b = a + 1,
        d = a + n,
        e = d + 1;
      idx[k++] = a;
      idx[k++] = d;
      idx[k++] = b;
      idx[k++] = b;
      idx[k++] = d;
      idx[k++] = e;
    }
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      pos[i * 3] = F.x0 + c * F.cell;
      pos[i * 3 + 2] = F.z0 + r * F.cell;
      uv[i * 2] = pos[i * 3] / L.grain;
      uv[i * 2 + 1] = pos[i * 3 + 2] / L.grain;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  const map = grainTexture(),
    mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map,
      roughness: 1,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'dirt';
  mesh.receiveShadow = true;
  mesh.castShadow = true;

  // rows r0..r1, columns c0..c1 again: heights and colours, then the normals one point round them
  const redo = (r0, r1, c0, c1) => {
    const base = F.base,
      dd = F.d,
      cell = F.cell;
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const i = r * n + c,
          h = dd[i],
          j = i * 3,
          heap = smooth(0.02, 0.25, h),
          cut = smooth(0.02, 0.3, -h),
          deep = smooth(0.4, 1.6, -h),
          speck = 0.92 + 0.16 * hash(i);
        pos[j + 1] = base[i] + h + L.over;
        for (let q = 0; q < 3; q++) {
          let v = L.yard[q];
          v += (L.heap[q] - v) * heap;
          v += (L.hole[q] - v) * cut;
          v += (L.deep[q] - v) * deep;
          col[j + q] = v * speck;
        }
      }
    const R0 = Math.max(0, r0 - 1),
      R1 = Math.min(n - 1, r1 + 1),
      C0 = Math.max(0, c0 - 1),
      C1 = Math.min(n - 1, c1 + 1),
      y = (r, c) => pos[(Math.max(0, Math.min(n - 1, r)) * n + Math.max(0, Math.min(n - 1, c))) * 3 + 1];
    for (let r = R0; r <= R1; r++)
      for (let c = C0; c <= C1; c++) {
        const sx = (y(r, c + 1) - y(r, c - 1)) / (2 * cell),
          sz = (y(r + 1, c) - y(r - 1, c)) / (2 * cell),
          l = Math.hypot(sx, 1, sz),
          j = (r * n + c) * 3;
        nor[j] = -sx / l;
        nor[j + 1] = 1 / l;
        nor[j + 2] = -sz / l;
      }
    // only these rows go to the graphics card again
    for (const name of ['position', 'normal', 'color']) {
      const A = g.attributes[name];
      A.clearUpdateRanges();
      A.addUpdateRange(R0 * n * 3, (R1 - R0 + 1) * n * 3);
      A.needsUpdate = true;
    }
  };
  redo(0, n - 1, 0, n - 1);
  F.clean();
  g.computeBoundingBox();
  g.boundingBox.min.y -= 6;
  g.boundingBox.max.y += 8; // room for heaps and holes, so it is never left out of the picture
  g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());

  return {
    mesh,
    // the changed rows since the last time → how many points were worked out
    update() {
      const D = F.clean();
      if (!D) return 0;
      redo(D.r0, D.r1, D.c0, D.c1);
      return (D.r1 - D.r0 + 1) * (D.c1 - D.c0 + 1);
    },
    dispose() {
      g.dispose();
      mat.dispose();
      map.dispose();
    },
  };
}
