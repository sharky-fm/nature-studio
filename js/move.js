// Nature Studio — Move mode: the Mover, which puts the parts in js/move/ together (list below).
// A body you control through the landscape and the design: walk and run over
// the LiDAR terrain following its slope, jump, climb a trunk and step onto a
// placed platform / deck / net, walk a placed line, grab a placed rope swing and
// ride it (Swing Lab's physics: pump, let go), land and keep moving. A gravity
// dial (moon → heavy). Record a run and replay it as a ghost; runs are saved in
// the scene JSON (`runs`, see scene-format.js).
//
// Parkour game (2026-11-17 evening): obstacles (log, boulder, stump, low branch) collide;
// context moves (vault, precision jump with a landing marker, mantle, roll on landing,
// crawl / slide under a branch, balance on a log or line, kick-off from a trunk or rock),
// momentum that carries through chained moves, a flow score, and a course (start →
// checkpoints → finish) with a timer and best-run ghosts. These moves are GAME ANIMATION:
// hand-authored, procedurally posed, forgiving timing, not physics.
// 2026-12-17: stone walls, and dive kong, palm spin / reverse vault / wall spin (Grab), underbar, tic-tac off walls, wall run,
// cat leap, wall flip, gainer / webster / side flip (move/traverse.js, athlete.js, tricks.js); every move named, the chain on
// the play screen (move/combo.js); courses for them per place (move/parkour-courses.js → designs/parkour/).
//
// HONEST LIMITS: this is a simple animated, lightly simulated figure — a point
// with a procedurally posed stick body, not a physics human. Walking, climbing
// and line-walking are kinematic (no balance, no muscles, no friction model);
// only the rope swing is a real (2-D, planar) simulation. No injury or load
// realism. With the legacy body walls, roofs, rails and the trees of the forest do
// not collide and one climbs up through a platform as if through a hatch; for every
// other body what is drawn is solid (js/move/world.js). The trained-controller humanoid is a later,
// separate step (see the desk doc).
//
// WHERE THINGS ARE (one job per file):
//   clock.js          the fixed tick (1/60 s), seeded random numbers     move/tape.js      a run as its inputs: record, save, play
//   move/tuning.js    every number of walking, flying, landing           move/felt-wrong.js  the "that felt wrong" button
//   move/events.js    what happened: footstep, jump, land, vault, ...    move/messages.js, dust.js  what is said and raised for it
//   move/combo.js     the names of a chain of parkour moves, clean landings (2026-12-17: kong, tic-tac, wall flip, cat leap, ...)
//   move/view.js      the body between two ticks, as it is drawn         anim/interface.js the seam for a better figure
//   move/common.js    state names, small maths                           move/input.js     stick, buttons, keys → intent
//   move/world.js     what can be stood on, hit, climbed, grabbed        move/camera.js, follow.js  first person; the follow camera
//   move/solids.js    what each solid thing is, and the grid           move/blockers.js  walls, rails, doors, gaps of a design
//   move/rules.js     the tick, the world around it; legacy's walking    move/recorder.js  record and replay runs
//   move/athlete.js   walking, turning, jumping, landing of a real body  move/profile.js   which body, and the sliders of dials
//   move/traverse.js  jump, vault, mantle, kick, climb, rope             move/course.js    start → checkpoints → finish
//   move/web.js       spider mode: swinging from tree to tree on a line
//   move/gibbon-mode.js  the switch to the gibbon: gibbon.js his rules, gibbon-plan.js where the next hand goes, gibbon-view.js his camera
//   move/climb-skin.js, climb-holds.js  on rock (world.skins): spider mode fast, on foot from hold to hold; climb-cam.js  its camera
//   move/break.js     breakdance: from move to move; break-mode.js its page side (loaded when chosen), break-book.js the moves,
//                     break-menu.js the menu on the right edge (list and hold-and-slide fan), break-kinds.js the category of every move
//   move/tricks.js    breakdance on the way downhill, flips in the air, the skydive; tricks-ui.js their keys and the bar of moves
//   move/tunnel.js    the wind tunnel: in by the door, the air carries him; tunnel-page.js puts it up where there is one
//   move/circus.js    the circus of the ski hill: trampolines, nets and mats as beds, the giant swing, the trapezes and the catch; circus-page.js
//   move/zip.js       riding a zip line (js/treehouse/zipline.js the cable); zip-page.js the trolley over him
//   move/squirrel-mode.js  the switch to the squirrel: squirrel.js his rules, squirrel-leap.js where he leaps, squirrel-view.js his camera
//   move/animal-mode.js  the horse and every other animal of animaJS (vendor/animajs): anim/animal.js the figure, ui/animal-list.js the list
//   anim/             the athlete: clips, planted feet, hands on things  move/hud.js       stick, status line, cue pill
//   move/animator.js, poser.js  the old figure of ?classic=1
//   move/effects.js   shadow, dust, ropes, landing ring                  move/panel.js     the 🏃 Move tab
//   move/loop.js      the order of one frame and of one tick
// The game itself (world, rules, traverse, tape, poser, metrics) runs in plain node: tests/move-*.test.mjs, tests/tapes/. It never sees the Mover.
import * as THREE from 'three';
import { G0, clamp } from './move/common.js';
import { TickClock } from './clock.js';
import { PROFILES, profileOf } from './move/tuning.js';
import { CLASSIC } from './ui/flags.js';
import { tuningNow, gravityDial, onProfile } from './move/profile.js';
import { makeAnimator } from './anim/interface.js';
import { World } from './move/world.js';
import { Rules } from './move/rules.js';
import './move/animator.js'; // registers 'stylized'
import { BodyView } from './move/view.js';
import { TAPE_FORMAT, TapePlayer, TapeRing } from './move/tape.js';
import { FeltWrong } from './move/felt-wrong.js';
import { PUBLIC } from './public.js';
import { tellMessages } from './move/messages.js';
import { Effects } from './move/effects.js';
import { Pad, bindControls } from './move/input.js';
import { CameraRig } from './move/camera.js';
import { Recorder } from './move/recorder.js';
import { Course } from './move/course.js';
import { Hud } from './move/hud.js';
import { renderPanel } from './move/panel.js';
import { frame } from './move/loop.js';

