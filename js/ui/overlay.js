// The overlay: handles and read-outs (labels, rings, arcs, ghost paths, the point cloud) are drawn AFTER the
// picture is finished, on layers of their own, so tone mapping, fog and post-processing leave their colours alone.
// Off with ?classic=1. What belongs here: every material the factory made with kind 'overlay' or 'data'
// (js/render/materials.js), and plain unlit marks inside the selection and hover groups.
//
//   LAYER.design   shown in Design mode only        LAYER.play   the path of a replayed run: also in Move mode
//   overlay.depth(texture)   for whoever draws the picture off-screen: its depth, so that the overlay still goes
//                            behind trunks. Not needed while the picture is drawn straight to the canvas.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { CLASSIC } from './flags.js';
import { patchShader, addShaderHook, injectAfter } from '../render/hooks.js';

export const LAYER = { design: 1, play: 2, idle: 30, label: 31 }; // 30: not drawn just now, but a tap still finds it; 31: label anchors, seen by the tap ray and never drawn (js/ui/labels.js)
const NEAR_ONLY = new Map([
  ['ring', 0.5],
  ['hammockLine', 0.6],
]); // only round the camera → at this opacity
const FADE = 75; // m: where those are gone (they start to fade at half of it), seen from the ground; the lines further from up high, where they are still seen
const fades = { ring: { value: FADE }, hammockLine: { value: FADE } };
// how high the camera is over the ground (m)
export function eyeHeight() {
  const p = ctx.camera.position;
  return ctx.site?.groundAtWorld ? p.y - ctx.site.groundAtWorld(p.x, p.z) : 0;
}
// The rings round the trees one can build on help on foot: from above they lie under the crowns and are too small, so there
// every tree has a dot (js/ui/label-atlas.js). One mark per tree: rings up to REACH m, dots beyond. Between LOW and HIGH m
// over the ground it stays what it was, so that the marks do not flicker.
const REACH = 30,
  LOW = 11,
  HIGH = 15,
  ringReach = { value: 0 };
let onFoot = false;
const pickingTrees = () =>
  ctx.view.marks || !!ctx.moveMode || ctx.pairPick || (!!ctx.armed && !/^(obs|course):/.test(ctx.armed)); // when those rings help: a tree is about to be picked, or the Trunks button asked for them
const PICKED_ONLY = new Set(['arc', 'halo', 'spot']); // on a placed thing: only while it is selected or under the pointer
const ALWAYS_ON_TOP = new Set(['ringOnTop', 'spot', 'hoverRing', 'halo']);

const sorted = new WeakMap(); // object → { m: the material it was sorted by, list: one of the three below }
const readied = new WeakSet();
// What is in the scene right now: filled again before every frame, so that nothing here holds on to a site or an item
// that has left it.
const nearList = [],
  pickedList = [],
  treeRings = [];
export const labels = []; // the anchors of js/ui/label-atlas.js
const depthTex = { value: null },
  depthOn = { value: 0 },
  texel = { value: new THREE.Vector2() };

function readyMaterial(m) {
  if (readied.has(m)) return;
  readied.add(m);
  m.toneMapped = false;
  m.fog = false;
  const role = m.userData.role;
  if (ALWAYS_ON_TOP.has(role)) m.depthTest = true; // nothing shines through a trunk
  if (role === 'limbSeen' || role === 'limbGuess') m.opacity = role === 'limbSeen' ? 0.2 : 0.14; // a hint on the limb, not a coat of paint
  if (NEAR_ONLY.has(role)) {
    m.transparent = true;
    m.opacity = NEAR_ONLY.get(role);
    m.depthWrite = false;
    addShaderHook(m, 'overlay-near-' + role, (s) => {
      s.uniforms.uFade = fades[role];
      injectAfter(s, 'vertex', 'common', 'varying float vFar;');
      injectAfter(s, 'vertex', 'project_vertex', 'vFar = length(mvPosition.xyz);');
      injectAfter(s, 'fragment', 'common', 'varying float vFar; uniform float uFade;');
      s.fragmentShader = patchShader(s.fragmentShader, [
        '#include <opaque_fragment>',
        'diffuseColor.a *= 1.0 - smoothstep(uFade * 0.5, uFade, vFar);\n#include <opaque_fragment>',
      ]);
    });
  }
  if (!m.isShaderMaterial)
    addShaderHook(m, 'overlay-depth-v1', (s) => {
      Object.assign(s.uniforms, { oDepth: depthTex, oDepthOn: depthOn, oTexel: texel });
      injectAfter(s, 'fragment', 'common', 'uniform sampler2D oDepth; uniform float oDepthOn; uniform vec2 oTexel;');
      injectAfter(
        s,
        'fragment',
        'clipping_planes_fragment',
        'if (oDepthOn > 0.5 && texture2D(oDepth, gl_FragCoord.xy * oTexel).r < gl_FragCoord.z - 1e-6) discard;',
      );
    });
  m.needsUpdate = true;
}

