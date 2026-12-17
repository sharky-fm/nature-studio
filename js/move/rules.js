// The rules: what the body does with an intent. No DOM, no meshes, no camera: runs in plain node.
//
//   const R = new Rules(world, { gravity: () => 1, tuning: PROFILES.legacy });      world = js/move/world.js
//   R.spawn(point, (p) => yaw);  R.tick(intent);  R.body, R.flow, R.pred, R.lastLanding, R.events (js/move/events.js)
//
// One tick is 1/60 s (js/clock.js): two steps of 1/120 s with the same intent, then where a jump would come down. The same
// intents give the same run on every screen: nothing here knows about frames, clocks or Math.random.
// intent (js/move/input.js makes one per tick; a test or a tape can make its own):
//   { v: Vector3 (horizontal wish in world space, length 0..1), mag, x, y (stick: right, forward), run, crouch, pump  (held)
//     jump, action, crouchTap  (pressed just now: the first of the two steps gets them)
//     spider  (spider mode is on: hands and feet hold on rock, js/move/climb-skin.js);  tilt, view  (where the camera looks, rad up and yaw, when Swing is pressed)
//     web  (held: swing through the trees, js/move/web.js; only there in spider mode)
//     blade  (held: the rollerblades are on, js/move/blade.js; only in that mode)
//     jumpEnd  (the jump button was let go just now: a tap is a small jump; never given = always a full one)
//     analog   (the push comes from a real stick: how far says how fast, without the Run button)
//     look  (first person: the yaw of the view, which the body turns to while it walks; else null) }
//
// With a profile that has a `pace` group (human, arcade, dials) the body moves by js/move/athlete.js instead of the old code here.
// This file is walking, running, crawling, sliding, balancing, flying and landing. The moves that use the things around
// the body (vault, mantle, kick-off, climb, rope swing) are in js/move/traverse.js.
import * as THREE from 'three';
import { Flow } from '../parkour.js';
import { seeded, SUB_DT } from '../clock.js';
import { LEGACY } from './tuning.js';
import { Events, surfaceOf } from './events.js';
import { isBalanceSpan, G0, CRAWLY, FOOTED, SCRIPTED, clamp, hsp, turnTo, ahead, wishDir } from './common.js';
import * as A from './athlete.js';
import { CLASSIC } from '../ui/flags.js';
import { groundJump, tryVault, tryMantle, tryKick, tryGrabOrClimb, stepAct, stepClimb, stepSwing } from './traverse.js';

const Web = CLASSIC.value ? null : await import('./web.js'); // spider mode; ?classic=1 does not even load it
const Tricks = CLASSIC.value ? null : await import('./tricks.js'); // slides, flips, the skydive, the wind tunnel; nor this
const Skin = CLASSIC.value ? null : await import('./climb-skin.js'); // on rock, where the world has skins
const Zip = CLASSIC.value ? null : await import('./zip.js'); // on a zip line (js/treehouse/zipline.js)
const Swim = CLASSIC.value ? null : await import('./swim.js'); // in deep water, where the rules are told where it is (this.water)
const SUP = { y: 0, surf: null },
  AT = new THREE.Vector3(),
  WISH = new THREE.Vector3(),
  AHEAD = new THREE.Vector3(); // scratch
const NOBODY = { stat() {}, statMax() {}, use() {} };
// On a wire (a span narrower than a foot, js/move/circus.js and the wire walk of js/scene-format.js BRIDGES) the stick is taken along
// it, forward or back, and he is drawn to its middle: a game assist, as the balance on a log is
function alongWire(b, s, w, dt) {
  if (w.mag > 0.2) {
    const k = w.v.x * s.along.x + w.v.z * s.along.z;
    w.v.set(s.along.x * Math.sign(k || 1) * w.mag, 0, s.along.z * Math.sign(k || 1) * w.mag);
  }
  const off = (b.pos.x - s.P1.x) * s.side.x + (b.pos.z - s.P1.z) * s.side.z,
    pull = Math.sign(off) * Math.min(Math.abs(off), 0.6 * dt);
  b.pos.x -= s.side.x * pull;
  b.pos.z -= s.side.z * pull;
}

