// "Copy brief for Eco": the site, the picked trees, the current design and the wish, as text to paste.
import { ctx } from '../ctx.js';
import { fmt } from '../util.js';
import { TYPES } from '../scene-format.js';
import { dbhOf } from '../world/trees.js';

export function ecoBrief(wish) {
  const L = [],
    f1 = (v) => fmt(v, 1);
  L.push(`Nature Studio brief for Eco (${new Date().toLocaleString()})`);
  L.push(`Site: ${ctx.site.title} (${ctx.site.name})`);
  L.push(`My wish: ${wish.trim() || '(none typed: design something gentle on the trees here)'}`);
  if (ctx.sel.trees.length) {
    L.push('Trees I picked:');
    for (const id of ctx.sel.trees) {
      const r = ctx.site.trees.get(id);
      if (!r) continue;
      const d = dbhOf(r);
      L.push(
        r.kind === 'trunk'
          ? `- ${id}: trunk only (hammock-pair scan), trunk ~${fmt(d.cm, 0)} cm (${d.measured ? 'measured' : 'guessed'})`
          : `- ${id} (rank ${r.rank}): ${f1(r.H)} m tall, crown ${f1(r.cw)} m, crown base ${f1(r.cb)} m, trunk ~${fmt(d.cm, 0)} cm (${d.measured ? 'measured' : 'guessed: ' + d.src}), ${(r.tf.limbs || []).length} LiDAR limb(s), slope ${r.slope != null ? fmt(r.slope, 0) + '°' : '?'}`,
      );
    }
    if (ctx.sel.trees.length === 2) {
      const [a, b] = ctx.sel.trees.map((id) => ctx.site.trees.get(id));
      if (a && b) L.push(`  ${f1(Math.hypot(a.lx - b.lx, a.ly - b.ly))} m apart`);
    }
  } else L.push('Trees I picked: none (choose good ones)');
  const cs = ctx.design.components;
  if (cs.length) {
    L.push(`Current design "${ctx.design.name}" (${cs.length} item${cs.length === 1 ? '' : 's'}):`);
    for (const c of cs) {
      const e = ctx.evals.get(c.id);
      const v = e && !e.error && !e.o.nofit ? `tree respect ${Math.round(e.o.nd * 100)}` : 'does not fit as set';
      L.push(`- ${c.id} ${TYPES[c.type].title} on ${c.trees.join(' + ')} · ${v}`);
    }
  } else L.push('Current design: empty');
  L.push(`Link: ${location.origin}${location.pathname}#site=${encodeURIComponent(ctx.site.name)}`);
  L.push(
    'Eco: run the Nature Studio design loop on this (the guide: eco-design-loop.md): build it with tools/ns.mjs, render, look, adjust a few rounds, publish it to Designed by Eco and send me the link and the pictures. Trunk sizes are guessed; not an engineering sign-off.',
  );
  return L.join('\n');
}
