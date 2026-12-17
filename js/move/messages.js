// What Move mode tells the person when something happens: one line per event of js/move/events.js that is worth words.
import { MOVE_NAMES } from '../parkour.js';
import { CLASSIC } from '../ui/flags.js';
const moveName = CLASSIC.value ? (m) => MOVE_NAMES[m] || m : (await import('./combo.js')).moveName; // ?classic=1 says the family, and does not load the combo

const HINTS = {
  vault: ['Run at it to vault, or ⤒ Jump', 1800],
  pullup: ['⤒ Jump to climb up · ✋ to pull up', 1800],
  web: ['No tall tree within reach: run toward the woods', 2400],
  rock: ['No way up here: go round to the left or right, or ⤒ Jump to a hold', 2600],
  nohold: ['No hold within a jump that way. ⤒ Jump without the stick pushes off', 2200],
  nothing: ['Nothing to grab or climb here: get next to a trunk or under a rope', 2600],
};
// event → [html, milliseconds] or nothing
export function messageFor(e) {
  if (e.type === 'move')
    return [`${moveName(e.m, e.style)} +${e.pts}${e.chain > 1 ? ` · chain ×${e.chain}` : ''}`, 1300];
  if (e.type === 'land' && e.how === 'hard')
    return [`Hard landing (≈ ${e.drop.toFixed(1)} m drop): tap C / ▼ just before landing to roll`, 2400];
  if (e.type === 'grab' && e.what === 'rope')
    return [
      '🪢 On the rope: hold 🔁 Pump (Space) through the bottom of each pass, ✋ Let go (E) on the way up to fly',
      3200,
    ];
  if (e.type === 'grab' && e.what === 'zip')
    return ['On the zip line: the stick back brakes, C tucks for speed, Jump or Grab lets go', 3200];
  if (e.type === 'circus') return [e.text, e.ms || 1800]; // js/move/circus.js
  if (e.type === 'tire' && e.on) return ['Your arms are giving out: a ledge, a better hold, or C to let go', 2600];
  if (e.type === 'hint')
    return e.key === 'rope'
      ? [`The rope's end is ${e.gap.toFixed(1)} m above your reach: ⤒ jump, then ✋ grab in the air`, 2600]
      : HINTS[e.key];
}
// Told once, the first time he is on rock
const ROCK = {
  spider: 'On the rock: run any way you like. Jump leaps off, hold Swing for a line, tap it to fly to an edge',
  foot: 'Climbing: the stick goes up, down and across. Space jumps to the next hold, C lets go',
};
export function tellMessages(events, say) {
  const told = new Set();
  return events.on('*', (e) => {
    if (e.type === 'grab' && e.what === 'rock' && !told.has(e.who)) {
      told.add(e.who);
      say(ROCK[e.who], 4200);
      return;
    }
    const m = messageFor(e);
    if (m) say(...m);
  });
}
