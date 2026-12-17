// The wind tunnel in the page: puts it up where there is one (js/move/tunnel.js TUNNELS) when that place is open, takes it down again, turns its fan, lets it
// be heard, and says once how one flies. Importing this file is all it takes (js/new.js). What it looks like is only fetched where there is one.
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { sound } from '../audio.js';
import { touchDevice } from '../render/quality.js';
import { tunnelFor } from './tunnel.js';

export const TUNNEL = { now: null }; // { T, site, look, sound } of the place that is open
let seen = null,
  told = 0;

function put(m, site) {
  take();
  seen = site;
  const T = site.groundAtWorld && tunnelFor(site.name, site.groundAtWorld);
  if (!T) return;
  const me = (TUNNEL.now = { T, site, rules: m.rules, look: null, sound: null });
  site.built = T.solids;
  m.rules.tunnel = T;
  m.world.made = null; // what is solid is counted again
  import('../world/tunnel-look.js')
    .then((L) => {
      if (TUNNEL.now !== me) return;
      me.L = L;
      me.look = new L.TunnelLook(T);
      ctx.scene.add(me.look.group);
    })
    .catch((e) => console.warn('the wind tunnel could not be drawn: ' + e.message));
}
function take() {
  const me = TUNNEL.now;
  TUNNEL.now = null;
  if (!me) return;
  me.look?.dispose();
  me.sound?.stop();
  if (me.rules.tunnel === me.T) me.rules.tunnel = null;
}
// said when it is of use, and not for ever
function tell(m, b, T) {
  const touch = touchDevice(),
    far = Math.hypot(b.pos.x - T.x, b.pos.z - T.z),
    fly = b.trick?.tunnel;
  if (!fly && told < 1 && far < 8 && Math.abs(b.pos.y - T.F) < 1) {
    told = 1;
    m.say('Walk through the orange door. The air carries you', 4200);
  } else if (fly && told < 2 && b.trick.t > 1.2) {
    told = 2;
    m.say(
      touch
        ? 'Stick up: head down, you sink. Stick back: flat, you rise. Left and right: turn'
        : 'W head down, you sink. S flat, you rise. A and D turn. C stands you up. G: out',
      6500,
    );
  }
}

onFrame(
  'wind tunnel',
  (dt) => {
    const m = ctx.mover,
      site = ctx.site;
    if (!m?.rules || !site) return;
    if (site !== seen) put(m, site);
    const me = TUNNEL.now;
    if (!me) return;
    if (m.rules !== me.rules) {
      me.rules = m.rules;
      m.rules.tunnel = me.T;
    }
    const b = m.on ? m.body : null,
      A = b?.air,
      run = m.paused ? 0 : Math.min(dt, 0.1),
      u = A ? A.u : 15; // it turns over slowly while nobody is about
    me.look?.frame(run, u, A ? A.level : 1, ctx.camera.position, b?.pos);
    if (b && !m.paused) tell(m, b, me.T);
    const I = sound.instrument;
    if (I && me.L && !me.sound) me.sound = new me.L.TunnelSound(I);
    const c = ctx.camera.position;
    me.sound?.frame(
      b && !m.paused && sound.running ? u : 0,
      !!b?.trick?.tunnel,
      Math.hypot(c.x - me.T.x, c.z - me.T.z, Math.max(0, c.y - me.T.F - 13)),
    );
  },
  ORDER.body - 1, // before the body steps: from the first tick on it is there
);