export {
  G0,
  MOVE,
  STATES,
  GRAVITY_PRESETS,
  RUN_HZ,
  RUN_MAX_S,
  RUNS_MAX,
  toData,
  fromData,
  yawToBearing,
  bearingToYaw,
} from './move/common.js';
export { poseKind } from './move/animator.js';
export { computePose as poseJoints } from './character.js'; // its old name

const Combo = CLASSIC.value ? null : (await import('./move/combo.js')).Combo; // the parkour combo: ?classic=1 has none, and does not load it
if (!CLASSIC.value) await import('./anim/athlete.js'); // registers 'athlete'; ?classic=1 does not even load it

const WELCOME = 'Click the ground or press WASD to drop in';

export class Mover {
  // api: { scene, camera, controls, renderer, site(), design(), evals, compGroup(), terrain(), modelOf(rec), commit(), toast(html), esc(s), onPanel(),
  //        highlightGate(i), demo(), makeCourse() }
  constructor(api) {
    this.api = api;
    this.on = false;
    this.placing = false;
    this.dirtyFlag = true; // placing: the next tap drops the body; dirtyFlag: the design changed
    this.clock = new TickClock();
    this.time = 0;
    this.uiT = 0; // js/move/loop.js: the ticks, seconds in Move mode, the status line's timer
    this.intent = null;
    this.tape = null;
    this.paused = false; // the intent of the last tick; the tape being played; a frozen game (still drawn)
    this.posed = false; // the animator has seen this body
    this.group = new THREE.Group();
    this.group.visible = false;
    api.scene.add(this.group);
    this.view = new BodyView();
    this.world = new World(api, { fromData: !CLASSIC.value, real: () => !CLASSIC.value && !!this.rules?.T.pace }); // real: trunks, limbs, walls push back, for every body but legacy's
    this.animator = CLASSIC.value
      ? makeAnimator('stylized', this.group)
      : makeAnimator('athlete', this.group, {
          world: this.world,
          phone: matchMedia('(pointer: coarse)').matches,
          say: (t, ms) => this.say(t, ms),
        });
    this.rules = new Rules(this.world, {
      gravity: () => this.gf,
      tuning: tuningNow(),
      out: {
        stat: (k, v) => this.recorder.stat(k, v),
        statMax: (k, v) => this.recorder.statMax(k, v),
        use: (c, t) => this.recorder.use(c, t),
      },
    });
    this.world.rocky = () => !!this.rules.T.pace; // the rocks of the creek are there for every body but legacy's, whose runs and numbers stay what they were
    this.effects = new Effects(this.group, this.rules.events, () => this.T);
    tellMessages(this.rules.events, (t, ms) => this.say(t, ms));
    this.combo = Combo ? new Combo(this.rules.events) : null; // the names of a chain of moves, and clean landings (js/move/combo.js): the play screen shows them
    this.rig = new CameraRig(this);
    this.pad = new Pad(() => this.rig.forward(), { today: !this.T.pace });
    if (!CLASSIC.value)
      import('./move/climb-cam.js').then((o) => {
        this.pad.aim = () => (this.world.skins.length ? o.aimOf(this) : null);
      }); // a tap of Swing: the edge he looks at
    onProfile(() => this.setTuning(tuningNow()));
    this.recorder = new Recorder(this);
    this.course = new Course(this);
    this.ui = new Hud(this);
    bindControls(this, this.ui.dom);
    if (!CLASSIC.value) {
      this.ring = new TapeRing();
      if (!PUBLIC) this.feltWrong = new FeltWrong(this, this.ui.dom); // a tool for whoever works on the game
    }
  }

