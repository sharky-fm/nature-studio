// Hardware controllers, the rules: what each control of a device means in the game. The tables are plain data, so that they are
// easy to change while we find out what feels right; no DOM, runs in plain node. The page side is js/move/devices/devices-page.js.
//
//   ACTIONS               every target a control can have: id → { kind, words }
//                         kind 'axis' (-1..1), 'hold' (down as long as held), 'tap' (once per press), 'value' (0..1 or a step),
//                         'pad' (a pad of the dance instrument, js/move/devices/instrument.js)
//   XBOX                  the standard gamepad (an Xbox controller, and any pad the browser maps as "standard"): the one table
//   STICK                 a joystick or any other gamepad, before it is learned
//   mikroMap(base)        the Maschine Mikro MK3 in MIDI mode (its pads from note `base`)
//   parseMidi(bytes)      a MIDI message → { ctl, ch, value, raw } or null
//   new Mapper(binds)     events in (ctl, value), what they mean out: held values, taps, values; with places and two-control combos
//   new Learner(target)   waits for the control the player moves or presses → a bind
//   mapFile(maps) / readMapFile(json)    all maps as one JSON, to keep, send and read back
//
// A control is named by a short code:
//   gamepad   b0..b31 a button, a0..a9 an axis (a1+ and a1- its two halves as buttons), h9:up h9:down h9:left h9:right a hat on axis 9
//   MIDI      n36 a note (value = velocity / 127), pa36 the pressure on that note, c1 a controller change, cp the channel's pressure,
//             pb the pitch bend (-1..1)
// A bind: { ctl, to, where?, inv?, rel?, with? }
//   to      an action id; 'pad1'..'pad64' the pads of the dance instrument; 'move:<id>' one breakdance move
//   where   '' (everywhere, the default), 'foot' (walking, running, the air ...), 'break' (breakdance mode), 'menu' (a sheet or picker open)
//   inv     an axis the other way round       rel  a knob that sends steps (64 = none, 65 up, 63 down; or 1 up, 127 down)
//   with    the control that has to be held at the same time (a combo): the first one's own tap then comes on its release

