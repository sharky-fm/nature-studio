// What kind of move each breakdance move is, for the menu of breakdance mode (js/move/break-menu.js): the one table. No DOM; runs in node.
//   KINDS               the categories, in the order of the menu; .rule: the kind the rules know it by (js/move/break.js): tricks are one-offs, as a get-up is
//   TABLE               move id → [category, sub-type, short name]; 'id@free' / 'id@private' when the two sets mean different moves by one id
//   ruleKind(category)  → the kind in the book a move of that category has
//   sortMoves(book)     → [{ id, label, moves, subs: [{ name, moves }] }] with only what the set really has; each move carries .kind2, .sub, .short
// A move that is not in the table goes to the category of its kind in the book, as a sub-type of its own (tests/break-menu.test.mjs says so).
export const KINDS = [
  { id: 'top', label: 'Toprock', tip: 'standing steps' },
  { id: 'floor', label: 'Footwork', tip: 'steps on the floor' },
  { id: 'power', label: 'Power', tip: 'spins and mills' },
  { id: 'freeze', label: 'Freezes', tip: 'held shapes' },
  { id: 'up', label: 'Transitions', tip: 'go-downs and get-ups' },
  { id: 'trick', label: 'Tricking', tip: 'kicks, flips and twists', rule: 'up' },
];
export const ruleKind = (k) => KINDS.find((K) => K.id === k)?.rule || k;

export const TABLE = {
  // toprock
  toprock: ['top', 'Toprock', 'Toprock'],
  'uprock@free': ['top', 'Toprock', 'Groove'], // the free set's second toprock (CMU 85_12, its "groove")
  uprock: ['top', 'Uprock', 'Uprock'],
  indian: ['top', 'Steps', 'Indian step'],
  crosskick: ['top', 'Steps', 'Cross-step kick'],
  sidestep: ['top', 'Steps', 'Side step'],
  // footwork: no CCs and no coffee grinder yet
  six: ['floor', 'Six step', 'Six step'],
  sixvid: ['floor', 'Six step', 'Six step (video)'],
  sixsam: ['floor', 'Six step', 'Six step (SAM)'],
  threestep: ['floor', 'Three step', 'Three step'],
  footwork: ['floor', 'Steps', 'Footwork'],
  kickouts: ['floor', 'Steps', 'Kick-outs'],
  helicopter: ['floor', 'Sweeps', 'Helicopter'],
  twists: ['floor', 'Steps', 'Floor twists'],
  // power
  windmill: ['power', 'Mills', 'Windmill'],
  swipe: ['power', 'Swipes', 'Swipes'],
  flare: ['power', 'Flares', 'Flare'],
  flarerec: ['power', 'Flares', 'As recorded'],
  backspin: ['power', 'Spins', 'Backspin'],
  ninety: ['power', 'Spins', '1990'],
  // freezes
  baby: ['freeze', 'Low', 'Baby'],
  'baby@free': ['freeze', 'Low', 'Low'],
  chair: ['freeze', 'Low', 'Chair'],
  air: ['freeze', 'Hand', 'Air freeze'],
  handstand: ['freeze', 'Hand', 'Handstand'],
  'handstand@free': ['freeze', 'Hand', 'One-hand'],
  handkicks: ['freeze', 'Hand', 'Handstand kicks'],
  freeze1: ['freeze', 'Hand', 'Kick freeze'],
  // transitions
  kickup: ['up', 'Get-ups', 'Macaco'],
  coindrop: ['up', 'Go-downs', 'Coin drop'],
  // tricking: one-offs, he stands again after
  butterfly: ['trick', 'Kicks', 'Butterfly kick'],
  spinkick: ['trick', 'Kicks', 'Jump spin kick'],
  jumpkick: ['trick', 'Kicks', 'Jump front kick'],
  backflip: ['trick', 'Flips', 'Backflip'],
  roundoff: ['trick', 'Flips', 'Roundoff backflip'],
  sideflip: ['trick', 'Flips', 'Side flip'],
  frontflip: ['trick', 'Flips', 'Kick front flip'],
  jumptwist: ['trick', 'Twists', 'Jump twist'],
  cartwheel: ['trick', 'Ground', 'Cartwheel'],
  onecart: ['trick', 'Ground', 'One-hand cartwheel'],
};

export const kindOf = (M, set = 'free') => TABLE[`${M.id}@${set}`] || TABLE[M.id] || null;

export function sortMoves(book) {
  const set = book.private ? 'private' : 'free',
    out = KINDS.map((K) => ({ ...K, moves: [], subs: [] })),
    byId = new Map(out.map((K) => [K.id, K]));
  for (const M of book.moves) {
    if (M.kind === 'help') continue;
    const [k, sub, short] = kindOf(M, set) || [M.kind, M.label, M.label],
      K = byId.get(k) || byId.get(M.kind);
    if (!K) continue;
    const item = { ...M, kind2: K.id, sub, short };
    K.moves.push(item);
    let S = K.subs.find((s) => s.name === sub);
    if (!S) K.subs.push((S = { name: sub, moves: [] }));
    S.moves.push(item);
  }
  // the extras (a key only in the old strip) go last in their sub-type
  for (const K of out) {
    for (const S of K.subs) S.moves.sort((a, b) => !!a.extra - !!b.extra);
    K.moves = K.subs.flatMap((S) => S.moves); // the list: sub-type by sub-type
  }
  return out.filter((K) => K.moves.length);
}
