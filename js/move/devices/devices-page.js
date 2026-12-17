// Hardware controllers in the page: gamepads (an Xbox controller, a joystick), and MIDI devices (a Maschine Mikro MK3, any pads and knobs)
// after the player turns them on in Pause > Controllers. What each control means is data (js/move/devices/map.js); the pads of the dance
// instrument are js/move/devices/instrument.js. Everything here ends in what a key or a tap would do: the Pad's intent (js/move/gamepad.js
// sources), the trick keys (js/move/tricks-ui.js), the moves of breakdance mode (js/move/break-mode.js `dancer`), so tapes, replays and
// the others in a room see it as they see keys.
//   DEVICES (also ctx.devices): list(), midiOn(), startMidi(), learn(target, where, key) → Promise<bind>, maps, save(), instrument ...
// Imported by js/new.js; runs every frame from the first, costs a getGamepads() per frame and nothing when nothing is plugged in.
import { ctx } from '../../ctx.js';
import { onFrame, ORDER } from '../../loop.js';
import { toast } from '../../ui/dom.js';
import { optionsOpen, toggleOptions, closeOptions } from '../../ui/options.js';
import { Gamepad } from '../gamepad.js';
import { trickKey } from '../tricks-ui.js';
import {
  Mapper,
  Learner,
  learnInto,
  parseMidi,
  padState,
  hatsOf,
  xboxBinds,
  STICK,
  mikroMap,
  isMikro,
  deviceKey,
  mapFile,
  readMapFile,
  MIKRO_BASE,
} from './map.js';
import { Instrument, stepTempo, tempoOf, LED } from './instrument.js';

// breakdance mode (js/move/break-mode.js) puts its `dancer` in ctx when it is loaded; until then it does nothing here
const IDLE = { on: () => false, bpm: () => 110, beatNow: () => 0, kinds: () => [], state: () => ({}) },
  dancer = new Proxy({}, { get: (_, k) => ctx.dancer?.[k] ?? IDLE[k] ?? (() => {}) });
const KEEP = 'nature-studio:controls', // the maps that were learned, mapFile()
  KEEP_MIDI = 'nature-studio:controls-midi', // '1': MIDI was turned on here (the browser asked once)
  KEEP_PLAY = 'nature-studio:controls-play'; // { quantize, lights }
const load = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
  } catch {
    return d;
  }
};
const store = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* private mode */
  }
};

// ---------------------------------------------------------------- the devices
// one per gamepad or MIDI input: { key, kind, name, mapper, std, base, out, ch, lit }
const devs = new Map();
let maps = {};
try {
  maps = readMapFile(load(KEEP, null) || { format: 'nature-studio/controls@1', maps: {} });
} catch {
  maps = {};
}
const playOpts = load(KEEP_PLAY, { quantize: false, lights: true });
let midi = null,
  midiWant = load(KEEP_MIDI, 0) === 1,
  where = 'foot',
  learning = null, // { learner, key, resolve }
  inst = null,
  instKinds = null;