export const ACTIONS = {
  moveX: { kind: 'axis', words: 'Move left and right' },
  moveY: { kind: 'axis', words: 'Move forward and back' },
  lookX: { kind: 'axis', words: 'Look left and right' },
  lookY: { kind: 'axis', words: 'Look up and down' },
  jump: { kind: 'hold', words: 'Jump (tap or hold); up again in breakdance' },
  crouch: { kind: 'hold', words: 'Crouch, slide, roll, dive' },
  grab: { kind: 'hold', words: 'Grab, let go' },
  run: { kind: 'hold', words: 'Run' },
  pump: { kind: 'hold', words: 'Pump on a rope' },
  swing: { kind: 'hold', words: 'Swing (spider, gibbon)' },
  trick1: { kind: 'tap', words: 'Trick 1: front flip, windmill, barrel roll' },
  trick2: { kind: 'tap', words: 'Trick 2: back flip, backspin, dolphin wave' },
  trick3: { kind: 'tap', words: 'Trick 3: 360, headspin, somersault' },
  trick4: { kind: 'tap', words: 'Trick 4: grab, freeze, water spin' },
  skydive: { kind: 'tap', words: 'Skydive; let go of the parachute' },
  wingsuit: { kind: 'tap', words: 'Wingsuit: in the air, in a skydive, or off an edge' },
  windUp: { kind: 'tap', words: 'Wind stronger (wind tunnel)' },
  windDown: { kind: 'tap', words: 'Wind weaker (wind tunnel)' },
  camera: { kind: 'tap', words: 'First person and back' },
  restart: { kind: 'tap', words: 'The course from the start' },
  modes: { kind: 'tap', words: 'Choose how to move' },
  pause: { kind: 'tap', words: 'Pause' },
  help: { kind: 'tap', words: 'This card' },
  menuUp: { kind: 'tap', words: 'Menu: up' },
  menuDown: { kind: 'tap', words: 'Menu: down' },
  menuLeft: { kind: 'tap', words: 'Menu: left' },
  menuRight: { kind: 'tap', words: 'Menu: right' },
  menuOk: { kind: 'tap', words: 'Menu: choose' },
  menuBack: { kind: 'tap', words: 'Menu: close' },
  // breakdance
  catPrev: { kind: 'tap', words: 'Breakdance: category before' },
  catNext: { kind: 'tap', words: 'Breakdance: next category' },
  markPrev: { kind: 'tap', words: 'Breakdance: move before in the category' },
  markNext: { kind: 'tap', words: 'Breakdance: next move in the category' },
  doMark: { kind: 'tap', words: 'Breakdance: do the marked move' },
  movePrev: { kind: 'tap', words: 'Breakdance: do the move before' },
  moveNext: { kind: 'tap', words: 'Breakdance: do the next move' },
  free: { kind: 'tap', words: 'Breakdance: freestyle on and off' },
  beat: { kind: 'tap', words: 'Breakdance: the beat on and off' },
  bankPrev: { kind: 'tap', words: 'Pads: the page of moves before' },
  bankNext: { kind: 'tap', words: 'Pads: the next page of moves' },
  quantize: { kind: 'tap', words: 'Pads: on the beat, on and off' },
  holdAll: { kind: 'hold', words: 'Hold the move he is in (a freeze stays, a spin goes on)' },
  tempo: { kind: 'value', words: 'Tempo of the beat (a knob)' },
  flow: { kind: 'value', words: 'Flow: how quickly one move goes into the next' },
  energy: { kind: 'value', words: 'Energy: how hard and fast, for every move' },
  orbit: { kind: 'value', words: 'Turn the camera round him (a knob)' },
};
for (let i = 1; i <= 64; i++) ACTIONS['pad' + i] = { kind: 'pad', words: `Dance pad ${i}` };
export const actionOf = (to) => ACTIONS[to] || (to?.startsWith('move:') ? { kind: 'pad', words: to.slice(5) } : null);