// What a body of the profiles of athlete.js has before anything has happened to it (Rules.blank). Every field is there from the start and none is ever taken
// away: an object that keeps its shape is what the engine is fast with. With fields that came as they were first needed, and after a `delete`, all the
// code of a step was slower and left garbage. A place that has held a fraction stays one for fractions, hence the halves
const ZERO = {
  yaw: 0,
  ph: 0,
  prevPh: 0,
  airT: 0,
  peakY: 0,
  groundT: 0,
  coyote: 0,
  jumpBuf: 0,
  balDist: 0,
  bank: 0,
  squat: 0,
  floorY: 0,
  lift: 0,
  grade: 0,
  fwdA: 0,
  latA: 0,
  lean: 0,
  steep: -1,
  fall: 0,
  cycle: 1,
  against: 0,
  againstYaw: 0,
  goX: 0,
  goZ: 0,
  hitT: 9,
  pushT: 0,
  offT: 0,
  cut: 0,
  grabT: 0,
  askT: -9,
  crouchAt: -9,
  jumpFrom: 0,
  meet: 9,
  meetYaw: 0,
};
class Body {
  constructor() {
    this.pos = this.vel = null;
    this.state = 'ground';
    this.surf = null;
    this.kicks = 0;
    this.yaw =
      this.ph =
      this.prevPh =
      this.airT =
      this.peakY =
      this.groundT =
      this.coyote =
      this.jumpBuf =
      this.balDist =
      this.bank =
      this.squat =
      this.floorY =
      this.lift =
      this.grade =
      this.fwdA =
      this.latA =
      this.lean =
      this.steep =
      this.fall =
      this.cycle =
      this.against =
      this.againstYaw =
      this.goX =
      this.goZ =
      this.hitT =
      this.pushT =
      this.offT =
      this.cut =
      this.grabT =
      this.askT =
      this.crouchAt =
      this.jumpFrom =
      this.meet =
      this.meetYaw =
        0.5;
    this.act =
      this.climb =
      this.swing =
      this.prep =
      this.plant =
      this.absorb =
      this.hitC =
      this.lastKick =
      this.letGoAt =
      this.takeoff =
      this.wish =
      this.gib =
      this.skin =
      this.skate =
      this.brk =
      this.way =
      this.swim =
        null;
    this.settled =
      this.fromJump =
      this.under =
      this.autoCrouch =
      this.slip =
      this.scramble =
      this.balDone =
      this.bufShort =
      this.stood =
      this.startRun =
        false;
  }
}
const WAS = { x: 0.5, y: 0.5, z: 0.5 };
const BLANK = Object.assign(new Body(), ZERO),
  FLAT = (x, z) => Math.sqrt(x * x + z * z);

export class Rules {
  // gravity() → factor of Earth's. tuning: a profile of js/move/tuning.js (can be replaced at any time: R.T = ...).
  // events: what happens, for whoever wants to show or sound it. out: sums for a recorded run (all optional):
  //   stat(key, add) / statMax(key, v)   use(compId, treeId) touched
  constructor(world, { gravity = () => 1, tuning = LEGACY, events = new Events(), out = {}, seed = 1 } = {}) {
    this.world = world;
    this.gravity = gravity;
    this.T = tuning;
    this.events = events;
    this.out = { ...NOBODY, ...out };
    this.body = null;
    this.flow = new Flow();
    this.pred = null;
    this.lastLanding = null;
    this.log = [];
    this.simT = 0;
    this.ticks = 0;
    this.low = null;
    this.rand = seeded(seed); // the only random source of the rules
    this.water = null; // (x, z) → the height of deep enough water's face there, or NaN: swimming (js/move/swim.js)
  }
  get gf() {
    return this.gravity();
  }
  reset(seed = 1) {
    this.flow.reset();
    this.pred = null;
    this.lastLanding = null;
    this.log = [];
    this.simT = 0;
    this.ticks = 0;
    this.hintT = undefined;
    this.low = null;
    this.rand.state = seed >>> 0;
  }
  emit(type, data) {
    return this.events.emit({ type, t: this.simT, pos: this.body.pos.clone(), ...data });
  }

  // Going down and getting up, told once a tick: within one the state may change back and forth (legacy's auto-duck does).
  told() {
    const b = this.body,
      now = CRAWLY.has(b.state) ? b.state : null,
      was = this.low;
    if (now === was) return;
    this.low = now;
    const name = (s) => (s === 'slide' ? 'slide' : 'crouch'),
      speed = hsp(b.vel);
    if (was) this.emit(name(was), { on: false, speed });
    if (now) this.emit(name(now), { on: true, speed });
  }
  // One tick. after(dt): called after each of the two steps (the course clock).
  tick(w, after) {
    const b = this.body;
    this.events.begin();
    this.ticks++;
    if (w.look != null && FOOTED.has(b.state) && hsp(b.vel) > this.T.ground.lookMin)
      b.yaw = turnTo(b.yaw, w.look, this.T.ground.lookTurn);
    this.step(SUB_DT, w);
    after?.(SUB_DT);
    this.step(
      SUB_DT,
      w.jump || w.action || w.crouchTap || w.jumpEnd || w.trick || w.skydive || w.suit || w.wind
        ? {
            ...w,
            jump: false,
            action: false,
            crouchTap: false,
            jumpEnd: false,
            trick: 0,
            skydive: false,
            suit: false,
            wind: 0,
          }
        : w,
    );
    after?.(SUB_DT);
    if (this.squirrel) return this.events.list;
    this.told();
    if (this.T.pace) A.predict(this);
    else this.predict();
    return this.events.list;
  }