const taps = new Set(); // intent taps that came and went between two ticks: 'jump', 'jumpEnd', 'grab', 'crouch'
const niceName = (id) =>
  String(id)
    .replace(/\s*\((STANDARD GAMEPAD|Vendor|.*Product).*\)\s*$/i, '')
    .replace(/^BomeMIDI:\s*/i, '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .trim() || 'A controller';
function bindsFor(key, kind, name, std) {
  if (maps[key]) return maps[key].binds;
  if (kind === 'midi') return mikroMap(MIKRO_BASE);
  return std ? xboxBinds() : STICK;
}
function said(t) {
  if (!ctx.mover?.on) return;
  toast(t, 3000);
}
function add(key, kind, name, std = false) {
  if (devs.has(key)) return devs.get(key);
  const d = { key, kind, name, std, mapper: new Mapper(bindsFor(key, kind, name, std)), ch: 1, lit: [] };
  d.base = maps[key]?.base ?? MIKRO_BASE;
  devs.set(key, d);
  said(`${name} connected${kind === 'midi' && isMikro(name) ? ': its pads dance in breakdance mode' : ''}`);
  return d;
}
function drop(key) {
  const d = devs.get(key);
  if (!d) return;
  for (const f of d.mapper.release()) act(f, d);
  devs.delete(key);
  said(`${d.name} disconnected`);
}

// ---------------------------------------------------------------- gamepads, every frame
const padList = () => (navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : []);
const keyOfPad = (p) => deviceKey('gamepad', p.id) + `#${p.index}`;
Gamepad.skip = (p) => p.mapping !== 'standard'; // those are read here, by what was learned
function pads() {
  const seen = new Set();
  for (const p of padList()) {
    if (p.connected === false) continue;
    const key = keyOfPad(p),
      std = p.mapping === 'standard',
      d = devs.get(key) || add(key, 'gamepad', niceName(p.id), std);
    seen.add(key);
    d.pad = p;
    d.hats ||= hatsOf(p, d.mapper.binds);
    const s = padState(p, d.hats);
    if (learning?.key === key) {
      const b = learning.learner.see(s);
      if (b) finishLearn(b);
      continue;
    }
    for (const f of d.mapper.feedAll(s, where)) act(f, d);
  }
  for (const [key, d] of devs) if (d.kind === 'gamepad' && !seen.has(key)) drop(key);
}
// a joystick and MIDI pads add to the intent, as a standard gamepad does
Gamepad.sources.push((H) => {
  let any = false;
  for (const d of devs.values()) {
    if (d.std) continue;
    any = true;
    const M = d.mapper;
    const O = Gamepad.round(M.axis('moveX'), M.axis('moveY'), [0, 0]);
    H.x += O[0];
    H.y += O[1];
    H.lx += M.axis('lookX');
    H.ly += M.axis('lookY');
    H.jump ||= M.held('jump');
    H.grab ||= M.held('grab');
    H.crouch ||= M.held('crouch');
    H.run ||= M.held('run');
    H.pump ||= M.held('pump');
    H.web ||= M.held('swing');
  }
  for (const t of taps) H.tap[t] = true;
  taps.clear();
  if (any) H.any = true;
});

// ---------------------------------------------------------------- MIDI
export async function startMidi() {
  if (midi) return true;
  if (!navigator.requestMIDIAccess) {
    said(
      'This browser has no MIDI (Chrome, Edge or Brave on a computer have it; the page has to be https or this computer)',
    );
    return false;
  }
  try {
    midi = await navigator.requestMIDIAccess({ sysex: false });
  } catch (e) {
    said('MIDI was not allowed: ' + (e.message || e.name));
    return false;
  }
  midiWant = true;
  store(KEEP_MIDI, 1);
  midi.onstatechange = () => midiPorts();
  midiPorts();
  return true;
}
function midiPorts() {
  const now = new Set();
  for (const inp of midi.inputs.values()) {
    if (inp.state === 'disconnected') continue;
    const key = deviceKey('midi', inp.name),
      d = devs.get(key) || add(key, 'midi', niceName(inp.name));
    now.add(key);
    d.input = inp;
    inp.onmidimessage = (e) => midiIn(d, e.data);
  }
  for (const [key, d] of devs) if (d.kind === 'midi' && !now.has(key)) drop(key);
  for (const d of devs.values())
    if (d.kind === 'midi')
      d.out = [...midi.outputs.values()].find((o) => o.state !== 'disconnected' && niceName(o.name) === d.name) || null;
}
// also for the tests: a message from a device by its key
export function midiIn(d, data) {
  const e = parseMidi(data);
  if (!e) return;
  if (e.ctl[0] === 'n') d.ch = e.ch;
  d.last = e;
  if (learning?.key === d.key || (learning && !learning.key)) {
    const b = learning.learner.midi(e);
    if (b) {
      learning.key = d.key;
      finishLearn(b);
    }
    return;
  }
  for (const f of d.mapper.feed(e.ctl, e.value, where, e.raw)) act(f, d);
}

// ---------------------------------------------------------------- what an action does
const m = () => ctx.mover;
function act(f, d) {
  const M = m();
  if (!M?.on) return;
  const P = M.pad;
  if (f.kind === 'hold') {
    if (!d.std && (f.to === 'jump' || f.to === 'grab' || f.to === 'crouch')) {
      if (f.down) taps.add(f.to);
      else if (f.to === 'jump') taps.add('jumpEnd');
    }
    if (f.to === 'holdAll') dancer.set({ hold: f.down });
    return;
  }
  if (f.kind === 'pad') return padHit(f);
  if (f.kind === 'value') return value(f);
  if (!f.down) return;
  const D = {
    trick1: () => trickKey('1'),
    trick2: () => trickKey('2'),
    trick3: () => trickKey('3'),
    trick4: () => trickKey('4'),
    skydive: () => trickKey('g'),
    wingsuit: () => trickKey('x'),
    windUp: () => trickKey('+'),
    windDown: () => trickKey('-'),
    camera: () => M.setCam(M.cam === 'first' ? 'follow' : 'first'),
    restart: () => (M.coursePts() ? M.startCourse() : M.api.demo?.()),
    modes: () => {
      if (optionsOpen()) closeOptions();
      M.ui.pick?.(!!document.getElementById('pmodes')?.hidden);
    },
    pause: () => {
      M.ui.pick?.(false);
      closeHelp();
      toggleOptions();
    },
    help: () => (helpOpen() ? closeHelp() : openHelp()),
    menuUp: () => nav(0, -1),
    menuDown: () => nav(0, 1),
    menuLeft: () => nav(-1, 0),
    menuRight: () => nav(1, 0),
    menuOk: () => menuEl()?.querySelector('.padfocus')?.click(),
    menuBack: () => {
      if (helpOpen()) closeHelp();
      else if (optionsOpen()) closeOptions();
      else M.ui.pick?.(false);
    },
    catPrev: () => dancer.nav(-1, 0),
    catNext: () => dancer.nav(1, 0),
    markPrev: () => dancer.nav(0, -1),
    markNext: () => dancer.nav(0, 1),
    doMark: () => dancer.doMark(),
    movePrev: () => dancer.step(-1),
    moveNext: () => dancer.step(1),
    free: () => dancer.free(),
    beat: () => dancer.beat(),
    bankPrev: () => instrument() && said(`Pads: page ${inst.turnPage(-1) + 1} of ${inst.pages()}`),
    bankNext: () => instrument() && said(`Pads: page ${inst.turnPage(1) + 1} of ${inst.pages()}`),
    quantize: () => {
      playOpts.quantize = !playOpts.quantize;
      store(KEEP_PLAY, playOpts);
      said(playOpts.quantize ? 'Pads land on the beat' : 'Pads go at once');
    },
    jump: () => (P.pressed.jump = true),
    grab: () => (P.pressed.action = true),
    crouch: () => (P.pressed.crouch = true),
  }[f.to];
  D?.();
  if (f.to?.startsWith('pad') || f.to?.startsWith('move:')) padHit(f);
}
function value(f) {
  if (f.to === 'tempo') {
    const bpm = f.step != null ? stepTempo(dancer.bpm(), f.step) : tempoOf(f.value);
    dancer.set({ bpm });
    said(`Tempo ${bpm}`);
  } else if (f.to === 'flow') dancer.set({ flow: f.value });
  else if (f.to === 'energy') dancer.set({ energy: f.value });
  else if (f.to === 'orbit') orbit(f.step != null ? f.step * 0.08 : (f.value - 0.5) * 0.2);
}
// the camera round him by an angle (rad), as a drag or the right stick does it
function orbit(a) {
  const M = m();
  if (M.cam === 'first') {
    M.look.yaw += a;
    return;
  }
  const { camera, controls } = M.api,
    o = camera.position.clone().sub(controls.target),
    c = Math.cos(a),
    s = Math.sin(a);
  camera.position.set(controls.target.x + o.x * c + o.z * s, camera.position.y, controls.target.z - o.x * s + o.z * c);
  if (M.rig) M.rig.lastOrbit = M.time;
}

// ---------------------------------------------------------------- the dance instrument
function instrument() {
  if (!dancer.on()) return null;
  const K = dancer.kinds();
  if (K !== instKinds) {
    inst = new Instrument(K);
    instKinds = K;
  }
  inst.quantize = !!playOpts.quantize;
  return inst;
}
function padHit(f) {
  const I = instrument();
  if (!I) return;
  if (f.to.startsWith('move:')) {
    if (f.down) dancer.ask(f.to.slice(5), { energy: f.value, hold: true });
    else if (f.down === false) dancer.set({ hold: false });
    return;
  }
  const pad = +f.to.slice(3),
    t = performance.now() / 1000;
  const cmds =
    f.pressure != null
      ? I.pressure(pad, f.pressure)
      : f.down
        ? I.press(pad, f.value, dancer.beatNow(), t)
        : I.lift(pad);
  run(cmds);
}
function run(cmds) {
  for (const c of cmds) {
    if (c.ask) dancer.ask(c.ask, c);
    else dancer.set(c);
  }
}
// the pads lit on the device: the category's own colour (as the device has it), brighter for what he does now
let litAt = 0;
function lights(now) {
  if (!playOpts.lights || now - litAt < 0.08) return;
  litAt = now;
  for (const d of devs.values()) {
    if (d.kind !== 'midi' || !d.out) continue;
    let L;
    if (where === 'break' && instrument()) L = inst.lights(dancer.state());
    else
      L = Array.from({ length: 16 }, (_, i) =>
        d.mapper.binds.some((b) => b.ctl === 'n' + (d.base + i) && b.where === 'foot') ? 1 : 0,
      );
    L.forEach((lv, i) => {
      if (d.lit[i] === lv) return;
      d.lit[i] = lv;
      try {
        d.out.send([0x90 | ((d.ch - 1) & 15), d.base + i, LED[lv]]);
      } catch {
        /* the port went away */
      }
    });
  }
}

// ---------------------------------------------------------------- menus with a pad: the pause sheet, the picker of modes, the help card
const menuEl = () =>
  document.getElementById('devlearn')?.hidden === false
    ? document.querySelector('#devlearn .box')
    : document.getElementById('devhelp')?.hidden === false
      ? document.getElementById('devhelp')
      : optionsOpen()
        ? document.querySelector('#opts .box')
        : document.getElementById('pmodes')?.hidden === false
          ? document.getElementById('pmodes')
          : null;
function nav(dx, dy) {
  const box = menuEl();
  if (!box) return;
  const all = [...box.querySelectorAll('button, input, select, [tabindex="0"]')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width && r.height && !e.closest('[hidden]') && !e.disabled;
    }),
    cur = box.querySelector('.padfocus') || null;
  let next = null;
  if (!cur) next = all[0];
  else {
    const a = cur.getBoundingClientRect(),
      ax = a.left + a.width / 2,
      ay = a.top + a.height / 2;
    let best = Infinity;
    for (const e of all) {
      if (e === cur) continue;
      const r = e.getBoundingClientRect(),
        x = r.left + r.width / 2 - ax,
        y = r.top + r.height / 2 - ay,
        along = x * dx + y * dy,
        side = Math.abs(x * dy) + Math.abs(y * dx);
      if (along <= 2) continue;
      const score = along + side * 2.5;
      if (score < best) [best, next] = [score, e];
    }
  }
  if (!next) return;
  cur?.classList.remove('padfocus');
  next.classList.add('padfocus');
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: 'nearest' });
}

