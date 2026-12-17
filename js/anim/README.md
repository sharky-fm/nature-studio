# The athlete

From the body of the rules (`js/move/rules.js`) to the turn of every bone, 60 times a second. It only reads the rules; nothing in the game depends on it.

| File | Job |
|---|---|
| `interface.js` | the seam: what Move mode asks of any figure |
| `athlete.js` | the athlete behind that seam: loads the files, the ghost of a recorded run, the old figure when a file is missing |
| `performer.js` | one tick: pose for the state → leaning and knees → blend → feet → hands. **Start here** |
| `layers/` | what makes a clip a person, inside step 2: `body.js` breath, weight on one leg, landings through the spine; `gaze.js` head and chest to where he goes next; `arms.js` balance, flight, stumbles, loose arms, fingers; `index.js` the order |
| `gait.js` | strides by speed, all clips at the same moment of the stride (phase 0 = left foot lands, counted by the rules) |
| `feet.js` | planted feet roll on the ground and do not slide; swinging feet; small steps while standing |
| `craft.js` | a movement as a few poses in time, written as angles (hip flexion, knee, shoulder, ...) with a smooth curve through each |
| `plans-vault.js`, `plans-air.js`, `plans-climb.js`, `plans-sprint.js` | the moves made that way: six vaults; flights, drops, the landing that sticks; climb-ups, presses, step-ups, hanging; the sprint |
| `fit.js` | once, when a move begins: played through in advance on the real thing, so that hands land where the arms can bear, the body is drawn to them, feet and hips stay out of it |
| `moves.js` | which plan for which move, the moments its hands and feet hold, and playing it (old clip tracks too, for recorded runs) |
| `slab.js` | up a round rock, which has no edge: hands and toes in turn on the real curve; the way itself is in `js/move/traverse.js` (`lineOf`, `slabHips`, `slabHolds`) |
| `hold.js`, `holds.js` | hands and feet onto an edge, a rope, bark, the ground |
| `climb-pose.js` | on rock (state `skin`): the whole body turned to the surface, hands and feet on the holds the rules have chosen (`js/move/climb-holds.js`); instead of steps 1 to 5 |
| `blend.js` | dead blending at every switch |
| `blade.js`, `blade-skate.js`, `blade-look.js` | the skater: stances as lists of numbers, mixed, then bones; the skates; what is seen of them. Asked by `performer.js` when the state is `blade` (`figureFor`), with legs of its own (`own`) |
| `ik.js`, `skeleton.js`, `clips.js`, `quat.js` | arithmetic on flat arrays; no three.js, runs in node |
| `sink.js` | the picture: the skinned body, materials by role `athleteSkin`, `athleteClothes`, `athleteHair`; who runs (`?person=he|she`) and which file a device loads |
| `springs.js` | the bones of the skin that no clip moves: helpers that keep a bent joint round, springs for hem, trouser legs and hair (`Sink.tick`, once per tick) |
| `squirrel.js`, `squirrel-body.js`, `squirrel-plans.js`, `squirrel-tail.js`, `squirrel-sink.js` | the squirrel, behind the same seam (`swarm/squirrel/CONTRACT.md`): the animator, his poses on the bark, what hips and shoulders do in each gait, the tail, his fur. Films without a browser: `node tools/anim/squirrel/film.mjs` |
| `hands.js` | fingers on a flat rock, a limb, a rope, an edge |

**A crafted move.** The rules choose it and move the body: `acts.vaults` in `js/move/tuning.js` (by height, depth, speed and angle of the thing; speed kept; hips over it), `wayUp` in `js/move/traverse.js` (the hips over an edge in four parts:
to it, pull, press, stand). The picture is a plan: channels `hips`, `turn`, `spine`, `lLeg`, `rLeg`, `lArm`, `rArm`, `shrug`, each `[[u, angles...], ...]` in degrees, written for a jump off the LEFT foot, plus `hands` / `feet` / `wall`
`[limb, from, to, sideways, ahead (or m under the hips)]`. Change an angle, film it, look. The numbers need not be exact: `fit.js` and the pins put hands and feet on the thing.
Before something he can vault, the rules fit his last steps to it (`rhythm`, `b.fit`), so that the right foot is under him where he leaves the ground.

**Where he starts and what he sees.** A move takes him along its way with the speed he has that way and turns him to it at the speed of a body (`squareTo`, `across`, `drift`, `face` in traverse.js): what is behind him is kept in `b.turnFor`
until he has braked and turned. He brakes before what he cannot go over (`heed` in js/move/athlete.js). Leaning needs room (`Performer.room`): beside a rock he stays upright. On top of something his feet stay on top (`onTop`).
A hand goes where there is something to bear on (`fitMove`: along it, to the side, nearer to the other hand); where there is nothing it does not pretend. A foot on a face comes up it when the leg is straight (`upFace`).

