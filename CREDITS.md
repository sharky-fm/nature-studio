# Credits

Only CC0, MIT, CC BY and openly redistributable material is in this repository. What each file is made from, with addresses and checksums, is in `ASSETS.md`; the full licence texts are in `THIRD-PARTY-LICENSES.md`.
Anyone who adds something from somewhere else adds a line here in the same commit.

## Must be credited
- **100STYLE** motion capture, Ian Mason, Sebastian Starke, Taku Komura: "Real-Time Style Modelling of Human Locomotion via Feature-Wise Transformations and Local Motion Phases" (2022). [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), https://zenodo.org/records/8127870. Used, retargeted and edited, in the idle, slow walk, backward, sideways and balance clips and in the reference gait.
- **CMU Graphics Lab Motion Capture Database.** The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. Used, retargeted and edited, in most clips, in the reference gait and in the breakdance moves in `assets/break` (takes 85_10, 85_12, 85_13, 85_14, 88_08). CMU allows copying, changing and passing on; it asks that the data is not sold by itself.
- **RancidMilk**, who put the CMU takes on a CC0 rig: https://rancidmilk.itch.io/free-character-animations.
- **2.5D**, the browser swinging game by earthtojake (https://github.com/earthtojake/2.5d, since renamed https://github.com/earthtojake/swing), [MIT](https://github.com/earthtojake/swing/blob/main/LICENSE), Copyright (c) 2026 Thompson Labs LLC: the way the line of spider mode (`js/move/web.js`) is thrown, reeled in and let go follows its web swinging. No file was copied.
- **ez-tree** by Dan Greenheck, [MIT](https://github.com/dgreenheck/ez-tree/blob/main/LICENSE), Copyright (c) 2024 Daniel Greenheck: the oak, poplar and beech bark (and, worked out from it, the bark's height in `assets/close-tree/bark-height.webp`) come from its repository (the bark sets carry ambientCG names; ambientCG publishes under CC0).
- **three.js** r170 and 21 of its add-ons, MIT, Copyright (c) 2010-2024 three.js authors, in `vendor/`. Inside the add-ons: **meshoptimizer** by Arseny Kapoulkine (MIT), simplex noise after Stefan Gustavson, the sky after "A Practical Analytic Model for Daylight" (Preetham, Shirley, Smits 1999).
- **USGS and USDA**, public domain: ground, crowns and trunks from the USGS 3D Elevation Program (3DEP) LiDAR; aerial photos (NAIP, 2022) by the USDA Farm Production and Conservation Business Center. Map services and data available from U.S. Geological Survey, National Geospatial Program. Addresses, dates and checksums: `tools/bake/README.md`.

## CC0, credited with thanks
- **Quaternius** (https://quaternius.com): Universal Animation Library 1 and 2. Sprint, jump start, air, landing, roll, 1 m climb and slide clips, and the bone names and axes of the skeleton.
- **MakeHuman community and MPFB 2** (https://static.makehumancommunity.org): the bodies of both runners, the cut of shirt and trousers (`male_casualsuit06`, redraped here), the last of the shoes (`shoes05`, repainted), eyes, brows and lashes from the MakeHuman system assets; skin pictures from the same assets (`young_caucasian_male`, `young_caucasian_female`, `young_african_female`) and by **toigo** (`toigo_light_skin_male_bronze`, skins02 pack). Folds, cloth, hair and all other painting are made by `tools/anim/build_person.py`.
- **Poly Haven** (https://polyhaven.com): Rico Cilliers, Rob Tuytel, Jenelle van Heerden, Dario Barresi, Kless Gyzen (ground and props), Andreas Mischok and Greg Zaal (skies).
- **Sounds**, all from https://opengameart.org: TinyWorlds (leaves, wood), Kenney (soil, cloth, soft landing), Fantozzi, submitted by qubodup (stone), qubodup (slap, hard landing), AntumDeluge (hard landing), rubberduck (slap).

## Shown, not stored
- **Aerial photo behind the Photo button:** USDA NAIP, public domain, by way of USGS The National Map.

## Methods and measurements
Written anew here from the published idea or figure; no code of theirs is in this repository.
- **Trees grown by space colonization** (`js/world/forest/archetypes.js`): Adam Runions, Brendan Lane, Przemyslaw Prusinkiewicz, "Modeling Trees with a Space Colonization Algorithm" (2007).
- **Ropes and nets** (`js/sim.js`): Miles Macklin, Matthias Mueller, Nuttapong Chentanez, "XPBD: Position-Based Simulation of Compliant Constrained Dynamics" (2016).
- **How fast a person runs, stops, jumps and lands** (`js/move/tuning.js` says which figure comes from which study): PMC6655540, PMC9474351, PMC5611495, PMC3557098, PubMed 16286854 and 26267256, Samozino 2016 (doi 10.1111/sms.12490), Chang and Kram 2007 (doi 10.1242/jeb.02728).
- **How gibbons swing, and their sizes** (`swarm/gibbon/CONTRACT.md`): Chang, Bertram, Lee 2000; Vereecke et al. 2006; Channon et al. 2009 (PMC2766056) and 2012; Michilsens et al. 2009 (PMC2750765).
- **How squirrels leap** (`swarm/squirrel/CONTRACT.md`): N. H. Hunt et al. 2021, "Acrobatic squirrels learn to leap and land on tree branches without falling", Science 373. The sources of his sizes: `js/move/squirrel-size.js`.

## Games, and what has been written about them, read for ideas
Nothing of them is in here. They shaped how moving should feel.
- Dying Light (write-ups of Kulon's GDC talk on its parkour), Mirror's Edge (DICE, "Creating first person movement for Mirror's Edge"), Uncharted 4 (Naughty Dog on its climbing).
- Gibbon: Beyond the Trees (the Game Developer article on its animation) and Overgrowth (about David Rosen's talk "An Indie Approach to Procedural Animation", GDC 2014).

