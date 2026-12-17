// What kind of move each move of the Move Library is (js/library/catalogue.js): the categories, the sources, and the one table that
// sorts the athlete's clips. No DOM, no imports; runs in node.
//
//   CATEGORIES           [{ id, label, subs: [[id, label], ...] }] in the order of the library's chips
//   sortClip(name, info) → { cat, sub, name, lie }   a clip of assets/anim (clips.json, m2m-clips.json); a new clip that is not in
//                          CLIPS is sorted by its tags, and goes to 'other' when none of them says anything
//   sortCatalogued(o, fallback) → { cat, sub }        a move that carries its own category: `category` / `subcategory`, or `cat` / `sub`
//                          (the breakdance books write cat and sub, tools/anim/make_break.py)
//   sourceOf(text, own)  → { id, label, open }       where a move came from, read from the catalogue's own words
//
// A move that brings its own category keeps it; this file only decides for those that do not.

export const CATEGORIES = [
  {
    id: 'breaking',
    label: 'Breaking',
    subs: [
      ['toprock', 'Toprock'],
      ['footwork', 'Footwork'],
      ['power', 'Power'],
      ['freeze', 'Freezes'],
      ['transitions', 'Go-downs and get-ups'],
    ],
  },
  {
    id: 'tricking',
    label: 'Tricking',
    subs: [
      ['flips', 'Flips'],
      ['twists', 'Twists'],
      ['kicks', 'Kicks'],
      ['ground', 'On the ground'],
      ['transitions', 'Set-ups and transitions'],
    ],
  },
  {
    id: 'parkour',
    label: 'Parkour',
    subs: [
      ['vaults', 'Vaults'],
      ['wall', 'Wall'],
      ['flips', 'Flips'],
      ['jumps', 'Jumps'],
      ['rolls', 'Rolls and landings'],
      ['slides', 'Slides and ducks'],
    ],
  },
  {
    id: 'climbing',
    label: 'Climbing',
    subs: [
      ['up', 'Climb-ups'],
      ['hang', 'Hanging'],
      ['ladder', 'Ladders and poles'],
      ['wall', 'Walls'],
    ],
  },
  {
    id: 'staff',
    label: 'Staff',
    subs: [
      ['vaults', 'Vaults'],
      ['spins', 'Spins'],
      ['flips', 'Plants, flips and kicks'],
    ],
  }, // Staff mode (js/move/staff.js)
  { id: 'swimming', label: 'Swimming', subs: [['strokes', 'Strokes']] },
  {
    id: 'air',
    label: 'Air',
    subs: [
      ['skydive', 'Skydive'],
      ['wingsuit', 'Wingsuit'],
      ['parachute', 'Parachute'],
      ['fall', 'Falling and flying'],
    ],
  },
  {
    id: 'circus',
    label: 'Circus and ropes',
    subs: [
      ['rope', 'Ropes and lines'],
      ['wire', 'Wire and balance'],
    ],
  },
  {
    id: 'everyday',
    label: 'Everyday',
    subs: [
      ['idle', 'Standing'],
      ['walk', 'Walking'],
      ['run', 'Running'],
      ['turn', 'Turns and cuts'],
      ['start', 'Starts and stops'],
      ['low', 'Crouch and crawl'],
    ],
  },
  { id: 'other', label: 'Other', subs: [['other', 'Other']] },
];
const CAT = new Map(CATEGORIES.map((c) => [c.id, c]));
export const categoryOf = (id) => CAT.get(id) || CAT.get('other');
// the label of a sub-type; one that a catalogue brought along and that is not in CATEGORIES is shown as its own words
export const subLabel = (cat, sub) => categoryOf(cat).subs.find((s) => s[0] === sub)?.[1] || words(sub);
const words = (s) => {
  const t = String(s || 'other').replace(/[_-]+/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

// ---- the athlete's clips: name → [category, sub-type, name in the library, lie: recorded lying (a stroke), put down on the floor]
const CLIPS = {
  idle: ['everyday', 'idle', 'Stand'],
  crouch_idle: ['everyday', 'low', 'Crouch'],
  walk_slow: ['everyday', 'walk', 'Slow walk'],
  walk: ['everyday', 'walk', 'Walk'],
  walk_fast: ['everyday', 'walk', 'Fast walk'],
  walk_back: ['everyday', 'walk', 'Walk backwards'],
  strafe_walk_l: ['everyday', 'walk', 'Side step left'],
  strafe_walk_r: ['everyday', 'walk', 'Side step right'],
  jog: ['everyday', 'run', 'Jog'],
  run: ['everyday', 'run', 'Run'],
  run_fast: ['everyday', 'run', 'Fast run'],
  sprint: ['everyday', 'run', 'Sprint'],
  jog_back: ['everyday', 'run', 'Jog backwards'],
  strafe_jog_l: ['everyday', 'run', 'Side jog left'],
  strafe_jog_r: ['everyday', 'run', 'Side jog right'],
  crouch_walk: ['everyday', 'low', 'Crouch walk'],
  crawl: ['everyday', 'low', 'Crawl'],
  start_walk: ['everyday', 'start', 'Start walking'],
  start_jog: ['everyday', 'start', 'Start jogging'],
  start_run: ['everyday', 'start', 'Start running'],
  stop_walk: ['everyday', 'start', 'Stop walking'],
  stop_jog: ['everyday', 'start', 'Stop jogging'],
  stop_run: ['everyday', 'start', 'Stop running'],
  stop_hard: ['everyday', 'start', 'Hard stop'],
  turn_l90: ['everyday', 'turn', 'Turn left'],
  turn_r90: ['everyday', 'turn', 'Turn right'],
  turn_180: ['everyday', 'turn', 'Turn round'],
  run_turn_l90: ['everyday', 'turn', 'Running turn left'],
  run_turn_r90: ['everyday', 'turn', 'Running turn right'],
  run_cut_l: ['everyday', 'turn', 'Cut left'],
  run_cut_r: ['everyday', 'turn', 'Cut right'],
  balance_walk: ['circus', 'wire', 'Balance walk'],
  jump_stand: ['parkour', 'jumps', 'Standing jump'],
  jump_up: ['parkour', 'jumps', 'Jump up'],
  jump_run: ['parkour', 'jumps', 'Running jump'],
  jump_onto: ['parkour', 'jumps', 'Jump onto'],
  jump_start: ['parkour', 'jumps', 'Take-off'],
  air: ['parkour', 'jumps', 'In the air'],
  land: ['parkour', 'rolls', 'Landing'],
  land_hard: ['parkour', 'rolls', 'Hard landing'],
  roll: ['parkour', 'rolls', 'Roll'],
  roll_dive: ['parkour', 'rolls', 'Dive roll'],
  hurdle: ['parkour', 'vaults', 'Hurdle (captured)'],
  step_over_run: ['parkour', 'vaults', 'Step over at a run'],
  duck_run: ['parkour', 'slides', 'Duck under at a run'],
  slide_start: ['parkour', 'slides', 'Slide in'],
  slide: ['parkour', 'slides', 'Slide'],
  slide_exit: ['parkour', 'slides', 'Slide out'],
  climb_up_1m: ['climbing', 'up', 'Climb-up, 1 m'],
  climb_rungs: ['climbing', 'ladder', 'Up the rungs'],
  hang: ['climbing', 'hang', 'Hang'],
  hang_swing: ['climbing', 'hang', 'Hang and swing'],
  // Mesh2Motion's pack (assets/anim/m2m-clips.json)
  swim_crawl: ['swimming', 'strokes', 'Front crawl', true],
  swim_breast: ['swimming', 'strokes', 'Breaststroke', true],
  swim_tread: ['swimming', 'strokes', 'Treading water'],
  rope_hang: ['circus', 'rope', 'Rope hang'],
  rope_swing: ['circus', 'rope', 'Rope swing'],
  tightrope: ['circus', 'wire', 'Tightrope'],
  wall_run: ['parkour', 'wall', 'Wall run'],
  ledge_hang: ['climbing', 'hang', 'Ledge hang'],
  pipe_climb: ['climbing', 'ladder', 'Up a pipe'],
  ladder_climb: ['climbing', 'ladder', 'Up a ladder'],
  ladder_idle: ['climbing', 'ladder', 'On a ladder'],
  climb_wall: ['climbing', 'wall', 'Wall climb'],
  backflip: ['parkour', 'flips', 'Back flip (captured)'],
  freefall: ['air', 'fall', 'Free fall'],
  tumble: ['air', 'fall', 'Tumble'],
  fly_super: ['air', 'fall', 'Superhero flight'],
};
// a clip that is not in the table: the first of its tags that says something
const TAGS = [
  ['swim', 'swimming', 'strokes'],
  ['rope', 'circus', 'rope'],
  ['balance', 'circus', 'wire'],
  ['wall', 'parkour', 'wall'],
  ['flip', 'parkour', 'flips'],
  ['vault', 'parkour', 'vaults'],
  ['roll', 'parkour', 'rolls'],
  ['land', 'parkour', 'rolls'],
  ['slide', 'parkour', 'slides'],
  ['jump', 'parkour', 'jumps'],
  ['climb', 'climbing', 'up'],
  ['hang', 'climbing', 'hang'],
  ['fall', 'air', 'fall'],
  ['air', 'air', 'fall'],
  ['turn', 'everyday', 'turn'],
  ['start', 'everyday', 'start'],
  ['stop', 'everyday', 'start'],
  ['crawl', 'everyday', 'low'],
  ['crouch', 'everyday', 'low'],
  ['run', 'everyday', 'run'],
  ['walk', 'everyday', 'walk'],
  ['stand', 'everyday', 'idle'],
];
export function sortClip(name, info = {}) {
  const own = sortCatalogued(info, null);
  const t = CLIPS[name];
  if (t) return { ...(own || { cat: t[0], sub: t[1] }), name: info.label || t[2], lie: !!t[3] };
  const tags = info.tags || [],
    hit = TAGS.find(([tag]) => tags.includes(tag));
  return { ...(own || { cat: hit ? hit[1] : 'other', sub: hit ? hit[2] : 'other' }), name: info.label || words(name) };
}

// ---- a move that says what it is: { category, subcategory } (also { category, sub }). The category may also be a kind of
// breaking ('power', 'freeze', ...) or of the breakdance book ('top', 'floor', 'up'): then it is breaking, of that kind
const ALIAS = {
  top: ['breaking', 'toprock'],
  toprock: ['breaking', 'toprock'],
  uprock: ['breaking', 'toprock'],
  floor: ['breaking', 'footwork'],
  footwork: ['breaking', 'footwork'],
  power: ['breaking', 'power'],
  freeze: ['breaking', 'freeze'],
  freezes: ['breaking', 'freeze'],
  up: ['breaking', 'transitions'],
  down: ['breaking', 'transitions'],
  godown: ['breaking', 'transitions'],
  'go-down': ['breaking', 'transitions'],
  transition: ['breaking', 'transitions'],
  transitions: ['breaking', 'transitions'],
  trick: ['tricking', 'flips'],
  tricks: ['tricking', 'flips'],
  break: ['breaking', 'other'],
  breakdance: ['breaking', 'other'],
  breakin: ['breaking', 'other'],
  climb: ['climbing', 'up'],
  swim: ['swimming', 'strokes'],
  everyday: ['everyday', 'idle'],
};
const norm = (s) =>
  String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
export function sortCatalogued(o, fallback = null) {
  const c = norm(o?.category ?? o?.cat),
    s = norm(o?.subcategory ?? o?.sub);
  if (!c) return fallback;
  if (CAT.has(c)) return { cat: c, sub: s || CAT.get(c).subs[0][0] };
  const a = ALIAS[c];
  if (a) return { cat: a[0], sub: s && a[0] !== 'breaking' ? s : a[1] === 'other' ? s || 'other' : a[1] };
  return { cat: 'other', sub: s || c };
}
// a move of the breakdance books (assets/break, assets/private: break.json) by its own kind, when it carries no category
export const sortBreak = (M) =>
  sortCatalogued(M, null) || sortCatalogued({ category: M.kind }, null) || { cat: 'breaking', sub: 'other' };

// ---- where a move came from. own: it is only in the set that stays on this computer (assets/private)
export const SOURCES = [
  { id: 'cmu', label: 'CMU capture', open: true },
  { id: '100style', label: '100STYLE capture', open: true },
  { id: 'aist', label: 'AIST++', open: true },
  { id: 'm2m', label: 'Mesh2Motion', open: true },
  { id: 'quaternius', label: 'Quaternius', open: true },
  { id: 'hand', label: 'Made by hand', open: true },
  { id: 'procedural', label: 'Procedural', open: true },
  { id: 'video', label: 'From a video', open: false },
  { id: 'download', label: 'Downloaded', open: false },
];
const SRC = new Map(SOURCES.map((s) => [s.id, s]));
export function sourceOf(text, own = false) {
  const t = String(text || '');
  const id = /mesh2motion/i.test(t)
    ? 'm2m'
    : /\bCMU\b/.test(t)
      ? 'cmu'
      : /100STYLE/i.test(t)
        ? '100style'
        : /quaternius/i.test(t)
          ? 'quaternius'
          : /AIST/i.test(t)
            ? 'aist'
            : /by hand|hand-made/i.test(t)
              ? 'hand'
              : /procedural/i.test(t)
                ? 'procedural'
                : !t || /video|SAM|GVHMR/.test(t)
                  ? own
                    ? 'video'
                    : 'hand'
                  : 'download';
  const S = SRC.get(id);
  // something downloaded is called what its own catalogue calls it: the first words of its source, before the comma
  return id === 'download' ? { ...S, label: t.split(/[,:(]/)[0].trim() || S.label, open: !own } : { ...S, open: !own };
}