  // ---------------------------------------------------------------- settings
  get T() {
    return this.rules.T;
  } // the profile in use
  setProfile(name, dials = null) {
    const T = profileOf(name, dials);
    if (!T) throw new Error(`no movement profile "${name}"; there are: ${Object.keys(PROFILES).join(', ')}`);
    this.setTuning(T);
  }
  setTuning(T) {
    // a change in the middle of a run: the body stays where it is and goes on by the other rules
    if (!T.pace !== !this.rules.T.pace) this.dirtyFlag = true;
    if (T === this.rules.T) return;
    this.rules.T = T;
    this.pad.today = !T.pace;
    this.ring?.cut();
    const b = this.body;
    if (b) {
      b.prep = b.plant = b.absorb = null;
      b.settled = false;
      for (const k of ['lean', 'cycle', 'lift']) delete b[k];
      if (b.state === 'vault' || b.state === 'mantle') {
        b.act = null;
        this.rules.toAir();
      }
    }
  }
  get gf() {
    const s = this.api.design()?.settings || {};
    const g = +s.gravity;
    return this.tape?.tape.gravity || (Number.isFinite(g) && g > 0 ? clamp(g, 0.1, 3) : 1) * gravityDial(this.T);
  }
  setGravity(g) {
    const d = this.api.design();
    d.settings = d.settings || {};
    d.settings.gravity = +clamp(g, 0.1, 3).toFixed(2);
    if (this.body?.swing) this.body.swing.sim.cfg.g = G0 * this.gf;
    this.ring?.cut();
    this.api.commit();
  }

