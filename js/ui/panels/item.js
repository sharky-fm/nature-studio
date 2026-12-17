// Tab Item: the selected component with its sliders, its tree-respect score and its swing check.
import { esc, scoreCss, fmt, setupTxt, lvlColor } from '../../util.js';
import * as TH from '../../th-model.js';
import { TYPES, normalizeParams } from '../../scene-format.js';
import { ctx } from '../../ctx.js';
import { renderObsTab, renderCourseTab } from './parkour.js';
import { renderPlantTab } from '../../design/plants-edit.js';
import { evalComp, rebuildAll, rebuildComp } from '../../design/components.js';
import { $, toast, showHint } from '../dom.js';
import { commit, newId } from '../../design/edits.js';
import { renderPanel } from './index.js';
import { treeName } from '../../world/trees.js';
import { ICONS } from '../../icons.js';
import { drawSelection, selectComp } from '../../design/selection.js';
import { renderPalette, disarm } from '../palette.js';
import { setMode } from '../mode.js';
import { focusComp } from '../../render/views.js';
import { CLASSIC, NEW } from '../flags.js';

function scoreBlock(ev) {
  const o = ev.o;
  if (o.nofit)
    return `<div class="card" style="border-color:var(--bad)"><b class="bad">Does not fit as set</b><br>${esc(o.why)}</div>`;
  let h = `<div class="card"><div class="row" style="align-items:flex-end"><span class="bigscore" style="color:${scoreCss(o.nd)}">${Math.round(o.nd * 100)}</span><span><b>Tree respect</b> <span class="dim">(Treehouse Lab's A3 score: 100 = the tree barely notices)</span></span></div>
    ${o.over ? '<p class="bad"><b>Over the limit:</b> a limb, bolt or trunk goes past its allowable load, so the score is halved.</p>' : ''}
    <div class="dim">Worst load ${fmt(o.umax * 100, 0)}% of allowable · ${o.tabs ? `${o.tabs} bolt${o.tabs > 1 ? 's' : ''}` : 'no bolts'} · setup ${setupTxt(o.setupMin)} · $${Math.round(o.cost[0])}–${Math.round(o.cost[1])} · ≈${fmt(o.weightKg, 0)} kg</div>
    <div class="bars" style="margin-top:.4rem">${Object.entries(o.comp)
      .map(
        ([k, c]) =>
          `<span>${TH.WEIGHT_LABEL[k]}</span><div class="bar"><i style="width:${Math.round(c.v * 100)}%;background:${scoreCss(c.v)}"></i></div><span>${Math.round(c.v * 100)}</span><div class="why">${esc(c.why)}</div>`,
      )
      .join('')}</div></div>`;
  if (o.warn?.length) h += `<p class="warn">⚠ ${o.warn.map(esc).join('<br>⚠ ')}</p>`;
  return h;
}
function swingBlock(ev) {
  if (!ev.swing) return '';
  const { res, verdict } = ev.swing;
  const word = { ok: 'looks good', warn: 'caution', bad: 'no-go' }[verdict.worst];
  return `<div class="card"><b>Swing check</b> <span class="badge" style="background:${lvlColor[verdict.worst]}">${word}</span> <span class="dim">(Swing Lab physics, one passive swing from the start angle, no pumping)</span>
    <div class="dim">Rope ${fmt(res.L)} m${res.ropeCapped ? ` <span class="warn">(capped: max ${fmt(res.maxRope)} m before the feet hit the ground)</span>` : ''} · period ${fmt(res.period)} s${Math.abs(res.theta0Used) + 0.03 < 0 ? '' : ''}</div>
    ${verdict.rows.map((r) => `<div class="srow"><span class="dot" style="background:${lvlColor[r.lvl]}"></span><div><div class="t">${esc(r.t)}</div><div class="d">${esc(r.d)}</div></div></div>`).join('')}
    <p class="dim">In the scene: gold = hands' arc, orange = feet, blue dashes = the flight after you let go, ring = landing. Water depth, rope stretch over time and pumping are not checked here; Swing Lab has the playable version.</p></div>`;
}

