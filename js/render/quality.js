// Quality: one table of settings for three tiers, and a controller that trims the resolution when frames come late.
//
//   import { quality } from './render/quality.js';
//   const size = quality.get('shadowSize');                 // the value for the tier in use; a wrong name throws
//   quality.onChange((q) => rebuild(q.get('leafDensity'))); // the person (or the fallback below) changed the tier
//   quality.tier                                            // 'low' | 'med' | 'high'
//
// The tier: ?q=low|med|high, else what the person picked in the settings, else a first guess from the name of the
// graphics card and from touch. ctx.renderer does not have to exist yet.
// The resolution: the canvas is drawn at `scale` x the tier's pixel ratio. The controller moves `scale` in steps of
// 0.1 between the tier's `minScale` and 1. Where that is not enough it goes one tier down, and later tries the way back
// up, each time from the number of pixels it was drawing. ?res=0.8 fixes it (the capture tools always get a fixed 1).
// With ?classic=1 nothing here is switched on: the canvas keeps the pixel ratio js/render/stage.js gave it.
import { ctx } from '../ctx.js';
import { CLASSIC, Q, registerFlag } from '../ui/flags.js';
import { onFrame, ORDER } from '../loop.js';

// Distances in metres. "Budget" = a whole frame at 1920x1080, 4x MSAA, on a GTX 980 (high): 12.5 ms on the GPU.
export const TIERS = {
  low: {
    pixelRatio: 1.25,
    maxPixels: 1.1e6,
    minScale: 0.65, // the canvas: at most this many CSS-pixel multiples, and this many pixels in all
    msaa: 2, // samples of an off-screen target, for whoever draws into one (the canvas itself always has 4)
    shadowSize: 0,
    shadowDistance: 0, // 0 = no shadow pass at all: baked shade only
    cascades: 0,
    forestNear: 14,
    forestMid: 42,
    forestFar: 260, // full tree | simple tree or cards | far crowns; nothing beyond forestFar but a backdrop
    treeNear: 50, // the modelled trees (a design hangs on them, js/world/tree-look.js): every twig and leaf within this
    edgeReach: 620, // the forest round the place (js/world/edge.js): from the ground, the rows of trees within this
    leafDensity: 0.35, // share of the leaf cards that are drawn
    coverRadius: 22,
    coverDensity: 0.35, // ground cover: how far round the camera, how much of it
    propDensity: 0.5, // deadwood, stones, ferns
    floraDensity: 0.15, // wild flowers, ferns, reeds (js/world/plants/kinds.js); the stones there go with propDensity
    floraNear: false, // their finer shapes close up
    textureSize: 1024,
    anisotropy: 2,
    ao: false,
    post: false,
    softShadows: false,
    characterLod: 1,
  },
  med: {
    pixelRatio: 1.5,
    maxPixels: 1.9e6,
    minScale: 0.7,
    msaa: 4,
    shadowSize: 1024,
    shadowDistance: 45,
    cascades: 1,
    forestNear: 22,
    forestMid: 62,
    forestFar: 420,
    treeNear: 50,
    edgeReach: 620,
    leafDensity: 0.65,
    coverRadius: 34,
    coverDensity: 0.6,
    propDensity: 0.75,
    floraDensity: 0.55,
    floraNear: false, // the finer shapes are one more draw call per species: a phone does without
    textureSize: 1024,
    anisotropy: 4,
    ao: false,
    post: true,
    softShadows: false,
    characterLod: 0,
  },
  high: {
    pixelRatio: 2,
    maxPixels: 3.7e6,
    minScale: 0.75,
    msaa: 4,
    shadowSize: 2048,
    shadowDistance: 80,
    cascades: 1,
    forestNear: 30,
    forestMid: 88,
    forestFar: 900,
    treeNear: 50,
    edgeReach: 620,
    leafDensity: 1,
    coverRadius: 48,
    coverDensity: 1,
    propDensity: 1,
    floraDensity: 1,
    floraNear: true,
    textureSize: 2048,
    anisotropy: 8,
    ao: true,
    post: true,
    softShadows: true,
    characterLod: 0, // ao: js/render/post/ao.js
  },
};
const ORDER_OF = ['low', 'med', 'high'];