  // ---------------------------------------------------------------- enable / site
  enable() {
    this.on = true;
    this.group.visible = true;
    this.dirtyFlag = true;
    this.ui.show(true);
    if (!this.body) {
      this.placing = true;
      this.say(WELCOME);
    }
    this.applyCam();
  }
  disable() {
    this.rig.hold();
    this.feltWrong?.close();
    this.on = false;
    this.group.visible = false;
    this.ui.show(false);
    this.effects.noBody();
    this.dust.clear();
    this.rig.resetFov();
    this.stopRecord(true);
    this.run = null;
    this.marker.visible = false;
    this.placing = false;
    this.api.controls.enabled = true;
    this.say('');
  }
  siteChanged() {
    this.endTape();
    this.body = null;
    this.posed = false;
    this.ring?.clear();
    this.replay = null;
    this.rec = null;
    this.run = null;
    this.obs = [];
    this.ghost.group.visible = false;
    this.fig.group.visible = false;
    this.effects.noBody();
    this.dust.clear();
    this.effects.clearPath();
    this.dirtyFlag = true;
    this.world.warm();
    if (this.on) {
      this.placing = true;
      this.say(WELCOME);
    }
  }
  markDirty() {
    this.dirtyFlag = true;
  }
  rebuildWorld() {
    this.dirtyFlag = false;
    this.ring?.cut();
    if (this.world.build()) this.effects.buildRopes(this.swings);
  }

  // ---------------------------------------------------------------- put the body down
  dropAt(point) {
    if (this.dirtyFlag) this.rebuildWorld();
    const cam = this.api.camera.position;
    const b = this.rules.spawn(point, (p) => Math.atan2(cam.x - p.x, cam.z - p.z) + Math.PI); // the first time: facing away from the camera
    this.placing = false;
    this.fig.group.visible = this.cam !== 'first';
    this.dust.burst(b.pos, 6, { speed: 1.4, up: 0.9, life: 0.42 });
    this.ring?.cut();
    this.endTape();
    this.say('');
    this.pose(0, true);
    this.applyCam(true);
    return b;
  }
  dropOnComponent(compId) {
    // "try it": next to a swing's rope, or onto a floor, net or line
    if (this.dirtyFlag) this.rebuildWorld();
    const sw = this.swings.find((s) => s.compId === compId);
    if (sw) {
      const g = sw.geo;
      const p = new THREE.Vector3(g.O.x - g.s.x * 0.9, 0, g.O.z - g.s.z * 0.9);
      p.y = this.terrainY(p.x, p.z) + 0.3;
      this.dropAt(p);
      this.body.yaw = Math.atan2(g.s.x, g.s.z);
      this.applyCam(true);
      this.say('Under the rope swing — press E (or Grab) to swing! (Jump first if high)', 4000);
      return true;
    }
    const sf = this.surfs.find((s) => s.compId === compId);
    if (sf) {
      const p =
        sf.kind === 'floor'
          ? sf.center.clone().setY(sf.y + 0.25)
          : sf.P1.clone()
              .lerp(sf.P2, 0.5)
              .setY(this.surfY(sf, (sf.P1.x + sf.P2.x) / 2, (sf.P1.z + sf.P2.z) / 2) + 0.25);
      this.dropAt(p);
      this.say('Standing on your structure! WASD/stick to move, Space to jump.', 3500);
      return true;
    }
    return false;
  }
  onTap(ray) {
    if (!this.placing && this.body) return false;
    const objs = [this.api.terrain(), this.api.compGroup()].filter(Boolean);
    const hit = ray.intersectObjects(objs, true).find((h) => !h.object.isSprite && !h.object.isLine);
    if (!hit) return false;
    if (this.run) {
      this.run = null;
      this.stopRecord(true);
      this.stopReplay();
    }
    this.dropAt(hit.point);
    this.api.onPanel();
    return true;
  }

  // ---------------------------------------------------------------- frame
  tick(dt) {
    frame(this, dt);
  }
  nextIntent() {
    return this.tape ? this.tape.next() : this.pad.sample(this.cam === 'first' ? this.look.yaw : null);
  }
  pose(dt = 1 / 60, snap = false) {
    // the figure onto the body as it is now, outside of a tick
    const b = this.body;
    if (!b) return;
    if (snap) this.view.cut(b);
    this.animator.update(b, { dt, snap, t: this.simT }, []);
    this.posed = true;
    this.draw(1, this.view.at(b, 1));
  }
  draw(alpha, v) {
    this.animator.draw(alpha);
    this.effects.updateRopes(v, this.swings);
  } // v = the body as it is drawn

