// Keyboard controls + context-sensitive Trick Bar & Combo Callout HUD for:
//   - Downhill Breakdance-Slide (hold C + 1 Windmill / 2 Backspin / 3 Headspin / 4 Freeze)
//   - Aerial Tricks (mid-air: 1 Frontflip / 2 Backflip / 3 360 Spin / 4 Method Grab)
//   - Skydive Mode (mid-air > 2m: G Skydive, W Dive / S Flare / A-D Bank / 1-4 Aerobatics)
//   - Parachute (falling 6 m or more over the ground, or in a skydive: Space opens it; A-D turn, W faster, S brake, Space flare, G let go)
//   - Dive (running jump, then C in the air: onto his back into the slide; C again or 1-4: into that breakdance move)
//   - Wingsuit (X in the air, in a skydive, or standing on the lip of a drop: js/move/wingsuit.js; W dive, S flare, A-D bank, Space parachute,
//     X fold it): a read-out of speed, height over the ground and how near the ground ahead is
//   - Swimming (js/move/swim.js): 1 Barrel Roll / 2 Dolphin Wave / 3 Somersault / 4 Water Spin, under water (from the surface he dives into it)
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { MODE } from './modes.js';
import { whyNoDive } from './dive.js';

export const moreKeys = new Set(); // a mode's own keys of the bar (js/move/staff-mode.js): (key, mover) → true when it took the key
let bar = null;
const FOOT = new Set(['ground', 'crawl']),
  edge = { n: 0, drop: 0 }; // the drop ahead, looked at every sixth frame
let callout = null;
let calloutT = 0;
let lastCtx = '';
let hookedRules = null;
let hookedCrouch = null;
let radial = null;
let radialState = null; // { pointerId, cx, cy, activeSlot, petals: [{ slot, el, x, y, ang }] }

// 4 breakdance moves fanning cleanly in a spaced arc above the Crouch button (clear of joystick & Turn!)
const CROUCH_PETALS = [
  { slot: 1, label: 'Windmill', angDeg: -134, dist: 122 },
  { slot: 2, label: 'Backspin', angDeg: -106, dist: 146 },
  { slot: 3, label: 'Headspin', angDeg: -76, dist: 146 },
  { slot: 4, label: 'Freeze', angDeg: -48, dist: 124 },
];

