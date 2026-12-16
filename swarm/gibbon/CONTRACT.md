# Gibbon mode: what the three builders share *(2026-12-13)*

The wish: *"build gibbon mode where you can play as a gibbon so you should be able to climb and swing like a gibbon.
I think we'll need some really good branches to use this mode in so maybe you should start by building some good trees with good
branches that are like a jungle gym or something like that and then build the locomotion around that."*

The test of the whole: hold the stick forward and one button, and a gibbon goes hand over hand through the crowns, lets go, flies,
catches the next branch and never looks as if a rail carried him. Every branch that is seen can be held; nothing that is held is unseen.

## Already there (branch `feat/gibbon`, do not change without telling the integrator)
- `js/move/gibbon-size.js` sizes and the spacing of holds. `js/move/limbs.js` (`Limbs`): the branches, one list for drawing and holding.
- `tests/limbs.test.mjs`. Spider mode (`js/move/web.js`) is the nearest example of a movement of its own: how it hangs in
  `js/move/rules.js`, `input.js`, `follow.js`, `effects.js`, `play-hud.js`, how `tests/move-web.test.mjs` and `tests/spider-page.mjs` test it.

## Measured on real gibbons (for feel, not to copy blindly)
- Handholds in the lab 0.80, 1.20, 1.60, 1.72, 1.95 and 2.25 m apart. Hand over hand with one hand always on at slow speed, with a flight
  between holds when fast; the change comes at a Froude number (v² / g L, L = the length he hangs) of 0.3 to 0.6. Speed and stride length grow
  together. (Chang, Bertram, Lee 2000, Am J Phys Anthropol 113, abstract.)
- Wild gibbons cross gaps of more than 10 m; take-off from the legs, flatter the faster. Walking upright on a pole of 0.15 m. (Channon et al. 2012; Vereecke et al. 2006.)
- Siamangs weigh 8.5 to 12.5 kg; thigh 0.19 to 0.22 m, shin 0.19 to 0.21 m, foot 0.09 to 0.11 m (Channon et al. 2009, PMC2766056, table 1; masses also Michilsens et al. 2009, PMC2750765). The arm and trunk lengths in gibbon-size.js are the integrator's estimate [E]: no table was found.
- He pumps: lifts the legs and bends the free arm going up, stretches going down; the trunk turns about the holding hand, about half a turn
  from hold to hold, so the face looks along the way and the chest swings from side to side; the free arm reaches out early and long.

## The grove: `js/world/grove.js` (lane `grove`)
- `planGrove({ seed, groundAt, bounds, blocked(x, z, r), at }) → { trees, limbs }`, plain data, the same every time, runs in node. `limbs` is the list for
  `new Limbs(...)`: `{ id, tree, kind: 'limb' | 'trunk' | 'vine', pts: [x, y, z, r, ...] }` root to tip, in the world. At least 12 points on a long limb: smooth.
- `buildGrove(plan, ...) → THREE.Group`, drawn from exactly those points and radii (wood may have bark relief up to 15 % of the radius, no more).
- It appears only in gibbon mode, where there is room, or with the forest's own trees in its way left out of the drawing while it is there.
- Site object: `site.grove = { plan, limbs: Limbs, group, start: { x, y, z, yaw } }`; made when gibbon mode is first turned on, freed with the site.

## The body while he is a gibbon: `js/move/gibbon.js` (lane `motion`) writes, `js/anim/gibbon.js` (lane `body`) only reads
`b.pos` is under his hips by `GIBBON.hip` (his soles when he stands), so cameras and shadow keep working. `b.vel`, `b.yaw` as ever. `b.state` is one of the
known ones where it fits (`ground`, `air`) and `'limb'` whenever he holds, hangs from or stands on wood. And `b.gib`, one object for his whole life:

    gait     'brach' hand over hand | 'hang' still or slow | 'fly' between holds | 'stand' | 'walk' on a limb or the ground, upright | 'climb' a trunk or vine
    up       { x, y, z }  unit vector hip to shoulders (the trunk); face  { x, y, z } unit vector the chest looks along (square to up)
    hand     [left, right], each { on: bool, x, y, z, r, tx, ty, tz, limb, s, t }   where it holds (the middle of the branch, its radius and direction) or
             last held; t = seconds since that changed
    foot     [left, right], the same
    next     null or { i: 0|1, x, y, z, r, tx, ty, tz, in: seconds }   the hold the free hand i is going to, and when it will have it
    arc      -1 .. 1   where he is on the swing (-1 behind the hold, 0 under it, 1 ahead of it);  pull 0..1 the load on the arm, 1 = about 3 g
    drive    0..1 how hard the person pushes forward
Events (`js/move/events.js`): `{ type: 'gibbon', what: 'catch' | 'release' | 'miss' | 'leap' | 'land' | 'call', hand, limb, speed }` beside the usual ones.

## The figure (lane `body`)
Registers `'gibbon'` with `registerAnimator` (`js/anim/interface.js`: update, draw, anchor, joints, updateGhost, firstPerson, dispose, legLength, fig, ghost). Own skeleton from `gibbon-size.js`,
own body made by a script in `tools/anim/gibbon/` with Blender 4.4, our own work, nothing downloaded. Hands are on their holds to within 1 cm.

## The trees up close
`swarm/gibbon/CLOSE-TREES.md`: another lane (`swarm/gibbon/trees`) makes wood, bark, twigs and leaves that hold up from very near, with `dressLimbs(limbs)` for the grove. The grove keeps its own drawing until that is merged.

## For all
- Plan rules of `swarm/README.md` hold: `?classic=1` loads no new file; only CC0, MIT, CC BY or own material; local commits only, no push, no installs, servers on 127.0.0.1 only;
  graphics-card work through `tools/with-gpu.mjs` (a fair queue, waits of an hour happen: collect what you want to see, then go once); tests that are real.
- 60 ticks a second, two steps a tick, the same run every time: no Math.random, no clock in the rules. Frame time with the grove in view: at most 12.5 ms GPU median at 1280 x 800 on this PC's GTX 980.
