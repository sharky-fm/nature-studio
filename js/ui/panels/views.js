// What the tabs of the card say (everyone but ?classic=1): one function per tab, state in, HTML out. The behaviour is in
// the tab's own file (tree.js, item.js ...), which finds its buttons by the same ids and data- names in both screens.
import { PUBLIC } from '../../public.js';
import { ctx } from '../../ctx.js';
import { esc, fmt, setupTxt } from '../../util.js';
import { ICONS as I } from '../../icons.js';
import * as TH from '../../th-model.js';
import { OBSTACLES, TYPES } from '../../scene-format.js';
import { dbhOf, modelOf, woodFor } from '../../world/trees.js';

// ---------------------------------------------------------------- words and numbers
export const tone = (v) => (v >= 0.75 ? 'var(--good)' : v >= 0.5 ? 'var(--mid)' : 'var(--bad)');
const LEVEL = { ok: 'var(--good)', warn: 'var(--mid)', bad: 'var(--bad)' };
const unit = (n, u) => `${n}<small>${u}</small>`;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
// the name of a tree, as a person would say it
export const treeWords = (rec) =>
  !rec
    ? 'a tree that is gone'
    : rec.kind === 'trunk'
      ? `trunk ${String(rec.id).replace(/^h/, '')}`
      : `tree ${rec.rank}`;
const named = (id) => treeWords(ctx.site.trees.get(id));
// the value of a slider with its unit, always with the same number of decimals, so that it does not jump while you pull
export function paramHtml(s, v) {
  if (s.unit === '' && s.max <= 1) return unit(Math.round(v * 100), '%');
  return unit((+v).toFixed(s.step < 1 ? (s.step < 0.1 ? 2 : 1) : 0), s.unit || '');
}
const slider = (k, s, v) =>
  `<label class="ctl"><span>${esc(s.label)}</span><input type="range" data-k="${k}" min="${s.min}" max="${s.max}" step="${s.step}" value="${v}"><span data-v="${k}">${paramHtml(s, v)}</span></label>`;
// the filled part of every slider in `root` (Chromium has no style of its own for it)
export const fillRange = (r) => r.style.setProperty('--at', `${((r.value - r.min) / (r.max - r.min || 1)) * 100}%`);
export const fillRanges = (root) => {
  for (const r of root.querySelectorAll('input[type=range]')) fillRange(r);
};
if (typeof document !== 'undefined')
  document.addEventListener(
    'input',
    (e) => {
      if (e.target.type === 'range') fillRange(e.target);
    },
    true,
  );
const facts = (cols, ...list) =>
  `<dl class="facts" style="--cols:${cols}">${list
    .filter(Boolean)
    .map(([name, value, cls = '']) => `<div><dt>${name}</dt><dd class="${cls}">${value}</dd></div>`)
    .join('')}</dl>`;
const square = (id, icon, words, cls = '') =>
  `<button id="${id}" class="square ${cls}" title="${words}" aria-label="${words}">${icon}</button>`;
const empty = (icon, what, how) => `<div class="empty">${icon}<div><p>${what}</p><p class="dim">${how}</p></div></div>`;
const note = (text, stop = false) => `<div class="note ${stop ? 'stop' : ''}">${I.warn}<span>${text}</span></div>`;

// ---------------------------------------------------------------- the score: a trunk cut through, one growth ring per part
const PART = {
  pen: 'Holes in the wood',
  load: 'Load on the tree',
  grow: 'Growth and sway',
  light: 'Light in the crown',
  root: 'Root zone',
  rev: 'Can be undone',
};
export function rings(o) {
  const parts = Object.values(o.comp || {}),
    score = Math.round(o.nd * 100);
  return `<svg class="rings" viewBox="0 0 104 104" role="img" aria-label="Tree respect ${score} of 100">${parts
    .map((c, i) => {
      const r = 28 + i * (21.5 / Math.max(1, parts.length - 1)),
        L = 2 * Math.PI * r,
        at = `cx="52" cy="52" r="${r.toFixed(1)}"`;
      return `<circle class="bed" ${at}/><circle class="arc" ${at} style="stroke:${tone(c.v)}" stroke-dasharray="${(L * Math.min(1, Math.max(0.004, c.v))).toFixed(1)} ${(L + 4).toFixed(1)}" transform="rotate(-90 52 52)"/>`;
    })
    .join('')}<text x="52" y="63.5">${score}</text></svg>`;
}
const verdict = (o) =>
  o.over
    ? 'Over the limit'
    : o.nd >= 0.75
      ? 'Gentle on the tree'
      : o.nd >= 0.5
        ? 'The tree will notice'
        : 'Hard on the tree';
