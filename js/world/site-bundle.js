// Site bundle reader (plan 0.4d): one site's ground, forest, masks and water as plain typed arrays, the same in the
// browser and in node. Written by tools/bake/export.py into sites/<site>/; bundle.json there describes every file.
//
//   const b = await loadBundle('sites/creek-valley/');        // folder or bundle.json; in node also a path or file: URL
//   b.height(x, z)                  true ground height in scene units at scene (x, z), bilinear, clamped at the edge
//   b.parkHeight(x, z)              the ground the app has today: park.json's own 2 m terrain, the same numbers everywhere
//   b.forest.crowns[i]              { id, x, z, height, trunk: { x, y, z, detected, confidence, ... }, ... }
//   await b.raster('canopy')        { data: Uint8Array, nx, nz, channels, at(x, z), value(x, z), ... }, decoded once
//   b.url('normal')                 the file itself, for a three.js TextureLoader
//
// All coordinates handed out here are SCENE coordinates: X east, Y up, Z south (js/design-core.js V(), js/move.js
// fromData). forest.json itself is in data-local axes (x east, y north), like park.json. No three.js in this file.

const isNode = typeof process !== 'undefined' && !!process.versions?.node;
const SCHEMA = 'nature-studio/site-bundle@3';

async function inflate(bytes, format) {
  // 'gzip' | 'deflate' (zlib); DecompressionStream: browsers and node 18+
  return new Uint8Array(
    await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format))).arrayBuffer(),
  );
}

function baseOf(url) {
  // → absolute folder URL, ending in '/'
  let s = String(url).replace(/bundle\.json(\?.*)?$/, '');
  if (s && !s.endsWith('/')) s += '/';
  if (/^[a-z][a-z0-9+.-]+:/i.test(s) && !/^[a-z]:[\\/]/i.test(s)) return s; // a real scheme, not a Windows drive
  if (isNode && !globalThis.document?.baseURI) {
    // (a test may have a dummy of a page)
    const p = s.replace(/\\/g, '/');
    const abs = /^([a-z]:)?\//i.test(p) ? p : `${process.cwd().replace(/\\/g, '/')}/${p}`;
    return (
      'file:///' +
      abs
        .replace(/^\//, '')
        .split('/')
        .map((x, i) => (i === 0 && /^[a-z]:$/i.test(x) ? x : encodeURIComponent(x)))
        .join('/')
    );
  }
  return new URL(s || './', document.baseURI).href;
}

async function readBytes(href) {
  if (href.startsWith('file:')) return new Uint8Array(await (await import('node:fs/promises')).readFile(new URL(href)));
  const r = await fetch(href);
  if (!r.ok) throw new Error(`site bundle: ${r.status} for ${href}`);
  return new Uint8Array(await r.arrayBuffer());
}
const readJson = async (href) => JSON.parse(new TextDecoder().decode(await readBytes(href)));
const bytes64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// ------------------------------------------------------------------ PNG, 8 bit, not interlaced (all the bake writes)
// Read here, not through <img>, so the numbers are exact (no colour management) and node can read them too.
export async function decodePng(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0) !== 0x89504e47) throw new Error('not a PNG');
  let nx = 0,
    nz = 0,
    channels = 0;
  const idat = [];
  for (let p = 8; p < b.length;) {
    const len = dv.getUint32(p),
      type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]),
      at = p + 8;
    if (type === 'IHDR') {
      nx = dv.getUint32(at);
      nz = dv.getUint32(at + 4);
      channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[b[at + 9]];
      if (b[at + 8] !== 8 || !channels || b[at + 12]) throw new Error('PNG: only 8-bit grey / RGB(A), not interlaced');
    } else if (type === 'IDAT') idat.push(b.subarray(at, at + len));
    else if (type === 'IEND') break;
    p = at + len + 4;
  }
  const raw = await inflate(await new Blob(idat).arrayBuffer(), 'deflate'),
    row = nx * channels,
    out = new Uint8Array(row * nz);
  for (let y = 0, s = 0, o = 0; y < nz; y++, o += row) {
    const f = raw[s++];
    for (let i = 0; i < row; i++, s++) {
      const a = i >= channels ? out[o + i - channels] : 0,
        u = y ? out[o + i - row] : 0,
        c = y && i >= channels ? out[o + i - row - channels] : 0;
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = u;
      else if (f === 3) pred = (a + u) >> 1;
      else if (f === 4) {
        const q = a + u - c,
          da = Math.abs(q - a),
          du = Math.abs(q - u),
          dc = Math.abs(q - c);
        pred = da <= du && da <= dc ? a : du <= dc ? u : c;
      }
      out[o + i] = raw[s] + pred;
    }
  }
  return { data: out, nx, nz, channels };
}

