// The big list of animals (js/move/animal-mode.js opens it for "Other animal…"): every animal of js/anim/animal.js, in groups,
// with a search box. Type to narrow it, Enter takes the first, the arrows go through them, Esc (or the ✕, or a tap beside it) closes it.
//
//   openAnimalList({ chosen, pick(key), cancel() })
import { ANIMALS } from '../anim/animal.js';
import { animalPacks } from '../../vendor/animajs/index.js';

const CSS = `
#animalList{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(10,16,12,.55);backdrop-filter:blur(3px)}
#animalList .box{width:min(860px,94vw);height:min(720px,88vh);display:flex;flex-direction:column;background:#f6f3ea;color:#1f2a20;border-radius:14px;box-shadow:0 18px 60px rgba(0,0,0,.4);overflow:hidden;font:15px/1.3 system-ui,sans-serif}
#animalList header{display:flex;gap:10px;align-items:center;padding:14px 16px;border-bottom:1px solid #ddd6c4}
#animalList header b{font-size:18px;white-space:nowrap}
#animalList input{flex:1;min-width:0;font:inherit;padding:9px 12px;border:1px solid #c9c0aa;border-radius:9px;background:#fff}
#animalList .x{font:inherit;font-size:20px;width:38px;height:38px;border:0;border-radius:9px;background:#e7e1d1;cursor:pointer}
#animalList .list{flex:1;overflow:auto;padding:6px 16px 18px}
#animalList h3{margin:16px 0 6px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#6c6a5a}
#animalList .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:6px}
#animalList .grid button{display:block;text-align:left;font:inherit;padding:8px 10px;border:1px solid #ddd6c4;border-radius:9px;background:#fff;cursor:pointer}
#animalList .grid button:hover,#animalList .grid button:focus{outline:none;border-color:#4d7a3a;background:#eef5e6}
#animalList .grid button[aria-checked=true]{border-color:#4d7a3a;box-shadow:inset 0 0 0 1px #4d7a3a}
#animalList .grid small{display:block;color:#7a7668;font-style:italic;font-size:12px}
#animalList .none{padding:30px 0;color:#7a7668}
@media (prefers-color-scheme:dark){#animalList .box{background:#1f2420;color:#e9eee4}#animalList header{border-color:#39413a}
#animalList input{background:#151915;color:inherit;border-color:#47514a}#animalList .x{background:#313a33;color:inherit}
#animalList .grid button{background:#262c27;color:inherit;border-color:#39413a}#animalList .grid button:hover,#animalList .grid button:focus{background:#2f3b2b;border-color:#8dbb6e}
#animalList h3,#animalList .grid small,#animalList .none{color:#a3a896}}`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// the groups: animaJS's own names of its packs, in the order of the list
function groups(list) {
  const out = new Map();
  for (const a of list) {
    const g = a.list || animalPacks[a.pack] || a.group; // the small ones have groups of their own (js/anim/insect-list.js)
    if (!out.has(g)) out.set(g, []);
    out.get(g).push(a);
  }
  return out;
}

let open = null;
export function openAnimalList({ chosen = null, pick, cancel } = {}) {
  open?.close(false);
  if (!document.getElementById('animalListCss')) {
    const s = document.createElement('style');
    s.id = 'animalListCss';
    s.textContent = CSS;
    document.head.append(s);
  }
  const root = document.createElement('div');
  root.id = 'animalList';
  root.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="Choose an animal">
    <header><b>Choose an animal</b><input type="search" placeholder="Search ${ANIMALS.length} animals: horse, fox, deer…" aria-label="Search the animals"><button class="x" aria-label="Close">✕</button></header>
    <div class="list"></div></div>`;
  document.body.append(root);
  const input = root.querySelector('input'),
    box = root.querySelector('.list');
  const draw = () => {
    const q = input.value.trim().toLowerCase(),
      hit = q
        ? ANIMALS.filter((a) =>
            (a.name + ' ' + (a.latin || '') + ' ' + a.key + ' ' + (a.list || animalPacks[a.pack] || ''))
              .toLowerCase()
              .includes(q),
          )
        : ANIMALS;
    box.innerHTML = hit.length
      ? [...groups(hit)]
          .map(
            ([g, as]) =>
              `<h3>${esc(g)}</h3><div class="grid">${as
                .map(
                  (a) =>
                    `<button data-key="${esc(a.key)}" aria-checked="${a.key === chosen}">${esc(a.name)}${a.latin ? `<small>${esc(a.latin)}</small>` : ''}</button>`,
                )
                .join('')}</div>`,
          )
          .join('')
      : `<div class="none">No animal is called that.</div>`;
  };
  const close = (picked) => {
    if (open !== me) return;
    open = null;
    root.remove();
    removeEventListener('keydown', key, true);
    if (!picked) cancel?.();
  };
  const take = (k) => {
    close(true);
    pick?.(k);
  };
  const buttons = () => [...box.querySelectorAll('button')];
  function key(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close(false);
    } else if (e.key === 'Enter' && e.target === input) {
      e.preventDefault();
      const b = buttons()[0];
      if (b) take(b.dataset.key);
    } else if (/^Arrow(Down|Up|Left|Right)$/.test(e.key)) {
      const bs = buttons(),
        i = bs.indexOf(document.activeElement),
        cols = Math.max(1, Math.round(box.clientWidth / 176)),
        step = { ArrowDown: cols, ArrowUp: -cols, ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (e.target === input && e.key !== 'ArrowDown') return;
      e.preventDefault();
      bs[Math.max(0, Math.min(bs.length - 1, i < 0 ? 0 : i + step))]?.focus();
    }
    e.stopImmediatePropagation(); // nothing of the game hears the keys while the list is open (not even Esc for Pause)
  }
  const me = { close };
  open = me;
  draw();
  input.addEventListener('input', draw);
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-key]');
    if (b) take(b.dataset.key);
  });
  root.querySelector('.x').onclick = () => close(false);
  root.addEventListener('pointerdown', (e) => {
    if (e.target === root) close(false);
  });
  addEventListener('keydown', key, true);
  if (!matchMedia('(pointer: coarse)').matches) input.focus();
  box.querySelector('[aria-checked=true]')?.scrollIntoView({ block: 'center' });
  return me;
}
