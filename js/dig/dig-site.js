// A dig site: a square of dirt (js/dig/dirt.js) over a place's ground, with a bulldozer and a backhoe (js/dig/machines.js) on it.
// What a game needs from it: the ground with the dirt in it, the two machines, one step a tick, and keeping it.
//
//   const S = new DigSite({ x, z, size: 36, ground: (x, z) => y });   // x, z: its middle; ground: the place's own (m)
//   S.groundAt(x, z)            the ground there with the dirt (outside the square: the place's own). Give it to whoever walks.
//   S.step(dt, { dozer: I, backhoe: I })   the hands of each (js/dig/machines.js), then the dirt slides a little
//   S.dozer, S.backhoe, S.field;   S.reset() flat dirt, the machines back at their spots;   S.save() / S.load(s)
//
// Metres, seconds, radians, Y up. Pure rules, imports only the dirt and the machines. It does not: know a page, a mesh or a key.
import { DirtField } from './dirt.js';
import { Backhoe, Dozer } from './machines.js';

export const SITE = {
  size: 36, // m, the side of the square of dirt
  cell: 0.4, // m between its points
  slide: 3, // sweeps of the sliding dirt in a tick, at most
  // where the machines wait (from the middle, in the square's own turn: x across, z along), and which way they face
  spots: { dozer: [-5, -3, 0], backhoe: [5, -3, 0] },
};

export class DigSite {
  constructor({ x = 0, z = 0, size = SITE.size, cell = SITE.cell, ground = () => 0, yaw = 0 } = {}) {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.base = ground;
    this.field = new DirtField({ x0: x - size / 2, z0: z - size / 2, size, cell, ground });
    const F = this.field;
    this.bounds = { x0: F.x0 + 0.6, z0: F.z0 + 0.6, x1: F.x0 + F.size - 0.6, z1: F.z0 + F.size - 0.6 };
    this.groundAt = (gx, gz) => {
      const h = F.height(gx, gz);
      return h === null ? ground(gx, gz) : h;
    };
    this.dozer = new Dozer(this.spot('dozer'));
    this.backhoe = new Backhoe(this.spot('backhoe'));
    this.machines = [this.dozer, this.backhoe];
    this.W = { ground: this.groundAt, field: F, bounds: this.bounds, others: this.machines };
    for (const m of this.machines) m.place(this.W);
  }
  spot(kind) {
    const [a, b, turn] = SITE.spots[kind],
      s = Math.sin(this.yaw),
      c = Math.cos(this.yaw);
    return { x: this.x + c * a + s * b, z: this.z - s * a + c * b, yaw: this.yaw + turn };
  }
  step(dt, hands = {}) {
    this.dozer.step(dt, hands.dozer || {}, this.W);
    this.backhoe.step(dt, hands.backhoe || {}, this.W);
    this.field.settle(SITE.slide);
  }
  // the dirt flat again and the machines home
  reset() {
    this.field.reset();
    this.dozer = new Dozer(this.spot('dozer'));
    this.backhoe = new Backhoe(this.spot('backhoe'));
    this.machines.length = 0;
    this.machines.push(this.dozer, this.backhoe);
    for (const m of this.machines) m.place(this.W);
  }
  // the dirt and where the machines stand, as a string to keep
  save() {
    const where = this.machines.map((m) => [m.x, m.z, m.yaw].map((v) => +v.toFixed(2)).join(' ')).join(' ');
    return `${where}|${this.field.save()}`;
  }
  load(s) {
    const [where, dirt] = String(s || '').split('|');
    if (!dirt || !this.field.load(dirt)) return false;
    const v = where.split(' ').map(Number);
    if (v.length === 6 && v.every(Number.isFinite)) {
      const inside = (x, z) => x > this.bounds.x0 && x < this.bounds.x1 && z > this.bounds.z0 && z < this.bounds.z1;
      this.machines.forEach((m, i) => {
        if (!inside(v[i * 3], v[i * 3 + 1])) return;
        m.x = v[i * 3];
        m.z = v[i * 3 + 1];
        m.yaw = v[i * 3 + 2];
      });
    }
    for (let i = 0; i < 400 && this.field.settle(4); i++);
    for (const m of this.machines) m.place(this.W);
    return true;
  }
}