// The level of a headset (js/xr/vr.js, 2026-12-18): a phone's chip draws two eyes at 72 frames a second, so the low tier with
// less of everything, and what only a headset has: the size of its picture (framebufferScale, of what the headset asks for),
// foveation (0..1: the edges of each eye drawn coarser) and how far the camera sees (viewFar, m). While a headset is on,
// quality.get() reads this table, quality.level says 'vr', and quality.tier says 'low' (for whoever keeps a table of its own
// per tier); the resolution controller rests, the headset's browser sizes its picture itself.
export const VR = {
  ...TIERS.low,
  msaa: 0,
  forestNear: 2, // the forest's trees in full only this near; the leaves leaf by leaf round the head reach 0.4 of it (js/world/forest/index.js CLOSE)
  forestMid: 30,
  forestFar: 160,
  treeNear: 0, // a modelled tree in full is tens of thousands of triangles an eye: in a headset they all stay simple
  edgeReach: 300,
  leafDensity: 0.25,
  coverRadius: 14,
  coverDensity: 0.12,
  propDensity: 0.15,
  floraDensity: 0.06,
  anisotropy: 1,
  framebufferScale: 0.8,
  foveation: 1,
  viewFar: 600,
};
let vrOn = false;

// ---------------------------------------------------------------- the first guess
export const touchDevice = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

let cardName = null;
export function rendererName() {
  if (cardName !== null) return cardName;
  let gl = ctx.renderer?.getContext(),
    own = null;
  if (!gl && typeof document !== 'undefined') gl = own = document.createElement('canvas').getContext('webgl2');
  if (!gl) return '';
  const x = gl.getExtension('WEBGL_debug_renderer_info');
  cardName = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  own?.getExtension('WEBGL_lose_context')?.loseContext();
  return cardName;
}

// name of the graphics card + touch → a tier. Exported for tests/quality.test.mjs.
export function guessTier(name, touch) {
  const n = name.toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(n)) return 'low';
  if (/adreno.*? ([3-6])\d\d|mali-(g[3-6]\d\b|t\d)|powervr|videocore/.test(n)) return 'low';
  if (touch || /adreno|mali|xclipse|apple (a\d|gpu)/.test(n)) return 'med';
  if (/intel/.test(n)) return /arc|iris.*xe/.test(n) ? 'med' : 'low';
  if (/nvidia|geforce/.test(n))
    return /\bmx ?\d|gt ?\d{3}\b|gtx ?[4-7]\d\dm?\b|gtx ?(950|960)m|9[1-6]0m/.test(n) ? 'med' : 'high';
  if (/radeon|amd/.test(n)) return /\brx ?\d{3,4}|radeon pro|vii/.test(n) ? 'high' : 'med';
  if (/apple m\d/.test(n)) return 'high';
  return 'med';
}

// ---------------------------------------------------------------- the table in use
const FLAG = registerFlag({
  name: 'q',
  type: 'choice',
  def: 'auto',
  label: 'Quality',
  where: 'settings',
  options: { auto: 'Automatic', low: 'Low', med: 'Medium', high: 'High' },
  onChange: () => {
    control.forget();
    use(wanted());
  },
});
const RES = registerFlag({ name: 'res', type: 'number', min: 0.4, max: 1, def: 0 });

const listeners = [];
let tier = null,
  scale = 1;
const wanted = () => (FLAG.value === 'auto' ? guessTier(rendererName(), touchDevice()) : FLAG.value);

// The scale a tier starts at when it comes by itself: the same number of pixels as now, never more. Pure, for the test.
export const sameScale = (now, full, min) => Math.min(1, Math.max(min, now / full));
function use(next, keepPixels = false) {
  if (next === tier) return;
  const first = tier === null;
  tier = next;
  if (first) return;
  scale = fixedScale() || (keepPixels && applied ? sameScale(applied, fullRatio(next), TIERS[next].minScale) : 1);
  applyResolution();
  control.rest(3);
  for (const fn of listeners) fn(quality);
}

export const quality = {
  get tier() {
    if (!tier) use(wanted());
    return vrOn ? 'low' : tier;
  },
  get level() {
    return vrOn ? 'vr' : this.tier;
  }, // 'vr' while a headset is on, else the tier
  // a headset on (true) or off: everyone who listens hears it as a change of tier
  set vr(on) {
    if (!!on === vrOn) return;
    vrOn = !!on;
    control.rest(3);
    for (const fn of listeners) fn(quality);
  },
  get vr() {
    return vrOn;
  },
  get(name) {
    const T = vrOn ? VR : TIERS[this.tier];
    if (!(name in T)) throw new Error(`quality: no setting "${name}" (there are: ${Object.keys(T).join(', ')})`);
    return T[name];
  },
  // fn(quality) when the tier changes. NOT called when only the resolution moves: for that, stage.onResize.
  onChange(fn) {
    listeners.push(fn);
    return () => {
      const k = listeners.indexOf(fn);
      if (k >= 0) listeners.splice(k, 1);
    };
  },
  set(name) {
    FLAG.set(name);
  },
  get auto() {
    return FLAG.value === 'auto';
  },
  get scale() {
    return scale;
  },
  rest: (s) => control.rest(s), // something heavy was just built: do not judge the next s seconds
  get timing() {
    return control.last;
  }, // { gpu, frame, late }: medians of the last window in ms, and the share of late frames
};

