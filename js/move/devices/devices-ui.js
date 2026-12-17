// The look of the controllers: the "Controllers" part of the pause sheet (js/ui/options.js), the learn screen, the help card.
// Loaded when the pause sheet opens, or when View + Menu asks for the card. What the devices do: js/move/devices/devices-page.js.
//   fillControllers(section, DEVICES)    the rows in the sheet
//   showHelp(DEVICES)                    the card: the Xbox layout, a joystick, the pads
import { XBOX, STD_NAME, ACTIONS, MIKRO_FOOT, isMikro } from './map.js';

const css = () => {
  if (document.getElementById('devicesCss')) return;
  document.head.append(
    Object.assign(document.createElement('link'), {
      id: 'devicesCss',
      rel: 'stylesheet',
      href: new URL('../../../css/devices.css', import.meta.url).href,
    }),
  );
};
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const kindWords = (d) =>
  d.kind === 'midi'
    ? isMikro(d.name)
      ? 'MIDI: Maschine pads'
      : 'MIDI'
    : d.std
      ? 'Xbox layout'
      : 'Joystick: learn it once';
const ctlWords = (c) => {
  let x;
  if ((x = /^b(\d+)$/.exec(c))) return `Button ${+x[1] + 1}`;
  if ((x = /^a(\d+)([+-]?)$/.exec(c))) return `Axis ${+x[1] + 1}${x[2]}`;
  if ((x = /^h(\d+):(\w+)$/.exec(c))) return `Hat ${x[2]}`;
  if ((x = /^n(\d+)$/.exec(c))) return `Note ${x[1]}`;
  if ((x = /^c(\d+)$/.exec(c))) return `Knob CC ${x[1]}`;
  return { pb: 'Pitch bend', cp: 'Pressure' }[c] || c;
};
const PLACES = [
  ['', 'Everywhere'],
  ['foot', 'Walking, air, water'],
  ['break', 'Breakdance'],
];