// ---------------------------------------------------------------- the standard gamepad (Xbox)
// The names of the standard mapping (w3.org/TR/gamepad, "standard"): what the browser gives an Xbox controller, by cable or Bluetooth.
export const STD = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  view: 8,
  start: 9,
  ls: 10,
  rs: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
};
export const STD_NAME = {
  a: 'A',
  b: 'B',
  x: 'X',
  y: 'Y',
  lb: 'LB',
  rb: 'RB',
  lt: 'LT',
  rt: 'RT',
  view: 'View',
  start: 'Menu',
  ls: 'Left stick press',
  rs: 'Right stick press',
  up: 'Cross up',
  down: 'Cross down',
  left: 'Cross left',
  right: 'Cross right',
};
// [control, where, action, words on the card]. The first rows (move, look, jump, crouch, grab, run, pump, swing) are what
// js/move/gamepad.js reads into the intent; the rest goes through js/move/devices/devices-page.js.
// A control in a + b is a combo: b pressed while a is held.
export const XBOX = [
  ['lstick', '', 'move', 'Move: a small push walks, all the way runs'],
  ['rstick', '', 'look', 'Look around'],
  ['a', 'foot', 'jump', 'Jump: tap or hold. High in a fall: the parachute'],
  ['b', 'foot', 'crouch', 'Crouch, slide, roll; in a running jump: dive'],
  ['x', 'foot', 'grab', 'Grab, let go'],
  ['lb', 'foot', 'run', 'Run'],
  ['rt', 'foot', 'run', 'Run; spider and gibbon: swing'],
  ['y', 'foot', 'pump', 'Pump on a rope'],
  ['lt', 'foot', 'pump', 'Pump on a rope'],
  ['up', 'foot', 'trick1', 'In the air, sliding or under water: trick 1'],
  ['right', 'foot', 'trick2', 'Trick 2'],
  ['down', 'foot', 'trick3', 'Trick 3'],
  ['left', 'foot', 'trick4', 'Trick 4'],
  ['rb', 'foot', 'skydive', 'In the air: skydive; under a parachute: let go'],
  ['lb+rb', 'foot', 'wingsuit', 'Wingsuit: in the air, in a skydive, or a leap off an edge (js/move/wingsuit.js)'],
  ['lb+up', 'foot', 'windUp', 'In the wind tunnel: wind stronger'],
  ['lb+down', 'foot', 'windDown', 'In the wind tunnel: wind weaker'],
  ['rs', '', 'camera', 'First person and back'],
  ['ls', 'foot', 'restart', 'The course from the start'],
  ['view', '', 'modes', 'Choose how to move'],
  ['start', '', 'pause', 'Pause'],
  ['view+start', '', 'help', 'This card'],
  // breakdance mode
  ['up', 'break', 'catPrev', 'Category before'],
  ['down', 'break', 'catNext', 'Next category'],
  ['left', 'break', 'markPrev', 'Move before in the category'],
  ['right', 'break', 'markNext', 'Next move in the category'],
  ['x', 'break', 'doMark', 'Do the marked move'],
  ['a', 'break', 'jump', 'Up, and walk on'],
  ['y', 'break', 'free', 'Freestyle'],
  ['lb', 'break', 'movePrev', 'Do the move before'],
  ['rb', 'break', 'moveNext', 'Do the next move'],
  ['b', 'break', 'holdAll', 'Hold the move (a freeze stays, a spin goes on)'],
  ['lt', 'break', 'beat', 'The beat on and off'],
  // a sheet or the picker of modes open
  ['up', 'menu', 'menuUp', 'Up'],
  ['down', 'menu', 'menuDown', 'Down'],
  ['left', 'menu', 'menuLeft', 'Left'],
  ['right', 'menu', 'menuRight', 'Right'],
  ['a', 'menu', 'menuOk', 'Choose'],
  ['b', 'menu', 'menuBack', 'Close'],
];
// XBOX as binds for the Mapper: the controls that js/move/gamepad.js does not read already
const INTENT = new Set(['move', 'look', 'jump', 'crouch', 'grab', 'run', 'pump']);
const stdCtl = (name) => name.split('+').map((n) => 'b' + STD[n]);
export function xboxBinds() {
  const out = [];
  for (const [c, where, to] of XBOX) {
    if (c === 'lstick' || c === 'rstick') continue;
    if (INTENT.has(to)) continue; // read by gamepad.js (A in breakdance is its jump too: up)
    const k = stdCtl(c);
    out.push(k.length > 1 ? { ctl: k[1], with: k[0], to, where } : { ctl: k[0], to, where });
  }
  return out;
}
// the button indices of the intent, for js/move/gamepad.js: { jump: [0], crouch: [1], grab: [2], run: [4, 7], pump: [3, 6] }
export function xboxIntent() {
  const o = {};
  for (const [c, where, to] of XBOX)
    if (where === 'foot' && INTENT.has(to) && STD[c] !== undefined) (o[to] ||= []).push(STD[c]);
  return o;
}

