// true in the copy that is on the internet (tools/public-copy.mjs writes it), false everywhere else. There: the aerial photo is the public-domain one
// that came with the place, not live tiles of Esri; no designs of Eco's; the credits as a page of their own.
export const PUBLIC = true;
// the measured places: beside the app's own folder, and in the public copy inside it
export const DATA = PUBLIC ? 'tree-finder/data/' : '../tree-finder/data/';
// a host that only has files, and whose rooms it uses (online/worker.js there has to know it: ALSO in wrangler.jsonc)
export const ROOMS_AT = { 'sharky-fm.github.io': 'https://play.sharky.fm/api/room' };
