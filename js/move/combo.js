// The parkour combo: the names of the moves of one chain, one after the other, and whether the last landing was clean.
// Pure: no DOM, no three.js. It listens to the events of the rules (js/move/events.js) and only remembers; the play screen
// (js/move/play-hud.js) shows it and js/audio.js rings for it. The score stays the flow score of js/parkour.js (Flow): a recorded
// run has to score what it scored.
//
//   const combo = new Combo(rules.events);    combo.trail → ['Kong vault', 'Tic-tac', 'Cat leap'], combo.clean → s since a clean landing
//   moveName('vault', 'kong') → 'Kong vault'
//
// A chain: the moves while the flow chain lasts (it breaks after about a second standing still, or on a hard landing).
// Clean: down on the feet, stuck, rolled, or on a small top (precision), with no stumble.
import { MOVE_NAMES } from '../parkour.js';

// the name of each kind of a family, for the callouts (the family is MOVE_NAMES of js/parkour.js)
export const STYLE_NAMES = {
  hurdle: 'Hurdle',
  step: 'Step vault',
  speed: 'Speed vault',
  kong: 'Kong vault',
  divekong: 'Dive kong',
  dash: 'Dash vault',
  lazy: 'Lazy vault',
  reverse: 'Reverse vault',
  palm: 'Palm spin',
  wallspin: 'Wall spin',
  underbar: 'Underbar',
  tictac: 'Tic-tac',
  wallflip: 'Wall flip',
  wallrun: 'Wall run', // along a wall, two or three steps on its face
  wallup: 'Wall run up', // up the face of a wall and over its top
  catleap: 'Cat leap',
  dive: 'Dive roll',
  drop: 'Drop roll',
};
export const moveName = (m, style = null) => STYLE_NAMES[style] || MOVE_NAMES[m] || m;

const KEEP = 6, // names kept of one chain
  CLEAN = ['feet', 'stuck', 'roll', 'net'];

export class Combo {
  constructor(events = null) {
    this.reset();
    if (events) events.on('*', (e) => this.hear(e));
  }
  reset() {
    this.trail = []; // the names of this chain, the last KEEP of them
    this.count = 0; // moves in this chain
    this.best = 0; // the longest chain since the reset
    this.kinds = new Set(); // how many different moves are in it: a chain of different moves is the better one
    this.clean = -1; // 0 at a clean landing, then counts up (s); -1: none yet
    this.dirty = -1; // the same for a hard one
  }
  hear(e) {
    if (e.type === 'move') {
      const name = moveName(e.m, e.style);
      if (e.chain <= 1) {
        this.trail = [];
        this.count = 0;
        this.kinds.clear();
      }
      this.count = e.chain;
      this.kinds.add(name);
      this.trail.push(name);
      if (this.trail.length > KEEP) this.trail.shift();
      this.best = Math.max(this.best, this.count);
    } else if (e.type === 'land') {
      if (CLEAN.includes(e.how)) this.clean = 0;
      else if (e.how === 'hard') {
        this.dirty = 0;
        this.clean = -1;
        this.trail = [];
        this.count = 0;
        this.kinds.clear();
      }
    }
  }
  // dt s; chain: the flow chain now (0 when it broke by standing still)
  tick(dt, chain) {
    if (this.clean >= 0) this.clean += dt;
    if (this.dirty >= 0) this.dirty += dt;
    if (!chain && this.count) {
      this.trail = [];
      this.count = 0;
      this.kinds.clear();
    }
  }
  // the line the play screen shows: 'Kong vault › Tic-tac › Cat leap', or '' for fewer than two moves
  line() {
    return this.count > 1 ? this.trail.slice(-4).join(' › ') : '';
  }
}
