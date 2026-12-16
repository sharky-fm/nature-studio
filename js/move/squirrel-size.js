// The size of the squirrel, in one place: the movement (js/move/squirrel.js), the camera and the figure (js/anim/squirrel*.js, tools/anim/squirrel/) all read it.
// An adult eastern grey squirrel, Sciurus carolinensis, at his true size: metres, kg. Change a number here, then: python tools/anim/squirrel/build.py, node tests/squirrel-body.test.mjs.
//
// Where the numbers come from (all read openly, 2026-12-14):
//  [T] R. W. Thorington 1972, "Proportions and allometry in the gray squirrel, Sciurus carolinensis", Nemouria 8 (archive.org, biostor-143491): means of 43 to 61 skeletons. Table 8: humerus 43.02, radius 41.18, femur 55.63,
//      tibia 62.98 mm; table 4: thoracic + lumbar + sacral vertebrae 144.85, neck 24.07 mm
//  [A] Animal Diversity Web, Sciurus carolinensis: total length 380 to 525 mm, tail 150 to 250, hind foot 54 to 76, ear 25 to 33 mm, 338 to 750 g, 540 g on average
//  [W] Wikipedia, Eastern gray squirrel: head and body 23 to 30 cm, tail 19 to 25 cm, 400 to 600 g; bounding stride 60 to 90 cm; comes down head first with the hind feet turned round
//  [S] University of Wisconsin Stevens Point, vertebrate collection (after Koprowski 1994): skull 60.7 mm
//  [H] N. H. Hunt et al. 2021, "Acrobatic squirrels learn to leap and land on tree branches without falling", Science 373 (polypedal.berkeley.edu, 697.full_.pdf; fox squirrels, a little larger): horizontal speed in leaps of 0.5 to 1.5 m
//      about 3 to 7 m/s; landings up to 0.57 body lengths too low end in a swing under the perch, up to 0.10 too high in a swing over it; none of them fell; a push off a wall on the way takes 0.6 m/s off
//  [D] drawn up here from the others, or a choice for the figure
export const SQUIRREL = {
  body: 0.25, // head and body, nose to the root of the tail, stretched [W]
  tail: 0.215,
  tailWide: 0.085, // root to the tip of its hair [A, W]; how wide it is with its hair spread [D]
  mass: 0.54, // [A]
  head: 0.061,
  neck: 0.024,
  trunk: 0.145,
  ear: 0.028, // skull [S], the two pieces of the spine [T], ear [A]
  arm: { upper: 0.043, fore: 0.0412, hand: 0.03 }, // [T]; wrist to the points of the claws [D]
  leg: { thigh: 0.0556, shin: 0.063, foot: 0.065 }, // [T]; heel to the points of the claws [A]
  shoulders: 0.034,
  hips: 0.032, // between the shoulder joints, between the hip joints [D]
  hipToShoulder: 0.122, // along the back, standing [D, from T]; curled up in a bound 0.085, stretched 0.135
  back: 0.072,
  belly: 0.018, // the top of his back and the underside of his belly over the bark when he runs [D]
  low: 0.052,
  belowLow: 0.006, // the same two flat in a cling and on thin branches [D]
  sit: 0.185, // top of the head over the bark, upright on his haunches [D]
  // where the feet are under him at rest: ahead of his middle (b.pos), to the side of the line of his spine [D]
  stand: { front: { ahead: 0.066, side: 0.02 }, hind: { ahead: -0.044, side: 0.03 } },
  // how far a foot may be from its stand, ahead and behind, before the leg is at its end while the body rides at `back` [D]
  reach: { front: [0.06, -0.06], hind: [0.085, -0.075] },
  stride: { walk: 0.11, trot: 0.19, bound: [0.3, 0.9] }, // metres of one stride; the bound at 1 m/s and at full speed [W for the long one, else D]
  speed: { walk: 0.35, trot: 0.8, bound: 2.2, most: 6.5 }, // m/s [H for the most, else D]
};
