// Record a run (with its statistics), keep it in the scene JSON (design.runs, see js/scene-format.js), and replay one
// as a ghost. A frame is [t, x, y, z (data frame), bearing, state code, and on a rope the hands' x, y, z].
import { TICK } from '../clock.js';
import {
  STATES,
  SCRIPTED,
  RUN_HZ,
  RUN_MAX_S,
  RUNS_MAX,
  clamp,
  r2,
  toData,
  fromData,
  yawToBearing,
  bearingToYaw,
} from './common.js';

export class Recorder {
  constructor(m) {
    this.m = m;
    this.rec = null;
    this.replay = null;
  } // m = the Mover

  // ---------------------------------------------------------------- record
  startRecord(keepReplay = false, quiet = false) {
    const m = this.m;
    if (!m.body) {
      m.say('Drop the body first', 1800);
      return;
    }
    if (!keepReplay) this.stopReplay();
    this.rec = {
      t: 0,
      acc: 1,
      frames: [],
      used: new Set(),
      trees: new Set(),
      stats: {
        distance: 0,
        ascent: 0,
        airTime: 0,
        jumps: 0,
        climbs: 0,
        mantles: 0,
        swings: 0,
        letGos: 0,
        hardestLanding: 0,
        maxAboveGround: 0,
        maxAir: 0,
        maxSwingDeg: 0,
        maxClimb: 0,
      },
    };
    if (!quiet) {
      m.say('⏺ Recording', 1500);
      m.api.onPanel();
    }
  }
  recordTick(dt, b) {
    // once per frame, after the pose; b = the body as it is drawn (js/move/view.js)
    const R = this.rec,
      A = this.m.animator;
    R.t += dt;
    R.acc += dt;
    if (R.acc >= 1 / RUN_HZ) {
      R.acc = 0;
      const code = STATES.indexOf(b.state),
        f = [r2(R.t), ...toData(b.pos), yawToBearing(b.yaw), code < 0 ? 0 : code];
      if (b.state === 'swing') f.push(...toData(A.anchor('lHand').lerp(A.anchor('rHand'), 0.5)));
      R.frames.push(f);
    }
    if (R.t > RUN_MAX_S && !this.m.run) {
      this.m.say(`Runs stop at ${RUN_MAX_S} s`, 2000);
      this.stopRecord();
    }
  }
  stat(k, v = 1) {
    if (this.rec) this.rec.stats[k] = (this.rec.stats[k] || 0) + v;
  }
  statMax(k, v) {
    if (this.rec) this.rec.stats[k] = Math.max(this.rec.stats[k] || 0, v);
  }
  use(compId, treeId) {
    if (!this.rec) return;
    if (compId) this.rec.used.add(compId);
    if (treeId) this.rec.trees.add(treeId);
  }
  stopRecord(silent = false, course = false) {
    const R = this.rec,
      m = this.m;
    if (!R) return null;
    this.rec = null;
    if (R.frames.length < 3) {
      if (!silent) m.say('Too short to keep', 1500);
      m.api.onPanel();
      return null;
    }
    const d = m.api.design();
    d.runs = Array.isArray(d.runs) ? d.runs : [];
    let k = d.runs.length + 1;
    while (d.runs.some((r) => r.id === 'r' + k)) k++;
    const st = {};
    for (const [key, v] of Object.entries(R.stats)) st[key] = typeof v === 'number' ? r2(v) : v;
    const run = {
      id: course ? 'c' + Date.now().toString(36) : 'r' + k,
      name: `Run ${k}`,
      created: new Date().toISOString(),
      gravity: m.gf,
      hz: RUN_HZ,
      duration: r2(R.t),
      used: [...R.used],
      trees: [...R.trees],
      stats: st,
      frames: R.frames,
    };
    if (course) return run; // a course run: the caller keeps it (course.best), not the runs list
    d.runs.push(run);
    let dropped = 0;
    while (d.runs.length > RUNS_MAX) {
      d.runs.shift();
      dropped++;
    }
    m.api.commit();
    if (!silent)
      m.say(
        `⏹ Saved “${run.name}” (${run.duration.toFixed(1)} s) in the design${dropped ? ` · oldest run dropped (max ${RUNS_MAX})` : ''}`,
        2600,
      );
    m.api.onPanel();
    return run;
  }

