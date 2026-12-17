// A room for playing together: who is in it, and passing on where everyone is. No sockets and no clock of its own, so the
// same file serves the dev server on this PC (tools/room-socket.mjs) and the copy on the internet (online/worker.js).
//
//   const rooms = new Rooms();   const p = rooms.enter(code, (text) => socket.send(text), (why) => socket.close());   // null: the room is full
//   p.hear(text, nowMs)          what the player's page sent;   p.leave()
//   rooms.enter(code, send, close, { id, slot, name })   somebody who was in already: the server has slept in between (online/worker.js)
//   p.quiet(nowMs)               ms since something came from him;   rooms.makeRoom(code, nowMs)   a full room shows out who has been quiet for a minute and more
//
// What a page sends:    { t: 'hi', name }         once, first
//                       { t: 's', s: [...] }      where I am (js/net/pose-code.js), about 15 times a second; s: null = not on foot just now
//                       { t: 'b', b: [...] }      a breakdance battle (js/net/battle-rules.js): the host's state, an ask, a move hit; the same short
//                                                 words and numbers as a pose, never null; passed on as it is, nothing of it is kept here
//                       'ping'                    now and then while it has nothing to say, so that the line stays open; it gets 'pong'
// What a page gets:     { t: 'you', id, slot, all: [{ id, name, slot, s }] }    { t: 'in', id, name, slot }    { t: 's', id, s }    { t: 'b', id, b }    { t: 'out', id }
// Nothing is kept after the last one has left. A page that sends nonsense, too much or too often is shown out.
export const LIMIT = { players: 8, rooms: 50, name: 18, text: 1200, numbers: 64, rate: 40, strikes: 20, quiet: 60000 };
export const ROOM_CODE = /^[a-z0-9]{4,16}$/;
// a name as it may be shown: letters, digits, a few signs; never empty
export const cleanName = (n) =>
  String(n ?? '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N} ._'-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LIMIT.name) || 'Somebody';
// place, speed, pose: numbers, short words and nulls, nothing nested
const good = (s) =>
  s === null ||
  (Array.isArray(s) &&
    s.length <= LIMIT.numbers &&
    s.every(
      (v) =>
        v === null ||
        (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e7) ||
        (typeof v === 'string' && /^[\w-]{0,40}$/.test(v)),
    ));

export class Rooms {
  constructor() {
    this.rooms = new Map();
  }
  enter(code, send, close, back = null) {
    if (!ROOM_CODE.test(code)) return null;
    let R = this.rooms.get(code);
    if (!R) {
      if (this.rooms.size >= LIMIT.rooms) return null;
      this.rooms.set(code, (R = { next: 1, players: new Map() }));
    }
    if (R.players.size >= LIMIT.players) return null;
    if (back) R.next = Math.max(R.next, back.id + 1);
    const taken = new Set([...R.players.values()].map((p) => p.slot));
    let slot = 0;
    while (taken.has(slot)) slot++;
    const me = {
      id: back?.id ?? R.next++,
      slot: back?.slot ?? slot,
      name: back?.name ?? null,
      s: null,
      send,
      close,
      heard: 0,
      since: 0,
      last: null,
      strikes: 0,
      gone: false,
    };
    me.quiet = (now) => (me.last === null ? 0 : now - me.last);
    R.players.set(me.id, me);
    const tell = (o) => {
      const text = JSON.stringify(o);
      for (const p of R.players.values()) if (p !== me && p.name) p.send(text);
    };
    me.leave = () => {
      if (me.gone) return;
      me.gone = true;
      R.players.delete(me.id);
      if (me.name) tell({ t: 'out', id: me.id });
      if (!R.players.size) this.rooms.delete(code);
    };
    const strike = () => {
      if (++me.strikes > LIMIT.strikes) {
        me.leave();
        close('too much nonsense');
      }
    };
    me.hear = (text, now) => {
      if (me.gone) return;
      if (typeof text !== 'string' || text.length > LIMIT.text) return strike();
      me.last = now;
      if (text === 'ping') return send('pong');
      if (now - me.since > 1000) {
        me.since = now;
        me.heard = 0;
      }
      if (++me.heard > LIMIT.rate) return strike();
      let m;
      try {
        m = JSON.parse(text);
      } catch {
        return strike();
      }
      if (!m || typeof m !== 'object') return strike();
      if (m.t === 'hi') {
        const first = !me.name;
        me.name = cleanName(m.name);
        if (first)
          me.send(
            JSON.stringify({
              t: 'you',
              id: me.id,
              slot: me.slot,
              all: [...R.players.values()]
                .filter((p) => p !== me && p.name)
                .map((p) => ({ id: p.id, name: p.name, slot: p.slot, s: p.s })),
            }),
          );
        tell({ t: 'in', id: me.id, name: me.name, slot: me.slot });
        return;
      }
      if (m.t === 's' && me.name && good(m.s)) {
        me.s = m.s;
        tell({ t: 's', id: me.id, s: m.s });
        return;
      }
      if (m.t === 'b' && me.name && Array.isArray(m.b) && m.b.length && good(m.b)) {
        tell({ t: 'b', id: me.id, b: m.b });
        return;
      }
      strike();
    };
    return me;
  }
  // somebody is at the door of a full room: a telephone that went out of reach without a word does not keep a place for ever
  makeRoom(code, now, quiet = (p) => p.quiet(now)) {
    const R = this.rooms.get(code);
    if (!R || R.players.size < LIMIT.players) return;
    const p = [...R.players.values()].sort((a, b) => quiet(b) - quiet(a))[0];
    if (quiet(p) < LIMIT.quiet) return;
    p.leave();
    p.close('gone quiet');
  }
}