  // Put the body down at (or under) a point. facing(p) gives the yaw of the first body; later ones keep theirs.
  // One body object for its whole life: others hold on to it.
  spawn(point, facing = () => 0) {
    const W = this.world,
      p = point.clone();
    if (this.T.pace) W.freeSpot(p, point.y + 0.4);
    else W.pushOutTrunks(p);
    W.keepOnTile(p);
    const sup = W.support(p.x, p.z, point.y + 0.4);
    p.y = sup.y;
    const yaw = this.body ? this.body.yaw : facing(p);
    const nb = {
      pos: p,
      vel: new THREE.Vector3(),
      yaw,
      state: this.footState(sup.surf),
      surf: sup.surf,
      ph: 0,
      prevPh: 0,
      airT: 0,
      peakY: p.y,
      groundT: 0,
      coyote: 0,
      jumpBuf: 0,
      kicks: 0,
      balDist: 0,
      bank: 0,
      squat: 0.14,
    };
    if (this.T.pace) {
      this.blank();
      Object.assign(this.body, nb);
    } else if (this.body) {
      for (const k of Object.keys(this.body)) delete this.body[k];
      Object.assign(this.body, nb);
    } else this.body = nb;
    return this.body;
  }

  // the body as new; the same object when there is one of these already
  blank() {
    const b = (this.body ||= new Body());
    for (const k in BLANK) b[k] = BLANK[k];
    for (const k in b) if (!(k in BLANK)) b[k] = undefined;
    return b;
  } // and nothing is left of a way to move that came later (a line, a rock, skates)

  footState(surf) {
    if (surf?.ride) return 'slide'; // down a playground slide (js/move/athlete.js ride)
    if (this.T.pace && surf?.c?.kind === 'log') {
      // across a log, or on one that is hardly one: just running. Along it, or standing on it: balancing
      const b = this.body,
        c = surf.c,
        sp = b ? hsp(b.vel) : 0,
        low = c.topMax - this.world.terrainY(b?.pos.x ?? c.cx, b?.pos.z ?? c.cz) < this.T.ground.balanceLow;
      return !low && (sp < 1 || Math.abs(b.vel.x * c.dx + b.vel.z * c.dz) / sp > 0.7) ? 'balance' : 'ground';
    }
    return isBalanceSpan(surf) ? 'line' : surf && surf.kind === 'obs' && surf.c.kind === 'log' ? 'balance' : 'ground';
  }
  toAir() {
    const b = this.body;
    b.state = 'air';
    b.peakY = b.pos.y;
    b.airT = 0;
    b.kicks = 0;
    b.lastKick = null;
    b.surf = null;
  }
  move(m, style = null) {
    // a parkour move landed: flow score + stats + a short callout. style: which one of its family it was ('kong' of 'vault', 'tictac' of
    // 'kick'): its name in the callout and the combo (js/move/combo.js); the score is the family's (a recorded run keeps its score)
    const r = this.flow.add(m);
    this.out.stat(m === 'swing' ? 'swingFlows' : m + 's');
    this.log.push([+this.simT.toFixed(2), m]);
    if (this.log.length > 200) this.log.shift();
    this.emit('move', { m, style, pts: r.pts, chain: r.chain });
    return r;
  }
  duck(sp, auto) {
    // down to crawling, or sliding when fast; auto: the body did it by itself, and stands up by itself
    const b = this.body;
    b.state = sp > this.T.ground.slideMin ? 'slide' : 'crawl';
    b.autoCrouch = auto;
  }
  branchAhead(dist) {
    // is there a low branch to duck under, the way the body moves (or faces)?
    const b = this.body;
    const obstacle = this.world.branchAhead(
      b.pos,
      (this.T.pace ? FLAT : Math.hypot)(b.vel.x, b.vel.z) > 0.2
        ? AHEAD.set(b.vel.x, 0, b.vel.z).normalize()
        : AHEAD.set(Math.sin(b.yaw), 0, Math.cos(b.yaw)),
      dist,
    );
    // Uphill the landing looks like a low ceiling if we look ahead at the current foot height.
    if (b.surf?.stair && obstacle?.own?.compId === b.surf.host) return null;
    return obstacle;
  }

