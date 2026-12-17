// Tab About (ℹ): what this is, the model settings, the rows registered in js/ui/flags.js, and help.
import * as TH from '../../th-model.js';
import { PUBLIC } from '../../public.js';
import { esc } from '../../util.js';
import { ctx } from '../../ctx.js';
import { $ } from '../dom.js';
import { CLASSIC, NEW, hasFlagRows, renderFlagRows } from '../flags.js';
import { applySettings, commit } from '../../design/edits.js';
import { refreshTrees } from '../../world/trees.js';
import { rebuildAll } from '../../design/components.js';

export function renderAboutTab(body) {
  body.innerHTML = !CLASSIC.value
    ? NEW.aboutView()
    : `<h2>ℹ Nature Studio v0</h2>
    <p>One place to look at a real landscape and design in it: LiDAR terrain and trees from <b>Tree Finder</b>, the gentle-design generators and tree-respect score from <b>Treehouse Lab</b>, and rope-swing physics from <b>Swing Lab</b>. Built 2026-11-17 for the nature-architecture desk.</p>
    <p class="warn">⚠ Nothing here is an engineering sign-off. Trunk sizes on scan trees are guessed from the crown (set a measured DBH on the tree to fix that); the wood strengths are recalled from the USDA Wood Handbook and unchecked; limbs beyond the one or two the LiDAR found are modelled guesses (grey). Decay and hidden defects, the real failure modes, are invisible to all of this. Where to build stays your call.</p>
    <h3>Model settings <span class="dim">(saved with the design)</span></h3>
    <div class="ctl"><span>Wood (species unknown)</span><select id="swood">${Object.entries(TH.WOOD)
      .map(
        ([k, w]) =>
          `<option value="${k}" ${TH.settings.wood === k ? 'selected' : ''}>${esc(w.name)} · ${w.mor} MPa</option>`,
      )
      .join('')}</select><span></span></div>
    <div class="ctl"><span>Safety factor</span><input type="range" id="ssf" min="2" max="8" step="0.5" value="${TH.settings.sf}"><span id="ssfv">${TH.settings.sf}</span></div><div id="flagRows"></div>
    <h3>Google Earth Controls</h3>
    <ul class="dim">
      <li><b>Left-drag (or 1 finger):</b> grab the terrain and pan smoothly across the park.</li>
      <li><b>Right-drag, Middle-drag, or Shift + Left-drag:</b> orbit &amp; tilt around the point under your cursor. (Or click <b>Pan / Orbit</b> in the bottom-right nav widget to swap left-drag.)</li>
      <li><b>Scroll wheel / pinch:</b> smooth zoom right toward your cursor.</li>
      <li><b>Double-click terrain:</b> fly smoothly closer (Alt + double-click zooms out).</li>
      <li><b>Two-finger touch:</b> pinch to zoom, twist to rotate heading, drag up/down to tilt.</li>
      <li><b>Keyboard:</b> WASD / Arrows glide (Shift faster), Q/E rotate, T/G tilt, +/- zoom, N North-up, Space 2D/3D, H whole site.</li>
    </ul>
    <h3>Designing &amp; Playing</h3>
    <ul class="dim"><li>Click a tree for its facts, or pick a structure in the bottom dock and click tree(s) to place it.</li><li>Hover a second tree to see the live span distance; press <b>R</b> while placing an obstacle to rotate it.</li><li>Click <b>Stand &amp; test in Move</b> on any structure or swing to jump right onto it in Move mode.</li></ul>
    <p class="dim">Data: ${esc(ctx.site.park.source)}, generated ${esc(ctx.site.park.generated)}. ${PUBLIC ? 'Imagery: USDA NAIP, public domain.' : 'Imagery © Esri, Maxar, Earthstar Geographics.'}</p>`;
  if (hasFlagRows('settings')) {
    $('flagRows').innerHTML = CLASSIC.value
      ? '<h3>View settings <span class="dim">(on this device)</span></h3><div></div>'
      : '<h3>Picture <small>on this device</small></h3><div></div>';
    renderFlagRows($('flagRows').lastChild, 'settings');
  } else $('flagRows').remove();
  $('swood').onchange = () => {
    ctx.design.settings.wood = $('swood').value;
    applySettings();
    refreshTrees();
    rebuildAll();
    commit();
  };
  $('ssf').oninput = () => {
    $('ssfv').textContent = $('ssf').value;
  };
  $('ssf').onchange = () => {
    ctx.design.settings.sf = +$('ssf').value;
    applySettings();
    rebuildAll();
    commit();
  };
}
