// Shafts of sun under the trees: where the baked shade map has a hole in the canopy, the light that comes through it can
// be seen in the haze. One instanced mesh of long soft strips that lie along the sun's direction and turn to the camera;
// strong against the sun, faint with it, gone in the open and from above.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { AIR } from '../render/air.js';
import { LOOK, S } from '../render/look.js';
import { defineMaterial, newMat } from '../render/materials.js';

const _o = {},
  ROOM = 60,
  REACH = 46,
  STEP = 4.5,
  APART = 4.5;
const rnd = (a, b, s) => {
  const v = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

export function createShafts() {
  defineMaterial('shaft', {
    type: 'shader',
    kind: 'sky',
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    shadow: 'none',
  });
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  const spot = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 4), 4),
    more = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 2), 2);
  g.setAttribute('spot', spot);
  g.setAttribute('more', more); // foot of the shaft and its half-width; strength, its own number
  const uniforms = { ...AIR, uReach: { value: REACH }, uShow: { value: 0 } };
  const m = newMat('shaft', {
    uniforms,
    blending: THREE.AdditiveBlending,
    vertexShader: `#include <common>
      attribute vec4 spot; attribute vec2 more; varying vec2 vQ; varying float vA, vSeed; uniform float uReach, uShow;
      void main() { vec3 at = spot.xyz + uNsSunDir * position.y * 26.0, see = at - cameraPosition; float d = length( see );
        vec3 side = normalize( cross( uNsSunDir, see ) ); at += side * position.x * spot.w; vQ = vec2( position.x, position.y ); vSeed = more.y;
        float s = max( dot( normalize( see ), uNsSunDir ), 0.0 ), across = length( cross( uNsSunDir, see / d ) );
        vA = more.x * uShow * ( 0.12 + 1.0 * pow( s, 3.0 ) ) * smoothstep( 1.5, 7.0, length( cross( uNsSunDir, spot.xyz - cameraPosition ) ) ) * smoothstep( uReach, uReach * 0.6, distance( spot.xz, cameraPosition.xz ) ) * smoothstep( 0.05, 0.35, across );
        gl_Position = projectionMatrix * viewMatrix * vec4( at, 1.0 ); }`,
    fragmentShader: `#include <common>
      varying vec2 vQ; varying float vA, vSeed;
      void main() { float x = vQ.x, w = 1.0 - x * x; float streak = 0.82 + 0.18 * sin( x * 7.0 + vSeed * 40.0 + uNsTime * 0.25 ) * sin( x * 13.0 - vSeed * 17.0 - uNsTime * 0.17 );
        float a = vA * w * w * streak * smoothstep( 0.0, 0.16, vQ.y ) * ( 1.0 - smoothstep( 0.45, 1.0, vQ.y ) ); gl_FragColor = vec4( mix( uNsHazeSun, vec3( dot( uNsHazeSun, vec3( 0.333 ) ) ), 0.45 ) * a, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'sun shafts';
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 12;
  mesh.visible = false;
  ctx.scene.add(mesh);
  let at = null,
    site = null;
  onFrame(
    'sun shafts',
    () => {
      const s = ctx.site,
        c = ctx.camera.position;
      if (!s?.maps) {
        mesh.visible = false;
        return;
      }
      uniforms.uShow.value = LOOK.under * S.shaft;
      mesh.visible = (LOOK.under > 0.05 && g.instanceCount > 0) || !at;
      if (at && site === s && Math.hypot(at.x - c.x, at.z - c.z) < 5) return;
      at = c.clone();
      site = s;
      let n = 0;
      const list = [];
      for (let i = Math.floor((c.x - REACH) / STEP); i <= (c.x + REACH) / STEP; i++)
        for (let j = Math.floor((c.z - REACH) / STEP); j <= (c.z + REACH) / STEP; j++) {
          const x = (i + rnd(i, j, 1)) * STEP,
            z = (j + rnd(i, j, 2)) * STEP,
            q = s.maps.at(x, z);
          if (q.sun < 0.42 || q.closed < 0.5) continue;
          let round = 0;
          for (let k = 0; k < 6; k++)
            round += s.maps.at(x + Math.cos(k * 1.047) * 5, z + Math.sin(k * 1.047) * 5, _o).sun / 6;
          if (round > q.sun - 0.1) continue; // a hole in the crowns, not a thin roof: round it is darker
          list.push([
            Math.hypot(x - c.x, z - c.z),
            x,
            z,
            Math.min(1, (q.sun - 0.35) * 2),
            0.55 + 1.15 * rnd(i, j, 3) ** 2,
            rnd(i, j, 4),
          ]);
        }
      list.sort((a, b) => a[0] - b[0]);
      for (const [, x, z, k, w, r] of list) {
        let close = false;
        for (let q = 0; q < n && !close; q++) close = Math.hypot(spot.getX(q) - x, spot.getZ(q) - z) < APART;
        if (close || n === ROOM) continue; // each stands by itself: in a heap they are one white patch
        spot.setXYZW(n, x, s.groundAtWorld(x, z) - 0.3, z, w);
        more.setXY(n, k * (0.5 + 0.5 * r), r);
        n++;
      }
      g.instanceCount = n;
      spot.needsUpdate = more.needsUpdate = true;
    },
    ORDER.last,
  );
}
