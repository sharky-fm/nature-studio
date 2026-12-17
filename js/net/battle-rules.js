// Breakdance battles, the rules: the cypher, who is in it, whose turn it is and for how long, the votes and the result. No DOM, no
// three; runs in node (tests/battle.test.mjs). The page around it is js/net/battle.js; the room carries it as { t: 'b', b: [...] }.
//
//   const C = new Cypher({ send: (row) => ..., now: () => ms });   C.ears.add(() => redraw)
//   the room:  C.you(me, [{ id, name }])   C.in(id, name)   C.out(id)   C.heard(from, row)   C.lost()   C.off()
//   actions:   C.open({ site, x, z, rounds, secs, solo, ghost })   C.join()   C.quit()   C.set(rounds, secs)   C.go()   C.vote(pick)   C.again()   C.close()
//   C.tick()   often (the page: every frame); only the host moves the battle on
//   C.hit(i, { id, set, held, rounds }, turn, n)   the dancer: a move he hit in his turn (i = its number in the turn; sent again when it is over, with how long)
//   C.s        the state: { phase, n, seq, host, site, x, z, r, rounds, secs, dancer, round, turn, turns, ends, dancers, away, votes, solo, forfeit }
//   C.tally()  → { counts: Map, winners: [ids], tie }      C.left()  s to the end of the turn or the vote      C.hitsOf(id) → his moves
//
// One page is the HOST: whoever opened the cypher. It alone moves the battle on and tells the others the whole state (a row of at most
// 64 numbers and short words, what server/room.js lets through), at every change and every 2 s. The others ask it for what they do
// ('ask' rows). Its clock is the only one: a row says how many ms are left, and each page counts down on its own clock from there.
// When the host leaves, the one with the lowest number in the room takes over from the last row he heard. A dancer who drops out
// is away for 20 s: his turn is passed over, and when somebody of his name comes in again (a page that reconnects gets a new number)
// he has his place back; after that he is out. Moves (hits) go from the dancer to everybody directly, with the number of the battle and the turn.
export const BATTLE = {
  r: 3.2, // m: the circle
  cue: 3, // s at the start of a turn: to the middle, the beat comes in
  vote: 40, // s for the vote at most; it ends sooner when everybody has voted
  grace: 20, // s a dancer who lost his line keeps his place
  refresh: 2, // s between two rows of the host while nothing changes
  rounds: [1, 2, 3],
  secs: [30, 45, 60],
  dancers: 8,
};
export const GHOST = 999999; // the recorded run of a practice battle: never a number of the room
export const PHASES = ['off', 'ring', 'turn', 'vote', 'result'];
const r2 = (v) => Math.round(v * 100) / 100,
  int = (v) => Number.isInteger(v),
  word = (v) => typeof v === 'string' && /^[\w-]{0,40}$/.test(v);

const fresh = () => ({
  phase: 'off',
  n: 0,
  seq: 0,
  host: 0,
  site: '',
  x: 0,
  z: 0,
  r: BATTLE.r,
  rounds: 2,
  secs: 30,
  dancer: 0,
  round: 0,
  turn: 0,
  turns: 0,
  ends: 0,
  dancers: [],
  away: new Map(),
  votes: new Map(),
  solo: false,
  forfeit: false,
});

