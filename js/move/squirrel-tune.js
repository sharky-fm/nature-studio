// The numbers of the squirrel's movement that one may want to turn (js/move/squirrel.js and its parts). What a leap is: LEAP in squirrel-leap.js; his size: squirrel-size.js.
// How fast his clock runs beside the player's. A real squirrel is too quick to follow from half a metre away (said on 2026-12-14: "way too
// fast"), so his whole world runs slower: running, leaping, falling, his body and his lens together. Every number in m/s and s in his files is
// in HIS time; what the player sees is that times TIME. The player's hands are not slowed (tap below).
export const TIME = 0.6;
export const RUN = {
  most: [2.0, 3.0],
  dash: 1.6, // times that while Shift is down
  thick: [0.008, 0.085], // m/s on the thinnest wood and on big; between these radii (m)
  up: 0.2,
  down: 0.1, // slower by this share straight up, straight down
  round: 5.8, // rad/s round a trunk or a limb at most, so that the eye can go with him
  acc: 17,
  brake: 30,
  turn: [17, 44], // m/s2; rad/s on the spot, and m/s2 to the side when he runs
  tap: 0.14 * TIME, // longer than 0.14 s of the player's time is holding Jump
  home: [16, 25], // m from his tree: from here he turns round by himself, beyond this he does not go (where the forest's trees are in his wood: squirrel-place.js PATCH)
  swim: 0.85, // m/s in the water, half of him in it
  climb: 4.6, // m up a trunk of the forest
  fall: 6.2,
  glide: 3.6, // m/s spread flat: the fastest he falls, how fast he goes forward
};