// ---------------------------------------------------------------- the help card (its look: js/move/devices/devices-ui.js)
const helpOpen = () => document.getElementById('devhelp')?.hidden === false;
async function openHelp() {
  const U = await import('./devices-ui.js');
  U.showHelp(DEVICES);
}
function closeHelp() {
  const h = document.getElementById('devhelp');
  if (h) h.hidden = true;
}

// ---------------------------------------------------------------- learning
function finishLearn(b) {
  const L = learning;
  learning = null;
  const d = devs.get(L.key);
  if (!d) return L.resolve(null);
  if (b.to === '@base') {
    // "Find my pads": the note of the bottom left pad
    const n = +b.ctl.slice(1);
    if (!b.ctl.startsWith('n')) return L.resolve(null);
    const keep = d.mapper.binds.filter((x) => !x.ctl.startsWith('n'));
    d.base = n;
    setBinds(d, [...mikroMap(n).filter((x) => !keep.some((k) => k.ctl === x.ctl)), ...keep]);
    return L.resolve(b);
  }
  setBinds(d, learnInto(d.mapper.binds, b));
  L.resolve(b);
}
function setBinds(d, binds) {
  d.mapper.set(binds);
  d.hats = d.pad ? hatsOf(d.pad, binds) : null;
  d.lit = [];
  maps[d.key] = { name: d.name, kind: d.kind, binds };
  if (d.kind === 'midi') maps[d.key].base = d.base;
  save();
}
export function save() {
  store(KEEP, mapFile(maps));
}