export class Cypher {
  constructor({ send = () => {}, now = () => Date.now() } = {}) {
    this.send = send;
    this.now = now;
    this.me = 0;
    this.crowd = new Map(); // id → name, me too
    this.names = new Map(); // every number ever seen → its name (to know a dancer again after a reconnect)
    this.at = () => true; // is he there to vote (the page: at the place of the battle)
    this.hits = new Map(); // `${turn}` → { dancer, list: [{ id, set, held, rounds }] }
    this.ears = new Set();
    this.sent = -1e9;
    this.s = fresh();
  }
  get host() {
    return this.s.phase !== 'off' && this.s.host === this.me;
  }
  get on() {
    return this.s.phase !== 'off';
  }
  changed() {
    for (const fn of this.ears) fn(this);
  }
  // ---------------------------------------------------------------- the room
  you(me, all = [], name = this.names.get(this.me) || '') {
    const was = this.me;
    this.me = me;
    this.crowd = new Map([[me, name]]);
    for (const p of all) this.crowd.set(p.id, p.name);
    for (const [id, name] of this.crowd) this.names.set(id, name);
    const s = this.s;
    if (!s.solo && s.phase !== 'off' && !this.crowd.has(s.host)) {
      const mine = was && s.host === was;
      if (was) this.swap(was, me); // me, with my old number: in the dancers, the votes, the moves
      if (this.crowd.size === 1) {
        s.host = me; // nobody else is there: it is mine
        this.tell();
      } else if (mine) s.host = 0; // the one with the lowest number has taken over, and tells me how it stands (he hears me come in)
    } else if (was && was !== me) this.swap(was, me);
    this.changed();
  }
  in(id, name) {
    this.crowd.set(id, name);
    this.names.set(id, name);
    const s = this.s;
    if (s.phase === 'off' || s.solo) return this.changed();
    // somebody of the name of a dancer who is away: that is him again
    const old = [...s.away.keys()].find((d) => this.names.get(d) === name);
    if (old !== undefined) this.swap(old, id);
    for (const H of this.hits.values())
      if (H.dancer !== id && !this.crowd.has(H.dancer) && this.names.get(H.dancer) === name) H.dancer = id; // the host told me already
    if (this.host) this.tell();
    this.changed();
  }
  out(id) {
    this.crowd.delete(id);
    const s = this.s;
    if (s.phase === 'off' || s.solo) return this.changed();
    if (id === s.host) {
      const next = Math.min(...this.crowd.keys());
      s.host = next;
      if (next === this.me) s.seq++;
    }
    if (this.host) {
      if (s.dancers.includes(id)) {
        if (s.phase === 'ring') this.drop(id);
        else this.away(id);
      }
      if (s.votes.has(id)) s.votes.delete(id);
      this.tell();
    }
    this.changed();
  }
  lost() {
    // the line is gone: the room forgets me, I keep the battle until the host tells me more
    this.crowd = new Map([[this.me, this.names.get(this.me) || '']]);
    this.changed();
  }
  off() {
    // out of the room: no battle with the others any more (a practice goes on)
    if (!this.s.solo) this.reset();
    this.crowd = new Map([[this.me, this.names.get(this.me) || '']]);
    this.changed();
  }
  reset() {
    const n = this.s.n;
    this.s = fresh();
    this.s.n = n;
    this.hits.clear();
  }
  // his number changed (a reconnect): in the dancers, the votes and the moves
  swap(old, id) {
    const s = this.s,
      i = s.dancers.indexOf(old);
    if (i >= 0) s.dancers[i] = id;
    if (s.dancer === old) s.dancer = id;
    if (s.host === old) s.host = id;
    s.away.delete(old);
    if (s.votes.has(old)) {
      s.votes.set(id, s.votes.get(old));
      s.votes.delete(old);
    }
    for (const [v, p] of s.votes) if (p === old) s.votes.set(v, id);
    for (const H of this.hits.values()) if (H.dancer === old) H.dancer = id;
  }
  // ---------------------------------------------------------------- what comes from the others
  heard(from, row) {
    if (!Array.isArray(row) || !row.length) return;
    const k = row[0];
    if (k === 'st') return this.take(from, row);
    if (k === 'hit') return this.took(from, row);
    if (k === 'ask' && this.host) return this.asked(from, row[1], row[2], row[3]);
  }
  take(from, a) {
    const st = readRow(a);
    if (!st || st.host !== from) return;
    const s = this.s,
      now = this.now();
    if (s.phase !== 'off' && !s.solo && s.host !== st.host && this.crowd.has(s.host) && s.host < st.host) return; // two opened one at once: the lower number's counts
    if (s.host === st.host && st.seq <= s.seq && s.n === st.n) return; // old news
    if (s.solo && s.phase !== 'off') return; // I am at a practice of my own
    if (st.n !== s.n) this.hits.clear();
    const ends = now + st.left;
    st.ends =
      s.phase === st.phase && s.turn === st.turn && s.n === st.n && Math.abs(ends - s.ends) < 250 ? s.ends : ends; // the time on the way, not a jump each row
    const away = new Map();
    for (const d of st.away) away.set(d, s.away.get(d) ?? now);
    st.away = away;
    this.s = st;
    this.changed();
  }
  took(from, a) {
    const [, n, turn, i, id, set, ds, rounds] = a;
    if (n !== this.s.n || !int(turn) || !int(i) || i < 0 || i > 200 || !word(id) || !id) return;
    this.store(from, turn, i, {
      id,
      set: set ? 1 : 0,
      held: Math.max(0, +ds || 0) / 10,
      rounds: Math.max(0, +rounds || 0),
    });
  }
  store(dancer, turn, i, h) {
    const H = this.hits.get(turn) || { dancer, list: [] };
    if (H.dancer !== dancer) return;
    this.hits.set(turn, H);
    H.list[i] = h;
    this.changed();
  }
  asked(from, what, a, b) {
    const s = this.s,
      now = this.now();
    if (what === 'in') this.joinBy(from);
    else if (what === 'out') {
      if (s.dancers.includes(from)) this.drop(from, now);
    } else if (what === 'vote') this.voteBy(from, a);
    else if (what === 'go') {
      if (s.dancers.includes(from)) this.start(now);
    } else return;
    this.tell();
    this.changed();
  }
  // ---------------------------------------------------------------- what I do
  open({ site = '', x = 0, z = 0, rounds = 2, secs = 30, solo = false, ghost = false } = {}) {
    if (!solo && this.on && !this.s.solo && !this.host && this.crowd.has(this.s.host)) return this.join(); // there is one already
    const n = this.s.n + 1;
    this.hits.clear();
    this.s = fresh();
    Object.assign(this.s, {
      n,
      phase: 'ring',
      host: this.me,
      site,
      x: r2(x),
      z: r2(z),
      solo,
      dancers: [this.me, ...(ghost ? [GHOST] : [])],
    });
    this.set(rounds, secs);
    this.tell();
    this.changed();
  }
  join() {
    this.act('in');
  }
  quit() {
    if (this.s.solo) return this.close();
    this.act('out');
  }
  go() {
    this.act('go');
  }
  vote(pick) {
    this.act('vote', pick);
  }
  act(what, a = null) {
    if (this.s.phase === 'off') return;
    if (this.host) this.asked(this.me, what, a);
    else this.send(['ask', what, a]);
  }
  set(rounds, secs) {
    const s = this.s;
    if (!this.host || s.phase !== 'ring') return;
    if (BATTLE.rounds.includes(rounds)) s.rounds = rounds;
    if (BATTLE.secs.includes(secs)) s.secs = secs;
    this.tell();
    this.changed();
  }
  again() {
    const s = this.s;
    if (!this.host || s.phase !== 'result') return;
    const keep = s.dancers.filter((d) => !s.away.has(d));
    this.open({ site: s.site, x: s.x, z: s.z, rounds: s.rounds, secs: s.secs, solo: s.solo });
    this.s.dancers = keep;
    this.tell();
    this.changed();
  }
  // the host ends it for everybody; anybody else steps out of the cypher
  close() {
    if (this.s.phase === 'off') return;
    if (!this.host) return this.act('out');
    this.s.phase = 'off';
    this.tell();
    this.reset();
    this.changed();
  }
  hit(i, h, turn = this.s.turn, n = this.s.n) {
    const s = this.s;
    if (n !== s.n || (turn === s.turn && (s.phase !== 'turn' || s.dancer !== this.me))) return; // the last word on a move may come just after the turn
    const held = Math.round(Math.min(600, h.held || 0) * 10),
      rounds = Math.min(999, Math.round(h.rounds || 0));
    this.store(this.me, turn, i, { id: h.id, set: h.set ? 1 : 0, held: held / 10, rounds });
    if (!s.solo) this.send(['hit', s.n, turn, i, h.id, h.set ? 1 : 0, held, rounds]);
  }
  // the recorded run's moves, in a practice
  ghostHit(i, h) {
    if (this.s.dancer === GHOST) this.store(GHOST, this.s.turn, i, h);
  }
  // ---------------------------------------------------------------- the host
  joinBy(id) {
    const s = this.s;
    if (s.phase !== 'ring' || s.dancers.includes(id) || s.dancers.length >= BATTLE.dancers) return;
    s.dancers.push(id);
  }
  start(now = this.now()) {
    const s = this.s;
    if (s.phase !== 'ring' || !s.dancers.length || (!s.solo && s.dancers.length < 2)) return;
    this.begin(this.plan()[0], 0, now);
  }
  plan() {
    const P = [];
    for (let r = 1; r <= this.s.rounds; r++) for (const d of this.s.dancers) P.push([d, r]);
    return P;
  }
  begin([d, r], i, now) {
    const s = this.s;
    Object.assign(s, {
      phase: 'turn',
      dancer: d,
      round: r,
      turn: i + 1,
      turns: this.plan().length,
      ends: now + (BATTLE.cue + s.secs) * 1000,
    });
  }
  advance(now) {
    const s = this.s,
      P = this.plan(),
      p = P.findIndex(([d, r]) => d === s.dancer && r === s.round);
    for (let i = p + 1; i < P.length; i++) if (!s.away.has(P[i][0])) return this.begin(P[i], i, now);
    this.toVote(now);
  }
  toVote(now) {
    const s = this.s;
    s.dancer = 0;
    if (s.solo) return this.toResult();
    if (s.dancers.length < 2) return this.toResult(true);
    s.phase = 'vote';
    s.votes = new Map();
    s.ends = now + BATTLE.vote * 1000;
  }
  toResult(forfeit = false) {
    const s = this.s;
    s.phase = 'result';
    s.dancer = 0;
    s.ends = 0;
    s.forfeit = forfeit;
  }
  away(id, now = this.now()) {
    const s = this.s;
    s.away.set(id, now);
    if (s.phase === 'turn' && s.dancer === id) this.advance(now);
  }
  drop(id, now = this.now()) {
    const s = this.s;
    if (s.phase === 'turn' && s.dancer === id) this.advance(now);
    s.dancers = s.dancers.filter((d) => d !== id);
    s.away.delete(id);
    if (s.phase === 'turn') {
      const P = this.plan();
      s.turn = P.findIndex(([d, r]) => d === s.dancer && r === s.round) + 1;
      s.turns = P.length;
    } // turn 5 of 6 is turn 3 of 4 now
    s.votes.delete(id);
    for (const [v, p] of s.votes) if (p === id) s.votes.delete(v);
    if (!s.solo && (s.phase === 'turn' || s.phase === 'vote') && s.dancers.length < 2) this.toResult(true);
    if (s.phase === 'ring' && !s.dancers.length) s.phase = 'off';
  }
  voteBy(voter, pick) {
    const s = this.s;
    if (s.phase !== 'vote' || !this.crowd.has(voter) || voter === pick) return;
    if (pick !== 0 && !s.dancers.includes(pick)) return;
    s.votes.set(voter, pick);
    if (this.allVoted()) this.toResult();
  }
  allVoted() {
    const who = [...this.crowd.keys()].filter((id) => this.at(id));
    return who.length > 0 && who.every((id) => this.s.votes.has(id));
  }
  tick(now = this.now()) {
    const s = this.s;
    if (!this.host) return;
    let moved = false;
    for (const [id, t] of s.away)
      if (now - t > BATTLE.grace * 1000) {
        this.drop(id, now);
        moved = true;
      }
    if (s.phase === 'turn' && now >= s.ends) {
      this.advance(now);
      moved = true;
    } else if (s.phase === 'vote' && (now >= s.ends || this.allVoted())) {
      this.toResult();
      moved = true;
    }
    if (moved) {
      this.tell(now);
      this.changed();
    } else if (now - this.sent > BATTLE.refresh * 1000 && s.phase !== 'off' && !s.solo) this.tell(now);
  }
  tell(now = this.now()) {
    if (!this.host && this.s.phase !== 'off') return;
    this.s.seq++;
    this.sent = now;
    if (!this.s.solo) this.send(this.row(now));
  }
  row(now = this.now()) {
    const s = this.s,
      votes = [...s.votes].flat();
    return [
      'st',
      s.seq,
      PHASES.indexOf(s.phase),
      s.n,
      s.host,
      s.site,
      s.x,
      s.z,
      s.r,
      s.rounds,
      s.secs,
      s.dancer,
      s.round,
      s.turn,
      s.turns,
      Math.max(0, Math.round(s.ends ? s.ends - now : 0)),
      +s.forfeit,
      s.dancers.length,
      ...s.dancers.map((d) => (s.away.has(d) ? -d : d)),
      votes.length / 2,
      ...votes,
    ];
  }
  // ---------------------------------------------------------------- what is shown
  left(now = this.now()) {
    return Math.max(0, (this.s.ends - now) / 1000);
  }
  // s since the dancer's turn began (the beat runs on it), and whether the cue is still on
  since(now = this.now()) {
    return BATTLE.cue + this.s.secs - this.left(now);
  }
  tally() {
    const s = this.s,
      counts = new Map(s.dancers.map((d) => [d, 0]));
    for (const p of s.votes.values()) if (counts.has(p)) counts.set(p, counts.get(p) + 1);
    if (s.forfeit) {
      const w = s.dancers.filter((d) => !s.away.has(d));
      return { counts, winners: w, tie: w.length !== 1 };
    }
    const top = Math.max(0, ...counts.values()),
      winners = top ? [...counts].filter(([, c]) => c === top).map(([d]) => d) : [];
    return { counts, winners, tie: winners.length !== 1 };
  }
  hitsOf(id) {
    return [...this.hits.entries()]
      .sort((a, b) => a[0] - b[0])
      .filter(([, H]) => H.dancer === id)
      .flatMap(([, H]) => H.list.filter(Boolean));
  }
  nameOf(id) {
    return id === GHOST ? 'Your ghost' : this.names.get(id) || this.crowd.get(id) || 'Somebody';
  }
}