export function scoreView(c, ev) {
  const o = ev.o;
  if (o.nofit) return note(`<b>It does not fit like this.</b> ${esc(o.why)}`, true);
  const say = judge(ev);
  return `<div class="score ${say.swing && `is-${say.swing}`}">${rings(o)}<div><b class="word ${say.cls}">${say.words}</b><p class="why">${say.why ? esc(say.why) : ''}</p><p class="brief">${say.why ? esc(say.why) : `Worst load ${fmt(o.umax * 100, 0)} %, ${fmt(o.weightKg, 0)} kg`}</p>${say.swing ? `<p class="tree">For the tree alone: ${Math.round(o.nd * 100)} of 100</p>` : ''}${factsOf(c, ev)}</div></div>`;
}
// What the person has to know first. For a swing the ride comes before the tree: a rope that is gentle on its limb can still
// throw its rider against the trunk. `why` is the worst line of the swing check.
export function judge(ev) {
  const o = ev.o,
    v = ev.swing?.verdict,
    w = v && (v.worst === 'bad' || (v.worst === 'warn' && !o.over)) ? v.worst : '';
  if (w)
    return {
      swing: w,
      cls: w === 'bad' ? 'bad' : 'warn',
      words: w === 'bad' ? 'Do not hang this' : 'Swing with care',
      why: v.rows.find((r) => r.lvl === w).t,
    };
  return { swing: '', cls: o.over ? 'bad' : '', words: verdict(o), why: '' };
}
function factsOf(c, ev) {
  const o = ev.o,
    span = c.trees.length === 2 ? ev.A?.spec.partner?.dist : null;
  return `${facts(
    2,
    ['Worst load', unit(fmt(o.umax * 100, 0), ' %'), o.umax > 1 ? 'bad' : ''],
    ['Weight', unit(fmt(o.weightKg, 0), ' kg')],
    span != null && ['Span', unit(fmt(span), ' m')],
    ev.swing && ['Rope', unit(fmt(ev.swing.res.L), ' m')],
    ['Bolts', o.tabs || 'none'],
    ['To set up', setupTxt(o.setupMin).replace(/^(\S+) (.+)$/, (m, n, u) => unit(n, ' ' + u))],
    ['Cost', `$${Math.round(o.cost[0])}–${Math.round(o.cost[1])}`],
  )}`;
}
const URGENT = { bad: 0, warn: 1, ok: 2 };
export function whyView(c, ev) {
  const o = ev.o;
  if (o.nofit) return '';
  let h = `<div class="later">${factsOf(c, ev)}</div>`;
  h += o.over
    ? note('<b>Over the limit.</b> A limb, a bolt or the trunk carries more than it may, so the score is halved.', true)
    : '';
  for (const w of o.warn || []) h += note(esc(w));
  if (ev.swing) {
    const { res, verdict: v } = ev.swing;
    h += `<h3>The swing <small class="${{ ok: '', warn: 'warn', bad: 'bad' }[v.worst]}">${{ ok: 'looks good', warn: 'with care', bad: 'do not hang this' }[v.worst]}, ${fmt(res.period)} s there and back</small></h3>${res.ropeCapped ? note(`The rope is kept at ${fmt(res.maxRope)} m. Any longer and the feet hit the ground.`) : ''}
      ${[...v.rows]
        .sort((a, b) => URGENT[a.lvl] - URGENT[b.lvl])
        .map(
          (r) =>
            `<div class="swingrow"><i style="background:${LEVEL[r.lvl]}"></i><div><p><b>${esc(r.t)}</b></p><p>${esc(r.d)}</p></div></div>`,
        )
        .join('')}
      <p class="dim small">In the picture: the arcs of hands and feet, the flight after letting go, and a ring where you land. One swing from the start angle, without pumping. Water depth and a rope that stretches over the years are not in it.</p>`;
  }
  return `${h}<h3>Why ${Math.round(o.nd * 100)} <small>100 means the tree barely notices</small></h3><dl class="parts">${Object.entries(
    o.comp,
  )
    .map(
      ([k, c]) =>
        `<div><i style="background:${tone(c.v)}"></i><dt>${PART[k] || TH.WEIGHT_LABEL[k]}</dt><dd class="num">${Math.round(c.v * 100)}</dd><dd class="why">${esc(c.why)}</dd></div>`,
    )
    .join('')}</dl>`;
}