function inGroup(o, g) {
  for (let p = o; p; p = p.parent) if (p === g) return true;
  return false;
}
function sort(o) {
  if (o.isLabel) {
    labels.push(o);
    return;
  }
  const m = Array.isArray(o.material) ? o.material[0] : o.material;
  if (!m) return;
  let k = sorted.get(o);
  if (k?.m !== m) {
    sorted.set(o, (k = { m, list: place(o, m) }));
    if (k.list === nearList) since = -1e9;
  } // a new one: see at once whether it is near enough
  k.list?.push(o);
}
// puts an object on its layer; returns the list it has to be in as well
function place(o, m) {
  const unlit = m.isMeshBasicMaterial || m.isLineBasicMaterial || m.isSpriteMaterial || m.isPointsMaterial;
  const { kind, role } = m.userData;
  const path = inGroup(o, ctx.mover?.pathGroup); // where a replayed run went
  const mine =
    path ||
    kind === 'overlay' ||
    kind === 'data' ||
    (unlit && !kind && (inGroup(o, ctx.selGroup) || inGroup(o, ctx.hoverGroup)));
  if (!mine || !unlit) return null; // lit previews stay in the picture: they need its lights
  readyMaterial(m);
  o.layers.set(path ? LAYER.play : LAYER.design);
  if (NEAR_ONLY.has(role)) return nearList;
  if (PICKED_ONLY.has(role) && inGroup(o, ctx.compGroup)) return pickedList;
  if (role === 'spot' && ![ctx.compGroup, ctx.selGroup, ctx.hoverGroup].some((g) => inGroup(o, g)))
    return readyRings(o, m); // rings round all the trees one can build on (js/world/forest)
  return null;
}
// the forest's rings: the colour of the numbers, and cut off beyond REACH tree by tree
const ringsReady = new WeakSet();
let oneRing = () => true;
export const ringFor = (fn) => {
  oneRing = fn;
}; // js/ui/label-atlas.js: is this tree to have a mark of its own?
function readyRings(o, m) {
  if (o.isInstancedMesh && !o.geometry.attributes.aMark) {
    const T = [...ctx.site.trees.values()];
    o.geometry.setAttribute(
      'aMark',
      new THREE.InstancedBufferAttribute(
        Float32Array.from({ length: o.count }, (_, i) => (T[i] && !oneRing(T[i]) ? 0 : 1)),
        1,
      ),
    );
  }
  if (o.isInstancedMesh && !ringsReady.has(m)) {
    ringsReady.add(m);
    m.color.set(0xf3ead9);
    m.opacity = 0.8;
    addShaderHook(m, 'overlay-ring-reach', (s) => {
      s.uniforms.uReach = ringReach;
      injectAfter(s, 'vertex', 'common', 'attribute float aMark; varying float vTree;');
      injectAfter(
        s,
        'vertex',
        'project_vertex',
        'vTree = aMark > 0.5 ? distance(cameraPosition, instanceMatrix[3].xyz) : 1e6;',
      );
      injectAfter(s, 'fragment', 'common', 'varying float vTree; uniform float uReach;');
      injectAfter(s, 'fragment', 'clipping_planes_fragment', 'if (vTree > uReach) discard;');
    });
    m.needsUpdate = true;
  }
  return treeRings;
}
function gather() {
  nearList.length = pickedList.length = treeRings.length = labels.length = 0;
  ctx.scene.traverse(sort);
}

