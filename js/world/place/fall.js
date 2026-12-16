// Moving things of a place: the water that falls over the edge of the side valley, its spray, and birds that circle before the wall
// (small, so that the wall is large). Everything moves by the air's clock (js/render/air.js uNsTime) in the shader; nothing per frame.
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../../render/hooks.js';
import { defineMaterial, newMat } from '../../render/materials.js';

let defined = false;
function define() {
  if (defined) return;
  defined = true;
  defineMaterial('fall', {
    type: 'standard',
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    shadow: 'none',
  });
  defineMaterial('spray', {
    type: 'standard',
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    shadow: 'none',
  });
  defineMaterial('bird', { type: 'basic', color: 0x16181a, side: THREE.DoubleSide, shadow: 'none' });
}
// F: { x, z, top, bottom, pool: [x, z], r }
export function createFall(F) {
  define();
  const g = new THREE.Group();
  g.name = 'waterfall';
  const G = 9.81,
    T = Math.sqrt((2 * (F.top - F.bottom)) / G),
    pos = [],
    uv = [],
    nor = [],
    idx = [],
    rows = 40,
    cols = 8;
  // three sheets, one behind the other: water leaves the edge at walking pace, falls freely, spreads; v counts the seconds of its fall
  for (const [out, wide, k] of [
    [2.1, 1.0, 0],
    [1.75, 0.8, 1],
    [2.45, 0.55, 2],
  ]) {
    const b = pos.length / 3;
    for (let r = 0; r <= rows; r++)
      for (let c = 0; c <= cols; c++) {
        const t = (r / rows) * T,
          u = (c / cols) * 2 - 1,
          w = (1.5 + 2.3 * (t / T)) * wide,
          y = F.top + 0.12 - 0.5 * G * t * t;
        pos.push(F.x + u * w + ((k - 1) * 0.5 * t) / T, y, F.z + out * t + 0.35 * (1 - u * u) * t);
        nor.push(0, 0.35, 0.94);
        uv.push(u + k * 7, t);
        if (r < rows && c < cols) {
          const i = b + r * (cols + 1) + c;
          idx.push(i, i + cols + 1, i + 1, i + 1, i + cols + 1, i + cols + 2);
        }
      }
  }
  const a = new THREE.BufferGeometry();
  a.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  a.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  a.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  a.setIndex(idx);
  const m = addShaderHook(newMat('fall', { defines: { NS_MATTE: '', NS_OWN_SHADE: '' } }), 'ns-fall', (sh) => {
    injectAfter(sh, 'vertex', 'common', 'varying vec2 vFall;');
    injectAfter(
      sh,
      'vertex',
      'begin_vertex',
      'vFall = uv; { float s = uv.y; transformed.x += sin( uNsTime * 0.9 + s * 1.7 ) * 0.05 * s * s; }',
    );
    injectAfter(sh, 'fragment', 'lights_pars_begin', 'varying vec2 vFall;');
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `float u = fract( vFall.x / 7.0 + 0.5 ) * 7.0 - 3.5, t = vFall.y, run = t * 2.6 - uNsTime * 2.6; vec2 q = vec2( vFall.x * 5.0, run );
      float s = nsBlob( q * vec2( 1.0, 0.9 ) ) * 0.45 + nsBlob( q * vec2( 3.1, 0.6 ) + 9.0 ) * 0.35 + nsBlob( q * vec2( 7.0, 2.2 ) + 3.0 ) * 0.20, side = 1.0 - smoothstep( 0.55, 1.0, abs( u ) + 0.25 * ( s - 0.5 ) );
      diffuseColor.rgb = vec3( 0.80, 0.86, 0.90 ); diffuseColor.a = side * smoothstep( 0.22 + 0.10 * t, 0.62 + 0.06 * t, s + 0.10 ) * mix( 0.92, 0.55, smoothstep( 1.0, 3.6, t ) );`,
    );
  });
  const sheet = new THREE.Mesh(a, m);
  sheet.name = 'fall';
  sheet.raycast = () => {};
  sheet.renderOrder = 4;
  g.add(sheet);
  // spray at the foot: soft clouds that rise, drift and go
  const n = 26,
    q = new THREE.InstancedBufferGeometry();
  q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  q.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  q.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const f = i * 2.39996,
      r = Math.sqrt((i + 0.5) / n);
    at.set([Math.cos(f) * r * 4.2, Math.sin(f) * r * 3.4, i / n, 1.6 + ((i * 7) % 5) * 0.5], i * 4);
  }
  q.setAttribute('aSpray', new THREE.InstancedBufferAttribute(at, 4));
  q.instanceCount = n;
  const foot = new THREE.Vector3(F.x, F.bottom, F.z + 2.1 * T);
  q.boundingSphere = new THREE.Sphere(foot.clone(), 16);
  const p = addShaderHook(newMat('spray', { defines: { NS_MATTE: '', NS_OWN_SHADE: '' } }), 'ns-spray', (sh) => {
    sh.uniforms.uFoot = { value: foot };
    injectAfter(sh, 'vertex', 'common', 'attribute vec4 aSpray; uniform vec3 uFoot; varying vec3 vPuff;');
    injectAfter(
      sh,
      'vertex',
      'begin_vertex',
      `float life = fract( aSpray.z + uNsTime * 0.16 ), size = aSpray.w * ( 0.5 + 1.5 * life ); vPuff = vec3( position.xy, life ); vec3 c = uFoot + vec3( aSpray.x, 0.3, aSpray.y ) + vec3( 0.5 * life, 5.0 * life * ( 1.2 - 0.5 * life ), 2.2 * life ); vec3 r = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] ), w = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] ); transformed = c + ( r * position.x + w * position.y ) * size;`,
    );
    injectAfter(sh, 'fragment', 'lights_pars_begin', 'varying vec3 vPuff;');
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      'float l = length( vPuff.xy ); diffuseColor.rgb = vec3( 0.82, 0.87, 0.90 ); diffuseColor.a = 0.20 * smoothstep( 1.0, 0.1, l + 0.5 * ( nsBlob( vPuff.xy * 2.3 + vPuff.z * 3.0 + gl_FragCoord.xy * 0.0 ) - 0.5 ) ) * smoothstep( 0.0, 0.15, vPuff.z ) * smoothstep( 1.0, 0.5, vPuff.z );',
    );
  });
  const mist = new THREE.Mesh(q, p);
  mist.name = 'spray';
  mist.raycast = () => {};
  mist.renderOrder = 5;
  g.add(mist);
  for (const o of g.children) o.matrixAutoUpdate = false;
  return g;
}

