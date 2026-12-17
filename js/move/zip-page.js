// The zip line's trolley in the page: while he rides one (js/move/zip.js), a trolley runs on the cable over him and a lanyard
// goes down to his hands. Importing this file is all it takes (js/new.js); the cable itself is drawn with the design.
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { mat } from '../render/materials.js';

let rig = null;
function make() {
  const g = new THREE.Group(),
    wheel = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 6, 14), mat('steel')),
    plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.24), mat('steel')),
    strap = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 5, 1, true).translate(0, -0.5, 0), mat('sling')),
    handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.42, 8).rotateZ(Math.PI / 2), mat('steel'));
  wheel.position.y = 0.0;
  plate.position.y = -0.07;
  g.add(wheel, plate, strap, handle);
  g.name = 'zip trolley';
  ctx.scene.add(g);
  return { g, strap, handle };
}
const D = new THREE.Vector3();
onFrame(
  'zip trolley',
  () => {
    const m = ctx.mover,
      b = m?.on ? m.body : null,
      Z = b?.state === 'zip' ? b.zip : null;
    if (!Z) {
      if (rig) rig.g.visible = false;
      return;
    }
    rig ||= make();
    const C = Z.z.cable,
      top = Z.top;
    rig.g.visible = true;
    rig.g.position.copy(top);
    D.copy(C.dir);
    rig.g.rotation.set(0, Math.atan2(D.x, D.z), 0);
    // the lanyard: from the trolley down to where his hands are, swung with him
    const down = 0.42;
    rig.strap.scale.set(1, down, 1);
    rig.strap.rotation.set(Z.sw, 0, 0);
    rig.handle.position.set(0, -Math.cos(Z.sw) * down, -Math.sin(Z.sw) * down);
  },
  ORDER.body + 1,
);
