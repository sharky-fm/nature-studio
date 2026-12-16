# The gibbon

A gibbon who travels hand over hand through any list of branches: he swings, lets go, flies and catches the next one. Nothing
pulls him to a branch; he looks two or three holds ahead and picks one that his swing and his flight really meet.
No engine, no build step: plain ES modules, three.js for the picture.

## Try it

From the repository: serve the folder over http and open `parts/gibbon/example.html`.

Take it with you, without the rest of Nature Studio (37 files, 2.3 MB, three.js included):

    node tools/parts.mjs copy gibbon ../my-gibbon

## Put him in your own game

1. **Branches.** A list of `{ id, tree, kind, pts }`, `pts = [x, y, z, radius, ...]` in metres from root to tip.
   `kind`: `limb` (held; walked on when thick), `trunk` (climbed), `vine` (hangs). Hands close round a radius of 1.5 to 7.5 cm.
   Holds 0.8 to 2.25 m apart let him go hand over hand, 1.5 m is easiest; a flight of up to 8 m is safe.
2. **The rules**, 60 times a second: `host.tick({ x, z, swing, jump, down })`. `host.js` is the smallest world he can live in.
   It is also the list of everything the rules ask of you: the height of the ground, what he can stand on, what he must walk round.
3. **The figure**, after each tick: `figure.update(host.body, { dt, t, snap })`, and once per picture `figure.draw(alpha)`.

`example.js` does exactly these three things.

## Which file does what

| File | What | Needs |
|---|---|---|
| `js/move/gibbon.js` | the rules: swing, fly, climb, walk, land. Every number that can be tuned is in `GIB` at the top | no page, no meshes |
| `js/move/gibbon-plan.js` | which hold comes next, and the pendulum itself (`arm()`) | nothing but numbers |
| `js/move/limbs.js` | the branches, and quick questions about them (`near`, `closest`, `at`) | nothing |
| `js/move/gibbon-size.js` | how big he is, and how far apart holds may be | nothing |
| `js/anim/gibbon-body.js` | the pose: where every bone is, worked out from the hold he is on. Not recorded | no three.js |
| `js/anim/gibbon.js` | puts pose and picture together; also draws other players and recorded runs | three.js |
| `js/anim/gibbon-sink.js` | the skin and the fur (the same skin drawn up to 14 times, a little farther out each time) | three.js r170 |

**Only the movement:** take `host.js`, the first four files and what they import. They run in plain node.
**Another animal on the same movement:** read `host.body.gib` (which hand holds what, which way is up) and pose your own model.

## Good to know

- The search for the next hold makes no new objects, so it leaves nothing to clean up in the middle of a swing.
- The fur may cost at most 0.6 ms of a GTX 980 at the distance of the chase camera (`tests/gibbon-studio.mjs --cost` measures it).
  On a phone it has 5 layers instead of 14.
- The fur changes three.js's own shaders. With a three.js other than r170, look at the fur first when something is off.
- If the model cannot be loaded, the app falls back to a simple figure that is not part of this copy.
- How real gibbons move, and the studies behind the numbers: `swarm/gibbon/CONTRACT.md` in the repository, and `CREDITS.md`.
- He was made by script for this project (`tools/anim/gibbon/`): no bought model, no recorded animation.
