// The follow camera while he is a gibbon: 3.5 to 5 m behind and a little above his holds, looking along the way he travels. His hips
// swing to and fro and turn under every hold; the view does not. It goes with the middle of his way: while he travels with his speed as it
// is over a second or so, while he hangs or swings on the spot with the hold itself (body.gib.home). Trunks of the grove count like any
// trunk: it steps round them; a thick limb right before the lens moves it closer. Everything else is js/move/follow.js.
//   rig.chase = new GibbonView(rig)      while he is a gibbon (js/move/gibbon-mode.js), and the Follow that was there afterwards
import { Follow } from './follow.js';
import { Roots } from './gibbon-roots.js';
import { follow } from '../anim/blend.js';
import { clamp } from './common.js';

const soft = (x) => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  },
  angle = (a) => Math.atan2(Math.sin(a), Math.cos(a)),
  WAIT = 1.2,
  BACK = 1.4,
  HIP = 0.43;
const P = { x: 0, y: 0, z: 0 },
  O = {},
  IN = { x: 0, y: 0, z: 0, r: 0, least: 0, trunk: false, hit: false };
function inside(l, o) {
  if ((!IN.trunk || (l.kind === 'trunk' && o.r > 0.1)) && o.r > IN.least && o.d < o.r + IN.r) IN.hit = true;
}