// its sound: a low roar that fills out as one comes near, a hiss close by, from the side it stands on. I: the Instrument of js/audio.js
export function fallSound(F) {
  let on = null;
  const foot = new THREE.Vector3(F.x, F.bottom, F.z + 8),
    top = new THREE.Vector3(F.x, F.top, F.z),
    at = new THREE.Vector3(),
    ray = new THREE.Line3(foot, top);
  const play = (I, camera, facing, quiet) => {
    if (on?.I !== I) {
      stop();
      const g = I.gain(0),
        h = I.gain(0),
        low = I.filter('lowpass', 700, 0.4),
        high = I.filter('bandpass', 3200, 0.4),
        pan = I.ac.createStereoPanner(),
        a = I.loop(I.brown),
        b = I.loop(I.hiss);
      a.connect(low).connect(g).connect(pan);
      b.connect(high).connect(h).connect(pan);
      pan.connect(I.dry);
      on = { I, g, h, low, pan, a, b };
    }
    ray.closestPointToPoint(camera.position, true, at);
    const d = camera.position.distanceTo(at),
      t = I.ac.currentTime,
      near = 1 / (1 + (d / 26) ** 1.6);
    at.sub(camera.position).normalize();
    on.g.gain.setTargetAtTime(quiet ? 0 : 0.5 * near, t, 0.2);
    on.h.gain.setTargetAtTime(quiet ? 0 : 0.1 * near * near, t, 0.2);
    on.low.frequency.setTargetAtTime(260 + 1500 * near, t, 0.2);
    on.pan.pan.setTargetAtTime((at.z * facing.x - at.x * facing.z) * 0.6 * (1 - 0.6 * near), t, 0.15);
  };
  const stop = () => {
    if (!on) return;
    for (const s of [on.a, on.b])
      try {
        s.stop();
      } catch {
        /* was never started */
      }
    on.pan.disconnect();
    on = null;
  };
  return { play, stop };
}

// rings: [x, y, z, radius, how many]
export function createBirds(rings) {
  define();
  const list = [];
  for (const [x, y, z, r, k] of rings)
    for (let i = 0; i < k; i++)
      list.push([
        x,
        y + (((i * 37) % 11) - 5) * 1.6,
        z,
        r * (0.75 + ((i * 53) % 17) / 34),
        i * 2.39996 + x,
        (0.16 + ((i * 29) % 7) * 0.012) * (i % 5 === 4 ? -1 : 1),
      ]);
  const g = new THREE.InstancedBufferGeometry(),
    V = [
      [0, 0, 0.28],
      [0, 0, -0.22],
      [-0.34, 0, 0.02],
      [-0.78, 0, -0.16],
      [0.34, 0, 0.02],
      [0.78, 0, -0.16],
      [0, 0, -0.42],
    ];
  g.setAttribute('position', new THREE.Float32BufferAttribute(V.flat(), 3));
  g.setIndex([0, 1, 2, 1, 3, 2, 0, 4, 1, 1, 4, 5, 1, 0, 6]);
  const a = new Float32Array(list.length * 4),
    b = new Float32Array(list.length * 2);
  list.forEach((v, i) => {
    a.set(v.slice(0, 4), i * 4);
    b.set(v.slice(4), i * 2);
  });
  g.setAttribute('aRing', new THREE.InstancedBufferAttribute(a, 4));
  g.setAttribute('aWay', new THREE.InstancedBufferAttribute(b, 2));
  g.instanceCount = list.length;
  const m = addShaderHook(newMat('bird'), 'ns-bird', (sh) => {
    injectAfter(sh, 'vertex', 'common', 'attribute vec4 aRing; attribute vec2 aWay;');
    injectAfter(
      sh,
      'vertex',
      'begin_vertex',
      `float f = aWay.x + uNsTime * aWay.y, s = sign( aWay.y ), glide = smoothstep( - 0.2, 0.5, sin( uNsTime * 0.5 + aWay.x * 3.0 ) ); vec3 e = vec3( cos( f ), 0.0, sin( f ) ), go = vec3( - e.z, 0.0, e.x ) * s, c = vec3( aRing.x, aRing.y, aRing.z ) + e * aRing.w * ( 1.0 + 0.2 * sin( f * 0.37 + aWay.x ) ) + vec3( 0.0, 5.0 * sin( f * 0.61 + aWay.x * 2.0 ), 0.0 );
      float wing = abs( position.x ), flap = mix( 0.10 + 0.55 * sin( uNsTime * 9.0 + aWay.x * 5.0 ), 0.16, glide ); vec3 up = normalize( vec3( 0.0, 1.0, 0.0 ) - e * 0.45 ), side = normalize( cross( up, go ) ); transformed = c + 1.25 * ( side * position.x + go * position.z + up * wing * flap );`,
    );
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'birds';
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.matrixAutoUpdate = false;
  return mesh;
}