// fn(quality) now and after every change of the tier. In js/boot.js, for a lane that has settings to give:
//   NEW.eachTier((q) => look.LOOK.setQuality({ shadowSize: q.get('shadowSize'), cover: q.get('coverDensity'), props: q.get('propDensity') }));
export const eachTier = (fn) => {
  fn(quality);
  return quality.onChange(fn);
};

// ---------------------------------------------------------------- the resolution
function fixedScale() {
  return RES.from !== 'default' && RES.value
    ? RES.value
    : typeof window !== 'undefined' && window.__harness
      ? 1
      : ctx.SHOT
        ? 1
        : 0;
}
const fullRatio = (name) => {
  const T = TIERS[name];
  return Math.min(devicePixelRatio || 1, T.pixelRatio, Math.sqrt(T.maxPixels / Math.max(1, innerWidth * innerHeight)));
}; // the pixel ratio at scale 1
export const pixelRatio = () => Math.max(0.5, fullRatio(quality.tier) * scale);
let applied = 0;
function applyResolution() {
  const r = ctx.renderer,
    pr = pixelRatio();
  if (!r || Math.abs(pr - applied) < 1e-3) return;
  applied = pr;
  r.setPixelRatio(pr);
  dispatchEvent(new Event('resize')); // stage.js sets the canvas size and tells everyone who draws off-screen
}

// What to do with one window of measurements. Pure, so tests/quality.test.mjs can play a whole evening through it.
//   m = { gpu: median GPU ms or null when there is no timer, cpu: median ms of JavaScript in a frame, frame: median ms between frames, late: share of late frames }
//   s = { scale, min, goodFor: seconds without trouble, wait: seconds before a blind step up }
// Only frames that really come late bring the resolution down: a card that has little to do clocks itself down, and its
// timer then reads high while nothing is wrong. Up: when the timer says the next step fits with room to spare, or as a
// try after `wait` quiet seconds; when a try fails at once the next one waits twice as long, so it never hunts.
export const BUDGET = 12.5,
  STEP = 0.1;
export function decide(m, s) {
  const slow = m.late > 0.12 || m.frame > 18.5;
  const down = slow && !(m.cpu > 14 && (m.gpu == null || m.gpu < 8)); // late because the page's own JavaScript is slow: fewer pixels would not help
  if (down) return s.scale > s.min + 1e-6 ? 'down' : 'floor';
  if (s.scale >= 1 - 1e-6) return 'hold';
  if (slow) return 'hold';
  const next = Math.min(1, s.scale + STEP);
  if (m.gpu != null && m.gpu * (next / s.scale) ** 2 < BUDGET - 2.5 && s.goodFor >= 4) return 'up';
  return s.goodFor >= s.wait ? 'up' : 'hold';
}

// The same for the tier (only with 'Automatic'): -1 = one down, 1 = one up, 0 = stay. Pure as well.
//   s = { scale, goodFor, floorFor: seconds at the lowest scale and still late, below: the tier is under the first guess, quiet: seconds without trouble before it tries one up }
// Down: the first guess was wrong, or something else keeps the card busy: 9 s at the lowest resolution and still under
// about 40 frames a second. Up: full resolution for `quiet` seconds, with time to spare on the card. A try that fails
// within a minute makes the next one wait four times as long, and after the third there is none.
export const QUIET = 45,
  MAX_QUIET = 720;
export function decideTier(m, s) {
  if (s.floorFor >= 9 && m.frame > 24) return -1;
  return s.below &&
    s.scale >= 1 - 1e-6 &&
    s.goodFor >= s.quiet &&
    s.quiet <= MAX_QUIET &&
    (m.gpu == null || m.gpu < BUDGET - 4)
    ? 1
    : 0;
}

