// Where he looks: to where he will be in about a second, to the edge he is about to use, to the place where he will come down,
// and, standing, around. The chest turns a little with it and first, the head does the rest; both are smooth springs.
import { follow } from '../blend.js';
import { qmul, qrot, qrotInv, qaxis, clamp, smooth, wrap, lerp } from '../quat.js';

const Q = new Float64Array(4),
  R = new Float64Array(4),
  V = new Float64Array(3),
  SUP = { y: 0, surf: null },
  EYE = 1.62;

export class Gaze {
  constructor(L) {
    this.L = L;
    const { rig } = L.P;
    this.ahead = new Float64Array(3);
    const G = { q: new Float64Array(rig.n * 4), p: new Float64Array(rig.n * 3) };
    rig.fk({ r: rig.restR, p: rig.restT.subarray(3, 6) }, G);
    qrotInv(this.ahead, 0, G.q, rig.b.head * 4, [0, 0, 1], 0); // "forward" in the axes of the head
    this.reset();
  }
  reset() {
    Object.assign(this, {
      yaw: { x: 0, v: 0 },
      pitch: { x: 0, v: 0 },
      chest: { x: 0, v: 0 },
      on: { x: 0, v: 0 },
      fresh: true,
      seen: null,
      glance: null,
      next: 2.2,
      spot: 0,
      to: 1,
      edge: null,
      look: [0, 0, 1, 9],
    });
  }

  // → this.look = [yaw + to his left, pitch + up (rad, seen from the body), how much (0..1), how quick (1/s)]
  aim(b, I) {
    const { L } = this,
      { P } = L,
      st = b.state,
      sp = P.sp,
      o = this.look;
    o[2] = 1;
    o[3] = 10;
    const at = (x, y, z, w = 0.85) => {
      const dx = x - b.pos.x,
        dz = z - b.pos.z,
        d = Math.sqrt(dx * dx + dz * dz);
      o[0] = d > 0.25 ? wrap(Math.atan2(dx, dz) - b.yaw) : 0;
      o[1] = Math.atan2(y - (P.out.p[1] + 0.68), Math.max(0.35, d)) * w;
    };
    const A = b.act,
      u = A ? clamp(A.t / A.T, 0, 1) : 0;
    switch (st) {
      case 'roll':
        o[2] = 0;
        o[3] = 14;
        return;
      case 'stun':
        o[0] = 0;
        o[1] = lerp(-0.5, 0, u);
        o[2] = smooth((u - 0.45) / 0.4) * 0.8;
        return;
      case 'vault':
        if (u < 0.16 && A?.hand) {
          at(A.hand.x, A.hand.y, A.hand.z, 0.5);
          o[1] = Math.max(o[1], -0.45);
          return;
        }
        if (A?.to) at(A.to.x + Math.sin(b.yaw) * 2, A.to.y, A.to.z + Math.cos(b.yaw) * 2, 0.6);
        o[0] = 0;
        o[1] = clamp(o[1], -0.5, 0);
        o[3] = 12;
        return; // the hands know where they go: his eyes are on the place behind it
      case 'mantle':
        if (A?.how === 'under') {
          o[0] = 0;
          o[1] = 0.3;
          o[3] = 6;
          return;
        }
        if (u < (A?.how === 'climbup' ? 0.36 : 0.2) && A?.to) {
          at(A.to.x, A.to.y, A.to.z);
          return;
        }
        o[0] = 0;
        o[1] = -0.2;
        o[3] = 8;
        return;
      case 'climb': {
        const v = P.climbV || 0;
        this.around(0.5, 2.5);
        o[0] = this.glance ? this.glance[0] * 0.8 : 0;
        o[1] = v > 0.05 ? 0.5 : v < -0.05 ? -0.55 : 0.15 + (this.glance ? this.glance[1] : 0);
        o[3] = 5;
        return;
      }
      case 'swing': {
        const r = I.rope;
        o[0] = 0;
        o[1] = 0;
        if (r) {
          const f = (r.shoulder[0] - r.pelvis[0]) * r.s.x + (r.shoulder[2] - r.pelvis[2]) * r.s.z;
          o[1] = clamp(Math.atan2(f, r.shoulder[1] - r.pelvis[1]) * 0.7, -0.7, 0.7) - 0.08;
        }
        o[3] = 7;
        return;
      } // level, whatever the rope does
      case 'web':
      case 'air': {
        const t = P.left ?? 0.5,
          v = b.vel;
        if (sp > 0.6 || v.y < -1)
          at(
            b.pos.x + v.x * t + Math.sin(b.yaw) * 0.6,
            P.landY ?? b.pos.y,
            b.pos.z + v.z * t + Math.cos(b.yaw) * 0.6,
            0.7,
          );
        else {
          o[0] = 0;
          o[1] = -0.1;
        }
        o[1] = clamp(o[1], -0.75, 0.2);
        return;
      }
      case 'slide':
        o[0] = 0;
        o[1] = 0.05;
        return;
      case 'balance':
      case 'line':
        if (sp < 0.15) {
          o[0] = 0;
          o[1] = -0.3;
          return;
        }
        o[0] = wrap(Math.atan2(b.vel.x, b.vel.z) - b.yaw);
        o[0] = Math.abs(o[0]) > 1.9 ? 0 : o[0];
        o[1] = -0.36;
        o[3] = 6;
        return; // the log, three steps ahead
    }
    if (sp < 0.25) {
      if (b.wish != null && this.edge && P.stuck > 0) {
        at(...this.edge, 0.8);
        o[1] = clamp(o[1], -0.5, 0.7);
        o[3] = 6;
        return;
      } // up at the edge he stands before
      if (b.wish != null) {
        o[0] = wrap(b.wish - b.yaw);
        o[1] = 0;
        o[3] = 13;
        return;
      } // he is about to go there
      this.around();
      o[0] = this.glance ? this.glance[0] : 0;
      o[1] = -0.05 + (this.glance ? this.glance[1] : 0);
      o[3] = this.glance ? 5 : 4;
      return;
    }
    this.glance = null;
    this.next = L.between(1.6, 3.2);
    // ---- on foot: the point of his path about a second ahead; the stick is ahead of the feet, and the eyes are with the stick
    const way = Math.atan2(b.vel.x, b.vel.z),
      back = Math.abs(wrap(way - b.yaw)) > 1.9;
    let to = way;
    if (b.wish != null) to += clamp(wrap(b.wish - way), -1.6, 1.6) * 0.85;
    if (back) to = b.yaw;
    const far = clamp(1.8 + sp * 0.85, 2.2, 7),
      x = Math.sin(to),
      z = Math.cos(to);
    o[0] = wrap(to - b.yaw);
    if ((this.spot -= P.dt) <= 0) {
      // the ground and the next edge on the way, a few times a second
      this.spot = 0.1;
      const y0 = P.ref;
      this.edge = null;
      this.low = y0;
      if (P.world)
        for (let k = 0.4; k <= far + 0.8; k += 0.35) {
          const y = P.world.support(b.pos.x + x * k, b.pos.z + z * k, y0 + 2.5, y0 + 2.5, SUP).y;
          if (y - this.low > 0.36) {
            let top = y,
              at = k + 0.15;
            for (let e = k + 0.3; e < k + 1; e += 0.3) {
              const h = P.world.support(b.pos.x + x * e, b.pos.z + z * e, y0 + 2.5, y0 + 2.5, SUP).y;
              if (h > top + 0.1) {
                top = h;
                at = e;
              }
            }
            this.edge = [b.pos.x + x * at, top, b.pos.z + z * at];
            break;
          }
          this.low = y;
        }
    }
    if (this.edge && !back) {
      const keep = o[0];
      at(...this.edge, 0.75);
      o[0] = keep * 0.4 + o[0] * 0.6;
      o[1] = clamp(o[1], -0.5, 0.5);
      return;
    }
    o[1] = clamp(Math.atan2((this.low ?? P.ref) - P.ref - EYE, far) * 0.4, -0.4, 0.2);
  }
  around(from = 1.6, to = 5.5) {
    // standing: now and then something in the wood
    const { L } = this;
    if ((this.next -= L.P.dt) > 0) return;
    if (this.glance) {
      this.glance = null;
      this.next = L.between(from, to);
    } else {
      this.to = (this.to || 1) * (L.rand() < 0.75 ? -1 : 1);
      this.glance = [this.to * L.between(0.3, 1.05), L.between(-0.16, 0.2)];
      this.next = L.between(0.9, 2.6);
    }
  }

