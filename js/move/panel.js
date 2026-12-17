// The 🏃 Move tab of the side panel: the course, the help table, gravity, the saved runs, and what this mode is not.
import { TYPES } from '../scene-format.js';
import { MOVE_NAMES } from '../parkour.js';
import { G0, GRAVITY_PRESETS } from './common.js';

// m = the Mover, body = the panel's element
export function renderPanel(m, body) {
  const MOVE = m.T.move,
    esc = m.api.esc,
    d = m.api.design(),
    runs = d.runs || [],
    gf = m.gf,
    b = m.body;
  const comps = new Map(d.components.map((c) => [c.id, c]));
  const cname = (id) => {
    const c = comps.get(id);
    return c
      ? `${TYPES[c.type].icon} ${esc(c.label || TYPES[c.type].title)}`
      : `<span class="dim">${esc(id)} (deleted)</span>`;
  };
  const jumpH = (v) => (v * v) / (2 * G0 * gf);
  const course = d.course,
    best = course?.best || [],
    hasCourse = !!m.coursePts(),
    L = m.lastResult;
  body.innerHTML = `<h2>🏃 Move</h2>
    <p class="dim">${b ? 'The body is in the scene.' : '<b>Click the ground or press WASD</b> to drop the body.'} Stick or WASD/arrows to walk (Shift to run) · ↑ Jump (Space) · ✋ Grab/Climb (E) · ▼ Crouch/Roll (C) · ⟳ Pump (Space/Q on rope) · V: first person · F: swing (Spider and gibbon).</p>
    <h3>🏁 Parkour course ${course?.source ? `<span class="dim">(${course.source === 'demo' ? 'the demo course' : course.source === 'generated' ? 'made for you' : 'yours'})</span>` : ''}</h3>
    <div class="row">${hasCourse ? `<button id="pkRun" class="pri">${m.run ? '↺ Restart' : '▶ Run the course'}</button>` : ''}<button id="pkDemo">${course?.source === 'demo' ? '🌲 Demo course' : '🌲 Load the demo course'}</button><button id="pkMake">🎲 Make me a course</button></div>
    ${m.run ? `<p>⏱ <b>${m.run.t.toFixed(1)} s</b> · gate ${Math.min(m.run.next + 1, m.run.gates.length)} of ${m.run.gates.length} · flow ${m.flow.score}</p>` : ''}
    ${L && !m.run?.started ? `<p>Last run: <b>${L.time.toFixed(1)} s</b> · flow ${L.flow.score} · best chain ×${L.flow.maxChain}${L.rank === 0 ? ' · 🏆 new best' : ''}</p>` : ''}
    ${
      best.length
        ? `<div class="dim">Best runs (the fastest races you as a 👻 ghost):</div>${best
            .map(
              (r, i) =>
                `<div class="row"><b>${i + 1}.</b> ${r.time.toFixed(1)} s <span class="dim">flow ${r.flow?.score ?? '–'} · ${
                  Object.entries(r.flow?.moves || {})
                    .map(([k, v]) => `${v} ${esc(MOVE_NAMES[k] || k).toLowerCase()}`)
                    .join(', ') || 'no moves'
                }</span> <button data-bestg="${i}">👻</button></div>`,
            )
            .join('')}<div class="row"><button id="pkClrBest">Clear best runs</button></div>`
        : hasCourse
          ? '<p class="dim">No finished run yet: the first one becomes the ghost to race.</p>'
          : '<p class="dim">No course on this design yet. 🌲 lays a ready-made one on clear ground on this site (log, stumps, a big boulder, a low branch, a long log); 🎲 threads one through the obstacles and items you placed. In ✏ Design, 🟢 Start, ⭕ Checkpoint and 🏁 Finish place your own.</p>'
    }
    <table class="list" style="font-size:.85em;margin:.3rem 0"><tbody>
      <tr><td>Run</td><td>push the stick all the way (or Shift)</td></tr>
      <tr><td>Vault</td><td>run at a log, stump or small rock: automatic (or ↑ near it)</td></tr>
      <tr><td>Precision</td><td>↑ from a step or two away onto a stump, rock top, log or line; the ring shows where you will land, green = on something</td></tr>
      <tr><td>Mantle</td><td>↑ or ✋ at a ledge up to 2 m (rock, platform, deck); in the air you catch ledges by yourself</td></tr>
      <tr><td>Roll</td><td>tap ▼ just before landing from more than ~1.5 m; miss it and you lose your speed</td></tr>
      <tr><td>Crawl / slide</td><td>hold ▼ (C); running into a low branch ducks you under it</td></tr>
      <tr><td>Balance</td><td>walk onto a log or a placed line; push sideways to step off</td></tr>
      <tr><td>Kick-off</td><td>↑ in the air next to a trunk or a rock</td></tr>
      <tr><td>Dive kong</td><td>↑ at a sprint well before a box or wall chest high: a long dive, hands down late</td></tr>
      <tr><td>Spin vaults</td><td>✋ as you run at something low: a palm spin over a log, a reverse vault over a rock or stump, a wall spin over a thin wall</td></tr>
      <tr><td>Underbar</td><td>✋ as you run at a low bar or branch: feet first through under it</td></tr>
      <tr><td>Tic-tac</td><td>run at a tall wall on a slant and ↑: a foot off it, on and away</td></tr>
      <tr><td>Wall run</td><td>sprint nearly along a long wall and ↑ close to it: two or three steps on its face, then on</td></tr>
      <tr><td>Wall run up</td><td>↑ running straight at a wall up to ~2.9 m: up its face and over the top</td></tr>
      <tr><td>Cat leap</td><td>jump at a wall whose top you can reach: the hands catch it; ↑ or the stick up climbs, ▼ lets go</td></tr>
      <tr><td>Wall flip</td><td>in the air, facing a wall too tall to run up: ↑ again, and over backward</td></tr>
      <tr><td>Flips</td><td>right after leaving an edge at a run: 2 a gainer, 1 a webster, 5 a side flip (the bar of tricks in the air)</td></tr>
      <tr><td>Climb / swing</td><td>✋ next to a trunk / under a rope; ↑ or ✋ to let go</td></tr>
      <tr><td>Flow</td><td>each move scores × your chain (up to ×3); standing still ~1 s or a hard landing breaks it; a chain also lifts your top speed</td></tr>
    </tbody></table>
    <p class="warn">These moves are <b>game animation, not physics</b>: hand-made poses and forgiving timing so it plays well. They say nothing about what a real body could do there.</p>
    <div class="row"><button id="mvDrop">📍 Drop the body</button><button id="mvCam" class="${m.cam === 'first' ? 'on' : ''}">${m.cam === 'first' ? '👁 First person (on)' : '👁 First person'}</button><button id="mvFollow" class="${m.cam === 'follow' ? 'on' : ''}">🎥 Follow</button><button id="mvAuto" class="${m.autoCam ? 'on' : ''}" title="the follow camera swings in behind you while you run forward">🎬 Helper camera</button></div>
    <h3>Gravity <span class="dim">${gf.toFixed(2)} g · a standing jump rises ${jumpH(MOVE.jumpV).toFixed(2)} m, a running one ${jumpH(MOVE.jumpRunV).toFixed(2)} m</span></h3>
    <div class="ctl"><span>Gravity</span><input type="range" id="mvG" min="0.1" max="3" step="0.01" value="${gf}"><span id="mvGv">${gf.toFixed(2)} g</span></div>
    <div class="row">${GRAVITY_PRESETS.map(([n, v]) => `<button data-g="${v}" class="${Math.abs(gf - v) < 0.005 ? 'on' : ''}">${n} ${v}</button>`).join('')}</div>
    <p class="dim">Gravity changes jumps, falls, how fast you climb, grip on the ground, and the rope swing (Swing Lab's physics runs at this gravity). Saved with the design.</p>
    <h3>Runs <span class="dim">(saved in the design's JSON; judge a design by how it moves)</span></h3>
    <div class="row">${m.rec ? '<button id="mvStop" class="pri">⏹ Stop and keep</button>' : `<button id="mvRec" ${b ? '' : 'disabled'}>⏺ Record a run</button>`}${m.replay ? '<button id="mvStopG">⏹ Stop the ghost</button>' : ''}</div>
    ${
      runs.length
        ? runs
            .slice()
            .reverse()
            .map((r) => {
              const s = r.stats || {};
              return `<div class="card ${m.replay?.run.id === r.id ? 'top' : ''}"><b>${esc(r.name)}</b> <span class="dim">${(r.duration || 0).toFixed(1)} s · gravity ${(+r.gravity || 1).toFixed(2)} g · ${esc((r.created || '').slice(0, 16).replace('T', ' '))}</span>
        <div class="dim">${(s.distance || 0).toFixed(0)} m covered · ${(s.ascent || 0).toFixed(1)} m climbed up · highest ${(s.maxAboveGround || 0).toFixed(1)} m above the ground · ${s.jumps || 0} jump${s.jumps === 1 ? '' : 's'} · ${s.climbs || 0} climb${s.climbs === 1 ? '' : 's'} · ${s.swings || 0} swing${s.swings === 1 ? '' : 's'} · longest air ${(s.maxAir || 0).toFixed(1)} s · hardest landing ≈ ${(s.hardestLanding || 0).toFixed(1)} m drop (Earth-equivalent)</div>
        ${(r.used || []).length ? `<div class="dim">Used: ${r.used.map(cname).join(' · ')}</div>` : '<div class="dim">Used no placed item.</div>'}
        <div class="row"><button data-play="${esc(r.id)}">▶ Replay ghost</button><button data-ren="${esc(r.id)}">✎</button><button data-delr="${esc(r.id)}" style="color:var(--bad)">🗑</button></div></div>`;
            })
            .join('')
        : '<p class="dim">No runs yet. Drop the body, tap ⏺, move through the design, tap ⏹.</p>'
    }
    <h3>What this is (and is not)</h3>
    <p class="warn">⚠ A simple animated, lightly simulated figure: a point that walks, jumps and climbs by rules, with a posed stick body. The parkour moves are hand-authored game animation. Only the rope swing is a real (flat, 2-D) simulation, Swing Lab's; 🔁 Pump adds a small leg-drive push near the bottom of each pass on top of Swing Lab's pump pose (a game assist so a swing can be built by hand). No balance, no muscles, no injury or load realism; landing “drops” are just the fall speed expressed as a wall height. Walls, rails and roofs do not block you; you climb up through a platform as through a hatch; hammocks and portaledges are not walkable yet.</p>
    <p class="dim">Next (not built): a trained-controller humanoid (the movement desk's rented-GPU plan) that reads this scene JSON. Dance is a separate track: physically simulated and learned, not preprogrammed.</p>`;
  const q = (s) => body.querySelector(s);
  q('#mvDrop').onclick = () => {
    m.placing = true;
    m.say('📍 Tap the ground or an item');
  };
  if (q('#pkRun')) q('#pkRun').onclick = () => m.startCourse();
  q('#pkDemo').onclick = () => m.api.demo?.();
  q('#pkMake').onclick = () => m.api.makeCourse?.();
  for (const x of body.querySelectorAll('[data-bestg]'))
    x.onclick = () => {
      const r = best[+x.dataset.bestg];
      if (!r) return;
      m.recorder.showGhost(r);
      m.api.onPanel();
    };
  if (q('#pkClrBest'))
    q('#pkClrBest').onclick = () => {
      if (!confirm('Forget the best runs on this course?')) return;
      course.best = [];
      m.api.commit();
      m.api.onPanel();
    };
  q('#mvCam').onclick = () => m.setCam(m.cam === 'first' ? 'follow' : 'first');
  q('#mvFollow').onclick = () => m.setCam('follow');
  q('#mvAuto').onclick = () => {
    m.autoCam = !m.autoCam;
    m.api.onPanel();
  };
  q('#mvG').oninput = () => {
    q('#mvGv').textContent = (+q('#mvG').value).toFixed(2) + ' g';
  };
  q('#mvG').onchange = () => {
    m.setGravity(+q('#mvG').value);
    m.api.onPanel();
  };
  for (const x of body.querySelectorAll('[data-g]'))
    x.onclick = () => {
      m.setGravity(+x.dataset.g);
      m.api.onPanel();
    };
  if (q('#mvRec')) q('#mvRec').onclick = () => m.startRecord();
  if (q('#mvStop')) q('#mvStop').onclick = () => m.stopRecord();
  if (q('#mvStopG'))
    q('#mvStopG').onclick = () => {
      m.stopReplay();
      m.api.onPanel();
    };
  for (const x of body.querySelectorAll('[data-play]')) x.onclick = () => m.playRun(x.dataset.play);
  for (const x of body.querySelectorAll('[data-ren]'))
    x.onclick = () => {
      const r = runs.find((y) => y.id === x.dataset.ren);
      const n = r && prompt('Name this run', r.name);
      if (n) {
        r.name = n.slice(0, 60);
        m.api.commit();
        m.api.onPanel();
      }
    };
  for (const x of body.querySelectorAll('[data-delr]'))
    x.onclick = () => {
      d.runs = runs.filter((y) => y.id !== x.dataset.delr);
      if (m.replay?.run.id === x.dataset.delr) m.stopReplay();
      m.api.commit();
      m.api.onPanel();
    };
}
