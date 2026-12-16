// Move mode's elements over the view: the stick and buttons (their wiring is in js/move/input.js), the status line, and
// the pill that says which move is available right now.
import * as THREE from 'three';
import { FOOTED } from './common.js';

const STATE_NAMES = {
  ground: 'walking',
  air: 'in the air',
  climb: 'climbing',
  swing: 'on the rope',
  line: 'on the line',
  vault: 'vaulting',
  mantle: 'pulling up',
  roll: 'rolling',
  crawl: 'crawling',
  balance: 'balancing',
  stun: 'hard landing',
  slide: 'sliding',
};

class ClassicHud {
  constructor(m) {
    // m = the Mover
    this.m = m;
    this.msg = '';
    this.msgT = undefined;
    this.ledgeHint = false;
    const d = document.createElement('div');
    d.id = 'mctl';
    d.style.display = 'none';
    d.innerHTML = `<div id="mstick"><div id="mknob"></div></div>
      <div id="mbtns"><button id="mPump" title="pump (hold; Space or Q on a keyboard)">⟳<br>Pump</button><button id="mCrouch" title="crouch: crawl, slide, roll on landing (hold; C)">▼<br>Crouch</button><button id="mAct" title="pull up / climb / grab / let go (E)">✋<br>Grab</button><button id="mJump" title="jump · vault · kick-off (Space)">↑<br>Jump</button></div>
      <div id="mcourse"><button id="mRun" title="run the course (R restarts)">🏁 Course</button></div>`;
    document.body.appendChild(d);
    this.dom = d;
    const h = document.createElement('div');
    h.id = 'movehud';
    h.style.display = 'none';
    document.body.appendChild(h);
    this.line = h;
    const cue = document.createElement('div');
    cue.id = 'mactioncue';
    cue.style.display = 'none';
    document.body.appendChild(cue);
    this.cue = cue;
  }
  show(on) {
    this.dom.style.display = this.line.style.display = on ? 'block' : 'none';
    this.cue.style.display = 'none';
  }
  say(t, ms = 0) {
    this.msg = t;
    clearTimeout(this.msgT);
    if (ms)
      this.msgT = setTimeout(() => {
        this.msg = '';
        this.update();
      }, ms);
    this.update();
  }

  ropeNear(b) {
    return this.m.world.ropeInReach(b.pos, b.state === 'air' ? this.m.T.air.reach : this.m.T.move.reach);
  }
  actionLabel() {
    const b = this.m.body;
    if (!b) return '📍 Drop';
    if (b.state === 'swing' || b.state === 'climb') return '✋ Let go';
    if (this.ropeNear(b)) return '✋ Grab';
    if (FOOTED.has(b.state) && this.ledgeHint) return '🧗 Pull up';
    if (this.m.world.nearTrunk(b.pos)) return '🧗 Climb';
    return '✋ Grab';
  }
  update() {
    const m = this.m;
    if (!m.on) return;
    const b = m.body;
    let t = '';
    if (b) {
      const sp = b.state === 'swing' ? b.swing.sim.live.speed || 0 : Math.hypot(b.vel.x, b.vel.z);
      const stateTxt = b.state === 'ground' && sp < 0.12 ? 'standing' : STATE_NAMES[b.state],
        L = m.lastLanding;
      t = `<b>${stateTxt}</b> · ${sp.toFixed(1)} m/s · ${(b.pos.y - m.terrainY(b.pos.x, b.pos.z)).toFixed(1)} m up · gravity ${m.gf.toFixed(2)} g`;
      if (L) t += ` · last landing ≈ ${L.drop.toFixed(1)} m drop${L.gf !== 1 ? ' (Earth-equivalent)' : ''}`;
      if (m.rec && !m.run) t += ` · <span style="color:#ef6f5e">⏺ ${m.rec.t.toFixed(1)} s</span>`;
      if (m.run) {
        const R = m.run;
        t =
          `<span style="color:#ffd27a;font-weight:700">⏱ ${R.t.toFixed(1)} s</span> · gate ${Math.min(R.next + 1, R.gates.length)}/${R.gates.length}${R.best ? ` · 👻 best ${R.best.time.toFixed(1)} s` : ''} · ` +
          t;
      }
      t += ` · <b style="color:#3fe0c5">flow ${m.flow.score}</b>${m.flow.chain > 1 ? ` ×${m.flow.chain}` : ''}`;
      this.ledgeHint =
        FOOTED.has(b.state) &&
        !!m.world.findLedge(b.pos, new THREE.Vector3(Math.sin(b.yaw), 0, Math.cos(b.yaw)), 0.3, m.T.move.mantleMax);
    }
    if (m.replay && !m.replay.race)
      t += `${t ? ' · ' : ''}<span style="color:#c8a2ff">👻 ${m.api.esc(m.replay.run.name)} ${m.replay.t.toFixed(1)} s</span>`;
    if (this.msg) t += `<div class="mmsg">${this.msg}</div>`;
    this.line.innerHTML = t;
    const lbl = this.actionLabel().split(' '),
      q = (s) => this.dom.querySelector(s);
    q('#mAct').innerHTML = `${lbl[0]}<br>${lbl.slice(1).join(' ')}`;
    q('#mPump').style.display = b?.state === 'swing' ? '' : 'none';
    q('#mCrouch').style.display = b?.state === 'swing' ? 'none' : '';
    q('#mRun').innerHTML = m.run ? '↺ Restart' : m.coursePts() ? '🏁 Course' : '🏁 Demo course';
    const cue = this.cueText(b);
    this.cue.innerHTML = cue;
    this.cue.style.display = cue ? 'block' : 'none';
  }
  cueText(b) {
    // what can be done right now, with its key
    if (!b) return 'Click ground or press WASD to drop in';
    if (b.state === 'swing') return 'Hold <b>Space / Q</b> Pump &nbsp;·&nbsp; <b>E</b> Let go &amp; fly';
    if (b.state === 'climb')
      return '<b>W/S</b> Climb &nbsp;·&nbsp; <b>A/D</b> Shimmy &nbsp;·&nbsp; <b>Space</b> Kick off &nbsp;·&nbsp; <b>E</b> Let go';
    if (b.state === 'air' && b.vel.y < -4.2) return 'Tap <b>C / ▼</b> before landing to <b>Roll</b>!';
    if (this.ropeNear(b)) return 'Press <b>E</b> or <b>Grab</b> to swing!';
    if (FOOTED.has(b.state) && this.ledgeHint) return 'Press <b>Space / E</b> to pull up onto ledge';
    if (this.m.world.nearTrunk(b.pos)) return 'Press <b>E</b> to climb trunk';
    return '';
  }
}

// ?classic=1 keeps the read-out above; everyone else gets the play screen.
import { CLASSIC, NEW } from '../ui/flags.js';
export const Hud = CLASSIC.value
  ? ClassicHud
  : function (m) {
      return new NEW.PlayHud(m);
    }; // new Hud(mover), either way
