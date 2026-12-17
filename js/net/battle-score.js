// What a dancer showed in a battle, as a helper beside the vote (never instead of it). No DOM; runs in node.
//   scoreOf(hits) → { names, kinds, variety, power, freezes, flow, total }
//   hits: [{ id, set, held, rounds }] in the order he hit them, all his turns (js/net/battle-rules.js); set 1 = the private moves
//   variety   different moves (6 each) and different kinds of move (4 each), at most 40
//   power     each power move 4, and 3 for each round he kept it going (6 at most a move), at most 30
//   freezes   5 for each second a freeze was held (3 s at most a freeze), at most 25
//   flow      2 for each time he went on to another kind of move, at most 20
// The names are the short ones of the menu (js/move/break-kinds.js); a move that is not in its table keeps its id.
import { KINDS, kindOf } from '../move/break-kinds.js';

const SET = ['free', 'private'];
export const moveName = (h) =>
  kindOf({ id: h.id }, SET[h.set] || 'free')?.[2] || h.id.replace(/^\w/, (c) => c.toUpperCase());
export const moveKind = (h) => kindOf({ id: h.id }, SET[h.set] || 'free')?.[0] || null;
export const kindLabel = (k) => KINDS.find((K) => K.id === k)?.label || '';

export function scoreOf(hits = []) {
  const list = hits.filter((h) => h && h.id),
    names = [],
    kinds = new Set(),
    ids = new Set();
  let power = 0,
    freezes = 0,
    flow = 0,
    was = null;
  for (const h of list) {
    const k = moveKind(h),
      n = moveName(h);
    if (names[names.length - 1] !== n) names.push(n);
    ids.add(`${h.id}@${h.set}`);
    if (k) kinds.add(k);
    if (k === 'power') power += 4 + 3 * Math.min(6, h.rounds || 0);
    if (k === 'freeze') freezes += 5 * Math.min(3, h.held || 0);
    if (k && was && k !== was) flow += 2;
    if (k) was = k;
  }
  const S = {
    names,
    kinds: [...kinds],
    variety: Math.min(40, ids.size * 6 + kinds.size * 4),
    power: Math.min(30, Math.round(power)),
    freezes: Math.min(25, Math.round(freezes)),
    flow: Math.min(20, flow),
  };
  S.total = S.variety + S.power + S.freezes + S.flow;
  return S;
}
