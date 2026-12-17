// The baked shapes of the wild plants and stones (tools/plants/bake.mjs) as three.js geometry, by name.
//   const S = await loadShapes();     S.get('oxeyeDaisy:far0'), S.get('granite:talus1:mid')   → BufferGeometry or undefined
//   parseShapes(arrayBuffer)          → [{ name, h | w, lod, verts, tris, position, normal, color, index }] (no three.js; node too)
// A plant is 1 high with its root at 0, a stone 1 across with its lowest point at 0. geometry.userData.size is the box
// (as js/world/forest-floor.js keeps it for its stones). Colours are linear, as three.js wants them per vertex.
import * as THREE from 'three';

export const FILES = ['assets/plants/weeds.bin', 'assets/plants/stones.bin'];

const unSrgb = new Float32Array(256).map((_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
});
// the unzipped bytes of one file → its shapes, positions and colours as float
export function parseShapes(buf) {
  const dv = new DataView(buf),
    n = dv.getUint32(0, true),
    head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  let at = 4 + n;
  const take = (T, count) => {
    at = (at + 3) & ~3;
    const a = new T(buf, at, count);
    at += a.byteLength;
    return a;
  };
  return head.shapes.map((s) => {
    const k = s.verts * 3,
      q = take(Int16Array, k),
      normal = take(Int8Array, k),
      c = take(Uint8Array, k),
      index = take(Uint16Array, s.tris * 3),
      position = new Float32Array(k),
      color = new Float32Array(k);
    for (let i = 0; i < k; i++) {
      const a = i % 3;
      position[i] = s.min[a] + ((q[i] + 32768) / 65535) * (s.max[a] - s.min[a]);
      color[i] = unSrgb[c[i]];
    }
    return { ...s, position, normal, color, index };
  });
}

async function unzip(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  const b = await r.arrayBuffer();
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

let loaded = null;
export function loadShapes() {
  loaded ??= Promise.all(FILES.map((f) => unzip(new URL(`../../../${f}`, import.meta.url).href))).then((bufs) => {
    const out = new Map();
    for (const buf of bufs)
      for (const s of parseShapes(buf)) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(s.position, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(s.normal, 3, true));
        g.setAttribute('color', new THREE.BufferAttribute(s.color, 3));
        g.setIndex(new THREE.BufferAttribute(s.index, 1));
        g.computeBoundingBox();
        g.userData.size = g.boundingBox.getSize(new THREE.Vector3());
        g.userData.h = s.h;
        g.userData.w = s.w;
        out.set(s.name, g);
      }
    return out;
  });
  loaded.catch(() => (loaded = null));
  return loaded;
}