**Looking at it without a browser.** `node tools/anim/film_tape.mjs climbup --state mantle --n 16` (or a tape file) writes a filmstrip of the real skin to `tests/out/s3/`
in a few seconds, without the GPU lock. `--wide` makes one picture of the whole way, the camera standing still: the best view of a hip path. `--list` names the scripts. The real picture: `node tools/clip.mjs --tape ...`.

**On rock.** `node tools/anim/film_climb.mjs climb` (`--list`, `cliff0` .. `cliff15 [--foot]`, `--views back,side,above,cam`): the same for climbing, the views turned with the rock; `cam` is what the
game's camera sees. Green dots are holds that are held, orange ones limbs on their way. Numbers: `node tests/anim-climb.test.mjs --say`, the movement itself: `node tests/move-climb.test.mjs --only crawl,spider,lines,foot,camera,same,others,cliffs`.

**Numbers.** `node tests/anim-parkour.test.mjs [--runs 100] [--table] [--only-runs --seed n --profile arcade --at 12.3]`: every move against `tests/reference/moves.json`, then runs through a field full of things: hands on what they hold, limbs out of rocks, no leaps.
 `node tests/anim-contact.test.mjs [--only rocks,edge,back,trunk,past,stand,hands,tour,steep] [--tours n] [--runs n] [--seed n] [--table]`: what he meets in the app, in the sizes the editor makes; the last two are runs through trunks, boards, limbs and rocks, and through the steepest woods.
 `node tests/anim-athlete.test.mjs [--table] [--hidden 10] [--seed n]`: gait against real strides, foot slide, joint jumps, on runs nobody has seen.
`node tests/anim-layers.test.mjs`: the layers. `anim-slopes`: feet on hills, up and down. `anim-moves`: climb-ups, trunk to deck, the running jump, hard landings. `anim-steep`: the steepest
banks of every site (`--table`, `--spots 5`). `anim-ghost`: recorded runs. `tests/move-way.test.mjs`: logs with something right behind them.

**Hills.** A foot's height is measured where its sole touches, heel and ball each on their own ground, and everything that follows the ground uses `track` (blend.js), which does not
hang behind a slope. Over 49 degrees the rules take over: `b.scramble` (hands and toes, `Performer.scramble`) or `b.slip` (down on the hip).

**A climber, not a frog.** The rules (`js/move/climb-holds.js`) give the rhythm: two feet while he hangs on long arms and hardly rises, then two hands while the legs push (`surge`). `climb-pose.js` draws it: the hips hang as
deep as the higher arm is long, shoulders back, the hip on the side that reaches comes to the rock and that knee turns in, hands hook an edge and lie flat only on ledges and in a chimney. A place that leaps is never shown: the end of
a limb goes on as it went and comes over like a spring (`target`), knees and elbows turn at a limited rate (`bend`). The last part of `anim-climb.test.mjs` measures all of it in degrees.
**Knees the way a hip turns them** (2026-12-17, "the legs are backwards"): `bend` turns a knee in the frame of its hip, measured round the line from hip to ankle
from where it goes when the hip only bends: out to his side up to about 105 degrees, in up to 57, never round his back. Out of the rock it turns the way the hip
allows from the rock nearest to it (a chimney's side wall: in); when it cannot, the hips come out from the rock (`stuck`). The toes point the way the knee does,
turned to the rock as far as an ankle turns, the heel down on a hold ahead. `node tools/anim/knees.mjs [script]` prints where every knee points per state;
`tests/anim-knees.test.mjs` fails when a knee goes past what a hip does, or the toes are more than 70 degrees from the knee, on any climbing script.

**Ghosts.** `AthleteAnimator.updateGhost` makes a body from a recorded frame: the rope from the recorded hands, the nearest trunk for a climb, and `g.span` (recorder.js) for the whole of a vault, climb-up or flight.

**Breakdance** (`break.js`, only loaded when somebody breaks; the rules are `js/move/break.js`, the moves themselves `assets/break` and, where somebody has put them by hand, `assets/private`).
The clips lie in the frame of a *stage*: a level floor that does not turn with the body. Every clip still heard in a blend goes on playing on its own stage, so limbs keep their speed; what bears weight is
locked to its spot until the clip lifts it. Whatever is told to be somewhere else at once (a hand that lets go, a new clip on top) goes there with the speed it has: `Ease`, `Roll`, `Bend` in `break.js`;
elbows and knees go round the line from shoulder to wrist as the blend has it, never through the floor and never over with a flip. How he gets from any moment to any move is worked out beforehand (`tools/anim/bake_break.py`: the cheapest way through all clips). To make it again:
`python tools/anim/make_break.py E:/ns-assets/break/clips` (cut, clean, plant hands and feet; `break_hand.py` = windmill and backspin by hand, arms and legs of the windmill found by least squares from what they have to do), then `python tools/anim/bake_break.py E:/ns-assets/break/clips assets --table`.
Look: `python tools/anim/break_look.py <clips> out.png flare` (a clip), `node tools/anim/film_break.mjs "0.5:six 3:windmill" --from 2.9 --to 4.4` (as the game plays it). Numbers: `node tests/break-flow.test.mjs --table`, `--pair "six>flare"`, `--why 20`.
Nothing made from Mixamo or from videos goes into git: `assets/private/` is ignored, `SOURCES.json` beside each set says where every move came from.

**Breakdance on the way downhill** (`slide.js`, loaded when somebody slides the first time; the rules are `js/move/tricks.js`, state `bdslide`). The Dancer of `break.js`
does the work, on a piece of slope that travels with him: level in its own axes, its middle under his hips, turned the way he slides. The movements: the way down,
the slide and the way up from the athlete's clips (`slide_start`, `slide`, `slide_exit`, each also mirrored), windmill, backspin, a headspin (the headstand of
`headspin`, turned on the head) and the two freezes from the book. Going over: of all moments of the movement asked for, the one whose body is nearest to what is on
now, where it is and where it is going (eleven points, `compare`); a better moment within half a second is waited for. From a headspin or a handstand the way up
leads through the low freeze. `tests/slide.test.mjs` plays every change of move on hills and fails on a jump of a joint or skin in the ground;
`tools/anim/film_slide.mjs` films it.

