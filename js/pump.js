// Nature Studio Move mode — the Pump button's leg-drive assist (2026-11-17).
// Swing Lab's pump pose (pull up + pike, in sim.js) is real parametric pumping, but
// at the timings a thumb can hit it loses to the sim's drag (tests/pump-probe.mjs:
// max ~39° then decays). So while Pump is held, Move mode ALSO adds a small push
// along the direction of travel near the bottom of each pass, like a leg drive.
// A GAME ASSIST, not physics: it lets a swing be built by hand. Pure JS (node + browser).
export const ASSIST = { k: 0.22, window: 0.3 }; // push = k·g (m/s²) while |rope angle| < window rad

// Call after each sim.step(dt, true). Adds Δv to the rider's body particles.
// k: the push in g, ASSIST.k unless the swing says otherwise (the circus's giant swing: a standing pump, harder)
export function pumpAssist(sim, dt, g, k = ASSIST.k) {
  if (sim.state !== 'swing') return 0;
  const th = sim.live.theta,
    om = sim.live.omega;
  if (Math.abs(th) > ASSIST.window || Math.abs(om) < 0.05) return 0;
  const dv = (k ?? ASSIST.k) * g * dt * Math.sign(om);
  const tx = Math.cos(th) * dv,
    ty = Math.sin(th) * dv; // tangent of increasing angle
  for (const i of sim.B) {
    const p = sim.P[i];
    p.px -= tx * dt;
    p.py -= ty * dt;
  }
  return dv;
}