// ---------------------------------------------------------------- tab Item
const BY = { 'design-for-me': 'designed for you', ai: 'designed by Eco', eco: 'designed by Eco' },
  PRESET = { 'Hung · 0 bolts': 'Hung, no bolts', 'Bolted · 4 TABs': 'Bolted' };
export function itemView(c, ev, { presets, testable }) {
  const T = TYPES[c.type],
    isOn = (p) => Object.entries(p).every(([k, v]) => c.params[k] === v),
    move = `Move to ${T.trees[0] === 2 ? 'two other trees' : 'another tree'}`;
  let ctls = '';
  for (const [k, s] of Object.entries(T.params)) {
    if (c.type === 'hammock' && ((k === 'y' && c.params.mode !== 'two') || (k === 'limb' && c.params.mode !== 'limb')))
      continue;
    const v = c.params[k];
    if (s.options)
      ctls += `<label class="ctl"><span>${esc(s.label)}</span><select data-k="${k}">${Object.entries(s.options)
        .map(([ov, ol]) => `<option value="${ov}" ${ov === v ? 'selected' : ''}>${esc(cap(ol))}</option>`)
        .join('')}</select></label>`;
    else if (s.limb)
      ctls += `<label class="ctl"><span>${esc(s.label)}</span><select data-k="${k}" data-num="1">${(ev.A?.limbs || []).map((L, i) => `<option value="${i}" ${i === v ? 'selected' : ''}>${i + 1}: ${fmt(L.y)} m up, ${fmt(L.L)} m long, ${fmt(L.d0 * 100, 0)} cm, ${L.fromScan ? 'measured' : 'a guess'}</option>`).join('')}</select></label>`;
    else ctls += slider(k, s, v);
  }
  return `<div class="item"><div class="titled">${I[c.type]}<input type="text" id="lbl" aria-label="Name of this item" title="Click to give it a name" placeholder="${esc(T.title)}" value="${esc(c.label)}" maxlength="80"></div>
    <p class="dim on">On ${c.trees.map(named).join(' and ')}, ${BY[c.source] || 'placed by you'}</p>
    <div class="row acts">${testable ? `<button id="testMove" class="${ev.swing?.verdict.worst === 'bad' ? '' : 'go '}wide">${I.run}<span>${c.type === 'swing' ? 'Ride it' : 'Stand on it'}</span></button>` : ''}${square('focus', I.focus, 'Look at it')}${square('dup', I.copy, 'Copy')}${square('move', I.move, move)}${square('del', I.trash, 'Delete (Del)', 'risky')}</div>
    <div id="itemScore">${scoreView(c, ev)}</div>
    ${presets.length ? `<div class="row chips">${presets.map(([n, p], i) => `<button data-cpre="${i}" class="${isOn(p) ? 'on' : ''}">${esc(PRESET[n] || n)}</button>`).join('')}</div>` : ''}
    <div id="ctls">${ctls}</div>
    <div id="itemWhy">${whyView(c, ev)}</div>
    <p class="dim small">Each item is scored by itself, at rest: two items on one limb do not add up yet. Trunk sizes are guessed from the crown until you measure one. This is not an engineer's approval. In the design file this is item ${esc(c.id)}.</p></div>`;
}
export const brokenItemView = (why) =>
  `${note(`<b>This item cannot be drawn.</b> ${esc(why)}`, true)}<div class="row"><button id="del" class="risky">${I.trash}<span>Delete it</span></button></div>`;
export const noItemView = () =>
  `<h2>Item</h2>${empty(I.platform, 'Nothing is selected.', 'Click something you have placed, or pick a piece from the row at the bottom and click a tree.')}`;

