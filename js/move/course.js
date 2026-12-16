// The parkour course: start, checkpoints, finish, the clock, and the best runs (design.course.best).
import * as THREE from 'three';
import { coursePoints, GATE_R } from '../parkour.js';
import { hsp, r2 } from './common.js';

export class Course {
  constructor(m) {
    this.m = m;
    this.run = null;
    this.lastResult = null;
  } // m = the Mover; run = { t, started, next, gates, splits, done, best }

  coursePts() {
    const d = this.m.api.design(),
      site = this.m.api.site();
    return site?.groundAtWorld ? coursePoints(d.course, (x, z) => site.groundAtWorld(x, z)) : null;
  }
  startCourse() {
    const m = this.m;
    if (m.dirtyFlag) m.rebuildWorld();
    const cp = this.coursePts();
    if (!cp) {
      m.say('No course yet: place a 🟢 start and a 🏁 finish in Design, or tap 🎲 Make me a course', 3000);
      return false;
    }
    m.stopRecord(true);
    m.stopReplay();
    m.dropAt(cp.start.p.clone().add(new THREE.Vector3(0, 0.3, 0)));
    const b = m.body;
    b.yaw = cp.start.yaw;
    m.look.yaw = cp.start.yaw;
    m.applyCam(true);
    m.flow.reset();
    m.log = [];
    const best = (m.api.design().course.best || [])[0] || null;
    this.run = { t: 0, started: false, next: 0, gates: cp.gates, splits: [], done: false, best };
    if (best) m.recorder.showGhost(best, { race: true });
    m.api.highlightGate?.(0);
    m.say(`🏁 Ready: the clock starts when you move${best ? ` · 👻 best ${best.time.toFixed(1)} s` : ''}`, 2600);
    m.api.onPanel();
    return true;
  }
  step(dt) {
    // after every step of the rules
    const R = this.run,
      m = this.m,
      b = m.body;
    if (!R || R.done) return;
    if (!R.started) {
      if (hsp(b.vel) > 0.3 || (b.state !== 'ground' && b.state !== 'break' && b.skate?.how !== 'roll')) {
        R.started = true;
        m.startRecord(true, true);
      } else return;
    }
    R.t += dt;
    const g = R.gates[R.next];
    if (g && Math.hypot(b.pos.x - g.p.x, b.pos.z - g.p.z) < GATE_R && Math.abs(b.pos.y - g.p.y) < 5) {
      R.splits.push(r2(R.t));
      R.next++;
      if (g.kind === 'finish') return this.finish();
      m.api.highlightGate?.(R.next);
      const bs = R.best?.splits?.[R.next - 1],
        diff = bs != null ? R.t - bs : null;
      m.say(
        `Checkpoint ${R.next}/${R.gates.length - 1} · ${R.t.toFixed(1)} s${diff != null ? ` (${diff <= 0 ? '−' : '+'}${Math.abs(diff).toFixed(1)} vs best)` : ''}`,
        1800,
      );
    }
    if (R.t > 900) {
      this.run = null;
      m.stopRecord(true);
      m.say('Course run stopped (15 min)', 2000);
    }
  }
  finish() {
    const R = this.run,
      m = this.m,
      flow = m.flow;
    R.done = true;
    const run = m.stopRecord(true, true),
      d = m.api.design(),
      c = d.course;
    let rank = -1;
    if (run) {
      run.time = r2(R.t);
      run.splits = R.splits.slice();
      run.flow = flow.toJSON();
      run.name = `${run.time.toFixed(1)} s · flow ${run.flow.score}`;
      c.best = [...(c.best || []), run].sort((a, b2) => a.time - b2.time).slice(0, 3);
      rank = c.best.indexOf(run);
      m.api.commit();
    }
    this.lastResult = { time: r2(R.t), flow: flow.toJSON(), rank, prevBest: R.best?.time ?? null };
    m.api.highlightGate?.(-1);
    m.say(
      `🏁 ${R.t.toFixed(1)} s · flow ${flow.score}${rank === 0 ? ' · 🏆 new best!' : rank > 0 ? ` · #${rank + 1} of your best` : ''}${R.best && rank !== 0 ? ` (best ${R.best.time.toFixed(1)} s)` : ''} · ↺ to go again`,
      5000,
    );
    m.api.toast?.(
      `🏁 Finished in <b>${R.t.toFixed(1)} s</b> · flow ${flow.score} (best chain ×${flow.maxChain})${rank === 0 ? ' · 🏆 new best, saved as the ghost' : ''}`,
    );
    m.api.onPanel();
    return run;
  }
}
