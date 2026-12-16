// The stage: renderer, scene, camera, camera controls and lights, and the ONE way to draw a frame.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { EarthControls } from '../earth-controls.js';
import { $ } from '../ui/dom.js';
import { CLASSIC } from '../ui/flags.js';
import { createSky } from './sky.js';
import { onFrame, ORDER } from '../loop.js';

const drawDirect = () => ctx.renderer.render(ctx.scene, ctx.camera);
let draw = drawDirect;

export const stage = {
  // Draws one frame. The loop, the self-tests and the picture mode all call this; nothing else calls renderer.render.
  render() {
    draw();
  },
  // Replaces how a frame is drawn (a post-processing chain): fn() draws ctx.scene with ctx.camera. null = directly.
  setDraw(fn) {
    draw = fn || drawDirect;
  },
  // Runs fn(width, height) now and whenever the window changes size.
  onResize(fn) {
    resizeListeners.push(fn);
    fn(innerWidth, innerHeight);
  },
};

const resizeListeners = [];
function resize() {
  const w = innerWidth,
    h = innerHeight;
  ctx.renderer.setSize(w, h, false);
  ctx.camera.aspect = w / h;
  ctx.camera.updateProjectionMatrix();
  for (const fn of resizeListeners) fn(w, h);
}

export function createStage() {
  // The default look cuts leaves out with alpha-to-coverage, which leaves their see-through share in the canvas's alpha, and
  // the page behind would shine through every leaf edge as a pale rim. So its canvas has no alpha (three.js always asks for one).
  const context = CLASSIC.value
    ? undefined
    : $('c').getContext('webgl2', {
        alpha: false,
        depth: true,
        stencil: false,
        antialias: true,
        preserveDrawingBuffer: ctx.SHOT,
        powerPreference: 'high-performance',
      });
  const renderer = (ctx.renderer = new THREE.WebGLRenderer({
    canvas: $('c'),
    context,
    antialias: true,
    preserveDrawingBuffer: ctx.SHOT,
  }));
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = (ctx.scene = new THREE.Scene());
  scene.background = new THREE.Color(0xb8d1d4);
  scene.fog = new THREE.Fog(0xc4d8d2, 420, 1900);
  ctx.camera = new THREE.PerspectiveCamera(55, 1, 0.2, 4000);
  ctx.controls = new EarthControls(ctx.camera, renderer.domElement);
  ctx.controls.instantMode = ctx.SHOT;
  createSky();
  scene.add(new THREE.HemisphereLight(0xebf4ff, 0x3f4e32, 1.15));
  ctx.sun = new THREE.DirectionalLight(0xfff4e0, 1.65);
  ctx.sun.position.set(-220, 320, 160);
  scene.add(ctx.sun);
  ctx.fill = new THREE.DirectionalLight(0xbcd8f5, 0.45);
  ctx.fill.position.set(180, 120, -200);
  scene.add(ctx.fill);
  renderer.domElement.addEventListener('webglcontextlost', () => {
    const e = $('errlog');
    e.style.display = 'block';
    e.textContent += 'webgl context lost\n';
  });
  addEventListener('resize', resize);
  resize();
  onFrame(
    'controls',
    (dt) => {
      if (!(ctx.mode === 'move' && ctx.mover.cam === 'first')) ctx.controls.update(dt);
    },
    ORDER.camera,
  );
}
