// Tab Scene: everything in the design.
import { ctx } from '../../ctx.js';
import { esc, scoreCss, lvlColor, fmt } from '../../util.js';
import { TYPES, OBSTACLES } from '../../scene-format.js';
import { ICONS } from '../../icons.js';
import { treeName } from '../../world/trees.js';
import { selectObs, selectComp } from '../../design/selection.js';
import { $, toast } from '../dom.js';
import { renderPanel } from './index.js';
import { rebuildAll } from '../../design/components.js';
import { commit, undo } from '../../design/edits.js';
import { CLASSIC, NEW } from '../flags.js';

export function renderSceneTab(body) {
  const cs = ctx.design.components;
  const ok = cs.map((c) => ctx.evals.get(c.id)).filter((e) => e && !e.error && !e.o.nofit);
  const bolts = ok.reduce((s, e) => s + (e.o.tabs || 0), 0),
    packs = ok.filter((e) => e.o.temporary).length;
  body.innerHTML = !CLASSIC.value
    ? NEW.sceneView()
    : `<h2>📋 ${esc(ctx.design.name)}</h2>
    <div class="dim">${cs.length} item${cs.length === 1 ? '' : 's'} on ${esc(ctx.site.title)} · ${bolts} bolt${bolts === 1 ? '' : 's'} in living wood · ${packs} pack out completely</div>
    ${
      cs.length
        ? `<table class="list" style="margin-top:.4rem"><tbody>${cs
            .map((c) => {
              const e = ctx.evals.get(c.id),
                T = TYPES[c.type];
              const v = e && !e.error && !e.o.nofit ? e.o.nd : null;
              return `<tr data-c="${c.id}" class="${ctx.sel.comp === c.id ? 'sel' : ''}"><td>${ICONS[c.type] || ''}</td><td><b>${esc(c.label || T.title)}</b><br><span class="dim">${c.trees.map((id) => esc(treeName(ctx.site.trees.get(id) || { id, kind: 'trunk' }))).join(' + ')}${c.source === 'design-for-me' ? ' · Auto' : ''}</span></td>
        <td>${v == null ? '<span class="badge" style="background:var(--bad)">✕</span>' : `<span class="badge" style="background:${scoreCss(v)}">${Math.round(v * 100)}</span>`}${e?.o?.over ? ' <span class="bad">!</span>' : ''}${e?.swing ? ` <span class="badge" style="background:${lvlColor[e.swing.verdict.worst]}">S</span>` : ''}</td></tr>`;
            })
            .join('')}</tbody></table>`
        : '<p class="dim">Nothing placed yet. Click a tree, then pick a structure in the dock, or click Auto-Design.</p>'
    }
    <div class="row"><button id="clearAll" ${cs.length ? '' : 'disabled'}>Clear all</button></div>
    <p class="dim">The number is each item's tree-respect score (0–100). ✕ = does not fit as set.</p>
    <h3>Obstacles <span class="dim">(parkour; not scored for the tree)</span></h3>
    ${(ctx.design.obstacles || []).length ? `<table class="list"><tbody>${ctx.design.obstacles.map((o) => `<tr data-o="${esc(o.id)}" class="${ctx.sel.obs === o.id ? 'sel' : ''}"><td>${ICONS[o.kind] || ''}</td><td>${esc(OBSTACLES[o.kind].title)}<br><span class="dim">${o.kind === 'log' || o.kind === 'branch' ? fmt(o.params.length, 1) + ' m long' : fmt(o.params.h, 1) + ' m tall'}${o.source === 'demo' ? ' · demo' : ''}</span></td></tr>`).join('')}</tbody></table>` : '<p class="dim">None. Switch the dock to Obstacles and click the ground.</p>'}
    <div class="row"><button id="openCourse">🏁 Course${ctx.design.course?.start && ctx.design.course?.finish ? ` (${(ctx.design.course.checkpoints || []).length} checkpoint${(ctx.design.course.checkpoints || []).length === 1 ? '' : 's'})` : ': not set'}</button></div>`;
  // the KonstruktJS structures (js/design/structures-edit.js): the new app's
  const ks = CLASSIC.value ? [] : NEW.structuresOf();
  if (!CLASSIC.value)
    body.insertAdjacentHTML(
      'beforeend',
      `<h3>Structures <small>KonstruktJS, on the ground</small></h3>${
        ks.length
          ? `<table class="list"><tbody>${ks.map((r) => `<tr data-k="${esc(r.id)}" class="${ctx.sel.build === r.id ? 'sel' : ''}"><td class="i">${ICONS.platform}</td><td>${esc(NEW.nameOfKind(r.kind))}</td><td class="n">${esc(r.id)}</td></tr>`).join('')}</tbody></table>`
          : '<p class="dim">None yet. Open Build in the row at the bottom and click the ground.</p>'
      }`,
    );
  if (ks.length)
    NEW.loadCatalogue().then(() => {
      for (const tr of body.querySelectorAll('tr[data-k]')) {
        const r = ks.find((x) => x.id === tr.dataset.k);
        if (r) tr.children[1].textContent = NEW.nameOfKind(r.kind);
      }
    });
  for (const tr of body.querySelectorAll('tr[data-k]')) tr.onclick = () => NEW.selectStructure(tr.dataset.k);
  for (const tr of body.querySelectorAll('tr[data-o]')) tr.onclick = () => selectObs(tr.dataset.o);
  $('openCourse').onclick = () => {
    ctx.sel = { trees: [], comp: null, obs: null, course: 'course' };
    ctx.tab = 'item';
    renderPanel();
  };
  for (const tr of body.querySelectorAll('tr[data-c]'))
    tr.onclick = () => {
      selectComp(tr.dataset.c);
      $('focus')?.click();
    };
  if ($('clearAll'))
    $('clearAll').onclick = () => {
      if (CLASSIC.value && !confirm('Remove every item from this design? (Undo can bring them back.)')) return;
      ctx.design.components = [];
      ctx.sel.comp = null;
      rebuildAll();
      commit();
      renderPanel();
      if (!CLASSIC.value) toast('All items removed', 8000, ['Undo', undo]);
    };
}