function ensureStyles() {
  if (document.getElementById('nsTricksCss')) return;
  const st = document.createElement('style');
  st.id = 'nsTricksCss';
  st.textContent = `
    #nsTrickBar {
      position: fixed;
      left: 50%;
      bottom: 20px;
      transform: translateX(-50%);
      z-index: 28;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      border-radius: 999px;
      background: rgba(16, 22, 18, 0.72);
      border: 1px solid rgba(255, 255, 255, 0.16);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      color: #eef3ec;
      font: 500 12px/1.1 system-ui, -apple-system, sans-serif;
      box-shadow: 0 8px 26px rgba(0, 0, 0, 0.28);
      pointer-events: auto;
      user-select: none;
      transition: opacity 0.18s ease, transform 0.18s ease;
    }
    #nsTrickBar[hidden] { display: none; }
    #nsTrickBar .ns-tb-tag {
      font-size: 10px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #9be2a8;
      padding: 2px 7px;
      border-radius: 999px;
      background: rgba(155, 226, 168, 0.14);
      font-weight: 700;
      white-space: nowrap;
    }
    #nsTrickBar .ns-tb-tag.sea {
      color: #8ff0e6;
      background: rgba(120, 230, 220, 0.16);
    }
    #nsTrickBar button.sea {
      background: rgba(40, 170, 180, 0.24);
      border-color: rgba(140, 236, 230, 0.58);
    }
    #nsTrickBar .ns-tb-tag.sky {
      color: #8fd3ff;
      background: rgba(143, 211, 255, 0.16);
    }
    #nsTrickBar button {
      appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.08);
      color: #f4f7f2;
      border-radius: 999px;
      padding: 5px 10px;
      font: 600 12px/1 system-ui, -apple-system, sans-serif;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.12s ease, border-color 0.12s ease, transform 0.08s ease;
    }
    #nsTrickBar button:hover {
      background: rgba(255, 255, 255, 0.18);
      border-color: rgba(255, 255, 255, 0.34);
    }
    #nsTrickBar button:active { transform: scale(0.96); }
    #nsTrickBar button.on {
      background: rgba(120, 225, 145, 0.28);
      border-color: rgba(155, 236, 172, 0.72);
      color: #ffffff;
    }
    #nsTrickBar button.sky {
      background: rgba(88, 182, 255, 0.24);
      border-color: rgba(143, 211, 255, 0.58);
    }
    #nsTrickBar kbd {
      display: inline-block;
      min-width: 16px;
      text-align: center;
      padding: 2px 4px;
      border-radius: 4px;
      font: 700 10px/1 ui-monospace, SFMono-Regular, monospace;
      background: rgba(0, 0, 0, 0.42);
      color: #d6efe0;
      border: 1px solid rgba(255, 255, 255, 0.15);
    }
    #nsTrickBar .ns-tb-meta {
      font: 600 11px/1 ui-monospace, SFMono-Regular, monospace;
      color: #b9d7c5;
      padding: 0 6px;
      white-space: nowrap;
    }
    #nsTrickCallout {
      position: fixed;
      left: 50%;
      top: 76px;
      transform: translateX(-50%) scale(0.95);
      z-index: 30;
      padding: 7px 16px;
      border-radius: 999px;
      background: rgba(14, 24, 18, 0.78);
      border: 1px solid rgba(162, 238, 178, 0.48);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      color: #f4fff6;
      font: 800 15px/1.15 system-ui, -apple-system, sans-serif;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.34);
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.2s ease, transform 0.2s ease;
    }
    #nsTrickCallout.show {
      opacity: 1;
      transform: translateX(-50%) scale(1);
    }
    #nsTrickCallout.sky {
      border-color: rgba(143, 211, 255, 0.65);
      color: #e6f6ff;
    }
    #nsCrouchFan {
      position: fixed;
      inset: 0;
      z-index: 34;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.12s ease;
    }
    #nsCrouchFan.open {
      opacity: 1;
    }
    #nsCrouchFan .ns-petal {
      position: fixed;
      transform: translate(-50%, -50%) scale(0.55);
      padding: 8px 12px;
      border-radius: 999px;
      background: rgba(16, 22, 18, 0.86);
      border: 1.5px solid rgba(255, 255, 255, 0.26);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      color: #f4f7f2;
      font: 700 12px/1 system-ui, -apple-system, sans-serif;
      white-space: nowrap;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.42);
      transition: transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), background 0.1s ease, border-color 0.1s ease;
    }
    #nsCrouchFan.open .ns-petal {
      transform: translate(-50%, -50%) scale(1);
    }
    #nsCrouchFan.open .ns-petal.on {
      transform: translate(-50%, -50%) scale(1.14);
      background: rgba(62, 184, 94, 0.94);
      border-color: rgba(206, 255, 218, 0.95);
      color: #ffffff;
      box-shadow: 0 8px 24px rgba(46, 178, 84, 0.45);
    }
    #nsCrouchFan .ns-fan-ring {
      position: fixed;
      width: 56px;
      height: 56px;
      border-radius: 50%;
      transform: translate(-50%, -50%);
      border: 2px dashed rgba(155, 236, 172, 0.52);
      background: rgba(120, 225, 145, 0.1);
    }
    @media (max-width: 720px), (pointer: coarse) {
      #nsTrickBar {
        left: auto;
        right: 12px;
        bottom: 164px;
        transform: none;
        flex-direction: column;
        align-items: flex-end;
        gap: 6px;
        padding: 0;
        background: transparent;
        border: none;
        box-shadow: none;
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
        max-width: none;
        border-radius: 0;
      }
      #nsTrickBar .ns-tb-tag,
      #nsTrickBar .ns-tb-meta,
      #nsTrickBar kbd {
        display: none;
      }
      #nsTrickBar button {
        padding: 7px 11px;
        min-height: 31px;
        font-size: 11.5px;
        border-radius: 999px;
        background: rgba(16, 22, 18, 0.76);
        border: 1px solid rgba(255, 255, 255, 0.22);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        box-shadow: 0 3px 10px rgba(0, 0, 0, 0.32);
      }
      #nsTrickBar button.on {
        background: rgba(68, 178, 96, 0.86);
        border-color: rgba(185, 248, 200, 0.85);
      }
      #nsTrickBar button.sky {
        background: rgba(34, 128, 212, 0.84);
        border-color: rgba(160, 222, 255, 0.82);
      }
      #nsTrickBar button.sea {
        background: rgba(18, 120, 132, 0.84);
        border-color: rgba(150, 240, 232, 0.82);
      }
      #nsTrickCallout {
        top: 112px;
        font-size: 13px;
        padding: 5px 12px;
      }
    }
  `;
  document.head.append(st);
}

