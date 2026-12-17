// Every move there is, from every catalogue, in one list: the Move Library's (js/move/library-mode.js). No DOM; runs in node.
//
//   const C = buildCatalogue({ clips, books, made });
//   C.list   [{ id, name, cat, sub, source, sourceLabel, open, kind, dur, loop, ... }] sorted by category, sub-type, name
//   C.byId   Map id → move;   C.counts → { cat: { breaking: 19, ... }, source: { cmu: 40, ... }, open, own }
//
// What comes in, all of it optional:
//   clips  the athlete's clips: an object whose `info` is clips.json's `clips` (a ClipSet of js/anim/clips.js is one); both packs,
//          assets/anim/clips.json and m2m-clips.json, when both were added
//   books  the breakdance books (js/move/break-book.js Book, or anything with { private, moves, clips, hz }): the free set and,
//          where somebody has put it, the private one. A move that is in both, the same clip at the same times, is there once
//   made   moves that are worked out by code, not recorded: [{ id, name, cat, sub, dur, loop, ... }] (js/anim/library-made.js)
// A move kind: 'clip' (ref: the clip's name), 'break' (ref: { set, move, clip, a, z }: the part of a clip of a book that the move is),
// 'made' (ref: whatever its own table says). dur: s, the time it takes once; loop: it goes round by itself.
// Ids stay the same from day to day, so that favourites keep: clip:<name>, break:<move> (free set), own:<move> (private set), and
// the made moves' own.
import { CATEGORIES, sortClip, sortBreak, sourceOf } from './kinds.js';

const ORDER = new Map(CATEGORIES.map((c, i) => [c.id, i]));
const subOrder = (cat, sub) => {
  const i = (CATEGORIES.find((c) => c.id === cat)?.subs || []).findIndex((s) => s[0] === sub);
  return i < 0 ? 99 : i;
};

export function buildCatalogue({ clips = null, books = [], made = [] } = {}) {
  const list = [];
  // ---- the athlete's clips
  for (const [name, I] of Object.entries(clips?.info || {})) {
    const k = sortClip(name, I),
      src = sourceOf(I.source, false);
    list.push({
      id: `clip:${name}`,
      name: k.name,
      cat: k.cat,
      sub: k.sub,
      source: src.id,
      sourceLabel: src.label,
      open: true,
      kind: 'clip',
      ref: name,
      dur: I.duration,
      loop: !!I.loop,
      lie: k.lie,
      hang: I.origin === 'hands',
      travel: !!I.root && !I.loop,
    });
  }
  // ---- the breakdance books: the free set first, so that a move both have is the free one
  const seen = new Set();
  for (const B of [...books].sort((a, b) => !!a.private - !!b.private)) {
    const own = !!B.private,
      takes = new Map(B.clips.map((c) => [c.name, c]));
    for (const M of B.moves) {
      if (M.kind === 'help' || !M.at?.length) continue;
      const [clip, a, z] = M.at[0],
        same = `${M.id}|${clip}|${a}|${z}|${M.source}`;
      if (seen.has(same)) continue;
      seen.add(same);
      const c = takes.get(clip),
        T = c ? (c.n - 1) / B.hz : z,
        k = sortBreak(M),
        held = k.sub === 'freeze' || M.kind === 'freeze', // a freeze is a moment held: the way into it is shown too
        from = held ? Math.max(0, a - 1.6) : a,
        to = held ? Math.min(T, z + 0.4) : z,
        src = sourceOf(M.source, own);
      list.push({
        id: `${own ? 'own' : 'break'}:${M.id}`,
        name: M.label || M.id,
        cat: k.cat,
        sub: k.sub,
        source: src.id,
        sourceLabel: src.label,
        open: !own,
        kind: 'break',
        ref: { set: own ? 'private' : 'free', move: M.id, clip, a: from, z: to, hold: held ? a - from : -1 },
        dur: Math.max(0.1, to - from),
        loop: !held && M.kind !== 'up',
        key: M.key || '',
      });
    }
  }
  // ---- the moves of code
  for (const M of made)
    list.push({ source: 'procedural', sourceLabel: 'Procedural', open: true, kind: 'made', loop: false, ...M });
  list.sort(
    (a, b) =>
      (ORDER.get(a.cat) ?? 98) - (ORDER.get(b.cat) ?? 98) ||
      subOrder(a.cat, a.sub) - subOrder(b.cat, b.sub) ||
      a.name.localeCompare(b.name),
  );
  const byId = new Map();
  for (const M of list) {
    if (byId.has(M.id)) throw new Error(`the move library has ${M.id} twice`);
    M.find = `${M.name} ${M.cat} ${M.sub} ${M.sourceLabel} ${M.id}`.toLowerCase();
    byId.set(M.id, M);
  }
  return { list, byId, counts: countsOf(list) };
}

export function countsOf(list) {
  const cat = {},
    source = {};
  for (const M of list) {
    cat[M.cat] = (cat[M.cat] || 0) + 1;
    source[M.source] = (source[M.source] || 0) + 1;
  }
  return {
    all: list.length,
    cat,
    source,
    open: list.filter((M) => M.open).length,
    own: list.filter((M) => !M.open).length,
  };
}

// The list as the library shows it: words typed (every word must be found), a category, favourites only, open or private only
//   pick(list, { words, cat, favs: Favourites|null, only: 'fav' | '', set: 'all' | 'open' | 'own' })
// Favourites come first.
export function pick(list, { words = '', cat = '', favs = null, only = '', set = 'all' } = {}) {
  const W = words.toLowerCase().split(/\s+/).filter(Boolean),
    out = list.filter(
      (M) =>
        (!cat || M.cat === cat) &&
        (set === 'all' || (set === 'open') === M.open) &&
        (only !== 'fav' || favs?.has(M.id)) &&
        W.every((w) => M.find.includes(w)),
    );
  if (!favs) return out;
  return [...out.filter((M) => favs.has(M.id)), ...out.filter((M) => !favs.has(M.id))];
}