// ---------------------------------------------------------------- every frame
function step() {
  const t = performance.now() / 1000;
  const M = m();
  const w = menuEl() ? 'menu' : dancer.on() ? 'break' : 'foot';
  if (w !== where) {
    for (const d of devs.values()) for (const f of d.mapper.release()) act(f, d);
    where = w;
    if (w === 'break') dancer.set({ hold: false });
  }
  if (!M?.on && !learning) return;
  pads();
  if (inst?.waiting.length && dancer.on()) run(inst.tick(dancer.beatNow()));
  lights(t);
}
onFrame('controllers', () => step(), ORDER.replay + 1); // before the body steps: a press is in the next tick
addEventListener('gamepadconnected', () => pads());
if (midiWant && window.isSecureContext && navigator.requestMIDIAccess) startMidi(); // turned on before: the browser remembers the yes

export const DEVICES = {
  step, // what runs every frame, also by hand (tests)
  list: () => [...devs.values()].map((d) => ({ key: d.key, kind: d.kind, name: d.name, std: d.std, base: d.base })),
  get: (key) => devs.get(key),
  where: () => where,
  midiOn: () => !!midi,
  midiWanted: () => midiWant,
  startMidi,
  midiIn: (key, data) => devs.has(key) && midiIn(devs.get(key), data),
  play: playOpts,
  savePlay: () => store(KEEP_PLAY, playOpts),
  instrument,
  maps: () => maps,
  binds: (key) => devs.get(key)?.mapper.binds || [],
  // learn one control for target `to` in place `where` ('' everywhere); key: which device ('' = the first that moves, MIDI)
  learn(to, at = '', key = '') {
    learning?.resolve(null);
    return new Promise((resolve) => {
      const d = devs.get(key);
      const rest = d?.pad ? padState(d.pad, d.hats || []) : {};
      learning = { learner: new Learner(to, rest, at), key, resolve };
      if (to === '@base') learning.learner.kind = 'pad';
    });
  },
  stopLearn() {
    learning?.resolve(null);
    learning = null;
  },
  learning: () => (learning ? { to: learning.learner.to, key: learning.key } : null),
  unbind(key, b) {
    const d = devs.get(key);
    if (d)
      setBinds(
        d,
        d.mapper.binds.filter((x) => !(x.ctl === b.ctl && x.to === b.to && (x.where || '') === (b.where || ''))),
      );
  },
  reset(key) {
    const d = devs.get(key);
    if (!d) return;
    delete maps[key];
    save();
    d.base = MIKRO_BASE;
    d.mapper.set(bindsFor(key, d.kind, d.name, d.std));
    d.hats = null;
    d.lit = [];
  },
  file: () => JSON.stringify(mapFile(maps), null, 1),
  read(text) {
    const got = readMapFile(text);
    Object.assign(maps, got);
    save();
    for (const d of devs.values())
      if (got[d.key]) {
        d.base = got[d.key].base ?? d.base;
        d.mapper.set(got[d.key].binds);
        d.hats = null;
      }
    return Object.keys(got).length;
  },
  sheet: (open) => (open ? !optionsOpen() && toggleOptions() : closeOptions()), // the pause sheet
  openHelp,
  closeHelp,
  helpOpen,
};
ctx.devices = DEVICES;
