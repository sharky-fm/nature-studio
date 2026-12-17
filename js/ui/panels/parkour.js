// Tab Item when an obstacle or the course is selected.
import { OBSTACLES, normalizeObstacleParams } from '../../scene-format.js';
import { esc, fmt } from '../../util.js';
import { fmtParam } from './item.js';
import { rebuildObstacles, placeObstacle, aimStart, rebuildCourse, makeCourseNow } from '../../design/parkour-edit.js';
import { drawSelection } from '../../design/selection.js';
import { commit } from '../../design/edits.js';
import { renderPanel } from './index.js';
import { $, showHint, toast } from '../dom.js';
import { disarm, arm } from '../palette.js';
import { ctx } from '../../ctx.js';
import * as THREE from 'three';
import { CLASSIC, NEW } from '../flags.js';

export function renderObsTab(body, o) {
  const T = OBSTACLES[o.kind];
  body.innerHTML = !CLASSIC.value
    ? NEW.obstacleView(o)
    : `<h2>${T.icon} ${esc(T.title)}</h2>
    <div class="dim">${esc(o.id)} · ${o.source === 'demo' ? 'from the demo course' : o.source === 'generated' ? 'laid out by 🎲' : 'placed by you'} · at ${o.at.map((v) => fmt(v, 1)).join(', ')} m (site frame)</div>
    <div class="row">${Object.entries(T.presets)
      .map(([n, pp]) => `<button data-pre="${esc(n)}">${esc(n)}</button>`)
      .join('')}</div>
    <div id="octls">${Object.entries(T.params)
      .map(
        ([k, sp]) =>
          `<div class="ctl"><span>${esc(sp.label)}</span><input type="range" data-k="${k}" min="${sp.min}" max="${sp.max}" step="${sp.step}" value="${o.params[k]}"><span data-v="${k}">${fmtParam(sp, o.params[k])}</span></div>`,
      )
      .join('')}</div>
    <div class="row"><button id="omove">↪ Move (tap the ground)</button><button id="odup">⧉ Copy</button><button id="odel" style="color:var(--bad)">🗑 Delete</button></div>
    <p class="dim">${o.kind === 'branch' ? 'Crawl or slide under it in 🏃 Move (it is too high to vault, too low to walk under). ✋ Grab as you run at it: an underbar.' : o.kind === 'block' ? 'Low: vault it (✋ Grab as you run at it: a spin vault). Tall: jump past it at an angle for a tic-tac, run straight at it to run up the wall, jump at it to catch the top (cat leap), ⤒ Jump again as your feet touch it for a wall flip.' : o.kind === 'boulder' ? 'Up to 1.25 m you can vault it; taller, jump at it and you pull up (mantle). Drop off a big one and roll.' : o.kind === 'log' ? 'Run across it to vault; walk or jump onto it along its length to balance.' : 'Vault it, or jump onto it from a step or two away (precision).'} Game obstacle: not a scan of a real ${esc(T.short.toLowerCase())}.</p>`;
  const live = () => {
    o.params = normalizeObstacleParams(o.kind, o.params);
    rebuildObstacles();
    drawSelection();
  };
  for (const inp of body.querySelectorAll('#octls [data-k]')) {
    const k = inp.dataset.k;
    inp.oninput = () => {
      o.params[k] = +inp.value;
      const e = body.querySelector(`[data-v="${k}"]`);
      if (CLASSIC.value) e.textContent = fmtParam(T.params[k], +inp.value);
      else e.innerHTML = NEW.paramHtml(T.params[k], +inp.value);
      live();
    };
    inp.onchange = () => {
      live();
      commit();
    };
  }
  for (const b of body.querySelectorAll('[data-pre]'))
    b.onclick = () => {
      Object.assign(o.params, T.presets[b.dataset.pre]);
      live();
      commit();
      renderPanel();
    };
  $('omove').onclick = () => {
    disarm();
    ctx.obsMove = o.id;
    showHint(`↪ Tap the ground where the ${T.short.toLowerCase()} should go · Esc cancels`);
  };
  $('odup').onclick = () => {
    const q = placeObstacle(o.kind, new THREE.Vector3(o.at[0] + 2, 0, -o.at[1]), {
      params: { ...o.params },
      quiet: true,
    });
    toast('Copied 2 m east');
    return q;
  };
  $('odel').onclick = () => {
    ctx.design.obstacles = ctx.design.obstacles.filter((x) => x.id !== o.id);
    ctx.sel.obs = null;
    rebuildObstacles();
    commit();
    ctx.tab = 'scene';
    drawSelection();
    renderPanel();
    toast('Deleted (↶ Undo brings it back)');
  };
}
export function renderCourseTab(body) {
  const c = ctx.design.course || { checkpoints: [] };
  const row = (k, label, at) =>
    `<tr><td>${label}</td><td class="dim">${at ? at.map((v) => fmt(v, 1)).join(', ') + ' m' : 'not placed'}</td><td>${at ? `<button data-cdel="${k}">🗑</button>` : `<button data-carm="${k === 'start' ? 'start' : k === 'finish' ? 'finish' : 'cp'}">place</button>`}</td></tr>`;
  body.innerHTML = !CLASSIC.value
    ? NEW.courseView(c)
    : `<h2>🏁 Course</h2>
    <div class="dim">${c.source === 'demo' ? 'The demo course.' : c.source === 'generated' ? 'Made by 🎲 Make me a course.' : 'Placed by you.'} Runs go start → checkpoints in order → finish; the clock starts when you move.</div>
    <table class="list"><tbody>${row('start', '🟢 Start', c.start?.at)}${(c.checkpoints || []).map((cp, i) => row('cp:' + i, `⭕ Checkpoint ${i + 1}`, cp.at)).join('')}${row('finish', '🏁 Finish', c.finish?.at)}</tbody></table>
    <div class="row"><button data-carm="cp">＋ ⭕ Checkpoint</button><button id="cmake">🎲 Make me a course</button><button id="cclear" style="color:var(--bad)">Clear the course</button></div>
    <p class="dim">${(c.best || []).length ? `Best: ${c.best.map((r) => r.time.toFixed(1) + ' s').join(' · ')}. Moving a gate clears the best times.` : 'No finished runs yet.'}</p>`;
  for (const b of body.querySelectorAll('[data-carm]')) b.onclick = () => arm('course:' + b.dataset.carm);
  for (const b of body.querySelectorAll('[data-cdel]'))
    b.onclick = () => {
      const k = b.dataset.cdel;
      if (k === 'start') c.start = null;
      else if (k === 'finish') c.finish = null;
      else c.checkpoints.splice(+k.split(':')[1], 1);
      c.best = [];
      aimStart();
      rebuildCourse();
      commit();
      renderPanel();
    };
  $('cmake').onclick = () => makeCourseNow();
  $('cclear').onclick = () => {
    delete ctx.design.course;
    ctx.sel.course = null;
    rebuildCourse();
    commit();
    renderPanel();
  };
}
