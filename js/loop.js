// The frame loop. Every module registers its own per-frame work, from its own file:
//
//   onFrame('water', (dt, t) => { uTime.value = t; }, ORDER.world);
//
// dt = seconds since the last frame (at most 0.1), t = seconds since the first one. Work runs in `order`, then in
// the order it was registered; then one frame is drawn (stage.render). onFrame returns a function that takes it out.
import { ctx } from './ctx.js';
import { stage } from './render/stage.js';
import { CLASSIC } from './ui/flags.js';

export const ORDER = {
  replay: 10, // things played back from stored data (the swing riders)
  body: 20, // Move mode: the body steps
  camera: 30, // the camera follows
  world: 40, // what depends on the camera's place: sky, ground cover, level of detail
  hud: 50, // read-outs
  last: 60, // right before the draw
};
const work = []; // { name, fn, order }, sorted

export function onFrame(name, fn, order = ORDER.world) {
  const w = { name, fn, order };
  work.push(w);
  work.sort((a, b) => a.order - b.order); // a stable sort
  return () => {
    const k = work.indexOf(w);
    if (k >= 0) work.splice(k, 1);
  };
}
export const frameWork = () => work.map((w) => `${w.order} ${w.name}`); // what runs, in order (for a look in the console)

export const runFrameWork = (dt = 0, t = 0) => {
  for (const w of work) w.fn(dt, t);
}; // all of it once, without a draw (the ?render= pictures)

const SHOT_FRAMES = 40; // a picture or test page draws this many frames more, then stops
let frames = 0,
  xr = null, // the renderer while a headset is on (js/xr/vr.js): the session's frames drive the loop, not the window's
  pending = 0,
  last = performance.now(),
  t0 = null;

// vsync: the time the browser gives the frame. It is steadier than the moment the frame happens to start, which matters
// for anything that moves at a constant speed. (startLoop draws the first frame itself, without one.)
function frame(vsync) {
  pending = 0;
  const now = CLASSIC.value ? performance.now() : Math.max(last, vsync ?? performance.now()),
    dt = Math.min(0.1, (now - last) / 1000),
    t = (now - (t0 ??= now)) / 1000;
  last = now;
  if (!xr && (!ctx.SHOT || ++frames <= SHOT_FRAMES)) pending = requestAnimationFrame(frame);
  for (const w of work) w.fn(dt, t);
  if (!ctx.mapOpen) stage.render(); // the map (js/region/map.js) covers the screen and draws itself
}

// Draws a frame now and keeps going. Calling it again starts the count of a picture page over.
export function startLoop() {
  cancelAnimationFrame(pending);
  frames = 0;
  frame();
}

// A headset draws on its own clock, and the window's stops while it is on: the loop goes over to the session (renderer =
// ctx.renderer with an XR session presenting) and back to the window when it ends (null).
export function loopOnXR(renderer) {
  if (renderer) {
    cancelAnimationFrame(pending);
    pending = 0;
    xr = renderer;
    renderer.setAnimationLoop((t) => frame(t));
  } else if (xr) {
    xr.setAnimationLoop(null);
    xr = null;
    startLoop();
  }
}
