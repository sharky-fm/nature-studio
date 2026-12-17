// Playable Golden Eagle mode for Nature Studio (js/move/modes.js).
// Flight dynamics, wingbeat oscillator, terrain clearance sweep, and banking chase camera adapted from
// cdmx-eagle (https://github.com/nim442/cdmx-eagle, MIT License, Copyright (c) 2026 nim442).
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { MODE, registerMode } from './modes.js';

const { sin, cos, abs, atan2, hypot, max, min, PI } = Math;
const clamp = (x, lo = 0, hi = 1) => max(lo, min(hi, x));
const damp = (a, b, k, dt) => a + (b - a) * -Math.expm1(-k * dt);
const diff = (a, b) => atan2(sin(a - b), cos(a - b));

const EAGLE_ICON = '<path d="M2 10c4-4 7-4 10 0 3-4 6-4 10 0-3 1-5 3-7 3l-3 5-3-5c-2 0-4-2-7-3z"/><path d="M12 10v4"/>';

let eagleFactory = null;
let cachedEagle = null;
let active = null;
let mover = null;
let wanted = false;
let loopAdded = false;

const loadEagle = () =>
  (eagleFactory ||= import('../anim/eagle.js').catch((e) => {
    eagleFactory = null;
    throw e;
  }));

function waterMeshOf() {
  const s = ctx.site;
  if (!s) return null;
  if (s.water?.userData?.sierra) return s.water;
  if (s.creek?.mesh?.userData?.sierra) return s.creek.mesh;
  return null;
}

function surfaceAt(site, x, z) {
  let y = 0;
  if (site?.groundAtWorld) {
    const g = site.groundAtWorld(x, z);
    if (Number.isFinite(g)) y = g;
  }
  const wm = waterMeshOf();
  const wy = wm?.userData?.sierra?.level?.at?.(x, z);
  const overWater = Number.isFinite(wy) && wy > y - 0.08;
  return { y: overWater ? wy : y, water: overWater, groundY: y };
}

// Look-ahead terrain clearance sweep (adapted from cdmx-eagle src/flight.js)
const SPANS = [3.0, 6.8, 12.0, 20.0, 32.0];
function approachFloor(site, x, z, y, yaw, yawRate, speed, bank, lead, base) {
  let floor = base;
  let a = 0;
  let px = x,
    pz = z;
  for (const b of SPANS) {
    const mid = (a + b) * 0.5;
    const ang = yaw + yawRate * min(0.42, mid / max(9, speed));
    const dx = -sin(ang),
      dz = -cos(ang);
    const len = b - a;
    px += dx * len;
    pz += dz * len;
    const s = surfaceAt(site, px, pz);
    const d = max(0, mid - lead);
    const crest = s.y + (s.water ? 0.34 : 1.15 + 0.35 * abs(bank));
    const goal = crest - (0.62 * d * d) / (d + 2.2);
    if (goal > floor) floor = goal;
    a = b;
  }
  return floor;
}

// Gentle valley thermals + ridge lift so soaring stays buoyant and rewarding
function thermalAt(x, z, y, groundY, time) {
  const agl = max(0, y - groundY);
  const wave = sin(x * 0.017 + time * 0.14) * cos(z * 0.019 - time * 0.11) + 0.55 * sin((x + z) * 0.011 - time * 0.08);
  const rising = max(0, wave - 0.15) * 2.1 * clamp(agl / 10, 0.15, 1) * clamp((140 - agl) / 50, 0, 1);
  const gust = 0.25 * sin(time * 0.9 + x * 0.04) * cos(time * 0.7 - z * 0.04);
  return { draft: rising, gust };
}

function makeHud(dom) {
  const box = document.createElement('div');
  box.id = 'eagleHud';
  Object.assign(box.style, {
    position: 'absolute',
    left: '16px',
    bottom: '66px',
    padding: '6px 11px',
    borderRadius: '10px',
    background: 'rgba(18, 22, 20, 0.74)',
    backdropFilter: 'blur(6px)',
    WebkitBackdropFilter: 'blur(6px)',
    color: '#eef3ef',
    font: '600 13px/1.25 system-ui, -apple-system, sans-serif',
    pointerEvents: 'none',
    letterSpacing: '0.01em',
    boxShadow: '0 3px 10px rgba(0,0,0,0.28)',
  });
  box.innerHTML =
    '<span id="eagleAlt">ALT 0 m</span> <span style="opacity:.6;font-weight:500;margin-left:6px" id="eagleHint">A/D bank · W/S dive/climb · Space flap · Shift stoop · C flare · V view</span>';
  dom.appendChild(box);
  return {
    el: box,
    alt: box.querySelector('#eagleAlt'),
    hint: box.querySelector('#eagleHint'),
  };
}