export class GibbonView extends Follow {
  constructor(rig) {
    super(rig);
    this.pool = [];
    this.over = 0;
    this.roots = null;
    this.last = { x: 0, y: 1e6, z: 0 };
  }
  // the first picture: what stands between him and the lens counts at once, not after a moment
  reset(yaw) {
    this.first = true;
    super.reset(yaw);
    this.hid = 1.1;
    this.place(1 / 60, true);
    this.first = false;
    this.write();
  }
  // the buttresses of the giants (js/world/grove-plan.js roots), which are drawn but are no limbs
  set plan(p) {
    this.roots = new Roots(p);
  }
  fovBase() {
    return this.portrait ? 72 : 58;
  }
  pace() {
    return Math.hypot(this.vx?.x || 0, this.vz?.x || 0);
  } // how fast he gets on, not how fast he swings
  view(b) {
    const t = soft((this.pace() - 1.5) / 4.5),
      air = b.state !== 'ground';
    return [(air ? 3.9 + 0.9 * t : 3.6) * (this.portrait ? 1.25 : 1), air ? 0.98 : 0.8, air ? 0.2 - 0.04 * t : 0.2];
  }
  point(b) {
    const g = b.gib;
    if (!g) return b.pos;
    const k = b.state === 'limb' ? soft((this.pace() - 0.8) / 1.6) : 1,
      x = b.pos.x,
      z = b.pos.z;
    P.x = g.home.x + (x - g.home.x) * k;
    P.z = g.home.z + (z - g.home.z) * k;
    P.y = b.state === 'limb' || g.next ? g.home.y - HIP : b.pos.y;
    return P;
  }
  step(dt) {
    const { m } = this,
      { camera, controls } = m.api,
      b = m.body,
      g = b.gib;
    if (!this.on) this.reset(b.yaw);
    if (!g) return super.step(dt);
    this.byHand(camera, controls);
    follow(this.vx, b.vel.x, 2.6, dt);
    follow(this.vz, b.vel.z, 2.6, dt);
    const p = this.point(b),
      sp = this.pace(),
      w = m.intent || m.pad.wish(),
      [d0, h0, el0] = this.view(b),
      rest = m.time - this.rig.lastOrbit,
      fall = b.state === 'air' && !g.next;
    this.auto = this.rig.autoCam ? soft((rest - WAIT) / BACK) : 0;
    if (Math.hypot(p.x - this.px.x, p.z - this.pz.x) > 6 || Math.abs(p.y - this.py.x) > 9)
      return this.reset(this.az - Math.PI);
    for (const e of m.rules.events?.list || []) if (e.type === 'land') this.dip.v -= Math.min(1.2, 0.15 * e.vy);
    const w0 = 4 + 4 * soft(sp / 4);
    follow(this.px, p.x, w0, dt, this.vx.x);
    follow(this.pz, p.z, w0, dt, this.vz.x);
    if (fall) follow(this.py, p.y, 8, dt, Math.max(-9, b.vel.y * 0.85));
    else follow(this.py, p.y, 3.4, dt);
    follow(this.h, h0, 3, dt);
    const a = Math.min(1.7, sp * 0.3) / Math.max(0.1, sp);
    follow(this.lead[0], this.vx.x * a, 2.6, dt);
    follow(this.lead[1], this.vz.x * a, 2.6, dt);
    follow(this.up, fall ? -0.5 : 0, 3, dt); // the next holds early
    const dip = this.dip;
    dip.v += (-225 * dip.x - 16.5 * dip.v) * dt;
    dip.x += dip.v * dt;
    // round behind him: by the way he gets on, else by where he looks
    let rate = 0;
    if (w.mag > 0.2 || sp > 1.2) {
      const to = sp > 1.2 ? Math.atan2(this.vx.x, this.vz.x) : g.way,
        off = angle(to + Math.PI - this.az),
        turned = Math.abs(off),
        k =
          (w.y > 0.1 || w.mag < 0.2 ? (this.portrait ? 2.2 : 1.6) : w.y < -0.3 ? 0.1 : 0.6) *
          soft(0.25 + sp / 3) *
          (1 - soft((turned - 2.3) / 0.6));
      rate = clamp(off * k, -1.8, 1.8) * this.auto * (1 - 0.8 * clamp(this.hush.x, 0, 1));
    }
    follow(this.turn, rate, 5, dt);
    this.az = angle(this.az + this.turn.x * dt);
    if (w.mag > 0.2 || sp > 1) this.el += (el0 + (fall ? 0.2 : 0) - this.el) * this.auto * 1.1 * dt;
    follow(this.want, d0 * this.zoom, 2.2, dt);
    follow(this.side, this.portrait ? 0 : 0.2, 3, dt);
    follow(this.fov, this.fovBase() + 8 * soft((sp - 2.5) / 4), 2.4, dt);
    // the lens in a limb that runs along with it: over it
    IN.hit = false;
    IN.trunk = false;
    IN.least = 0.012;
    IN.r = 0.13;
    const C = this.C,
      L = this.m.world.limbs;
    L?.near(this.last.x, this.last.y, this.last.z, 0.75, inside);
    this.over = IN.hit ? Math.min(0.4, this.over + 2 * dt) : Math.max(0, this.over - 0.3 * dt);
    const el = this.el;
    this.el += this.over;
    this.place(dt, false);
    this.el = el;
    this.last.x = C.x;
    this.last.y = C.y;
    this.last.z = C.z;
    this.write();
  }
  // the grove's trunks, as the trunks js/move/follow.js knows: a post through the place level with the point looked at
  near(T) {
    super.near(T);
    const L = this.m.world.limbs;
    if (!L) return;
    let n = 0;
    const reach = this.want.x + 2.5;
    for (const l of L.list) {
      if (l.kind !== 'trunk') continue;
      const q = l.pts,
        e = q.length - 4;
      if (
        T.y < q[1] - 2 ||
        T.y > q[e + 1] + 2 ||
        Math.min(Math.hypot(q[0] - T.x, q[2] - T.z), Math.hypot(q[e] - T.x, q[e + 2] - T.z)) > reach + 6
      )
        continue;
      L.closest(l, T.x, T.y + 0.5, T.z, O);
      if (O.d > reach || O.r < 0.07) continue;
      const t = (this.pool[n] ||= { A: {} });
      n++;
      t.x = O.x;
      t.z = O.z;
      t.base = O.y - 40;
      t.top = 80;
      t.A.dbh = 2 * O.r;
      t.A.trunkTop = 1e9;
      t.A.H = 1e9;
      this.trunks.push(t);
    }
  }
  // a trunk stops the lens, but no faster than 8 m/s: a blink inside of one, where nothing of it is drawn, is better than a leap of a metre; a limb only draws it in gently, from a moment before: a branch that flits by is better than a jump
  free(T, az, most, dx, dz) {
    this.ahead = dx !== undefined;
    const f = super.free(T, az, most, dx || 0, dz || 0);
    this.ahead = false;
    return dx !== undefined || this.first ? f : Math.max(f, this.dist.x - 0.13);
  }
  solid(p, r, floors = false) {
    if (super.solid(p, r, floors) || this.roots?.at(p.x, p.y, p.z, r)) return true;
    const L = this.m.world.limbs,
      lens = r > 0.1;
    if (!L) return false;
    IN.hit = false;
    IN.trunk = lens && !this.ahead;
    IN.least = lens ? 0.015 : 0.09;
    IN.r = lens ? (IN.trunk ? 0.1 : 0.14) : 0.02;
    L.near(p.x, p.y, p.z, 0.75, inside);
    return IN.hit;
  }
}
