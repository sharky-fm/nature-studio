// The figure of Move mode, in three parts; this file only passes their exports on (its path is used by
// tests/gait-probe.mjs, and by tools/golden.mjs to find the pose function in a running page):
//   character/pose.js     computePose: the joints for one kind of movement (pure, runs in node)
//   character/figure.js   StylizedFigure: the meshes, and the blend toward those joints
//   character/fx.js       ContactShadow and DustPool
export { computePose, JOINT_KEYS } from './character/pose.js';
export { StylizedFigure } from './character/figure.js';
export { ContactShadow, DustPool } from './character/fx.js';