// ------------------------------------------------------------------ grids
// Bilinear read of one channel; positions are cell centres (x0, z0 = the first one), clamped at the edge.
function bilinear(data, g, x, z, channels = 1, ch = 0) {
  const c = Math.min(Math.max((x - g.x0) / g.step, 0), g.nx - 1),
    r = Math.min(Math.max((z - g.z0) / g.step, 0), g.nz - 1);
  const c0 = Math.min(Math.floor(c), g.nx - 2),
    r0 = Math.min(Math.floor(r), g.nz - 2),
    u = c - c0,
    v = r - r0;
  const i = (r0 * g.nx + c0) * channels + ch,
    j = i + g.nx * channels;
  return (data[i] * (1 - u) + data[i + channels] * u) * (1 - v) + (data[j] * (1 - u) + data[j + channels] * u) * v;
}

function undelta(d, nx, nz) {
  // Int16 wrap-around arithmetic, in place
  for (let r = 0, i = 0; r < nz; r++) {
    for (let c = 0, left = 0; c < nx; c++, i++) {
      left = ((left + d[i]) << 16) >> 16;
      d[i] = left + (r ? d[i - nx] : 0);
    }
  }
  return d;
}

function readForest(doc) {
  const at = Object.fromEntries(doc.columns.map((k, i) => [k, i])),
    app = new Map();
  for (const kind of ['hammock', 'scan']) for (const [id, x, y] of doc.app[kind]) app.set(id, { kind, x, z: -y });
  const crowns = doc.crowns.map((r) => {
    const g = (k) => r[at[k]];
    return {
      id: g('id'),
      x: g('x'),
      z: -g('y'),
      height: g('height'),
      diameter: g('diameter'),
      base: g('base'),
      center: { x: g('cx'), z: -g('cy') },
      trunk: {
        x: g('trunk_x'),
        y: g('ground'),
        z: -g('trunk_y'),
        detected: g('detected') === 1,
        confidence: g('confidence'),
        leanX: g('lean_x'),
        leanZ: -g('lean_y'),
        traced: g('traced'),
      },
      cover: g('cover'),
      roof: g('roof'),
      tint: g('tint'),
      species: (at.kind != null ? doc.kinds?.[g('kind')] : null) ?? doc.species[g('id')] ?? null, // a real place says conifer or broadleaf
      radiusProfile: Float32Array.from(bytes64(g('radius_profile')), (v) => v / 10), // metres, ground → treetop
      densityProfile: Float32Array.from(bytes64(g('density_profile')), (v) => v / 255),
      ...(at.sun != null && { sun: g('sun') }), // a place of our own: whether the rock lets the sun to it
      app: app.get(g('id')) ?? null, // where the app draws this tree today, if it does
    };
  });
  const stems = doc.stems.map(([x, y, ground, traced, confidence, lx, ly]) => ({
    x,
    y: ground,
    z: -y,
    traced,
    confidence,
    leanX: lx,
    leanZ: -ly,
  }));
  return { crowns, stems, byId: new Map(crowns.map((c) => [c.id, c])) };
}

