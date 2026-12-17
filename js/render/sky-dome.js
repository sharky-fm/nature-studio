// The sky of the default look: deep blue overhead, pale at the horizon (the same colour as the haze, so the land fades
// into it), a warm glow and a disc where the sun is, and thin high clouds.
// The weather (js/world/weather-run.js) turns it through AIR.uNsCloud: x how cloudy (-1 none, 0 as it is, 1 overcast),
// y how dark the clouds are, z the light of a flash of lightning in them.
import * as THREE from 'three';
import { newMat } from './materials.js';
import { AIR, HAZE_GLSL } from './air.js';

export function createSkyDome() {
  const m = newMat('sky', {
    uniforms: {
      ...AIR,
      uZenith: { value: new THREE.Color(0.075, 0.215, 0.6) },
      uMid: { value: new THREE.Color(0.27, 0.53, 0.98) },
      uSun: { value: new THREE.Color(1.0, 0.86, 0.64) },
    },
    vertexShader:
      '#include <common>\nvarying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); gl_Position.z = gl_Position.w * 0.99999; }',
    fragmentShader: `${AIR.uNsTone.value ? '#define NS_TONE' : ''}
      #include <common>
      uniform vec3 uZenith, uMid, uSun; uniform vec4 uNsCloud; varying vec3 vW; ${HAZE_GLSL}
      float h21( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
      float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + 1.0 ), f.x ), f.y ); }
      float fbm( vec2 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 5; i ++ ) { s += a * vn( p ); p = mat2( 1.6, 1.2, -1.2, 1.6 ) * p + 7.3; a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize( vW ); float h = d.y, s = max( dot( d, uNsSunDir ), 0.0 );
        vec3 far = nsHazeColor( d );
        vec3 col = mix( uMid, uZenith, pow( clamp( h, 0.0, 1.0 ), 0.55 ) );
        float cov = uNsCloud.x, over = max( cov, 0.0 ), dark = uNsCloud.y;
        vec3 grey = vec3( 0.60, 0.64, 0.70 ) * ( 1.0 - 0.62 * dark );
        if ( h > 0.02 ) {
          vec2 p = d.xz / ( h + 0.12 ); float c = fbm( p * 1.1 + uNsTime * 0.003 + fbm( p * 2.3 ) * 0.6 ), wisp = fbm( p * vec2( 1.2, 5.0 ) + 11.0 );
          float lo = 0.50 - 0.36 * cov, a = smoothstep( lo, lo + 0.32 - 0.12 * over, c ) * ( 0.75 + 0.25 * over ) + smoothstep( 0.5, 0.9, wisp ) * 0.22 * ( 1.0 + min( cov, 0.0 ) ); a = min( a, 1.0 ) * smoothstep( 0.02, 0.22, h );
          vec3 lit = mix( vec3( 0.95, 0.98, 1.04 ), uSun * 2.4, ( 0.18 + 0.6 * pow( s, 6.0 ) ) * ( 1.0 - over ) );
          col = mix( col, mix( lit, grey * ( 0.82 + 0.4 * ( 1.0 - c ) ), over ) * ( 1.15 - 0.35 * smoothstep( 0.7, 1.0, c ) ), a );
        }
        col = mix( col, grey, over * over * 0.7 );
        col += uSun * ( 0.30 * pow( s, 6.0 ) + 0.9 * pow( s, 60.0 ) + 4.0 * pow( s, 900.0 ) + 60.0 * smoothstep( 0.99985, 0.99994, s ) ) * smoothstep( -0.02, 0.05, h ) * pow( 1.0 - over, 3.0 );
        col += vec3( 0.80, 0.86, 1.0 ) * uNsCloud.z * ( 0.5 + h );
        col = mix( col, far, 0.92 * exp( - max( h, 0.0 ) * 11.0 ) );
        if ( h < 0.0 ) col = mix( col, far, smoothstep( 0.0, 0.02, - h ) );
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), m);
  dome.renderOrder = 10;
  dome.frustumCulled = false; // after the opaque things: only the sky that is really seen is drawn
  m.depthTest = true;
  return dome;
}
