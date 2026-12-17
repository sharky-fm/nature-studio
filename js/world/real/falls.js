// A high waterfall of a real place, such as the Staubbach Falls: water that leaves a lip and falls free for hundreds of metres,
// breaking up into spray on the way (Staub: dust) and swaying in the wind, so that what reaches the foot is mostly mist.
// F: { x, z, top, bottom, out: [x, z], pool: [x, z] } from bundle.json place.falls (tools/places/real/build.py find_falls).
//
//   const f = createFalls(F)            → { group, sound(I, camera, facing, quiet), stop() }
// Everything moves by the air's clock (uNsTime) in the shaders; nothing per frame but the sound.
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../../render/hooks.js';
import { defineMaterial, newMat } from '../../render/materials.js';

let defined = false;
function define() {
  if (defined) return;
  defined = true;
  for (const r of ['realFall', 'realMist'])
    defineMaterial(r, {
      type: 'standard',
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      shadow: 'none',
    });
}
const G = 9.81;

export function createFalls(F) {
  define();
  const group = new THREE.Group();
  group.name = F.name || 'falls';
  const drop = F.top - F.bottom,
    T = Math.sqrt((2 * drop) / G) * 1.25, // air holds the spray back: longer than a stone would take
    ox = F.out[0],
    oz = F.out[1],
    sx = -oz,
    sz = ox, // sideways
    rows = 64,
    cols = 10,
    pos = [],
    uv = [],
    nor = [],
    idx = [];
  // two veils, one a little behind the other; u -1..1 across, v the seconds of the fall
  for (const [k, wide, back] of [
    [0, 1, 0],
    [1, 0.75, 1.5],
  ]) {
    const b = pos.length / 3;
    for (let r = 0; r <= rows; r++)
      for (let c = 0; c <= cols; c++) {
        const f = r / rows,
          t = f * T,
          u = (c / cols) * 2 - 1,
          y = F.top + 0.2 - drop * f * (0.35 + 0.65 * f), // slower at first (it leaves the lip), then as a heavy spray
          w = (3.5 + 40 * Math.pow(f, 1.5)) * wide,
          out = 1.5 + 2.6 * t + back;
        pos.push(F.x + ox * out + sx * u * w, y, F.z + oz * out + sz * u * w);
        nor.push(ox, 0.3, oz);
        uv.push(u + k * 9, f);
        if (r < rows && c < cols) {
          const i = b + r * (cols + 1) + c;
          idx.push(i, i + cols + 1, i + 1, i + 1, i + cols + 1, i + cols + 2);
        }
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const side = new THREE.Vector3(sx, 0, sz);
  const veil = addShaderHook(
    newMat('realFall', { defines: { NS_MATTE: '', NS_OWN_SHADE: '' } }),
    'real-fall-v1',
    (sh) => {
      sh.uniforms.uSide = { value: side };
      sh.uniforms.uDrop = { value: drop };
      injectAfter(sh, 'vertex', 'common', 'varying vec2 vFall; uniform vec3 uSide; uniform float uDrop;');
      // the wind swings the lower veil from side to side, slowly, and the whole fall breathes
      injectAfter(
        sh,
        'vertex',
        'begin_vertex',
        'vFall = uv; { float f = uv.y; transformed += uSide * ( sin( uNsTime * 0.21 + f * 1.3 ) * 9.0 + sin( uNsTime * 0.57 + f * 3.1 ) * 3.0 ) * f * f; transformed.y += sin( uNsTime * 0.3 ) * 2.0 * f; }',
      );
      injectAfter(sh, 'fragment', 'lights_pars_begin', 'varying vec2 vFall;');
      injectAfter(
        sh,
        'fragment',
        'map_fragment',
        `float u = fract( vFall.x / 9.0 + 0.5 ) * 9.0 - 4.5, f = vFall.y, run = f * 14.0 - uNsTime * ( 1.3 + 1.5 * f );
      vec2 q = vec2( vFall.x * ( 7.0 - 4.5 * f ), run );
      float s = nsBlob( q * vec2( 1.0, 0.8 ) ) * 0.45 + nsBlob( q * vec2( 3.2, 0.5 ) + 9.0 ) * 0.33 + nsBlob( q * vec2( 8.0, 1.6 ) + 3.0 ) * 0.22;
      float edge = 1.0 - smoothstep( 0.35 + 0.35 * f, 1.0, abs( u ) + 0.35 * ( s - 0.5 ) );
      float streak = smoothstep( 0.30 + 0.25 * f, 0.70, s + 0.10 );   // a rope of water at the lip, dust lower down
      diffuseColor.rgb = vec3( 0.95, 0.97, 1.0 );
      diffuseColor.a = edge * mix( streak, 0.8 * smoothstep( 0.05, 0.75, s ), smoothstep( 0.15, 0.75, f ) ) * mix( 1.0, 0.6, smoothstep( 0.3, 1.0, f ) );`,
      );
    },
  );
  const sheet = new THREE.Mesh(g, veil);
  sheet.name = 'fall';
  sheet.raycast = () => {};
  sheet.renderOrder = 4;
  group.add(sheet);
  // mist: soft clouds along the lower half and round the foot, drifting out and rising, coming and going
  const n = 90,
    q = new THREE.InstancedBufferGeometry();
  q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  q.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  q.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const f = 0.35 + 0.65 * Math.sqrt((i + 0.5) / n),
      a = i * 2.39996,
      t = f * T,
      w = 3.5 + 40 * Math.pow(f, 1.5),
      out = 1.5 + 2.6 * t,
      u = Math.cos(a) * 0.8;
    at.set(
      [F.x + ox * out + sx * u * w, F.top - drop * f * (0.35 + 0.65 * f), F.z + oz * out + sz * u * w, i / n],
      i * 4,
    );
  }
  q.setAttribute('aMist', new THREE.InstancedBufferAttribute(at, 4));
  q.instanceCount = n;
  q.boundingSphere = new THREE.Sphere(new THREE.Vector3(F.x + ox * 20, (F.top + F.bottom) / 2, F.z + oz * 20), drop);
  const mist = addShaderHook(
    newMat('realMist', { defines: { NS_MATTE: '', NS_OWN_SHADE: '' } }),
    'real-mist-v1',
    (sh) => {
      sh.uniforms.uOut = { value: new THREE.Vector3(ox, 0, oz) };
      sh.uniforms.uSide = { value: side };
      sh.uniforms.uBottom = { value: F.bottom };
      injectAfter(
        sh,
        'vertex',
        'common',
        'attribute vec4 aMist; uniform vec3 uOut, uSide; uniform float uBottom; varying vec3 vPuff;',
      );
      injectAfter(
        sh,
        'vertex',
        'begin_vertex',
        `float life = fract( aMist.w * 7.31 + uNsTime * 0.05 ), low = smoothstep( 120.0, 0.0, aMist.y - uBottom ), size = mix( 7.0, 22.0, low ) * ( 0.6 + 0.8 * life );
      vec3 c = aMist.xyz + uOut * ( 14.0 * life * low ) + vec3( 0.0, 10.0 * life * low - 6.0 * life * ( 1.0 - low ), 0.0 ) + uSide * sin( uNsTime * 0.21 + 1.3 ) * 9.0 * ( 1.0 - low * 0.5 );
      c.y = max( c.y, uBottom + size * 0.4 ); vPuff = vec3( position.xy, life );
      vec3 r = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] ), w = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] ); transformed = c + ( r * position.x + w * position.y ) * size;`,
      );
      injectAfter(sh, 'fragment', 'lights_pars_begin', 'varying vec3 vPuff;');
      injectAfter(
        sh,
        'fragment',
        'map_fragment',
        'float l = length( vPuff.xy ); diffuseColor.rgb = vec3( 0.88, 0.91, 0.94 ); diffuseColor.a = 0.26 * smoothstep( 1.0, 0.15, l + 0.45 * ( nsBlob( vPuff.xy * 2.1 + vPuff.z * 4.0 ) - 0.5 ) ) * smoothstep( 0.0, 0.2, vPuff.z ) * smoothstep( 1.0, 0.55, vPuff.z );',
      );
    },
  );
  const puffs = new THREE.Mesh(q, mist);
  puffs.name = 'spray';
  puffs.raycast = () => {};
  puffs.renderOrder = 5;
  group.add(puffs);
  for (const o of group.children) o.matrixAutoUpdate = false;

  // ---- its sound: assets/sound/falls.ogg (tools/assets/falls.py), loud at the foot, a far roar across the valley
  const foot = new THREE.Vector3(F.pool[0], F.bottom + 10, F.pool[1]),
    lip = new THREE.Vector3(F.x, F.top, F.z),
    line = new THREE.Line3(foot, lip),
    near = new THREE.Vector3();
  let on = null,
    buf = null,
    asked = false;
  const sound = (I, camera, facing, quiet) => {
    if (!buf) {
      if (!asked) {
        asked = true;
        fetch(new URL('../../../assets/sound/falls.ogg', import.meta.url))
          .then((r) => r.arrayBuffer())
          .then((b) => I.ac.decodeAudioData(b))
          .then((b) => (buf = b))
          .catch((e) => console.warn('falls sound: ' + e.message));
      }
      return;
    }
    if (on?.I !== I) {
      stop();
      const g = I.gain(0),
        cut = I.filter('lowpass', 1200, 0.5),
        pan = I.ac.createStereoPanner(),
        s = I.loop(buf);
      s.connect(cut).connect(g).connect(pan).connect(I.dry);
      on = { I, g, cut, pan, s };
    }
    line.closestPointToPoint(camera.position, true, near);
    const d = camera.position.distanceTo(near),
      t = I.ac.currentTime,
      k = 1 / (1 + (d / 70) ** 1.5);
    near.sub(camera.position).normalize();
    on.g.gain.setTargetAtTime(quiet ? 0 : 0.85 * k, t, 0.3);
    on.cut.frequency.setTargetAtTime(500 + 9000 * k * k, t, 0.3);
    on.pan.pan.setTargetAtTime((near.z * facing.x - near.x * facing.z) * 0.7 * (1 - 0.5 * k), t, 0.2);
  };
  const stop = () => {
    if (!on) return;
    try {
      on.s.stop();
    } catch {
      /* never started */
    }
    on.pan.disconnect();
    on = null;
  };
  return {
    group,
    sound,
    stop,
    dispose() {
      stop();
      g.dispose();
      q.dispose();
      veil.dispose();
      mist.dispose();
    },
  };
}
