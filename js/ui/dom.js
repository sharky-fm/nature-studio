// The page itself: elements by id, the loading line, the toast, the placement hint.
import { CLASSIC, NEW } from './flags.js';
export const $ = (id) => document.getElementById(id);
// What is being loaded (words that end in …), or what went wrong. Today the first goes to the loading screen (js/ui/loading.js).
export const status = (t = '') => {
  if (!CLASSIC.value && NEW.progress) {
    const busy = /…$/.test(t);
    NEW.progress(busy ? t : '');
    if (busy) t = '';
  }
  $('status').style.display = t ? 'block' : 'none';
  $('status').textContent = t;
};
let toastT = 0;
// act = [words, fn]: a button in the message, e.g. ['Undo', undo] (not in the classic app)
export const toast = (t, ms = 3200, act = null) => {
  const e = $('toast');
  e.innerHTML = CLASSIC.value || !NEW.tidy ? t : NEW.tidy(t);
  e.style.display = 'block';
  if (act && !CLASSIC.value) {
    const b = document.createElement('button');
    b.textContent = act[0];
    b.onclick = () => {
      e.style.display = 'none';
      act[1]();
    };
    e.append(b);
  }
  clearTimeout(toastT);
  toastT = setTimeout(() => (e.style.display = 'none'), ms);
};

// on a touch screen: no Esc key (html.new and html.touch: not in the classic app)
const touching = () => document.documentElement.matches('.new.touch');
export const cancelWords = () => (touching() ? 'Tap the button again' : 'Press Esc');
export function showHint(t) {
  if (!CLASSIC.value && NEW.drawHint) {
    NEW.drawHint(t);
    return;
  }
  const e = $('hint');
  e.textContent = t;
  e.style.display = t ? 'block' : 'none';
}