class EagleSession {
  constructor(m, eagle, site) {
    this.m = m;
    this.eagle = eagle;
    this.site = site;
    this.time = 0;
    this.camMode = 0; // 0 = chase, 1 = wide, 2 = first-person eagle eye
    this.rippleT = 0;

    const { camera, controls } = m.api;
    const b = m.body;
    this.home = {
      tick: m.rules.tick,
      tickOwn: Object.hasOwn(m.rules, 'tick'),
      fov: camera.fov,
      up: camera.up.clone(),
      controlsEnabled: controls.enabled,
      pos: b.pos.clone(),
      yaw: b.yaw,
      figVis: m.animator?.fig?.group ? m.animator.fig.group.visible : true,
    };

    // Pause human locomotion ticks without opening the Pause dialog
    m.stopRecord?.(true);
    m.run = null;
    m.stopReplay?.();
    m.endTape?.();
    m.rules.tick = () => [];
    if (m.animator?.fig?.group) m.animator.fig.group.visible = false;
    if (m.effects?.shadow?.mesh) m.effects.shadow.mesh.visible = false;
    controls.enabled = false;

    // Launch gracefully above the runner, facing forward into open air
    const startSurf = surfaceAt(site, b.pos.x, b.pos.z);
    const launchY = max(b.pos.y + 14, startSurf.y + 16);
    const launchYaw = b.yaw + PI; // Nature Studio runner faces +sin(yaw), +cos(yaw); eagle mesh points -Z

    this.p = new THREE.Vector3(b.pos.x, launchY, b.pos.z);
    this.state = {
      yaw: launchYaw,
      pitch: -0.04,
      glide: -0.04,
      bank: 0,
      turn: 0,
      yawRate: 0,
      speed: 17.5,
      flap: 0.4,
      tuck: 0,
      skim: 0,
      dive: 0,
      brake: 0,
      wind: 0,
      phase: 0.22,
      strokePower: 0,
      altitude: launchY - startSurf.y,
      remaining: 0.65,
      slope: -0.04,
    };
    this.camYaw = launchYaw;
    this.camPitch = -0.18;
    this.camBank = 0;
    this.viewPitch = null;
    this.relief = 0;

    eagle.reset();
    m.group.add(eagle.root);
    eagle.root.visible = true;
    this.hud = makeHud(m.ui.dom);

    this.onKeyDown = (e) => {
      if (m.paused || !m.on) return;
      if (e.code === 'Space' && !e.repeat) {
        this.state.remaining = 0.55;
      } else if (e.code === 'KeyV' && !e.repeat) {
        this.camMode = (this.camMode + 1) % 3;
        const labels = ['Chase view', 'Wide soaring view', 'Eagle-eye view'];
        m.say(labels[this.camMode], 1800);
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
    m.say('Golden Eagle: Space flap · W/S dive & climb · A/D bank · Shift stoop', 4200);
    this.syncPose(0);
  }

  readControls() {
    const pad = this.m.pad;
    const keys = pad.keys;
    const g = pad.gamepad;
    if (!pad.today) g.poll();

    let steer =
      (keys.has('d') || keys.has('arrowright') ? 1 : 0) -
      (keys.has('a') || keys.has('arrowleft') ? 1 : 0) +
      pad.input.x +
      pad.stick.x;
    // W / Up dives forward for speed, S / Down pulls back to climb (classic flight pitch)
    let vertical =
      (keys.has('s') || keys.has('arrowdown') ? 1 : 0) -
      (keys.has('w') || keys.has('arrowup') ? 1 : 0) -
      (pad.input.y + pad.stick.y);

    if (!pad.today && g.on) {
      steer += g.x;
      vertical -= g.y;
    }

    const soar = !!(keys.has(' ') || pad.input.pump || pad.pressed.jump || (g.on && g.pump));
    const stoop = !!(keys.has('shift') || pad.input.run || (g.on && g.run));
    const brake = !!(keys.has('c') || keys.has('control') || pad.input.crouch || (g.on && g.crouch));

    if (pad.pressed.jump) {
      this.state.remaining = 0.55;
      pad.pressed.jump = false;
    }

    return {
      steer: clamp(steer, -1, 1),
      vertical: clamp(vertical, -1, 1),
      soar,
      stoop,
      brake,
    };
  }

  stepFlight(dt, controls) {
    const s = this.state;
    const p = this.p;
    const site = this.site;
    const { steer, vertical, soar, stoop, brake } = controls;

    let turn = -steer;

    // Gently steer back if flying past the site horizon
    const half = site?.half || 260;
    const boundary = max(130, half * 0.88);
    const radius = hypot(p.x, p.z);
    if (radius > boundary) {
      const homeYaw = atan2(p.x, p.z);
      const angle = diff(homeYaw, s.yaw);
      const f = clamp((radius - boundary) / 55);
      turn = turn * (1 - f) + clamp(3.0 * angle, -1, 1) * f;
    }

    const surf = surfaceAt(site, p.x, p.z);
    const air = p.y - surf.y;
    const low = clamp((3.5 - air) * 0.34);

    const diving = stoop && vertical <= 0.1;
    const down = diving || vertical < -0.05;
    s.remaining = max(0, s.remaining - dt);
    const power = (soar || s.remaining > 0) && !down;
    const v = diving ? -1 : vertical;
    const target = v * (v < 0 ? (diving ? 1.05 : 0.82) : 0.78) + (power ? 0.28 : 0);
    const lift = clamp((vertical * 0.72 + 0.14) * (15.5 - s.speed) * 0.32);
    const droop = clamp((16 - s.speed) / 8) * 0.24;
    const angle = clamp(target - (power ? 0 : 0.02 + droop * 0.25), -1.08, 1.02);

    const desiredFlap = power ? 1 : down ? 0 : max(lift, clamp((13.0 - s.speed) * 0.3));
    s.flap = damp(s.flap, desiredFlap, 7.6, dt);
    s.phase = (s.phase + dt * 2 * PI * (1.55 + 0.65 * s.flap)) % (2 * PI);
    const pressure = 0.5 + 0.5 * sin(s.phase);
    s.strokePower = s.flap;

    const airLift = thermalAt(p.x, p.z, p.y, surf.groundY, this.time);
    const catchAir = (1 - s.dive) * (1 - s.flap * 0.55) * (1 - 0.45 * abs(v));
    const rise = (airLift.draft + airLift.gust) * catchAir;
    s.wind = damp(s.wind, rise, 5.2, dt);

    const attitude = angle + atan2(s.wind, max(8, s.speed));
    s.pitch = damp(s.pitch, attitude, down ? 5.8 : 8.2, dt);

    const rate = (brake ? 2.45 : 1.72) * clamp(22 / max(8, s.speed), 0.7, 1.25);
    s.turn = damp(s.turn, turn, abs(turn) > 0.03 ? 8.4 : 10.5, dt);
    s.yawRate = s.turn * rate;
    s.yaw += s.yawRate * dt;

    const targetBank = clamp((1.08 - low * 0.36) * s.turn * (1 - 0.52 * s.skim), -1.12, 1.12);
    s.bank = damp(s.bank, targetBank, 10.5, dt);

    const drag = (s.speed * s.speed - 17.6 ** 2) * 0.0095 + abs(s.turn) * 1.65;
    const force =
      -18.2 * (sin(s.glide) - s.wind / max(8, s.speed)) +
      s.flap * (power ? 15.2 : 11.4) * (0.42 + 0.62 * pressure) -
      drag -
      (brake ? 1.85 * (s.speed - 7.5) : 0);
    s.speed = clamp(s.speed + dt * (force + (diving ? 13.5 : 0)), brake ? 7.2 : 10.8, 48);

    const vx = -sin(s.yaw),
      vz = -cos(s.yaw);
    const lead = max(1.0, s.speed * 0.05 + 0.4);
    const baseMin = surf.y + (surf.water ? 0.34 : 0.72 + 0.14 * abs(s.bank));
    const floor = approachFloor(site, p.x, p.z, p.y, s.yaw, s.yawRate, s.speed, s.bank, lead, baseMin);

    const gap = p.y - floor;
    const clearance = clamp(gap / (s.speed * 0.16 + 0.25));
    const desired = s.pitch < 0 ? s.pitch * Math.sqrt(clearance) : s.pitch;
    const reserve = atan2(floor - p.y, lead);
    let actual = max(desired, reserve);
    const rollOver = clamp(85 / max(8, s.speed), 2.1, 5.8);
    actual = max(actual, s.slope - dt * rollOver);

    const step = s.speed * dt;
    const travel = step * cos(actual);
    const vert = step * sin(actual);
    p.x += vx * travel;
    p.z += vz * travel;
    const nextSurf = surfaceAt(site, p.x, p.z);
    const hardFloor = nextSurf.y + (nextSurf.water ? 0.32 : 0.65);
    const ceiling = nextSurf.groundY + 185;
    p.y = clamp(p.y + vert, hardFloor, ceiling);

    s.brake = damp(s.brake, brake ? 1 : 0, 7.9, dt);
    const skimTarget = nextSurf.water
      ? clamp((0.95 - (p.y - nextSurf.y)) / 0.55)
      : clamp((1.1 - (p.y - nextSurf.y)) / 0.6) * 0.45;
    s.skim = damp(s.skim, skimTarget, 16, dt);
    s.altitude = max(0, p.y - nextSurf.y);
    s.dive = damp(s.dive, clamp(-actual * 1.25), 10, dt);
    s.tuck = damp(s.tuck, clamp((s.dive - 0.22) * 1.2 + (diving ? 0.28 : 0)), 8.5, dt);
    s.slope = actual;
    s.glide = damp(s.glide, clamp(actual, -1.06, 1.02), actual > 0 ? 8.8 : 13.5, dt);

    // Trigger live Sierra Water wake ripples when skimming over the creek!
    if (nextSurf.water && s.altitude < 1.15 && this.time - this.rippleT > 0.14) {
      const sierra = waterMeshOf()?.userData?.sierra;
      if (sierra) {
        sierra.addRipple(p.x, p.z, clamp(0.65 + (1.15 - s.altitude) * 0.45, 0.5, 1.15));
        this.rippleT = this.time;
      }
    }
  }

  syncPose(dt) {
    const s = this.state;
    const p = this.p;
    const bob = 0.022 * (1 - s.skim) * sin(this.time * 1.65);
    this.eagle.root.position.set(p.x, p.y + bob, p.z);
    this.eagle.root.rotation.set(
      s.glide + 0.02 * sin(this.time * 2.1) * (1 - s.skim),
      s.yaw,
      s.bank + 0.014 * sin(this.time * 1.65),
      'YXZ',
    );
    this.eagle.update(dt, {
      time: this.time,
      speed: s.speed,
      bank: s.bank,
      pitch: s.glide,
      flap: s.flap,
      tuck: s.tuck,
      skim: s.skim,
    });

    // Keep Mover body synced so shadows, canopy exposure, and speed readout follow the eagle
    const b = this.m.body;
    if (b) {
      b.pos.copy(p);
      b.vel.set(-sin(s.yaw) * cos(s.glide) * s.speed, sin(s.glide) * s.speed, -cos(s.yaw) * cos(s.glide) * s.speed);
      b.yaw = s.yaw + PI;
    }
  }

  updateCamera(dt) {
    const { camera } = this.m.api;
    const s = this.state;
    const p = this.p;
    const wide = this.camMode === 1;
    const first = this.camMode === 2;

    this.eagle.root.visible = !first;
    const fast = clamp((s.speed - 16) / 28);
    const targetFov = (wide ? 62 : first ? 76 : 50) + fast * 16;
    camera.fov = damp(camera.fov, min(92, targetFov), 3.6, dt);
    camera.updateProjectionMatrix();

    const pitchOffset = (wide ? 0.24 : 0.15) + clamp(s.altitude / 150) * 0.22;
    const follow = s.glide > 0 ? 0.72 : 0.88;
    const camTarget = s.glide * follow - (first ? 0.05 : pitchOffset);
    this.camPitch = damp(this.camPitch, camTarget, 8.8, dt);
    this.camYaw += diff(s.yaw, this.camYaw) * -Math.expm1(-dt * 11.5);
    this.camBank = damp(this.camBank, s.bank * (first ? 0.45 : 0.17), 7.5, dt);

    const head = this.camYaw + 0.002 * sin(this.time * 1.8);
    const dip = clamp(this.camPitch + 0.0014 * cos(this.time * 2.6), -1.35, 1.15);

    if (first) {
      camera.position.set(p.x, p.y + 0.15, p.z);
      camera.rotation.set(dip, head, this.camBank, 'YXZ');
      return;
    }

    const dist = (wide ? 6.4 : 4.5) * max(1, 1.45 / max(0.6, camera.aspect));
    const offset = (wide ? 0.13 : 0.14) + 0.015 * fast;
    const a = clamp(dip - offset, -1.45, 1.45);
    const cx = p.x + sin(head) * cos(a) * dist;
    const cz = p.z + cos(head) * cos(a) * dist;
    let cy = p.y - sin(a) * dist;

    // Lift chase boom cleanly above slopes/ground behind the eagle
    let wanted = 0;
    const dx = cx - p.x,
      dz = cz - p.z;
    for (const t of [0.3, 0.6, 0.9, 1.05]) {
      const ground = surfaceAt(this.site, p.x + dx * t, p.z + dz * t).y;
      const raise = p.y + (ground + 0.85 - p.y) / t - cy;
      if (raise > wanted) wanted = min(dist * 0.9, raise);
    }
    this.relief = max(wanted, damp(this.relief, wanted, 6.2, dt));
    cy = max(surfaceAt(this.site, cx, cz).y + 0.65, cy + this.relief);

    camera.position.set(cx, cy, cz);
    const aim = atan2(p.y - cy, hypot(p.x - cx, p.z - cz)) + offset;
    this.viewPitch = this.viewPitch === null ? aim : clamp(damp(this.viewPitch, aim, 14.5, dt), aim - 0.22, aim + 0.16);
    camera.rotation.set(this.viewPitch, head, this.camBank, 'YXZ');
  }

  frame(dt) {
    const m = this.m;
    if (!m.on || !m.body || this.site !== ctx.site) {
      stopSession();
      return;
    }
    if (m.paused) return;
    dt = min(dt, 0.06);
    this.time += dt;

    const controls = this.readControls();
    let rem = dt;
    while (rem > 1e-6) {
      const step = min(1 / 120, rem);
      this.stepFlight(step, controls);
      rem -= step;
    }
    this.syncPose(dt);
    this.updateCamera(dt);

    if (this.hud) {
      this.hud.alt.textContent = `ALT ${Math.round(this.state.altitude)} m`;
      if (this.time > 9 && this.hud.hint) this.hud.hint.style.display = 'none';
    }
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    this.hud?.el?.remove();
    this.eagle.root.removeFromParent();
    const { m, home } = this;
    const { camera, controls } = m.api;
    if (home.tickOwn) m.rules.tick = home.tick;
    else delete m.rules.tick;
    if (m.animator?.fig?.group) m.animator.fig.group.visible = home.figVis;
    if (m.effects?.shadow?.mesh) m.effects.shadow.mesh.visible = true;

    // Drop the runner safely back onto solid ground near where the eagle exited (or home spot if over water)
    if (m.body && this.site?.groundAtWorld) {
      const surf = surfaceAt(this.site, this.p.x, this.p.z);
      const half = (this.site.half || 200) * 0.82;
      const valid = !surf.water && hypot(this.p.x, this.p.z) < half;
      if (valid) {
        m.body.pos.set(this.p.x, surf.groundY + 0.05, this.p.z);
        m.body.yaw = this.state.yaw + PI;
      } else {
        m.body.pos.copy(home.pos);
        m.body.yaw = home.yaw;
      }
      m.body.vel.set(0, 0, 0);
      m.body.state = 'ground';
      m.view?.snap?.(m.body);
    }

    camera.fov = home.fov;
    camera.up.copy(home.up);
    camera.updateProjectionMatrix();
    controls.enabled = home.controlsEnabled;
    m.rig?.resetFov?.();
    m.rig?.applyCam?.(true);
  }
}

function stopSession() {
  const cur = active;
  active = null;
  cur?.session?.dispose();
}

async function startSession(m) {
  const token = { m, session: null };
  active = token;
  let mod;
  try {
    mod = await loadEagle();
  } catch (e) {
    console.warn('eagle: ' + e.message);
    if (active === token) {
      active = null;
      wanted = false;
      m.say('Eagle mode could not be loaded', 3000);
      MODE.set('run');
    }
    return;
  }
  if (active !== token || !wanted || !m.on || !m.body || !ctx.site) {
    if (active === token) active = null;
    return;
  }
  cachedEagle ||= mod.createEagle();
  token.session = new EagleSession(m, cachedEagle, ctx.site);
}

function enter(m) {
  mover = m;
  wanted = true;
  if (!loopAdded) {
    loopAdded = true;
    onFrame(
      'eagle',
      (dt) => {
        if (active?.session) {
          active.session.frame(dt);
          return;
        }
        if (wanted && !active && mover?.on && mover.body && ctx.site) {
          startSession(mover);
        }
      },
      ORDER.camera + 1,
    );
  }
  if (!active && m.on && m.body && ctx.site) startSession(m);
}

function leave() {
  wanted = false;
  stopSession();
}

registerMode({
  id: 'eagle',
  label: 'Eagle',
  hint: 'Soar over the valley: A/D bank, W/S dive & climb, Space flap, Shift stoop, C flare, V camera',
  icon: EAGLE_ICON,
  order: 45,
  touch: ['jump', 'crouch'],
  enter,
  leave,
});
