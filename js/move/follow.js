// The third-person camera: behind him and a little above, ahead of where he runs, closer and lower when he works slowly,
// farther and wider at a sprint, with a small dip when he lands. It never stands in a trunk, a rock or the ground (aside, resolve), comes
// in front of what hides him, fast, and goes back slowly; in a room it looks from a corner under the ceiling (inRoom). It never
// rolls, and whatever the person turns by hand wins: the helper waits, then comes back slowly.
//
//   const F = new Follow(rig);   F.reset(yaw);   F.step(dt);        a tick: reads controls + camera (what the person turned), writes both
//   F.sees(T, camera)            for tests: the last place of everything
// The view is three numbers, az (round him), el (up), dist, and a point it looks at. All of them are springs without overshoot,
// and all of them move in ticks: "forward" on the stick comes from az, so the screen must not matter.
import * as THREE from 'three';
import { bole } from './world.js';
import { follow, track } from '../anim/blend.js';
import { clamp, CRAWLY } from './common.js';
import { climbView, eased } from './climb-cam.js'; // on rock
import { closeUp, falling, jumped, rockRoom, rockWay } from './rock-cam.js'; // beside rock, and in a long fall

const N = {},
  SP = [],
  B = {},
  S = (x = 0) => ({ x, v: 0 }),
  angle = (a) => Math.atan2(Math.sin(a), Math.cos(a)),
  soft = (x) => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  };
// per state: distance (m), height of the point looked at over his feet (m), elevation of the camera (rad)
const VIEW = {
  ground: [4.3, 1.48, 0.2],
  air: [4.6, 1.45, 0.22],
  balance: [3.5, 1.4, 0.16],
  line: [3.6, 1.4, 0.16],
  crawl: [3.1, 0.85, 0.24],
  slide: [3.7, 0.95, 0.18],
  roll: [4, 1.1, 0.2],
  stun: [3.8, 1.1, 0.2],
  vault: [4.2, 1.4, 0.2],
  mantle: [4, 1.45, 0.16],
  climb: [3.9, 1.5, 0.02],
  swing: [6.6, 1.05, 0.1],
  web: [6.4, 1.35, 0.13],
  blade: [4.5, 1.2, 0.12], // on skates: low and calm, farther and wider with speed
  bdslide: [4.1, 0.85, 0.18], // downhill breakdance-slide: tight, low action framing
  skydive: [5.2, 0.95, 0.34], // skydive: slightly above spread-eagle body looking into the valley
  chute: [12, 4.8, 0.06], // under a parachute: far enough back to see him and the canopy over him
  zip: [7.5, 1.3, 0.08], // on a zip line (js/move/zip.js)
  break: [4.45, 0.55, 0.18], // breakdance: lower, a little farther, the whole body in the picture
  swim: [4.6, 1.3, 0.2], // in the water (js/move/swim.js): a little over him and farther than on foot
};
const SEEN = [
  [0.25, 0],
  [0.9, 0],
  [1.6, 0],
  [1.3, 0.2],
  [1.3, -0.2],
  [0.6, 0.12],
  [0.6, -0.12],
]; // of him, in a room: height, to the side
const WHOLE = [
  [1.6, 0],
  [1.35, 0.18],
  [1.35, -0.18],
  [1.05, 0],
  [0.8, 0.12],
  [0.8, -0.12],
  [0.45, 0.12],
  [0.45, -0.12],
  [0.12, 0],
]; // the same for the whole of him, outside
const THREE_OF = [
    [1.5, 0],
    [1.1, 0.1],
    [0.6, -0.1],
  ],
  AWAY = [0, 0.22, -0.22, 0.45, -0.45, 0.7, -0.7],
  THEN = [0.1, 0.3, 0.55];
const SOON = [0, 0.2, 0.4, 0.6, 0.8],
  ALONG = [0.3, 0.55, 0.8, 1];
const WAIT = 1.5,
  BACK = 1.8; // s: after a turn by hand the helper waits this long, and takes this long to have its full strength again
const CLEAR = 0.86,
  BODY = 0.26,
  THIN = 0.06,
  NEAR = 0.5; // m: over the ground (the app's own controls want 0.75), round the lens; what is thinner than THIN (radius) does not move it
const LOOK_UP = 1.15; // rad: how far above the level the view may look, at the sky (the lens lies low and looks up past him: byHand, aim)

// Young stems that bend out of his way (js/world/forest/trunks.js) do not bend out of the picture
const STEMS = new WeakMap(),
  slim = (F, T, R) =>
    !F
      ? []
      : F.near(T.x, T.z, R)
          .filter((t) => t.r >= THIN - 0.005 && t.r < 0.08)
          .map((t) => {
            let s = STEMS.get(t);
            if (!s) STEMS.set(t, (s = { f: t, x: t.x, z: t.z, base: t.y, top: t.H * 0.75, hard: t.H * 0.8 }));
            return s;
          });

export class Follow {
  constructor(rig) {
    this.rig = rig;
    this.m = rig.m;
    this.on = false;
    this.T = new THREE.Vector3();
    this.C = new THREE.Vector3();
    this.was = new THREE.Vector3();
    this.eye = new THREE.Vector3();
  }
  get portrait() {
    return (this.m.api.camera.aspect || 1.6) < 0.9;
  }
  fovBase() {
    return this.portrait ? 64 : 55;
  }
  view(b) {
    const V = VIEW[b.flew ? 'web' : b.state] || VIEW.ground,
      sp = this.speed(b),
      fastMode = b.state === 'blade' || b.state === 'bdslide' || b.state === 'skydive';
    const k = this.size || 1; // a bigger body (an animal: js/move/animal-mode.js) is seen from farther and higher
    return [
      k *
        (V[0] +
          (b.state === 'blade'
            ? 0.45 * soft((sp - 4) / 8) - 0.3 * soft(1 - sp / 1.2)
            : b.state === 'ground' || (b.state === 'air' && !b.flew)
              ? 0.75 * soft((sp - 3) / 4) - 0.35 * soft(1 - sp / 1.2)
              : 0)) *
        (this.portrait ? (fastMode ? 1.06 : 1.22) : 1),
      k * V[1] - (this.portrait ? (fastMode ? 0.14 : 0.18) : 0),
      V[2] - (fastMode ? 0.04 : 0.05) * soft((sp - 3) / 4) - (this.m.api.site?.()?.skins ? 0.13 : 0),
    ];
  } // where there are walls the view is lower, to see them
  speed(b) {
    return b.state === 'swing' ? b.swing?.sim?.live?.speed || 0 : Math.hypot(b.vel.x, b.vel.z);
  }

