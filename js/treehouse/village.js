// The Treehouse Village of the ski hill (2026-12-17): five treehouses on the giant oaks 9 to 12 and 25, halfway down the west
// ridge (below the High Ropes, above the circus), made of the treehouse pieces of js/scene-format.js and nothing else, to show them
// off and to run through: up a spiral stair or a ladder, across rope bridges, a log and a wire, up cargo nets to the high floors,
// and down a slide, a fire pole, a rope ladder or a zip line. A second zip line comes in from the top of the High Ropes.
// It is a design like any other: js/ui/spawn-spots.js puts it in with the High Ropes when the ski hill opens with an empty design
// (and adds it to a design that holds the High Ropes and not yet the village).
//
//   const list = treehouseVillage(site, modelOf)    → components, or [] when the trees are not on this site
//
// Every floor joined by a bridge is level with the next (the village floor, LEVEL m over the sea): the ground falls toward the
// south, so the same floor is 4 m over the ground at the top of the village and 12 m at its foot. The crow's nest and the zip
// perch stand higher on their trees, each with a cargo net down to the floor under it. Heights are set over the sea here and
// turned into each tree's own height over its foot, as in js/treehouse/high-ropes.js.
// Units: metres and degrees; three's frame. No page, no meshes: runs in node (tests/village.test.mjs plays it).

const LEVEL = 61, // m over the sea: the village floor
  NEST = 66, // the crow's nest on oak 11
  PERCH = 70.5; // the zip perch on oak 25, where the zip line from the top of the High Ropes comes in