// ------------------------------------------------------------------ the bundle
export async function loadBundle(url) {
  const base = baseOf(url),
    info = await readJson(base + 'bundle.json');
  if (info.schema !== SCHEMA) throw new Error(`site bundle: schema ${info.schema}, this reader knows ${SCHEMA}`);
  const H = info.heights,
    grid = info.grids[H.grid];
  const K = info.park_heights,
    parkGrid = info.grids[K.grid];
  const ground = async (h, g) => {
    const packed = await readBytes(base + h.file),
      raw = packed[0] === 0x1f && packed[1] === 0x8b ? await inflate(packed, 'gzip') : packed; // a server may have unpacked it already
    if (raw.length !== g.nx * g.nz * 2)
      throw new Error(`site bundle: ${h.file} holds ${raw.length} bytes, expected ${g.nx * g.nz * 2}`);
    return undelta(new Int16Array(raw.buffer, raw.byteOffset, g.nx * g.nz), g.nx, g.nz); // every platform we run on is little-endian
  };
  const [heights, parkHeights, forestDoc] = await Promise.all([
    ground(H, grid),
    ground(K, parkGrid),
    readJson(base + info.forest.file),
  ]);
  const rasters = new Map();
  const height = (x, z) => bilinear(heights, grid, x, z) * H.scale;

  const bundle = {
    info,
    base,
    site: info.site,
    origin: info.frames.origin_utm,
    grid,
    heights,
    heightScale: H.scale, // heights[row * nx + col] * heightScale = metres; row 0 = north
    height,
    // The ground as today's app has it, for what must not move: saved designs, recorded runs, the legacy profile. It is
    // park.json's own 2 m grid, not height() moved: the app's ground sits 0.75 m east and 0.28 to 0.54 m south of the points
    // it came from, AND height() was refilled under houses, bridges, water and thickets, where the two differ by up to metres.
    parkHeight: (x, z) => bilinear(parkHeights, parkGrid, x, z) * K.scale,
    bounds: {
      x0: grid.x0,
      x1: grid.x0 + (grid.nx - 1) * grid.step,
      z0: grid.z0,
      z1: grid.z0 + (grid.nz - 1) * grid.step,
    },
    forest: readForest(forestDoc),
    creek: info.creek ?? null,
    url: (name) => base + (info.rasters[name] ?? info[name]).file,
    raster(name) {
      const m = info.rasters[name];
      if (!m)
        throw new Error(
          `site bundle: ${info.site} has no raster "${name}" (it has ${Object.keys(info.rasters).join(', ')})`,
        );
      if (!m.file.endsWith('.png'))
        throw new Error(`site bundle: ${m.file} is a photo, load it as a texture from url('${name}')`);
      if (!rasters.has(name)) {
        rasters.set(
          name,
          readBytes(base + m.file)
            .then(decodePng)
            .then((p) => {
              const g = info.grids[m.grid],
                scale = m.scale ?? 1,
                offset = m.offset ?? 0;
              if (p.nx !== g.nx || p.nz !== g.nz)
                throw new Error(`site bundle: ${m.file} is ${p.nx} x ${p.nz}, its grid is ${g.nx} x ${g.nz}`);
              return {
                ...p,
                grid: g,
                meta: m,
                at: (x, z, ch = 0) => {
                  // nearest sample, raw byte: for classes
                  const c = Math.min(Math.max(Math.round((x - g.x0) / g.step), 0), g.nx - 1),
                    r = Math.min(Math.max(Math.round((z - g.z0) / g.step), 0), g.nz - 1);
                  return p.data[(r * g.nx + c) * p.channels + ch];
                },
                value: (x, z, ch = 0) => bilinear(p.data, g, x, z, p.channels, ch) * scale + offset, // smooth, in the raster's unit
              };
            }),
        );
      }
      const p = rasters.get(name);
      p.catch(() => {
        if (rasters.get(name) === p) rasters.delete(name);
      }); // a failed download is tried again next time
      return p;
    },
  };
  return bundle;
}
