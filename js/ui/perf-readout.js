// ?perf=1: what a frame costs, in a corner. GPU time is the median of the last 1.5 s (js/render/quality.js).
import { ctx } from '../ctx.js';
import { quality, rendererName } from '../render/quality.js';
import { onFrame, ORDER } from '../loop.js';
import { stage } from '../render/stage.js';

export function initPerf() {
  const el = document.createElement('pre');
  el.id = 'perf';
  document.body.append(el);
  const info = ctx.renderer.info,
    draw = stage.render;
  info.autoReset = false; // count every pass of a frame, not only the last
  let calls = 0,
    tris = 0,
    cpu = 0,
    since = 1;
  stage.render = function () {
    const t = performance.now();
    info.reset();
    draw.call(stage);
    calls = info.render.calls;
    tris = info.render.triangles;
    cpu += (performance.now() - t - cpu) * 0.1;
  };
  const ms = (v) => (v == null ? '   –' : v.toFixed(1).padStart(4));
  onFrame(
    'perf',
    (dt) => {
      if ((since += dt) < 0.4) return;
      since = 0;
      const t = quality.timing,
        cv = ctx.renderer.domElement;
      el.textContent = `gpu   ${ms(t?.gpu)} ms   frame ${ms(t?.frame)} ms   late ${t ? Math.round(t.late * 100) : 0}%
draw  ${ms(cpu)} ms   calls ${calls}   triangles ${(tris / 1e6).toFixed(2)} M
${quality.tier}${quality.auto ? ' (auto)' : ''}   ${cv.width}x${cv.height} (scale ${quality.scale.toFixed(2)})
${rendererName()
  .replace(/^ANGLE \(|\)$/g, '')
  .split(' Direct3D')[0]
  .slice(0, 46)}`;
    },
    ORDER.hud,
  );
}
