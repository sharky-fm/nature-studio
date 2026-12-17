// Design mode and Move mode: making the Mover (js/move.js, the body you control) and switching between the two.
import { ctx } from '../ctx.js';
import { $, toast } from './dom.js';
import { clearHover } from './pick-hover.js';
import { disarm } from './palette.js';
import * as THREE from 'three';
import { renderPanel } from './panels/index.js';
import { foldPanel } from './topbar.js';
import { Mover } from '../move.js';
import { onFrame, ORDER } from '../loop.js';
import { clamp, esc } from '../util.js';
import { CLASSIC, NEW } from './flags.js';
import { commit } from '../design/edits.js';
import { highlightGate, makeCourseNow, playDemo } from '../design/parkour-edit.js';
import { modelOf } from '../world/trees.js';

export function createMover() {
  ctx.mover = new Mover({
    scene: ctx.scene,
    camera: ctx.camera,
    controls: ctx.controls,
    renderer: ctx.renderer,
    site: () => ctx.site,
    design: () => ctx.design,
    evals: ctx.evals,
    compGroup: () => ctx.compGroup,
    terrain: () => ctx.terrainMesh,
    modelOf,
    commit,
    esc,
    toast: (t) => {
      if (CLASSIC.value || !/Finished in/.test(t)) toast(t, 5000);
    }, // the finish has its own card on the play screen
    onPanel: () => {
      if (ctx.tab !== 'move') return;
      if (CLASSIC.value) renderPanel();
      else NEW.refreshOptions();
    },
    highlightGate,
    demo: playDemo,
    makeCourse: makeCourseNow,
  });
  onFrame(
    'body',
    (dt) => {
      // not while another place is being opened: his ground is half there, and he would fall without end
      if (ctx.mode === 'move' && ctx.site.opened && !ctx.manualTicks && (CLASSIC.value || !ctx.mover.paused))
        ctx.mover.tick(dt);
    },
    ORDER.body,
  );
  $('bMode').onclick = () => setMode(ctx.mode === 'move' ? 'design' : 'move');
}

// The body stands where you were looking, so that Move mode starts with moving and not with a question.
function standReady() {
  const m = ctx.mover;
  for (const o of [m.marker, m.effects?.ropeRing]) if (o) NEW.setLayer(o, 'none'); // no rings on the play screen: the prompt says what can be done
  if (m.body) return;
  const S = ctx.site.start;
  if (S) {
    ctx.camera.position.set(2 * S.x - S.look[0], S.look[1], 2 * S.z - S.look[2]);
    m.dropAt(new THREE.Vector3(S.x, ctx.site.groundAtWorld(S.x, S.z) + 0.3, S.z));
    m.rig.chase?.lookUp(-0.1);
    return;
  } // a place with a first view of its own
  const t = ctx.controls.target,
    B = ctx.site.bounds,
    x = clamp(t.x, B.x0 + 4, B.x1 - 4),
    z = clamp(t.z, B.z0 + 4, B.z1 - 4);
  m.dropAt(new THREE.Vector3(x, ctx.site.groundAtWorld(x, z) + 0.3, z));
}

export function setMode(m) {
  if (m === ctx.mode) return;
  ctx.mode = m;
  document.body.classList.toggle('move', m === 'move');
  if (CLASSIC.value) $('bMode').innerHTML = m === 'move' ? '← Design' : '▶ Move &amp; Play';
  $('bMode').classList.toggle('playbtn', m !== 'move');
  $('bMode').classList.toggle('pri', m === 'move');
  $('tabMove').style.display = m === 'move' ? '' : 'none';
  $('navHelpCard').classList.remove('open');
  clearHover();
  if (m === 'move') {
    disarm();
    ctx.pairPick = false;
    ctx.moveMode = null;
    ctx.tab = 'move';
    ctx.controls.setNavMode('orbit');
    ctx.mover.enable();
    if (!CLASSIC.value) {
      $('toast').style.display = 'none';
      standReady();
      NEW.firstHelp();
      return;
    }
    if (innerWidth < 820) foldPanel(true);
  } else {
    if (!CLASSIC.value) {
      NEW.closeOptions();
      ctx.mover.paused = false;
      NEW.leaveIntro();
    }
    const bodyPos = ctx.mover.body ? ctx.mover.body.pos.clone() : null;
    ctx.mover.disable();
    ctx.controls.setNavMode('earth');
    if (bodyPos && !ctx.SELFTEST) {
      // Smoothly pull back to an inviting 3D overlook right above where you were standing!
      const dir = ctx.camera.position.clone().sub(bodyPos).setY(0);
      if (dir.lengthSq() < 0.2) dir.set(0.6, 0, 0.8);
      dir.normalize();
      ctx.controls.flyTo({
        target: bodyPos.clone().add(new THREE.Vector3(0, 1.5, 0)),
        position: bodyPos
          .clone()
          .addScaledVector(dir, 18)
          .add(new THREE.Vector3(0, 11, 0)),
        duration: 0.5,
      });
    }
    ctx.tab = ctx.sel.comp ? 'item' : 'tree';
  }
  renderPanel();
}
