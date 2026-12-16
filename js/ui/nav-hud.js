// The map controls at the bottom right (compass, 2D/3D, zoom) and the scale bar.
import { ctx } from '../ctx.js';
import { $, toast } from './dom.js';
import { onFrame, ORDER } from '../loop.js';
import { clamp } from '../util.js';
import { CLASSIC } from './flags.js';
import { ICONS } from '../icons.js';

function updateNavHud() {
  if (ctx.mode !== 'design') return;
  const heading = ctx.controls.getHeading();
  const tilt = ctx.controls.getTilt();
  const cSvg = $('compassSvg');
  if (cSvg) cSvg.style.transform = `rotate(${(-heading).toFixed(1)}deg)`;
  const b23 = $('nav2d3d');
  if (b23) {
    const to = tilt < 16 ? '3D' : '2D';
    if (b23.textContent !== to) b23.textContent = to;
  }
  // Dynamic Google Earth scale bar
  const mpp = ctx.controls.getMetersPerPixel();
  const targetM = mpp * 82;
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
  let best = steps[0];
  for (const s of steps) {
    if (s <= targetM * 1.35) best = s;
  }
  const px = clamp(best / Math.max(1e-4, mpp), 36, 130);
  $('scaleLine').style.width = `${Math.round(px)}px`;
  $('scaleLbl').textContent = `${best} m`;
  const alt = ctx.site?.groundAtWorld
    ? Math.max(0, ctx.camera.position.y - ctx.site.groundAtWorld(ctx.camera.position.x, ctx.camera.position.z))
    : ctx.camera.position.y;
  const elevTxt = ctx.hoverInfo.groundElev != null ? ` · Ground ${Math.round(ctx.hoverInfo.groundElev)} m` : '';
  $('scaleInfo').textContent = CLASSIC.value
    ? `Alt ${Math.round(alt)} m${elevTxt}`
    : `${Math.round(alt)} m above ground`;
}

export function initNavHud() {
  const c = ctx.controls;
  $('navCompass').onclick = () => c.resetNorth();
  $('nav2d3d').onclick = () => c.toggle2D3D();
  $('navTool').onclick = () => {
    const next = c.toolMode === 'pan' ? 'orbit' : 'pan';
    c.setToolMode(next);
    if (CLASSIC.value) $('navTool').textContent = next === 'pan' ? 'Pan' : 'Orbit';
    else {
      $('navTool').innerHTML = next === 'pan' ? ICONS.hand : ICONS.orbit;
      $('navTool').title = next === 'pan' ? 'A drag moves the ground' : 'A drag turns the view';
    }
    $('navTool').classList.toggle('on', next === 'orbit');
    if (!CLASSIC.value) toast(next === 'pan' ? 'A drag moves the ground' : 'A drag turns and tilts the view', 2400);
    else
      toast(
        next === 'pan'
          ? 'Left-drag: Pan terrain (Google Earth) · Right/Shift-drag: Orbit'
          : 'Left-drag: Orbit & tilt · Right-drag: Orbit',
        2400,
      );
  };
  $('navZoomIn').onclick = () => c.zoomStep(0.62);
  $('navZoomOut').onclick = () => c.zoomStep(1.62);
  $('navHelp').onclick = () => $('navHelpCard').classList.toggle('open');
  let since = 0;
  onFrame(
    'nav hud',
    (dt) => {
      if ((since += dt) > 0.08) {
        since = 0;
        updateNavHud();
      }
    },
    ORDER.hud,
  );
}