const WINDOW = 1.5; // seconds of frames per decision; a change is at least two windows apart
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : null;
};
const control = {
  frames: [],
  gpus: [],
  cpus: [],
  t: 0,
  restUntil: 0,
  now: 0,
  goodFor: 0,
  wait: 20,
  lastUp: -1e9,
  floorFor: 0,
  last: null,
  quiet: QUIET,
  tierUp: -1e9,
  forget() {
    this.quiet = QUIET;
    this.tierUp = -1e9;
    this.goodFor = this.floorFor = 0;
    this.wait = 20;
  }, // the person chose: start over
  rest(s) {
    this.restUntil = Math.max(this.restUntil, this.now + s);
    this.frames.length = this.gpus.length = this.cpus.length = 0;
    this.t = 0;
  },
  frame(ms) {
    this.now += ms / 1000;
    if (vrOn) return; // a headset: its browser sizes the picture (js/xr/vr.js)
    if (document.hidden || ms > 250) {
      this.rest(1.5);
      return;
    }
    if (this.now < this.restUntil) return;
    this.frames.push(ms);
    this.t += ms / 1000;
    if (this.t < WINDOW || this.frames.length < 20) return;
    const m = {
      gpu: this.gpus.length >= 6 ? median(this.gpus) : null,
      cpu: median(this.cpus) ?? 0,
      frame: median(this.frames),
      late: this.frames.filter((x) => x > 21).length / this.frames.length,
    };
    this.frames.length = this.gpus.length = this.cpus.length = 0;
    this.t = 0;
    this.last = m;
    if (fixedScale()) return;
    const what = decide(m, { scale, min: TIERS[tier].minScale, goodFor: this.goodFor, wait: this.wait });
    this.goodFor = what === 'hold' && m.late < 0.05 ? this.goodFor + WINDOW : 0;
    this.floorFor = what === 'floor' ? this.floorFor + WINDOW : 0;
    if (what === 'up') {
      scale = Math.min(1, scale + STEP);
      this.lastUp = this.now;
    }
    if (what === 'down') {
      if (this.now - this.lastUp < 8) this.wait = Math.min(320, this.wait * 2); // the last step up was a mistake
      scale = Math.max(TIERS[tier].minScale, scale - STEP);
    }
    if (what === 'up' || what === 'down') {
      applyResolution();
      this.rest(1.5);
    }
    if (!quality.auto) return;
    const at = ORDER_OF.indexOf(tier),
      step = decideTier(m, {
        scale,
        goodFor: this.goodFor,
        floorFor: this.floorFor,
        below: at < ORDER_OF.indexOf(wanted()),
        quiet: this.quiet,
      });
    if (!step || !ORDER_OF[at + step]) return;
    if (step > 0) this.tierUp = this.now;
    else if (this.now - this.tierUp < 60) this.quiet *= 4;
    this.goodFor = this.floorFor = 0;
    use(ORDER_OF[at + step], true);
  },
};

// GPU time of whole frames, from the timer extension where the browser has it. One query at a time, one frame in three.
function gpuTimer() {
  const gl = ctx.renderer.getContext(),
    X = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!X) return null;
  let live = null,
    open = [],
    n = 0;
  return {
    begin() {
      if (live || open.length > 4 || n++ % 3) return;
      live = gl.createQuery();
      gl.beginQuery(X.TIME_ELAPSED_EXT, live);
    },
    end() {
      if (live) {
        gl.endQuery(X.TIME_ELAPSED_EXT);
        open.push(live);
        live = null;
      }
      const broken = open.length && gl.getParameter(X.GPU_DISJOINT_EXT);
      while (open.length && gl.getQueryParameter(open[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = open.shift();
        if (!broken) control.gpus.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
      }
    },
  };
}

// Once, after createStage(). Does nothing in the classic app.
export function initQuality(stage) {
  if (CLASSIC.value) return;
  scale = fixedScale() || 1;
  applyResolution();
  addEventListener('resize', (e) => {
    if (e.isTrusted) applyResolution();
  }); // another window size can mean another pixel ratio
  if (window.__harness || ctx.SHOT) return; // the tools measure for themselves
  const timer = gpuTimer(),
    draw = stage.render;
  let began = 0;
  onFrame(
    'quality clock',
    () => {
      began = performance.now();
    },
    0,
  ); // first of all, so that the JavaScript of a frame can be told from its drawing
  stage.render = function () {
    timer?.begin();
    draw.call(stage);
    timer?.end();
    if (began) {
      control.cpus.push(performance.now() - began);
      began = 0;
    }
  };
  let last = 0;
  onFrame(
    'quality',
    () => {
      const now = performance.now();
      if (last) control.frame(now - last);
      last = now;
    },
    ORDER.last,
  );
  control.rest(4);
  if (Q.has('perf')) import('../ui/perf-readout.js').then((m) => m.initPerf());
}
