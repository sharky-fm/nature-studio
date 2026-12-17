// What can be walked on in a design, from its JSON and the design logic alone (js/design-core.js evalComp), without any
// drawing: the same floors, lines and nets that js/design/draw.js leaves in userData.walk and userData.span.
// Pure; runs in node. tests/move-world.test.mjs holds the two together within 1 mm.
// What of it is in the way (walls, rails, undersides) is in js/move/blockers.js.
import * as THREE from 'three';
import * as TH from '../th-model.js';
import { wayHeight } from '../treehouse/ways.js';

export const FLOOR_TOP = 0.025; // m: the planks' upper side above the deck's own height (draw.js: userData.walk.top)
const UP = new THREE.Vector3(0, 1, 0);

export const attachPos = (a) => (a.limb ? TH.limbRestWorld(a.limb, a.i) : TH.trunkWorld(a.tree, a.y, a.th ?? 0, 0.03)); // as js/design/parts.js
function floor(compId, center, yaw, w, l) {
  const inv = new THREE.Matrix4()
    .compose(center, new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(1, 1, 1))
    .invert();
  return { kind: 'floor', compId, w, l, y: center.y + FLOOR_TOP, inv, center: center.clone(), yaw };
}

// one component and its evaluation → its surfaces (as js/move/world.js wants them)
export function walkables(c, ev) {
  if (!ev || ev.error || ev.o.nofit) return [];
  if (ev.way) return ev.way.surfs; // stairs and slides (js/treehouse/ways.js): ramps and the turns of a spiral
  const { o, A, B } = ev,
    p = c.params,
    root = A.root.position;
  if (c.type === 'platform' || c.type === 'cabin' || c.type === 'deck') {
    const two = B && c.type !== 'platform'; // between the two trees, at the first one's height
    const center = two ? root.clone().lerp(B.root.position, 0.5) : root.clone();
    center.y = root.y + p.y;
    const dx = two ? B.root.position.x - root.x : 0,
      dz = two ? B.root.position.z - root.z : 0,
      az = Math.atan2(dx, dz); // not A.spec.partner: a later item on the same tree may have changed that
    const rails = railStyles(p);
    if (c.type === 'deck')
      return [{ ...floor(c.id, center, az, p.w, Math.hypot(dx, dz) + 1.2), deck: true, ...(rails && { rails }) }];
    const f = floor(c.id, center, two ? az + Math.PI / 2 : (p.rotDeg * Math.PI) / 180, p.w, p.l);
    if (rails) f.rails = rails;
    return [f];
  }
  if (c.type === 'bridge' || c.type === 'net') {
    const [P1, P2] = o.attach.map(attachPos),
      along = new THREE.Vector3(P2.x - P1.x, 0, P2.z - P1.z),
      len = along.length();
    if (len <= 0.3) return [];
    along.multiplyScalar(1 / len);
    const net = c.type === 'net';
    return [
      {
        kind: 'span',
        compId: c.id,
        P1,
        P2,
        sag: (p.sagPct / 100) * P1.distanceTo(P2),
        half: net ? p.width / 2 : SPAN_HALF[p.style] || 0.42,
        net,
        along,
        side: new THREE.Vector3(-along.z, 0, along.x),
        len,
      },
    ];
  }
  return [];
}

// how wide what one walks on is, either side of the line, by the kind of bridge (js/scene-format.js BRIDGES)
export const SPAN_HALF = { planks: 0.42, beam: 0.16, wire: 0.07 };
// The rail of each edge of a floor, in the order of js/move/blockers.js railRuns (z-, x+, z+, x-), or null when all are as before
export function railStyles(p) {
  if (!p.rail && !p.railFront && !p.railRight && !p.railBack && !p.railLeft) return null;
  const all = p.rail || 'wood',
    one = (k) => (p[k] && p[k] !== 'same' ? p[k] : all);
  return [one('railBack'), one('railRight'), one('railFront'), one('railLeft')];
}

// height of a floor or span at (x, z), or null beside it
const AT = new THREE.Vector3();
export function heightOn(s, x, z) {
  if (s.kind === 'ramp' || s.kind === 'helix') return wayHeight(s, x, z);
  if (s.kind === 'floor') {
    const v = AT.set(x, s.y, z).applyMatrix4(s.inv);
    return Math.abs(v.x) <= s.w / 2 + 0.05 && Math.abs(v.z) <= s.l / 2 + 0.05 ? s.y : null;
  }
  const dx = x - s.P1.x,
    dz = z - s.P1.z,
    u = (dx * s.along.x + dz * s.along.z) / s.len;
  if (u < 0 || u > 1) return null;
  const off = dx * s.side.x + dz * s.side.z,
    taper = s.net ? Math.min(1, 4 * u * (1 - u) * 1.6 + 0.08) : 1;
  if (Math.abs(off) > s.half * taper + 0.15) return null;
  return spanY(s, u, off);
}
export function spanY(s, u, off) {
  let y = s.P1.y + (s.P2.y - s.P1.y) * u - s.sag * 4 * u * (1 - u);
  if (s.net) y -= 0.15 * Math.sin(Math.PI * u) * (1 - Math.min(1, Math.abs(off) / s.half));
  return y;
}