  step(dt, w) {
    const b = this.body,
      g = G0 * this.gf;
    if (this.squirrel) {
      this.simT += dt;
      this.squirrel.step(this, dt * this.squirrel.time, w);
      return;
    } // squirrel mode moves him alone (js/move/squirrel.js)
    if (w.crouchTap) b.crouchAt = this.simT;
    this.simT += dt;
    const x0 = b.pos.x,
      y0 = b.pos.y,
      z0 = b.pos.z,
      athlete = !!this.T.pace;
    if (athlete) b.wish = w.look != null ? w.look : w.mag > 0.2 ? Math.atan2(w.v.x, w.v.z) : null; // where the stick points: the eyes go there first; in first person they are the person's own
    if (athlete && b.settled && !FOOTED.has(b.state)) {
      b.settled = false;
      b.lift = 0;
    }
    if (this.gibbon) this.gibbon.step(this, dt, w);
    else // gibbon mode moves him alone (js/move/gibbon.js)
    if (this.dance && this.dance(this, dt, w)) {
      /* breakdance, only there in its mode: js/move/break.js */
    } else if (this.water && !this.animal && Swim?.step(this, dt, w)) {
      /* in deep water: js/move/swim.js */
    } else if (this.staff && !this.animal && this.staff.step(this, dt, w)) {
      /* with a staff in his hands: js/move/staff.js, there once Staff mode was chosen */
    } else if (!this.animal && Tricks?.stepTricks(this, dt, w)) {
      /* downhill breakdance-slide or skydive: js/move/tricks.js */
    } else if (b.state === 'zip' && Zip) {
      Zip.stepZip(this, dt, w, g); // on a zip line: js/move/zip.js
    } else if (this.blade && (w.blade || b.state === 'blade') && this.blade.step(this, dt, w)) {
      /* on rollerblades: js/move/blade.js, there once the mode was chosen */
    } else if (!this.animal && Skin && this.world.skins.length && Skin.step(this, dt, w)) {
      /* on a cliff, or on the way to one */
    } else if (!this.animal && Web && (w.web || b.flew || b.state === 'web') && Web.step(this, dt, w)) {
      /* on a line, or flying from one to the next */
    } else if (FOOTED.has(b.state)) {
      if (b.state === 'line' && b.surf?.half < 0.2) alongWire(b, b.surf, w, dt); // a tightrope or a wire walk: the stick follows it
      if (athlete) A.stepFooted(this, dt, w);
      else this.stepFooted(dt, w);
    } else if (SCRIPTED.has(b.state)) stepAct(this, dt, w);
    else if (b.state === 'air') {
      if (athlete) A.stepAir(this, dt, w, g);
      else this.stepAir(dt, w, g);
    } else if (b.state === 'climb') stepClimb(this, dt, w);
    else if (b.state === 'swing') stepSwing(this, dt, w, g);
    if (athlete && this.world.real && !b.bounce && b.state !== 'zip') {
      // not in a trampoline's bed as it gives (js/move/circus.js), nor hanging from a zip line
      WAS.x = x0;
      WAS.y = y0;
      WAS.z = z0;
      A.headroom(this, WAS);
    }
    // flow chain: breaks after ~1 s standing still
    const far = athlete ? FLAT : Math.hypot; // Math.hypot leaves a boxed number behind every time; legacy keeps its last digit
    this.flow.tick(
      dt,
      far(b.vel.x, b.vel.z),
      (!FOOTED.has(b.state) && b.skate?.how !== 'roll') ||
        b.state === 'balance' ||
        b.state === 'line' ||
        b.state === 'slide',
    );
    // stats
    if (b.state !== 'swing') this.out.stat('distance', far(b.pos.x - x0, b.pos.z - z0));
    if (b.pos.y > y0 && b.state !== 'swing') this.out.stat('ascent', b.pos.y - y0);
    if (!athlete || b.surf || b.state !== 'ground')
      this.out.statMax('maxAboveGround', b.pos.y - this.world.terrainY(b.pos.x, b.pos.z));
  }

