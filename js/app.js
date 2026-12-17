// Nature Studio v0 (2026-11-17) — one design app for the nature-architecture desk.
// Look at a real LiDAR landscape (Tree Finder data), place components on real
// trees, see each one's tree-respect score (Treehouse Lab's A3 model) and, for a
// rope swing, its arc, clearances and landing (Swing Lab's physics).
// Not an engineering sign-off: where to build stays your call.
//
// Where things are (2026-12-12, split out of one 1,796-line file):
//   js/ctx.js         the shared state, one object
//   js/boot.js        the start: what is made in which order, and the URL modes
//   js/loop.js        the frame loop; register per-frame work with onFrame()
//   js/render/        stage (renderer, lights, the one draw call), sky, materials, shader hooks, shadow flags,
//                     freeing GPU memory, camera views, ?render= pictures
//                     look.js, air.js, look-materials.js, sky-dome.js: the default look (README.md has the map)
//   js/world/         the site: loading it, ground, LiDAR cloud, trees, ground cover
//   js/design/        what is placed: drawing it, editing it with undo, obstacles and the course, files
//   js/ui/            the page: top bar, dock, map controls, picking, keys, panel tabs, URL switches
//   js/new.js         what ?classic=1 does not load
//   js/move.js        Move mode (the body), js/character.js its figure
// Nothing runs when a module is imported except in this file: boot() calls the create/init functions.
import { ctx } from './ctx.js';
import { boot } from './boot.js';
import { CLASSIC, NEW } from './ui/flags.js';

window.__ns = ctx; // for the browser console and the capture tools; the app itself imports ctx
if (!CLASSIC.value) Object.assign(NEW, await import('./new.js')); // ?classic=1 loads none of it
boot();
