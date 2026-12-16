// The forest in Design mode: it must not hide what is being designed.
//   - Seen from above, the leaves over the place the camera looks at (and over what is selected) fold away, spray by
//     spray, and so do crowns that stand between the camera and that place. Trunks and limbs stay. The pick ray never
//     meets the forest at all (its meshes have no raycast), so a tap goes to the app's trees and the ground.
//   - Trees that can carry a design (the ones the app models, ctx.site.trees) get a ring on the ground and a lighter,
//     warmer crown. In Move mode they look like all others.
// At eye level nothing folds: there the forest is what one wants to see.
import * as THREE from 'three';
import { ctx } from '../../ctx.js';
import { mat } from '../../render/materials.js';
import { addShaderHook, injectAfter } from '../../render/hooks.js';
import { U } from './shader.js';
import { closeLeaves } from './close-leaves.js';

// the crowns of the app's own trees (the shared role 'leaf', js/render/look-materials.js) fold away over the same places
const FOLD = { uFold: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) }, uFoldOn: { value: 0 } }; // x, z, radius
function foldLeaves() {
  addShaderHook(mat('leafFirst'), 'forest-fold-v1', (sh) => {
    Object.assign(sh.uniforms, FOLD);
    injectAfter(sh, 'vertex', 'common', 'varying vec3 vFoldAt;');
    injectAfter(sh, 'vertex', 'worldpos_vertex', 'vFoldAt = cameraPosition + mvPosition.xyz * mat3(viewMatrix);');
    injectAfter(sh, 'fragment', 'common', 'varying vec3 vFoldAt; uniform vec4 uFold[4]; uniform float uFoldOn;');
    injectAfter(
      sh,
      'fragment',
      'map_fragment',
      `if (uFoldOn > 0.0) { float keep = 1.0; for (int i = 0; i < 4; i++) if (uFold[i].z > 0.0) keep = min(keep, smoothstep(uFold[i].z * 1.1, uFold[i].z * 1.45, distance(vFoldAt.xz, uFold[i].xy)));
      if (fract(52.9829189 * fract(dot(floor(vFoldAt.xz * 2.0), vec2(0.06711056, 0.00583715)))) >= mix(1.0, keep, uFoldOn)) discard; }`,
    );
  });
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

export function createDesignView(forest) {
  const trees = forest.plan.trees,
    n = trees.length,
    fade = forest.leafFade,
    goal = new Float32Array(n).fill(1),
    moving = new Set();
  if (ctx.site.maps) foldLeaves();
  const key = new Float64Array(12);
  let mark = 0,
    above = 0,
    handles = 1;
  // the rings: one draw for all trees that can be built on
  const apps = [...ctx.site.trees.values()],
    rings = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2),
      mat('spot', { color: 0x46e4ca, opacity: 0.9, depthTest: true, depthWrite: false }),
      apps.length,
    );
  rings.name = 'forest can-build rings';
  rings.raycast = () => {};
  rings.frustumCulled = false;
  rings.renderOrder = 2;
  rings.castShadow = rings.receiveShadow = false;
  const m4 = new THREE.Matrix4();
  forest.group.add(rings);
  let ringScale = -1;

  function focuses() {
    // where not to be in the way: [x, y, z, radius]
    const c = ctx.camera.position,
      t = ctx.controls.target,
      d = c.distanceTo(t),
      out = [[t.x, t.y, t.z, clamp(d * 0.24, 9, 60)]];
    const add = (p, r) => {
      if (p) out.push([p.x, p.y, p.z, r]);
    };
    for (const id of ctx.sel.trees) add(ctx.site.trees.get(id)?.pos, clamp(d * 0.12, 7, 22));
    const comp = ctx.sel.comp && ctx.design?.components.find((x) => x.id === ctx.sel.comp);
    for (const id of comp?.trees || []) add(ctx.site.trees.get(id)?.pos, clamp(d * 0.12, 8, 22));
    return out;
  }
  function aim() {
    const c = ctx.camera.position,
      t = ctx.controls.target,
      flat = Math.hypot(c.x - t.x, c.z - t.z),
      pitch = Math.atan2(c.y - t.y, flat) * 57.3;
    const on = ctx.mode === 'design' ? smooth(14, 26, pitch) : 0;
    above = on;
    goal.fill(1);
    if (on > 0) {
      const F = focuses();
      FOLD.uFold.value.forEach((v, i) => (F[i] ? v.set(F[i][0], F[i][2], F[i][3], 0) : v.set(0, 0, 0, 0)));
      const dx = c.x - t.x,
        dz = c.z - t.z,
        l2 = dx * dx + dz * dz || 1;
      for (let i = 0; i < n; i++) {
        const T = trees[i],
          x = T.x + T.off[0],
          z = T.z + T.off[1];
        let g = 1;
        for (const f of F) {
          const d = Math.hypot(x - f[0], z - f[2]) - T.D * 0.3;
          g = Math.min(g, smooth(f[3], f[3] * 1.3, d));
        }
        if (g > 0) {
          // between the camera and the place it looks at, and high enough to be in the way
          const s = clamp(((x - t.x) * dx + (z - t.z) * dz) / l2, 0, 1),
            away = Math.hypot(x - t.x - dx * s, z - t.z - dz * s) - T.D * 0.5;
          if (s > 0 && T.y + T.H > t.y + (c.y - t.y) * s - 2)
            g = Math.min(g, smooth(F[0][3] * 0.35, F[0][3] * 0.6, away));
        }
        goal[i] = 1 - (1 - g) * on;
      }
    }
    for (let i = 0; i < n; i++) if (goal[i] !== fade[i]) moving.add(i);
  }
  function update(dt) {
    // dt 0 in a picture page (?render=): everything at once
    const quick = ctx.SHOT && !dt ? 1 : dt * 3.2;
    const c = ctx.camera.position,
      t = ctx.controls.target,
      now = [
        c.x,
        c.y,
        c.z,
        t.x,
        t.y,
        t.z,
        ctx.mode === 'design' ? 1 : 0,
        ctx.sel.trees.length,
        +ctx.sel.trees[0] || 0,
        ctx.sel.comp ? ctx.sel.comp.length + parseInt(String(ctx.sel.comp).replace(/\D/g, '') || 0, 10) : 0,
        0,
        0,
      ];
    let same = true;
    for (let i = 0; i < 12; i++) if (Math.abs(now[i] - key[i]) > 0.02) same = false;
    if (!same) {
      key.set(now);
      aim();
    }
    if (moving.size) {
      const step = quick;
      for (const i of moving) {
        const d = goal[i] - fade[i];
        fade[i] += clamp(d, -step, step);
        if (Math.abs(goal[i] - fade[i]) < 1e-3) {
          fade[i] = goal[i];
          moving.delete(i);
        }
      }
      forest.dirty = true;
      closeLeaves.reset();
    }
    const want = ctx.mode === 'design' ? 1 : 0,
      strong = want * (0.3 + 0.7 * above);
    if (mark !== strong) {
      mark += clamp(strong - mark, -quick - 1e-3, quick + 1e-3);
      U.uMark.value = mark;
    }
    FOLD.uFoldOn.value = clamp(
      FOLD.uFoldOn.value +
        (above > FOLD.uFoldOn.value ? 1 : -1) * Math.min(quick, Math.abs(above - FOLD.uFoldOn.value)),
      0,
      1,
    );
    // numbers, rings and hammock lines are handles of Design mode
    if (!want || handles !== want) {
      for (const r of apps)
        if (r.group)
          for (const o of r.group.children)
            if (o.isSprite || o.material?.userData.role === 'ring') o.visible = want === 1;
      if (ctx.hamGroup) ctx.hamGroup.visible = ctx.view.ham && want === 1;
      handles = want;
    }
    rings.visible = want === 1;
    if (want) {
      // a ring keeps a readable size from far above
      const s = clamp(c.distanceTo(t) * 0.011, 1.1, 5);
      if (Math.abs(s / ringScale - 1) > 0.04) {
        ringScale = s;
        apps.forEach((r, i) =>
          rings.setMatrixAt(i, m4.makeScale(s, 1, s).setPosition(r.pos.x, r.pos.y + 0.12 + s * 0.12, r.pos.z)),
        );
        rings.instanceMatrix.needsUpdate = true;
      }
    }
  }
  U.uMark.value = mark = ctx.mode === 'design' ? 1 : 0;
  aim();
  for (const i of moving) fade[i] = goal[i];
  moving.clear();
  return {
    update,
    dispose() {
      rings.removeFromParent();
      rings.geometry.dispose();
      rings.dispose();
    },
  };
}
