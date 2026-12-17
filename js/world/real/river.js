// The river of a real place (river.json, traced from its ground and photo by tools/places/real/river.py): a ribbon of water along its
// line at the level of the water, a little wider than the water so that the banks cut its edge and not the ribbon itself. Glacier
// water, milky grey-green, quick: ripples and white streaks that run down it at its own speed (faster where it falls steeper), the sky
// and the sun in it. Its sound is the rush and the babble of running water (assets/sound/rush.ogg, brook.ogg), from the nearest bit.
//
//   const r = createRiver(doc)          → { group, near(x, z) → { d, x, z, y }, sound(I, camera, facing, quiet), stop(), dispose() }
// Everything moves by the air's clock (uNsTime) in the shader; nothing per frame but the sound.
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../../render/hooks.js';
import { defineMaterial, newMat } from '../../render/materials.js';

let defined = false;
function define() {
  if (defined) return;
  defined = true;
  defineMaterial('realRiver', {
    type: 'standard',
    color: 0xffffff,
    roughness: 0.32,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    shadow: 'receive',
  });
}
const BANK = 2.2, // m: the ribbon goes on into each bank, lower, so that the ground cuts it
  SINK = 0.7;

export function createRiver(doc) {
  define();
  const p = doc.pts,
    n = p.length / 4,
    X = (i) => p[4 * i],
    Z = (i) => p[4 * i + 1],
    Y = (i) => p[4 * i + 2],
    W = (i) => p[4 * i + 3];
  // across: bank, edge, edge, bank. aFlow: metres down the river, across -1 .. 1, how steep (m down a m), 1 at the banks
  const pos = new Float32Array(n * 4 * 3),
    flow = new Float32Array(n * 4 * 4),
    idx = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1),
      b = Math.min(n - 1, i + 1),
      tx = X(b) - X(a),
      tz = Z(b) - Z(a),
      l = Math.hypot(tx, tz) || 1,
      ax = -tz / l,
      az = tx / l,
      steep = Math.max(0, Y(a) - Y(b)) / l;
    if (i) s += Math.hypot(X(i) - X(i - 1), Z(i) - Z(i - 1));
    const half = W(i) / 2;
    [
      [-half - BANK, -SINK, -1.25, 1],
      [-half, 0, -1, 0],
      [half, 0, 1, 0],
      [half + BANK, -SINK, 1.25, 1],
    ].forEach(([o, dy, t, bank], k) => {
      const v = i * 4 + k;
      pos.set([X(i) + ax * o, Y(i) + dy, Z(i) + az * o], v * 3);
      flow.set([s, t, steep, bank], v * 4);
    });
    if (i < n - 1)
      for (let k = 0; k < 3; k++) {
        const v = i * 4 + k;
        idx.push(v, v + 1, v + 4, v + 1, v + 5, v + 4); // facing up
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute(
    'normal',
    new THREE.BufferAttribute(
      new Float32Array(n * 4 * 3).map((_, k) => (k % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setAttribute('aFlow', new THREE.BufferAttribute(flow, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mat = addShaderHook(newMat('realRiver'), 'real-river-v1', (sh) => {
    // from afar the tiles of the ground are coarser than the channel and lie over the water: it is lifted a little with distance
    injectAfter(sh, 'vertex', 'common', 'attribute vec4 aFlow; varying vec4 vFlow; varying vec3 vRiv;');
    injectAfter(
      sh,
      'vertex',
      'begin_vertex',
      'vFlow = aFlow; { vec3 w = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; transformed.y += 2.6 * smoothstep( 150.0, 1500.0, distance( cameraPosition, w ) ); vRiv = w; }',
    );
    injectAfter(sh, 'fragment', 'lights_pars_begin', 'varying vec4 vFlow; varying vec3 vRiv; float rvFoam = 0.0;');
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `{ float along = vFlow.x, across = vFlow.y, steep = vFlow.z, bank = vFlow.w, d = distance( cameraPosition, vRiv );
      float speed = 2.2 + 9.0 * clamp( steep, 0.0, 0.25 ), t = uNsTime * speed;
      vec2 q = vec2( along - t, across * 4.0 );
      float s = nsBlob( q * vec2( 0.07, 1.4 ) ) * 0.45 + nsBlob( q * vec2( 0.21, 3.1 ) + 7.0 ) * 0.35 + nsBlob( vec2( along - t * 1.3, across * 12.0 ) * vec2( 0.6, 1.0 ) + 3.0 ) * 0.2;   // streaks, long down the river
      // white water: streaks that run with it, more where it falls steeper and along its edges where it breaks on the stones
      rvFoam = smoothstep( 0.66 - 0.3 * clamp( steep * 6.0, 0.0, 1.0 ) - 0.1 * smoothstep( 0.6, 1.0, abs( across ) ), 0.9, s ) * 0.85 * ( 1.0 - smoothstep( 300.0, 1600.0, d ) * 0.6 );
      vec3 milk = mix( vec3( 0.20, 0.25, 0.24 ), vec3( 0.36, 0.42, 0.40 ), nsBlob( vRiv.xz * 0.07 ) );   // glacier water: grey-green, cloudy
      diffuseColor.rgb = mix( milk, vec3( 0.86, 0.89, 0.88 ), rvFoam );
      float edge = 1.0 - smoothstep( 0.85, 1.2, abs( across ) + 0.12 * ( nsBlob( vRiv.xz * 0.9 ) - 0.5 ) );
      diffuseColor.a = edge * mix( 0.9, 1.0, rvFoam ); }`,
    );
    injectAfter(
      sh,
      'fragment',
      'normal_fragment_maps',
      `{ float along = vFlow.x - uNsTime * ( 2.2 + 9.0 * clamp( vFlow.z, 0.0, 0.25 ) ), k = 0.035 * ( 1.0 - smoothstep( 40.0, 400.0, distance( cameraPosition, vRiv ) ) * 0.7 ) * ( 1.0 - rvFoam * 0.6 );
      vec2 e = vec2( 0.35, 0.0 ); float h = nsBlob( vec2( along * 0.7, vFlow.y * 5.0 ) ) + nsBlob( vRiv.xz * 1.3 + uNsTime * 0.4 ) * 0.5;
      float hx = nsBlob( vec2( ( along + e.x ) * 0.7, vFlow.y * 5.0 ) ) + nsBlob( ( vRiv.xz + e.xy ) * 1.3 + uNsTime * 0.4 ) * 0.5, hz = nsBlob( vec2( along * 0.7, ( vFlow.y + 0.07 ) * 5.0 ) ) + nsBlob( ( vRiv.xz + e.yx ) * 1.3 + uNsTime * 0.4 ) * 0.5;
      normal = normalize( ( viewMatrix * vec4( normalize( vec3( - ( hx - h ) / e.x * k * 6.0, 1.0, - ( hz - h ) / e.x * k * 6.0 ) ), 0.0 ) ).xyz ); }`,
    );
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = doc.name || 'river';
  mesh.raycast = () => {};
  mesh.renderOrder = 3;
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.name = 'river';
  group.add(mesh);

  // the nearest bit of the river to a point, in 40 m squares of points
  const cells = new Map(),
    key = (x, z) => Math.floor(x / 40) * 4096 + Math.floor(z / 40);
  for (let i = 0; i < n; i++) {
    const k = key(X(i), Z(i));
    (cells.get(k) || cells.set(k, []).get(k)).push(i);
  }
  const hit = { d: Infinity, x: 0, z: 0, y: 0, i: -1 },
    near = (x, z, reach = 400) => {
      hit.d = Infinity;
      hit.i = -1;
      const m = Math.ceil(reach / 40);
      for (let a = -m; a <= m; a++)
        for (let b = -m; b <= m; b++)
          for (const i of cells.get(key(x + a * 40, z + b * 40)) || []) {
            const d = Math.hypot(X(i) - x, Z(i) - z) - W(i) / 2;
            if (d < hit.d) Object.assign(hit, { d, x: X(i), z: Z(i), y: Y(i), i });
          }
      return hit;
    };

  // ---- its sound: the rush of all of it and a little babble, two loops of different length, from the nearest bit, louder near
  const bufs = {},
    asked = { v: false };
  let on = null;
  const sound = (I, camera, facing, quiet) => {
    if (!bufs.rush || !bufs.brook) {
      if (!asked.v) {
        asked.v = true;
        for (const k of ['rush', 'brook'])
          fetch(new URL(`../../../assets/sound/${k}.ogg`, import.meta.url))
            .then((r) => r.arrayBuffer())
            .then((b) => I.ac.decodeAudioData(b))
            .then((b) => (bufs[k] = b))
            .catch((e) => console.warn(`river sound ${k}: ${e.message}`));
      }
      return;
    }
    if (on?.I !== I) {
      stop();
      const g = I.gain(0),
        cut = I.filter('lowpass', 1500, 0.5),
        pan = I.ac.createStereoPanner(),
        rush = I.loop(bufs.rush),
        brook = I.loop(bufs.brook),
        bg = I.gain(0.55);
      rush.connect(cut);
      brook.connect(bg).connect(cut);
      cut.connect(g).connect(pan).connect(I.dry);
      on = { I, g, cut, pan, srcs: [rush, brook] };
    }
    const c = camera.position,
      h = near(c.x, c.z, 300),
      t = I.ac.currentTime;
    if (h.i < 0) {
      on.g.gain.setTargetAtTime(0, t, 0.4);
      return;
    }
    const d = Math.hypot(Math.max(0, h.d), c.y - h.y),
      k = 1 / (1 + (d / 22) ** 1.6),
      dx = h.x - c.x,
      dz = h.z - c.z,
      l = Math.hypot(dx, dz) || 1;
    on.g.gain.setTargetAtTime(quiet ? 0 : 0.7 * k, t, 0.3);
    on.cut.frequency.setTargetAtTime(600 + 7000 * k, t, 0.3);
    on.pan.pan.setTargetAtTime(((dz / l) * facing.x - (dx / l) * facing.z) * 0.6 * (1 - 0.5 * k), t, 0.2);
  };
  const stop = () => {
    if (!on) return;
    for (const s of on.srcs)
      try {
        s.stop();
      } catch {
        /* never started */
      }
    on.pan.disconnect();
    on = null;
  };
  return {
    group,
    near,
    sound,
    stop,
    count: n,
    dispose() {
      stop();
      g.dispose();
      mat.dispose();
    },
  };
}
