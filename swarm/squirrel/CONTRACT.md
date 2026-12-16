# Squirrel mode: what the two builders share *(2026-12-14)*

The wish: *"Let's also add a squirrel mode, where you are a squirrel, so it has to zoom way in and you can jump around a tree."*

The test of the whole: on a phone, with one thumb and one button, a squirrel races round a trunk in spirals, runs out along a limb until it bends, leaps to the next one, catches it with
its front feet and is gone round the other side. The tree is the whole world, big as a cathedral. It never looks like a toy on rails, and one never loses sight of where up is.

## Already there
- **The tree:** `js/world/close-tree/` (README.md there). `openCloseTree(...)` grows it in a worker (5 to 8 s: start it early, show a short wait that is nice to look at); `T.bark` (`Bark`: project, walk, ray, near, field; no allocation)
  is the one surface he runs on; `T.focus`, `T.push`, `T.shake`, `T.update`, `T.tree.anchors`, `soften(true)`. `?closetree=1&site=creek-valley` shows it.
- **The modes:** `js/move/modes.js` `registerMode({ id: 'squirrel', ... })`: the picker, `?mode=squirrel`, enter and leave. Spider mode (`js/move/web.js`) and, on other branches, gibbon mode (`swarm/gibbon/motion`: js/move/gibbon*.js)
  and climbing (`swarm/moves/climb`) show how a movement of its own hangs in `rules.js`, `input.js`, `follow.js`, `effects.js`, `play-hud.js`. Read them, copy what is good, depend on none of them.

## Size *(E = estimate, to be checked by the body lane against a source and corrected here)*
An eastern grey squirrel: head and body 0.25 m [E], tail 0.21 m [E], 0.5 kg [E], back 0.07 m over the bark when he runs. Numbers in `js/move/squirrel-size.js` (body lane writes it in its first commit, motion lane merges it).
What is known of fox squirrels jumping (Hunt et al. 2021, Science, "Acrobatic squirrels learn to leap and land on tree branches without falling"; read what can be read openly and say what you read): they trade the bend of a branch against the gap, land front feet first, swing round the branch when they come too fast or too slow, and push off a wall on the way. Fast bounding; leaps of two metres and more.

## The body while he is a squirrel: `js/move/squirrel.js` (lane `motion`) writes, `js/anim/squirrel.js` (lane `body`) only reads
`b.pos` is the place on the skin (or the ground) under his middle, so camera and shadow keep working; `b.vel`, `b.yaw` as ever; `b.state` is `'bark'` on wood, `'ground'`, `'air'`. And `b.sq`, one object for his whole life:

    gait    'sit' upright on his haunches | 'cling' still, flat on the bark | 'walk' | 'trot' | 'bound' the gallop, hind feet together | 'leap' in the air | 'land' | 'swing' under or round a thin branch after a catch | 'fall' spread flat
    up      { x, y, z }  the skin's outward direction under him, smoothed (in the air: where his back is);  face { x, y, z }  unit vector along his spine, square to up
    phase   0..1 of the stride, stride: metres of one;  speed m/s along the skin;  turn  rad/s about up;  bend  how the skin curves under him, head to tail (1/m)
    foot    [front left, front right, hind left, hind right], each { on: bool, x, y, z, nx, ny, nz, t }   its place on the skin, or the last one; t = seconds since that changed
    next    null or { x, y, z, nx, ny, nz, limb, r, in: seconds }   where he will land, from take-off on
    girth   radius of the wood he is on (m; big = trunk or ground);  sag how far the branch is bent under him (m)
    alert   0..1 and look { x, y, z }: what he looks at
More in `b.sq` since the first version (lane `motion`): `lift` m his middle is over where it would be on flat skin, where he spans a crotch (the middle of his body is pos + up * (half his height + lift)); `aim` as `next`, while Jump is held; `hold` 0..1 how long it is held: he crouches; `swing` { x, y, z the way of the limb, a how far round it, go, dir } while gait is 'swing'.
Short skips (over a crotch, past a shoot; 0.07 to 0.22 s) are gait 'leap' with `next` set, as a leap is, but are told only as a 'step'. In water `b.pos` is 3 cm under its face and he goes at most 0.85 m/s (walk, trot).
Events (`js/move/events.js`): `{ type: 'squirrel', what: 'leap' | 'land' | 'slip' | 'acorn' | 'chatter' | 'step', limb, speed }`.

## For all
- `swarm/README.md` holds: `?classic=1` loads no new file; only CC0, MIT, CC BY or own material; local commits only, no push, no installs, servers on 127.0.0.1 only; graphics-card work only through
  `tools/with-gpu.mjs` (a fair queue, waits of an hour happen: collect what you want to see, then go once); tests that are real. Never bake, copy or name anything from Mixamo or from `assets/private/`.
- 60 ticks a second, two steps a tick, the same run every time: no Math.random, no clock in the rules. At most 11 ms GPU median at 1280 x 800 for the whole picture on this PC's GTX 980, and at most 3 ms of JavaScript a tick for him and the camera together.