function ensureDom() {
  if (bar) return;
  ensureStyles();
  bar = document.createElement('div');
  bar.id = 'nsTrickBar';
  bar.hidden = true;
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Tricks');
  document.body.append(bar);

  callout = document.createElement('div');
  callout.id = 'nsTrickCallout';
  callout.setAttribute('aria-live', 'polite');
  document.body.append(callout);

  radial = document.createElement('div');
  radial.id = 'nsCrouchFan';
  radial.setAttribute('aria-hidden', 'true');
  radial.innerHTML =
    `<div class="ns-fan-ring"></div>` +
    CROUCH_PETALS.map((p) => `<div class="ns-petal" data-slot="${p.slot}">${p.label}</div>`).join('');
  document.body.append(radial);
}

function isTouchUi() {
  return window.matchMedia?.('(max-width: 720px), (pointer: coarse)')?.matches || false;
}

function openCrouchFan(crouchBtn, pointerId) {
  ensureDom();
  const rect = crouchBtn.getBoundingClientRect();
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const ring = radial.querySelector('.ns-fan-ring');
  if (ring) {
    ring.style.left = `${cx}px`;
    ring.style.top = `${cy}px`;
  }
  const petals = [];
  for (const p of CROUCH_PETALS) {
    const el = radial.querySelector(`.ns-petal[data-slot="${p.slot}"]`);
    const rad = (p.angDeg * Math.PI) / 180;
    const x = Math.max(46, Math.min(window.innerWidth - 46, cx + Math.cos(rad) * p.dist));
    const y = Math.max(84, cy + Math.sin(rad) * p.dist);
    if (el) {
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.classList.remove('on');
    }
    petals.push({ slot: p.slot, el, x, y, rad });
  }
  radial.classList.add('open');
  radialState = { pointerId, cx, cy, activeSlot: 0, petals };
}

function updateCrouchFan(clientX, clientY) {
  if (!radialState) return;
  const dx = clientX - radialState.cx;
  const dy = clientY - radialState.cy;
  const dist = Math.hypot(dx, dy);

  let picked = 0;
  if (dist >= 28) {
    // Pick the nearest popped-out petal by proximity (super forgiving for thumb slides!)
    let bestD = Infinity;
    for (const p of radialState.petals) {
      const d = Math.hypot(clientX - p.x, clientY - p.y);
      if (d < bestD) {
        bestD = d;
        picked = p.slot;
      }
    }
    // Only require reasonably upward/left thumb movement so sliding down doesn't misfire
    if (dy > 42 && bestD > 75) picked = 0;
  }

  if (picked !== radialState.activeSlot) {
    radialState.activeSlot = picked;
    for (const p of radialState.petals) p.el?.classList.toggle('on', p.slot === picked);
    if (picked > 0) triggerTrick(picked);
    else triggerTrick(10); // returned to center of Crouch -> smooth powerslide
  }
}

function closeCrouchFan() {
  if (!radialState) return;
  radialState = null;
  if (radial) {
    radial.classList.remove('open');
    for (const el of radial.querySelectorAll('.ns-petal.on')) el.classList.remove('on');
  }
}