// a row of the host → the state, or null when it is not one
export function readRow(a) {
  if (!Array.isArray(a) || a[0] !== 'st' || a.length < 19 || a.length > 64) return null;
  const nums = a.filter((v, i) => i !== 0 && i !== 5);
  if (!nums.every((v) => Number.isFinite(v)) || !word(a[5])) return null;
  const [, seq, ph, n, host, site, x, z, r, rounds, secs, dancer, round, turn, turns, left, forfeit, nd] = a;
  if (!PHASES[ph] || !int(nd) || nd < 0 || nd > BATTLE.dancers || a.length < 19 + nd) return null;
  const ds = a.slice(18, 18 + nd),
    nv = a[18 + nd];
  if (!int(nv) || nv < 0 || a.length !== 19 + nd + nv * 2) return null;
  const votes = new Map();
  for (let i = 0; i < nv; i++) votes.set(a[19 + nd + i * 2], a[20 + nd + i * 2]);
  return {
    phase: PHASES[ph],
    n,
    seq,
    host,
    site,
    x,
    z,
    r,
    rounds,
    secs,
    dancer,
    round,
    turn,
    turns,
    left: Math.max(0, Math.min(600000, left)),
    ends: 0,
    forfeit: !!forfeit,
    dancers: ds.map(Math.abs),
    away: ds.filter((d) => d < 0).map(Math.abs),
    votes,
    solo: false,
  };
}