// ---------------------------------------------------------------- a joystick (any gamepad that is not standard), before it is learned
// A flight stick as the browser sees it on Windows: X and Y the first two axes, the trigger button 0, the thumb button 1, the hat
// as one axis (often axis 9). Learn it once in Pause > Controllers if it is different.
export const STICK = [
  { ctl: 'a0', to: 'moveX' },
  { ctl: 'a1', to: 'moveY', inv: true },
  { ctl: 'b0', to: 'jump' },
  { ctl: 'b1', to: 'grab' },
  { ctl: 'b2', to: 'crouch' },
  { ctl: 'b3', to: 'run' },
  { ctl: 'b4', to: 'trick1' },
  { ctl: 'b5', to: 'trick2' },
  { ctl: 'b6', to: 'skydive' },
  { ctl: 'b7', to: 'camera' },
  { ctl: 'b8', to: 'modes' },
  { ctl: 'b9', to: 'pause' },
  { ctl: 'h9:left', to: 'lookX', inv: true },
  { ctl: 'h9:right', to: 'lookX' },
  { ctl: 'h9:up', to: 'lookY' },
  { ctl: 'h9:down', to: 'lookY', inv: true },
  // breakdance with a stick: the hat picks, the trigger does it
  { ctl: 'h9:up', to: 'catPrev', where: 'break' },
  { ctl: 'h9:down', to: 'catNext', where: 'break' },
  { ctl: 'h9:left', to: 'markPrev', where: 'break' },
  { ctl: 'h9:right', to: 'markNext', where: 'break' },
  { ctl: 'b0', to: 'doMark', where: 'break' },
  { ctl: 'b1', to: 'jump', where: 'break' },
  { ctl: 'b2', to: 'free', where: 'break' },
  { ctl: 'h9:up', to: 'menuUp', where: 'menu' },
  { ctl: 'h9:down', to: 'menuDown', where: 'menu' },
  { ctl: 'h9:left', to: 'menuLeft', where: 'menu' },
  { ctl: 'h9:right', to: 'menuRight', where: 'menu' },
  { ctl: 'b0', to: 'menuOk', where: 'menu' },
  { ctl: 'b1', to: 'menuBack', where: 'menu' },
];
// The hat of most joysticks is one axis that steps through eight directions: -1 up, then clockwise in steps of 2/7; more than 1 = let go.
export function decodeHat(v) {
  const o = { up: 0, down: 0, left: 0, right: 0 };
  if (!(Math.abs(v) <= 1.01)) return o;
  const k = Math.round(((v + 1) * 7) / 2) % 8, // 0 up, 1 up-right, 2 right ... 7 up-left
    d = ['u', 'ur', 'r', 'dr', 'd', 'dl', 'l', 'ul'][k];
  o.up = +d.includes('u');
  o.down = +d.includes('d');
  o.left = +d.includes('l');
  o.right = +d.includes('r');
  return o;
}
// A gamepad as events: { ctl: value } for every button, axis, axis half and hat direction. hats: the axes that are hats.
export function padState(p, hats = []) {
  const s = {};
  (p.buttons || []).forEach(
    (b, i) => (s['b' + i] = typeof b === 'object' ? (b.pressed ? Math.max(0.5, b.value || 1) : b.value || 0) : +b),
  );
  (p.axes || []).forEach((v, i) => {
    if (hats.includes(i)) {
      const h = decodeHat(v);
      for (const k in h) s[`h${i}:${k}`] = h[k];
      return;
    }
    s['a' + i] = v;
    s[`a${i}+`] = Math.max(0, v);
    s[`a${i}-`] = Math.max(0, -v);
  });
  return s;
}
// which axes of a gamepad look like a hat: resting a little over 1 (the "let go" value of a hat), or the binds say so
export const hatsOf = (p, binds = []) => {
  const h = new Set(
    binds
      .map((b) => /^h(\d+):/.exec(b.ctl)?.[1])
      .filter(Boolean)
      .map(Number),
  );
  (p.axes || []).forEach((v, i) => v > 1.05 && v < 1.5 && h.add(i));
  return [...h];
};

