// The trees that only stand for a gibbon or a squirrel (js/world/grove.js, js/world/close-tree): when another player is one, they stand here
// too, or he would swing in empty air. They grow beside the running page and go when nobody needs them any more.
//
//   theirTrees({ gibbon, squirrel })     every frame: is somebody else one, here?
//   theirOak()                           the squirrel's tree when it stands: { bark, ... } (js/anim/squirrel.js wants it), else null
import { ctx } from '../ctx.js';
import { GIBBON } from '../move/gibbon-mode.js';
import { SQUIRREL } from '../move/squirrel-mode.js';

let grove = null, // js/world/grove.js, once it was needed
  ROOM = 0,
  asked = null, // the site a grove was asked for
  mine = null, // the oak I put up: { T, site }
  mask = null, // which trees of the forest make room, and for whom
  since = { gibbon: 0, squirrel: 0 };
const KEEP = 20000; // ms: he changes his mode for a moment, his trees stay
export const theirOak = () => (SQUIRREL.state === 'on' ? SQUIRREL.tree?.T : mine?.T) || null;

export function theirTrees(want) {
  const now = performance.now(),
    site = ctx.site;
  if (!site?.opened || !ctx.forest) return;
  for (const k of ['gibbon', 'squirrel']) {
    if (want[k]) since[k] = now;
  }
  const need = (k) => want[k] || (since[k] && now - since[k] < KEEP);
  // the gibbon's trees
  if (need('gibbon') && GIBBON.state === 'off') {
    if (!site.grove?.shown && !site.growing && asked !== site) {
      asked = site;
      import('../world/grove.js').then((m) => {
        grove = m;
        return m.showGrove(site);
      }, fail);
    } else if (site.grove && !site.grove.shown) grove?.showGrove(site); // I was one myself a moment ago, and took them with me
  } else if (asked && GIBBON.state === 'off') {
    grove?.hideGrove(asked);
    asked = null;
  } else if (GIBBON.state !== 'off') asked = null;
  // the squirrel's oak. While I am one myself it is my own (js/move/squirrel-stage.js)
  const oak = need('squirrel');
  SQUIRREL.seen = oak;
  if ((oak || SQUIRREL.stage) && ROOM === 0) {
    ROOM = null;
    import('../move/squirrel-place.js').then((p) => (ROOM = p.ROOM), fail);
  }
  if (mine && (mine.site !== site || !oak || SQUIRREL.stage)) takeOak();
  if (oak && !mine && !SQUIRREL.stage && SQUIRREL.state === 'off') {
    const t = SQUIRREL.tree;
    if (t?.site === site && t.T) putOak(t.T, site);
    else if (!t || t.site !== site) SQUIRREL.grow();
  }
  mine?.T.update(ctx.camera, Math.min(0.1, (now - mine.t) / 1000 || 0));
  if (mine) mine.t = now;
  room(site);
}
const fail = (e) => console.warn('the trees of another player: ' + e.message);
function putOak(T, site) {
  mine = { T, site, t: performance.now() };
  (ctx.siteGroup || ctx.scene).add(T.group);
}
function takeOak() {
  if (!SQUIRREL.stage) mine.T.group.removeFromParent();
  mine = null;
  SQUIRREL.spare?.();
}
// The forest can leave trees out, one list at a time: the grove's and the oak's have to be one when both stand
function room(site) {
  const F = ctx.forest,
    g = site.grove?.shown ? site.grove.out : null,
    at = ROOM ? (mine?.T || (g && SQUIRREL.stage?.T))?.tree.at || null : null; // a squirrel's own oak, beside a grove, has to share the list as well
  if (!at) {
    if (mask && F.hidden === mask.all && mask.F === F) site.forest = F.hide(g); // the oak has gone
    mask = null;
    return;
  }
  if (mask && mask.F === F && mask.g === g && mask.at === at && F.hidden === mask.all) return;
  const all = g ? g.slice() : new Uint8Array(F.plan.trees.length);
  F.plan.trees.forEach((t, i) => {
    if (t.kind !== 'app' && Math.hypot(t.x - at.x, t.z - at.z) < ROOM) all[i] = 1;
  });
  mask = { F, g, at, all };
  site.forest = F.hide(all);
}
// the room is left: everything as it was
export function noTrees() {
  since = { gibbon: 0, squirrel: 0 };
  if (ctx.site) theirTrees({});
}
