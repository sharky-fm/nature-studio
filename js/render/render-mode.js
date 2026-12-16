// Render mode (?render=overview,eye,...): pictures and scores for Eco's design loop, then nothing else.
import { ctx } from '../ctx.js';
import { CLASSIC, Q } from '../ui/flags.js';
import { runFrameWork } from '../loop.js';
import { stage } from './stage.js';
import { setPictureCloud } from '../world/cloud.js';
import { designBox, frameView } from './views.js';
import * as THREE from 'three';
import { labelSprite } from '../ui/labels.js';

import { evalComp } from '../design/components.js';
import * as DC from '../design-core.js';
import { $ } from '../ui/dom.js';

// ?render=<views>[&design=designs/…json][&img=0][&ids=0][&scores=0][&cloud=0]: render each view, put PNGs + scores into <pre id="renders"> (tests/render.mjs reads it)
export async function renderViews() {
  const out = { ok: false, site: ctx.site.name, design: ctx.design.name, views: [], scores: [], notes: [] };
  try {
    if (ctx.imageryReady) {
      const t0 = performance.now();
      await Promise.race([ctx.imageryReady, new Promise((r) => setTimeout(r, 25000))]);
      out.imagery =
        ctx.terrainMesh.material === ctx.terrainMesh.userData.imgMat ? 'aerial photo' : 'no photo (tiles did not load)';
      out.imageryMs = Math.round(performance.now() - t0);
    } else out.imagery = 'off';
    if (Q.get('cloud') === '0' && ctx.cloudPts) ctx.cloudPts.visible = false;
    const showIds = Q.get('ids') !== '0',
      idSprites = [];
    if (Q.get('scores') === '0')
      for (const g of ctx.compGroup.children)
        g.traverse((o) => {
          if (o.isSprite) o.visible = false;
        });
    if (showIds || Q.get('ranks') === '0' || Q.get('scores') === '0')
      for (const r of ctx.site.trees.values())
        r.group?.traverse((o) => {
          if (o.isSprite) o.visible = false;
        });
    if (showIds) {
      // tree ids (the ids the CLI uses) on the trees in and around the design
      const ctr = designBox().getCenter(new THREE.Vector3()),
        used = new Set(ctx.design.components.flatMap((c) => c.trees));
      for (const r of ctx.site.trees.values()) {
        if (!used.has(r.id) && Math.hypot(r.pos.x - ctr.x, r.pos.z - ctr.z) > 16) continue;
        const sp = labelSprite(r.id, used.has(r.id) ? '#ffd27a' : '#cfe8d0', 256);
        sp.position.copy(r.pos).add(new THREE.Vector3(0, r.kind === 'trunk' ? 3.2 : Math.min(r.H, 9) + 0.8, 0));
        sp.scale.set(2.6, 1.3, 1);
        ctx.scene.add(sp);
        idSprites.push(sp);
      }
    }
    const specs = [];
    for (const x of ctx.RENDER.split(',')
      .map((y) => y.trim())
      .filter(Boolean)) {
      if (/^[-\d.]/.test(x) && specs.length) specs[specs.length - 1] += ',' + x;
      else specs.push(x);
    } // "pos:1,2,3" keeps its commas
    for (const v of specs.slice(0, 8)) {
      const info = frameView(v);
      if (!CLASSIC.value) {
        await ctx.forestReady;
        runFrameWork();
      } // the sun, the air, the plants and the trees for this camera
      setPictureCloud();
      stage.render();
      out.views.push({
        name: v,
        ...info,
        w: ctx.renderer.domElement.width,
        h: ctx.renderer.domElement.height,
        png: ctx.renderer.domElement.toDataURL('image/png'),
      });
    }
    const evs = new Map(ctx.design.components.map((c) => [c.id, ctx.evals.get(c.id) || evalComp(c)]));
    out.scores = ctx.design.components.map((c) => DC.evalSummary(c, evs.get(c.id)));
    out.notes = DC.designNotes(ctx.site, ctx.design, evs);
    out.ok = out.views.length > 0;
  } catch (err) {
    out.error = String((err && err.stack) || err);
  }
  out.errlog = $('errlog').textContent;
  const pre = document.createElement('pre');
  pre.id = 'renders';
  pre.style.display = 'none';
  pre.textContent = JSON.stringify(out);
  document.body.appendChild(pre);
  document.title = 'RENDER ' + (out.ok ? 'OK' : 'FAIL');
}