  reset(yaw) {
    const b = this.m.body,
      p = this.point(b),
      [d, h, el] = this.view(b);
    Object.assign(this, {
      on: true,
      zoom: 1,
      az: yaw + Math.PI,
      el,
      turn: S(),
      dist: S(d),
      want: S(d),
      h: S(h),
      px: S(p.x),
      py: S(p.y),
      pz: S(p.z),
      vx: S(),
      vz: S(),
      lead: [S(), S()],
      up: S(),
      dip: S(),
      fov: S(this.fovBase()),
      hid: 0,
      tall: S(el),
      side: S(this.portrait ? 0 : 0.26),
      lift: S(),
      dodge: S(),
      hush: S(),
      mid: 0,
      midPush: 0,
      slip: null,
      corner: null,
      sunk: S(),
      legs: 0,
      tight: d,
      about: null,
      tilt: 0, // rad: how far the view looks up past him, more than the lens can go down for it (only a hand puts it there)
      floor: -0.45, // rad: the lowest the lens can be round him here, for the ground (place)
    });
    if (this.m.api.controls.turned) Object.assign(this.m.api.controls.turned, { a: 0, e: 0, k: 1, n: 0 });
    this.auto = 1;
    if (this.m.world.real && b.state !== 'swing') {
      this.look(this.T);
      this.near(this.T);
      this.at(this.C, this.T, this.az, d);
      if (this.share(this.C, b) < 0.8) {
        const to = this.best(b, 6);
        if (to.see > 0.5) this.az = to.az;
      }
    }
    this.peeks = null;
    this.passing = false;
    this.cabin = this.m.world.real ? this.indoor(b) : null;
    this.roomed = !!this.cabin;
    if (this.cabin) {
      this.lens ||= { x: S(), y: S(), z: S() };
      this.corner = { at: null, next: 0 };
      this.C.copy(p);
      this.write();
      this.inRoom(this.cabin, b, 1 / 60, true);
    } else this.place(1 / 60, true);
    this.write();
    this.cv.set(0, 0, 0);
  }
  // the first picture of a place with high walls: from low down, up at them
  lookUp(el) {
    if (!this.on) return;
    this.el = this.tall.x = el;
    this.tall.v = this.tilt = 0;
    this.place(1 / 60, true);
    this.tall.x = Math.max(el, this.tall.x);
    this.write();
  }
  // The place to go with: his feet. On a rope he flies to and fro past posts and decks, so there the camera goes with him only
  // in part, round the middle of the swing, and looks from the side
  point(b) {
    if (b.state !== 'swing') {
      this.rope = null;
      return b.pos;
    }
    const p = this.rig.root(),
      geo = b.swing.geo;
    p.y -= 0.95;
    const R = this.rope?.geo === geo ? this.rope : (this.rope = { geo, low: p.y, az: null, next: 0 }),
      k = this.portrait ? 0.62 : 0.42;
    R.low = Math.min(R.low, p.y);
    return p.set(
      geo.anchor.x + (p.x - geo.anchor.x) * k,
      R.low + (p.y - R.low) * k,
      geo.anchor.z + (p.z - geo.anchor.z) * k,
    );
  }
  // which side of the swing to look from: the one from which he is seen everywhere on his way; the nearer one when both are free
  sideOf(T, to, dt) {
    const R = this.rope;
    if (!R) return this.az;
    if ((R.next -= dt) > 0 && R.az !== null) return R.az;
    R.next = 1.5;
    const s = R.geo.s,
      along = Math.atan2(s.x, s.z),
      D = VIEW.swing[0] * this.zoom * (this.portrait ? 1.22 : 1),
      keep = [this.az, this.want.x, this.dodge.x];
    let best = -Infinity;
    for (const off of [1.35, -1.35, 0.95, -0.95, 1.9, -1.9]) {
      const az = along + off;
      this.az = az;
      this.want.x = D;
      this.dodge.x = 0;
      let free = 0;
      for (const k of [-0.6, -0.3, 0, 0.3, 0.6]) {
        const len = R.geo.ya - R.low - 0.95;
        to.set(R.geo.anchor.x + s.x * k * len, R.low + 1.2 + k * k * 0.6 * len, R.geo.anchor.z + s.z * k * len);
        free += this.blocked(to, T, D) / D;
      }
      const score =
        free - 0.12 * Math.abs(angle(az - keep[0])) + (R.az !== null && Math.abs(angle(az - R.az)) < 0.01 ? 0.3 : 0);
      if (score > best) {
        best = score;
        R.pick = az;
      }
    }
    [this.az, this.want.x, this.dodge.x] = keep;
    return (R.az = R.pick);
  }

