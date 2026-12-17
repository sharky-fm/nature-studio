// The gibbon's trees: 13 old trees grown for climbing, two that lean and three fallen ones, on a spot of each site.
// They are there only while somebody plays the gibbon (or with ?grove=1). Nothing of it is loaded or built before that.
//
//   planGrove({ seed, groundAt, bounds, blocked, at })   the trees as plain data, in node too (js/world/grove-plan.js has the shape)
//   buildGrove(plan, { groundAt })                       → THREE.Group, drawn from those very points (js/world/grove-draw.js)
//   await showGrove(site)   → site.grove = { plan, limbs: Limbs, group, start, perch, shown }; null where there is no place for one.
//                           Grown in small steps between frames the first time; after that it is only switched on.
//   hideGrove(site)         out of the picture, and the forest's own trees are back. Goes with the site when another one is opened.
// While it is shown the forest's trees that stood there are neither drawn nor solid (site.forest is the rest of them).
export { planGrove, growGrove } from './grove-plan.js';
export { GROVES, groveGround } from './grove-sites.js';
import { growGrove } from './grove-plan.js';
import { groveGround } from './grove-sites.js';
import { Limbs } from '../move/limbs.js';

export async function buildGrove(plan, opt) {
  const g = (await import('./grove-draw.js')).buildGrove(plan, opt);
  plan.drawing = g;
  return g.group;
}

// runs a generator to its end in slices of `ms`, with the page's own work in between
async function inSlices(g, ms, stop) {
  let t = performance.now(),
    r;
  while (!(r = g.next()).done)
    if (performance.now() - t > ms) {
      await new Promise((ok) => setTimeout(ok));
      if (stop()) return null;
      t = performance.now();
    }
  return r.value;
}

const nextFrame = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); // two, so that one has surely been drawn
let hooked = false,
  standing = null; // the site whose grove holds memory on the graphics card, shown or not
export function showGrove(site, { warm = true } = {}) {
  // warm: false when no frames are drawn yet (js/boot.js)
  if (!site?.bundle) return Promise.resolve(null);
  if (site.grove) {
    on(site, true);
    return Promise.resolve(site.grove);
  }
  site.groveOff = false;
  return (site.growing ??= (async () => {
    const [{ ctx }, { onFrame, ORDER }, draw, ask] = await Promise.all([
      import('../ctx.js'),
      import('../loop.js'),
      import('./grove-draw.js'),
      groveGround(site.bundle, site.name),
    ]);
    if (!ask) return null;
    const gone = () => ctx.site !== site,
      t0 = performance.now(),
      plan = await inSlices(growGrove(ask), 9, gone);
    if (!plan) return null;
    const d = await inSlices(draw.growDrawing(plan, { ...ask, shade: open(site, plan.at) }), 9, gone);
    if (!d) return null;
    const limbs = new Limbs(plan.limbs);
    await new Promise((ok) => setTimeout(ok));
    await ctx.renderer.compileAsync?.(d.group, ctx.camera, ctx.scene);
    if (gone()) {
      d.dispose();
      return null;
    } // its shaders, before the first picture with it
    if (warm) await d.warm(ctx.scene, nextFrame);
    if (gone()) {
      d.dispose();
      return null;
    }
    site.grove = {
      plan,
      limbs,
      group: d.group,
      drawing: d,
      start: plan.start,
      perch: plan.perch,
      shown: false,
      ms: performance.now() - t0,
    };
    standing = site;
    if (!hooked) {
      hooked = true;
      onFrame(
        'grove',
        () => {
          if (standing && standing !== ctx.site) {
            standing.grove.drawing.dispose();
            standing.grove = standing = null;
          }
          const g = ctx.site?.grove;
          if (g?.shown) {
            leaves(g);
            g.drawing.update(ctx.camera);
          }
        },
        ORDER.world,
      );
    }
    site.grove.parent = ctx.siteGroup;
    site.grove.forest = ctx.forest;
    wanted(site) && on(site, true);
    return site.grove;
  })().finally(() => {
    site.growing = null;
  }));
}
// is there no closed wood over most of it? (the baked map of the crowns)
function open(site, at) {
  if (!site.maps?.closed) return true;
  let n = 0;
  for (let a = 0; a < 12; a++)
    for (const r of [6, 15]) n += site.maps.closed(at.x + Math.cos(a / 1.91) * r, at.z + Math.sin(a / 1.91) * r);
  return n / 24 < 0.57;
}
const wanted = (site) => site.groveOff !== true;
export function hideGrove(site) {
  if (!site) return;
  if (site.grove) on(site, false);
  else if (site.growing) site.groveOff = true;
}

// the winter forest (the switch 'Leaves on the trees') has no leaves here either, and no ferns
function leaves(g) {
  const yes = g.forest?.leaves !== false;
  if (g.leafy !== yes) {
    g.leafy = yes;
    for (const k of ['nl', 'fl']) for (const b of g.drawing.batches?.[k] || []) b.visible = yes;
  }
}

function on(site, yes) {
  const g = site.grove;
  if (g.always) return; // the rain forest is all his trees (js/world/rainforest/)
  site.groveOff = false;
  if (g.shown === yes) return;
  g.shown = yes;
  if (yes) {
    leaves(g);
    g.parent.add(g.group);
  } else g.group.removeFromParent();
  const F = g.forest;
  if (F?.hide) site.forest = F.hide(yes ? (g.out ??= inTheWay(g.plan, F.plan.trees)) : null);
}
// the forest's trees that go: whoever stands in the grove, and from outside it whose crown hangs low into it. Low shrubs stay where no trunk is.
export function inTheWay(plan, trees) {
  const { at, radius } = plan,
    out = new Uint8Array(trees.length),
    feet = plan.trees;
  for (let i = 0; i < trees.length; i++) {
    const t = trees[i],
      d = Math.hypot(t.x - at.x, t.z - at.z);
    if (d > radius + 14) continue;
    if (t.kind === 'young') {
      out[i] = d < radius + 1 && (t.H > 1.7 || feet.some((f) => Math.hypot(f.x - t.x, f.z - t.z) < f.r + 1.4)) ? 1 : 0;
      continue;
    }
    if (t.kind === 'app') continue;
    const c = Math.hypot(t.x + t.off[0] + t.lean[0] * 10 - at.x, t.z + t.off[1] + t.lean[1] * 10 - at.z);
    if (d < radius + 1 || (c - t.D / 2 < radius - 2 && t.base < 15)) out[i] = 1;
  }
  return out;
}
