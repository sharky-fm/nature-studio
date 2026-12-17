// The moves somebody likes, kept on this device under a key of their own. No DOM: storage is anything with getItem and setItem
// (window.localStorage in the page, a Map-like stand-in in node). Never touches another key, never clears anything.
//
//   const F = new Favourites(localStorage);       F.has(id)   F.toggle(id) → on   F.list() → ids, the last one liked first
//   F.on((ids) => ...)                            told after every change
// Ids are the Move Library's (js/library/catalogue.js). A favourite whose move is not here today (the private set is somewhere
// else) is kept, and is there again when the move is.

export const FAVOURITES_KEY = 'nature-studio:library-favourites';

export class Favourites {
  constructor(storage = null, key = FAVOURITES_KEY) {
    this.storage = storage;
    this.key = key;
    this.ears = new Set();
    this.ids = [];
    try {
      const v = JSON.parse(storage?.getItem(key) || '[]');
      if (Array.isArray(v)) this.ids = v.filter((x) => typeof x === 'string');
    } catch {
      /* not ours, or broken: start empty, and only write when something is liked */
    }
    this.set = new Set(this.ids);
  }
  has(id) {
    return this.set.has(id);
  }
  list() {
    return [...this.ids];
  }
  toggle(id, on = !this.has(id)) {
    if (on === this.has(id)) return on;
    this.ids = on ? [id, ...this.ids] : this.ids.filter((x) => x !== id);
    this.set = new Set(this.ids);
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.ids));
    } catch {
      /* private mode: liked for this visit only */
    }
    for (const fn of this.ears) fn(this.list());
    return on;
  }
  on(fn) {
    this.ears.add(fn);
    return () => this.ears.delete(fn);
  }
}

// Breakdance mode's menu (js/move/break-menu.js) shows the liked breakdance moves as a group of their own, first.
//   withFavourites(kinds)   kinds: js/move/break-kinds.js sortMoves(book); → the same, with { id: 'fav' } in front when any is liked
// A move of the books is break:<id> in the library (the free set) or own:<id> (only in the private set).
export function withFavourites(kinds, favs = null) {
  if (!favs)
    try {
      favs = new Favourites(globalThis.localStorage ?? null);
    } catch {
      return kinds; // no storage here
    }
  const seen = new Set(),
    liked = kinds
      .flatMap((K) => K.moves)
      .filter((M) => !seen.has(M.id) && seen.add(M.id) && (favs.has(`break:${M.id}`) || favs.has(`own:${M.id}`)));
  if (!liked.length) return kinds;
  return [
    {
      id: 'fav',
      label: 'Favourites',
      tip: 'the moves you like in the Move library',
      moves: liked,
      subs: [{ name: 'Favourites', moves: liked }],
    },
    ...kinds,
  ];
}
// what is liked now, as one string: the menu is made again when it changed
export const likedNow = () => {
  try {
    return globalThis.localStorage?.getItem(FAVOURITES_KEY) || '';
  } catch {
    return '';
  }
};