  step(dt) {
    const { m } = this,
      { camera, controls } = m.api,
      b = m.body;
    if (!this.on) this.reset(b.yaw);
    this.byHand(camera, controls);
    this.C.copy(camera.position);
    if (b.skin) this.tilt = 0; // on rock the climbing view has its own height (js/move/climb-cam.js)
    if (climbView(this, b, dt)) return;
    const p = this.point(b),
      sp = this.speed(b),
      st = b.state,
      w = m.intent || m.pad.wish(),
      [d0, h0, el0] = this.view(b),
      swing = st === 'swing',
      rest = m.time - this.rig.lastOrbit;
    this.auto = this.rig.autoCam ? soft((rest - WAIT) / BACK) : 0;
    for (const e of m.rules.events?.list || [])
      if (e.type === 'land' && e.how !== 'net') this.dip.v -= Math.min(1.5, 0.2 * e.vy);
    // ---- the point it goes with: his speed is fed forward, so he does not run away from it, but a start and a stop are felt
    const web = !!b.flew,
      freeAir = st === 'skydive' || st === 'chute', // a fall off a cliff or a tower is followed as before (tests/rock-camera.test.mjs)
      fastDown = st === 'blade' || st === 'bdslide',
      far = Math.hypot(p.x - this.px.x, p.z - this.pz.x),
      fall = falling(this, b);
    const quick = freeAir || (fastDown && sp > 10), // on skates or sliding fast, and the skydive: it keeps up more quickly; the rest as it was
      maxFar = freeAir || (fastDown && sp > 11) ? 12 : 4,
      maxDy = freeAir || (fastDown && sp > 11) ? 26 : 12;
    if (jumped(this, b.pos) || far > maxFar || Math.abs(p.y - this.py.x) > maxDy) return this.reset(this.az - Math.PI);
    const vx = swing ? 0 : b.vel.x,
      vz = swing ? 0 : b.vel.z;
    follow(this.vx, vx, quick ? 14 : 9, dt);
    follow(this.vz, vz, quick ? 14 : 9, dt);
    if (swing !== this.hung) {
      this.hung = swing;
      this.since = 0;
    }
    this.since = (this.since ?? 9) + dt;
    const w0 = (quick ? 18 : 11) * (0.3 + 0.7 * soft(this.since / 1.1)); // onto a rope and off it the view goes over slowly
    follow(this.px, p.x, w0, dt, this.vx.x);
    follow(this.pz, p.z, w0, dt, this.vz.x);
    const air = st === 'air' && !web;
    if (fall && !freeAir) this.py.x += this.sink * fall * dt;
    if (web) follow(this.py, p.y, 8, dt, b.vel.y * 0.92);
    else if (freeAir) {
      track(this.py, p.y, 14, dt, b.vel.y); // a skydive: it does not hang behind him, however fast he falls
    } else if (fastDown) {
      // High-speed downhill skating / breakdance-sliding: follow true slope descent so the skater stays centered!
      const slopeVy = clamp((b.grade || 0) * sp, -22, 6);
      if (this.py.v < Math.min(-6, slopeVy - 4)) this.py.v = Math.min(-6, slopeVy - 4);
      if (slopeVy < -0.5) track(this.py, p.y, sp > 8 ? 13 : 10, dt, slopeVy);
      else follow(this.py, p.y, sp > 8 ? 15 : 10, dt, this.rise(b)); // steep and fast he would else sink out of the picture
    } else {
      if (!air && this.py.v < -6) this.py.v = -6;
      follow(
        this.py,
        p.y,
        air ? (b.vel.y > 0 ? 5 : 9) : st === 'mantle' || st === 'climb' ? 6 : 8,
        dt,
        air ? b.vel.y * fall : fall ? this.sink * fall : this.rise(b),
      );
    }
    follow(this.h, h0, 4, dt);
    // ---- looking ahead: along the run, and in the air toward the place where he comes down
    const L = m.pred,
      a = clamp(sp * 0.19, 0, 1.35) / Math.max(0.1, sp);
    let lx = vx * a,
      lz = vz * a;
    if (air && L?.p) {
      lx = clamp((L.p.x - b.pos.x) * 0.35, -1.6, 1.6);
      lz = clamp((L.p.z - b.pos.z) * 0.35, -1.6, 1.6);
    }
    const room = this.indoor(b);
    if (swing || st === 'climb' || room) lx = lz = 0;
    follow(this.lead[0], lx, 3.4, dt);
    follow(this.lead[1], lz, 3.4, dt);
    follow(this.up, air && L?.p ? clamp((L.p.y - b.pos.y) * 0.3, -0.7, 0.2) : 0, 4, dt);
    const dip = this.dip;
    dip.v += (-15 * 15 * dip.x - 2 * 0.55 * 15 * dip.v) * dt;
    dip.x += dip.v * dt;
    // ---- the helper: round behind him, and back to the usual height. Not when he runs toward the camera, or stands
    let rate = 0;
    const coasting =
      st === 'bdslide' || st === 'skydive' || st === 'chute' || st === 'zip' || (st === 'blade' && sp > 7);
    const moving = sp > 0.8 && (w.mag > 0.2 || coasting) && !swing;
    if (moving || st === 'climb') {
      const headingYaw = st === 'bdslide' && b.trick?.way != null ? b.trick.way : (b.way ?? b.yaw);
      const off = angle(headingYaw + Math.PI - this.az),
        turned = Math.abs(off),
        k =
          st === 'climb'
            ? 0.9
            : st === 'skydive'
              ? 2.4
              : st === 'chute'
                ? 1.5
                : (coasting ? 2.2 : w.y > 0.1 ? 2.1 : w.y < -0.3 ? 0 : 0.7) *
                  Math.min(1, sp / 3) *
                  (1 - soft((turned - 2.1) / 0.6));
      rate =
        clamp(off * k, coasting ? -2.2 : -1.9, coasting ? 2.2 : 1.9) *
        this.auto *
        (1 - 0.85 * clamp(this.hush.x, 0, 1));
    }
    if (swing) rate = clamp(angle(this.sideOf(this.T, this.eye, dt) - this.az) * 1.3, -1.2, 1.2) * this.auto;
    // in a room, or close before a wall: where the view over his shoulder is short, or beside a tree that hides him (leans), it goes round to where there is room to see him
    const look = !swing && this.auto > 0 && this.m.world.real && !room ? this.peek(b, sp, dt) : null; // he stands, or goes slowly, half behind a stem: round to where more of him is seen
    this.round = look !== null; // it goes round him for that: then it does not also step aside, the other way
    if (look === null && moving && sp > 1.6 && this.auto > 0 && this.m.world.real && !room) {
      const go = this.foresee(b, dt);
      if (go) rate = clamp(rate * 0.4 + go, -1.9, 1.9) * this.auto;
    }
    if (look !== null) rate = clamp(angle(look - this.az) * 2.6, -1.8, 1.8) * this.auto;
    if (
      !swing &&
      this.auto > 0 &&
      this.m.world.real &&
      (this.tight < Math.min(2.6, this.want.x - 0.25) || (this.leans && look === null))
    )
      rate = clamp(angle(this.roomy(dt) - this.az) * 2.4, -2, 2) * this.auto;
    else this.way = null;
    if (m.world.skins?.length && !swing) {
      const way = rockWay(this, b, moving && w.y > -0.3 ? b.yaw + Math.PI : this.az, this.want.x);
      if (this.around) rate = clamp(angle(way - this.az) * 2.6, -2.6, 2.6) * this.auto;
    }
    if (fall) this.el += (0.5 - this.el) * this.auto * fall * 2.2 * dt;
    if (st === 'break') {
      rate = 0.13 * this.auto;
      this.el += (el0 - this.el) * this.auto * 0.9 * dt;
    } // breakdance: slowly round him
    follow(this.turn, rate, rate ? (swing ? 3 : 8) : 12, dt);
    this.az = angle(this.az + this.turn.x * dt);
    if (moving || swing || st === 'climb' || freeAir) {
      const hill =
        st === 'climb' || swing
          ? 0
          : st === 'skydive'
            ? 0.12 - clamp(b.trick?.dive || 0, -1, 1) * 0.14
            : st === 'chute'
              ? 0.02
              : freeAir && b.vel.y < -6
                ? clamp(-b.vel.y * 0.022, 0, 0.36)
                : fastDown && (b.grade || 0) < 0
                  ? clamp(-(b.grade || 0) * 0.18, 0, 0.11)
                  : clamp(-(b.grade || 0) * 0.35, -0.16, 0.2);
      this.el += (el0 + hill - this.el) * this.auto * (freeAir ? 1.8 : fastDown ? 1.1 : 0.9) * dt;
      this.tilt -= this.tilt * this.auto * (freeAir ? 1.8 : 0.9) * dt; // a look at the sky goes back down as slowly, once the hand has let it be
    } // uphill looks up; downhill stays low behind the skater looking down the slope toward the horizon!
    follow(this.want, d0 * this.zoom * (1 - 0.4 * soft(this.tilt / 0.9)), 2.6, dt); // looking up, the lens comes nearer, down by his feet
    follow(this.sunk, room ? Math.min(0.42 * clamp((this.dist.x - 1.1) / 1.2, -0.2, 1), this.h.x - 0.5) : 0, 4, dt); // close to him his head counts, not his feet
    follow(this.side, this.portrait || room ? 0 : 0.26, room ? 8 : 3, dt);
    follow(
      this.fov,
      this.fovBase() +
        (room ? 17 : fastDown || freeAir ? 5.2 * soft((sp - 4.0) / 6) : 6.5 * soft((sp - 3.4) / 4)) +
        (web ? 7 * soft((b.vel.length() - 8) / 10) : 0) +
        (st === 'blade' || st === 'bdslide' ? 3.2 * soft((sp - 7) / 10) : 0) +
        (st === 'skydive' ? 5.5 * soft((b.vel.length() - 14) / 16) : 0),
      3.2,
      dt,
    );
    if (room) this.cabin = room;
    const R = this.cabin;
    if (R && this.auto >= 1) {
      const start = () => {
        if (!this.corner) {
          this.corner = { at: null, next: 0 };
          for (const k of ['x', 'y', 'z']) {
            (this.lens ||= { x: S(), y: S(), z: S() })[k].x = camera.position[k];
            this.lens[k].v = this.cv?.[k] || 0;
          }
        }
      };
      if (!!room !== this.roomed) {
        this.roomed = !!room;
        if (R.room(this.C) !== !!room) this.passing = true;
      } // he has just gone in or out
      if (this.passing) {
        start();
        if (this.byDoor(R, b, !!room, dt)) return;
        this.passing = false;
      }
      if (room) {
        start();
        return this.inRoom(room, b, dt);
      }
    }
    this.corner = null;
    this.place(dt, false);
    eased(this, dt);
    this.write();
  }
  // In a room there is no place behind his back. The lens goes to the corner, or the middle of a wall, up by the ceiling, from which he is seen,
  // stays there while that is so, and takes a wider view
  indoor(b) {
    const W = this.m.world;
    return W.real ? W.near(b.pos.x, b.pos.z).find((c) => c.room?.(b.pos)) : null;
  }
  // The spots stand round the wall, so that the way from one to the next goes round the tree in the middle and not through it
  inRoom(R, b, dt, snap = false) {
    const { T, C } = this,
      G = (this.corner ||= { at: null, next: 0 }),
      S = R.spots,
      n = S.length;
    this.look(T);
    this.near(T);
    if (G.of !== R || G.trees !== this.trunks) this.inner(R, G);
    const here = this.atSpot(S);
    if ((G.next -= dt) <= 0 || G.of !== R || snap) {
      G.next = 0.2;
      if (G.of !== R) {
        G.at = null;
        G.of = R;
      }
      let best = -Infinity,
        pick = G.at ?? here,
        up = G.y ?? 1.92;
      const keep = [this.trunks, this.obs],
        p = (this.spot ||= new THREE.Vector3()),
        q = (this.spot2 ||= new THREE.Vector3()),
        vx = b.vel.x * 0.4,
        vz = b.vel.z * 0.4;
      this.trunks = G.inTrunks;
      this.obs = G.inObs;
      G.lost = this.share(C, b) < 0.6;
      for (let i = 0; i < n; i++)
        for (const y of [1.92, 1.3]) {
          const s = S[i];
          p.set(s[0], s[2] + y, s[1]);
          if (this.solid(p, 0.14)) continue;
          const far = Math.hypot(s[0] - b.pos.x, s[1] - b.pos.z),
            way = Math.min((i - here + n) % n, (here - i + n) % n),
            now = this.share(p, b),
            soon = this.share(q.set(p.x - vx, p.y, p.z - vz), b, vx, vz),
            score =
              2.6 * now +
              2.2 * soon +
              0.5 * Math.min(far, 2) -
              (snap ? 0 : 0.14 * way) +
              (i === G.at && y === G.y ? 0.5 : 0) -
              (y < 1.5 ? 0.35 : 0);
          if (score > best) {
            best = score;
            pick = i;
            up = y;
          }
        }
      [this.trunks, this.obs] = keep;
      G.at = pick;
      G.y = up;
    }
    const to = S[this.along(S, here, G.at, G.lost ? 4 : 2)];
    this.lensTo(to[0], to[2] + G.y, to[1], snap ? 0 : dt, G.lost ? 7.5 : 5, R.door);
  }
  atSpot(S) {
    const C = this.C;
    let here = 0;
    for (let i = 1; i < S.length; i++)
      if (Math.hypot(S[i][0] - C.x, S[i][1] - C.z) < Math.hypot(S[here][0] - C.x, S[here][1] - C.z)) here = i;
    return here;
  }
  along(S, here, at, most = 2) {
    const n = S.length,
      fw = (at - here + n) % n;
    return fw === 0 ? here : fw <= n / 2 ? (here + Math.min(most, fw)) % n : (here - Math.min(most, n - fw) + n) % n;
  } // no farther than a few spots on: along the wall
  inner(R, G) {
    // what can stand between two places in the room: the tree in it, and its limbs
    const D = R.door,
      cx = D.x - (D.nx * D.deep) / 2,
      cz = D.z - (D.nz * D.deep) / 2,
      r = Math.hypot(D.half, D.deep / 2);
    G.trees = this.trunks;
    G.inTrunks = this.trunks.filter((t) => Math.hypot(t.x - cx, t.z - cz) < r + 1.5);
    G.inObs = this.obs.filter((c) => !c.lid && c.kind !== 'wall' && Math.hypot(c.cx - cx, c.cz - cz) < c.far + r);
  }
  // Through the door after him, out or in, and never through the wall beside it: the lens stays a step and a half behind him on the line of the door, and waits
  // while he stands in it. → false when it is through, or has no need to go
  byDoor(R, b, inside, dt) {
    const D = R.door,
      { T, C } = this,
      uv = (x, z) => [(x - D.x) * D.nx + (z - D.z) * D.nz, (z - D.z) * D.nx - (x - D.x) * D.nz],
      [u, v] = uv(C.x, C.z),
      [hu, hv] = uv(b.pos.x, b.pos.z),
      in_ = R.room(C);
    if (inside ? in_ && u < -0.24 : u > 0.45) return false;
    if (!inside && in_ && (hu < -0.2 || Math.hypot(hu, hv) > 4)) {
      this.reset(this.az - Math.PI);
      this.cuts = (this.cuts || 0) + 1;
      return true;
    } // he is round the corner already: a cut
    this.look(T);
    this.near(T);
    let gu;
    if (Math.abs(v) > 0.16 && (inside ? u > -0.1 : u < 0.1))
      gu = in_ ? Math.min(u, -0.55) : Math.max(u, 0.55); // first in front of the opening
    else if (inside) gu = Math.abs(hv) < 0.55 && hu > -1.15 ? Math.max(0.5, hu + 1.5) : -0.6;
    else gu = Math.abs(hv) > 0.6 || hu > 1.6 ? 0.75 : clamp(hu - 1.45, -0.95, 0.75);
    if (!inside && in_ && u < -0.75) {
      const s = R.spots[this.along(R.spots, this.atSpot(R.spots), 10, 4)];
      this.lensTo(s[0], D.y + 1.7, s[1], dt, 8, D);
      return true;
    } // round the tree to the door: spot 10 is before it
    this.lensTo(D.x + D.nx * gu, D.y + 1.62, D.z + D.nz * gu, dt, inside ? 6.5 : 8, null, Math.abs(u) < 0.3 ? D : null);
    return true;
  }
  // The lens goes to a place in space, and the numbers of the view follow from where it is
  lensTo(x, y, z, dt, w, box = null, gate = null) {
    const { T, C } = this,
      L = this.lens;
    if (!dt) {
      L.x.x = x;
      L.y.x = y;
      L.z.x = z;
      L.x.v = L.y.v = L.z.v = 0;
    } else {
      follow(L.x, x, w, dt);
      follow(L.y, y, w, dt);
      follow(L.z, z, w, dt);
    }
    this.tilt = 0; // in a room the lens is by the ceiling: no looking up past him
    C.set(L.x.x, L.y.x, L.z.x);
    this.resolve(C, 0.2);
    const D = box || gate;
    if (D) {
      const u = (C.x - D.x) * D.nx + (C.z - D.z) * D.nz,
        v = (C.z - D.z) * D.nx - (C.x - D.x) * D.nz,
        side = Math.abs(v) > 0.3,
        m = box ? D.half - 0.22 : side ? 9 : 0.24,
        U = box ? clamp(u, -D.deep + 0.22, -0.22) : !side ? u : u < 0 ? Math.min(u, -0.2) : Math.max(u, 0.2),
        V = clamp(v, -m, m),
        most = dt ? 0.03 : 9,
        du = clamp(U - u, -most, most),
        dv = clamp(V - v, -most, most);
      C.x += D.nx * du - D.nz * dv;
      C.z += D.nz * du + D.nx * dv;
    } // never in the wall; in the opening when it goes through
    const low = this.m.terrainY(C.x, C.z) + 0.6;
    if (C.y < low) C.y += Math.min(low - C.y, 0.05);
    L.x.x = C.x;
    L.y.x = C.y;
    L.z.x = C.z;
    const o = this.eye.copy(C).sub(T),
      r = Math.max(0.3, o.length());
    this.az = Math.atan2(o.x, o.z);
    this.tall.x = this.el = Math.asin(clamp(o.y / r, -1, 1));
    this.dist.x = this.want.x = r;
    for (const k of [this.tall, this.dist, this.want, this.turn, this.dodge]) k.v = 0;
    this.turn.x = this.dodge.x = this.hid = 0;
    this.lift.x = this.lift.v = 0;
    const P = this.slip;
    if (P) {
      for (const k of ['x', 'y', 'z']) P[k].x = P[k].v = 0;
      (P.at ||= new THREE.Vector3()).copy(C);
      P.vx = L.x.v;
      P.vz = L.z.v;
      P.bend = 0;
    }
    const W = (this.raw ||= { p: new THREE.Vector3(), v: new THREE.Vector3(), n: 0 });
    W.p.copy(C);
    W.v.set(L.x.v, L.y.v, L.z.v);
    W.n = 2;
    if (this.ease) for (const k of ['x', 'y', 'z']) this.ease[k].x = this.ease[k].v = 0;
    this.write(); // out of the door it goes on as it went (aside)
  }
  roomy(dt) {
    const R = (this.way ||= { az: this.az, next: 0 });
    if ((R.next -= dt) > 0) return R.az;
    R.next = 0.15;
    let best = -Infinity,
      pick = this.az;
    const keep = [this.az, this.dodge.x],
      T = this.T,
      s = Math.min(1, this.size || 1),
      far = 2.4 * s, // a small animal's view is short anyway: what is short for it is short for its size
      eye = this.eye.set(this.px.x, this.py.x + Math.max(0.5 * s, this.h.x), this.pz.x);
    this.dodge.x = 0;
    for (let k = -8; k < 8; k++) {
      const az = keep[0] + (k * Math.PI) / 8; // round from where it is (2026-12-17: it went on from the last one tried, so a picked side was always a quarter turn off, and a cat's view, always "short", turned for ever)
      this.az = az;
      const free = this.blocked(eye, T, far),
        score =
          Math.min(free, 2.2 * s) / s -
          0.22 * Math.abs((k * Math.PI) / 8) +
          (Math.abs(angle(az - R.az)) < 0.25 ? 0.25 : 0);
      if (score > best) {
        best = score;
        pick = az;
      }
    }
    [this.az, this.dodge.x] = keep;
    return (R.az = pick);
  }
  // The share of him that a lens at C sees, 0 to 1: nine points of the body, each with a free line or not
  // (ox, oz): when he and the lens have gone on by that; few: only head, chest and hips, and only stems in the way
  share(C, b, ox = 0, oz = 0, few = false) {
    const k = (CRAWLY.has(b.state) || b.state === 'roll' ? 0.35 : 1) * Math.min(1, this.size || 1), // a small animal is low: its points too
      dx = C.x - b.pos.x,
      dz = C.z - b.pos.z,
      l = Math.hypot(dx, dz) || 1,
      p = (this.probe ||= new THREE.Vector3());
    let n = 0;
    const L = few ? THREE_OF : WHOLE;
    for (const [h, side] of L) {
      const x0 = b.pos.x + ox + (dz / l) * side,
        y0 = b.pos.y + h * k,
        z0 = b.pos.z + oz - (dx / l) * side,
        ex = C.x + ox - x0,
        ey = C.y - y0,
        ez = C.z + oz - z0,
        e2 = ex * ex + ez * ez || 1e-6;
      let free = true;
      for (const t of this.trunks) {
        // where the line passes it
        const u = clamp(((t.x - x0) * ex + (t.z - z0) * ez) / e2, 0, 1),
          y = y0 + ey * u - t.base;
        if (y < -0.5 || y > (t.hard ?? t.top)) continue;
        const qx = x0 + ex * u - t.x,
          qz = z0 + ez * u - t.z;
        if (qx * qx + qz * qz > 9) continue;
        bole(t, y, B);
        const v = clamp(((B.x - x0) * ex + (B.z - z0) * ez) / e2, 0, 1),
          rx = x0 + ex * v - B.x,
          rz = z0 + ez * v - B.z;
        if (B.r >= THIN && v < 0.97 && rx * rx + rz * rz < B.r * B.r) {
          free = false;
          break;
        }
      }
      for (let d = 0.35; d < l - 0.1 && free && !few; d += 0.16) {
        const u = d / l;
        p.set(x0 + ex * u, y0 + ey * u, z0 + ez * u);
        if ((this.obs.length && this.solid(p, 0.01, false, 2)) || p.y < this.m.terrainY(p.x, p.z)) free = false;
      }
      if (free) n++;
    }
    return n / L.length;
  }
  // While he moves: will a stem stand between them in the next half second, and would it not from a little farther round? → how fast to go round (rad/s), 0 = stay
  foresee(b, dt) {
    const P = (this.ahead2 ||= { next: 0, go: 0 });
    if ((P.next -= dt) > 0) return P.go;
    P.next = 0.1;
    const p = (this.spot ||= new THREE.Vector3()),
      T = this.T,
      keep = this.dodge.x,
      vx = this.vx.x,
      vz = this.vz.x;
    let best = -Infinity,
      now = 0,
      pick = 0;
    for (const k of AWAY) {
      const az = this.az + k,
        d = this.dist.x;
      this.at(p, T, az, d);
      let see = 0;
      for (const t of THEN) see += this.share(p, b, vx * t, vz * t, true) / THEN.length;
      if (!k) now = see;
      const score = see - 0.35 * Math.abs(k) + (k && Math.sign(k) === Math.sign(P.go) ? 0.12 : 0);
      if (score > best) {
        best = score;
        pick = k;
      }
    }
    this.dodge.x = keep;
    return (P.go = now < 0.75 && pick ? Math.sign(pick) * Math.min(1.5, 1 + Math.abs(pick)) : 0);
  }
  // → the way round him to go to, or null when he is seen well enough from here
  peek(b, sp, dt) {
    const P = (this.peeks ||= { hid: 0, next: 0, to: null, now: 1, none: 0 });
    P.none = Math.max(0, P.none - dt);
    P.slow = sp <= 1.6;
    if (!P.slow) {
      P.hid = 0;
      P.to = null;
      return null;
    }
    if ((P.next -= dt) <= 0) {
      P.next = 0.1;
      P.now = this.share(this.C, b);
      P.hid = P.now < 0.88 ? P.hid + 0.1 : 0;
      if (P.now > 0.92 && P.to !== null && Math.abs(angle(P.to - this.az)) < 0.3) P.to = null;
    }
    if (P.to === null && P.hid > 0.25) {
      if (Math.abs(this.dodge.x) > 0.05) {
        const c = Math.cos(this.tall.x) * this.dist.x;
        this.az = angle(this.az + Math.atan2(this.dodge.x, c));
        this.dist.x = Math.hypot(c, this.dodge.x) / Math.cos(this.tall.x);
        this.dodge.x = this.dodge.v = 0;
        this.mid = 0;
      } // the step aside becomes part of the way round: the lens stays where it is
      const to = this.best(b);
      P.to = to.see > P.now + 0.12 ? to.az : null;
      if (to.see < 0.6) P.none = 1.4;
      P.hid = P.to === null ? -0.6 : 0;
    } // nowhere better: not again at once
    if (P.to !== null && Math.abs(angle(P.to - this.az)) < 0.03) {
      P.to = null;
      if (P.now < 0.6) P.none = 1.6;
    }
    return P.to; // none: there is no better side, so nearer to him it goes (place)
  }
  best(b, wide = 8) {
    const T = this.T,
      p = (this.spot ||= new THREE.Vector3()),
      keep = this.dodge.x,
      tall = this.tall.x,
      at = { az: this.az, see: 0 };
    let best = -Infinity;
    this.dodge.x = 0;
    this.tall.x = Math.min(tall, this.el + 0.1);
    for (let k = -wide; k <= wide; k++) {
      const az = this.az + k * 0.2;
      this.at(p, T, az, Math.max(1.6, this.dist.x));
      p.y = Math.max(p.y, this.m.terrainY(p.x, p.z) + CLEAR + 0.15);
      const see = this.solid(p, BODY) ? 0 : this.share(p, b),
        score = see - 0.11 * Math.abs(k * 0.2);
      if (score > best) {
        best = score;
        at.az = angle(az);
        at.see = see;
      }
    }
    this.dodge.x = keep;
    this.tall.x = tall;
    return at;
  }
  rise(b) {
    return b.state === 'blade' || b.state === 'ground' || b.state === 'balance' || b.state === 'line'
      ? (b.grade || 0) * Math.hypot(b.vel.x, b.vel.z) * 0.8
      : 0;
  }
  // the way round him, without the small steps aside for a trunk, but with what the person turned since the last tick
  heading() {
    const { camera, controls } = this.m.api,
      o = this.eye.copy(camera.position).sub(controls.target);
    return this.az + (o.lengthSq() > 1e-6 ? angle(Math.atan2(o.x, o.z) - this.was.x) : 0);
  }
  // what the person did to the view since the last tick: a drag, the wheel, the right stick. The app's controls say how far they
  // turned (controls.turned: what they meant, before they kept the lens out of the ground); else it is read off the camera
  byHand(camera, controls) {
    const H = controls.turned,
      o = this.C.copy(camera.position).sub(controls.target),
      r = o.length();
    let da, de, k;
    if (H?.n) {
      da = H.a;
      de = H.e;
      k = H.k;
      Object.assign(H, { a: 0, e: 0, k: 1, n: 0 });
    } else {
      if (r < 1e-3) return;
      const el = Math.asin(clamp(o.y / r, -1, 1));
      da = angle(Math.atan2(o.x, o.z) - this.was.x);
      de = el - this.was.y;
      k = r / this.was.z;
    }
    if (Math.abs(da) > 1e-4 || Math.abs(de) > 1e-4) {
      this.az = angle(this.az + da);
      if (Math.abs(de) > 1e-4) {
        // up and down: the lens goes round him, and where the ground stops it, the view looks up past him instead (tilt)
        const floor = this.floor ?? -0.45,
          q = this.tall.x - (this.tilt || 0) + de;
        if (q >= floor) {
          this.el = clamp(q, -0.45, 1.45);
          this.tall.x = q;
          this.tilt = 0;
        } else {
          this.el = this.tall.x = floor;
          this.tilt = Math.min(floor - q, Math.max(0, LOOK_UP + floor));
        }
      }
      this.turn.x = this.turn.v = 0;
      this.rig.lastOrbit = this.m.time;
      if (this.raw) this.raw.n = 0;
    }
    if (Math.abs(k - 1) > 1e-3 && this.dist.x > 2.25 && k < 4 && k > 0.2) {
      this.zoom = clamp(this.zoom * k, 0.5, 3.2);
      this.want.x = this.dist.x = clamp(this.dist.x * k, 1.2, 14);
      this.want.v = this.dist.v = 0;
    }
  }
  // where the lens looks: at him, or, looking up, along the same way tilted up by `tilt`, as far off
  aim(T, C) {
    const A = (this.aimed ||= new THREE.Vector3());
    if (!(this.tilt > 1e-4)) return A.copy(T);
    const dx = T.x - C.x,
      dy = T.y - C.y,
      dz = T.z - C.z,
      h = Math.hypot(dx, dz),
      r = Math.hypot(h, dy);
    if (h < 1e-3) return A.copy(T);
    const p = Math.min(Math.atan2(dy, h) + this.tilt, LOOK_UP + 0.1),
      c = (Math.cos(p) * r) / h;
    return A.set(C.x + dx * c, C.y + Math.sin(p) * r, C.z + dz * c);
  }

