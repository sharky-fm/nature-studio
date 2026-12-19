// ?log=1 on the address: what a headset's own browser says, sent to the dev server started with --log, which prints it.
// For what only a real headset does (2026-12-19: on his Quest 2 the body walked but the view stayed under the ground, while the
// stand-in of tests/xr-standin.js was fine). Nothing is sent without ?log=1, and a server without --log answers 404.
//   every error and unhandled rejection, every console.error and console.warn (at most 300 lines, a repeat counted, not sent);
//   once: the browser; every 2 s while in VR: where the head, the eyes and the headset's eye cameras are, and the session's layers
import { ctx } from '../ctx.js';

const TO = new URL('api/log', location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, ''));
let left = 300;
const seen = new Map();

function send(kind, text) {
  const key = kind + text;
  const n = (seen.get(key) || 0) + 1;
  seen.set(key, n);
  if (n > 1 && n !== 10 && n !== 100) return; // a repeat: said again at 10 and 100
  if (left-- <= 0) return;
  fetch(TO, {
    method: 'POST',
    body: `${kind}${n > 1 ? ` (x${n})` : ''}: ${String(text).slice(0, 4000)}`,
    keepalive: true,
  }).catch(() => {});
}

const words = (a) =>
  a.map((x) => (x instanceof Error ? x.stack || x.message : typeof x === 'object' ? json(x) : x)).join(' ');
function json(x) {
  try {
    return JSON.stringify(x);
  } catch {
    return String(x);
  }
}

addEventListener('error', (e) => send('error', e.error?.stack || `${e.message} at ${e.filename}:${e.lineno}`));
addEventListener('unhandledrejection', (e) => send('rejected', e.reason?.stack || e.reason));
for (const k of ['error', 'warn']) {
  const plain = console[k].bind(console);
  console[k] = (...a) => {
    send('console.' + k, words(a));
    plain(...a);
  };
}
send('start', `${navigator.userAgent} | xr: ${!!navigator.xr} | ${innerWidth}x${innerHeight} @${devicePixelRatio}`);

const r3 = (v) => Math.round(v * 100) / 100;
const at = (c) => {
  const e = c?.matrixWorld?.elements;
  return e ? [r3(e[12]), r3(e[13]), r3(e[14])] : null;
};
setInterval(() => {
  const V = ctx.vr;
  if (!V?.on) return;
  const r = ctx.renderer,
    S = V.state,
    X = r.xr.getCamera(),
    s = r.xr.getSession?.(),
    b = ctx.mover?.body;
  send(
    'vr',
    json({
      where: V.where(),
      body: b ? [r3(b.pos.x), r3(b.pos.y), r3(b.pos.z)] : null,
      headOk: S.headOk,
      count: S.count,
      calibrated: S.rig.calibrated,
      standH: r3(S.rig.standH),
      room: S.room ? [r3(S.room.position.x), r3(S.room.position.y), r3(S.room.position.z)] : null,
      xrCam: at(X),
      eyes: X.cameras.map(at),
      userCam: ctx.camera.position.toArray().map(r3),
      layers: s?.renderState?.layers?.length ?? null,
      baseLayer: !!s?.renderState?.baseLayer,
      target: r.getRenderTarget()?.isXRRenderTarget ?? null,
      hands: [!!S.hands.left, !!S.hands.right],
      menu: S.menu ? { hidden: S.menu.hidden, at: S.menu.group.position.toArray().map(r3) } : null,
    }),
  );
}, 2000);
