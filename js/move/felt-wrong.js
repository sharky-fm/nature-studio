// "That felt wrong": the F key, or the small button on the Move screen. The game stands still, the person may say in a
// line what was wrong, and the last 10 seconds are kept as a tape (js/move/tape.js) that can be played again.
// The dev server writes it to felt-wrong-tapes/ (tools/dev-server.mjs). A server that does not take tapes: it stays in
// this browser (localStorage), and the message says so.
import { PUBLIC } from '../public.js';

const URL_ = 'api/felt-wrong',
  KEY = 'nature-studio:felt-wrong',
  SECONDS = 10;

export class FeltWrong {
  constructor(m, dom) {
    // m = the Mover, dom = its buttons' box (js/move/hud.js)
    this.m = m;
    this.tape = null;
    const b = document.createElement('button');
    b.id = 'mWrong';
    b.textContent = '⚑ Felt wrong';
    b.title = 'that felt wrong: keep the last 10 seconds so it can be looked at (F)';
    b.style.cssText = 'margin-left:.4rem;border-color:var(--rope);color:var(--rope)';
    b.onclick = () => this.open();
    if (!PUBLIC) dom.querySelector('#mcourse').append(b); // a tool for whoever works on the game
    const box = (this.box = document.createElement('form'));
    box.id = 'mwrong';
    box.style.cssText =
      'display:none;position:fixed;z-index:12;left:50%;top:30%;transform:translate(-50%,-50%);width:min(26rem,92vw);padding:.9rem 1rem;border-radius:12px;background:rgba(18,32,24,.96);border:1px solid var(--accent);box-shadow:var(--shadow);font-size:.9rem';
    box.innerHTML = `<label for="mwrongNote"><b>What felt wrong?</b> <span class="dim">(a few words, or nothing)</span></label>
      <input id="mwrongNote" type="text" maxlength="200" autocomplete="off" placeholder="slid on the turn, jump came late, …" style="width:100%;box-sizing:border-box;margin:.5rem 0;padding:.5rem;font-size:16px">
      <div style="display:flex;gap:.5rem"><button type="submit" class="pri">Keep the last ${SECONDS} s</button><button type="button" data-no>Cancel</button></div>`;
    document.body.append(box);
    this.note = box.querySelector('input');
    box.onsubmit = (e) => {
      e.preventDefault();
      this.send();
    };
    box.querySelector('[data-no]').onclick = () => this.close();
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
      e.stopPropagation();
    });
    addEventListener('keydown', (e) => {
      if (
        !m.on ||
        e.repeat ||
        e.key.toLowerCase() !== 'f' ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)
      )
        return;
      e.preventDefault();
      this.open();
    });
  }
  open() {
    const m = this.m;
    if (this.tape) return;
    this.tape = m.lastTape(SECONDS);
    if (!this.tape) return m.say('Nothing to keep yet: move for a second first', 2200);
    m.paused = true;
    m.pad.keys.clear();
    this.note.value = '';
    this.box.style.display = 'block';
    this.note.focus();
  }
  close() {
    this.tape = null;
    this.m.paused = false;
    this.box.style.display = 'none';
    this.note.blur();
  }
  async send() {
    const tape = {
        ...this.tape,
        note: this.note.value.trim(),
        made: new Date().toISOString(),
        screen: `${innerWidth}x${innerHeight}`,
        touch: navigator.maxTouchPoints > 0,
      },
      body = JSON.stringify(tape);
    this.close();
    const toast = (t) => this.m.api.toast(t),
      secs = (tape.ticks / 60).toFixed(0);
    let why = '';
    try {
      const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      if (r.ok) {
        const { saved } = await r.json();
        this.where = `felt-wrong-tapes/${saved}`;
        return toast(
          `⚑ Kept the last ${secs} s: <b>${this.m.api.esc(this.where)}</b> on the computer that serves this page`,
        );
      }
      why =
        r.status === 404 || r.status === 405
          ? 'this server does not take tapes'
          : (await r.text()).trim().slice(0, 120) || `HTTP ${r.status}`;
    } catch {
      why = 'the server did not answer';
    }
    try {
      const kept = JSON.parse(localStorage.getItem(KEY) || '[]').slice(-4);
      kept.push(tape);
      localStorage.setItem(KEY, JSON.stringify(kept));
      this.where = `localStorage ${KEY}`;
      toast(`⚑ Kept the last ${secs} s in this browser only (${this.m.api.esc(why)}); the 5 newest are kept`);
    } catch {
      this.where = null;
      toast(`⚑ Could not keep it: ${this.m.api.esc(why)}`);
    }
  }
}
