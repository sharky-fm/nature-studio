// The places of this copy that stay at home (sites/private-places.json, not in git's public copy: tools/public-copy.mjs) and, when one
// of them is a region (map: true), the Map button of the design screen. A copy without that file has neither: one fetch that fails.
//
//   privatePlaces()        → [{ name, title, where, map? }], [] when there are none
//   addMapButton(list)     the Map button beside 'Whole site' when the list holds a region; it opens js/region/map.js
import { ctx } from '../ctx.js';
import { $ } from '../ui/dom.js';

const MAP_ICON =
  '<svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/></svg>';

export async function privatePlaces() {
  try {
    const r = await fetch('sites/private-places.json');
    if (!r.ok) return [];
    const list = await r.json();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function addMapButton(list) {
  const region = list.find((p) => p.map);
  const home = $('bHome');
  if (!region || !home || $('bMap')) return;
  const b = document.createElement('button');
  b.id = 'bMap';
  b.title = 'The map: zoom out to the whole region, and go into another place (M)';
  b.setAttribute('aria-label', 'Map');
  b.innerHTML = `${MAP_ICON}<span>Map</span>`;
  home.after(b);
  b.onclick = () => openRegionMap(region.name);
  addEventListener('keydown', (e) => {
    if ((e.key === 'm' || e.key === 'M') && ctx.mode === 'design' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))
      openRegionMap(region.name);
  });
}

// the map over the design screen; a place chosen on it opens by the place menu, as if it had been picked there
export async function openRegionMap(name) {
  if (ctx.mapOpen) return ctx.mapOpen;
  const { openMap } = await import('./map.js');
  const was = ctx.controls?.enabled;
  if (ctx.controls) ctx.controls.enabled = false; // the keys and drags are the map's while it is open
  const m = await openMap({
    url: `sites/${encodeURIComponent(name)}/`,
    extra: `assets/private/places/${encodeURIComponent(name)}/trails.json`, // the trails, on this machine only (tools/places/real/trails.py)
    here: ctx.site?.name,
    go: (site) => {
      const sel = $('site');
      if (!sel || ![...sel.options].some((o) => o.value === site)) return;
      sel.value = site;
      sel.dispatchEvent(new Event('change'));
    },
  });
  ctx.mapOpen = m;
  m.onClose(() => {
    ctx.mapOpen = null;
    if (ctx.controls) ctx.controls.enabled = was ?? true;
  });
  return m;
}
