// The size of the gibbon, in one place: the movement (js/move/gibbon.js), the figure (js/anim/gibbon.js) and the trees
// (js/world/grove.js) all read it. A big gibbon, about a siamang, so that he is seen well from behind: metres, kg.
// Where the numbers come from: swarm/gibbon/CONTRACT.md. Change a number here and run tests/gibbon*.test.mjs.
export const GIBBON = {
  arm: { upper: 0.28, fore: 0.33, hand: 0.15 }, // shoulder to elbow, elbow to wrist, wrist to the hook of the fingers
  reach: 0.76, // shoulder to the middle of a branch in the hand, arm straight
  leg: { thigh: 0.21, shin: 0.19, sole: 0.05 },
  hip: 0.43, // hip over the soles when he stands upright on bent knees
  trunk: 0.36,
  shoulders: 0.27,
  hips: 0.13, // hip to shoulder line; between the shoulders; between the hips
  neck: 0.07,
  head: 0.15,
  stand: 1.0,
  mass: 10,
  hold: [0.015, 0.075], // branch radius a hand closes round; thicker is climbed with arms round it, or walked on
  walk: 0.05, // branch radius from which he walks upright on it, arms out
};
// The spacing the trees are built to and the movement is tuned to (m, along the way he goes)
export const SPACING = { hand: [0.8, 2.25], easy: 1.5, leap: 8, most: 10, drop: 0.6 }; // hand over hand; the most comfortable; a flight he surely makes; the longest; how much lower the far hold is per 4 m of flight
