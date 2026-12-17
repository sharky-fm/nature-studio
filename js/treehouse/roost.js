// A repeatable design for two trees. plan(site, recipe) returns scene components in metres.
// Free of page and rendering state. Validate the assembled scene separately before committing.
// These are visual and traversal dimensions only, without strength or tree health calculations.
import { normalizeParams, HIGH } from '../scene-format.js';

export const RIDGE = {
  home: '21',
  lookout: '23',
  height: 4,
  timber: 'cedar',
  pitch: 'regular',
  rise: 4,
  rail: 'boards',
};

export function cabinSize(w, l, style) {
  const large = style === 'cedar' || style === 'pine';
  return { W: Math.min(large ? 3.8 : 2.4, w - 0.4), L: Math.min(large ? 3.8 : 3, l - 0.4) };
}
export function porchDoor(w, l) {
  const { L } = cabinSize(w, l, 'cedar');
  return { side: 2, u: -Math.min(1, L / 2 - 0.72), w: 1.12, h: 2.025 };
}
export const courseWidth = (pitch) => (pitch === 'broad' ? 0.185 : pitch === 'fine' ? 0.105 : 0.142);
export const courses = (p) => Math.round(p.l / courseWidth(p.pitch));

export function plan(site, recipe) {
  const { home, lookout, height, timber, pitch, rise, rail } = recipe;
  const get = (id) => {
    const tree = site.trees.get(id);
    if (!tree) throw Error('Choose a tree on this site.');
    return tree.pos;
  };
  const a = get(home);
  if (
    !Number.isFinite(height) ||
    height < 2.5 ||
    height > 7 ||
    !Number.isFinite(rise) ||
    rise < 3 ||
    rise > 6 ||
    !['cedar', 'pine'].includes(timber) ||
    !['fine', 'regular', 'broad'].includes(pitch) ||
    !['boards', 'rope', 'cable', 'branch'].includes(rail)
  )
    throw Error('Check the floor height, timber, railing and board layout.');
  const rows = [];
  function add(id, label, type, trees, params, on) {
    rows.push({
      id: 'roost-' + id,
      label,
      type,
      trees,
      source: 'ai',
      params: normalizeParams(type, params),
      ...(on ? { on: 'roost-' + on } : {}),
    });
  }
  add('home', 'Lantern House', 'cabin', [home], { w: 6.4, l: 6.4, y: height, timber, pitch });
  add('steps', 'Arrival stair', 'stair', [home], { style: 'straight', edge: 'right', at: 1 / 6.4 }, 'home');
  add('rungs', 'West ladder', 'ladder', [home], { style: 'wood', edge: 'left' }, 'home');
  if (lookout) {
    const b = get(lookout);
    const span = Math.hypot(a.x - b.x, a.z - b.z);
    const y = Math.round((height + a.y - b.y) * 100) / 100;
    if (span < 8 || span > 26 || y < 2 || y + rise > HIGH)
      throw Error('Choose a second tree 8–26 m away with room for both decks.');
    if (Math.abs(b.x - a.x) > 0.55 * Math.abs(b.z - a.z))
      throw Error('Keep the crossing away from the stairs and ladder. Choose a tree in front or behind.');
    add('landing', 'Fern terrace', 'platform', [lookout], { w: 6, l: 6, y, rail });
    add('crossing', 'The crossing', 'bridge', [home, lookout], { y: height, sagPct: 3 });
    add('nest', 'Sky perch', 'platform', [lookout], { w: 3.4, l: 3.4, y: y + rise, rail: 'rope' });
    add('climb', 'Cargo climb', 'ladder', [lookout], { style: 'net', edge: 'right' }, 'nest');
    add('pole', 'Fire pole', 'pole', [lookout], { edge: 'left' }, 'landing');
  }
  return rows;
}
