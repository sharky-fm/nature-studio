// The panel: which tab is open, and drawing it. Each tab is one file that fills `body` from ctx.
import { $ } from '../dom.js';
import { ctx } from '../../ctx.js';
import { renderTreeTab } from './tree.js';
import { renderItemTab } from './item.js';
import { renderSceneTab } from './scene.js';
import { renderDesignsTab } from './designs.js';
import { renderAboutTab } from './about.js';
import { CLASSIC, NEW } from '../flags.js';

export function renderPanel() {
  for (const b of $('tabs').querySelectorAll('button[data-tab]')) b.classList.toggle('on', b.dataset.tab === ctx.tab);
  const body = $('pbody');
  if (!ctx.site?.trees) {
    body.innerHTML = '';
    return;
  }
  ({
    tree: renderTreeTab,
    item: renderItemTab,
    scene: renderSceneTab,
    designs: renderDesignsTab,
    about: renderAboutTab,
    move: (b) => ctx.mover.renderPanel(b),
  })[ctx.tab](body);
  if (!CLASSIC.value) NEW.panelDrawn(body);
}
