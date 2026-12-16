// The seam between Move mode and whatever puts a person on the screen. Move mode uses an animator only through this:
//
//   update(body, { dt, snap, t }, events)   once per tick (60 a second), after the rules. body: js/move/rules.js, read only.
//                     dt = the tick (s), t = the rules' clock (s), snap = a new or moved body: no blending from before.
//                     events = what happened in this tick (js/move/events.js). Planted feet and blends live here, so they
//                     are the same on every screen.
//   draw(alpha)       once per frame: put the figure between the last two updates (1 = the last one) and into the scene.
//   anchor(name)      → a new Vector3, world space, at the time of the last update() or draw(): 'pelvis' 'chest' 'head' 'eyes'
//                     'lHand' 'rHand' 'lFoot' 'rFoot'. Cameras, ropes and the recorder read these, never the figure's own joints.
//   joints()          → { pelvis, neck, head, lSh, lEl, lHa, lHip, lKn, lFt, ... } as they are SEEN at the last update:
//                     what js/move/metrics.js measures. lFt = the ankle. A figure with shoes adds the points under them:
//                     lHeel, lBall (and r), which are then what has to stand on the ground.
//   legLength         hip to ankle with a straight leg (m)
//   updateGhost(g, { dt, t, ph })   the figure of a recorded run, once per frame; g = Recorder.ghostAt()
//   fig.group, ghost.group          the two figures (others set .visible)
//   setBody?, dispose()             optional
//
// makeAnimator(name, parent) makes one; a new one registers itself from its own file:
//   registerAnimator('clips', (parent, opts) => new ClipAnimator(parent, opts));
export const ANCHORS = ['pelvis', 'chest', 'head', 'eyes', 'lHand', 'rHand', 'lFoot', 'rFoot'];

const makers = new Map();
export function registerAnimator(name, make) {
  makers.set(name, make);
}
export const animatorNames = () => [...makers.keys()];
export function makeAnimator(name, parent, opts = {}) {
  const make = makers.get(name);
  if (!make) throw new Error(`no animator "${name}"; there are: ${animatorNames().join(', ')}`);
  const a = make(parent, opts);
  for (const k of ['update', 'draw', 'anchor', 'joints'])
    if (typeof a[k] !== 'function') throw new Error(`animator "${name}" has no ${k}()`);
  return a;
}
