// One frame of Move mode, and one tick inside it: which part runs when. The app's render loop calls frame(m, dt) through
// Mover.tick. The game (rules, course clock, animator, follow camera) runs in ticks of exactly 1/60 s whatever the screen
// does (js/clock.js); a frame then draws the moment between the last two ticks that it falls on.
import { TICK } from '../clock.js';
import { CLASSIC } from '../ui/flags.js';

const AT = { y: 0, surf: null }; // scratch

export function frame(m, dt) {
  // m = the Mover
  if (!m.on) return;
  if (m.dirtyFlag) m.rebuildWorld();
  if (m.replay) m.recorder.tickReplay(dt);
  const b = m.body,
    fx = m.effects;
  dt = Math.min(dt, 0.1);
  m.time += dt;
  if (b) {
    m.rig.hold();
    if (!m.paused) for (let n = m.clock.advance(dt); n > 0; n--) gameTick(m);
    const alpha = m.clock.alpha,
      v = m.view.at(b, alpha);
    m.draw(alpha, v);
    fx.updateWeb(v.web, v.web && m.animator.anchor(v.web.hand + 'Hand'), m.paused ? 0 : dt);
    fx.updateMarker(m.pred, m.simT);
    // the contact shadow, on the highest surface under the feet
    const over = !CLASSIC.value && (b.state === 'vault' || b.state === 'mantle') ? 0.5 : 0.12,
      under = m.world.support(v.pos.x, v.pos.z, v.pos.y + over), // over a thing his tucked feet are lower than its top
      seen = m.cam !== 'first' || !m.fig.group.visible || !!m.animator.firstPerson;
    if (CLASSIC.value) fx.shadow.update(v.pos.x, v.pos.z, v.pos.y, under.y, seen);
    else {
      // F: the board of a breakdancer (js/move/break.js)
      const F = b.brk?.floor,
        at = F
          ? (x, z) => F.y + 0.01 + F.gx * (x - F.x) + F.gz * (z - F.z)
          : (x, z) => m.world.support(x, z, v.pos.y + 0.6, v.pos.y + 0.6, AT).y,
        sole = (n) => {
          const p = m.animator.anchor(n);
          return [p.x, p.z, Math.max(0, 1 - Math.max(0, p.y - 0.1 - at(p.x, p.z)) / 0.25)];
        };
      fx.shadow.drape(v.pos.x, v.pos.z, v.pos.y, F ? v.pos.y : under.y, seen, at, [sole('lFoot'), sole('rFoot')]);
    }
    fx.updateRing(
      b.state !== 'swing' ? m.world.ropeInReach(v.pos, b.state === 'air' ? m.T.air.reach : m.T.move.reach) : null,
      m.simT,
    );
    if (m.rec && !m.paused) m.recorder.recordTick(dt, v);
    m.rig.draw(alpha);
  } else fx.noBody();
  fx.dust.tick(dt);
  if ((m.uiT += dt) > 0.1) {
    m.uiT = 0;
    m.ui.update();
  }
}

// One tick: an intent (the player's, or the tape's) into the rules, then everything that must not depend on the screen.
export function gameTick(m) {
  const b = m.body,
    w = (m.intent = m.nextIntent());
  m.ring?.push(m.rules, w); // the last seconds, for "that felt wrong"
  const events = m.rules.tick(w, (dt) => {
    if (m.run) m.course.step(dt);
  });
  m.view.push(b);
  m.animator.update(b, { dt: TICK, snap: false, t: m.simT }, events);
  m.rig.tick(TICK);
  m.tape?.after(m.rules);
}
