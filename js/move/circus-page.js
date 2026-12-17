// The circus in the page: puts it up where there is one (js/move/circus.js CIRCUSES) when that place is open, takes it down again,
// moves its bars, beds and nets with him, and says once how each thing is used. Importing this file is all it takes (js/new.js).
// What it looks like is only fetched where there is one (js/world/circus-look.js).
//   circusSpot('board' | 'tramp' | 'giant' | 'wire')   → a Vector3 to warp to (js/ui/spawn-spots.js), or null
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { touchDevice } from '../render/quality.js';
import { circusFor } from './circus.js';

export const CIRCUS = { now: null }; // { C, site, rules, look } of the place that is open
let seen = null;
const told = new Set();

function put(m, site) {
  take();
  seen = site;
  const C = site.groundAtWorld && circusFor(site.name, site.groundAtWorld);
  if (!C) return;
  const me = (CIRCUS.now = { C, site, rules: m.rules, look: null });
  site.extra = C.extra;
  m.rules.circus = C;
  m.world.made = null;
  m.dirtyFlag = true; // its ropes, ladders and wire join the world at the next rebuild
  import('../world/circus-look.js')
    .then((L) => {
      if (CIRCUS.now !== me) return;
      me.look = new L.CircusLook(C);
      ctx.scene.add(me.look.group);
    })
    .catch((e) => console.warn('the circus could not be drawn: ' + e.message));
}
function take() {
  const me = CIRCUS.now;
  CIRCUS.now = null;
  if (!me) return;
  me.look?.dispose();
  if (me.site.extra === me.C.extra) me.site.extra = null;
  if (me.rules.circus === me.C) me.rules.circus = null;
}
// where to warp to
export function circusSpot(kind) {
  const C = CIRCUS.now?.C;
  if (!C) return null;
  if (kind === 'board') return new THREE.Vector3(C.board.x, C.board.y + 0.1, C.board.z + 0.25);
  if (kind === 'tramp') {
    const B = C.tramps[0];
    return new THREE.Vector3(B.cx, B.level + 0.1, B.cz);
  }
  if (kind === 'giant') return C.giant.top.clone().setY(C.floorAt(C.giant.top.x, C.giant.top.z - 0.4, 99) + 0.1);
  if (kind === 'wire') return C.wire.P1.clone().add(new THREE.Vector3(0, 0.1, -0.4));
  return null;
}
// said when it is of use, and once each
function tell(m, b, C) {
  const touch = touchDevice(),
    say = (k, text, ms = 5200) => {
      if (told.has(k)) return;
      told.add(k);
      m.say(text, ms);
    };
  const near = (x, z, r) => Math.hypot(b.pos.x - x, b.pos.z - z) < r;
  if (b.state === 'swing' && b.swing.s.compId === 'circus-fly')
    say(
      'fly',
      touch
        ? 'Hold Pump to swing higher. Let go near the top, tap 1 or 2 for a flip, and the catch bar takes your hands'
        : 'Hold Space to swing higher. E lets go near the top, 1 or 2 flips, and the catch bar takes your hands',
    );
  else if (b.state === 'swing' && b.swing.s.compId === 'circus-giant')
    say(
      'giant',
      touch
        ? 'Hold Pump through the bottom: higher and higher. Let go at the top, flip, land on the mats'
        : 'Hold Space through the bottom: higher and higher. E lets go at the top, 1 to 4 flip, land on the mats',
    );
  else if (b.bounce?.B.push)
    say(
      'tramp',
      touch
        ? 'Tap Jump at the bottom of each bounce to go higher. Crouch stops. 1 to 4 flip in the air'
        : 'Space at the bottom of each bounce to go higher. C stops. 1 to 4 flip in the air',
    );
  else if (b.state === 'line' && b.surf?.compId === 'circus-wire')
    say('wire', 'The tightrope: slow and steady. There is a net under you', 3600);
  else if (b.state === 'climb' && b.climb?.t?.silks)
    say(
      'silks',
      touch ? 'Up the silks. Jump lets go into the mat' : 'Up the silks with W. Space lets go into the mat',
      3600,
    );
  else if (FOOTED_NEAR(b) && near(C.board.x, C.board.z, 1.2) && Math.abs(b.pos.y - C.board.y) < 0.4)
    say('board', touch ? 'Grab takes the fly bar' : 'E takes the fly bar', 3200);
}
const FOOTED_NEAR = (b) => b.state === 'ground' || b.state === 'crawl';

const H1 = new THREE.Vector3();
onFrame(
  'circus',
  (dt) => {
    const m = ctx.mover,
      site = ctx.site;
    if (!m?.rules || !site) return;
    if (site !== seen) put(m, site);
    const me = CIRCUS.now;
    if (!me) return;
    if (m.rules !== me.rules) {
      me.rules = m.rules;
      m.rules.circus = me.C;
    }
    const b = m.on ? m.body : null;
    let hands = null;
    if (b?.state === 'swing') {
      const S = b.swing.sim,
        P = S.P[S.B[0]];
      hands = { id: b.swing.s.compId, p: b.swing.geo.W(P.x, P.y, H1) };
    }
    me.look?.frame(m.paused ? 0 : Math.min(dt, 0.1), b, hands, ctx.camera.position);
    if (b && !m.paused) tell(m, b, me.C);
  },
  ORDER.body - 1, // before the body steps: from the first tick on it is there
);