// ---------------------------------------------------------------- the Maschine Mikro MK3 (MIDI mode)
// Pads: in MIDI mode pad 1 (bottom left) plays the lowest note and the 16 pads go up note by note, row by row (pad 13 top left).
// Which note pad 1 is depends on the template (user reports say C1, which is note 36 in most programs): Pause > Controllers >
// "Find my pads" sets it from one press. A page of pads further up (16 notes higher) is the next page of moves.
// The touch strip sends controller 1 (the mod wheel) by default. The encoder and the buttons: learn them (Pause > Controllers > Learn).
export const MIKRO_BASE = 36;
// what the 16 pads are when he is NOT in breakdance mode: bottom row first
export const MIKRO_FOOT = [
  ...['jump', 'crouch', 'grab', 'run'],
  ...['trick1', 'trick2', 'trick3', 'trick4'],
  ...['skydive', 'windDown', 'windUp', 'camera'],
  ...['modes', 'restart', 'help', 'pause'],
];
export function mikroMap(base = MIKRO_BASE) {
  const binds = [];
  for (let i = 0; i < 64; i++) binds.push({ ctl: 'n' + (base + i), to: 'pad' + (i + 1), where: 'break' });
  MIKRO_FOOT.forEach((to, i) => binds.push({ ctl: 'n' + (base + i), to, where: 'foot' }));
  binds.push({ ctl: 'c1', to: 'flow', where: 'break' });
  return binds;
}
export const isMikro = (name = '') => /mikro/i.test(name) && /mk ?3|mk3/i.test(name.replace(/\s+/g, ' '));
// A MIDI device we know nothing of: its notes are pads from the lowest note it plays (set with "Find my pads"), its knobs are learned.
export const midiMap = (name, base = MIKRO_BASE) => mikroMap(base);

// ---------------------------------------------------------------- MIDI messages
// bytes (an array or Uint8Array of one message) → { ctl, ch (1..16), value, raw } or null. A note on with velocity 0 is a note off.
export function parseMidi(d) {
  if (!d || d.length < 2) return null;
  const s = d[0] & 0xf0,
    ch = (d[0] & 0x0f) + 1,
    a = d[1],
    b = d.length > 2 ? d[2] : 0;
  if (s === 0x90) return { ctl: 'n' + a, ch, value: b / 127, raw: b };
  if (s === 0x80) return { ctl: 'n' + a, ch, value: 0, raw: 0 };
  if (s === 0xa0) return { ctl: 'pa' + a, ch, value: b / 127, raw: b };
  if (s === 0xb0) return { ctl: 'c' + a, ch, value: b / 127, raw: b };
  if (s === 0xd0) return { ctl: 'cp', ch, value: a / 127, raw: a };
  if (s === 0xe0) {
    const v = ((b << 7) | a) - 8192;
    return { ctl: 'pb', ch, value: v / (v < 0 ? 8192 : 8191), raw: v };
  }
  return null;
}
// A knob that sends steps: 1..63 up, 65..127 down (two's complement), and 64 + n / 64 - n (offset): → whole steps
export const relStep = (raw) => (raw === 64 || raw === 0 ? 0 : raw < 64 ? raw : raw - 128);

// ---------------------------------------------------------------- the Mapper
// const M = new Mapper(binds);  for each change: M.feed(ctl, value, where, raw) → [{ to, kind, value, down?, step?, pressure? }]
//   then M.axis('moveX'), M.held('jump') at any time. A control without a bind does nothing.
const MENU_TOO = new Set(['pause', 'modes', 'help']);
const DOWN = 0.5,
  isDown = (ctl, v) => (ctl[0] === 'n' ? v > 0 : v >= DOWN); // a note is down however softly it was hit
