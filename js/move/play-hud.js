// The play screen of Move mode: what a player needs and nothing else. Speed and flow, one prompt when something can be
// done, the course clock and where the next gate is, a pause button; stick and buttons on a touch screen only.
// (The read-out of ?classic=1 is in js/move/hud.js.) The options behind the pause button: js/ui/options.js.
// Same face to the Mover as the old one: dom, show(on), say(html, ms), update(), msg, actionLabel(). js/move/input.js
// finds #mstick #mknob #mJump #mAct #mPump #mCrouch #mRun in `dom` and hangs the hands on them.
import * as THREE from 'three';
import { MOVE, FOOTED } from './common.js';
import { onFrame, ORDER } from '../loop.js';
import { touchDevice } from '../render/quality.js';
import { registerFlag } from '../ui/flags.js';
import { MODE, modeList, modeOf, onMode, startModes } from './modes.js';
import { GIBBON, setGibbon, gibbonPrompt } from './gibbon-mode.js';

export const PROMPTS = new Set(); // fn(m, b) → a prompt or null: what a thing of the place offers him on foot (js/move/dig-mode.js: get in)
const TOUCH = registerFlag({ name: 'touch', type: 'switch', def: false }); // ?touch=1: the touch controls on any screen, to look at them
const svg = (d, extra = '') =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const ICON = {
  pause: svg('<path d="M9 6v12M15 6v12"/>'),
  flag: svg('<path d="M6 21V4M6 5h11l-2.5 4L17 13H6"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  swing: svg('<path d="M20 3L9 14"/><circle cx="7" cy="16" r="2.6"/><path d="M4 21c5 1 11-1 14-6"/>'),
  jump: svg('<path d="M12 19V6M6 11l6-6 6 6"/>'),
  crouch: svg('<path d="M12 5v13M6 13l6 6 6-6"/>'),
  pump: svg('<path d="M5 12a7 7 0 0 1 12-5l2 2M19 12a7 7 0 0 1-12 5l-2-2M19 5v4h-4M5 19v-4h4"/>'),
  act: svg(
    '<path d="M18 11V7a1.5 1.5 0 0 0-3 0v3M15 10V5.5a1.5 1.5 0 0 0-3 0V10M12 10V6.5a1.5 1.5 0 0 0-3 0V13l-1.7-1.8a1.5 1.5 0 0 0-2.2 2l4.2 5.3A4 4 0 0 0 12.5 20H15a4 4 0 0 0 4-4v-5a1.5 1.5 0 0 0-3 0"/>',
  ),
};
export const clockText = (s) => `${Math.floor(s / 60)}:${(Math.floor((s % 60) * 10) / 10).toFixed(1).padStart(4, '0')}`;
const plain = (html) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/[\p{Extended_Pictographic}⤒↺\uFE0F\u200D]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s·]+|[\s·]+$/g, '');

const leave = () => import('../ui/mode.js').then((o) => o.setMode('design'));