// floors: id, type, tree, metres over the sea, size, turn, rails
export const HOUSES = [
  {
    id: 'tv-gate',
    type: 'platform',
    tree: '25',
    at: LEVEL,
    w: 5.8,
    l: 5.8,
    rot: 0,
    rail: 'boards',
    label: 'Gate House',
  },
  {
    id: 'tv-perch',
    type: 'platform',
    tree: '25',
    at: PERCH,
    w: 4,
    l: 4,
    rot: 0,
    rail: 'rope',
    label: 'Zip Perch',
  },
  { id: 'tv-cabin', type: 'cabin', tree: '10', at: LEVEL, w: 4.4, l: 4.4, rot: 0, label: 'Oak Cabin' },
  {
    id: 'tv-slide',
    type: 'platform',
    tree: '9',
    at: LEVEL,
    w: 4.2,
    l: 4.2,
    rot: 0,
    rail: 'branch',
    label: 'Slide House',
  },
  {
    id: 'tv-net',
    type: 'platform',
    tree: '11',
    at: LEVEL,
    w: 5.4,
    l: 5.4,
    rot: 0,
    rail: 'rope',
    label: 'Net House',
  },
  {
    id: 'tv-nest',
    type: 'platform',
    tree: '11',
    at: NEST,
    w: 3.4,
    l: 3.4,
    rot: 0,
    rail: 'boards',
    label: "Crow's Nest",
  },
  {
    id: 'tv-look',
    type: 'platform',
    tree: '12',
    at: LEVEL,
    w: 4.6,
    l: 4.6,
    rot: 0,
    rail: 'cable',
    label: 'Lookout',
  },
];
// what joins them and the ways up and down: type, trees (or the tree of the floor it stands at, `on`), metres over the sea, params
export const LINKS = [
  { id: 'tv-b1', type: 'bridge', trees: ['25', '10'], at: LEVEL, params: { sagPct: 4 }, label: 'Long Bridge' },
  {
    id: 'tv-b2',
    type: 'bridge',
    trees: ['10', '9'],
    at: LEVEL,
    params: { sagPct: 1.5, style: 'beam' },
    label: 'Log Beam',
  },
  { id: 'tv-b3', type: 'bridge', trees: ['10', '11'], at: LEVEL, params: { sagPct: 4 }, label: 'Rope Bridge' },
  {
    id: 'tv-b4',
    type: 'bridge',
    trees: ['11', '12'],
    at: LEVEL,
    params: { sagPct: 2, style: 'wire' },
    label: 'Wire Walk',
  },
  {
    id: 'tv-n1',
    type: 'net',
    trees: ['12', '13'],
    at: LEVEL,
    params: { width: 3.6, sagPct: 9, people: 4 },
    label: 'Sky Net',
  },
  { id: 'tv-hm', type: 'hammock', trees: ['12', '13'], params: { mode: 'two', y: 1.6 }, label: 'Hammock' },
  {
    id: 'tv-up',
    type: 'stair',
    tree: '25',
    on: 'tv-gate',
    params: { style: 'spiral', edge: 'right' },
    label: 'Spiral Stair',
  },
  {
    id: 'tv-pn',
    type: 'ladder',
    tree: '25',
    on: 'tv-perch',
    params: { style: 'net', edge: 'back' },
    label: 'Perch Net',
  },
  {
    id: 'tv-lad',
    type: 'ladder',
    tree: '10',
    on: 'tv-cabin',
    params: { style: 'wood', edge: 'back' },
    label: 'Cabin Ladder',
  },
  { id: 'tv-sl', type: 'slide', tree: '9', on: 'tv-slide', params: { color: 'rust', edge: 'left' }, label: 'Slide' },
  {
    id: 'tv-st',
    type: 'stair',
    tree: '9',
    on: 'tv-slide',
    params: { style: 'straight', edge: 'back' },
    label: 'Slide House Stair',
  },
  {
    id: 'tv-nn',
    type: 'ladder',
    tree: '11',
    on: 'tv-nest',
    params: { style: 'net', edge: 'left' },
    label: 'Nest Net',
  },
  { id: 'tv-pole', type: 'pole', tree: '11', on: 'tv-net', params: { edge: 'right' }, label: 'Fire Pole' },
  {
    id: 'tv-rl',
    type: 'ladder',
    tree: '12',
    on: 'tv-look',
    params: { style: 'rope', edge: 'left' },
    label: 'Rope Ladder',
  },
  {
    id: 'tv-z1',
    type: 'zipline',
    trees: ['11', '27'],
    at: LEVEL + 2.6,
    end: 2.6,
    params: { sagPct: 2 },
    label: 'Village Zip Line',
  },
  {
    id: 'tv-z2',
    type: 'zipline',
    trees: ['7', '25'],
    at: 98.3 + 2.6,
    endAt: PERCH + 2.2,
    params: { sagPct: 2 },
    label: 'Sky Zip from the High Ropes',
  },
];

// → the components of the village on this site (ids and labels as above), with each height turned into that tree's own
export function treehouseVillage(site, modelOf) {
  const foot = (id) => {
    const r = site.trees.get(id);
    return r ? modelOf(r).root.position.y : null;
  };
  const need = new Set([...HOUSES.map((s) => s.tree), ...LINKS.flatMap((e) => e.trees || [e.tree])]);
  for (const id of need) if (foot(id) == null) return [];
  const r1 = (v) => Math.round(v * 100) / 100,
    out = [];
  for (const s of HOUSES) {
    const params = { y: r1(s.at - foot(s.tree)), w: s.w, l: s.l, rotDeg: s.rot };
    if (s.type === 'platform') Object.assign(params, { mount: 'tabs', rail: s.rail });
    out.push({ id: s.id, type: s.type, trees: [s.tree], params, label: s.label });
  }
  for (const e of LINKS) {
    const c = {
      id: e.id,
      type: e.type,
      trees: e.trees ? e.trees.slice() : [e.tree],
      params: { ...e.params },
      label: e.label,
    };
    if (e.on) c.on = e.on;
    if (e.at != null) c.params.y = r1(e.at - foot(c.trees[0]));
    if (e.type === 'zipline') c.params.y2 = e.endAt != null ? r1(e.endAt - foot(c.trees[1])) : e.end;
    out.push(c);
  }
  return out;
}
