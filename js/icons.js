// Crisp inline SVG icons for Nature Studio (replaces fragile emojis that render as tofu boxes on Windows/Edge).
const S = (body, vb = '0 0 24 24') =>
  `<svg class="ic" viewBox="${vb}" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  // Components
  platform: S('<path d="M4 11h16l-2 4H6l-2-4z"/><path d="M7 15v5M17 15v5M12 4v7M6 11V7h12v4"/>'),
  deck: S('<path d="M3 12h18M4 12v6M20 12v6M7 12v-3h10v3M3 15h18"/>'),
  net: S('<path d="M3 7c4 4 14 4 18 0M3 7v10M21 7v10M3 13c4 3 14 3 18 0M8 9.5v6M12 10.2v6M16 9.5v6"/>'),
  hammock: S('<path d="M3 7v12M21 7v12M3 9c4 7 14 7 18 0M6 12c3.5 3.5 8.5 3.5 12 0"/>'),
  swing: S('<path d="M4 5h16M9 5v11M15 5v11M7.5 16h9v2.2h-9z"/>'),
  bridge: S('<path d="M3 8v10M21 8v10M3 10c5 4 13 4 18 0M3 14c5 3 13 3 18 0M8 12v3M12 13v3M16 12v3"/>'),
  portaledge: S('<path d="M12 3v4M12 7l-6 5M12 7l6 5M5 12h14v3H5z"/>'),
  cabin: S('<path d="M3 11l9-7 9 7M6 10v9h12v-9M10 19v-5h4v5"/>'),
  // ways up and down, and the starting designs (2026-12-17)
  ladder: S('<path d="M8 3v18M16 3v18M8 7h8M8 11h8M8 15h8M8 19h8"/>'),
  stair: S('<path d="M12 3v18M12 6c5 0 7 2 7 4M12 10c-5 0-7 2-7 4M12 14c5 0 7 2 7 4"/>'),
  slide: S('<path d="M5 4h4v4c3 0 4 4 7 8l4 4M5 4v16M9 8l-4 0"/>'),
  pole: S('<path d="M12 3v18M7 4h5M4 20h16"/>'),
  // the high ropes (2026-12-17)
  zipline: S('<path d="M3 5l18 6M3 3v18M21 9v12M12 8v3M9.5 11h5l-1 6h-3z"/>'),
  tarzan: S('<path d="M3 4h18M4 4v17M20 4v17M12 4l-4 11M6.5 15h3"/>'),
  highropes: S('<path d="M5 21V5M19 21V5M5 9h14M5 15h14M9 9l1 6M14 9l-1 6"/>'),
  classic: S('<path d="M12 21v-9M5 12l7-6 7 6M7 11v6h10v-6M16 17v4"/>'),
  village: S('<path d="M5 21v-8M12 21v-8M19 21v-8M2 13h6M9 13h6M16 13h6M8 14c1 1 0 1 1 0M15 14c1 1 0 1 1 0"/>'),
  nest: S('<path d="M12 21V7M8 7h8l-1 3H9zM12 3v4M9 21h6"/>'),

  // Parkour obstacles
  log: S(
    '<ellipse cx="6" cy="14" rx="2.5" ry="3.5"/><path d="M6 10.5h12a2.5 3.5 0 0 1 0 7H6"/><path d="M11 10.5l2-3"/>',
  ),
  boulder: S('<path d="M4 18l2-7 5-4 6 2 3 5-1 4H4z"/><path d="M11 7l2 5 4 2"/>'),
  stump: S('<ellipse cx="12" cy="9" rx="6" ry="2.2"/><path d="M6 9l-1.5 9h15L18 9"/><path d="M10 9c0 .5 4 .5 4 0"/>'),
  branch: S('<path d="M3 10h18M6 10v8M18 10v8M10 10c1-2.5 3-2.5 4 0M14 10c1-2 2.5-2 3 0"/>'),
  block: S('<path d="M3 9h18v10H3zM3 14h18M8 9v5M14 9v5M11 14v5M17 14v5"/>'),

  // Plants & local trees
  plantTree: S(
    '<path d="M12 20v-7"/><circle cx="12" cy="9" r="5"/><path d="M7.5 11.5a3.5 3.5 0 0 1 1-6.5M16.5 11.5a3.5 3.5 0 0 0-1-6.5"/>',
  ),
  plantConifer: S('<path d="M12 20v-4M12 3l-5 6h2.5L5.5 14h3L5 18h14l-3.5-4h3l-4-5H17l-5-6z"/>'),
  plantBloom: S(
    '<path d="M12 20v-6"/><circle cx="12" cy="9" r="2.2"/><path d="M12 4.5v2M12 11.5v2M7.5 9h2M14.5 9h2M8.8 5.8l1.4 1.4M13.8 10.8l1.4 1.4M15.2 5.8l-1.4 1.4M10.2 10.8l-1.4 1.4"/>',
  ),
  plantShrub: S(
    '<path d="M6 19h12M12 19v-5M8 19l-1-4M16 19l1-4"/><path d="M5.5 14.5a3.5 3.5 0 0 1 2.2-6 4 4 0 0 1 8.6 0 3.5 3.5 0 0 1 2.2 6z"/>',
  ),
  plantFern: S(
    '<path d="M12 20c0-6 2-11 6-15M12 20c0-6-2-11-6-15M12 20V7"/><path d="M12 14l4-2M12 11l3.5-2M12 14l-4-2M12 11l-3.5-2"/>',
  ),
  plantFlower: S(
    '<path d="M12 20v-8M12 15c-2.5-.5-4.5-2-5-4M12 16c2.5-.5 4.5-2 5-4"/><circle cx="12" cy="8" r="2"/><path d="M12 3.5c1.5 1 1.5 2.5 0 2.5s-1.5-1.5 0-2.5zM16.5 8c-1 1.5-2.5 1.5-2.5 0s1.5-1.5 2.5 0zM7.5 8c1 1.5 2.5 1.5 2.5 0s-1.5-1.5-2.5 0z"/>',
  ),
  plantFungi: S(
    '<path d="M10 19v-5M14 19v-5M5 14c0-4.2 3.1-7.5 7-7.5s7 3.3 7 7.5H5z"/><path d="M9 11h.01M14 10h.01" stroke-width="2.4"/>',
  ),

  // Course
  start: S(
    '<circle cx="12" cy="12" r="7" fill="rgba(71,201,107,.25)"/><path d="M10 8.5l6 3.5-6 3.5z" fill="currentColor"/>',
  ),
  cp: S('<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3.5"/>'),
  finish: S('<path d="M5 4v16M5 5h13l-2.5 4L18 13H5"/><path d="M9 5v8M13 5v8"/>'),
  autoCourse: S(
    '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"/>',
  ),

  // Actions & Navigation
  sparkle: S(
    '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M18.5 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2z"/>',
  ),
  undo: S('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: S('<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  pan: S(
    '<path d="M18 11V6a1.5 1.5 0 0 0-3 0v4M15 10V4.5a1.5 1.5 0 0 0-3 0V10M12 10V5.5a1.5 1.5 0 0 0-3 0V12l-1.6-1.6a1.5 1.5 0 0 0-2.1 2.1l4.4 5.5A4 4 0 0 0 12.8 20H15a4 4 0 0 0 4-4v-5a1.5 1.5 0 0 0-3 0"/>',
  ),
  orbit: S(
    '<circle cx="12" cy="12" r="3"/><path d="M21 12c0 2.8-4 5-9 5s-9-2.2-9-5 4-5 9-5 9 2.2 9 5z"/><path d="M12 3v3M12 18v3"/>',
  ),
  home: S('<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/>'),
  run: S('<circle cx="15" cy="5" r="2"/><path d="M12 9l-3 5 3 2-1 5M12 9l4 1 2 3M9 14l-4 1"/>'),
  design: S('<path d="M15 4l5 5L8 21H3v-5L15 4z"/><path d="M12.5 6.5l5 5"/>'),
  tree: S('<path d="M12 20v-6"/><path d="M12 3l-6 8h3l-4 6h14l-4-6h3l-6-8z"/>'),
  focus: S('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
  copy: S(
    '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  ),
  trash: S('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  move: S('<path d="M5 12h14M13 6l6 6-6 6"/>'),

  // ---- the rest of the set: the default screen draws no emoji (js/ui/panels/views.js, js/ui/dom.js)
  photo: S(
    '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4 3.5 2.5L16 12l4.5 4"/>',
  ),
  grass: S(
    '<path d="M12 20c0-6 .5-10 3-14M12 20c0-5-1.5-8-4.5-10.5M12 20c.5-4 2.5-6.5 6.5-8M12 20c-1-2.5-3-4.5-7-5M4 20h16"/>',
  ),
  points: S(
    '<path d="M6 16h.01M10 18h.01M14 18h.01M18 16h.01M5 12h.01M9 13.5h.01M13 14h.01M17 12.5h.01M8 9h.01M12 10h.01M16 8.5h.01M10.5 5.5h.01M14 5.8h.01" stroke-width="2.6"/>',
  ),
  spots: S('<ellipse cx="12" cy="17" rx="8.5" ry="3"/><path d="M12 17V4M12 8l-3-2.5M12 11l3.5-3"/>'),
  site: S('<path d="M3 19l6-11 4 6.5 2.5-3.5L21 19z"/><path d="M15 6.5h.01" stroke-width="2.6"/>'),
  warn: S('<path d="M12 4L2.8 19.5h18.4L12 4z"/><path d="M12 10v4.5M12 17h.01"/>'),
  info: S('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8h.01"/>'),
  list: S('<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>'),
  folder: S(
    '<path d="M3.5 18V6.5A1.5 1.5 0 0 1 5 5h4.5l2 2.5H19A1.5 1.5 0 0 1 20.5 9v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z"/>',
  ),
  ruler: S('<path d="M3 15.5L15.5 3 21 8.5 8.5 21 3 15.5z"/><path d="M7 11.5l2 2M10 8.5l3 3M13 5.5l2 2"/>'),
  play: S('<path d="M7.5 5l11 7-11 7V5z" fill="currentColor"/>'),
  plus: S('<path d="M12 5v14M5 12h14"/>'),
  minus: S('<path d="M5 12h14"/>'),
  close: S('<path d="M6 6l12 12M18 6L6 18"/>'),
  check: S('<path d="M4.5 12.5l5 5 10-11"/>'),
  down: S('<path d="M6 9.5l6 6 6-6"/>'),
  up: S('<path d="M6 14.5l6-6 6 6"/>'),
  export: S('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M4.5 19.5h15"/>'),
  import: S('<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M4.5 19.5h15"/>'),
  note: S('<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14 3.5V8.5h5M9 12.5h7M9 16h5"/>'),
  help: S(
    '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.7a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.1.9-1.1 1.7M12 16.7h.01"/>',
  ),
  hand: S(
    '<path d="M12 12.5V6.2M8.8 13V7.5a1.6 1.6 0 0 1 3.2 0M12 7V5.8a1.6 1.6 0 0 1 3.2 0V12M15.2 8.5a1.6 1.6 0 0 1 3.2 0v6c0 3.5-2.2 6-5.6 6-2.6 0-4-1.1-5.2-3.2L5 13.5a1.5 1.5 0 0 1 2.5-1.6l1.3 1.6"/>',
  ),
  course: S(
    '<circle cx="5.5" cy="18" r="2"/><path d="M7.5 18H14a3.5 3.5 0 0 0 0-7h-3.5a3 3 0 0 1 0-6H14"/><path d="M15 2.5v7M15 3h5l-1.5 2L20 7h-5"/>',
  ),
};
