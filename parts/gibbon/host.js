// The smallest world a gibbon can live in: flat ground (or your own heights) and a list of branches. No DOM, no meshes; runs in node.
//
//   const host = new GibbonHost({ branches, groundY: (x, z) => 0, onEvent: (e) => {} });
//   host.put(0, 0, 0, yaw);            his feet, and the way he looks
//   host.hang(branchIndex, metres);    or: hanging still from a branch, that far from its root
//   host.tick({ x, z, swing, jump, down });   exactly 60 times a second
//   host.body                          what the figure reads: pos (his feet), vel, yaw, state, gib
//
// This file is also the list of what the rules (js/move/gibbon.js) ask of whoever runs them. To put him into your own game,
// keep the same names and answer them from your own world.
import { Vector3 } from 'three';
import { Gibbon } from '../../js/move/gibbon.js';
import { Limbs } from '../../js/move/limbs.js';

export const TICK = 1 / 60; // s: call tick() this often, whatever the screen does
const STEP = TICK / 2; // s: the rules take two steps in one tick

// A branch is { id, tree, kind, pts }. pts = [x, y, z, radius, x, y, z, radius, ...] in metres, from its root to its tip.
// kind: 'limb' (held, and walked on when thick), 'trunk' (climbed) or 'vine' (hangs down, climbed and swung on).
export function straightBranch(id, from, to, radius = 0.03, kind = 'limb', points = 12) {
  const pts = [];
  for (let i = 0; i < points; i++) {
    const u = i / (points - 1);
    pts.push(from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u, from[2] + (to[2] - from[2]) * u, radius);
  }
  return { id, tree: 0, kind, pts };
}

export class GibbonHost {
  constructor({ branches, groundY = () => 0, gravity = 1, onEvent = () => {} }) {
    this.gf = gravity; // times the Earth's
    this.onEvent = onEvent;
    this.time = 0;
    this.body = {
      pos: new Vector3(),
      vel: new Vector3(),
      yaw: 0,
      state: 'ground',
      surf: null,
      ph: 0,
      peakY: 0,
      airT: 0,
      gib: null,
    };
    this.world = {
      limbs: new Limbs(branches), // every branch that can be held
      roots: null, // optional: roots he walks round
      terrainY: groundY,
      // the highest thing under (x, z) that is not above maxY. Put floors, rocks and logs in here.
      support: (x, z, maxY, obsMax, best = {}) => {
        best.y = groundY(x, z);
        best.surf = null;
        return best;
      },
      keepOnTile: () => {}, // (pos, vel): hold him inside the edge of your world
      pushOutTrunks: () => {}, // (pos): walk round trunks
      collideObs: () => {}, // (pos, vel, height): walk round everything else
    };
    this.rules = new Gibbon(this);
  }

  // the rules tell what happened: 'gibbon' (catch, release, miss, leap, land, call), 'jump', 'land', 'footstep'
  emit(type, data) {
    this.onEvent({ type, t: this.time, ...data });
  }

  put(x, y, z, yaw = 0) {
    this.body.pos.set(x, y, z);
    this.body.vel.set(0, 0, 0);
    this.body.yaw = yaw;
    this.body.gib = this.rules.pub;
    this.rules.reset();
  }

  hang(index, metres, yaw = 0) {
    const branch = this.world.limbs.list[index],
      at = this.world.limbs.at(branch, metres);
    this.put(at.x, at.y - 1.4, at.z, yaw);
    this.rules.mode = 'fly';
    this.rules.take({ limb: branch, s: metres, ...at });
  }

  // x, z: where the stick points in the world, length 0..1 (how far it is pushed = how fast he goes).
  // swing: the button that is held to travel through the branches. jump, down: true only in the tick they are pressed.
  tick({ x = 0, z = 0, swing = false, jump = false, down = false } = {}) {
    const wish = {
      v: { x, z },
      mag: Math.hypot(x, z),
      analog: true,
      run: true,
      web: swing,
      jump,
      crouchTap: down,
      crouch: false,
      action: false,
    };
    this.rules.step(this, STEP, wish);
    this.time += STEP;
    this.rules.step(this, STEP, { ...wish, jump: false, crouchTap: false });
    this.time += STEP;
  }
}