function hookCrouchButton(m) {
  const btn = m?.ui?.dom?.querySelector?.('#mCrouch');
  if (!btn || btn === hookedCrouch) return;
  hookedCrouch = btn;
  btn.addEventListener('pointerdown', (e) => {
    if (!tricksAllowed(ctx.mover)) return;
    const b = ctx.mover.body;
    const air = b.state === 'air' || (b.state === 'blade' && b.skate?.how === 'air') || b.state === 'skydive';
    if (air || b.state === 'swim') return; // in the water Crouch dives
    openCrouchFan(btn, e.pointerId);
  });
  btn.addEventListener('pointermove', (e) => {
    if (!radialState || e.pointerId !== radialState.pointerId) return;
    updateCrouchFan(e.clientX, e.clientY);
  });
  const end = (e) => {
    if (!radialState || e.pointerId !== radialState.pointerId) return;
    closeCrouchFan();
  };
  btn.addEventListener('pointerup', end);
  btn.addEventListener('pointercancel', end);
  window.addEventListener('blur', closeCrouchFan);
}

function crouchLabel(m, t) {
  const e = m?.ui?.dom?.querySelector?.('#mCrouch span');
  if (e && e.textContent !== t) e.textContent = t;
}

function showCallout(text, isSky = false) {
  ensureDom();
  callout.textContent = text;
  callout.classList.toggle('sky', !!isSky);
  callout.classList.add('show');
  calloutT = 1.65;
}

function tricksAllowed(m) {
  if (!m?.on || !m.body) return false;
  if (m.rules?.squirrel || m.rules?.gibbon || m.rules?.dance || m.rules?.animal) return false; // an animal (js/move/animal-mode.js) has no tricks
  const id = MODE.value;
  if (id === 'break' || id === 'eagle' || id === 'squirrel' || id === 'gibbon') return false;
  return true;
}

function triggerTrick(slot) {
  const m = ctx.mover;
  if (!tricksAllowed(m)) return;
  m.pad.pressed.trick = slot;
}

function triggerSkydive() {
  const m = ctx.mover;
  if (!tricksAllowed(m)) return;
  m.pad.pressed.skydive = true;
}

function triggerSuit() {
  const m = ctx.mover;
  if (!tricksAllowed(m)) return;
  m.pad.pressed.suit = true;
}

// is there a drop ahead of him on foot (where X leaps off with the wingsuit, js/move/wingsuit.js exitJump)
function dropAhead(m) {
  const b = m.body,
    W = m.world,
    fx = Math.sin(b.yaw),
    fz = Math.cos(b.yaw),
    here = W.terrainY(b.pos.x, b.pos.z);
  let d = 0;
  for (let k = 2; k <= 12; k += 2) d = Math.max(d, here - W.terrainY(b.pos.x + fx * k, b.pos.z + fz * k));
  return d;
}

// the big read-out in the wingsuit: km/h, metres over the ground, the glide; red when the ground ahead is near
let hud = null,
  windSound = null;
function suitHud(T) {
  if (!hud) {
    hud = document.createElement('div');
    hud.id = 'nsSuitHud';
    hud.style.cssText = `position:fixed;left:50%;top:${isTouchUi() ? 176 : 112}px;transform:translateX(-50%);z-index:27;display:none;gap:18px;align-items:baseline;padding:6px 16px;border-radius:14px;background:rgba(12,16,20,0.55);color:#f4f7f2;font:600 13px/1.1 system-ui,sans-serif;pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,0.5)`;
    hud.innerHTML =
      '<span><b id="nsSuitSp" style="font-size:30px">0</b> km/h</span><span><b id="nsSuitAgl" style="font-size:24px">0</b> m up</span><span id="nsSuitGl">glide 0</span><span id="nsSuitNear"></span>';
    document.body.append(hud);
  }
  hud.style.display = T ? 'flex' : 'none'; // (an inline display would win over the hidden attribute)
  if (!T) return;
  hud.querySelector('#nsSuitSp').textContent = Math.round(T.speed * 3.6);
  hud.querySelector('#nsSuitAgl').textContent = Math.round(T.agl);
  hud.querySelector('#nsSuitGl').textContent = T.glide > 20 ? 'level' : `glide ${T.glide.toFixed(1)} : 1`;
  const near = T.near < 999 ? T.near / Math.max(1, T.speed) : 99; // seconds to the ground ahead
  const n = hud.querySelector('#nsSuitNear');
  n.textContent = near < 4 ? `ground in ${near.toFixed(1)} s` : '';
  n.style.color = near < 2 ? '#ff6a5a' : '#ffd36a';
  hud.style.boxShadow = near < 2 ? '0 0 0 2px rgba(255,106,90,0.8)' : 'none';
}

