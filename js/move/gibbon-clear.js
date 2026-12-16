// He is always seen: the grove's wood and leaves between the lens and him are drawn thinly, in a tunnel that is as wide as he is where
// he hangs and narrow at the lens. A sprinkle of it stays, so that nothing pops and one still sees that there is a limb. The branch he
// holds and everything beside or behind him is drawn as ever. Only the grove's own two materials know of it (js/world/grove-draw.js).
//   clearView([materials])       once, before they are compiled;   aimClear(camera, body | null)   every frame, after the camera
import * as THREE from 'three';
import { addShaderHook, injectAfter } from '../render/hooks.js';

export const CLEAR = { wide: 0.62, near: 0.5, rest: 0.1 }; // m: the tunnel at him; how far before him it ends; what is left of the wood in it
const HIM = { value: new THREE.Vector4(0, 0, -1, 0) },
  v = new THREE.Vector3();

export function clearView(materials) {
  for (const m of materials)
    addShaderHook(m, 'gibbon-clear-1', (sh) => {
      sh.uniforms.uHim = HIM;
      injectAfter(sh, 'fragment', 'common', 'uniform vec4 uHim;');
      injectAfter(
        sh,
        'fragment',
        'clipping_planes_fragment',
        `if ( uHim.w > 0.0 ) { float hL = length( uHim.xyz ), hT = dot( - vViewPosition, uHim.xyz ) / hL;
      if ( hT < hL - ${CLEAR.near.toFixed(2)} ) { float hD = length( - vViewPosition - uHim.xyz * ( hT / hL ) ), hR = ${CLEAR.wide.toFixed(2)} * ( 0.3 + 0.7 * max( hT, 0.0 ) / hL );
        float hK = max( smoothstep( hR * 0.62, hR * 1.1, hD ), smoothstep( hL - ${(CLEAR.near + 0.3).toFixed(2)}, hL - ${CLEAR.near.toFixed(2)}, hT ) ); hK = mix( 1.0, max( hK, ${CLEAR.rest.toFixed(2)} ), uHim.w );
        if ( hK < 0.999 && fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) >= hK ) discard; } }`,
      );
    });
}
export function aimClear(camera, b) {
  if (!b?.gib) {
    HIM.value.w = 0;
    return;
  }
  const u = b.gib.up;
  camera.updateMatrixWorld();
  v.set(b.pos.x + u.x * 0.22, b.pos.y + 0.43 + u.y * 0.22, b.pos.z + u.z * 0.22).applyMatrix4(
    camera.matrixWorldInverse,
  );
  HIM.value.set(v.x, v.y, v.z, v.z < -0.6 ? 1 : 0);
}
