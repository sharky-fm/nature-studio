# KonstruktJS structures to stand on

Every structure KonstruktJS builds (94 kinds by Max Liebscher, MIT: play frames and towers, paths and steps, walls, fences, hedges,
bridges, pools and basins, garden pieces, roofs and frames, roads), built where you put them, fitted to your own ground, drawn with
KonstruktJS's own merged meshes and grain, and made solid from the very triangles that are drawn: decks, steps, bridges and wall tops
to stand on, walls and posts to bump into. No engine, no build step: plain ES modules, three.js for the picture.

## Try it

From the repository: serve the folder over http and open `parts/konstrukt/example.html`. A red walker goes up the terrace steps,
over the arch bridge and along the boardwalk; a tap adds one more structure of the next kind.

Take it with you, without the rest of Nature Studio:

    node tools/parts.mjs copy konstrukt ../my-structures

## Put it in your own game

1. **The rules**: `const host = await KonstruktHost.open({ ground })`, then `host.place({ kind, preset, at, turn, length, options })`
   for each structure. `kind` is one of `KINDS` (`js/konstrukt/menu.js` sorts them into groups); `preset` one of KonstruktJS's own
   studio presets (`presetsOf` in `js/konstrukt/recipe.js`); `options` only what differs from it (KonstruktJS's own names).
   `host.support(x, z, maxY)` is the height one stands on. A structure's `solids` are things in the form of `js/move/solids.js`
   (`near`, `span`, `top`, `topMax`, `botMin`): a game with its own collision can read their rectangles instead (`rectanglesOf` in
   `js/konstrukt/solid.js` gives them in the structure's own frame).
2. **The picture**: `dressModel(K, model, P, y0, id)` (`js/konstrukt/look.js`) places the structure, shares one material per
   KonstruktJS material name between all of them (so 20 structures still switch no program), gives wood and stone their grain and
   keeps the matrices of what never moves (KonstruktJS's `staticSubtree`). `waterOf` gives a pool, a basin or a rill its water.

In Nature Studio the switch is `js/design/structures-edit.js` and `js/ui/build-drawer.js` (the Build menu of Design mode), and the
solids go to the body's own world (`js/move/world.js`); they stay behind when the part is taken.

## Which file does what

| File | What |
|---|---|
| `js/konstrukt/menu.js` | the groups of the menu: every kind once |
| `js/konstrukt/recipe.js` | a placed structure as KonstruktJS wants it: its path, settings, preset; builds it on your ground |
| `js/konstrukt/solid.js` | the drawn triangles laid on 0.2 m columns, joined into rectangles, made into things to stand on and bump into |
| `js/konstrukt/look.js` | the picture: shared materials, grain, still matrices, cheap picking, water |
| `vendor/konstruktjs/` | KonstruktJS itself, unchanged, with its studio's catalogue (`demo/`) |

## What it does not do

Moving parts (gates, swing seats, a sluice's shutters) stay as built. A rope, a net or a cloth is as hard as a wall. A pool is not
dug into your ground: it stands on it, or your ground has to give way under its waterline (Nature Studio lowers the ground there for
the body only). Structures that need ground of a certain shape (a driveway's level tracks, a covered bridge's stair approach) are
built level where your slope is too steep for them.