  // ---- on the ground, a line, a log (balance), crawling or sliding
  stepFooted(dt, w) {
    const b = this.body,
      W = this.world,
      { move: MOVE, ground: K } = this.T,
      sp0 = hsp(b.vel),
      crouch = w.crouch;
    // crouch: crawl, or slide when fast
    if (crouch && !CRAWLY.has(b.state) && b.state !== 'balance' && b.state !== 'line') this.duck(sp0, false);
    else if (!CRAWLY.has(b.state) && sp0 > K.duckMin && this.branchAhead(K.duckLook + K.duckLookV * sp0))
      this.duck(sp0, true); // duck before the branch, keep the speed
    const crawly = CRAWLY.has(b.state),
      H = crawly ? MOVE.crawlH : MOVE.bodyH;
    let vmax = w.run ? MOVE.run + K.flowRun * Math.min(this.flow.chain, K.flowRunMax) : MOVE.walk; // a flow chain lifts the run speed a little
    if (b.state === 'crawl') vmax = MOVE.crawl;
    else if (b.state === 'balance') vmax = w.run ? K.balanceRun : K.balanceWalk;
    let k = 1;
    if (w.mag > 0.05) {
      const q = AT.copy(b.pos).addScaledVector(WISH.copy(w.v).normalize(), K.gradeLook);
      const h1 = W.support(q.x, q.z, b.pos.y + MOVE.stepUp, b.pos.y + MOVE.obsStep, SUP).y,
        grade = (h1 - b.pos.y) / K.gradeLook;
      k = grade > 0 ? clamp(1 - K.gradeUp * grade * this.gf, 0, 1) : clamp(1 - K.gradeDown * grade, 1, K.gradeDownMax);
      if (grade * this.gf > K.gradeMax) k = 0; // too steep to walk up
    }
    // decay landing impact squash smoothly
    b.squat = Math.max(0, (b.squat || 0) - K.squatEase * dt);
    if (this.steer(dt, w, sp0, vmax, k)) return; // stepped off a log
    b.vel.y = 0;
    b.pos.x += b.vel.x * dt;
    b.pos.z += b.vel.z * dt;
    W.pushOutTrunks(b.pos);
    W.keepOnTile(b.pos, b.vel);
    const hit = W.collideObs(b.pos, b.vel, H, b.surf?.c || null);
    const sup = W.support(b.pos.x, b.pos.z, b.pos.y + MOVE.stepUp, b.pos.y + MOVE.obsStep, SUP);
    if (sup.y < b.pos.y - K.dropOff) {
      this.toAir();
      b.coyote = MOVE.coyote;
      return;
    }
    const prevState = b.state,
      prevSurf = b.surf;
    b.pos.y = sup.y;
    b.surf = sup.surf;
    if (sup.surf?.compId) this.out.use(sup.surf.compId);
    if (!CRAWLY.has(b.state)) b.state = this.footState(sup.surf);
    if ((b.state === 'balance' || b.state === 'line') && (b.surf !== prevSurf || prevState !== b.state)) {
      b.balDist = 0;
      b.balDone = false;
    }
    const sp = hsp(b.vel);
    if (b.state === 'balance' || b.state === 'line') {
      b.balDist += sp * dt;
      if (b.balDist > K.balanceFor && !b.balDone) {
        b.balDone = true;
        this.move('balance');
      }
    }
    this.stride(dt, sp);
    // under a low branch? (award crawl / slide when you come out the other side)
    if (crawly) {
      const under = !!W.overlapsAt(b.pos, MOVE.bodyH, (c) => c.kind === 'branch');
      if (b.under && !under) this.move(b.state === 'slide' ? 'slide' : 'crawl');
      b.under = under;
      if (
        (!crouch || b.autoCrouch) &&
        !W.overlapsAt(b.pos, MOVE.bodyH) &&
        !(b.autoCrouch && this.branchAhead(K.standLook))
      ) {
        b.state = this.footState(b.surf);
        b.autoCrouch = false;
        b.under = false;
      }
    }
    const dir = wishDir(w, b.yaw);
    if (w.jump) return groundJump(this, dir);
    if (w.action) return tryGrabOrClimb(this, w, MOVE.reach);
    if (crawly) return;
    // automatic, context moves (game assists)
    if (sp > K.duckMin && this.branchAhead(K.duckLook + K.duckLookV * sp)) return this.duck(sp, true);
    if (sp >= K.vaultFrom && tryVault(this, dir, K.vaultLook + K.vaultLookV * sp)) return;
    b.pushT = hit && w.mag > 0.3 ? (b.pushT || 0) + dt : 0;
    if (b.pushT > K.pushT) {
      b.pushT = 0;
      if (hit.kind === 'branch') return this.duck(0, true);
      if (tryMantle(this, dir, 0.15, 0.8)) return; // a low top you walk into: step up onto it
      if (!this.hintT || this.simT - this.hintT > 3) {
        this.hintT = this.simT;
        this.emit('hint', { key: hit.vaultable && hit.topMax - b.pos.y <= MOVE.vaultMax ? 'vault' : 'pullup' });
      }
    }
  }
  // the horizontal velocity on foot, by state; true when the body stepped off its log into the air
  steer(dt, w, sp0, vmax, k) {
    const b = this.body,
      K = this.T.ground;
    if (b.state === 'slide') {
      // momentum bleeds off; a little steering
      const s = Math.max(0, sp0 - K.slideBleed * dt);
      if (sp0 > 0.01) {
        const cur = new THREE.Vector3(b.vel.x, 0, b.vel.z).normalize();
        if (w.mag > 0.3) cur.lerp(w.v.clone().normalize(), Math.min(1, K.slideTurn * dt)).normalize();
        b.vel.x = cur.x * s;
        b.vel.z = cur.z * s;
      }
      if (this.rand() < dt * 14 && sp0 > 1.8) this.emit('slide', { on: 'go', speed: sp0 });
      if (s < K.slideEnd) b.state = 'crawl';
    } else if (b.state === 'balance') {
      // along the log only; the body is drawn back to its line
      const c = b.surf.c,
        a = new THREE.Vector3(c.dx, 0, c.dz),
        along = w.v.dot(a),
        lat = w.v.x * -a.z + w.v.z * a.x;
      const cur = b.vel.x * a.x + b.vel.z * a.z,
        want = along * vmax,
        nv = cur + clamp(want - cur, -K.balanceAcc * dt, K.balanceAcc * dt);
      b.vel.x = a.x * nv;
      b.vel.z = a.z * nv;
      const n = c.near(b.pos.x, b.pos.z),
        pull = Math.min(1, K.balancePull * dt) * n.d;
      b.pos.x -= n.nx * pull;
      b.pos.z -= n.nz * pull;
      b.offT = Math.abs(lat) > 0.75 && Math.abs(along) < 0.4 ? (b.offT || 0) + dt : 0;
      if (b.offT > K.balanceOffT) {
        b.offT = 0;
        b.vel.set(-a.z * Math.sign(lat) * K.balanceOffV, K.balanceOffUp, a.x * Math.sign(lat) * K.balanceOffV);
        this.toAir();
        return true;
      }
    } else if (sp0 > vmax + K.carryOver && w.mag > 0.3) {
      // carried momentum (vault, roll, kick): steer, bleed slowly
      const cur = new THREE.Vector3(b.vel.x, 0, b.vel.z)
          .normalize()
          .lerp(w.v.clone().normalize(), Math.min(1, K.carryTurn * dt))
          .normalize(),
        s = Math.max(vmax, sp0 - K.carryBleed * dt);
      b.vel.x = cur.x * s;
      b.vel.z = cur.z * s;
    } else {
      const want = WISH.copy(w.v).multiplyScalar(vmax * k);
      const stopping = w.mag < 0.08;
      const baseAcc = b.state === 'crawl' ? K.crawlAcc : stopping ? K.brake : K.acc;
      const a = baseAcc * Math.min(1, Math.sqrt(this.gf)); // snappy athletic startup & crisp braking
      const dv = want.sub(AT.set(b.vel.x, 0, b.vel.z)),
        dl = dv.length(),
        cap = a * dt;
      if (dl > cap) dv.multiplyScalar(cap / dl);
      b.vel.x += dv.x;
      b.vel.z += dv.z;
    }
    return false;
  }
  // what the pose reads of a moving body: yaw, bank and the gait phase ph; and a footstep every half cycle
  stride(dt, sp) {
    const b = this.body,
      { ground: K, stride: S, steps } = this.T;
    if (S?.cycle) return this.strideFrom(dt, sp, S);
    let targetBank = 0;
    if (sp > 0.15) {
      const wantYaw = Math.atan2(b.vel.x, b.vel.z);
      const dYaw = Math.atan2(Math.sin(wantYaw - b.yaw), Math.cos(wantYaw - b.yaw));
      targetBank = clamp(-dYaw * sp * K.bankGain, -K.bankMax, K.bankMax);
      b.yaw = turnTo(b.yaw, wantYaw, K.turn * dt);
    }
    b.bank = (b.bank || 0) + (targetBank - (b.bank || 0)) * Math.min(1, K.bankRate * dt);
    const prevHalf = Math.floor(((b.ph || 0) - steps.phase) / Math.PI);
    if (S) b.ph += (sp * dt * 2 * Math.PI) / (b.state === 'crawl' ? S.crawl : S.base + S.perSpeed * sp);
    else b.ph += (sp * dt * 2 * Math.PI) / (b.state === 'crawl' ? 0.9 : 1.15 + 0.28 * sp);
    const half = Math.floor((b.ph - steps.phase) / Math.PI);
    if (half !== prevHalf && b.state !== 'slide')
      this.emit('footstep', { foot: half % 2 ? 'r' : 'l', speed: sp, surface: surfaceOf(b.surf), state: b.state });
  }

