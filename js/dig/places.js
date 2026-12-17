// Where the app puts a dig site (js/move/dig-mode.js): the places that have one. Plain data; tests read it too.
//   x, z: the middle (m), laid on the place's ground grid when it can be; size: the side (m);
//   yaw: which way the machines face (0 = south, PI = north); warp: where Warp → Dig site lands, looking at the machines
// Hill Wood (2026-12-17): the open meadow in its west, 36 m with no tree and no more than 1.5 m of rise, away from the paths.
export const DIG_SITES = {
  'hill-wood': {
    x: -224.25,
    z: 154.75,
    size: 36,
    yaw: Math.PI,
    warp: { x: -224.25, z: 168.5, yaw: Math.PI },
  },
};
