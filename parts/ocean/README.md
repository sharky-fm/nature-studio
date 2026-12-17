# The sea

A sea made from the wind: directed-ocean's FFT ocean (MIT) in three.js. A JONSWAP spectrum from the wind and its fetch, with a
swell from far away, is cut into three square patches that repeat (384 m, 72 m, 13.5 m); every frame an inverse FFT on the GPU
turns them into waves, with whitecaps where the face folds over that last a while and drift with the wind. The same waves are
worked out on the CPU, so what floats or swims rides exactly what is drawn (within a centimetre or two).
No engine, no build step: plain ES modules, three.js for the picture.

## Try it

From the repository: serve the folder over http and open `parts/ocean/example.html`. Keys 1 to 4: calm, fair, rough, storm.

Take it with you, without the rest of Nature Studio (17 files with the credits and licences, 0.8 MB, three.js included):

    node tools/parts.mjs copy ocean ../my-sea

## Put it in your own game

1. **The sea's numbers.** `new OceanHost({ wind })` (`host.js`): wind in m/s, the way the waves run, the fetch, a swell.
   `host.setWind(w)` later: the sea grows into the new one, the long waves slower than the short ones.
2. **The rules**, once a frame: `host.tick(dt)`. Ask `host.height(x, z)` for the face anywhere (metres over the still water);
   `host.body` is a buoy floating on it, the example of something that floats.
3. **The picture**: `const waves = createOceanWaves(renderer, host.sea)` once, `waves.update(host.time, dt)` every frame before
   drawing, and a material that reads `waves.uniforms` (`look.js` is the plainest one; it must use the same time as the CPU).

`example.js` does exactly these three things.

## Which file does what

| File | What | Needs |
|---|---|---|
| `js/world/ocean/spectrum.js` | the spectrum from the wind, the cascades, how a sea grows into the next. The numbers to tune are in `OCEAN` | nothing |
| `js/world/ocean/surface.js` | the same waves on the CPU: an FFT of the two coarser cascades every 0.125 s, in pieces between frames, interpolated | nothing |
| `js/world/ocean/waves.js` | the waves on the GPU: the modes at time t, the Stockham FFT, the patches with normals and foam, in render targets | three.js |
| `js/world/ocean/look.js` | the plainest material for them: sky, sun, deep water, foam | three.js |
| `js/world/ocean/foam.js` | a seamless picture of sea foam (web, bubbles, mist) for a nicer material | nothing |
| `parts/ocean/host.js` | the smallest world: a wind, a clock, a buoy | three.js (Vector3) |

## What it does not do

No shore: Nature Studio's own sea (`js/world/shore/sea.js`, not part of the copy) adds the beach, rocks, depth, haze and the view
from under the water. No WebGPU path: directed-ocean has one; here three.js's WebGL2 renderer does everything. No spray.

## Where it comes from

directed-ocean by Directed Games, https://github.com/directed-games/directed-ocean, MIT, Copyright (c) 2026 Directed Games and
directed-ocean contributors. `CREDITS.md` and `THIRD-PARTY-LICENSES.md` go with every copy.