// ---------------------------------------------------------------- tab Item: an obstacle, the course
const HOW = {
  branch: 'Crawl or slide under it: too high to vault, too low to walk under.',
  boulder: 'Up to 1.25 m you vault it. Taller, jump at it and pull yourself up.',
  log: 'Run at it to vault it, or walk along it to balance.',
  stump: 'Vault it, or land on it with a precise jump.',
};
const bare = (title) => esc(title.replace(/ \(.*/, ''));
const spot = (at) =>
  `${fmt(Math.abs(at[0]), 1)} m ${at[0] < 0 ? 'west' : 'east'} and ${fmt(Math.abs(at[1]), 1)} m ${at[1] < 0 ? 'south' : 'north'} of the middle`;
export function obstacleView(o) {
  const T = OBSTACLES[o.kind],
    same = (p) => Object.entries(p).every(([k, v]) => o.params[k] === v);
  return `<h2>${I[o.kind]}<span>${bare(T.title)}</span></h2><p class="dim">${o.source === 'demo' ? 'From the demo course' : o.source === 'generated' ? 'Laid out for a course' : 'Placed by you'}. ${HOW[o.kind]}</p>
    <div class="row"><button id="omove" class="wide">${I.move}<span>Move it</span></button>${square('odup', I.copy, 'Copy')}${square('odel', I.trash, 'Delete (Del)', 'risky')}</div>
    <div class="row chips">${Object.entries(T.presets)
      .map(([n, p]) => `<button data-pre="${esc(n)}" class="${same(p) ? 'on' : ''}">${esc(n)}</button>`)
      .join('')}</div>
    <div id="octls">${Object.entries(T.params)
      .map(([k, s]) => slider(k, s, o.params[k]))
      .join('')}</div>
    <p class="dim small">A piece to play on, not a scan of a real one, and not scored for the trees. It stands ${spot(o.at)}; in the design file it is ${esc(o.id)}.</p>`;
}
export function courseView(c) {
  const row = (k, icon, label, at) =>
      `<tr><td class="i">${icon}</td><td>${label}${at ? `<br><span class="dim small">${spot(at)}</span>` : ''}</td><td class="act">${at ? `<button class="square quiet" data-cdel="${k}" title="Remove" aria-label="Remove ${label}">${I.trash}</button>` : `<button data-carm="${k}">Place</button>`}</td></tr>`,
    best = c.best || [];
  return `<h2>${I.course}<span>Course</span></h2><p class="dim">From the start through the gates in order to the finish. The clock starts when you move.</p>
    <table class="list"><tbody>${row('start', I.start, 'Start', c.start?.at)}${(c.checkpoints || []).map((p, i) => row('cp:' + i, I.cp, `Gate ${i + 1}`, p.at)).join('')}${row('finish', I.finish, 'Finish', c.finish?.at)}</tbody></table>
    <div class="row"><button data-carm="cp">${I.plus}<span>Gate</span></button><button id="cmake">${I.autoCourse}<span>Make one for me</span></button><button id="cclear" class="risky">Clear</button></div>
    <p class="dim">${best.length ? `Best times: ${best.map((r) => r.time.toFixed(1) + ' s').join(', ')}. Moving a gate clears them.` : 'No finished runs yet.'}</p>`;
}

// the line of park.json about the place, without coordinates and notes
const whereIs = (t) =>
  (t || '')
    .split(/\. (?=[A-Z])/)[0]
    .replace(/ \([^)]*\)/g, '')
    .replace(/\s—\s/g, ', ')
    .replace(/\.$/, '');