function pressJump() {
  const m = ctx.mover;
  if (!tricksAllowed(m)) return;
  m.pad.pressed.jump = true;
}

function renderBar(kind, activeSlot, agl, speed) {
  ensureDom();
  const key = `${kind}:${activeSlot}`;
  if (key !== lastCtx) {
    lastCtx = key;
    if (kind === 'bdslide' || kind === 'slide-ready') {
      const tag = kind === 'bdslide' ? (activeSlot === 0 ? 'Slide' : 'Breakdance Slide') : 'Breakdance';
      bar.innerHTML =
        `<span class="ns-tb-tag">${tag}</span>` +
        `<button data-trick="1" class="${activeSlot === 1 ? 'on' : ''}"><kbd>1</kbd>Windmill</button>` +
        `<button data-trick="2" class="${activeSlot === 2 ? 'on' : ''}"><kbd>2</kbd>Backspin</button>` +
        `<button data-trick="3" class="${activeSlot === 3 ? 'on' : ''}"><kbd>3</kbd>Headspin</button>` +
        `<button data-trick="4" class="${activeSlot === 4 ? 'on' : ''}"><kbd>4</kbd>Freeze</button>` +
        (kind === 'bdslide' ? `<button data-trick="9">Stand</button>` : '') +
        `<span class="ns-tb-meta" id="nsTrickMeta"></span>`;
    } else if (kind === 'suit') {
      bar.innerHTML =
        `<span class="ns-tb-tag sky">Wingsuit</span>` +
        `<button data-jump="1" class="sky"><kbd>Space</kbd>Parachute</button>` +
        `<button data-suit="1" class="sky"><kbd>X</kbd>Fold</button>` +
        `<span class="ns-tb-meta" id="nsTrickMeta"></span>`;
    } else if (kind === 'edge') {
      bar.innerHTML =
        `<span class="ns-tb-tag sky">Edge</span>` +
        `<button data-suit="1" class="sky"><kbd>X</kbd>Wingsuit exit</button>` +
        `<span class="ns-tb-meta" id="nsTrickMeta"></span>`;
    } else if (kind === 'skydive') {
      bar.innerHTML =
        `<span class="ns-tb-tag sky">Skydive</span>` +
        `<button data-trick="1"><kbd>1</kbd>Frontflip</button>` +
        `<button data-trick="2"><kbd>2</kbd>Backflip</button>` +
        `<button data-trick="3"><kbd>3</kbd>Barrel Roll</button>` +
        `<button data-trick="4"><kbd>4</kbd>Superman</button>` +
        `<button data-sky="1" class="sky"><kbd>G</kbd>Exit</button>` +
        `<button data-suit="1" class="sky"><kbd>X</kbd>Wingsuit</button>` +
        `<button data-jump="1" class="sky"><kbd>Space</kbd>Parachute</button>` +
        `<span class="ns-tb-meta" id="nsTrickMeta"></span>`;
    } else if (kind === 'tunnel') {
      bar.innerHTML =
        `<span class="ns-tb-tag sky">Wind tunnel</span>` +
        `<button data-trick="1"><kbd>1</kbd>Frontflip</button>` +
        `<button data-trick="2"><kbd>2</kbd>Backflip</button>` +
        `<button data-trick="3"><kbd>3</kbd>Barrel Roll</button>` +
        `<button data-trick="4"><kbd>4</kbd>Superman</button>` +
        `<button data-wind="-1"><kbd>-</kbd>Less wind</button>` +
        `<button data-wind="1"><kbd>+</kbd>More wind</button>` +
        `<button data-sky="1" class="sky"><kbd>G</kbd>Out</button>` +
        `<span class="ns-tb-meta" id="nsTrickMeta"></span>`;
    } else if (kind === 'air' || kind === 'air-high') {
      bar.innerHTML =
        `<span class="ns-tb-tag">Air Tricks</span>` +
        `<button data-trick="1"><kbd>1</kbd>Frontflip</button>` +
        `<button data-trick="2"><kbd>2</kbd>Backflip</button>` +
        `<button data-trick="3"><kbd>3</kbd>360 Spin</button>` +
        `<button data-trick="4"><kbd>4</kbd>Grab</button>` +
        `<button data-trick="5"><kbd>5</kbd>Side flip</button>` +
        `<button data-sky="1" class="sky"><kbd>G</kbd>Skydive</button>` +
        (kind === 'air-high' ? `<button data-suit="1" class="sky"><kbd>X</kbd>Wingsuit</button>` : '') +
        (kind === 'air-high' ? `<button data-jump="1" class="sky"><kbd>Space</kbd>Parachute</button>` : '') +
        `<span class="ns-tb-meta" id="nsTrickMeta"></span>`;
    } else if (kind === 'dive') {
      bar.innerHTML =
        `<span class="ns-tb-tag">Dive · land in</span>` +
        `<button data-trick="1" class="${activeSlot === 1 ? 'on' : ''}"><kbd>1</kbd>Windmill</button>` +
        `<button data-trick="2" class="${activeSlot === 2 ? 'on' : ''}"><kbd>2</kbd>Backspin</button>` +
        `<button data-trick="3" class="${activeSlot === 3 ? 'on' : ''}"><kbd>3</kbd>Headspin</button>` +
        `<button data-trick="4" class="${activeSlot === 4 ? 'on' : ''}"><kbd>4</kbd>Freeze</button>` +
        `<span class="ns-tb-meta" id="nsTrickMeta"></span>`;
    } else if (kind === 'swim') {
      bar.innerHTML =
        `<span class="ns-tb-tag sea">${activeSlot ? 'Water dance' : 'Swim'}</span>` +
        `<button data-trick="1" class="sea"><kbd>1</kbd>Barrel Roll</button>` +
        `<button data-trick="2" class="sea"><kbd>2</kbd>Dolphin Wave</button>` +
        `<button data-trick="3" class="sea"><kbd>3</kbd>Somersault</button>` +
        `<button data-trick="4" class="sea"><kbd>4</kbd>Water Spin</button>` +
        `<span class="ns-tb-meta" id="nsTrickMeta"></span>`;
    } else if (kind === 'chute') {
      bar.innerHTML =
        `<span class="ns-tb-tag sky">Parachute</span>` +
        `<button data-jump="1" class="sky"><kbd>Space</kbd>Flare</button>` +
        `<button data-sky="1" class="sky"><kbd>G</kbd>Let go</button>` +
        `<span class="ns-tb-meta" id="nsTrickMeta"></span>`;
    }
    for (const btn of bar.querySelectorAll('[data-trick]')) {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        triggerTrick(Number(btn.dataset.trick));
      });
    }
    for (const btn of bar.querySelectorAll('[data-wind]')) {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        ctx.mover.pad.pressed.wind = Number(btn.dataset.wind);
      });
    }
    for (const btn of bar.querySelectorAll('[data-suit]')) {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        triggerSuit();
      });
    }
    for (const btn of bar.querySelectorAll('[data-jump]')) {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        pressJump();
      });
    }
    const sb = bar.querySelector('[data-sky]');
    if (sb) {
      sb.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        triggerSkydive();
      });
    }
  }
  const meta = bar.querySelector('#nsTrickMeta');
  if (meta) {
    if (kind === 'suit') meta.textContent = 'W dive · S flare · A D bank';
    else if (kind === 'edge') meta.textContent = `${Math.round(agl)} m drop ahead`;
    else if (kind === 'skydive') meta.textContent = `${Math.round(agl)}m · ${speed.toFixed(0)} m/s · W dive · S flare`;
    else if (kind === 'tunnel')
      meta.textContent = `${agl.toFixed(0)} m up · ${Math.round(speed * 3.6)} km/h · W down · S up · A D turn · C stand`;
    else if (kind === 'bdslide') meta.textContent = `${speed.toFixed(1)} m/s · Space launch`;
    else if ((kind === 'air' || kind === 'air-high') && agl >= 1.8) meta.textContent = `${Math.round(agl)}m AGL`;
    else if (kind === 'dive')
      meta.textContent = activeSlot ? 'on your back, straight into it' : 'C again: land in a move';
    else if (kind === 'swim')
      meta.textContent = activeSlot
        ? `${agl.toFixed(1)} m down · C down · Space up`
        : `Shift crawl · C dive · Space up · 1-4 under water`;
    else if (kind === 'chute')
      meta.textContent = `${Math.round(agl)} m · ${speed.toFixed(0)} m/s · A D turn · W faster · S brake · Space flare`;
    else meta.textContent = '';
  }
  bar.hidden = false;
}

