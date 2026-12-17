// The High Ropes course of the ski hill (2026-12-17, version 2): station by station from 9 m up to 32 m over the ground, then a zip
// line back down. It is a design like any other (js/scene-format.js components), made for the giant oaks 1 to 7 and 16 of
// sites/ski-hill/: js/ui/spawn-spots.js puts it in when the ski hill opens with an empty design, js/treehouse/starters.js offers it.
//
//   const list = highRopes(site, modelOf)      → components, or [] when the trees are not on this site
//
// How it climbs. The ridge falls about 4 m from one oak to the next, so a level bridge from a floor on one oak arrives higher
// over the ground on the next: every element is level (as rope bridges are) and the ground drops away under it. On oak 3 a cargo
// net climbs 4.5 m to a higher floor, from which a Tarzan rope swings to oak 4. Heights are set in metres over the sea (`at`) and
// turned into each tree's own height over its foot here, so the floors meet the bridges level whatever the ground does.
// Units: metres and degrees; three's frame. No page, no meshes: runs in node (tests/circus.test.mjs plays it).

// station: tree id, metres over the sea, floor size, turn
const AT = 95.3, // the first floors
  HI = 99.8, // the floor at the top of the cargo net on oak 3
  TOP = 98.3; // from oak 4 on
export const STATIONS = [
  { id: 'hr-p1', tree: '1', at: AT, w: 5, l: 5, rot: 41, label: 'High Ropes Start' },
  { id: 'hr-p2', tree: '2', at: AT, w: 4, l: 4, rot: 16, label: 'Bridge Deck' },
  { id: 'hr-p3', tree: '3', at: AT, w: 5.6, l: 5.6, rot: 0, label: 'Net Climb Landing' },
  { id: 'hr-p3t', tree: '3', at: HI, w: 3.2, l: 3.2, rot: 0, label: 'Tarzan Launch' },
  { id: 'hr-p4', tree: '4', at: TOP, w: 5.4, l: 5.4, rot: 0, label: 'Tarzan Landing' },
  { id: 'hr-p5', tree: '5', at: TOP, w: 4, l: 4, rot: 14, label: 'Wire Deck' },
  { id: 'hr-p6', tree: '6', at: TOP, w: 4, l: 4, rot: 20, label: 'Net Deck' },
  { id: 'hr-p7', tree: '7', at: TOP, w: 5.2, l: 5.2, rot: 0, label: 'High Ropes Top' },
];
// what joins them: type, trees, the height it hangs at (over the sea), params
export const ELEMENTS = [
  {
    id: 'hr-up',
    type: 'stair',
    tree: '1',
    on: 'hr-p1',
    params: { style: 'spiral', edge: 'right' },
    label: 'Spiral Stair',
  },
  { id: 'hr-b1', type: 'bridge', trees: ['1', '2'], at: AT, params: { sagPct: 4 }, label: 'Plank Bridge' },
  { id: 'hr-b2', type: 'bridge', trees: ['2', '3'], at: AT, params: { sagPct: 1.5, style: 'beam' }, label: 'Log Beam' },
  {
    id: 'hr-n3',
    type: 'ladder',
    tree: '3',
    on: 'hr-p3t',
    params: { style: 'net', edge: 'back' },
    label: 'Cargo Net Climb',
  },
  {
    id: 'hr-t1',
    type: 'tarzan',
    trees: ['3', '4'],
    at: HI + 9.3,
    params: { f: 0.5, rope: 9.9, massKg: 80 },
    label: 'Tarzan Swing',
  },
  { id: 'hr-w4', type: 'bridge', trees: ['4', '5'], at: TOP, params: { sagPct: 2, style: 'wire' }, label: 'Wire Walk' },
  {
    id: 'hr-n5',
    type: 'net',
    trees: ['5', '6'],
    at: TOP,
    params: { width: 3.2, sagPct: 9, people: 3 },
    label: 'Cargo Net',
  },
  { id: 'hr-b6', type: 'bridge', trees: ['6', '7'], at: TOP, params: { sagPct: 7 }, label: 'Sky Bridge' },
  {
    id: 'hr-z1',
    type: 'zipline',
    trees: ['7', '16'],
    at: TOP + 2.6,
    end: 2.6,
    params: { sagPct: 2 },
    label: 'Zip Line Home',
  },
];

// → the components of the course on this site (ids and labels as above), with each height turned into that tree's own
export function highRopes(site, modelOf) {
  const foot = (id) => {
    const r = site.trees.get(id);
    return r ? modelOf(r).root.position.y : null;
  };
  const need = new Set([...STATIONS.map((s) => s.tree), ...ELEMENTS.flatMap((e) => e.trees || [e.tree])]);
  for (const id of need) if (foot(id) == null) return [];
  const r1 = (v) => Math.round(v * 100) / 100,
    out = [];
  for (const s of STATIONS)
    out.push({
      id: s.id,
      type: 'platform',
      trees: [s.tree],
      params: { mount: 'tabs', y: r1(s.at - foot(s.tree)), w: s.w, l: s.l, rotDeg: s.rot, rail: 'rope' },
      label: s.label,
    });
  for (const e of ELEMENTS) {
    const c = {
      id: e.id,
      type: e.type,
      trees: e.trees ? e.trees.slice() : [e.tree],
      params: { ...e.params },
      label: e.label,
    };
    if (e.on) c.on = e.on;
    if (e.at != null) c.params.y = r1(e.at - foot(c.trees[0]));
    if (e.type === 'zipline') c.params.y2 = e.end;
    out.push(c);
  }
  return out;
}