// ---------------------------------------------------------------- the rows in the pause sheet
export function fillControllers(el, D) {
  css();
  const list = D.list(),
    midiOk = !!navigator.requestMIDIAccess && window.isSecureContext;
  el.hidden = false;
  el.innerHTML = `<h3>Controllers</h3>
    ${
      list.length
        ? `<div class="devs">${list
            .map(
              (d) =>
                `<div class="dev"><span>${esc(d.name)}<small>${kindWords(d)}</small></span><button data-dlearn="${esc(d.key)}">Learn</button><button data-dreset="${esc(d.key)}">Reset</button></div>`,
            )
            .join('')}</div>`
        : '<p class="dim">Nothing is plugged in. A controller is found when you press one of its buttons.</p>'
    }
    <label class="ctl"><span>MIDI pads and knobs (Maschine)</span><input type="checkbox" id="oMidi" ${D.midiOn() ? 'checked' : ''} ${midiOk ? '' : 'disabled'}></label>
    <p class="dim">${midiOk ? (D.midiOn() ? 'On. In breakdance mode the pads are moves: toprock, footwork, power and freezes, bottom row up.' : 'The browser asks once.') : 'Needs Chrome, Edge or Brave and an https address (or this computer).'}</p>
    <label class="ctl"><span>Pads land on the beat</span><input type="checkbox" id="oQuant" ${D.play.quantize ? 'checked' : ''}></label>
    <label class="ctl"><span>Light the pads</span><input type="checkbox" id="oLights" ${D.play.lights ? 'checked' : ''}></label>
    <div class="acts"><button id="oHelpCard">Controller help</button><button id="oSaveMaps">Save the maps</button><button id="oReadMaps">Read maps</button></div>`;
  const on = (sel, fn) => el.querySelectorAll(sel).forEach((b) => (b.onclick = () => fn(b)));
  el.querySelector('#oMidi').onchange = async (e) => {
    if (e.target.checked && !(await D.startMidi())) e.target.checked = false;
    fillControllers(el, D);
  };
  el.querySelector('#oQuant').onchange = (e) => {
    D.play.quantize = e.target.checked;
    D.savePlay();
  };
  el.querySelector('#oLights').onchange = (e) => {
    D.play.lights = e.target.checked;
    D.savePlay();
  };
  on('[data-dlearn]', (b) => openLearn(D, b.dataset.dlearn, () => fillControllers(el, D)));
  on('[data-dreset]', (b) => {
    D.reset(b.dataset.dreset);
    fillControllers(el, D);
  });
  on('#oHelpCard', () => showHelp(D));
  on('#oSaveMaps', () => {
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([D.file()], { type: 'application/json' })),
      download: 'nature-studio-controls.json',
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  on('#oReadMaps', () => {
    const f = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    f.onchange = async () => {
      try {
        const n = D.read(await f.files[0].text());
        el.querySelector('.acts').insertAdjacentHTML(
          'afterend',
          `<p class="dim">${n} map${n === 1 ? '' : 's'} read.</p>`,
        );
      } catch (e) {
        el.querySelector('.acts').insertAdjacentHTML(
          'afterend',
          `<p class="dim">That is not a controls file (${esc(e.message)}).</p>`,
        );
      }
    };
    f.click();
  });
}

// ---------------------------------------------------------------- the learn screen
// what can be learned, by kind of device
function targets(d, D, where) {
  const T = Object.entries(ACTIONS)
    .filter(
      ([id, A]) => (d.kind === 'midi' ? A.kind !== 'axis' : A.kind !== 'pad' && A.kind !== 'value') || id === 'orbit',
    )
    .filter(([id, A]) => !(A.kind === 'pad' && +id.slice(3) > 16))
    .filter(([id]) => !id.startsWith('menu') || where === 'menu');
  const out = T.map(([id, A]) => ({ id, words: A.words }));
  if (d.kind === 'midi' && where === 'break')
    for (const K of D.instrument()?.kinds || [])
      for (const M of K.moves) out.push({ id: 'move:' + M.id, words: `${K.label}: ${M.short || M.label}` });
  return out;
}
function openLearn(D, key, done) {
  css();
  const d = D.list().find((x) => x.key === key);
  if (!d) return;
  let box = document.getElementById('devlearn');
  if (!box) {
    box = Object.assign(document.createElement('div'), { id: 'devlearn' });
    document.body.append(box);
  }
  box.hidden = false;
  let where = d.kind === 'midi' ? 'break' : '',
    busy = '';
  const draw = () => {
    const binds = D.binds(key),
      here = (b) => (b.where || '') === where,
      list = targets(d, D, where);
    box.innerHTML = `<div class="box" role="dialog" aria-label="Learn"><header><h2>Learn: ${esc(d.name)}</h2><button id="lDone" class="go">Done</button></header>
      <div class="ctl seg"><span>Where</span><div role="group">${PLACES.map(([v, w]) => `<button data-where="${v}" class="${v === where ? 'on' : ''}">${w}</button>`).join('')}</div></div>
      ${d.kind === 'midi' ? `<div class="acts"><button id="lBase">${busy === '@base' ? 'Hit the bottom left pad now' : 'Find my pads'}</button><span class="dim">pad 1 = note ${d.base}</span></div>` : ''}
      <p class="dim">${busy ? 'Move or press the control now. Esc or Stop: leave it as it was.' : 'Choose what to learn, then move or press the control for it.'}</p>
      <div class="roll">${list
        .map((t) => {
          const B = binds.filter((b) => b.to === t.id && here(b));
          return `<div class="lrow${busy === t.id ? ' busy' : ''}"><span>${esc(t.words)}</span><span class="has">${B.map((b) => `<button class="chip" data-unbind='${esc(JSON.stringify(b))}' title="Take it off">${esc((b.with ? ctlWords(b.with) + ' + ' : '') + ctlWords(b.ctl))}${b.inv ? ' (reversed)' : ''}${b.rel ? ' (steps)' : ''} ×</button>`).join('')}</span><button data-learn="${esc(t.id)}">${busy === t.id ? 'Stop' : 'Learn'}</button></div>`;
        })
        .join('')}</div></div>`;
    box.querySelector('#lDone').onclick = close;
    box.querySelectorAll('[data-where]').forEach(
      (b) =>
        (b.onclick = () => {
          where = b.dataset.where;
          draw();
        }),
    );
    box.querySelectorAll('[data-unbind]').forEach(
      (b) =>
        (b.onclick = () => {
          D.unbind(key, JSON.parse(b.dataset.unbind));
          draw();
        }),
    );
    box.querySelectorAll('[data-learn]').forEach((b) => (b.onclick = () => learn(b.dataset.learn)));
    box.querySelector('#lBase')?.addEventListener('click', () => learn('@base'));
  };
  const learn = async (to) => {
    if (busy === to) {
      D.stopLearn();
      return;
    }
    busy = to;
    draw();
    await D.learn(to, to === '@base' ? '' : where, key);
    busy = '';
    if (!box.hidden) draw();
  };
  const close = () => {
    D.stopLearn();
    box.hidden = true;
    removeEventListener('keydown', onKey, true);
    done?.();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      if (busy) D.stopLearn();
      else close();
    }
  };
  addEventListener('keydown', onKey, true);
  draw();
}

