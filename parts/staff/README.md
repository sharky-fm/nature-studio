# The staff

A man with a wooden staff (a bo, 1.9 m): he carries it in both hands, vaults walls and logs on it, spins it, plants it and flips
off it, and runs up a wall with it braced at the wall's foot and flips back off. The tip of a planted staff stands on the ground,
both hands stay on the staff in every move, and a carried staff tilts and slides in his hands rather than go into a wall or the ground.
No engine, no build step: plain ES modules, three.js for the picture.

## Try it

From the repository: serve the folder over http and open `parts/staff/example.html`.

Take it with you, without the rest of Nature Studio:

    node tools/parts.mjs copy staff ../my-staff

## The moves

| Move | How | Points |
|---|---|---|
| Staff vault | Jump at a run (3 m/s or more): the tip goes in just before the wall, he goes up and over beside the staff, it comes with him | 150 |
| Staff hop | Jump at a jog: the same, lower and shorter | 100 |
| Figure-8, Helicopter, Behind-the-back, Low sweep | 1, 2, 3, 4 on his feet, standing or running | 70 to 80 |
| Plant flip | Grab at a run: the tip ahead, up it, a front flip | 170 |
| Plant back flip | Grab standing: a back flip off it | 160 |
| Plant side flip | 5: the tip beside him, a side flip | 160 |
| Pole kick | 6: round the planted staff, legs out | 150 |
| Wall plant flip | Grab with a wall or a trunk ahead: the tip at its foot, two steps up it, a back flip off it | 190 |

`STAFF_MOVES` in `js/move/staff.js` is the same list, with a category (`Staff`) for a list of all moves.

## Put it in your own game

1. **The rules**, 60 times a second: `host.tick({ x, z, run, jump, action, trick })`. The rules of the staff only do what the staff
   does; walking and falling are the host's (in Nature Studio, `js/move/rules.js` asks `R.staff.step(R, dt, w)` before its own
   steps). `host.js` is the smallest world it can play in, and the list of everything the rules ask of you: `support`, `inside`,
   `probeObs`, `move()`, `emit()`.
2. **The hands**, after each tick, on your own skeleton's pose: `holdStaff(A, body, dt)` (`js/anim/staff.js`). `A` has the rig
   (`js/anim/skeleton.js`), the pose `out` and its joints `G`, and the world (`inside`, `groundAt`). It leaves `A.staff`:
   the staff's middle and the way it points, and puts both arms on it (two bones and a hinge each, `js/anim/ik.js`).
3. **The wood**: `new StaffLook(scene).show(A, alpha)` (`js/anim/staff-look.js`).

`example.js` does these three things with a plain jointed man. In Nature Studio the man is the athlete, his body on the planted
staff is `staffPose` of `js/anim/staff.js`, and Mesh2Motion's polearm-idle, staff-spin and kick-spin (CC0) give his back when he
stands still, his sway in the figure-8 and his legs in the pole kick (`assets/anim/staff-clips.glb`, made by
`tools/anim/make_staff.py`; not part of this copy).

## Which file does what

| File | What | Needs |
|---|---|---|
| `js/move/staff.js` | the rules: when a move can be done, where the tip goes in, the way over, the flips. Its numbers are in `STAFF` at the top | no page, no meshes |
| `js/anim/staff.js` | where the staff is at every tick, both hands on it, out of walls and the ground; the body on the planted staff | no three.js |
| `js/anim/staff-look.js` | the wood | three.js |

## Good to know

- The staff is only so long: when his hips are farther than `STAFF.reach` (2 m) from the planted tip, it comes off the ground with him.
- A Jump a little early for a wall ahead is kept for `STAFF.wait` (0.45 s) until the staff reaches it.
- Elbows point down and out, out to the side with the hands over his head, always the same way round (`firm`), so they never flip.
- Numbers of every move on the real athlete: `node tests/staff.test.mjs --table`; pictures: `node tools/anim/film_staff.mjs all`.