const v = new THREE.Vector3();
let since = -1e9;
function pickedOnly() {
  const pick = pickingTrees(),
    high = eyeHeight();
  onFoot = high < (onFoot ? HIGH : LOW);
  ringReach.value = onFoot && treeRings.length ? REACH : 0;
  for (const o of treeRings) o.layers.mask = 1 << (pick && onFoot ? LAYER.design : LAYER.idle);
  for (const o of pickedList) {
    const id = o.userData.compId;
    o.layers.mask = id && (ctx.sel.comp === id || ctx.hoverInfo.compId === id) ? 1 << LAYER.design : 1 << LAYER.idle;
  }
}
function nearOnly() {
  // what has faded out is not drawn at all
  fades.hammockLine.value = FADE + 6 * Math.max(0, eyeHeight() - 12);
  const now = performance.now(),
    was = picking,
    pick = (picking = pickingTrees());
  if (now - since < 180 && pick === was && !ctx.SHOT) return;
  since = now; // a picture or a test must not depend on when it looks
  const p = ctx.camera.position;
  for (const o of nearList) {
    if (!pick || (treeRings.length && o.material.userData.role === 'ring')) {
      o.layers.mask = 1 << LAYER.idle;
      continue;
    } // the trunks of the pairs have a ring like every other tree
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    v.copy(o.geometry.boundingSphere.center).applyMatrix4(o.matrixWorld);
    o.layers.mask =
      v.distanceTo(p) < fades[o.material.userData.role].value + o.geometry.boundingSphere.radius
        ? 1 << LAYER.design
        : 1 << LAYER.idle;
  }
}
let picking = false;

const before = [];
// fn() runs right before every frame is drawn, also in pictures and tests, after the overlay is sorted.
export const beforeDraw = (fn) => {
  before.push(fn);
};
// Sorts an object (and what is in it) by hand: 'design', 'play', or 'none' (not drawn).
export function setLayer(root, name) {
  root.traverse((o) => {
    if (o.material) {
      sorted.set(o, { m: o.material, list: null });
      if (name === 'none') o.layers.mask = 0;
      else {
        readyMaterial(o.material);
        o.layers.set(LAYER[name]);
      }
    }
  });
}

function drawOverlay() {
  const r = ctx.renderer,
    s = ctx.scene,
    c = ctx.camera;
  const keep = {
    bg: s.background,
    env: s.environment,
    fog: s.fog,
    hook: s.onBeforeRender,
    after: s.onAfterRender,
    auto: s.matrixWorldAutoUpdate,
    clear: r.autoClear,
    mask: c.layers.mask,
    shadows: r.shadowMap.autoUpdate,
    need: r.shadowMap.needsUpdate,
  };
  c.layers.mask = ctx.mode === 'move' ? 1 << LAYER.play : (1 << LAYER.design) | (1 << LAYER.play);
  s.background = null;
  s.environment = null;
  s.onBeforeRender = s.onAfterRender = () => {};
  s.matrixWorldAutoUpdate = false;
  r.autoClear = false;
  r.shadowMap.autoUpdate = false;
  r.shadowMap.needsUpdate = false;
  const target = r.getRenderTarget();
  r.setRenderTarget(null);
  if (depthOn.value) texel.value.set(1 / r.domElement.width, 1 / r.domElement.height);
  r.render(s, c);
  r.setRenderTarget(target);
  s.background = keep.bg;
  s.environment = keep.env;
  s.onBeforeRender = keep.hook;
  s.onAfterRender = keep.after;
  s.matrixWorldAutoUpdate = keep.auto;
  r.autoClear = keep.clear;
  c.layers.mask = keep.mask;
  r.shadowMap.autoUpdate = keep.shadows;
  r.shadowMap.needsUpdate = keep.need;
}

export const overlay = {
  pickingTrees,
  get ringReach() {
    return pickingTrees() ? ringReach.value : 0;
  }, // up to here (m from the camera) a tree one can build on has a ring on the ground, beyond it none
  depth(texture) {
    depthTex.value = texture;
    depthOn.value = texture ? 1 : 0;
  },
};

// Once, after createStage(): every frame is drawn as before, then the overlay over it.
export function initOverlay(stage) {
  if (CLASSIC.value) return;
  const draw = stage.render;
  stage.render = function () {
    gather();
    pickedOnly();
    nearOnly();
    for (const fn of before) fn();
    draw.call(stage);
    drawOverlay();
  };
}