// ---------------------------------------------------------------- tab Tree: the place, or the chosen tree
export function placeView(scanned) {
  const pairs = ctx.site.hammocks;
  return `<h2>${esc(ctx.site.title)}</h2><p class="dim">${esc(whereIs(ctx.site.park.where))}</p>
    <div class="starts"><button id="qsDemo">${I.run}<span>Run the demo course</span></button><button id="qsDesign">${I.sparkle}<span>Design something for me</span></button><button id="qsEco">${I.folder}<span>Open a design by Eco</span></button><button id="qsHelp">${I.help}<span>How to look around</span></button>${globalThis.treehouse ? `<button id="thLaunch">${I.platform}<span>Build a treehouse</span></button>` : ''}</div>
    <h3>Trees to build on <small>best for a swing first</small></h3>
    <table class="list"><thead><tr><th></th><th class="n">Height, m</th><th class="n">Crown, m</th><th class="n">Limbs seen</th></tr></thead><tbody>${scanned.map((r) => `<tr data-id="${r.id}"><td class="k">${r.rank}</td><td class="n">${fmt(r.H, 0)}</td><td class="n">${fmt(r.cw, 0)}</td><td class="n">${(r.tf.limbs || []).length}</td></tr>`).join('')}</tbody></table>
    <h3>Pairs for a hammock <small>${pairs.length} found</small></h3>
    ${
      pairs.length
        ? `<table class="list"><thead><tr><th></th><th class="n">Apart, m</th><th class="n">Slope, °</th><th class="n">Trunks, cm</th></tr></thead><tbody>${pairs
            .slice(0, 12)
            .map(
              (h, k) =>
                `<tr data-h="${k}"><td class="k">H${h.rank}</td><td class="n">${fmt(h.span_m)}</td><td class="n">${fmt(h.slope_deg, 0)}</td><td class="n">${h.trunks.map((t) => fmt(t.dbh_cm, 0)).join(' and ')}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<p class="dim">No two trunks here stand right for one.</p>'
    }`;
}
export function treeView(rec, second) {
  const t = rec.tf,
    scan = rec.kind === 'scan',
    A = modelOf(rec),
    dbh = dbhOf(rec),
    w = woodFor(rec),
    limbs = t.limbs || [],
    cm = fmt(dbh.cm, 0);
  const apart = second && Math.hypot(second.lx - rec.lx, second.ly - rec.ly),
    here = ctx.design.components.filter((c) => c.trees.includes(rec.id));
  let h = `<h2>${I.tree}<span>${cap(treeWords(rec))}${second ? ` and ${treeWords(second)}` : ''}</span></h2>
    <p class="dim">${second ? `${fmt(apart)} m apart` : scan ? `Rope-swing score ${fmt(t.score_v2, 0)}, number ${rec.rank} on this site` : `One of hammock pair H${rec.hamRank}`}</p>
    ${facts(3, scan && ['Height', unit(fmt(rec.H), ' m')], scan && ['Crown', unit(fmt(rec.cw), ' m wide')], [dbh.measured ? 'Trunk, measured' : 'Trunk, a guess', unit(cm, ' cm')], rec.slope != null && ['Ground', unit(fmt(rec.slope, 0), '° slope')], scan && ['Limbs seen', limbs.length], ['Root zone', unit(fmt((dbh.cm / 2.54) * TH.FT * TH.WOOD[w.wood].crzMult, 1), ' m round')])}
    ${scan ? '' : `<div class="note">${I.info}<span>Only the trunk was found here. Use it for things that hang from straps: a hammock, a net, a line.</span></div>`}
    <div class="row"><button class="wide" id="dfm">${I.sparkle}<span>Design it for me</span></button>${second ? `<button id="clr2">${I.close}<span>Only the first</span></button>` : `<button id="pick2">${I.plus}<span>Second tree</span></button>`}</div>
    <p class="dim small">Or pick a piece from the row at the bottom: it goes on ${second ? 'these two trees' : 'this tree'}.</p>`;
  if (here.length) h += `<h3>On this tree</h3><table class="list"><tbody>${here.map(itemRow).join('')}</tbody></table>`;
  const S = ctx.suggest;
  if (S && S.idA === rec.id)
    h += `<h3>What fits <small>${S.idB ? esc(`with ${S.partnerNote}`) : 'no second tree within 20 m'}</small></h3>${S.fit.map((o, k) => `<div class="fit"><span class="badge" style="background:${tone(o.nd)}">${Math.round(o.nd * 100)}</span><b>${esc(o.name)}</b><button data-sug="${k}">Place</button><span class="sub">${esc(o.sub.replace(/ · /g, ', '))}. ${setupTxt(o.setupMin)}, $${o.cost[0]}–${o.cost[1]}${o.over ? '. <span class="bad">Over the limit</span>' : ''}</span></div>`).join('')}
    ${S.nofit.length ? `<p class="dim small"><b>Does not fit.</b> ${S.nofit.map((o) => `${esc(o.name)}: ${esc(o.why)}`).join('. ')}</p>` : ''}`;
  h += `<h3>The trunk</h3><dl class="keys"><dt>Width</dt><dd>${cm} cm at chest height, <span class="${dbh.measured ? 'good' : 'warn'}">${dbh.measured ? 'measured' : 'guessed'}</span> (${esc(dbh.src)})</dd><dt>Wood</dt><dd>${esc(TH.WOOD[w.wood].name)}${w.fromSpecies ? '' : ', <span class="warn">assumed</span>'}</dd>${rec.species ? `<dt>Species</dt><dd>${esc(rec.species)}</dd>` : ''}${scan ? `<dt>First limbs</dt><dd>about ${fmt(rec.cb)} m up</dd><dt>In the data</dt><dd>crown ${esc(rec.id)}</dd>` : ''}</dl>
    <div class="row"><input type="number" id="dbhIn" class="wide" min="5" max="300" step="1" placeholder="Measured width, cm" aria-label="Measured trunk width in cm" value="${dbh.measured ? dbh.cm : ''}"><button id="dbhSet">Set</button>${dbh.measured ? '<button id="dbhClr">Clear</button>' : ''}</div>`;
  if (scan)
    h += `<h3>Limbs <small>${limbs.length ? 'seen by the laser, thickness estimated' : 'the laser saw none'}</small></h3>${limbs.length ? `<table class="list"><thead><tr><th></th><th class="n">Up, m</th><th class="n">Out, m</th><th class="n">Long, m</th><th class="n">Thick, cm</th><th class="n">Towards</th></tr></thead><tbody>${limbs.map((L, i) => `<tr><td class="k">${i + 1}</td><td class="n">${fmt(L.height_m)}</td><td class="n">${fmt(L.reach_m)}</td><td class="n">${fmt(L.length_m)}</td><td class="n">${fmt(L.thickness_m * 100, 0)}</td><td class="n">${fmt(L.azimuth_deg, 0)}°</td></tr>${L.swing?.ok ? `<tr class="sub"><td></td><td colspan="5">Room for a swing of ${L.swing.theta_deg}° each way on ${fmt(L.swing.rope_m)} m of rope</td></tr>` : ''}`).join('')}</tbody></table>` : ''}<p class="dim small">${limbs.some((L) => L.swing && !L.swing.ok) ? (limbs.some((L) => L.swing?.ok) ? 'The others leave no room for a swing. ' : 'None of them leaves room for a swing. ') : ''}${A.limbs.filter((L) => !L.fromScan).length} more limbs are guesses that fill in the crown.</p>`;
  const near = [...ctx.site.trees.values()]
    .filter((r) => r.id !== rec.id)
    .map((r) => ({ r, d: Math.hypot(r.lx - rec.lx, r.ly - rec.ly) }))
    .filter((x) => x.d <= 25)
    .sort((a, b) => a.d - b.d)
    .slice(0, 8);
  h += `<h3>Trees nearby</h3>${near.length ? `<table class="list"><tbody>${near.map(({ r, d }) => `<tr data-pair="${r.id}"><td>${cap(treeWords(r))}</td><td class="n">${unit(fmt(d), ' m')}</td><td class="n">${unit(fmt(dbhOf(r).cm, 0), ' cm')}</td><td class="act"><button data-pairb="${r.id}">Pair</button></td></tr>`).join('')}</tbody></table>` : '<p class="dim">None within 25 m.</p>'}`;
  if (scan && t.links)
    h += `<h3>See it elsewhere</h3><p class="links"><a target="_blank" rel="noopener" href="${esc(t.links.google_maps)}">Map</a><a target="_blank" rel="noopener" href="${esc(t.links.street_view)}">Street View</a><a target="_blank" rel="noopener" href="../tree-finder/#park=${encodeURIComponent(ctx.site.name)}&tree=${rec.id}">Tree Finder</a><a target="_blank" rel="noopener" href="../swing-lab/?tree=${encodeURIComponent(ctx.site.name + ':' + rec.id)}">Swing Lab</a></p>`;
  return h;
}

// ---------------------------------------------------------------- tab Scene
function itemRow(c) {
  const e = ctx.evals.get(c.id),
    T = TYPES[c.type],
    v = e && !e.error && !e.o.nofit ? e.o.nd : null,
    w = e?.swing?.verdict.worst;
  const sub = [
    cap(c.trees.map(named).join(' and ')),
    e?.o?.over ? '<span class="bad">over the limit</span>' : '',
    w && w !== 'ok'
      ? `<span class="${w === 'bad' ? 'bad' : 'warn'}">${w === 'bad' ? 'unsafe swing' : 'swing with care'}</span>`
      : '',
  ]
    .filter(Boolean)
    .join(', ');
  return `<tr data-c="${c.id}" class="${ctx.sel.comp === c.id ? 'sel' : ''}"><td class="i">${I[c.type]}</td><td>${esc(c.label || T.title)}<br><span class="dim small">${sub}</span></td><td class="act">${v == null ? '<span class="bad small">does not fit</span>' : `<span class="badge" style="background:${w === 'bad' ? 'var(--bad)' : w === 'warn' && v >= 0.75 ? 'var(--mid)' : tone(v)}" title="Tree respect, 0 to 100">${Math.round(v * 100)}</span>`}</td></tr>`;
}
export function sceneView() {
  const cs = ctx.design.components,
    obs = ctx.design.obstacles || [],
    c = ctx.design.course,
    ok = cs.map((x) => ctx.evals.get(x.id)).filter((e) => e && !e.error && !e.o.nofit);
  const bolts = ok.reduce((s, e) => s + (e.o.tabs || 0), 0),
    packs = ok.filter((e) => e.o.temporary).length,
    low = ok.length ? Math.round(Math.min(...ok.map((e) => e.o.nd)) * 100) : 'none';
  return `<h2>${esc(ctx.design.name)}</h2><p class="dim">On ${esc(ctx.site.title)}</p>
    ${
      cs.length
        ? `${facts(4, ['Items', cs.length], ['Lowest score', low], ['Bolts', bolts || 'none'], ['Pack out', unit(packs, ` of ${cs.length}`)])}
      <table class="list"><tbody>${cs.map(itemRow).join('')}</tbody></table><div class="row"><button id="clearAll" class="risky">Remove all items</button></div>`
        : empty(
            I.platform,
            'Nothing is built here yet.',
            'Pick a piece from the row at the bottom and click a tree, or press Design it.',
          )
    }
    <h3>Obstacles <small>to run over, not scored</small></h3>
    ${obs.length ? `<table class="list"><tbody>${obs.map((o) => `<tr data-o="${esc(o.id)}" class="${ctx.sel.obs === o.id ? 'sel' : ''}"><td class="i">${I[o.kind]}</td><td>${bare(OBSTACLES[o.kind].title)}</td><td class="n">${o.kind === 'log' || o.kind === 'branch' ? unit(fmt(o.params.length, 1), ' m long') : unit(fmt(o.params.h, 1), ' m high')}</td></tr>`).join('')}</tbody></table>` : '<p class="dim">None yet. Pick a log, a boulder, a stump or a branch and click the ground.</p>'}
    <h3>Course</h3><div class="row"><button id="openCourse" class="wide">${I.course}<span>${c?.start && c?.finish ? `Start, ${plural((c.checkpoints || []).length, 'gate')}, finish` : 'Set out a course'}</span></button></div>`;
}

// ---------------------------------------------------------------- tab Designs
const day = (s) => {
  const d = new Date(s);
  return s && !Number.isNaN(+d)
    ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
};
export function designsView(saved, wish, format) {
  return `<h2>Designs</h2>
    <div class="row"><input type="text" id="dname" class="wide" aria-label="Name of this design" value="${esc(ctx.design.name)}"><button id="dsave" class="go">Save</button></div>
    <p class="dim small">What you are working on is kept on this device by itself. Save keeps a copy under this name; Export gives you a file.</p>
    <div class="row"><button id="dnew">${I.plus}<span>New</span></button><button id="dexp">${I.export}<span>Export</span></button><button id="dimp">${I.import}<span>Import</span></button></div>
    <div${PUBLIC ? ' hidden' : ''}><h3>Designed by Eco</h3><div id="ecoList"><p class="dim">Looking…</p></div></div>
    <h3>Saved on this device</h3>${saved.length ? `<table class="list"><tbody>${saved.map(([k, d]) => `<tr><td>${esc(d.name)}<br><span class="dim small">${plural(d.components.length, 'item')}, ${esc(day(d.updated))}</span></td><td class="act"><button data-load="${esc(k)}">Open</button><button class="square quiet" data-delk="${esc(k)}" title="Delete" aria-label="Delete ${esc(d.name)}">${I.trash}</button></td></tr>`).join('')}</tbody></table>` : empty(I.folder, 'Nothing saved for this place.', 'Give the design a name above and press Save.')}
    <div${PUBLIC ? ' hidden' : ''}><h3>Ask Eco for a design</h3>
    <textarea id="wish" aria-label="What you want here" placeholder="What you want here, in your words. For example: a sleeping platform and a net between these two oaks, gentle on the trees.">${esc(wish)}</textarea>
    <p class="dim small">${ctx.sel.trees.length ? `About ${ctx.sel.trees.map(named).join(' and ')}.` : 'Click one or two trees first if it is about them.'} The copied text holds this place, your design and your wish. Paste it to Eco; the result appears in the list above.</p>
    <div class="row"><button id="bbrief">${I.note}<span>Copy the request</span></button></div></div>
    <h3>The design as text <small>${format}</small></h3><textarea id="djson" class="code" readonly>${esc(JSON.stringify(ctx.design, null, 1))}</textarea><div class="row"><button id="dcopy">${I.copy}<span>Copy</span></button></div>`;
}
export function ecoListView(list, dir) {
  if (!list.length) return '<p class="dim">None yet.</p>';
  return `<table class="list"><tbody>${list.map((d, k) => `<tr><td class="pic">${d.thumb ? `<img src="${esc(dir + d.thumb)}" alt="">` : ''}</td><td>${esc(d.name)}<br><span class="dim small">${esc(((ctx.site.list || []).find((p) => p.name === d.site) || {}).title || d.site)}, ${plural(d.items, 'item')}${d.minRespect != null ? `, score ${d.minRespect} to ${d.maxRespect}` : ''}</span></td><td class="act"><button data-eco="${k}">Open</button></td></tr>${d.brief ? `<tr class="sub"><td colspan="3">${esc(d.brief.length > 150 ? d.brief.slice(0, 150).replace(/\s\S*$/, '') + '…' : d.brief)}</td></tr>` : ''}`).join('')}</tbody></table>`;
}

// ---------------------------------------------------------------- tab About, and the card of the ? button
const LOOK_KEYS = [
  ['Drag', 'Move over the ground'],
  ['Right-drag', 'Turn and tilt (also Shift and drag)'],
  ['Wheel', 'Nearer and further'],
  ['Double-click', 'Fly there; with Alt, away'],
  ['W A S D', 'Glide; with Shift, faster'],
  ['Q, E', 'Turn left, right'],
  ['T, G', 'Tilt up, down'],
  ['N', 'North up'],
  ['Space', 'From above, and back'],
  ['H', 'The whole site'],
];
const LOOK_TOUCH = [
  ['One finger', 'Move over the ground'],
  ['Two fingers', 'Pinch for nearer and further, twist to turn, drag up or down to tilt'],
  ['Double tap', 'Fly there'],
];
export const keyList = (rows) => `<dl class="keys">${rows.map(([k, t]) => `<dt>${k}</dt><dd>${t}</dd>`).join('')}</dl>`;
const touching = () => document.documentElement.classList.contains('touch');
export const lookAround = () => keyList(touching() ? LOOK_TOUCH : LOOK_KEYS);
export function aboutView() {
  const keys = touching()
    ? []
    : [
        ['R', 'Turns an obstacle before you place it'],
        ['Del', 'Deletes what is selected'],
        ['Ctrl Z, Ctrl Y', 'Undo, redo'],
        ['Esc', 'Stops placing'],
      ];
  return `<h2>Nature Studio</h2><p>A real forest, measured from the air, to design in and to move through.</p>
    ${note("<b>Not an engineer's approval.</b> Trunks are guessed from the crown until you measure one, the wood strengths are unchecked, and most limbs are guesses of the model. Rot and hidden faults, the real dangers, cannot be seen from here. Where to build stays your call.", true)}
    <h3>Looking around</h3>${lookAround()}
    <h3>Building</h3>${keyList([['Place', 'Pick a piece in the row at the bottom, then a tree. Floors, nets and lines need two.'], ['Stand on it', 'Puts you on what you built, in Play.'], ...keys])}
    <h3>How it is scored <small>kept with the design</small></h3>
    <label class="ctl"><span>Wood</span><select id="swood">${Object.entries(TH.WOOD)
      .map(
        ([k, w]) =>
          `<option value="${k}" ${TH.settings.wood === k ? 'selected' : ''}>${esc(w.name)}, ${w.mor} MPa</option>`,
      )
      .join('')}</select></label>
    <label class="ctl"><span>Safety factor</span><input type="range" id="ssf" min="2" max="8" step="0.5" value="${TH.settings.sf}"><span id="ssfv">${TH.settings.sf}</span></label>
    <p class="dim small">This wood counts where the species is not known.</p><div id="flagRows"></div>
    <h3>Where it comes from</h3><p class="dim small">Ground and trees: ${esc(ctx.site.park.source)}, made ${esc(ctx.site.park.generated)}. Trees and limbs from Tree Finder, the score from Treehouse Lab, the swing from Swing Lab. ${PUBLIC ? 'Aerial photo: USDA NAIP, public domain.</p><p><a href="./credits.txt" target="_blank" rel="noopener">Everybody whose work is in here, and the licences</a></p>' : 'Aerial photo © Esri, Maxar, Earthstar Geographics.</p>'}`;
}