function controlsHtml(c, ev) {
  const T = TYPES[c.type];
  let h = '';
  for (const [k, s] of Object.entries(T.params)) {
    if (c.type === 'hammock' && ((k === 'y' && c.params.mode !== 'two') || (k === 'limb' && c.params.mode !== 'limb')))
      continue;
    if (c.type === 'platform' && k === 'rotDeg' && false) continue;
    const v = c.params[k];
    if (s.options)
      h += `<div class="ctl"><span>${esc(s.label)}</span><select data-k="${k}">${Object.entries(s.options)
        .map(([ov, ol]) => `<option value="${ov}" ${ov === v ? 'selected' : ''}>${esc(ol)}</option>`)
        .join('')}</select><span></span></div>`;
    else if (s.limb) {
      const A = ev.A;
      h += `<div class="ctl"><span>${esc(s.label)}</span><select data-k="${k}" data-num="1">${A ? A.limbs.map((L, i) => `<option value="${i}" ${i === v ? 'selected' : ''}>${i + 1}: ${L.fromScan ? 'LiDAR' : 'guess'} · ${fmt(L.y)} m up · ${fmt(L.L)} m · ${fmt(L.d0 * 100, 0)} cm</option>`).join('') : ''}</select><span></span></div>`;
    } else
      h += `<div class="ctl"><span>${esc(s.label)}</span><input type="range" data-k="${k}" min="${s.min}" max="${s.max}" step="${s.step}" value="${v}"><span data-v="${k}">${fmtParam(s, v)}</span></div>`;
  }
  return h;
}
export const fmtParam = (s, v) =>
  s.unit === '' && s.max <= 1
    ? `${Math.round(v * 100)}%`
    : `${+(+v).toFixed(s.step < 1 ? (s.step < 0.1 ? 2 : 1) : 0)}${s.unit ? ' ' + s.unit : ''}`;