// ---------------------------------------------------------------- the help card
export function showHelp(D) {
  css();
  let card = document.getElementById('devhelp');
  if (!card) {
    card = Object.assign(document.createElement('div'), { id: 'devhelp' });
    card.addEventListener('pointerdown', (e) => e.target === card && (card.hidden = true));
    addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && !card.hidden) {
          card.hidden = true;
          e.stopPropagation();
        }
      },
      true,
    );
    document.body.append(card);
  }
  const name = (c) =>
    c
      .split('+')
      .map((k) => (k === 'lstick' ? 'Left stick' : k === 'rstick' ? 'Right stick' : STD_NAME[k] || k))
      .join(' + ');
  const by = {};
  for (const [c, where, , words] of XBOX) (by[c] ||= { c })[where || 'all'] = words;
  const rows = Object.values(by)
    .filter((r) => r.all || r.foot || r.break)
    .map(
      (r) =>
        `<tr><th>${esc(name(r.c))}</th><td>${esc(r.all || r.foot || '')}</td><td>${esc(r.break || (r.all ? 'the same' : ''))}</td></tr>`,
    )
    .join('');
  const list = D.list(),
    midi = list.filter((d) => d.kind === 'midi'),
    stick = list.filter((d) => d.kind === 'gamepad' && !d.std),
    I = D.instrument();
  const grid = I
    ? I.grid()
        .slice()
        .reverse()
        .map(
          (r) =>
            `<div class="prow k-${r.kind}"><b>${esc(r.label)}</b>${r.pads.map((p) => `<i>${esc(p.name || '·')}</i>`).join('')}</div>`,
        )
        .join('')
    : [
        { id: 'top', label: 'Toprock' },
        { id: 'floor', label: 'Footwork' },
        { id: 'power', label: 'Power' },
        { id: 'freeze', label: 'Freezes' },
      ]
        .reverse()
        .map((K) => `<div class="prow k-${K.id}"><b>${esc(K.label)}</b><i>1</i><i>2</i><i>3</i><i>4</i></div>`)
        .join('');
  const foot = [12, 8, 4, 0]
    .map(
      (s) =>
        `<div class="prow">${MIKRO_FOOT.slice(s, s + 4)
          .map((a) => `<i>${esc(ACTIONS[a].words.split(/[:(,;]/)[0])}</i>`)
          .join('')}</div>`,
    )
    .join('');
  card.innerHTML = `<div class="box" role="dialog" aria-label="Controller help"><header><h2>Controllers</h2><button class="go" id="hClose">Close</button></header>
    <div class="roll">
    <h3>Xbox controller${list.some((d) => d.std) ? '' : ' (none connected)'}</h3>
    <table><tr><th></th><th>Walking, air, water</th><th>Breakdance</th></tr>${rows}</table>
    <p class="dim">In a menu: the cross moves, A chooses, B closes. View + Menu: this card.</p>
    <h3>Joystick${stick.length ? ': ' + esc(stick.map((d) => d.name).join(', ')) : ''}</h3>
    <p class="dim">Stick moves, trigger jumps, thumb button grabs, the hat looks round. Different? Pause > Controllers > Learn.</p>
    <h3>Maschine pads${midi.length ? ': ' + esc(midi.map((d) => d.name).join(', ')) : ''}</h3>
    <div class="cols"><div><p class="dim">Breakdance mode (top row first). Hit harder: harder and faster. Hold: he keeps doing it. Two at once: one into the other.${I && I.pages() > 1 ? ` Page ${I.bank + 1} of ${I.pages()}.` : ''}</p><div class="pgrid">${grid}</div></div>
    <div><p class="dim">Everywhere else</p><div class="pgrid">${foot}</div></div></div>
    <p class="dim">Touch strip: flow (how quickly one move goes into the next). Encoder and buttons: learn them (tempo, pages, the beat, freestyle, hold).</p>
    </div></div>`;
  card.querySelector('#hClose').onclick = () => (card.hidden = true);
  card.hidden = false;
}