**Mesh2Motion's moves** (`assets/anim/m2m-clips.glb`, CC0, 451 kB; `loadMoreClips` in `athlete.js` fetches them after he stands there, `?m2m=0` leaves them out,
`clips.has(name)` says whether they are there; until then everything does what it did before). The tightrope walk is the gait set `wire` (`gait.js` `LATER`)
on a wire (`line`, half under 0.2 m); the crawl, the breaststroke and treading water in `swim.js` are those clips, the body turned back to standing by
its mean lie and laid down by the game, faded by a spring; a long fall blends in `freefall` (`air` in `performer.js`, `fallW`), a flip takes the tuck of
`backflip` at 1.12 s (`applyAirTrick` in `tricks.js`); a rope starts from `rope_hang`, a bare edge from `ledge_hang`. Also in the pack, not used yet:
`rope_swing`, `pipe_climb`, `ladder_climb`, `ladder_idle`, `climb_wall`, `wall_run`, `tumble`, `fly_super`. To make it again:
`node tools/anim/unmeshopt.mjs <their human dir> <plain dir>`, then `python -I tools/anim/make_m2m.py E:/ns-assets <rig.json> <plain dir> <work> assets/anim`.
Numbers: `node tests/anim-m2m.test.mjs` (`NS_NO_M2M=1`: the same runs without them), pictures before and after: `tests/m2m-page.mjs --shots <dir>`.

**The skydive and the wind tunnel** (`skydivePose` in `tricks.js`) is a source of the Performer like any other: going in and out of it is blended by `blend.js`.

# The gibbon

| File | Job |
|---|---|
| `gibbon.js` | the animator `'gibbon'`: loads the files, anchors, joints; `updateFrom(record, { dt, t, sent })` for another player's gibbon, drawn between the last records (`recordOf(body)` makes one, `between(a, b, u)` mixes two); the ghost of a recorded run |
| `gibbon-body.js` | one tick: trunk → hands → feet → the body hangs where its arms reach → arms, legs, head. All worked out from `body.gib` (`swarm/gibbon/CONTRACT.md`); no three.js. **Start here** |
| `gibbon-sink.js` | the picture: skin, and the coat as up to fourteen layers (eight at chase distance) of the same skin in one draw call |

**What keeps it smooth.** The rules switch from hold to hold in one tick; here nothing may. The trunk is a spring with a top speed; a free hand moves on a ball round its own shoulder, never through it; the
elbow's direction is a field without a seam (`elbow()`), carried over from tick to tick; the turn of a hand that lets go dies away as an axis and an angle. A hand that holds is exactly on its hold, whatever else gives way;
a hold that the rules say he has but no arm reaches yet is reached for, not dragged to. `stretch()` lets the trunk sink under a hold till the arm is long (up to 25 cm below where the rules have him).

**On foot** a step goes only as far as the leg reaches at that place (`land()`, `strain()`): uphill and downhill the steps get shorter, and the hips never jump to meet a foot. Loose arms follow his stride and his speed, one higher than the other.
**Up onto a branch** (`mount`, read off `gait` climb with both hands on a limb that lies): the chest comes over it, one foot, the other, then he lets go and rises.

`tests/gibbon-body.test.mjs` measures it on the real rules, `tools/anim/gibbon/film.mjs` draws it, `tests/gibbon-studio.mjs` shows it in the app's light.