  apply(b, I) {
    const { L, yaw, pitch, chest } = this,
      { P } = L,
      { S, GS, rig, dt } = P,
      hb = rig.b.head;
    this.aim(b, I);
    const [gy, gp, w, q] = this.look,
      want = clamp(gy, -1.45, 1.45);
    const c = follow(chest, clamp(want * 0.32, -0.38, 0.38) * w * (I.pins?.length || I.rope ? 0 : 1), q * 0.75, dt);
    if (Math.abs(c) > 1e-3) {
      qaxis(Q, 0, 0, 1, 0, c);
      P.bend(L.spine, Q, 0.34);
    }
    // where the head of the clip looks now, without its quick nods: what is missing to the aim is the head's to do
    for (const i of L.neck) qmul(GS.q, i * 4, GS.q, rig.parents[i] * 4, S.r, i * 4);
    qrot(V, 0, GS.q, hb * 4, this.ahead, 0);
    const y = Math.atan2(V[0], V[2]),
      p = Math.asin(clamp(V[1], -1, 1)),
      s = (this.seen ||= [y, p]),
      k = 1 - Math.exp(-(I.feet === 'gait' ? 12 : 50) * dt);
    s[0] = wrap(s[0] + wrap(y - s[0]) * k);
    s[1] += (p - s[1]) * k;
    const trust = smooth((1.35 - Math.abs(p)) / 0.5); // straight up or down there is no left and right
    // the aim itself moves like a head does; the neck then makes up for whatever the trunk is doing
    if (this.fresh) {
      yaw.x = want;
      pitch.x = gp;
      this.fresh = false;
    }
    follow(yaw, want, q, dt);
    follow(pitch, gp, q, dt);
    const on = follow(this.on, w, 12, dt),
      dy = clamp(wrap(yaw.x - s[0]), -1.1, 1.1) * on * trust,
      lim = b.state === 'vault' ? 1.2 : 0.8,
      dp = clamp(pitch.x - s[1], -lim, lim) * on; // diving at a rock the chin comes up
    qaxis(Q, 0, Math.cos(s[0] + dy), 0, -Math.sin(s[0] + dy), -dp);
    qaxis(R, 0, 0, 1, 0, dy);
    qmul(Q, 0, Q, 0, R, 0);
    P.bend(L.neck, Q, 0.5);
  }
}
