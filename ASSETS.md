# The asset kit

What is in `assets/`, what it is for, where it came from and how to make it again. Made 2026-12-12 (Stage 0, workstream 0.4e).
About 30 MB. Licences and names: `CREDITS.md`. To look at it: run `node tools/dev-server.mjs 8815` and open
`/webapps/nature-studio/tools/assets/sheet.html?mode=play&clip=run` (left and right arrow: other clips), or `?mode=props`, `?mode=ground`.

## The athlete
| File | For |
|---|---|
| `assets/character/athlete.glb` | him: 32,663 triangles, 3 materials (skin with eyes and brows, clothes with shoes, hair), one 2k colour and one 2k normal picture for the clothes, 1k for the rest (WebP) |
| `assets/character/athlete-lod1.glb` | the phone version, 8,730 triangles, half-size pictures; same skeleton and bone order |
| `assets/character/athlete-b.glb`, `athlete-b-lod1.glb` | her: the same skeleton, 32,711 and 8,752 triangles (Move options: "Who you are") |
| `assets/character/athlete.json` | role names to bone names, rest pose, bone lengths, the points under the shoes, the palm, which way the hinges turn |
| `assets/anim/athlete-clips.glb` | 52 clips on that skeleton, in place, 30 keys a second (60 in eight clips with very fast feet or a roll); no mesh |
| `assets/anim/clips.json` | per clip: duration, loop, natural speed and direction, root track, foot contacts, flight, body and hands on the ground, source, honest notes |
| `tests/reference/gait/*.json` | real gait at six speeds: joint curves, pelvis rise, arm-leg phase, cadence, stride, duty factor |

**Helper bones.** The skin has 23 to 25 more bones behind the 53, which no clip moves: 16 that follow a joint half-way (knee, hip, elbow, shoulder,
upper arm, thigh, two in the forearm) so that nothing collapses when it is bent far, 2 at the flanks of the shirt that stand aside (`push`) when a
thigh is drawn up to the chest, so that no trouser comes through it, and springs for the hem, the cloth round the shins and the hair.
What each does is in the GLB (node `extras`); `js/anim/springs.js` and `tools/anim/person_io.py` do the same sum. A plain glTF viewer shows them at rest.
`tests/person.test.mjs` holds the 53 bones, the bind pose and the soles to `tests/reference/person-skeleton.json`.

**One skeleton.** 53 bones with the Unreal / Quaternius names. `root` lies on the ground and never turns in the clips; metres, +Y up, the body
faces +Z, its left is +X; every bone points along its own +Y. Quaternius rotation curves play on it unchanged.

**Playing it in three.js r187:** load both GLB files, `new AnimationMixer(body.scene)`, play a clip of the second file on the first. Loops: move the
figure at `speed` along `dir`. One-shots: move it along `root`. Put the sole points of `athlete.json` on the ground, not the ankle. Clips with
`"origin": "hands"` (hang) have their origin at the grip. Needs `EXT_texture_webp` and `KHR_mesh_quantization`, both built into GLTFLoader; no decoder.

**The floor.** On flat ground no part of the skin is more than 1 cm under the level of `root`, on any frame, swing included (`air` and `climb_up_1m` have no
floor). `flight` is only the time when nothing at all touches; while the figure rolls, slides or kneels, `bodyOnGround` and `handsOnGround` say when head,
back, hip, knee, arm or a hand is down. `tools/anim/floor.py` does this and `tools/anim/check_clips.py` checks it, both on the real skin, not on skeleton points.

**What is real and what is not.** Capture: idle, all walks, jog, run, starts, stops, turns, side-steps, hurdle, step over a box, jumps, jump onto a
platform, drop landing, dive roll, duck, crawl, crouch, balance, ladder, hang and swing. Hand-made (Quaternius): sprint, jump start, air, land, roll,
climb_up_1m, slide. **There is no vault with a hand on the obstacle, no climb from a hang onto an edge, and no captured sprint**: none was found under
a licence that allows it. `hurdle`, `step_over_run` and `climb_up_1m` are the closest; hand contacts must come from IK in the app.

## The gibbon
Our own work from the first point to the last: nothing downloaded, nobody's model, picture or motion underneath. Licence: ours, with the repository.
| File | For |
|---|---|
| `assets/character/gibbon.glb` | the body, 17,974 triangles, 63 bones, 2 materials (coat and bare skin; eyes), pictures 1024 px (the alpha of the colour = how high the locks of the coat stand), 865 KB |
| `assets/character/gibbon-lod1.glb` | phones and other players: 4,940 triangles, 512 px, 298 KB; same bones, same sheets |
| `assets/character/gibbon.json` | bones, rest pose, lengths, fingers, palm and sole points, in the format of `athlete.json` (`js/anim/skeleton.js` reads both) |

