// The dance instrument: a grid of pads (a Maschine Mikro MK3, or any MIDI pads) played like an instrument, and what he dances from it.
// Rules only: no DOM, no MIDI, runs in plain node. js/move/devices/devices-page.js feeds it the pads and hands what comes out to
// breakdance mode (js/move/break-mode.js), which puts it in the intent like a tap on the menu (so tapes and other players see it).
//
//   const I = new Instrument(sortMoves(book));       the moves by category (js/move/break-kinds.js)
//   I.press(pad, velocity, beat) → [commands]        pad 1..64 (1 = bottom left of the first page), velocity 0..1, beat = the beat count now
//   I.lift(pad, beat), I.pressure(pad, value)        → [commands]
//   I.tick(beat)                                     → [commands] that waited for the beat (quantize on)
//   I.lights({ now, next, queue })                   → 16 numbers for the pads of the page shown: 0 off, 1 a move, 2 on his way or waiting, 3 the one he is in
// A command: { ask: move id, energy 0..1, hold, quick }   do that move (quick: two pads together, the second comes in quickly)
//            { hold: true | false }                     keep doing the move he is in, or flow on as the menu does
//            { energy: 0..1 }                           how hard, while a pad is pressed harder
//
// The pads: four rows, bottom up toprock, footwork, power, freezes (PLAY.rows); in each row the moves of that category from the left,
// four to a page. The next page (bankNext, or the pads 16 notes higher) shows the next four of each row.
// A pad held = he keeps doing that move (a freeze stays, a power move goes round); let go = he flows on as from the menu.
// How hard it is hit = how hard and fast he does it, in the three paces the moves already have (js/move/break.js BREAK.pace).
// (break-kinds.js is not imported: breakdance's files load with its mode only. The kinds come in with their labels.)

export const PLAY = {
  rows: ['top', 'floor', 'power', 'freeze'], // the categories of the rows of pads, bottom up
  perRow: 4, // pads in a row
  chord: 0.07, // s: two pads within this are pressed together
  late: 0.22, // beats: with quantize on, a press this soon after a beat still goes at once
  bpm: [70, 160], // the tempo knob goes between these
  flowDefault: 0.5, // the touch strip in the middle = the transitions as the menu makes them
};

export class Instrument {
  constructor(kinds = [], o = {}) {
    this.kinds = kinds;
    this.rows = o.rows || PLAY.rows;
    this.bank = 0;
    this.quantize = false;
    this.held = new Map(); // pad → { id, at }
    this.last = null; // the move last asked for, and by which pad
    this.lastAt = -1e9;
    this.waiting = []; // { cmd, at } quantized presses
    this.energy = 0;
  }
  movesOf(row) {
    return this.kinds.find((K) => K.id === this.rows[row])?.moves || [];
  }
  // how many pages the rows need
  pages() {
    let n = 1;
    for (let r = 0; r < this.rows.length; r++) n = Math.max(n, Math.ceil(this.movesOf(r).length / PLAY.perRow));
    return n;
  }
  // the move of a pad (1..64) on the page shown, or null
  moveAt(pad) {
    const i = pad - 1,
      page = Math.floor(i / 16) + this.bank,
      k = i % 16,
      row = Math.floor(k / PLAY.perRow),
      col = k % PLAY.perRow;
    if (row >= this.rows.length) return null;
    return this.movesOf(row)[page * PLAY.perRow + col]?.id || null;
  }
  rowOf(pad) {
    return Math.floor(((pad - 1) % 16) / PLAY.perRow);
  }
  turnPage(by) {
    const n = this.pages();
    this.bank = (((this.bank + by) % n) + n) % n;
    return this.bank;
  }
  press(pad, velocity = 0.6, beat = null, now = 0) {
    const id = this.moveAt(pad);
    if (!id) return [];
    const quick = now - this.lastAt < PLAY.chord && [...this.held.values()].some((h) => h.at > now - PLAY.chord);
    this.held.set(pad, { id, at: now });
    this.lastAt = now;
    this.energy = velocity;
    this.last = { id, pad };
    const cmd = { ask: id, energy: velocity, hold: true, quick };
    if (this.quantize && beat !== null && beat - Math.floor(beat) > PLAY.late && !quick) {
      this.waiting.push({ cmd, at: Math.ceil(beat) });
      return [];
    }
    return [cmd];
  }
  lift(pad) {
    const h = this.held.get(pad);
    this.held.delete(pad);
    if (!h) return [];
    // still held: another pad of the same move, or the one that is to come
    if (this.last && [...this.held.values()].some((x) => x.id === this.last.id)) return [];
    if (this.last?.pad === pad) return [{ hold: false }];
    return [];
  }
  pressure(pad, value) {
    if (!this.held.has(pad) || this.last?.pad !== pad) return [];
    const e = Math.max(this.energy, value); // pressed harder: more, never less than the hit itself
    if (e < this.energy + 0.03) return [];
    this.energy = e;
    return [{ energy: e }];
  }
  tick(beat) {
    const out = [];
    this.waiting = this.waiting.filter((w) => {
      if (beat < w.at) return true;
      out.push({ ...w.cmd, hold: this.held.size > 0 });
      return false;
    });
    return out;
  }
  lights({ now = '', next = '', queue = [] } = {}) {
    const out = [];
    for (let p = 1; p <= 16; p++) {
      const id = this.moveAt(p);
      out.push(!id ? 0 : id === now ? 3 : id === next || queue.includes(id) ? 2 : 1);
    }
    return out;
  }
  // what the grid shows: rows bottom up, with the names (for the screen and the help card)
  grid() {
    const out = [];
    for (let r = 0; r < this.rows.length; r++) {
      const K = this.kinds.find((k) => k.id === this.rows[r]);
      const row = { kind: this.rows[r], label: K?.label || this.rows[r], pads: [] };
      for (let c = 0; c < PLAY.perRow; c++) {
        const pad = r * PLAY.perRow + c + 1,
          id = this.moveAt(pad),
          M = id && this.movesOf(r).find((m) => m.id === id);
        row.pads.push({ pad, id, name: M ? M.short || M.label : '' });
      }
      out.push(row);
    }
    return out;
  }
}

// velocity (0..1) → the pace of a move (0, 1, 2 of js/move/break.js BREAK.pace): soft, middle, hard
export const paceOf = (e) => (e >= 0.78 ? 2 : e >= 0.45 ? 1 : 0);
// the tempo knob: a step of the encoder is one beat a minute; held in PLAY.bpm
export const stepTempo = (bpm, step) => Math.max(PLAY.bpm[0], Math.min(PLAY.bpm[1], Math.round(bpm + step)));
// a knob that sends an absolute value (0..1) for the tempo
export const tempoOf = (v) => Math.round(PLAY.bpm[0] + v * (PLAY.bpm[1] - PLAY.bpm[0]));
// what the pads show on the device: the level of each pad → the velocity of the note sent back (the device's own colour for that pad,
// at this brightness; set "LED on for MIDI In" for the pads in the Controller Editor). An experiment: change the numbers here.
export const LED = [0, 12, 60, 127];