  // ---------------------------------------------------------------- tapes (js/move/tape.js)
  // Puts the body where the tape starts and lets the tape's inputs drive it, tick by tick. Returns the player:
  // { done, tick, hash(), trace } (await player.finished). The tape's site and design must be the ones on the screen.
  playTape(tape, opts = {}) {
    if (this.dirtyFlag) this.rebuildWorld();
    const here = this.api.site()?.name;
    if (tape.world?.site && tape.world.site !== here)
      throw new Error(`this tape was made on ${tape.world.site}, not ${here}`);
    this.stopRecord(true);
    this.run = null;
    this.stopReplay();
    this.dropAt(new THREE.Vector3(...(tape.start.pos || tape.start.state.body.pos.v)));
    this.endTape();
    const mine = this.rules.T;
    this.giveBack = () => {
      this.giveBack = null;
      this.setTuning(mine);
    };
    if (tape.profile) this.setProfile(tape.profile, tape.dials); // the tape's body, and back to the person's at its end
    const player = new TapePlayer(tape, {
      ...opts,
      onEnd: () => {
        if (this.tape === player) this.endTape();
      },
    });
    player.begin(this.rules);
    this.clock.reset();
    this.pose(0, true);
    this.look.yaw = this.body.yaw;
    this.applyCam(true);
    this.ring?.cut();
    this.tape = player;
    return player;
  }
  endTape() {
    this.tape = null;
    this.giveBack?.();
  }
  // The last seconds of play as a tape, or null when there is nothing to keep
  lastTape(seconds = 10) {
    const cut = this.ring?.take(seconds);
    if (!cut) return null;
    const { runs, course, ...design } = this.api.design(); // without the recorded runs
    return {
      format: TAPE_FORMAT,
      name: 'felt wrong',
      profile: this.T.name,
      ...(this.T.dials ? { dials: this.T.dials } : {}),
      seed: 1,
      gravity: this.gf,
      world: {
        site: this.api.site().name,
        design: { ...design, ...(course ? { course: { ...course, best: [] } } : {}) },
      },
      ...cut,
    };
  }
  renderPanel(el) {
    renderPanel(this, el);
  }
}

// The app, the self-tests and the parts above reach these by name on the Mover; each lives in the part that owns it.
// Fields can be read and set (mover.run = null), methods are passed on.
function expose(part, fields, methods = []) {
  for (const k of fields)
    Object.defineProperty(Mover.prototype, k, {
      get() {
        return this[part][k];
      },
      set(v) {
        this[part][k] = v;
      },
    });
  for (const k of methods)
    Mover.prototype[k] = function (...a) {
      return this[part][k](...a);
    };
}
expose('world', ['surfs', 'swings', 'trunks', 'obs'], ['terrainY', 'surfY', 'support']);
expose('rules', ['body', 'flow', 'pred', 'lastLanding', 'log', 'simT']);
expose('animator', ['fig', 'ghost']);
expose('effects', ['shadow', 'dust', 'ropesGroup', 'ropeLine', 'ropeRing', 'pathGroup', 'marker']);
expose('pad', ['input', 'pressed', 'keys', 'stick'], ['wish']);
expose(
  'rig',
  ['cam', 'look', 'camAnchor', 'camFov', 'autoCam', 'lastOrbit'],
  ['root', 'applyCam', 'setCam', 'followCam'],
);
expose('recorder', ['rec', 'replay'], ['startRecord', 'stopRecord', 'playRun', 'stopReplay', 'ghostAt']);
expose('course', ['run', 'lastResult'], ['coursePts', 'startCourse']);
expose('ui', ['msg'], ['say', 'actionLabel']);