  // ---------------------------------------------------------------- replay
  playRun(id) {
    const m = this.m,
      run = (m.api.design().runs || []).find((r) => r.id === id);
    if (!run || run.frames.length < 2) return;
    this.showGhost(run);
    if (!m.body) m.rig.applyGhostCam(fromData(run.frames[0], 1));
    m.api.onPanel();
  }
  showGhost(run, extra = {}) {
    this.replay = { run, t: 0, i: 0, ...extra };
    this.m.ghost.group.visible = true;
    this.m.effects.drawPath(run);
  }
  stopReplay() {
    this.replay = null;
    this.m.effects.ghostRope?.(null);
    this.m.ghost.group.visible = false;
    this.m.effects.clearPath();
  }
  ghostAt(run, t) {
    // interpolated frame at time t → {pos, yaw, code, hands, sp}
    const F = run.frames;
    let i = 0;
    while (i < F.length - 2 && F[i + 1][0] < t) i++;
    const a = F[i],
      b = F[i + 1],
      u = clamp((t - a[0]) / Math.max(1e-3, b[0] - a[0]), 0, 1);
    const pa = fromData(a, 1),
      pb = fromData(b, 1),
      pos = pa.clone().lerp(pb, u);
    const sp = Math.hypot(pb.x - pa.x, pb.z - pa.z) / Math.max(1e-3, b[0] - a[0]);
    const ya = bearingToYaw(a[4]),
      yb = bearingToYaw(b[4]),
      dy = Math.atan2(Math.sin(yb - ya), Math.cos(yb - ya));
    const code = u < 0.5 ? a[5] : b[5];
    const hands =
      a.length >= 9 && b.length >= 9 ? fromData(a, 6).lerp(fromData(b, 6), u) : a.length >= 9 ? fromData(a, 6) : null;
    return { pos, yaw: ya + dy * u, code, hands, sp, span: this.spanOf(run, u < 0.5 ? i : i + 1, t) };
  }
  // the whole of a move that frame i is in the middle of (vault, mantle, roll, stun, a flight) → { from, to, t, T } or null
  spanOf(run, i, t) {
    const F = run.frames,
      code = F[i][5];
    if (!SCRIPTED.has(STATES[code]) && STATES[code] !== 'air') return null;
    const S = this.span;
    if (S && S.run === run && i >= S.a && i <= S.b) {
      S.t = clamp(t - S.t0, 0, S.T);
      return S;
    }
    let a = i,
      b = i;
    while (a > 0 && F[a - 1][5] === code) a--;
    while (b < F.length - 1 && F[b + 1][5] === code) b++;
    const p = Math.max(0, a - 1),
      q = Math.min(F.length - 1, b + 1),
      t0 = (F[p][0] + F[a][0]) / 2,
      T = Math.max(0.1, (F[q][0] + F[b][0]) / 2 - t0);
    return (this.span = { run, a, b, from: fromData(F[p], 1), to: fromData(F[q], 1), t0, T, t: clamp(t - t0, 0, T) });
  }
  tickReplay(dt) {
    const R = this.replay,
      run = R.run,
      race = this.m.run;
    R.t += dt;
    const end = run.frames[run.frames.length - 1][0];
    if (R.race)
      R.t = race && race.started ? Math.max(0, race.t - (1 - this.m.clock.alpha) * TICK) : 0; // racing the best run: in step with your clock
    else if (R.t > end + 1.0) R.t = 0;
    const g = this.ghostAt(run, Math.min(R.t, end));
    R.ph = (R.ph || 0) + (g.sp * dt * 2 * Math.PI) / (1.05 + 0.3 * g.sp);
    this.m.animator.updateGhost(g, { dt, t: R.t, ph: R.ph });
    this.m.effects.ghostRope?.(this.m.animator.ghostGrip);
    R.pos = g.pos;
  }
}