// A key of the trick bar, from the keyboard or from a device (js/move/devices/devices-page.js): '1' to '4' ('5' the side flip in the air), 'g', '+' or '-'.
// → true when it did something here, as the key would.
export function trickKey(k) {
  const m = ctx.mover;
  if (!tricksAllowed(m) || document.querySelector('#pmodes:not([hidden])')) return false; // while the picker of modes is open, 1 to 9 are its keys
  const e = { key: k, repeat: false, preventDefault() {} };
  return keyOf(m, e);
}
addEventListener('keydown', (e) => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '') || e.ctrlKey || e.metaKey || e.altKey) return;
  const m = ctx.mover;
  if (!tricksAllowed(m) || document.querySelector('#pmodes:not([hidden])')) return; // while the picker of modes is open, 1 to 9 are its keys
  keyOf(m, e);
});
function keyOf(m, e) {
  const k = e.key.toLowerCase();
  if (k === '5' && !e.repeat && m.body?.state === 'air') {
    triggerTrick(5); // the side flip (js/move/tricks.js AIR_MOVES): in the air on foot only
    e.preventDefault();
    return true;
  }
  if ((k === '1' || k === '2' || k === '3' || k === '4') && !e.repeat) {
    const b = m.body;
    const air = b.state === 'air' || (b.state === 'blade' && b.skate?.how === 'air') || b.state === 'skydive';
    const bladeRolling =
      b.state === 'blade' && b.skate?.how === 'roll' && ((b.skate.u || 0) > 1.8 || (b.skate.grade || 0) < -0.05);
    const sliding =
      b.state === 'bdslide' || b.state === 'slide' || bladeRolling || m.pad.keys.has('c') || m.pad.input.crouch;
    if (air || sliding || b.state === 'swim') {
      triggerTrick(Number(k));
      e.preventDefault();
      return true;
    }
  } else if (/^[-_=+]$/.test(k) && !e.repeat && m.rules.tunnel && m.body.air) {
    m.pad.pressed.wind = /[-_]/.test(k) ? -1 : 1; // in the wind tunnel, and in its room
    return true;
  } else if (k === 'x' && !e.repeat) {
    triggerSuit(); // the wingsuit: in the air, in a skydive, or a leap off an edge (js/move/wingsuit.js)
    e.preventDefault();
    return true;
  } else if (k === 'g' && !e.repeat) {
    const b = m.body;
    const air =
      b.state === 'air' ||
      (b.state === 'blade' && b.skate?.how === 'air') ||
      b.state === 'skydive' ||
      b.state === 'chute';
    if (air) {
      triggerSkydive();
      e.preventDefault();
      return true;
    }
  }
  for (const f of moreKeys) if (!e.repeat && f(k, m)) return (e.preventDefault(), true);
  return false;
}

