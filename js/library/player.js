// The Move Library's player: which move is on and at what moment, how fast, round again or not, the mirror, and a chain of
// moves played one after the other. Only time: no pose, no page; runs in node. The figure reads `now` after each tick
// (js/library/pose.js for recorded moves, js/anim/library.js in the app) and blends whenever `now.key` changes.
//
//   const P = new Player();   P.play(move);   P.tick(dt) 60 times a second
//   P.pause(on)  P.scrub(share 0..1)  P.step(frames)  P.speed = 0.5  P.loop = false  P.mirror = true
//   P.add(move)  P.drop(i)  P.clear()  P.playChain()          the chain: each move once, in order, blended; round again when loop is on
//   P.now → { move, t (s, in the move), u (share of it), key, mirror, chain: index in the chain or -1, ended }
// A move is anything with { id, dur (s), loop }: the Move Library's (js/library/catalogue.js).

export const PLAY = {
  speeds: [0.25, 0.5, 1, 1.5, 2], // the speeds that can be chosen
  hz: 30, // frames a second, for step(): one press, one frame
  inChain: 2, // s: a move that goes round by itself is played this long in a chain, at the least once round
};

export class Player {
  constructor() {
    this.move = null;
    this.t = 0;
    this.speed = 1;
    this.loop = true;
    this.mirror = false;
    this.paused = false;
    this.ended = false;
    this.chain = [];
    this.at = -1; // where in the chain, or -1: one move by itself
    this.n = 0; // goes up whenever the move starts again from its beginning: the figure blends then
  }
  get now() {
    const M = this.move,
      t = this.clipT;
    return {
      move: M,
      t,
      u: M ? Math.min(1, t / M.dur) : 0,
      key: M ? `${M.id}#${this.n}${this.mirror ? '~' : ''}` : '',
      mirror: this.mirror,
      chain: this.at,
      ended: this.ended,
      paused: this.paused,
    };
  }
  play(move, from = 0) {
    this.move = move;
    this.t = Math.max(0, Math.min(from, move ? move.dur : 0));
    this.n++;
    this.at = -1;
    this.paused = this.ended = false;
    return this;
  }
  pause(on = !this.paused) {
    this.paused = !!on;
    if (!on && this.ended) {
      this.ended = false;
      if (this.at >= 0) this.go(0);
      else this.play(this.move);
    }
    return this.paused;
  }
  // to a share of the move; it stays where it is put
  scrub(u) {
    if (!this.move) return;
    this.paused = true;
    this.ended = false;
    this.t = Math.max(0, Math.min(1, u)) * this.move.dur;
  }
  step(frames = 1) {
    if (!this.move) return;
    this.paused = true;
    this.ended = false;
    this.t = Math.max(0, Math.min(this.move.dur, this.t + frames / PLAY.hz));
  }
  // ---- the chain
  add(move) {
    this.chain.push(move);
    return this.chain.length;
  }
  drop(i) {
    this.chain.splice(i, 1);
    if (this.at >= this.chain.length) this.at = -1;
  }
  clear() {
    this.chain.length = 0;
    this.at = -1;
  }
  playChain() {
    if (!this.chain.length) return false;
    this.go(0);
    return true;
  }
  go(i) {
    this.move = this.chain[i];
    this.at = i;
    this.t = 0;
    this.n++;
    this.paused = this.ended = false;
  }
  // how long a move lasts here: in a chain a move that goes round by itself is given a little time
  span(M) {
    return this.at >= 0 && M.loop ? Math.max(M.dur, Math.ceil(PLAY.inChain / M.dur) * M.dur) : M.dur;
  }
  tick(dt) {
    const M = this.move;
    if (!M || this.paused) return;
    this.t += dt * this.speed;
    const T = this.span(M);
    if (this.t < T) return;
    if (this.at >= 0) {
      // the next one of the chain, or round again, or stay at the end of the last
      if (this.at + 1 < this.chain.length) return this.go(this.at + 1);
      if (this.loop) return this.go(0);
      this.t = M.dur;
      this.paused = this.ended = true;
      return;
    }
    if (M.loop && this.loop)
      this.t %= M.dur; // round by itself: no new start, nothing to blend
    else if (this.loop) {
      this.t = 0;
      this.n++; // from the beginning again: blended
    } else {
      this.t = M.dur;
      this.paused = this.ended = true;
    }
  }
  // the time in the move's own clip: a move that goes round by itself does so also while it is given longer in a chain
  get clipT() {
    const M = this.move;
    return M?.loop && this.t >= M.dur ? this.t % M.dur : this.t;
  }
}
