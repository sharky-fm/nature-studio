// The plainest look of the sea of js/world/ocean/waves.js, for a page of one's own (the part's example, parts/ocean/): a sheet moved by
// the two coarser cascades, its normal and its foam from all of them, the sky in it (Schlick's Fresnel), a sun glint, a deep blue-green.
// Nature Studio's own sea, with shallow water, the beach and the rocks, haze and shadows, is js/world/shore/sea.js.
//   const mat = oceanMaterial(waves, { sunDirection });       mesh = new THREE.Mesh(oceanSheet(400, 256), mat)
// Units: metres. The sheet lies at y = 0 and does not follow a camera (move the mesh with yours for a sea to the horizon).
import * as THREE from 'three';

export const OCEAN_LOOK = {
  deep: new THREE.Color(0.005, 0.042, 0.056), // the water's own colour, linear (directed-ocean's)
  skyTop: new THREE.Color(0.075, 0.215, 0.6),
  skyLow: new THREE.Color(0.55, 0.7, 0.85),
  foam: new THREE.Color(0.85, 0.9, 0.9),
};

// a flat square of `size` metres with `cells` x `cells` squares, lying at y = 0
export function oceanSheet(size = 400, cells = 256) {
  const geo = new THREE.PlaneGeometry(size, size, cells, cells);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export function oceanMaterial(waves, { sunDirection = new THREE.Vector3(0.3, 0.5, -0.8).normalize() } = {}) {
  const n = waves.size,
    bands = waves.bands;
  return new THREE.ShaderMaterial({
    uniforms: {
      ...waves.uniforms,
      uSun: { value: sunDirection },
      uDeep: { value: OCEAN_LOOK.deep },
      uSkyTop: { value: OCEAN_LOOK.skyTop },
      uSkyLow: { value: OCEAN_LOOK.skyLow },
      uFoam: { value: OCEAN_LOOK.foam },
    },
    defines: { N: n.toFixed(1), BANDS: bands },
    vertexShader: /* glsl */ `
      uniform sampler2D uOceanDisp0, uOceanDisp1; uniform vec4 uOceanLengths;
      varying vec3 vWorld; varying vec2 vQ;
      void main() {
        vec3 p = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
        vQ = p.xz;
        p += textureLod( uOceanDisp0, p.xz / uOceanLengths.x + 0.5 / N, 0.0 ).xyz + textureLod( uOceanDisp1, p.xz / uOceanLengths.y + 0.5 / N, 0.0 ).xyz;
        vWorld = p;
        gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uOceanDetail0, uOceanDetail1, uOceanDetail2; uniform vec4 uOceanLengths;
      uniform vec3 uSun, uDeep, uSkyTop, uSkyLow, uFoam;
      varying vec3 vWorld; varying vec2 vQ;
      vec3 sky( vec3 d ) { return mix( uSkyLow, uSkyTop, pow( clamp( d.y, 0.0, 1.0 ), 0.5 ) ); }
      void main() {
        vec4 a = texture2D( uOceanDetail0, vQ / uOceanLengths.x + 0.5 / N ), b = texture2D( uOceanDetail1, vQ / uOceanLengths.y + 0.5 / N );
        vec3 up = vec3( 0.0, 1.0, 0.0 ), nrm = up + normalize( a.xyz ) - up + normalize( b.xyz ) - up;
        float foam = max( a.w, b.w );
        #if BANDS > 2
          vec4 c = texture2D( uOceanDetail2, vQ / uOceanLengths.z + 0.5 / N ); nrm += normalize( c.xyz ) - up; foam = max( foam, c.w );
        #endif
        nrm = normalize( nrm );
        vec3 V = normalize( cameraPosition - vWorld ), R = reflect( - V, nrm );
        float F = 0.02 + 0.98 * pow( 1.0 - clamp( dot( V, nrm ), 0.0, 1.0 ), 5.0 );
        float glint = pow( max( dot( R, uSun ), 0.0 ), 600.0 ) * 6.0;
        vec3 col = mix( uDeep, sky( R ), F ) + vec3( glint );
        col = mix( col, uFoam, smoothstep( 0.15, 0.6, foam ) );
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
