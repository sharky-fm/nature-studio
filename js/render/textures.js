// Pictures for the default look: texture arrays, cut-outs whose small mip levels stay as full as the big one, and the
// sky picture that lights the scene. Everything here loads once and stays (texture.userData.shared = true).
import * as THREE from 'three';
import { readCutout, readPixels } from './pixel-work.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const url = (path) => new URL('../../' + path, import.meta.url).href;

// Pictures are read by two workers (pixel-worker.js); a browser without them reads them here.
let readers = null,
  next = 1;
const asked = new Map();
function ask(cutout, ...args) {
  const here = () => (cutout ? readCutout : readPixels)(...args);
  if (!readers) {
    const answer = ({ data }) => {
      const q = asked.get(data.id);
      asked.delete(data.id);
      if (data.error) q?.reject(new Error(data.error));
      else q?.resolve(data.result);
    };
    const fail = (e) => {
      e.preventDefault?.();
      readers = [];
      for (const q of asked.values()) q.here().then(q.resolve, q.reject);
      asked.clear();
    };
    try {
      readers =
        typeof OffscreenCanvas === 'undefined'
          ? []
          : [0, 1].map(() =>
              Object.assign(new Worker(new URL('./pixel-worker.js', import.meta.url), { type: 'module' }), {
                onmessage: answer,
                onerror: fail,
              }),
            );
    } catch {
      readers = [];
    }
  }
  if (!readers.length) return here();
  return new Promise((resolve, reject) => {
    const id = next++;
    asked.set(id, { resolve, reject, here });
    readers[id % readers.length].postMessage({ id, cutout, args });
  });
}
// A picture's pixels, as they are in the file: { data, width, height }. width, height: of the result.
export const pixels = (path, width = 0, height = 0) =>
  ask(false, /^[a-z]+:/i.test(path) ? path : url(path), width, height);

const keep = (t, name) => {
  t.name = name;
  t.userData.shared = true;
  return t;
};

// A sheet of square pictures under each other → one texture array; layer 0 is the top one.
export async function arrayTexture(path, { srgb = false, aniso = 8 } = {}) {
  const p = await pixels(path),
    n = p.width,
    layers = p.height / n;
  const t = new THREE.DataArrayTexture(new Uint8Array(p.data.buffer), n, n, layers);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return keep(t, path);
}

// A cut-out (leaves, grass). Plain mip levels blur the edges away and a far tree goes bald, so every level's alpha is
// scaled until it covers the same share of the picture above `cut` as the big one does.
export async function cutoutTexture(path, { cut = 0.5, aniso = 4, cells = 1 } = {}) {
  const levels = await ask(true, url(path), cut, cells);
  const t = new THREE.DataTexture(
    levels[0].data,
    levels[0].width,
    levels[0].height,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  t.mipmaps = levels;
  t.generateMipmaps = false;
  t.flipY = false; // row 0 of the picture is v = 0
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return keep(t, path);
}

// The sky picture → a prefiltered light probe (PMREM) for scene.environment. `limit` cuts the sun out of it: the sun is
// a light of its own. Returns { env, sunTurn }: sunTurn = the angle of its brightest spot, atan2(x, z) as three.js looks it up.
export async function environment(renderer, path, { limit = 5, tint = [1, 1, 1] } = {}) {
  const t = await new RGBELoader().setDataType(THREE.FloatType).loadAsync(url(path)),
    d = t.image.data,
    w = t.image.width;
  let best = 0,
    at = 0;
  for (let i = 0; i < d.length; i += 4) {
    const l = d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722;
    if (l > best) {
      best = l;
      at = i / 4;
    }
    const k = l > limit ? limit / l : 1;
    d[i] *= k * tint[0];
    d[i + 1] *= k * tint[1];
    d[i + 2] *= k * tint[2];
  }
  const u = ((at % w) + 0.5) / w,
    a = (u - 0.5) * 2 * Math.PI,
    dir = [Math.cos(a), Math.sin(a)]; // three.js equirectUv: u = atan(z, x) / 2pi + 0.5
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.needsUpdate = true;
  const gen = new THREE.PMREMGenerator(renderer),
    rt = gen.fromEquirectangular(t);
  gen.dispose();
  t.dispose();
  return { env: rt.texture, sunTurn: Math.atan2(dir[0], dir[1]) };
}