  strideFrom(dt, sp, S) {
    // the profiles of athlete.js: metres per cycle from a table; yaw and bank are done there
    const b = this.body,
      first = this.T.steps.phase,
      half0 = Math.floor((b.ph - first) / Math.PI);
    if (b.prep?.dph) {
      b.ph += b.prep.dph * dt;
      b.stood = false;
    } // the last, short step before a jump: the foot comes down quickly
    else if (sp > 0.02) {
      // the first step: the body stands over one foot while the other swings through
      if (b.stood) {
        const k = Math.round(b.ph / Math.PI);
        b.ph = (k + (b.startRun ? 0.28 : 0.5)) * Math.PI;
        b.stood = false;
        return;
      }
    } else b.stood = true;
    b.cycle =
      b.state === 'crawl'
        ? b.scramble
          ? S.crawl / Math.sqrt(1 + b.steep * b.steep)
          : S.crawl
        : b.state === 'stun'
          ? A.table(S.cycle, sp) * 0.55
          : b.state === 'balance' || b.state === 'line'
            ? A.table(S.narrow, sp)
            : A.table(S.cycle, sp) * A.shorter(b, sp) * (b.fit || 1);
    if (!b.prep?.dph) b.ph += (sp * dt * 2 * Math.PI) / b.cycle;
    const half = Math.floor((b.ph - first) / Math.PI);
    if (half !== half0 && b.state !== 'slide')
      this.emit('footstep', { foot: half % 2 ? 'r' : 'l', speed: sp, surface: surfaceOf(b.surf), state: b.state });
  }

