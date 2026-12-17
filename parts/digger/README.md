# The digger: a bulldozer, a backhoe and dirt

A square of dirt over any ground, made of points 40 cm apart, and two machines that drive on it. The bulldozer's blade cuts what
stands over its edge and pushes it along in front of it; raise the blade and the pile stays there. The backhoe's loader scoops a
bucket full while it drives and tips it out; turned round, its arm (boom, stick, bucket) digs a hole and drops the dirt beside it.
Nothing is made or lost: every cubic metre cut goes into a bucket or in front of a blade and comes down again somewhere. Loose dirt
slides until no slope is steeper than 35 degrees, the angle of repose of dry dirt, so a tipped load becomes a cone and the walls
of a hole fall in. The ground with the dirt in it is a function `groundAt(x, z)`: give it to whatever walks, and it walks up a
heap and down into a hole. No engine, no build step: plain ES modules, three.js only for the picture.

## Try it

From the repository: serve the folder over http and open `parts/digger/example.html`. W S drive, A D turn, Space and C the blade
(or the loader, or the arm) up and down, F and G tilt the blade or scoop and dump, T turns the backhoe round to its arm, Tab (or a
tap) the other machine. Left alone, the bulldozer pushes dirt by itself.

Take it with you, without the rest of Nature Studio:

    node tools/parts.mjs copy digger ../my-dig-site

## Put it in your own game

1. **The rules**: `const site = new DigSite({ x, z, size: 36, ground })` (`js/dig/dig-site.js`): `ground(x, z)` is your ground.
   Once a tick: `site.step(1 / 60, { dozer: hands, backhoe: hands })`. The hands are numbers from -1 to 1: `drive`, `steer`,
   `lift`, `curl` (scoop +, dump -), `tilt` (the blade), and `dig: true` for the backhoe's arm (then `drive` reaches out and
   `steer` swings). `host.js` is the smallest game that does this.
2. **The ground**: ask `site.groundAt(x, z)` wherever you asked your own ground before. Your ground's own mesh must not show
   through a hole: lower it under the square (Nature Studio moves the ground's points inside the square 9 m down).
3. **The picture**: `dirtLook(site.field)` and `machineLook(machine)` for each of `site.machines`; `update()` on all of them
   once a frame. Only the rows of dirt that changed are worked out again.
4. **Keeping it**: `site.save()` is a short string (millimetres, only where something changed); `site.load(s)` puts it back.

`example.js` does exactly these things.

## Which file does what

| File | What | Needs |
|---|---|---|
| `js/dig/dirt.js` | the dirt: points, cutting, putting down, the sliding, keeping. The numbers to tune are in `DIRT` | nothing |
| `js/dig/machines.js` | the bulldozer and the backhoe: driving over the ground, the blade, the loader, the arm. Their sizes in `DOZER`, `BACKHOE` | nothing |
| `js/dig/dig-site.js` | the square and the two machines together, `groundAt`, one step, reset, keeping | the two above |
| `js/dig/dirt-look.js` | the dirt's mesh: bare earth, a darker heap, a darker and damper hole | three.js |
| `js/dig/machine-look.js` | the machines out of boxes and cylinders, every moving part a part of its own | three.js |
| `parts/digger/host.js` | the smallest game: a ground, the site, one machine driven, a little show | three.js (Vector3) |

## What it does not do

The dirt is one height per point: no overhangs, no tunnels. It does not get wet or packed, the tracks leave no marks, and the
machines do not slide down a slope, tip over or push each other. They are drawn from plain shapes, not models.

## Where it comes from

Written for Nature Studio (2026-12-17). The sliding is the "thermal erosion" of heightfields (a slope steeper than the talus angle
gives the difference away to the lower neighbour), from F. K. Musgrave, C. E. Kolb and R. S. Mace, *The synthesis and rendering of
eroded fractal terrains*, SIGGRAPH 1989: a published method, written here from scratch. No code or model was taken from anyone
(the open ones looked at are in `CREDITS.md`). `CREDITS.md` and `THIRD-PARTY-LICENSES.md` go with every copy.