onFrame(
  'tricks-ui',
  (dt) => {
    const m = ctx.mover;
    if (m) hookCrouchButton(m);
    if (m?.rules && hookedRules !== m.rules) {
      hookedRules = m.rules;
      m.rules.events.on('wind', (e) => showCallout(e.level ? `Wind ${Math.round(e.u * 3.6)} km/h` : 'Wind off', true));
      m.rules.events.on('nodive', () => showCallout('Run faster to dive'));
      m.rules.events.on('nosuit', () => showCallout('Wingsuit: jump first, or stand on the edge of a drop', true));
      m.rules.events.on('trick', (e) => {
        const chain = e.chain > 1 && !String(e.label || '').includes('×') ? ` ×${e.chain}` : '';
        showCallout(`${e.label || 'Trick'}${chain}`, e.kind === 'skydive');
      });
    }

    if (callout && calloutT > 0) {
      calloutT -= dt;
      if (calloutT <= 0) callout.classList.remove('show');
    }

    if (!tricksAllowed(m)) {
      if (hud) suitHud(null);
      crouchLabel(m, 'Crouch');
      if (bar) bar.hidden = true;
      closeCrouchFan();
      return;
    }

    const b = m.body;
    const W = m.world;
    const gy = W?.terrainY ? W.terrainY(b.pos.x, b.pos.z) : 0;
    const agl = Math.max(0, b.pos.y - gy);
    const sp = Math.hypot(b.vel.x, b.vel.z);
    const touch = isTouchUi();
    // the Crouch button says Dive while a Crouch would dive; the slide's moves are fetched while he runs, before any jump
    crouchLabel(m, b.state === 'air' && whyNoDive(m.rules) === null ? 'Dive' : 'Crouch');
    if (b.state === 'ground' && sp > 1.2) m.animator.P?.readySlide?.();

    suitHud(b.state === 'skydive' && b.trick?.suit ? b.trick : null);
    if (b.state === 'skydive' && b.trick?.suit) windSound ||= import('./wingsuit-sound.js'); // the air, once the suit was spread
    if (b.state === 'swim' && b.swim) {
      closeCrouchFan();
      crouchLabel(m, 'Dive');
      renderBar('swim', b.swim.under ? 1 : 0, Math.max(0, b.swim.depth), sp);
    } else if (b.state === 'skydive' && b.trick?.suit) {
      closeCrouchFan();
      renderBar('suit', 0, agl, b.vel.length());
    } else if (b.state === 'chute') {
      closeCrouchFan();
      renderBar('chute', 0, agl, b.vel.length());
    } else if (b.state === 'air' && b.trick?.move === 'dive') {
      closeCrouchFan();
      m.animator.P?.readySlide?.();
      renderBar('dive', b.trick.into || 0, agl, sp);
    } else if (b.state === 'skydive') {
      closeCrouchFan();
      if (b.trick?.tunnel) renderBar('tunnel', 0, b.trick.agl, b.air.u);
      else renderBar('skydive', 0, agl, b.vel.length());
    } else if ((b.state === 'air' || (b.state === 'blade' && b.skate?.how === 'air')) && agl > 0.55) {
      closeCrouchFan();
      if (b.state === 'air' && sp > 2.4) m.animator.P?.readySlide?.(); // a running jump: a dive may come, and it lands in the slide
      const bed = m.rules.circus?.bedAt(b.pos.x, b.pos.z); // over a trampoline Space is the next push, not the parachute (js/move/circus.js)
      renderBar(agl >= 6 && b.vel.y < -1 && !b.flew && !bed ? 'air-high' : 'air', 0, agl, sp);
    } else if (FOOT.has(b.state) && sp < 3 && (edge.n++ % 6 ? edge.drop : (edge.drop = dropAhead(m))) > 25) {
      renderBar('edge', 0, edge.drop, sp); // on the lip of a drop: X leaps off with the wingsuit
    } else if (touch && b.state === 'blade') {
      m.animator.P?.readySlide?.();
      if (bar) bar.hidden = true;
    } else if (!touch && b.state === 'bdslide') {
      renderBar('bdslide', b.trick?.slot ?? 0, agl, sp);
    } else if (
      !touch &&
      ((b.state === 'slide' && !b.surf?.ride) ||
        (b.state === 'blade' && b.skate?.how === 'roll' && ((b.skate.u || 0) > 2.2 || (b.skate.grade || 0) < -0.05)) ||
        ((m.pad.keys.has('c') || m.pad.input.crouch) && sp > 1.0))
    ) {
      m.animator.P?.readySlide?.(); // the moves are fetched before he asks for one
      renderBar('slide-ready', 0, agl, sp);
    } else if (bar) {
      bar.hidden = true;
    }
  },
  ORDER.camera + 2,
);
