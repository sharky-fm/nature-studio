// Comfort in a headset: how the right stick turns (a step of 30 degrees by default, or smooth), and a dark edge round the
// view while it goes by fast (turning, running, falling), which keeps most people from feeling sick. Kept on this device.
//   COMFORT.turn  'snap' | 'smooth'    COMFORT.snapDeg  15 | 30 | 45    COMFORT.vignette  true | false    COMFORT.save()
//   COMFORT.body  his own figure seen when he looks down (off: arms that are not where his hands are feel wrong to most)
//   makeVignette() → { mesh, set(strength 0..1) }: drawn last over each eye, where it is on the screen (no lag behind the head)
import * as THREE from 'three';

const KEY = 'nature-studio:vr';
export const COMFORT = {
  turn: 'snap',
  snapDeg: 30,
  vignette: true,
  body: false,
  save() {
    try {
      const { turn, snapDeg, vignette, body } = this;
      localStorage.setItem(KEY, JSON.stringify({ turn, snapDeg, vignette, body }));
    } catch {
      /* private mode */
    }
  },
};
try {
  const o = JSON.parse(localStorage.getItem(KEY) || '{}');
  if (o.turn === 'snap' || o.turn === 'smooth') COMFORT.turn = o.turn;
  if ([15, 30, 45].includes(o.snapDeg)) COMFORT.snapDeg = o.snapDeg;
  if (typeof o.vignette === 'boolean') COMFORT.vignette = o.vignette;
  if (typeof o.body === 'boolean') COMFORT.body = o.body;
} catch {
  /* nothing kept */
}
// the next setting of the turn, for the panel's one row: snap 30 → snap 45 → smooth → snap 15 → snap 30
export function nextTurn() {
  if (COMFORT.turn === 'smooth') Object.assign(COMFORT, { turn: 'snap', snapDeg: 15 });
  else if (COMFORT.snapDeg === 45) COMFORT.turn = 'smooth';
  else COMFORT.snapDeg = COMFORT.snapDeg === 15 ? 30 : 45;
  COMFORT.save();
}
export const turnWords = () => (COMFORT.turn === 'smooth' ? 'Smooth' : `Step ${COMFORT.snapDeg}°`);

export function makeVignette() {
  const strength = { value: 0 },
    mat = new THREE.ShaderMaterial({
      uniforms: { uStrength: strength },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader:
        'uniform float uStrength; varying vec2 vP; void main() { float r = length( vP ); gl_FragColor = vec4( 0.0, 0.0, 0.0, uStrength * smoothstep( 1.05 - 0.55 * uStrength, 1.25, r ) ); }',
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.name = 'vr dark edge';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1e6;
  mesh.visible = false;
  return {
    mesh,
    set(s) {
      strength.value = s;
      mesh.visible = s > 0.01;
    },
    get strength() {
      return strength.value;
    },
  };
}
