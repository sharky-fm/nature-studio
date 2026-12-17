// The smallest world a man with a staff can play in: flat ground (or your own heights) and a few boxes, walls and logs to vault.
// Runs in node; no DOM, no meshes.
//
//   const host = new StaffHost({ boxes: [{ x: 0, z: 8, w: 4, d: 0.4, h: 1.2 }], onEvent: (e) => {} });
//   host.put(0, 0, yaw);                        his feet, and the way he looks
//   host.tick({ x, z, run, jump, action, trick });   exactly 60 times a second; x, z: the stick in the world (0..1)
//   host.body                                   what the figure reads: pos (his feet), vel, yaw, state, bo (the staff)
//
// This file is also the list of what the rules of the staff (js/move/staff.js) ask of whoever runs them: a body, a world that answers
// support / inside / probeObs, move() and emit(), gravity. The rules only do what the staff does; walking, running and falling are
// done here, plainly (in Nature Studio they are js/move/rules.js). To put the staff into your own game, keep the names.
// The Move Library plays the staff's moves in it too (js/anim/staff-library.js); parts/staff/host.js hands it on.
import { Vector3 } from 'three';
import { staffRules } from './staff.js';

export const TICK = 1 / 60; // s: call tick() this often, whatever the screen does
const STEP = TICK / 2, // s: the rules take two steps in one tick
  G = 9.81, // m/s²
  WALK = 2.2, // m/s
  RUN = 5.6, // m/s
  JUMP = 3.4; // m/s up, an ordinary jump

// a box: x, z its middle, w across x, d across z, h high (m), standing on the ground at y0 (0 when left out)
export class StaffHost {
  constructor({ boxes = [], groundY = () => 0, onEvent = () => {} } = {}) {
    this.gf = 1; // times the Earth's gravity
    this.onEvent = onEvent;
    this.time = 0;
    this.moves = []; // the names of the moves done, in order
    this.boxes = boxes.map((b) => ({ y0: 0, ...b }));
    this.body = {
      pos: new Vector3(),
      vel: new Vector3(),
      yaw: 0,
      state: 'ground',
      surf: null,
      ph: 0,
      airT: 0,
      peakY: 0,
      bo: null,
    };
    const inBox = (B, x, z, r = 0) => Math.abs(x - B.x) <= B.w / 2 + r && Math.abs(z - B.z) <= B.d / 2 + r;
    this.world = {
      terrainY: groundY,
      // the highest thing under (x, z) that is not above maxY
      support: (x, z, maxY, obsMax = maxY, best = {}) => {
        best.y = groundY(x, z);
        best.surf = null;
        for (const B of this.boxes)
          if (inBox(B, x, z) && B.y0 + B.h <= obsMax && B.y0 + B.h > best.y) {
            best.y = B.y0 + B.h;
            best.surf = { kind: 'obs', c: B };
          }
        return best;
      },
      // is this point in something
      inside: (x, y, z) => this.boxes.some((B) => inBox(B, x, z) && y > B.y0 && y < B.y0 + B.h),
      // the first thing within reach ahead of pos along dir → { c, k (m away), up (its top over pos), lo (its foot over pos) }, or null
      probeObs: (pos, dir, reach, skip) => {
        for (let k = 0.1; k <= reach + 1e-6; k += 0.1)
          for (const B of this.boxes)
            if (B !== skip && inBox(B, pos.x + dir.x * k, pos.z + dir.z * k, 0.12) && B.y0 + B.h > pos.y + 0.05)
              return { c: B, k, up: B.y0 + B.h - pos.y, lo: B.y0 - pos.y };
        return null;
      },
    };
  }
  // the rules tell what happened: 'staff' (plant, lift, and each move by name), 'move' (with its name), 'jump', 'land'
  emit(type, data) {
    this.onEvent({ type, t: this.time, pos: this.body.pos.clone(), ...data });
  }
  move(m) {
    this.moves.push(m);
    this.emit('move', { m });
  }
  put(x, z, yaw = 0) {
    const b = this.body;
    b.pos.set(x, this.world.support(x, z, 99).y, z);
    b.vel.set(0, 0, 0);
    b.yaw = yaw;
    b.state = 'ground';
    b.bo = null;
  }
  tick({ x = 0, z = 0, run = false, jump = false, action = false, trick = 0 } = {}) {
    const w = { v: { x, z }, mag: Math.hypot(x, z), run, jump, action, trick, crouch: false };
    this.step(w);
    this.step({ ...w, jump: false, action: false, trick: 0 });
  }
  step(w) {
    const b = this.body,
      dt = STEP;
    this.time += dt;
    if (staffRules.step(this, dt, w)) return; // the staff moved him
    if (b.state === 'ground') {
      // on foot: toward the speed the stick asks for, turned the way he goes
      const top = (w.run ? RUN : WALK) * Math.min(1, w.mag),
        k = 1 - Math.exp(-8 * dt);
      b.vel.x += ((w.mag > 0.05 ? (w.v.x / w.mag) * top : 0) - b.vel.x) * k;
      b.vel.z += ((w.mag > 0.05 ? (w.v.z / w.mag) * top : 0) - b.vel.z) * k;
      const sp = Math.hypot(b.vel.x, b.vel.z);
      if (sp > 0.2 && w.mag > 0.05) {
        const d = Math.atan2(b.vel.x, b.vel.z) - b.yaw,
          a = Math.atan2(Math.sin(d), Math.cos(d)); // he turns the way he is pushed, at a body's speed; carried backwards he keeps his face
        b.yaw += Math.sign(a) * Math.min(Math.abs(a), 9 * dt);
      }
      b.ph += (sp * dt * 2 * Math.PI) / 1.6;
      const nx = b.pos.x + b.vel.x * dt,
        nz = b.pos.z + b.vel.z * dt;
      if (this.world.inside(nx, b.pos.y + 0.5, nz))
        b.vel.set(0, 0, 0); // a wall: he stops
      else b.pos.set(nx, this.world.support(nx, nz, b.pos.y + 0.4).y, nz);
      if (w.jump) {
        b.vel.y = JUMP;
        b.state = 'air';
        b.airT = 0;
        this.emit('jump', {});
      }
      return;
    }
    if (b.state === 'air') {
      b.vel.y -= G * this.gf * dt;
      b.pos.addScaledVector(b.vel, dt);
      b.airT += dt;
      const ground = this.world.support(b.pos.x, b.pos.z, b.pos.y + 0.3).y;
      if (b.pos.y <= ground && b.vel.y <= 0) {
        b.pos.y = ground;
        b.vel.set(b.vel.x * 0.5, 0, b.vel.z * 0.5);
        b.state = 'ground';
        if (b.trick?.kind === 'air' && !b.trick.move) b.trick = null;
        this.emit('land', { how: 'feet' });
      }
    }
  }
}
