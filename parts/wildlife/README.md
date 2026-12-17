# Wildlife

Animals living round a player on their own: butterflies and bees over the grass, hares and rabbits in the open, deer, foxes and
squirrels in a wood, blackbirds and robins in a hedge, ducks, coots and fish in a pond, frogs and herons on its bank, gulls over the
sea, chamois and marmots on steep mountain grass. Each kind lives on its own ground, comes and goes as the player moves, and runs or
flies off when he comes close. The animals, their models and how they behave are [animaJS](https://github.com/maxliebscher/animaJS)'s
(MIT); this part keeps a population of them alive round somebody who walks through a big world.
No engine, no build step: plain ES modules, three.js for the picture.

## Try it

From the repository: serve the folder over http and open `parts/wildlife/example.html`.

Take it with you, without the rest of Nature Studio:

    node tools/parts.mjs copy wildlife ../my-wildlife

The copy brings six of animaJS's model packs (insects, butterflies, hares and squirrels, fish, frogs). The other packs are in
`assets/animals/` of Nature Studio or in animaJS itself; put them in the same folder and the deer, birds and the rest come too.

## How to use it in your game

    import { createLiving } from './js/wildlife/living.js';
    import { makeLivingLook, packLoader } from './js/wildlife/look.js';

    const models = new Map();
    const living = createLiving({ host: { groundAt, habitatAt, waterAt, trees, bounds, has: (key) => models.has(key) }, amount: 'some' });
    const look = makeLivingLook({ parent: scene, living, models, groundAt, waterAt });
    const loader = packLoader('assets/animals/');

    // every frame
    living.step(dt, { player: { x, z, speed }, eye: camera.position });
    for (const want of living.wanted) loader.load(want, models);   // (once each; one at a time is kinder to the network)
    look.update(camera);
    renderer.render(scene, camera);

What your world tells it (`host`, in metres, Y up):

| | |
|---|---|
| `groundAt(x, z)` | the ground's height |
| `habitatAt(x, z)` | what the ground is there: `'meadow'`, `'woodland'`, `'hedgerow'`, `'water'`, `'shore'`, `'town'`, `'alpine'`, `'sea'`, `'tropics'`, or `null` where nothing lives (a house) |
| `waterAt(x, z)` | the height of the water's face, `NaN` where there is none (fish swim below it, ducks on it) |
| `trees(x, z, reach)` | trunks near: `{ x, z, r, H, base }`; birds perch in their crowns, nobody stands in them (optional) |
| `solid(x, y, z)` | inside rock (optional) |
| `inView(x, z)` | the camera sees that spot: new animals come where he is not looking (`look.inView` is one) |
| `bounds` | `{ minX, maxX, minZ, maxZ }`: where they may go at all |
| `site` | `{ month, hour, weather: 'sun' / 'cloud' / 'rain' }`: who is out (rain brings out the snails; in January, which is what Nature Studio makes of snow, hardly anybody) |

`js/wildlife/cast.js` says who lives on which ground, and how many there are with `'some'` (26 within 55 m) and `'lots'` (72 within
80 m). Change those tables for your own world.

## What it costs

Measured in Nature Studio on 2026-12-18 (`tests/wildlife-page.mjs --only perf`, a desktop with an NVIDIA card, 1280 x 800, standing
in the ski hill's forest): with `'some'` (26 animals) the simulation took 0.1 ms a frame and the picture 0.3 ms, 4 to 8 draws and
about 13,000 triangles; with `'lots'` (72 animals, 31 to 34 kinds) 0.3 ms and 0.5 ms, 13 to 14 draws and about 20,000 triangles.
Near animals are worked out 30 times a second, those farther than 10 m 10 times and those farther than 35 m twice; far ones are
drawn with animaJS's light models and their poses reused for a few frames.

## What it does not do

Keep animals where he has been (new ones come when he returns), share them between players (each sees his own), shadows, or know
your solid things beyond `trees` and `solid`. There is no clock in it: hour and month are what you give it.

Everything here comes from somewhere: see `CREDITS.md` (animaJS by Max Liebscher, MIT; its insect models adapt InsectWorld by xr843,
MIT, notice in `assets/animals/InsectWorld.txt`).