  // ---- in the air
  stepAir(dt, w, g) {
    const b = this.body,
      W = this.world,
      { move: MOVE, air: K } = this.T;
    b.vel.y -= g * dt;
    b.bank = (b.bank || 0) * Math.exp(-K.bankEase * dt);
    if (w.mag > 0.05) {
      // responsive air steering (preserves carried momentum!)
      const cur = hsp(b.vel),
        tgt = w.v.clone().multiplyScalar(Math.max(cur, (w.run ? MOVE.run : MOVE.walk) * w.mag)),
        k = Math.min(1, K.steer * dt);
      b.vel.x += (tgt.x - b.vel.x) * k;
      b.vel.z += (tgt.z - b.vel.z) * k;
      if (hsp(b.vel) > 0.4) b.yaw = turnTo(b.yaw, Math.atan2(b.vel.x, b.vel.z), K.yaw * dt);
    } else if (b.fromJump && b.state === 'air') {
      // Releasing directional input mid-jump gives crisp precision-landing control (prevents overshooting stumps/decks!)
      const brake = Math.exp(-K.brake * dt);
      b.vel.x *= brake;
      b.vel.z *= brake;
    }
    if (this.pred?.magnet && b.vel.y < 0) {
      const m = this.pred.magnet,
        k = Math.min(1, K.magnet * dt);
      b.vel.x += m.x * k;
      b.vel.z += m.z * k;
    } // precision assist toward a small top
    const prevY = b.pos.y;
    b.pos.addScaledVector(b.vel, dt);
    W.pushOutTrunks(b.pos);
    W.keepOnTile(b.pos, b.vel);
    W.collideObs(b.pos, b.vel, MOVE.bodyH);
    b.airT += dt;
    b.peakY = Math.max(b.peakY, b.pos.y);
    this.out.statMax('maxAir', b.airT);
    b.coyote = Math.max(0, (b.coyote || 0) - dt);
    b.jumpBuf = Math.max(0, (b.jumpBuf || 0) - dt);
    if (w.jump) {
      if (b.coyote > 0) {
        b.state = 'ground';
        b.vel.y = 0;
        return groundJump(this, wishDir(w, b.yaw));
      }
      if (!tryKick(this)) b.jumpBuf = MOVE.jumpBuf;
    }
    const sp = hsp(b.vel);
    if (b.vel.y < K.ledgeVy && (w.mag > 0.3 || sp > K.ledgeSp)) {
      // catch a ledge in reach and pull up (automatic)
      const dir = w.mag > 0.3 ? w.v.clone().normalize() : new THREE.Vector3(b.vel.x, 0, b.vel.z).normalize();
      if (tryMantle(this, dir, 0.05, MOVE.airMantleMax)) return;
    }
    const sup = W.support(b.pos.x, b.pos.z, Math.max(prevY, b.pos.y) + 0.05);
    if (b.pos.y <= sup.y && b.vel.y <= 0) this.land(sup, w);
    else if (w.action) tryGrabOrClimb(this, w, K.reach);
    if (b.pos.y < W.terrainY(b.pos.x, b.pos.z) - 1) b.pos.y = W.terrainY(b.pos.x, b.pos.z); // never tunnel under the terrain
  }
  land(sup, w) {
    const b = this.body,
      { move: MOVE, land: K } = this.T,
      vy = -b.vel.y,
      drop = (vy * vy) / (2 * G0),
      sp = hsp(b.vel),
      airT = b.airT;
    const tell = (how) => this.emit('land', { how, drop, vy, speed: sp, surface: surfaceOf(sup.surf), airT });
    b.pos.y = sup.y;
    b.surf = sup.surf;
    if (sup.surf?.compId) this.out.use(sup.surf.compId);
    this.lastLanding = { drop, vy, gf: this.gf, onNet: !!sup.surf?.net, fall: b.peakY - sup.y };
    this.out.statMax('hardestLanding', drop);
    this.out.stat('airTime', b.airT);
    if (sup.surf?.net && vy > K.netFrom) {
      b.vel.y = vy * K.netBounce;
      b.peakY = b.pos.y;
      b.airT = 0;
      tell('net');
      return;
    } // the net gives
    b.vel.y = 0;
    b.squat = clamp(vy * K.squat, K.squatMin, K.squatMax);
    const fwd = sp > 0.5 ? new THREE.Vector3(b.vel.x, 0, b.vel.z).normalize() : ahead(b.yaw);
    if (drop >= MOVE.rollMin) {
      const timed = w.crouch || this.simT - (b.crouchAt ?? -9) < MOVE.rollWin;
      if (timed) {
        b.state = 'roll';
        b.act = { t: 0, T: K.rollT, vOut: fwd.multiplyScalar(Math.max(sp * K.rollKeep, K.rollMinV)) };
        b.yaw = Math.atan2(b.act.vOut.x, b.act.vOut.z);
        tell('roll');
        this.emit('roll', { speed: hsp(b.act.vOut), T: K.rollT });
        this.move('roll');
      } else {
        b.state = 'stun';
        b.act = { t: 0, T: K.stunT, vOut: null };
        b.vel.multiplyScalar(K.stunKeep);
        this.flow.brk();
        this.out.stat('hardLandings');
        tell('hard');
      }
      return;
    }
    tell('feet');
    b.state = this.footState(sup.surf);
    const onSmall = sup.surf && (sup.surf.kind === 'obs' || isBalanceSpan(sup.surf));
    if (onSmall && b.fromJump && b.airT > K.precisionAir) {
      this.move('precision');
      if (w.mag < 0.3) b.vel.set(0, 0, 0);
    } else {
      b.vel.x *= K.keep;
      b.vel.z *= K.keep;
    }
    b.fromJump = false;
    if (b.jumpBuf > 0) {
      b.jumpBuf = 0;
      groundJump(this, w.mag > 0.2 ? w.v.clone().normalize() : fwd);
    }
  }
  // Where a jump comes down → this.pred = { p, t, top, pre, magnet? } or null (the Mover draws it as a ring), and the
  // precision assist toward a small top, which stepAir reads. The last thing in every tick.
  predict() {
    const b = this.body,
      { move: MOVE, jump: J, air: K } = this.T;
    this.pred = null;
    let p, v;
    if (b.state === 'air') {
      p = b.pos.clone();
      v = b.vel.clone();
    } else if ((b.state === 'ground' || b.state === 'balance') && hsp(b.vel) > J.predictFrom) {
      p = b.pos.clone();
      v = b.vel.clone().setY(hsp(b.vel) > J.predictRunFrom ? MOVE.jumpRunV : MOVE.jumpV);
    } else return;
    const g = G0 * this.gf,
      dt = 1 / 30;
    for (let i = 0; i < 90; i++) {
      const py = p.y;
      v.y -= g * dt;
      p.addScaledVector(v, dt);
      const sup = this.world.support(p.x, p.z, Math.max(py, p.y) + 0.05);
      if (p.y <= sup.y && v.y <= 0) {
        p.y = sup.y;
        const top = sup.surf && (sup.surf.kind === 'obs' || sup.surf.kind === 'floor' || sup.surf.kind === 'span');
        this.pred = { p, t: (i + 1) * dt, top, pre: b.state !== 'air' };
        if (b.state === 'air' && K.magnet > 0) {
          // aim assist: a small top within 0.7 m of the landing point
          let best = null;
          for (const c of this.world.obs) {
            if (!c.small || c.topMax > b.pos.y + 0.05) continue;
            const n = c.near(p.x, p.z),
              cx = c.kind === 'log' ? n.qx : c.cx,
              cz = c.kind === 'log' ? n.qz : c.cz,
              e = Math.hypot(cx - p.x, cz - p.z);
            if (e < K.magnetR + c.R * 0.3 && (!best || e < best.e)) best = { e, x: cx - p.x, z: cz - p.z };
          }
          if (best && this.pred.t > K.magnetMinT)
            this.pred.magnet = { x: best.x / Math.max(0.25, this.pred.t), z: best.z / Math.max(0.25, this.pred.t) };
        }
        return;
      }
    }
  }
}
