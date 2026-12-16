// The top bar (layer buttons, Site, Estimates) and the panel's tabs and fold button.
import { ctx } from '../ctx.js';
import { $ } from './dom.js';
import { disarm } from './palette.js';
import { renderPanel } from './panels/index.js';
import { drawSelection } from '../design/selection.js';
import { homeView } from '../render/views.js';
import { showPhoto } from '../world/terrain.js';
import { showCloud } from '../world/cloud.js';
import { CLASSIC, NEW } from './flags.js';

// a button that switches one layer (ctx.view[key]) on and off
function layerButton(id, key, apply) {
  $(id).onclick = () => {
    const on = (ctx.view[key] = !ctx.view[key]);
    $(id).classList.toggle('on', on);
    apply(on);
  };
}

// folds the panel to its tab strip, or opens it
export function foldPanel(folded) {
  $('panel').classList.toggle('min', folded);
  document.body.classList.toggle('pmin', folded);
  if (CLASSIC.value) $('bMin').textContent = folded ? '▴' : '▾';
  else {
    $('bMin').innerHTML = NEW.foldIcon(folded);
    $('bMin').setAttribute('aria-expanded', !folded);
  }
}

// A phone starts with the panel folded, so that the place is what you see. Something you pick opens it, unless you have
// folded it yourself.
let foldedByHand = false;
export function peekPanel() {
  if (!CLASSIC.value && NEW.smallScreen() && !foldedByHand && $('panel').classList.contains('min')) foldPanel(false);
}

export function initTopbar() {
  if (!CLASSIC.value) foldPanel(NEW.smallScreen());
  layerButton('bImg', 'img', showPhoto);
  layerButton('bGrass', 'grass', (on) => ctx.foliage.setVisible(on));
  if (!CLASSIC.value) {
    ctx.view.cloud = ctx.view.marks = false;
  }
  layerButton('bCloud', 'cloud', showCloud);
  layerButton('bHam', CLASSIC.value ? 'ham' : 'marks', (on) => {
    if (CLASSIC.value) {
      ctx.hamGroup.visible = on;
      drawSelection();
    }
  }); // today the trunks are always there; the button shows their rings and lines
  $('bHome').onclick = () => {
    ctx.sel = { trees: [], comp: null, obs: null, course: null };
    disarm();
    homeView();
    drawSelection();
    ctx.tab = 'tree';
    renderPanel();
  };
  $('bWarn').onclick = () => $('warnbar').classList.toggle('open');
  $('warnClose').onclick = (e) => {
    e.preventDefault();
    $('warnbar').classList.remove('open');
  };
  for (const b of $('tabs').querySelectorAll('button[data-tab]'))
    b.onclick = () => {
      if (!CLASSIC.value && ctx.tab === b.dataset.tab && !$('panel').classList.contains('min')) {
        foldedByHand = true;
        foldPanel(true);
        return;
      }
      ctx.tab = b.dataset.tab;
      foldedByHand = false;
      foldPanel(false);
      renderPanel();
    };
  $('bMin').onclick = () => {
    foldedByHand = !$('panel').classList.contains('min');
    foldPanel(foldedByHand);
  };
}