export function renderItemTab(body) {
  if (ctx.sel.obs) {
    const o = (ctx.design.obstacles || []).find((x) => x.id === ctx.sel.obs);
    if (o) return renderObsTab(body, o);
  }
  if (ctx.sel.plant) {
    const p = (ctx.design.plants || []).find((x) => x.id === ctx.sel.plant);
    if (p) return renderPlantTab(body, p);
  }
  if (ctx.sel.build && !ctx.sel.comp && !CLASSIC.value) {
    const r = NEW.findStructure(ctx.sel.build); // a KonstruktJS structure (js/design/structures-edit.js)
    if (r) return void NEW.renderBuildTab(body, r);
  }
  if (ctx.sel.course) return renderCourseTab(body);
  const c = ctx.sel.comp && ctx.design.components.find((x) => x.id === ctx.sel.comp);
  if (!c) {
    body.innerHTML = !CLASSIC.value
      ? NEW.noItemView()
      : `<p class="dim">No item selected. Tap an item in the scene or in 📋 Scene, or place one from the palette.</p>`;
    return;
  }
  const T = TYPES[c.type],
    ev = ctx.evals.get(c.id) || evalComp(c);
  if (ev.error) {
    body.innerHTML = !CLASSIC.value
      ? NEW.brokenItemView(ev.error)
      : `<p class="bad">${esc(ev.error)}</p><button id="del">🗑 Delete</button>`;
    $('del').onclick = () => {
      ctx.design.components = ctx.design.components.filter((x) => x.id !== c.id);
      ctx.sel.comp = null;
      rebuildAll();
      commit();
      renderPanel();
    };
    return;
  }
  const names = c.trees.map((id) => ctx.site.trees.get(id)).map((r) => (r ? esc(treeName(r)) : '?'));
  const testable = ['platform', 'deck', 'net', 'bridge', 'swing'].includes(c.type) && !ev.o.nofit;
  const presets =
    c.type === 'platform'
      ? [
          ['Hung · 0 bolts', { mount: 'hung' }],
          ['Bolted · 4 TABs', { mount: 'tabs' }],
          ['Cozy 2.4 m', { w: 2.4, l: 2.4 }],
          ['Deck 3.4 m', { w: 3.4, l: 3.4 }],
          ['Big 4.8 m', { w: 4.8, l: 4.8 }],
        ]
      : T.way
        ? [
            ['Front edge', { edge: 'front' }],
            ['Right edge', { edge: 'right' }],
            ['Back edge', { edge: 'back' }],
            ['Left edge', { edge: 'left' }],
          ]
        : c.type === 'swing'
          ? [
              ['Gentle 35°', { startDeg: 35, releaseDeg: 18 }],
              ['Medium 48°', { startDeg: 48, releaseDeg: 26 }],
              ['Big arc 62°', { startDeg: 62, releaseDeg: 34 }],
            ]
          : [];
  body.innerHTML = !CLASSIC.value
    ? NEW.itemView(c, ev, { presets, testable })
    : `<h2>${ICONS[c.type] || ''}<span>${esc(c.label || T.title)}</span></h2>
    <div class="dim">${esc(c.id)} · on ${names.join(' and ')}${c.trees.length === 2 && ev.A?.spec.partner ? `, ${fmt(ev.A.spec.partner.dist)} m apart` : ''} · ${c.source === 'design-for-me' ? 'Auto-designed' : c.source === 'ai' ? 'AI design' : 'Placed by you'}</div>
    <div class="row"><input type="text" id="lbl" placeholder="Name it (optional)" value="${esc(c.label)}" style="flex:1"><button id="focus" title="Fly camera to this item">${ICONS.focus}</button><button id="dup" title="Duplicate">${ICONS.copy}</button><button id="del" style="color:var(--bad)" title="Delete">${ICONS.trash}</button></div>
    ${testable ? `<div class="row"><button id="testMove" class="playbtn" style="flex:1">${ICONS.run}<span>${c.type === 'swing' ? 'Ride this rope swing in Move' : 'Stand &amp; test on this in Move'}</span></button></div>` : ''}
    ${presets.length ? `<div class="row">${presets.map(([n], i) => `<button data-cpre="${i}" style="font-size:.78rem;padding:.22rem .48rem">${esc(n)}</button>`).join('')}</div>` : ''}
    <div id="ctls">${controlsHtml(c, ev)}</div>
    <div class="row"><button id="move">${ICONS.move}<span>Move to ${T.trees[0] === 2 ? 'two other trees' : 'another tree'}</span></button></div>
    <div id="itemScore">${scoreBlock(ev)}${swingBlock(ev)}</div>
    <p class="dim">Each item is scored on its own: two items on the same limb do not add up yet. Static loads only. ⚠ Trunk sizes are guessed from the crown unless you set a measured one; the wood numbers are unchecked. Not an engineering sign-off.</p>`;
  let pendingT = 0;
  const showValue = (k, s, v) => {
    const e = body.querySelector(`[data-v="${k}"]`);
    if (CLASSIC.value) e.textContent = fmtParam(s, v);
    else e.innerHTML = NEW.paramHtml(s, v);
  };
  const showScore = () => {
    const e = ctx.evals.get(c.id);
    if (CLASSIC.value) $('itemScore').innerHTML = scoreBlock(e) + swingBlock(e);
    else {
      $('itemScore').innerHTML = NEW.scoreView(c, e);
      $('itemWhy').innerHTML = NEW.whyView(c, e);
      const t = $('testMove');
      if (t) t.classList.toggle('go', e.swing?.verdict.worst !== 'bad');
    }
  };
  const live = () => {
    clearTimeout(pendingT);
    pendingT = setTimeout(() => {
      rebuildComp(c);
      drawSelection();
      showScore();
    }, 40);
  };
  for (const inp of body.querySelectorAll('#ctls [data-k]')) {
    const k = inp.dataset.k,
      s = T.params[k];
    if (inp.tagName === 'SELECT')
      inp.onchange = () => {
        c.params[k] = inp.dataset.num ? +inp.value : inp.value;
        c.params = normalizeParams(c.type, c.params);
        rebuildComp(c);
        commit();
        drawSelection();
        renderPanel();
      };
    else {
      inp.oninput = () => {
        c.params[k] = +inp.value;
        showValue(k, s, +inp.value);
        live();
      };
      inp.onchange = () => {
        c.params[k] = +inp.value;
        clearTimeout(pendingT);
        rebuildComp(c);
        commit();
        drawSelection();
        showScore();
        renderPalette();
      };
    }
  }
  for (const b of body.querySelectorAll('[data-cpre]'))
    b.onclick = () => {
      Object.assign(c.params, presets[+b.dataset.cpre][1]);
      c.params = normalizeParams(c.type, c.params);
      rebuildComp(c);
      commit();
      drawSelection();
      renderPanel();
    };
  if ($('testMove'))
    $('testMove').onclick = () => {
      setMode('move');
      ctx.mover.rebuildWorld();
      ctx.mover.dropOnComponent(c.id);
      renderPanel();
    };
  $('lbl').onchange = () => {
    c.label = $('lbl').value.trim().slice(0, 80);
    commit();
    renderPanel();
  };
  $('focus').onclick = () => focusComp(c.id);
  $('del').onclick = () => {
    ctx.design.components = ctx.design.components.filter((x) => x.id !== c.id);
    ctx.sel.comp = null;
    rebuildAll();
    commit();
    ctx.tab = 'scene';
    renderPanel();
    toast('Deleted (Undo brings it back)');
  };
  $('dup').onclick = () => {
    const d = JSON.parse(JSON.stringify(c));
    d.id = newId();
    d.label = c.label ? c.label + ' (copy)' : '';
    d.source = 'user';
    if (d.params.y != null) d.params.y = Math.min(TYPES[d.type].params.y.max, d.params.y + 1);
    ctx.design.components.push(d);
    rebuildComp(d);
    commit();
    selectComp(d.id);
  };
  $('move').onclick = () => {
    disarm();
    ctx.moveMode = { id: c.id, need: c.trees.length, picked: [] };
    showHint(`Click the new tree${ctx.moveMode.need > 1 ? ' (first of two)' : ''} · Esc cancels`);
  };
}
