// Tab Tree: the list of trees and hammock spots, or the facts of the selected tree and what fits it.
import { PUBLIC } from '../../public.js';
import { ctx } from '../../ctx.js';
import { esc, fmt, scoreCss, setupTxt } from '../../util.js';
import { ICONS } from '../../icons.js';
import { $, showHint, toast } from '../dom.js';
import { designForMe, place, refreshTree } from '../../design/edits.js';
import { playDemo } from '../../design/parkour-edit.js';
import { openEcoDesign } from '../../design/files.js';
import { selectTree, selectPair, drawSelection } from '../../design/selection.js';
import { modelOf, dbhOf, woodFor, treeName } from '../../world/trees.js';
import * as TH from '../../th-model.js';
import { TYPES } from '../../scene-format.js';
import { short, arm } from '../palette.js';
import { renderPanel } from './index.js';
import { CLASSIC, NEW } from '../flags.js';
import { selectComp } from '../../design/selection.js';

export function renderTreeTab(body) {
  const recs = ctx.sel.trees.map((id) => ctx.site.trees.get(id)).filter(Boolean);
  if (!recs.length) {
    const scanned = [...ctx.site.trees.values()].filter((r) => r.kind === 'scan').sort((a, b) => a.rank - b.rank);
    body.innerHTML = !CLASSIC.value
      ? NEW.placeView(scanned)
      : `<h2>${esc(ctx.site.title)}</h2>
      <p class="dim">${esc(ctx.site.park.where || '')}</p>
      <div class="quickstart">
        <button id="qsDesign" class="pri">${ICONS.sparkle}<span>Auto-design best tree</span></button>
        <button id="qsDemo" class="playbtn">${ICONS.run}<span>Play parkour demo</span></button>
        <button id="qsEco">${ICONS.tree}<span>Open Eco's design</span></button>
        <button id="qsHelp">${ICONS.orbit}<span>Controls guide</span></button>
      </div>
      <p class="dim"><b>Google Earth controls:</b> left-drag to pan the ground · right-drag (or Shift+drag) to tilt &amp; orbit · scroll zooms to cursor · double-click flies closer. Click any tree to inspect &amp; build.</p>
      <h3>Top Trees <span class="dim">(${scanned.length} modelled · ranked by swing score)</span></h3>
      <table class="list"><tbody>${scanned.map((r) => `<tr data-id="${r.id}"><td style="color:var(--gold);font-weight:700">#${r.rank}</td><td>${fmt(r.H, 0)} m tall · crown ${fmt(r.cw, 0)} m</td><td class="dim">${(r.tf.limbs || []).length} limb${(r.tf.limbs || []).length === 1 ? '' : 's'}</td></tr>`).join('')}</tbody></table>
      ${
        ctx.site.hammocks.length || !ctx.site.start
          ? `<h3>Hammock Spots <span class="dim">(${ctx.site.hammocks.length} pairs)</span></h3>
      <table class="list"><tbody>${ctx.site.hammocks
        .slice(0, 12)
        .map(
          (h, k) =>
            `<tr data-h="${k}"><td style="color:var(--teal);font-weight:700">H${h.rank}</td><td>${fmt(h.span_m)} m apart · ${fmt(h.slope_deg, 0)}° slope</td><td class="dim">${h.trunks.map((t) => fmt(t.dbh_cm, 0)).join('/')} cm</td></tr>`,
        )
        .join('')}</tbody></table>`
          : ''
      }`;
    $('qsDesign').onclick = () => designForMe();
    $('qsDemo').onclick = () => playDemo();
    $('qsEco').hidden = PUBLIC;
    $('qsEco').onclick = () => openEcoDesign('creek-valley-sleep-net.json');
    $('qsHelp').onclick = () => $('navHelpCard').classList.toggle('open');
    for (const tr of body.querySelectorAll('tr[data-id]')) tr.onclick = () => selectTree(tr.dataset.id);
    for (const tr of body.querySelectorAll('tr[data-h]'))
      tr.onclick = () => selectPair(ctx.site.hammocks[+tr.dataset.h]);
    return;
  }
  const rec = recs[0];
  body.innerHTML = CLASSIC.value ? classicTree(rec, recs) : NEW.treeView(rec, recs[1]);
  bindTree(body, rec);
}
function classicTree(rec, recs) {
  const t = rec.tf,
    A = modelOf(rec),
    dbh = dbhOf(rec),
    w = woodFor(rec);
  let h = `<h2>🌳 ${esc(treeName(rec))}${recs[1] ? ` <span class="dim">+ ${esc(treeName(recs[1]))}, ${fmt(Math.hypot(recs[1].lx - rec.lx, recs[1].ly - rec.ly))} m away</span>` : ''}</h2>`;
  if (rec.kind === 'trunk')
    h += `<p class="warn">Only the trunk was found here (Tree Finder's hammock-pair scan, hammock spot H${rec.hamRank}). Height, crown and limbs are not modelled: use it for strap items (hammock, net, line). Its height below is a placeholder.</p>`;
  h += `<div class="kv">
    ${rec.kind === 'scan' ? `<span>Tree Finder</span><span>rank ${rec.rank} · rope-swing score ${fmt(t.score_v2, 0)}</span>` : ''}
    <span>Height</span><span>${rec.kind === 'scan' ? fmt(rec.H) + (ctx.site.start ? ' m (imagined)' : ' m (LiDAR)') : 'unknown'}</span>
    ${rec.kind === 'scan' ? `<span>Crown</span><span>${fmt(rec.cw)} m wide · base ≈ ${fmt(rec.cb)} m up</span>` : ''}
    <span>Trunk (DBH)</span><span>${fmt(dbh.cm, 0)} cm <span class="${dbh.measured ? 'good' : 'warn'}">${dbh.measured ? '✓ measured' : '⚠ guessed'}</span> <span class="dim">${esc(dbh.src)}</span></span>
    <span>Wood</span><span>${esc(TH.WOOD[w.wood].name)} ${w.fromSpecies ? '<span class="dim">(from the species)</span>' : '<span class="warn">assumed (species unknown)</span>'}</span>
    ${rec.species ? `<span>Species</span><span>${esc(rec.species)}</span>` : ''}
    <span>Ground slope</span><span>${rec.slope != null ? fmt(rec.slope, 0) + '°' : '–'}</span>
    <span>Root zone</span><span>radius ≈ ${fmt((dbh.cm / 2.54) * TH.FT * TH.WOOD[w.wood].crzMult, 1)} m (keep it untrampled)</span>
  </div>
  <div class="row"><span class="dim">Measured the trunk?</span><input type="number" id="dbhIn" min="5" max="300" step="1" placeholder="DBH cm" value="${dbh.measured ? dbh.cm : ''}" style="width:6.5rem"><button id="dbhSet">Set</button>${dbh.measured ? '<button id="dbhClr">Clear</button>' : ''}</div>`;
  if (rec.kind === 'scan') {
    h += `<h3>Limbs</h3>${(t.limbs || []).length ? '' : `<p class="dim">${ctx.site.start ? 'This place is imagined, and so is every limb.' : 'The LiDAR found no limb on this crown; every limb drawn is a modelled guess (grey).'}</p>`}`;
    h += (t.limbs || [])
      .map(
        (L, i) =>
          `<div class="limb"><b>Limb ${i + 1}</b> <span class="dim">(LiDAR, orange)</span> · ${fmt(L.height_m)} m up at the rope point, ${fmt(L.reach_m)} m out · ${fmt(L.length_m)} m long · bearing ${fmt(L.azimuth_deg, 0)}° · ≈${fmt(L.thickness_m * 100, 0)} cm thick <span class="warn">(estimate)</span>${L.swing ? `<br><span class="dim">Tree Finder swing: ${L.swing.ok ? `±${L.swing.theta_deg}° clear arc, rope ${fmt(L.swing.rope_m)} m (seat)` : 'no usable arc'}</span>` : ''}</div>`,
      )
      .join('');
    h += `<p class="dim">Grey limbs are Treehouse Lab's modelled guesses (${A.limbs.filter((L) => !L.fromScan).length}); they let the generators work but are not in the scan.</p>`;
  }
  h += `<h3>Place on this tree</h3><div class="row">${Object.entries(TYPES)
    .map(
      ([k, T]) =>
        `<button data-place="${k}" ${T.trees[0] > recs.length ? 'title="needs a second tree"' : ''}>${ICONS[k]}<span>${short[k]}</span></button>`,
    )
    .join('')}</div>
    <div class="row"><button class="pri" id="dfm">✨ Design it for me</button>${recs[1] ? '<button id="clr2">✕ second tree</button>' : '<button id="pick2">＋ pick a second tree</button>'}</div>
    <p class="dim">✨ is a first step toward "the AI builds something over it": it runs Treehouse Lab's seven generators on this tree${recs[1] ? ' and your second tree' : ' and its nearest neighbour'}, ranks what fits by tree respect, and places the best one as an item you can edit. Deterministic; no AI model is called yet.</p>`;
  if (ctx.suggest && ctx.suggest.idA === rec.id) {
    h += `<h3>✨ What fits ${ctx.suggest.idB ? `<span class="dim">(partner: ${esc(ctx.suggest.partnerNote)})</span>` : '<span class="dim">(no partner tree within 20 m)</span>'}</h3>`;
    h += ctx.suggest.fit
      .map(
        (o, k) =>
          `<div class="card ${k ? '' : 'top'}"><span class="badge" style="background:${scoreCss(o.nd)}">${Math.round(o.nd * 100)}</span> <b>${esc(o.name)}</b>${o.over ? ' <span class="bad">over the limit</span>' : ''}<br><span class="dim">${esc(o.sub)} · setup ${setupTxt(o.setupMin)} · $${o.cost[0]}–${o.cost[1]}</span><div class="row"><button data-sug="${k}">Place this</button></div></div>`,
      )
      .join('');
    if (ctx.suggest.nofit.length)
      h += `<p class="dim"><b>Does not fit:</b> ${ctx.suggest.nofit.map((o) => `${esc(o.name)}: ${esc(o.why)}`).join(' · ')}</p>`;
  }
  const near = [...ctx.site.trees.values()]
    .filter((r) => r.id !== rec.id)
    .map((r) => ({ r, d: Math.hypot(r.lx - rec.lx, r.ly - rec.ly) }))
    .filter((x) => x.d <= 25)
    .sort((a, b) => a.d - b.d)
    .slice(0, 8);
  h += `<h3>Nearby trees</h3>${near.length ? `<table class="list"><tbody>${near.map(({ r, d }) => `<tr data-pair="${r.id}"><td>${esc(treeName(r))}</td><td>${fmt(d)} m</td><td class="dim">${fmt(dbhOf(r).cm, 0)} cm</td><td><button data-pairb="${r.id}">pair</button></td></tr>`).join('')}</tbody></table>` : '<p class="dim">None within 25 m.</p>'}`;
  if (rec.kind === 'scan' && t.links)
    h += `<p class="row"><a target="_blank" rel="noopener" href="${esc(t.links.google_maps)}">Map</a> <a target="_blank" rel="noopener" href="${esc(t.links.street_view)}">Street View</a> <a target="_blank" rel="noopener" href="../tree-finder/#park=${encodeURIComponent(ctx.site.name)}&tree=${rec.id}">Tree Finder</a> <a target="_blank" rel="noopener" href="../swing-lab/?tree=${encodeURIComponent(ctx.site.name + ':' + rec.id)}">Swing Lab</a></p>`;
  return h;
}
function bindTree(body, rec) {
  for (const tr of body.querySelectorAll('tr[data-c]')) tr.onclick = () => selectComp(tr.dataset.c);
  for (const b of body.querySelectorAll('[data-place]')) b.onclick = () => arm(b.dataset.place);
  for (const b of body.querySelectorAll('[data-sug]'))
    b.onclick = () => {
      const s = ctx.suggest.fit[+b.dataset.sug];
      place(s.comp.type, s.comp.trees, { params: s.comp.params, source: 'design-for-me' });
    };
  for (const b of body.querySelectorAll('[data-pairb]'))
    b.onclick = (e) => {
      e.stopPropagation();
      selectTree(b.dataset.pairb, { asSecond: true, fly: false });
    };
  for (const tr of body.querySelectorAll('tr[data-pair]')) tr.onclick = () => selectTree(tr.dataset.pair);
  $('dfm').onclick = designForMe;
  if ($('pick2'))
    $('pick2').onclick = () => {
      ctx.pairPick = true;
      showHint('Tap the second tree');
    };
  if ($('clr2'))
    $('clr2').onclick = () => {
      ctx.sel.trees = [ctx.sel.trees[0]];
      drawSelection();
      renderPanel();
    };
  $('dbhSet').onclick = () => {
    const v = +$('dbhIn').value;
    if (!(v > 5 && v < 300)) {
      toast('Type the trunk diameter at chest height, in cm');
      return;
    }
    ctx.design.trees[rec.id] = { dbh_cm: v };
    refreshTree(rec);
  };
  if ($('dbhClr'))
    $('dbhClr').onclick = () => {
      delete ctx.design.trees[rec.id];
      refreshTree(rec);
    };
}
