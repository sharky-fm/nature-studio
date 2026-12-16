// Grass, ferns and stones around the camera (js/foliage.js), and the Grass button.
import { ctx } from '../ctx.js';
import { ForestFoliage, createGroundDetailTexture } from '../foliage.js';
import { CLASSIC, Q } from '../ui/flags.js';
import { onFrame, ORDER } from '../loop.js';

export async function createGroundCover() {
  ctx.view.grass = Q.get('grass') !== '0';
  if (CLASSIC.value) {
    ctx.groundDetailTex = createGroundDetailTexture();
    ctx.foliage = new ForestFoliage({ lightMode: ctx.SELFTEST });
  } else ctx.foliage = await new (await import('./forest-floor.js')).ForestFloor({ lightMode: ctx.SELFTEST }).load();
  ctx.foliage.setVisible(ctx.view.grass);
  ctx.scene.add(ctx.foliage.group);
  onFrame(
    'ground cover',
    (dt) => {
      const focus = ctx.mode === 'move' && ctx.mover.body ? ctx.mover.body.pos : ctx.controls.target;
      ctx.foliage.update(focus, ctx.camera.position, dt);
    },
    ORDER.world,
  );
}