A white-handed gibbon's looks (honey coat, white ring round a dark face, white hands and feet) at the size of a siamang; the size is `js/move/gibbon-size.js` and
nothing else. `_hair` on every corner of the mesh = which way the hair lies and how long it is (1 = 5.5 cm): `js/anim/gibbon-sink.js` draws the coat from it, as layers.
How he moves is worked out, not recorded: `js/anim/gibbon-body.js`.

**Making him again** (about two minutes, the same file every time, plain Python with numpy, scipy, scikit-image and numba; no Blender and no graphics card):
```
python tools/anim/gibbon/build.py [--coat honey|brown|black] [--look]     # writes the three files; --look: pictures in tests/out/gibbon/
python tools/anim/gibbon/poses.py                                   # does the skin hold with the arms up, down, back, crossed, the trunk turned
node   tools/anim/gibbon/film.mjs bars1.6 --from 2 --to 3 --n 12    # filmstrips of him on the real rules
```
`rig.py` skeleton, `shape.py` form (a field of soft unions, then a mesh), `simplify.py` fewer triangles, `skin.py` weights, `coat.py` hair, sheets and pictures, `look.py` the picture maker.
After a change of `gibbon-size.js`: run `build.py`, then `tests/gibbon-body.test.mjs`.

## The squirrel
Our own work from the first point to the last: nothing downloaded, nobody's model, picture or motion underneath. Licence: ours, with the repository.
| File | For |
|---|---|
| `assets/character/squirrel.glb` | the body, 14,774 triangles, 75 bones (10 in the tail), 3 materials: coat with claws, nose and lids; eyes; the long hair of the tail and the whiskers as strips. Pictures 1024 px (the alpha of the colour = how high the locks of the coat stand) and 512 px (tail), 1.07 MB |
| `assets/character/squirrel-lod1.glb` | phones and other players: 4,518 triangles, 512 and 256 px, 0.38 MB; its claws are moved back with the toes that fewer triangles have made shorter; same bones, same sheets |
| `assets/character/squirrel.json` | bones, rest pose, lengths, toes, pads and heel, in the format of `athlete.json` (`js/anim/skeleton.js` reads both) |

An eastern grey squirrel at his true size: `js/move/squirrel-size.js`, with the sources of every number. `_hair` on every corner of the coat = which way the hair lies and how long it is
(1 = 14 mm); on the strips = the way of the hair and how far out it is (0 root, 1 tip). `js/anim/squirrel-sink.js` draws the fur from it, as layers. How he moves is worked out, not recorded: `js/anim/squirrel-body.js`.

