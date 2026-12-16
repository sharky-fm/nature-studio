// What is on the screen while a place loads: a soft picture of that place, its name, a thin line that fills and a few
// words, fading into the place itself when it stands. A late job (no new place) shows only the line, at the bottom.
//
//   import { track } from './ui/loading.js';
//   const [a, b] = await Promise.all([track('Loading the ground', fetchJSON(u)), track('Growing the forest', growForest(), 3)]);
//
// track(words, promise, weight = 1) gives the promise back. The line shows the words of the oldest thing still under way,
// fills as things finish (it never runs backwards) and goes away by itself when nothing is left. Things that may come
// later than the first picture (far trees, sounds) should not be tracked: the place is open by then.
// progress(words) is the same for a long stretch of work that says where it is as it goes: status('Growing the forest…') in
// js/ui/dom.js calls it, and status('') ends it.
// The pictures: assets/load/<site>.webp, see ASSETS.md for how they are made. index.html shows the first one before any of this runs.
import { ctx } from '../ctx.js';
let el = null,
  done = 0,
  all = 0,
  shown = 0,
  hideT = 0,
  since = 0;
const open = new Map(),
  LEAST = 700; // ms: a picture that only flashes by is worse than none
const isNew = () => typeof document !== 'undefined' && document.documentElement.classList.contains('new');
const ready = () => document.body.classList.contains('ready');

function cover() {
  // a new place is coming: its picture over everything
  const sel = document.getElementById('site'),
    site = sel?.value,
    name = sel?.selectedOptions[0]?.textContent || '';
  if (!site || site === ctx.site?.name) return;
  const pic = `url("assets/load/${encodeURIComponent(site)}.webp")`,
    first = !ready();
  el.hidden = false;
  el.classList.remove('done', 'thin');
  since = performance.now();
  const p = el.querySelector('.pic');
  if (p.dataset.site !== site) {
    p.dataset.site = site;
    p.style.backgroundImage = pic;
  }
  el.querySelector('b').textContent = first ? 'Nature Studio' : name.split(' — ').pop(); // 'Creek Valley': the part that tells them apart
  el.dataset.place = first ? name : '';
}
function finish() {
  if (open.size || (!ready() && !el.classList.contains('thin'))) return;
  const wait = el.classList.contains('thin') ? 0 : LEAST - (performance.now() - since);
  if (wait > 0) {
    hideT = setTimeout(finish, wait);
    return;
  }
  el.style.setProperty('--p', 1);
  el.classList.add('done');
  hideT = setTimeout(() => {
    if (!open.size) {
      el.hidden = true;
      el.classList.add('thin');
      done = all = shown = 0;
    }
  }, 950);
}
function draw() {
  if (!isNew()) return;
  if (!el) {
    el = document.getElementById('load');
    if (!el) return;
    since = performance.now();
    new MutationObserver(() => {
      if (ready() && !open.size) finish();
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  if (open.size) {
    if (el.hidden) el.hidden = false;
    el.classList.remove('done');
    cover();
  }
  shown = Math.max(shown, all ? (done + 0.35 * Math.min(1, open.size ? 1 : 0)) / Math.max(all, done + 0.35) : 0);
  el.style.setProperty('--p', Math.min(1, shown).toFixed(3));
  const alone = long && open.size === 1;
  el.style.setProperty('--t', alone ? '9s' : '.5s');
  if (alone) el.style.setProperty('--p', 0.94); // one long step: the line creeps on, also while the page is busy
  const words = [...open].filter(([k]) => k !== long || alone).map(([, w]) => w)[0] || open.get(long),
    line = el.querySelector('span'),
    text = words && (el.dataset.place ? `${el.dataset.place}: ${words[0].toLowerCase()}${words.slice(1)}` : words);
  if (text && line.textContent !== text) line.textContent = text;
  clearTimeout(hideT);
  if (!open.size) hideT = setTimeout(finish, 120);
}
let long = null;
const LONG = 6;
export function progress(words) {
  if (words && !long) {
    long = {};
    all += LONG;
  }
  if (!long) return;
  if (words) open.set(long, words.replace(/…$/, ''));
  else {
    open.delete(long);
    done += LONG;
    long = null;
  }
  draw();
}
export function track(words, promise, weight = 1) {
  const key = {};
  open.set(key, words);
  all += weight;
  draw();
  const end = () => {
    open.delete(key);
    done += weight;
    draw();
  };
  Promise.resolve(promise).then(end, end);
  return promise;
}
// a picture between two heavy steps, so that the page answers: await breath()
export const breath = () =>
  new Promise((r) => {
    let t = 0;
    const go = () => {
      clearTimeout(t);
      r();
    };
    t = setTimeout(go, 60);
    requestAnimationFrame(() => setTimeout(go, 0));
  });