export class Mapper {
  constructor(binds = []) {
    this.set(binds);
  }
  set(binds) {
    this.binds = binds.filter((b) => b && b.ctl && actionOf(b.to));
    this.lead = new Set(this.binds.filter((b) => b.with).map((b) => b.with)); // controls that start a combo
    this.v = {}; // ctl → value now
    this.used = new Set(); // combo leads that made a combo while held
    this.out = {}; // `${to}` → { ctl → value } for axes and holds
    this.padOf = new Map(); // a note now down → the bind it took (its pressure goes there, its release too)
    return this;
  }
  // the binds for one control, in one place: that place's own first, '' second
  find(ctl, where, combo = null) {
    const L = this.binds.filter((b) => b.ctl === ctl && (b.with || null) === combo);
    const own = L.filter((b) => b.where === where);
    if (own.length) return own;
    return L.filter((b) => !b.where && (where !== 'menu' || MENU_TOO.has(b.to))); // in a menu only what closes it or opens another
  }
  feed(ctl, value, where = 'foot', raw = null) {
    const was = this.v[ctl] || 0,
      down = isDown(ctl, value),
      wasDown = isDown(ctl, was),
      fired = [];
    this.v[ctl] = value;
    // pressure on a note: to the pad that note started
    if (ctl.startsWith('pa')) {
      const b = this.padOf.get('n' + ctl.slice(2));
      if (b) fired.push({ to: b.to, kind: 'pad', pressure: value });
      return fired;
    }
    // a combo: this control pressed while its partner is held
    let L = [];
    if (down && !wasDown)
      for (const w of this.lead)
        if (w !== ctl && isDown(w, this.v[w] || 0)) {
          const C = this.find(ctl, where, w);
          if (C.length) {
            this.used.add(w);
            L = C;
            break;
          }
        }
    const combo = L.length > 0;
    if (!combo) L = ctl.startsWith('n') && !down && this.padOf.has(ctl) ? [this.padOf.get(ctl)] : this.find(ctl, where);
    for (const b of L) {
      const A = actionOf(b.to),
        k = A.kind;
      if (k === 'axis') {
        let v = value;
        if (/^h\d+:/.test(ctl) || /^a\d+[+-]$/.test(ctl) || ctl.startsWith('b') || ctl.startsWith('n'))
          v = down ? 1 : 0;
        if (b.inv) v = -v;
        (this.out[b.to] ||= {})[ctl] = v;
      } else if (k === 'hold') {
        (this.out[b.to] ||= {})[ctl] = combo || down ? 1 : 0;
        if (down !== wasDown || combo) fired.push({ to: b.to, kind: k, down });
      } else if (k === 'tap') {
        // a combo lead fires on its release, when it made no combo meanwhile
        if (this.lead.has(ctl) && !combo) {
          if (!down && wasDown && !this.used.has(ctl)) fired.push({ to: b.to, kind: k, down: true });
        } else if (combo || (down && !wasDown)) fired.push({ to: b.to, kind: k, down: true });
      } else if (k === 'value') {
        if (b.rel) {
          const s = relStep(raw ?? Math.round(value * 127));
          if (s) fired.push({ to: b.to, kind: k, step: b.inv ? -s : s });
        } else if (value !== was || raw !== null) fired.push({ to: b.to, kind: k, value: b.inv ? 1 - value : value });
      } else if (k === 'pad') {
        if (down && !wasDown) {
          this.padOf.set(ctl, b);
          fired.push({ to: b.to, kind: k, down: true, value });
        } else if (!down && wasDown) {
          this.padOf.delete(ctl);
          fired.push({ to: b.to, kind: k, down: false });
        }
      }
    }
    if (!down && wasDown) this.used.delete(ctl);
    return fired;
  }
  // every control of a device at once (a gamepad's whole state): only the changes go in
  feedAll(state, where) {
    const out = [];
    for (const c in state) if ((this.v[c] || 0) !== state[c]) out.push(...this.feed(c, state[c], where));
    return out;
  }
  axis(to) {
    let s = 0;
    for (const v of Object.values(this.out[to] || {})) s += v;
    return Math.max(-1, Math.min(1, s));
  }
  held(to) {
    return Object.values(this.out[to] || {}).some((v) => v);
  }
  // all axes and holds let go (a device went away, or the place changed). What is still held stays known, so that it does
  // nothing again until it is let go and pressed anew (Menu opened the pause sheet: still down, it must not close it again).
  release() {
    const fired = [];
    for (const to in this.out)
      if (ACTIONS[to]?.kind === 'hold' && this.held(to)) fired.push({ to, kind: 'hold', down: false });
    this.out = {}; // (a combo lead still held keeps its "used": its release must not fire its own tap)
    this.padOf.clear();
    return fired;
  }
}

