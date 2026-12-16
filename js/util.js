// Small helpers with no state: text, numbers, colours of a score, decoding, fetching.
import * as TH from './th-model.js';

export const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const b64i16 = (s) => {
  const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  return new Int16Array(b.buffer);
};
export const b64u8 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const fmt = TH.fmt,
  clamp = TH.clamp;
export const rad = (d) => (d * Math.PI) / 180;
export const scoreCss = (v) => (v >= 0.75 ? 'var(--good)' : v >= 0.5 ? 'var(--mid)' : 'var(--bad)');
export const scoreHex = (v) => (v >= 0.75 ? '#8fd694' : v >= 0.5 ? '#ffd27a' : '#ef6f5e');
export const lvlColor = { ok: '#8fd694', warn: '#ffd27a', bad: '#ef6f5e' };
export const setupTxt = (m) =>
  m < 60 ? `${Math.round(m)} min` : m < 8 * 60 ? `${fmt(m / 60, 1)} h` : `${fmt(m / 480, 0)} days`;
export async function fetchJSON(u) {
  const r = await fetch(u, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
  return r.json();
}