**Making him again** (about four minutes, the same file every time, plain Python with numpy, scipy, scikit-image and numba; no Blender and no graphics card; the tools are the gibbon's, changed for him):
```
python tools/anim/squirrel/build.py [--look]                            # writes the three files; --look: pictures in tests/out/squirrel/
node   tools/anim/squirrel/film.mjs bound --from 0.5 --to 0.8 --n 12    # film strips on real bark (after build.py); rules:wander:3 --lens = the real rules, as the player sees him
node   tests/squirrel-studio.mjs --cost                                 # he in the app's own light on the close oak, and what he costs (headless Edge, takes the graphics lock)
node   tests/squirrel-coat.mjs --shots tests/out/coat                       # he in squirrel mode itself: is he as grey as the bark beside him allows, on the desktop and with the phone's body
```
`rig.py` skeleton, `shape.py` form (a field of soft unions, then a mesh), `simplify.py` fewer triangles, `skin.py` weights, `coat.py` hair, sheets, colours, tail and whiskers, `look.py` the picture maker.
After a change of `squirrel-size.js`: run `build.py`, then `tests/squirrel-body.test.mjs`.

## Ground, bark, props, skies, sound
| Files | For |
|---|---|
| `assets/ground/{litter,soil,moss,path}-albedo-{2k,1k}.webp`, `-normal-{2k,1k}`, `-orm-1k` | forest floor. `orm` = occlusion, roughness, metal (0). 3 m a tile (soil 1.3 m). **moss uses the normal and orm of litter.** litter and moss are recoloured from one autumn floor (Poly Haven forest_leaves_02) |
| `assets/bark/{oak,poplar,beech}-{albedo,normal,orm}-1k.webp` | trunks; tile both ways |
| `assets/ground/floor-{a,n}.webp` | what the default look draws the ground with: litter, soil, moss, path, rock, grass, 1024 px each, under each other (colour; normal x, y and height). Made by `tools/assets/pack_look.py` from the sets above; rock is a piece of Poly Haven boulder_01, the turf is drawn by the script |
| `assets/rock/rock-{a,n}.webp` | the cliffs of the place High Cliffs: the rock face (cracks, plates, beds) and its grain, 1024 px each, under each other (colour with height in the alpha; normal). Made by `tools/places/rock-texture.py`: the plates and cracks are computed, the fine detail is patches of the scanned boulder in `assets/props/boulder.glb` | Poly Haven `boulder_01`, CC0, already here |
| `assets/ground/cover.webp` | 4 x 4 cut-outs: grass tufts (Poly Haven grass_medium_01), green and dead leaves (drawn by the script) |
| `assets/bark/bark-{a,n}.webp` | the three barks as one sheet, for every trunk: the forest's and the modelled trees' |
| `assets/forest/leaf-one.webp` | one leaf of each kind (red, white and chestnut oak, hickory leaflet, beech, tulip tree, red maple, spicebush), a hemlock shoot, twig bark, a dry beech leaf. Drawn by `python tools/forest/leaf_one.py`; alpha is the distance to the outline |
| `assets/forest/leaves.webp`, `leaves.json` | pictures of the leaf sprays, of three ends of a bough of every kind and of bare twigs, for what is farther off than 12 m. Photographed from the sprays of `js/world/forest/spray.js` by `node tools/forest/bake.mjs`; run it after any change to that file or to `leaf-one.webp` |
| `assets/close-tree/bark-height.webp` | how far the three barks stand out (R oak, G tulip poplar, B beech). Made by `python tools/trees/bark_height.py` from the albedo and normal pictures above (ez-tree MIT, ambientCG CC0) |
| `assets/close-tree/bark-smooth.webp`, `assets/close-tree/leaf.webp` | young and beech bark (height in alpha); two white oak leaves, beech, tulip tree (thickness in alpha) with their outlines in `js/world/close-tree/leaf-shapes.js`. Our own work, drawn by `tools/trees/bark_smooth.py` and `tools/trees/leaves.py`, no photograph |
| `assets/props/*.glb`, `props.json` | large log (4 m), thin log (3 m), boulder, tall rock (2.5 m), six mossy and seven grey stones, two stumps with soil skirt, four ferns, three branches; each with a `-lod1`. `rocks-*`, `fern`, `branches` hold several separate parts |
| `assets/props/creek-rocks.bin` | the rocks of the creeks: 9 boulders, 7 stones with a level top, 5 slabs, 6 broken pieces and 7 cobbles of layered schist, each in 3 or 4 levels of detail (2,300 to 25 triangles). Our own: made from nothing by `node tools/assets/creek-rocks.mjs` (a distance field of bedding planes and joints, thinned by `tools/assets/decimate.mjs`), no source pictures or scans |
| `assets/props/{wood,cord}-{a,n}.webp` | what built things are made of (js/render/build-materials.js): sawn boards, beams, a peeled pole, end grain; rope, webbing, canvas, steel, braided cord. Every pixel is computed by `python tools/props/pack_build.py`: no photo, no licence |
| `assets/env/{forest-slope,mossy-forest,misty-pines}-1k.hdr` | light and reflections (HDRLoader); too small for a sharp sky |
| `assets/load/<site>.webp` | the picture while a place opens (js/ui/loading.js): the app's own drawing of a fixed view, no aerial photo, softened. `node tools/shoot.mjs --views eye-1,eye-2 --size hd --site all`, then `python tools/assets/load_pictures.py tests/out/shoot hill-wood=eye-2 creek-valley=eye-2`. `high-cliffs.webp`: the view `ledge` of `tests/place-page.mjs --shots`, softened the same way |
| `assets/sound/*.ogg`, `sounds.json` | 21 short mono sounds: steps on leaves, soil, wood, stone; hand slap; soft and hard landing; cloth |

## Known weak points
- `roll_dive`: the actor rolled on a mat about 25 cm high. The body was brought down to the ground and the flight rebuilt as a true arc, 14 percent
  slower than captured, so that part is corrected capture. `roll` is hand-made and dives fast.
- `slide*`: the supporting arm was 5 to 16 cm in the ground in the source; shoulder and elbow are turned so that the forearm lies on it.
- `boulder-tall` is a cliff piece, open at the back: stand it in a slope or against another stone. The fern is a broad-leaved one, not an eastern wood fern.
- `litter` shows its repeat from afar: mix two scales or two sets in the shader.
- `crawl` is slow (0.11 m/s) and its hands are not locked. `air` is a pose that breathes: blend it by vertical speed.
- Strafes and backward clips are slow takes (0.6 to 1.45 m/s).
- The hair is strips of drawn strands: good from 1.5 m on, its edge is coarse in a close-up. Brows, lashes and the beard are painted on the skin.
- The clips were laid on the floor with the first, flatter body. The new one keeps its girth when it bends, so in `roll`, `land_hard` and `roll_dive` the seat, the
  knee and the hair go 2 to 4 cm into a flat floor (`check_clips.py` says so). Running `make_clips.py` and `bake_clips.py` again takes care of it.
- Sounds were chosen by measurement, not by ear.

## Downloads (all 2026-12-12, no sign-in, no payment)
| File | From | Bytes | SHA-256 | Licence |
|---|---|---|---|---|
| Universal Animation Library[Standard].zip | quaternius.itch.io/universal-animation-library | 15,904,933 | cc73fc4e495b82958207316596317a3f40b9fa38065bde1027937452da537724 | CC0 |
| Universal Animation Library 2[Standard].zip | quaternius.itch.io/universal-animation-library-2 | 18,735,003 | 4008ea208a604773a2b2177d965f0f5d3195498b5bf838c3f5785d68e95f2a68 | CC0 |
| Universal Base Characters[Standard].zip (looked at, not used) | quaternius.itch.io/universal-base-characters | 128,968,391 | fdbf1804c90dfc1ea03e992bff7da2dfd1a79318e13270a660180f9308455f40 | CC0 |
| Anims_Only_glTF_V1.zip (CMU) | rancidmilk.itch.io/free-character-animations | 801,266,216 | a007de7266cd688decb40bda91bd59deded9ddb448ef989e416ee409cccf1a13 | CMU: free to copy, change, pass on; not to be sold as animations; copies carry these terms |
| 100STYLE.zip | zenodo.org/records/8127870 | 1,468,515,354 | 2c3b4017f8e2397ee6904c9b9f43551d8b426d39ddc3558d121fee9e55cb2d58 | CC BY 4.0 |
| add-on-mpfb-v2.0.18.zip | extensions.blender.org/add-ons/mpfb | 45,956,992 | c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad | GPL 3 (tool only, nothing of it is here) |
| makehuman_system_assets_cc0.zip | files2.makehumancommunity.org/asset_packs | 280,737,770 | b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107 | CC0 |
| skins02_cc0.zip | same | 76,112,708 | 1613f1ef3afca53094511d26620ed7cf1d2dedc29ed3d384d60bdebe250698ae | CC0 |
| hair01, pants01, shirts01, shoes01 _cc0.zip (looked at, not used) | same | 227,775,853; 21,908,723; 24,479,483; 82,953,569 | in the `.source.json` files beside them | CC0 |
| 11 pictures of ez-tree (Bark001, 002, 007; leaves oak, ash) | github.com/dgreenheck/ez-tree, `src/app/public/textures` | 11 files | oak 2a7e8c74…, poplar 2c149035…, beech 8dc5c5ac…, leaf-oak 24451223…, leaf-ash 5ec987db… | MIT (bark sets from ambientCG, CC0) |
| [kdd]DifferentSteps_0.zip | opengameart.org/content/different-steps-on-wood-stone-leaves-gravel-and-mud | 77,711 | 987d072b7deaa65177e005ddd8185f2351be7c9a76cd7575dea560549c39b33b | CC0 |
| RPGsounds_Kenney.zip | opengameart.org/content/50-rpg-sound-effects | 690,952 | 3ae398ad63e293f9c450bda22d5d81c3af69c74df66fc1400f33c012c0bbc231 | CC0 |
| Fantozzi-footsteps.7z | opengameart.org/content/fantozzis-footsteps-grasssand-stone | 476,363 | 415d360e0911c1c1c5355ee94023b772e6f4044f59b9b580610e7dbffd1840fd | CC0 |
| qubodupImpact.7z | opengameart.org/content/impact | 130,980 | 98d72b55d6f78a32072439ed4d052fc43fdd80b8b409d18a9bb3150fc2ccd97b | CC0 |
| 100-CC0-SFX_0.zip | opengameart.org/content/100-cc0-sfx | 2,921,904 | a5c135878c132f1c59cca54e60061c296cd0ac27ad031ca2c41b8cd5cab3c706 | CC0 |
| thwack-1.0.zip | opengameart.org/content/thwack-sounds | 378,057 | 8edb002735a01369ef4d6259573be4885f9fe32c9a9efa89dfbbb14067c8c8e5 | CC0 |

Poly Haven models, ground sets and skies: CC0, fetched 2026-11-17.