  // the point it looks at
  look(T, k = 1) {
    T.set(
      this.px.x + this.lead[0].x * k + Math.cos(this.az) * this.side.x * k,
      this.py.x + this.h.x - (1 - k) * 0.25 + this.up.x * k + this.dip.x - this.sunk.x,
      this.pz.x + this.lead[1].x * k - Math.sin(this.az) * this.side.x * k,
    );
  } // k < 1: rock has pushed the lens up to him (closeUp)
  // ---- from the numbers to two points that are free
  place(dt, snap) {
    const { T, C, eye, m } = this,
      b = m.body,
      k = closeUp(this, dt, snap);
    this.look(T, k);
    eye.set(this.px.x, this.py.x + Math.max(0.5, this.h.x), this.pz.x);
    this.near(T);
    // up when the ground behind him is high, or a rock or log he just came over: what is there now, and in the next half second
    // Skip high-cliff behind-the-lip probes when airborne high above terrain (cliff jump / skydive) so the cliff rim never hijacks elevation!
    // On fast downhill runs (blade / bdslide), only check t = 0 (current lens position) and cap elevation so the camera stays low behind the skater looking DOWN the hill instead of pitching overhead!
    const agl = b.pos.y - m.terrainY(b.pos.x, b.pos.z);
    const highAir = (b.state === 'skydive' || b.state === 'chute') && agl > 3.2;
    const downhillFast = (b.state === 'blade' || b.state === 'bdslide') && (b.grade || 0) < -0.05;
    let high = -Infinity;
    if (!highAir) {
      const ce = Math.cos(this.el),
        sa = Math.sin(this.az) * ce,
        ca = Math.cos(this.az) * ce;
      const times = downhillFast ? [0] : SOON;
      const alongs = downhillFast ? [0.65, 1] : ALONG;
      for (const t of times)
        for (const k of alongs) {
          const r = this.want.x * k,
            x = T.x + this.vx.x * t + sa * r,
            z = T.z + this.vz.x * t + ca * r,
            past = t === 0 || (x - b.pos.x) * this.vx.x + (z - b.pos.z) * this.vz.x < 0.2,
            clear = downhillFast ? (k === 1 ? 0.55 : 0.3) : k === 1 ? CLEAR + 0.2 : 0.45,
            top = this.ground(x, z, past ? (k === 1 ? 0.5 : 0.2) : -9) + clear;
          high = Math.max(
            high,
            Math.atan2(top - (T.y + clamp(this.py.v, downhillFast ? -12 : -7, downhillFast ? 3 : 2) * t), r * ce),
          );
        }
    }
    this.floor = clamp(Number.isFinite(high) ? high : -0.45, -0.45, downhillFast ? 0.46 : 1.45); // what the ground lets the lens down to (byHand: below it the view looks up)
    high = Math.max(high, this.el);
    if (downhillFast) high = Math.min(high, 0.46);
    if (snap) {
      this.tall.x = high;
      this.tall.v = 0;
    } else follow(this.tall, clamp(high, -0.45, 1.45), high > this.tall.x ? 6.5 : downhillFast ? 6.5 : 3, dt);
    const push = this.beside(T, this.dist.x, dt);
    if (snap) this.dodge.x = 0;
    else follow(this.dodge, push, push ? 7 : 3, dt);
    // in front of what stands between. A wall, a roof, boards: at once. A trunk, a rock: when it stays there (what goes by is let go by)
    const D = this.want.x,
      rock = m.world.skins?.length ? rockRoom(this, eye, T, D) : null,
      shut = this.blocked(eye, T, D, true),
      free = this.free(T, this.az, D),
      soon = this.free(T, this.az + this.turn.x * 0.3, D, this.vx.x * 0.3, this.vz.x * 0.3),
      cut = this.behind(eye, T, D);
    this.hid = cut < D - 0.2 ? Math.min(this.bank ? 1.2 : 0.6, this.hid + dt) : Math.max(0, this.hid - 1.5 * dt);
    const lens = Math.min(
      free,
      soon,
      shut < D ? Math.max(NEAR, shut - 0.22) : D,
      rock ? Math.max(0.9, Math.min(rock.now, rock.soon)) : D,
    );
    let to = lens;
    const legs = this.m.world.real
      ? this.blocked((this.knees ||= new THREE.Vector3()).copy(eye).setY(this.py.x + 0.4), T, D, true)
      : D;
    this.legs = legs < D ? Math.min(0.6, (this.legs || 0) + dt) : Math.max(0, (this.legs || 0) - dt);
    if (this.legs > 0.35) to = Math.min(to, Math.max(1.4, legs - 0.3));
    this.leans =
      this.m.world.real &&
      !this.bank &&
      !(this.peeks?.none > 0) &&
      ((cut < 1.3 && this.hid > 0.2) || (this.hid > 0.35 && this.speed(b) < 1.2));
    if (this.hid > (this.bank ? 0.9 : 0.18) && !this.leans) to = Math.min(to, Math.max(1.1, cut - 0.2));
    if ((this.crowd = Math.max(0, (this.crowd || 0) - dt)) > 0) to = Math.min(to, Math.max(1.6, D * 0.6)); // no way through for the lens out there: nearer to him, where he has just been
    const d = this.dist;
    this.tight = shut;
    if (snap) {
      d.x = to;
      d.v = 0;
    } else
      follow(d, to, to < d.x ? Math.min(lens < d.x - 0.03 ? 10 : 6, Math.sqrt(48 / Math.max(0.1, d.x - to))) : 2.2, dt); // fast, but never a jerk
    if (rock && !snap && d.x > Math.max(0.9, rock.now)) {
      d.x += (Math.max(0.9, rock.now) - d.x) * (1 - Math.exp(-18 * dt));
      d.v = Math.min(0, d.v);
    }
    this.at(C, T, this.az, d.x);
    const off = this.slip,
      rawGy = Math.max(m.terrainY(C.x, C.z), off ? m.terrainY(C.x + off.x.x, C.z + off.z.x) : -1e9),
      // If leaping off a sheer cliff, don't rocket the camera up onto the cliff rim far above the falling athlete!
      gy = highAir && rawGy > b.pos.y + 3.0 ? -1e9 : rawGy + CLEAR - C.y,
      l = this.lift;
    if (snap) {
      l.x = Math.max(0, gy + 0.15);
      l.v = 0;
    } else follow(l, Math.max(0, gy + 0.15), gy > l.x ? 16 : 8, dt);
    if (l.x < gy) l.x = gy;
    C.y += l.x; // a bank that comes up under the lens lifts it
    this.through = false;
    this.aside(C, snap ? 0 : dt);
    const asideGy = m.terrainY(C.x, C.z);
    if (!(highAir && asideGy > b.pos.y + 3.0)) C.y = Math.max(C.y, asideGy + CLEAR - 0.05); // the step aside may have gone up a bank
    if ((this.calm = Math.max(0, (this.calm || 0) - dt)) === 0 && this.through && !snap && shut < d.x - 0.1) {
      // it would go through the boards between it and him: a cut to his side of them, when there is room
      const was = d.x,
        o = (this.probe2 ||= new THREE.Vector3()),
        q = Math.max(NEAR, Math.min(lens, shut - 0.22));
      d.x = q;
      this.at(o, T, this.az, q);
      o.y = Math.max(o.y, m.terrainY(o.x, o.z) + 0.3);
      if (this.solid(o, 0.12)) d.x = was;
      else {
        d.v = 0;
        l.x = l.v = 0;
        C.copy(o);
        this.aside(C, 0);
        this.cuts = (this.cuts || 0) + 1;
        this.calm = 1.5;
      }
    }
  }
  // The lens slides round a trunk it would run into, or over a rock, and keeps to the side it has passed on: `slip` is how far it is off its place for that
  aside(C, dt) {
    const P = (this.slip ||= { x: S(), y: S(), z: S(), at: null, vx: 0, vz: 0 }),
      x0 = C.x,
      y0 = C.y,
      z0 = C.z;
    let wx = 0,
      wz = 0,
      most = 0;
    if (P.at && dt) {
      // the trunk it will meet within half a second, on the way it has now: how far to the side it has to be by then
      const e = Math.min(1, 20 * dt),
        vx0 = P.vx,
        vz0 = P.vz;
      P.vx += (clamp((x0 - P.at.x) / dt, -12, 12) - P.vx) * e;
      P.vz += (clamp((z0 - P.at.z) / dt, -12, 12) - P.vz) * e;
      const v = Math.hypot(P.vx, P.vz),
        ux = v > 0.3 ? P.vx / v : 0,
        uz = v > 0.3 ? P.vz / v : 0,
        has = P.x.x * uz - P.z.x * ux,
        L = (this.lanes ||= []);
      L.length = 0;
      P.bend = (P.bend || 0) + (clamp(((P.vx - vx0) * uz - (P.vz - vz0) * ux) / dt, -30, 30) - (P.bend || 0)) * e; // its way is an arc when the view turns
      if (v > 0.3)
        for (const t of this.trunks) {
          // each shuts a lane to its left and right: [from, to], and is it beside the lens now
          const y = y0 - t.base;
          if (y < -0.5 || y > (t.hard ?? t.top)) continue;
          bole(t, y, B);
          const dx = B.x - x0,
            dz = B.z - z0,
            on = dx * ux + dz * uz,
            R = B.r + BODY + 0.04,
            q = dx * uz - dz * ux - P.bend * 0.5 * clamp(on / Math.max(v, 0.3), 0, 0.3) ** 2;
          if (B.r < THIN || on < -R || on > v * 0.5 + R || Math.abs(q) > 2.4) continue;
          L.push([q - R, q + R, Math.abs(on) < R + 0.1]);
        }
      const free = (s) => {
          for (const l of L) if (s > l[0] && s < l[1]) return false;
          return true;
        },
        cost = (s) => {
          let c = 0.5 * Math.abs(s) + Math.abs(s - has);
          for (const l of L) if (l[2] && (has - (l[0] + l[1]) / 2) * (s - (l[0] + l[1]) / 2) < 0) c += 3;
          return c;
        };
      if (L.length && (!free(0) || Math.abs(has) > 0.03)) {
        // the nearest lane that is open for all of them, and not through the stem beside it
        let best = Infinity,
          go = has;
        for (let k = -1; k < L.length * 2; k++) {
          const s = k < 0 ? 0 : k % 2 ? L[k >> 1][1] + 0.01 : L[k >> 1][0] - 0.01;
          if (Math.abs(s) > 1.5 || !free(s)) continue;
          const c = cost(s);
          if (c < best) {
            best = c;
            go = s;
          }
        }
        if (best === Infinity) this.crowd = 0.5;
        most = Math.abs(go) > 0.001 ? 1 : 0;
        wx = uz * go;
        wz = -ux * go;
      }
      // boards whose edge it has to get round, because he is on the other side of them
      const he = this.m.body.pos.y;
      if (!most)
        for (const c of this.obs) {
          if (!c.lid || c.net || he < c.botMin === y0 < c.botMin) continue;
          for (const k of [0.4, 0.2, 0]) {
            const vy = P.at ? (y0 - P.at.y) / dt : 0,
              y = y0 + vy * k,
              m = c.near(x0 + P.x.x + P.vx * k, z0 + P.z.x + P.vz * k, N),
              need = BODY + 0.45 - m.d;
            if (need <= 0 || need > 0.9 || y > m.y1 + BODY || y < m.y0 - BODY) continue;
            wx = P.x.x + m.nx * need;
            wz = P.z.x + m.nz * need;
            most = need;
            break;
          }
        }
      const w = most ? 11 : 5;
      follow(P.x, wx, w, dt);
      follow(P.z, wz, w, dt);
      const q = (this.ahead ||= new THREE.Vector3()),
        vy = (y0 - P.at.y) / dt;
      q.set(x0 + P.x.x + P.vx * 0.2, y0 + P.y.x + vy * 0.2, z0 + P.z.x + P.vz * 0.2);
      const y = q.y;
      this.resolve(q);
      const up = q.y - y;
      follow(P.y, up ? P.y.x + up : 0, up ? 12 : 5, dt); // over a rock, under a limb
    } else P.x.x = P.y.x = P.z.x = P.x.v = P.y.v = P.z.v = 0;
    (P.at ||= new THREE.Vector3()).copy(C);
    C.x += P.x.x;
    C.y += P.y.x;
    C.z += P.z.x;
    const x1 = C.x,
      y1 = C.y,
      z1 = C.z;
    this.resolve(C);
    if (C.x !== x1 || C.y !== y1 || C.z !== z1) {
      for (const [k, d, o] of [
        ['x', C.x - x0, C.x - x1],
        ['y', C.y - y0, C.y - y1],
        ['z', C.z - z0, C.z - z1],
      ]) {
        P[k].x = clamp(d, -1.6, 1.6);
        if (o) P[k].v = 0;
      }
    } // it did touch: from there
    // Where it was thrown aside the picture is not: what its speed changed by more than a little in one tick is carried on and dies away in a tenth of a second
    const Q = (this.ease ||= { x: S(), y: S(), z: S() }),
      L = (this.raw ||= { p: new THREE.Vector3(), v: new THREE.Vector3(), n: 0 }),
      V = (this.rawV ||= new THREE.Vector3());
    if (dt && L.n > 1) {
      V.copy(C).sub(L.p).divideScalar(dt);
      const jx = V.x - L.v.x,
        jy = V.y - L.v.y,
        jz = V.z - L.v.z,
        j = Math.hypot(jx, jy, jz),
        k = j > 0.7 ? 1 - 0.7 / j : 0;
      Q.x.v -= jx * k;
      Q.y.v -= jy * k;
      Q.z.v -= jz * k;
      L.v.copy(V);
    } else if (dt) {
      if (L.n) L.v.copy(C).sub(L.p).divideScalar(dt);
    } else {
      L.n = -1;
      for (const k of ['x', 'y', 'z']) Q[k].x = Q[k].v = 0;
    }
    L.p.copy(C);
    L.n++;
    if (dt && (Q.x.v || Q.y.v || Q.z.v)) {
      for (const k of ['x', 'y', 'z']) {
        follow(Q[k], 0, 15, dt);
        if (Math.abs(Q[k].x) + Math.abs(Q[k].v) < 1e-5) Q[k].x = Q[k].v = 0;
      }
      C.x += Q.x.x;
      C.y += Q.y.x;
      C.z += Q.z.x;
      this.resolve(C, 0.12, false);
    }
  }
  resolve(C, r = BODY, walls = true) {
    // moves a point out of every trunk, rock, log and limb, r m clear of it
    for (let n = 0, hit = true; n < 3 && hit; n++) {
      hit = false;
      for (const t of this.trunks) {
        const y = C.y - t.base;
        if (y < -0.5 || y > (t.hard ?? t.top) || (C.x - t.x) ** 2 + (C.z - t.z) ** 2 > 25) continue;
        bole(t, y, B);
        if (B.r < THIN) continue;
        const dx = C.x - B.x,
          dz = C.z - B.z,
          R = B.r + r,
          d = Math.hypot(dx, dz);
        if (d >= R) continue;
        hit = true;
        const q = d > 1e-4 ? (R + 1e-3) / d : 0;
        C.x = B.x + (q ? dx * q : R);
        C.z = B.z + dz * q;
      }
      for (const c of this.obs) {
        const cross = c.lid && this.tight < this.want.x;
        if (
          c.thin ||
          (c.lid && c.net) ||
          (c.kind === 'wall' && (!walls || this.over(c, C))) ||
          C.y > c.topMax + r ||
          C.y < c.botMin - r ||
          (C.x - c.cx) ** 2 + (C.z - c.cz) ** 2 > (c.far + r) ** 2
        )
          continue;
        const m = c.near(C.x, C.z, N),
          w = c.vary ? m.r : c.R;
        if (m.d >= w + r || (c.limb && m.r < THIN) || cross) {
          if (cross && m.d < -0.2 && C.y < c.topMax + 0.03 && C.y > c.botMin) this.through = true;
          continue;
        } // cross: boards it has to get round, to be where he is (aside does it); in the middle of them there is no way round (through)
        const s = c.span(Math.max(0, m.d - r), m, SP);
        if (!s || C.y >= s[1] + r || C.y <= s[0] - r) continue;
        hit = true;
        const out = w + r + 1e-3 - m.d,
          up = s[1] + r + 1e-3 - C.y,
          down = c.limb || c.lid ? C.y - s[0] + r : 9;
        if (up <= out && up <= down) C.y += up;
        else if (down < out) C.y -= down;
        else {
          C.x += m.nx * out;
          C.z += m.nz * out;
        }
      }
    }
  }
  over(c, C) {
    const p = this.m.body.pos,
      s = (q) => (q.x - c.ax) * c.dz - (q.z - c.az) * c.dx;
    return s(p) * s(C) < 0;
  } // a wall between him and the lens: then it is the distance that gives, not the side
  at(o, T, az, r, dx = 0, dz = 0) {
    const c = Math.cos(this.tall.x) * r,
      e = (this.dodge.x * r) / this.dist.x;
    return o.set(
      T.x + dx + Math.sin(az) * c + Math.cos(az) * e,
      T.y + Math.sin(this.tall.x) * r,
      T.z + dz + Math.cos(az) * c - Math.sin(az) * e,
    );
  }
  // Trunks: one the lens is about to meet, or one that stays between him and the lens. → how far to step aside (m, + to the
  // right), so that it goes by and the view stays. It is worked out for the place without the step, so it does not flicker.
  beside(T, D, dt) {
    const c = Math.cos(this.tall.x) * D,
      sa = Math.sin(this.az),
      ca = Math.cos(this.az),
      x = T.x + sa * c,
      y = T.y + Math.sin(this.tall.x) * D,
      z = T.z + ca * c,
      now = this.dodge.x,
      lean = Math.abs(now) > 0.03 ? Math.sign(now) * 0.7 : 0;
    let most = 0,
      between = 0,
      toward = 0;
    for (const t of this.trunks) {
      const h = y - t.base;
      if (h < -0.5 || h > (t.hard ?? t.top)) continue;
      bole(t, h, B);
      const R = B.r,
        dx = B.x - x,
        dz = B.z - z;
      if (R < THIN) continue;
      const f = -(dx * sa + dz * ca),
        q = dx * ca - dz * sa,
        way = q - lean > 0 ? -1 : 1; // ahead of the lens, and to its right; the side to pass on, kept once it is chosen
      if (Math.abs(dx) + Math.abs(dz) < 12)
        for (let k = 0; k <= 0.8; k += 0.1) {
          // the lens, 0.8 s ahead on the way it goes: along with him, and round him
          const A = this.az + this.turn.x * k * (1 - 0.3 * k),
            sA = Math.sin(A),
            cA = Math.cos(A),
            X = B.x - T.x - this.vx.x * k - sA * c,
            Z = B.z - T.z - this.vz.x * k - cA * c,
            l = X * cA - Z * sA;
          if (Math.abs(X * sA + Z * cA) > R + 0.5 || Math.abs(l) > R + 0.5) continue;
          const push = way * (R + 0.5) + l;
          if (Math.abs(push) > Math.abs(most)) most = push;
          if (this.turn.x * q > 0) toward = 1;
        }
      if (f > 0 && f < c - 0.3 && Math.abs(q) < R + 0.12) {
        const push = (way * (R + 0.2) + q) / Math.max(0.35, 1 - f / c);
        if (Math.abs(push) > Math.abs(between)) between = push;
      }
    }
    follow(this.hush, toward, toward ? 14 : 3, dt); // the helper would turn the lens into it: it waits until the trunk is past
    this.mid = between ? Math.min(0.8, (this.mid || 0) + dt) : Math.max(0, (this.mid || 0) - dt);
    if (between) this.midPush = between;
    const los =
      this.mid > 0 && !this.round && !this.peeks?.slow ? (this.midPush || 0) * soft((this.mid - 0.15) / 0.4) : 0;
    return clamp(Math.abs(los) > Math.abs(most) ? los : most, -1.8, 1.8);
  }
  near(T) {
    // what can be in the way at all, once a tick
    const W = this.m.world,
      R = this.want.x + 3.5;
    if (W.real) {
      if (
        !this.about ||
        this.about.of !== W.solids() ||
        this.about.R < R ||
        Math.hypot(this.about.x - T.x, this.about.z - T.z) > 1
      ) {
        this.about = { ...W.around(T.x, T.z, R + 1.5), R: R + 1.5, of: W.solids() };
        if (this.about.obs.some((c) => c.own === 'glass'))
          this.about.obs = this.about.obs.filter((c) => c.own !== 'glass'); // one looks through it
        this.about.trunks.push(...slim(W.src.site().forest, T, R + 1.5));
      }
      this.trunks = this.about.trunks;
      this.obs = this.about.obs;
      this.floors = [];
      return;
    }
    const close = (x, z, r) => (x - T.x) ** 2 + (z - T.z) ** 2 < (R + r) ** 2;
    this.trunks = W.trunks.filter((t) => close(t.x, t.z, 1));
    this.obs = W.obs.filter((c) => close(c.cx, c.cz, c.far || 2));
    this.floors = W.surfs.filter((s) => s.kind === 'floor' && close(s.center.x, s.center.z, s.w + s.l));
  }
  ground(x, z, r) {
    // with the things that lie on it, r m wider than they are (-9: without; what is still ahead of him he may never come over)
    let y = this.m.terrainY(x, z);
    for (const c of this.obs) {
      if (
        c.lid ||
        c.thin ||
        c.limb ||
        c.kind === 'wall' ||
        c.topMax <= y ||
        c.near(x, z, N).d > (c.vary ? N.r : c.R) + r
      )
        continue;
      y = c.kind === 'log' ? Math.max(y, N.y0 + c.R - 0.25) : c.topMax - 0.25;
    }
    return y;
  }
  // is this point, r m thick, in something.  what 1: only walls, boards and roofs;  2: all but the trunks (the lens slides round those)
  solid(p, r, floors = false, what = 0) {
    if (!what)
      for (const t of this.trunks) {
        const y = p.y - t.base;
        if (y < -0.5 || y > (t.hard ?? t.top) || (p.x - t.x) ** 2 + (p.z - t.z) ** 2 > 25) continue;
        bole(t, y, B);
        const R = B.r + r;
        if (B.r >= THIN && (p.x - B.x) ** 2 + (p.z - B.z) ** 2 < R * R) return true;
      }
    for (const c of this.obs) {
      if (
        c.thin ||
        (what === 1 && c.kind !== 'wall' && (!c.lid || c.net)) ||
        p.y > c.topMax + r ||
        p.y < c.botMin - r ||
        (p.x - c.cx) ** 2 + (p.z - c.cz) ** 2 > (c.far + r) ** 2
      )
        continue;
      const n = c.near(p.x, p.z, N),
        w = c.vary ? n.r : c.R;
      if (n.d >= w + r || (c.limb && n.r < THIN)) continue;
      const s = c.span(Math.max(0, n.d - r), n, SP);
      if (s && p.y > s[0] - r && p.y < s[1] + r) return true;
    }
    if (floors)
      for (const s of this.floors)
        if (Math.abs(p.y - s.y) < r + 0.12 && this.m.world.surfY(s, p.x, p.z) != null) return true;
    return false;
  }
  // the longest distance, up to `most`, at which the lens itself is not in anything
  free(T, az, most, dx = 0, dz = 0) {
    const p = (this.probe ||= new THREE.Vector3());
    for (let r = most; r > 0.9; r -= 0.12)
      if (!this.solid(this.at(p, T, az, r, dx, dz), BODY, false, this.m.world.real ? 2 : 0)) return r;
    return 0.9;
  }
  blocked(from, T, most, only = false) {
    // how far from him the first thing between him and the lens is (bank: it is the ground itself, and the view is already on its way up)
    const p = (this.probe ||= new THREE.Vector3()),
      c = this.at((this.end ||= new THREE.Vector3()), T, this.az, most),
      n = Math.ceil(most / 0.15);
    for (let i = 2; i < n; i++) {
      p.lerpVectors(from, c, i / n);
      if (this.solid(p, 0.05, true, only ? 1 : 0)) {
        if (!only) this.bank = false;
        return (most * i) / n;
      }
      if (!only && p.y < this.m.terrainY(p.x, p.z) + 0.05) {
        this.bank = true;
        return (most * i) / n;
      }
    }
    return most;
  }
  // the same for a body, not a point: the middle and both shoulders, and two of the three have to be hidden
  behind(eye, T, D) {
    const a = this.blocked(eye, T, D),
      x = Math.cos(this.az) * 0.19,
      z = -Math.sin(this.az) * 0.19,
      bank = this.bank;
    if (!this.m.world.real) return a;
    const E = (this.arm ||= new THREE.Vector3()),
      l = this.blocked(E.set(eye.x - x, eye.y - 0.25, eye.z - z), T, D),
      r = this.blocked(E.set(eye.x + x, eye.y - 0.25, eye.z + z), T, D);
    if (a < D) this.bank = bank;
    return a + l + r - Math.min(a, l, r) - Math.max(a, l, r);
  }
  write() {
    (this.cv ||= new THREE.Vector3()).copy(this.C).sub(this.m.api.camera.position).multiplyScalar(60);
    const { camera, controls } = this.m.api,
      { T, C } = this,
      A = this.aim(T, C),
      o = this.eye.copy(C).sub(A),
      r = o.length();
    controls.target.copy(A);
    camera.position.copy(C);
    this.was.set(Math.atan2(o.x, o.z), Math.asin(clamp(o.y / r, -1, 1)), r);
    if (Math.abs(this.fov.x - camera.fov) > 0.02) {
      camera.fov = this.fov.x;
      camera.updateProjectionMatrix();
    }
    this.rig.camFov = camera.fov;
    this.rig.camAnchor.copy(T);
  }
}