// ---------------------------------------------------------------- learning a control
// const L = new Learner('jump', state0);  then L.see(state) with the device's whole state ({ ctl: value }) or L.midi(event)
//   → null while nothing clear happened, else the bind. An axis target wants an axis moved more than half way from where it
//   rested; a button target the first button pressed (or an axis pushed all the way, or a hat, or a note or a knob).
export class Learner {
  constructor(to, rest = {}, where = '') {
    this.to = to;
    this.where = where;
    this.kind = actionOf(to)?.kind;
    this.rest = { ...rest };
  }
  see(state) {
    let best = null,
      far = 0.5;
    for (const c in state) {
      const v = state[c],
        r = this.rest[c] ?? 0;
      if (/^a\d+[+-]$/.test(c)) continue; // the halves: the axis itself says it
      const button = !c.startsWith('a');
      if (button && v < r - 0.4) this.rest[c] = v; // held when learning began (the press that chose "Learn"), let go now: from now on it counts
      const d = button ? v - (this.rest[c] ?? 0) : Math.abs(v - r);
      if (d <= (button ? far : 0.6) || d <= far) continue;
      if (c.startsWith('b') && this.kind === 'axis') continue; // an axis is learned from an axis
      far = d;
      best = { c, v, r };
    }
    if (!best) return null;
    const { c, v, r } = best,
      b = { ctl: c, to: this.to };
    if (this.where) b.where = this.where;
    if (c.startsWith('a')) {
      if (this.kind === 'axis') {
        if (v - r < 0) b.inv = true; // he pushed it the way that means "plus": that way is plus
      } else b.ctl = c + (v - r > 0 ? '+' : '-');
    }
    return b;
  }
  // a MIDI event (parseMidi): a note or a knob or the pressure
  midi(e) {
    if (!e || (e.ctl.startsWith('n') && e.value < 0.05)) return null;
    if (e.ctl.startsWith('pa') || e.ctl === 'cp') return null; // pressure comes with a note: the note is meant
    const b = { ctl: e.ctl, to: this.to };
    if (this.where) b.where = this.where;
    if (this.kind === 'value' && e.ctl.startsWith('c') && (e.raw < 8 || e.raw > 120)) b.rel = true; // a knob that sends steps
    return b;
  }
}
// put a learned bind in: it takes the place of what that target had in that place (and what that control did there)
export function learnInto(binds, b) {
  const where = b.where || '';
  return [...binds.filter((x) => !((x.where || '') === where && (x.to === b.to || (x.ctl === b.ctl && !x.with)))), b];
}

// ---------------------------------------------------------------- keeping maps
// maps: { [device id]: { name, kind: 'gamepad' | 'midi', binds, base? } } → the file, and back (anything odd is left out)
export const MAP_FORMAT = 'nature-studio/controls@1';
export const mapFile = (maps) => ({ format: MAP_FORMAT, maps });
export function readMapFile(j) {
  const o = typeof j === 'string' ? JSON.parse(j) : j;
  if (!o || o.format !== MAP_FORMAT || typeof o.maps !== 'object') throw new Error('not a controls file');
  const maps = {};
  for (const [id, m] of Object.entries(o.maps)) {
    if (!m || !Array.isArray(m.binds)) continue;
    const binds = m.binds
      .filter((b) => b && typeof b.ctl === 'string' && /^(b|a|h|n|pa|c|cp|pb)\d*/.test(b.ctl) && actionOf(b.to))
      .map((b) => {
        const k = { ctl: b.ctl, to: b.to };
        for (const f of ['where', 'with']) if (typeof b[f] === 'string' && b[f]) k[f] = b[f];
        for (const f of ['inv', 'rel']) if (b[f]) k[f] = true;
        return k;
      });
    maps[id] = { name: String(m.name || id), kind: m.kind === 'midi' ? 'midi' : 'gamepad', binds };
    if (Number.isInteger(m.base)) maps[id].base = m.base;
  }
  return maps;
}
// a device's id for keeping its map: a gamepad's id string, a MIDI input's name (the same device keeps its map after a replug)
export const deviceKey = (kind, idOrName) => `${kind}:${String(idOrName).replace(/\s*\(\d+\)\s*$/, '')}`;
