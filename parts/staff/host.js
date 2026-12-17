// The smallest world a man with a staff can play in: flat ground (or your own heights) and a few boxes, walls and logs to vault.
// Runs in node; no DOM, no meshes. It lives in js/move/staff-host.js, where the Move Library uses it too; this file hands it on.
//
//   const host = new StaffHost({ boxes: [{ x: 0, z: 8, w: 4, d: 0.4, h: 1.2 }], onEvent: (e) => {} });
//   host.put(0, 0, yaw);                        his feet, and the way he looks
//   host.tick({ x, z, run, jump, action, trick });   exactly 60 times a second; x, z: the stick in the world (0..1)
//   host.body                                   what the figure reads: pos (his feet), vel, yaw, state, bo (the staff)
//
// It is also the list of what the rules of the staff (js/move/staff.js) ask of whoever runs them: a body, a world that answers
// support / inside / probeObs, move() and emit(), gravity. To put the staff into your own game, keep the names.
export { StaffHost, TICK } from '../../js/move/staff-host.js';
