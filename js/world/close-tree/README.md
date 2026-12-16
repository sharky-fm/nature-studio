# Trees that hold up from a squirrel's eye

Asked for in `swarm/gibbon/CLOSE-TREES.md`. One tree as plain data, one smooth skin to run on, and a drawing of that very skin. `?closetree=1` (also `=beech`, `=tulip`, `=grove`; `&seed=`) puts one near the intro course of creek-valley with a camera that goes round, up the trunk, out along a limb and into the twigs.

| file | what it does |
|---|---|
| `kinds.js` | the numbers that make an oak an oak: how it shares light out, when it lets a branch go, how its limbs sink, its roots |
| `skeleton.js` | grows the skeleton year by year: buds get the light the crown lets through, share it, die in the dark; limbs sink under their load and turn up again; every shoot adds wood all the way down |
| `grow.js` | `growCloseTree()`: limbs out of the skeleton (the thicker, straighter child goes on at a fork), roots, dead stubs, hole, scar, a limb that lies on another. `limbs` is the list of `js/move/limbs.js` |
| `dress.js` | twigs, leaves and acorns, each leaf with a place on its twig; how much sun and sky gets to any place in the crown; `sprout()`: thin wood for limbs somebody else grew |
| `bark.js` | `Bark`: the skin as a distance field with questions: `project`, `walk`, `ray`, `near`. Joints are melted, a ridge stands in the crotch |
| `skin.js` | the same skin as quads: sleeves round the limbs, nets over the joints, a finer patch for hole and scar |
| `build.js`, `worker.js` | all of the above in one go, away from the picture |
| `draw.js`, `glsl.js` | the drawing: bark that stands out as a surface round him, leaves, twigs, acorns, shadows |
| `leaf-shapes.js` | outlines of the leaves, made by `tools/trees/leaves.py` together with their picture |
| `behind.js` | `soften(true)`: the forest behind hazier and simpler while the lens is near |
| `demo.js` | the hidden page switch |

## Using it
    import { openCloseTree, tierOf } from './close-tree/index.js';
    const T = await openCloseTree({ seed: 7, kind: 'oak', at, groundAt, ...tierOf(quality.tier) }); site.group.add(T.group);
    const o = T.bark.contact(); T.bark.project(at, o); T.bark.walk(o, dir, speed * dt);      // he
    T.focus(o, 0.09); T.push(0, o, 0.14, 1); T.shake(1) /* he lands */; T.update(camera, dt); // before every picture; camera.near about 0.02

- `project` gives the nearest place of ALL wood within half a metre, also for a body that hangs 20 cm over it (tested at 4, 6, 10 and 20 cm: 1 of 20,000 answers is 2 cm too far).
- `near` names only places that are open skin: where a limb's nearest place lies inside the one that carries it, the next one along it is given.
- `project` and `walk` take 2 to 5 microseconds and allocate next to nothing. `walk` never goes farther than asked and turns `dir` with the skin. `ray` takes about 10 and `near` about 20 to 35: once a tick, not for every limb.
- A place on the skin has `limb`, `s` (metres along it) and `r` (how thick). `tree.limbs[limb].part` is `'root'`, `'stub'` or nothing.
- The cracks of the bark go inwards from the skin, at most 8 mm, and only within 1.15 m of `focus`. Soles stand on the skin, that is on the ridges.
- Twigs (under 4 mm) and leaves are only drawn: they bend for wind, pushers (`push`, six of them) and `shake`. Everything in `tree.limbs` stands still.
- Where two limbs cross without growing together the skin has a hard valley; a centimetre of melting makes it passable. He can turn by more than 30 degrees within 3 cm there (about once in 15 m of running): his body needs its own smoothing.
- `T.shake(v)` when he lands: the twigs round `focus` go down by up to 4 cm and ring on for a second. Two landings can overlap.
- The tree takes seconds to build (below). Call `openCloseTree` as soon as it is likely that the mode will be used, keep the promise, and put `T.group` into the scene when it begins.

## How the drawing keeps its promises
- Where a limb begins, on the middle line of the one that carries it, it is a little thinner than that one and the two do not melt yet; the melting grows to its full width on the way out (`inner` in bark.js). So at no fork, however flat, does a cut end look out, and sleeve, collar and net only have to agree.
- Over a joint, and wherever the bark's picture would be drawn out (skin.js `strain` notes it with the corner), curled bark without a direction lies: the same picture from three sides, bent by noise, with a third of the relief.
- One fragment program for all wood, so sleeve, net, patch and collar look the same where they overlap. Each corner knows its own limb and the one it meets (direction round it, metres over girth along it); the bark's picture goes a whole number of times round a limb, twice as often on one twice as thick, and heights decide which of two pictures wins where they meet.
- Leaves have no cards: every leaf is a leaf, three shapes of it. A shape has slid into the next simpler one before it is exchanged; far away fewer and larger ones are drawn, a leaf that goes has shrunk to nothing.
- Light in the crown: a block of numbers (40 cm cells) for sun and sky, broken into flecks, and a shadow map of 1.5 to 11 m round `focus`.

## Looking at it without a graphics card
`node tools/trees/probe.mjs oak 7 out.json` (numbers and lines), `python tools/trees/lines.py out.json out.png`, `node tools/trees/clay.mjs oak 7 fork foot "whole:leaves=1"` (the skin in clay). With one: `node tools/trees/shots.mjs --views "limb:s=3;dist=0.4,twig" [--perf]`.
Tests: `tests/close-tree.test.mjs` (shape), `close-tree-bark.test.mjs` (walks), `close-tree-skin.test.mjs` (drawn skin against `Bark`, 3 mm).

## What it costs *(2026-12-14, GTX 980, 1280 x 800, whole picture with the forest of creek-valley, GPU median in ms)*
| | 10 m | 22 m | along a limb, 60 cm | 25 cm | trunk, 60 cm |
|---|---|---|---|---|---|
| oak 7 | 10.2 | 9.2 | 8.6 | 8.4 | 8.2 |
| beech 2 | 9.9 | 9.0 | 9.5 | | 8.2 |
| tulip 4 | 9.0 | | 9.0 to 10.2 | | |

In the twigs of the beech 9.0. At a phone's size with the low tier 7.3 and 6.9 (beech). The gibbon's whole grove dressed: 14.0 from 14 m, above the 12.5 of CONTRACT.md.
Growing on that PC while it was busy: 0.6 to 1 s for the tree, 5 to 8 s with its skin, all in the worker; low tier 2 s. `dressLimbs` on the grove: 9 s.
Leaves: oak 79,000 (785 m2), beech 190,000 to 220,000 (about 850 m2), tulip 66,000 (660 m2).

## Known and left
- Where the lens comes nearer than about 15 cm the photograph behind the bark runs out and turns soft and blotchy. He is followed from 35 cm on.
- Curled bark over a joint looks a little like marbled paper from 15 cm.
- The shady side of a beech's trunk is browner than a real one: the light that comes from the ground there is brown.
- About 1 look in 2000 at a fork meets the drawn skin more than 6 mm behind the one he runs on; in about 1 of 8000 it goes through the soft web between two limbs that only touch.
- On the low tier one sees a small step where a coarse sleeve meets a net.