export class PlayHud {
  constructor(m) {
    // m = the Mover
    this.m = m;
    this.msg = '';
    this.ledgeHint = false;
    this.state = '';
    this.inState = 0;
    this.doneRun = null;
    this.seen = '';
    const d = (this.dom = document.createElement('div'));
    d.id = 'play';
    d.hidden = true;
    d.innerHTML = `
      <div id="ptop"><button id="pBack" title="Back to the design screen">${ICON.back}<span>Design</span></button><button id="pPause" title="Pause and options (Esc)" aria-label="Pause and options">${ICON.pause}</button><button id="pMode" title="Choose how you move (Tab)" aria-haspopup="true" aria-expanded="false"><i></i><span></span></button><div id="mcourse"><button id="mRun" hidden></button></div></div>
      <div id="pmodes" role="menu" hidden></div>
      <div id="pstat"><div class="sp"><b id="pSpeed">0.0</b><span>m/s</span></div><div class="fl" id="pFlow"><b></b><span></span></div><div id="pCombo"><i></i><span></span></div></div>
      <div id="pclock" hidden><b></b><span></span></div>
      <div id="pgate" hidden><i></i><span></span></div>
      <div id="pline" aria-live="polite"></div>
      <div id="pprompt" hidden><kbd></kbd><span></span></div>
      <div id="pdone" hidden><b></b><span></span><div><button id="pAgain" class="go">Run again</button><button id="pClose">Keep moving</button></div></div>
      <div id="mstick"><div id="mknob"></div></div>
      <div id="mbtns"><button id="mWeb" aria-label="Swing" hidden>${ICON.swing}<span>Swing</span></button><button id="mAct" aria-label="Grab or climb">${ICON.act}<span>Grab</span></button><button id="mCrouch" aria-label="Crouch">${ICON.crouch}<span>Crouch</span></button><button id="mPump" aria-label="Pump">${ICON.pump}<span>Pump</span></button><button id="mJump" aria-label="Jump">${ICON.jump}<span>Jump</span></button></div>`;
    document.body.append(d);
    this.el = Object.fromEntries(
      [
        'pSpeed',
        'pFlow',
        'pCombo',
        'pclock',
        'pgate',
        'pline',
        'pprompt',
        'pdone',
        'mAct',
        'mCrouch',
        'mPump',
        'mJump',
        'mWeb',
        'pMode',
        'pmodes',
      ].map((id) => [id, d.querySelector('#' + id)]),
    );
    d.querySelector('#pPause').onclick = () => import('../ui/options.js').then((o) => o.openOptions(m));
    d.querySelector('#pBack').onclick = () => leave();
    // the picker: one button, the ways to move behind it
    const E = this.el,
      pick = (open) => {
        E.pmodes.hidden = !open;
        E.pMode.setAttribute('aria-expanded', open);
        if (open) this.drawModes();
      };
    this.pick = pick;
    E.pMode.onclick = () => pick(E.pmodes.hidden);
    m.api.renderer.domElement.addEventListener('pointerdown', () => pick(false));
    addEventListener(
      'keydown',
      (e) => {
        if (!m.on || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
        if (e.key === 'Tab') {
          e.preventDefault();
          pick(E.pmodes.hidden);
        } else if (!E.pmodes.hidden && /^[1-9]$/.test(e.key) && modeList()[e.key - 1]) {
          MODE.set(modeList()[e.key - 1].id);
          pick(false);
          e.stopImmediatePropagation();
        }
      },
      { capture: true },
    );
    const shown = () => {
      const o = modeOf(MODE.value),
        root = document.documentElement;
      E.pMode.firstChild.innerHTML = svg(o.icon);
      E.pMode.lastChild.textContent = o.now || o.label;
      E.pMode.classList.toggle('on', MODE.value !== 'run');
      for (const x of modeList()) root.classList.toggle('mode-' + x.id, x.id === MODE.value);
      E.mWeb.hidden = !o.swing;
      root.classList.toggle('swings', !!o.swing);
      this.seen = null; // the prompt is drawn again, also when the new mode has none (a mode's own prompt was left up)
    };
    onMode((id) => {
      shown();
      this.say(modeOf(id).hint, 3600);
    });
    shown();
    queueMicrotask(() => {
      startModes(m);
    });
    // the phone's own back button, and the browser's, lead from here to the design screen and not out of the app
    if (history.state?.nsPlay) history.replaceState(null, '');
    addEventListener('popstate', () => {
      if (m.on) leave();
    });
    d.querySelector('#pAgain').onclick = () => {
      this.closeCard();
      m.startCourse();
    };
    d.querySelector('#pClose').onclick = () => this.closeCard();
    const touch = (on) => document.documentElement.classList.toggle('touch', on);
    touch(TOUCH.value || touchDevice());
    addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch') touch(true);
      },
      { capture: true, passive: true },
    );
    addEventListener(
      'keydown',
      () => {
        if (!TOUCH.value && !touchDevice()) touch(false);
      },
      { passive: true },
    ); // a laptop with a touch screen: whatever was used last
    onFrame(
      'play hud',
      () => {
        if (m.on) this.gate();
      },
      ORDER.last,
    );
  }
  drawModes() {
    const E = this.el.pmodes;
    E.innerHTML = modeList()
      .map(
        (o, i) =>
          `<button role="menuitemradio" data-mode="${o.id}" aria-checked="${o.id === MODE.value}">${svg(o.icon)}<b>${o.label}</b><small>${o.hint}</small></button>`,
      )
      .join('');
    for (const b of E.querySelectorAll('button'))
      b.onclick = () => {
        MODE.set(b.dataset.mode);
        this.pick(false);
      };
  }
  show(on) {
    this.dom.hidden = !on;
    this.pick?.(false);
    this.closeCard();
    if (on && GIBBON.value && GIBBON.state === 'off')
      setTimeout(() => {
        if (this.m.on && this.m.body && GIBBON.value) setGibbon(this.m, true);
      }, 400);
    if (on && !history.state?.nsPlay) history.pushState({ nsPlay: 1 }, '');
    else if (!on && history.state?.nsPlay) history.back();
  }

  // ---- words: one quiet line, or beside the flow score when a move was scored
  say(t, ms = 0) {
    const text = plain(t || ''),
      scored = /^(.+?) (\+\d+)/.exec(text);
    if (scored) {
      this.call(scored[1], scored[2]);
      return;
    }
    if ((this.m.run?.done && /flow/.test(text)) || /^(Ready:|Checkpoint )/.test(text)) return; // the finish has its own card, the clock says the rest
    this.msg = text;
    clearTimeout(this.msgT);
    this.msgT = text
      ? setTimeout(() => {
          this.msg = '';
          this.line();
        }, ms || 3500)
      : 0;
    this.line();
  }
  line() {
    const e = this.el.pline;
    if (this.msg) e.textContent = this.msg;
    e.classList.toggle('on', !!this.msg);
  }
  call(name, pts) {
    const s = this.el.pFlow.lastChild;
    s.textContent = `${name} ${pts}`;
    s.classList.remove('pop');
    void s.offsetWidth;
    s.classList.add('pop');
  }

  // ---- what can be done right now: { key, text, button } or null. One at a time, the most urgent first.
  reach() {
    const T = this.m.T?.move || MOVE;
    return { ground: T.reach, air: this.m.T?.air?.reach ?? 1.9, mantle: T.mantleMax, roll: T.rollMin };
  }
  prompt(b) {
    if (!b) return { key: '', text: 'Tap the ground to start there' };
    if (b.gib) return gibbonPrompt(this.m, b);
    const own = modeOf(MODE.value).prompt;
    if (own) return own(this.m, b); // a way to move that says by itself what can be done
    const m = this.m,
      sp = Math.hypot(b.vel.x, b.vel.z),
      R = this.reach();
    if (b.state === 'swing')
      return (b.swing.sim.live.speed || 0) > 3.2
        ? { key: 'E', text: b.swing.s.own === 'trapeze' ? 'Let go, then 1 to 4' : 'Let go', button: 'mAct' }
        : { key: 'Space', text: 'Pump', button: 'mPump' };
    if (b.state === 'zip') return b.zip.t > 0.4 ? { key: 'E', text: 'Let go', button: 'mAct' } : null; // js/move/zip.js
    if (b.bounce || (b.state === 'air' && m.rules.circus?.bedAt(b.pos.x, b.pos.z)?.push))
      return { key: 'Space', text: 'Jump at the bottom', button: 'mJump' }; // a trampoline (js/move/circus.js)
    if (m.pad.spider) {
      if (b.state === 'web')
        return this.inState > 0.6 && b.vel.y > 2 ? { key: 'F', text: 'Let go to fly', button: 'mWeb' } : null;
      if (b.flew) return { key: 'F', text: 'Swing', button: 'mWeb' };
    }
    if (b.state === 'skin')
      return b.skin.tired > 0.6
        ? { key: 'C', text: 'Let go', button: 'mCrouch' }
        : this.inState < 4
          ? { key: 'Space', text: m.pad.spider ? 'Jump off' : 'Jump to a hold', button: 'mJump' }
          : null;
    if (b.state === 'climb') return this.inState < 5 ? { key: 'Space', text: 'Kick off', button: 'mJump' } : null;
    if (b.state === 'chute')
      return b.trick?.agl < 9 && !b.trick?.flared ? { key: 'Space', text: 'Flare', button: 'mJump' } : null;
    if (
      b.state === 'skydive' ||
      (b.state === 'air' && !b.flew && b.vel.y < -1 && !m.rules.circus?.bedAt(b.pos.x, b.pos.z))
    ) {
      const agl = b.pos.y - m.terrainY(b.pos.x, b.pos.z);
      if (agl >= 6) return { key: 'Space', text: 'Parachute', button: 'mJump' };
    }
    if (b.state === 'swim' && b.swim) {
      // in the water (js/move/swim.js): up for air when it runs short, a dive the first moments on top
      if (b.swim.under) return b.swim.air < 0.3 ? { key: 'Space', text: 'Up for air', button: 'mJump' } : null;
      return this.inState < 6 ? { key: 'C', text: 'Dive', button: 'mCrouch' } : null;
    }
    if (b.state === 'air') {
      if (b.trick?.move === 'dive') return null;
      if (b.vel.y < -Math.sqrt(2 * 9.81 * R.roll) * 0.92) return { key: 'C', text: 'Roll', button: 'mCrouch' };
      return m.world.ropeInReach(b.pos, R.air) ? { key: 'E', text: 'Grab', button: 'mAct' } : null;
    }
    if (!FOOTED.has(b.state)) return null;
    for (const f of PROMPTS) {
      const p = f(m, b);
      if (p) return p;
    }
    const rope = m.world.ropeInReach(b.pos, R.ground);
    if (rope) return { key: 'E', text: rope.s.own === 'trapeze' ? 'Take the bar' : 'Grab the rope', button: 'mAct' };
    if (m.world.zipInReach?.(b.pos, R.ground)) return { key: 'E', text: 'Ride the zip line', button: 'mAct' };
    this.ledgeHint = !!m.world.findLedge(b.pos, new THREE.Vector3(Math.sin(b.yaw), 0, Math.cos(b.yaw)), 0.3, R.mantle);
    if (this.ledgeHint) return { key: 'Space', text: 'Climb up', button: 'mJump' };
    if (sp < 1.8 && m.world.nearTrunk(b.pos)) return { key: 'E', text: 'Climb the tree', button: 'mAct' };
    return null;
  }
  actionLabel() {
    const p = this.m.body ? this.prompt(this.m.body) : null;
    return p?.button === 'mAct' ? p.text : this.m.body ? 'Grab' : 'Drop';
  }

  // ---- ten times a second, from js/move/loop.js
  update() {
    const m = this.m,
      b = m.body,
      E = this.el;
    if (!m.on) return;
    if (b && b.state !== this.state) {
      this.state = b.state;
      this.inState = 0;
    } else this.inState += 0.1;
    const sp = !b
      ? 0
      : b.state === 'swing'
        ? b.swing.sim.live.speed || 0
        : b.flew || b.gib || b.skin
          ? b.vel.length()
          : Math.hypot(b.vel.x, b.vel.z);
    E.pSpeed.textContent = sp.toFixed(1);
    const f = m.flow;
    E.pFlow.firstChild.textContent = f.chain > 1 ? `×${f.chain}` : '';
    E.pFlow.classList.toggle('on', f.score > 0);
    E.pFlow.title = `flow ${f.score}`;
    // the combo: the names of this chain one after the other, and a mark for a clean landing (js/move/combo.js)
    const C = m.combo;
    if (C) {
      C.tick(0.1, f.chain);
      const line = C.line();
      E.pCombo.lastChild.textContent = line;
      E.pCombo.firstChild.textContent = C.clean >= 0 && C.clean < 0.9 ? '✓ clean' : '';
      E.pCombo.classList.toggle('on', !!line || (C.clean >= 0 && C.clean < 0.9));
    }
    // the course clock
    const R = m.run;
    E.pclock.hidden = !R || R.done;
    if (R && !R.done) {
      E.pclock.firstChild.textContent = clockText(R.t);
      const bs = R.best?.splits?.[R.next - 1],
        diff = bs != null ? R.splits[R.next - 1] - bs : null;
      const t = E.pclock.lastChild;
      t.textContent = !R.started
        ? 'starts when you move'
        : diff != null
          ? `${diff <= 0 ? '−' : '+'}${Math.abs(diff).toFixed(1)} on your best`
          : `gate ${Math.min(R.next + 1, R.gates.length)} of ${R.gates.length}`;
      t.className = R.started && diff != null ? (diff <= 0 ? 'ahead' : 'behind') : '';
    }
    if (R !== this.doneRun && R?.done) {
      this.doneRun = R;
      this.card(m.lastResult);
    }
    if (R && !R.done) {
      this.doneRun = null;
      this.closeCard();
    }
    if (m.replay && !m.replay.race && !this.msg) {
      E.pline.textContent = `Replaying ${m.replay.run.name}`;
      E.pline.classList.add('on');
      this.ghostLine = true;
    } else if (this.ghostLine && !m.replay) {
      this.ghostLine = false;
      this.line();
    }
    // the prompt, and the same on the touch buttons
    const p = this.prompt(b),
      key = p ? p.key + p.text : '';
    if (key !== this.seen) {
      this.seen = key;
      E.pprompt.hidden = !p;
      if (p) {
        E.pprompt.firstChild.textContent = p.key;
        E.pprompt.firstChild.hidden = !p.key;
        E.pprompt.lastChild.textContent = p.text;
        E.pprompt.classList.toggle('free', !p.button);
      }
      for (const id of ['mAct', 'mCrouch', 'mPump', 'mJump', 'mWeb']) E[id].classList.toggle('lit', p?.button === id);
      E.mAct.lastChild.textContent = p?.button === 'mAct' ? p.text.split(' ')[0] : 'Grab';
    }
    const onRope = b?.state === 'swing',
      touch = modeOf(MODE.value).touch;
    E.mPump.hidden = !onRope;
    E.mCrouch.hidden = onRope || !touch.includes('crouch');
    E.mAct.hidden = !touch.includes('act');
    E.mJump.hidden = !touch.includes('jump');
  }
  card(r) {
    if (!r) return;
    const c = this.el.pdone,
      best = r.prevBest;
    c.querySelector('b').textContent = clockText(r.time);
    c.querySelector('span').textContent = [
      r.rank === 0 ? 'Your best so far' : best != null ? `Best ${clockText(best)}` : '',
      `flow ${r.flow.score}`,
    ]
      .filter(Boolean)
      .join('  ·  ');
    c.classList.toggle('best', r.rank === 0);
    c.hidden = false;
  }
  closeCard() {
    this.el.pdone.hidden = true;
  }

  // ---- every frame: where the next gate is. On the gate while it is in view, at the edge of the screen when it is not.
  gate() {
    const m = this.m,
      R = m.run,
      e = this.el.pgate,
      g = R && !R.done ? R.gates[R.next] : null;
    if (!g || !m.body) {
      e.hidden = true;
      return;
    }
    const cam = m.api.camera,
      v = (this.v ||= new THREE.Vector3()).copy(g.p),
      W = innerWidth,
      H = innerHeight,
      d = Math.hypot(g.p.x - m.body.pos.x, g.p.z - m.body.pos.z);
    v.y += R.next === R.gates.length - 1 ? 3.2 : 2.6;
    v.applyMatrix4(cam.matrixWorldInverse);
    const behind = v.z > 0;
    v.applyMatrix4(cam.projectionMatrix);
    let x = behind ? -v.x : v.x,
      y = behind ? -1 : v.y;
    const inX = 1 - (2 * 46) / W,
      top = 1 - (2 * 92) / H,
      out = behind || Math.abs(x) > inX;
    if (behind) x = Math.abs(x) < 1e-3 ? inX : Math.sign(x) * inX;
    x = Math.min(inX, Math.max(-inX, x));
    y = out ? 0.1 : Math.min(top, Math.max(-0.6, y));
    e.hidden = d < 4;
    e.className = !out ? '' : x > 0 ? 'right' : 'left';
    e.style.transform = `translate(${(((x + 1) / 2) * W).toFixed(1)}px, ${(((1 - y) / 2) * H).toFixed(1)}px)`;
    const t = `${Math.round(d)} m`;
    if (e.lastChild.textContent !== t) e.lastChild.textContent = t;
  }
}
