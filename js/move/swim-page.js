// Swimming in the page (the rules: js/move/swim.js). Tells the rules where deep water is (the sea of a coast, js/world/shore/, or a pond's
// sheet, js/world/water.js), and shows and sounds what happens in it: the splash when he goes in, drops when he swims on top, bubbles under,
// rings where he comes up, the breath he has left, and once how one swims. He rides on the waves of the sea, and the drops and rings
// meet the face the sea draws (site.sea.height, js/world/shore/). Importing this file is all it takes (js/new.js).
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { sound } from '../audio.js';
import { touchDevice } from '../render/quality.js';
import { SWIM } from './swim.js';

let seenSite = null,
  seenRules = null,
  water = null,
  lookT = 0,
  told = 0,
  bob = 0;

// where the water is deep at a place: the sea's face, or the sheet of a pond or a creek (NaN where there is none; the rules ask how deep)
function waterOf(site) {
  if (site.sea) return site.sea.at;
  let L = null;
  ctx.siteGroup?.traverse((o) => {
    if (o.name === 'water' && o.userData.level?.at) L = o.userData.level;
  });
  return L ? (x, z) => L.at(x, z) : null;
}

// and the water of the design's pools, basins and rills (site.konstruktWater, js/design/structures-edit.js) before it
let bw = { base: null, built: null, fn: null };
function withBuilt(site, base) {
  const built = site.konstruktWater || null;
  if (!built) return base;
  if (bw.base !== base || bw.built !== built)
    bw = {
      base,
      built,
      fn: (x, z) => {
        const y = built(x, z);
        return y === y ? y : base ? base(x, z) : NaN;
      },
    };
  return bw.fn;
}

// ---- drops, rings and bubbles: a few hundred points and a few rings, made once
const MAX = 260;
const drops = {
  pos: new Float32Array(MAX * 3),
  vel: new Float32Array(MAX * 3),
  life: new Float32Array(MAX),
  kind: new Uint8Array(MAX), // 0 a drop in the air, 1 a bubble in the water
  next: 0,
  mesh: null,
  rings: [],
  group: null,
};
function ensureFx() {
  if (drops.group) return drops.group;
  const g = (drops.group = new THREE.Group());
  g.name = 'swim fx';
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(drops.pos, 3));
  geo.setAttribute('alpha', new THREE.BufferAttribute(drops.life, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uSize: { value: 26 } },
    vertexShader: `attribute float alpha; varying float vA; uniform float uSize;
      void main() { vA = alpha; vec4 mv = modelViewMatrix * vec4( position, 1.0 ); gl_Position = projectionMatrix * mv; gl_PointSize = alpha > 0.0 ? uSize * ( 0.5 + 0.5 * alpha ) / max( 1.0, - mv.z ) : 0.0; }`,
    fragmentShader: `varying float vA; void main() { vec2 c = gl_PointCoord - 0.5; float r = dot( c, c ); if ( r > 0.25 || vA <= 0.0 ) discard; gl_FragColor = vec4( 0.92, 0.97, 1.0, min( 1.0, vA * 1.6 ) * ( 1.0 - r * 3.2 ) ); }`,
  });
  drops.mesh = new THREE.Points(geo, mat);
  drops.mesh.frustumCulled = false;
  drops.mesh.renderOrder = 3;
  g.add(drops.mesh);
  for (let i = 0; i < 6; i++) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1, 48),
      new THREE.MeshBasicMaterial({ color: 0xeaf6f6, transparent: true, opacity: 0, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    ring.renderOrder = 2;
    ring.userData = { t: 9, T: 1, r: 1 };
    drops.rings.push(ring);
    g.add(ring);
  }
  return g;
}
function spray(x, y, z, n, up, out, kind = 0, life = 1) {
  for (let k = 0; k < n; k++) {
    const i = drops.next;
    drops.next = (i + 1) % MAX;
    const a = Math.random() * Math.PI * 2,
      s = out * (0.3 + Math.random());
    drops.pos.set([x + Math.cos(a) * 0.2, y + 0.05, z + Math.sin(a) * 0.2], i * 3);
    drops.vel.set([Math.cos(a) * s, up * (0.45 + Math.random() * 0.8), Math.sin(a) * s], i * 3);
    drops.life[i] = life * (0.6 + Math.random() * 0.4);
    drops.kind[i] = kind;
  }
}
function ring(x, y, z, r, T) {
  const R = drops.rings.reduce((a, b) => (a.userData.t / a.userData.T > b.userData.t / b.userData.T ? a : b));
  R.position.set(x, y + 0.03, z);
  R.userData = { t: 0, T, r };
  R.visible = true;
}
// level: the still water's; face(x, z): the sea's face there now (on the sea, the waves the sea draws), else the level
function stepFx(dt, level, face = () => level) {
  let any = false;
  const below = !!ctx.place?.shore?.under; // from under the water the rings on its face are not seen
  for (let i = 0; i < MAX; i++) {
    if (drops.life[i] <= 0) continue;
    any = true;
    const j = i * 3;
    if (drops.kind[i] === 1) {
      drops.vel[j + 1] = 0.7; // bubbles go up and wobble
      drops.pos[j] += Math.sin(drops.life[i] * 17 + i) * 0.01;
    } else drops.vel[j + 1] -= 9.81 * dt;
    drops.pos[j] += drops.vel[j] * dt;
    drops.pos[j + 1] += drops.vel[j + 1] * dt;
    drops.pos[j + 2] += drops.vel[j + 2] * dt;
    drops.life[i] -= dt * (drops.kind[i] === 1 ? 0.7 : 0.9);
    // the face where it is (only near the water: far over or under it the still level does)
    const near = Math.abs(drops.pos[j + 1] - level) < 1.5,
      top = drops.kind[i] === 0 && drops.vel[j + 1] > 0 ? -1e9 : near ? face(drops.pos[j], drops.pos[j + 2]) : level;
    if (
      (drops.kind[i] === 0 && drops.vel[j + 1] < 0 && drops.pos[j + 1] < top) ||
      (drops.kind[i] === 1 && drops.pos[j + 1] > top - 0.05)
    )
      drops.life[i] = 0;
  }
  drops.mesh.geometry.attributes.position.needsUpdate = any;
  drops.mesh.geometry.attributes.alpha.needsUpdate = true;
  for (const R of drops.rings) {
    const u = R.userData;
    if (!R.visible) continue;
    u.t += dt;
    const k = u.t / u.T;
    if (k >= 1) R.visible = false;
    R.material.visible = !below;
    R.position.y = face(R.position.x, R.position.z) + 0.03; // the rings ride the waves
    R.scale.setScalar(0.3 + u.r * Math.sqrt(k));
    R.material.opacity = 0.32 * (1 - k) * (1 - k);
  }
}

// ---- sounds: a plunge, the slap of a stroke; made from the noise the instrument has (js/audio.js), nothing to load
function splashSound(speed) {
  const I = sound.instrument;
  if (!I || !sound.running) return;
  const t = I.ac.currentTime,
    big = Math.min(1, speed / 18),
    n = I.ac.createBufferSource(),
    f = I.filter('bandpass', 900 + 1600 * big, 0.6),
    g = I.gain(0);
  n.buffer = I.hiss;
  n.connect(f).connect(g).connect(I.dry);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.25 + 0.5 * big, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.5 + 0.9 * big);
  n.start(t, Math.random() * 3, 1.6);
  const low = I.ac.createBufferSource(),
    lf = I.filter('lowpass', 220, 0.8),
    lg = I.gain(0);
  low.buffer = I.brown;
  low.connect(lf).connect(lg).connect(I.dry);
  lg.gain.setValueAtTime(0, t);
  lg.gain.linearRampToValueAtTime(0.5 * big + 0.1, t + 0.02);
  lg.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
  low.start(t, Math.random() * 3, 0.8);
  for (let k = 0; k < 5 + 10 * big; k++) {
    const o = I.ac.createOscillator(),
      og = I.gain(0),
      at = t + 0.05 + Math.random() * (0.3 + 0.5 * big),
      fr = 500 + Math.random() * 1800;
    o.frequency.setValueAtTime(fr, at);
    o.frequency.exponentialRampToValueAtTime(fr * 1.4, at + 0.05);
    og.gain.setValueAtTime(0.0001, at);
    og.gain.linearRampToValueAtTime(0.03 + 0.03 * Math.random(), at + 0.003);
    og.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
    o.connect(og).connect(I.dry);
    o.start(at);
    o.stop(at + 0.08);
  }
}
function strokeSound(speed) {
  const I = sound.instrument;
  if (!I || !sound.running) return;
  const t = I.ac.currentTime,
    n = I.ac.createBufferSource(),
    f = I.filter('bandpass', 1400 + Math.random() * 900, 0.8),
    g = I.gain(0);
  n.buffer = I.hiss;
  n.connect(f).connect(g).connect(I.dry);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.05 + 0.05 * Math.min(1, speed / 2), t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
  n.start(t, Math.random() * 3, 0.4);
}

// ---- the breath he has left, a bar of bubbles at the top of the screen
let bar = null;
function breathBar(show, air) {
  if (!bar) {
    const st = document.createElement('style');
    st.textContent = `#nsBreath { position: fixed; left: 50%; top: 58px; transform: translateX(-50%); z-index: 27; display: flex; align-items: center; gap: 7px;
      padding: 5px 11px; border-radius: 999px; background: rgba(8, 30, 40, 0.62); border: 1px solid rgba(160, 226, 240, 0.4); color: #dff6fb;
      font: 700 11px/1 system-ui, -apple-system, sans-serif; letter-spacing: 0.06em; text-transform: uppercase; pointer-events: none; transition: opacity 0.25s ease; }
      #nsBreath[hidden] { display: flex; opacity: 0; }
      #nsBreath .in { width: 120px; height: 8px; border-radius: 6px; background: rgba(255, 255, 255, 0.14); overflow: hidden; }
      #nsBreath .in b { display: block; height: 100%; border-radius: 6px; background: linear-gradient(90deg, #7fdcf0, #d9fbff); transition: width 0.15s linear; }
      #nsBreath.low .in b { background: linear-gradient(90deg, #ff7a62, #ffc0a8); }
      @media (max-width: 720px), (pointer: coarse) { #nsBreath { top: 160px; left: 14px; transform: none; } #nsBreath .in { width: 90px; } }`;
    document.head.append(st);
    bar = document.createElement('div');
    bar.id = 'nsBreath';
    bar.innerHTML = '<span>Air</span><span class="in"><b></b></span>';
    bar.hidden = true;
    document.body.append(bar);
  }
  bar.hidden = !show;
  if (!show) return;
  bar.querySelector('b').style.width = `${Math.round(air * 100)}%`;
  bar.classList.toggle('low', air < 0.25);
}

function tell(m, b) {
  const touch = touchDevice();
  if (told < 1 && b.state === 'swim' && b.swim.t > 0.8) {
    told = 1;
    m.say(
      touch
        ? 'Swimming. The stick swims, Crouch dives, Jump comes up, the moves on the right dance under water'
        : 'Swimming. WASD swim, Shift the crawl, C dives, Space comes up, 1 to 4 dance under water',
      6500,
    );
  }
}

function hookRules(m) {
  seenRules = m.rules;
  m.rules.events.on('splash', (e) => {
    const big = Math.min(1, e.speed / 16);
    spray(e.x, e.y, e.z, 30 + Math.round(90 * big), 3 + 7 * big, 0.8 + 1.6 * big, 0, 1.2);
    ring(e.x, e.y, e.z, 1.5 + 3 * big, 1.6 + big);
    ring(e.x, e.y, e.z, 0.8 + 1.5 * big, 1.1);
    for (let k = 0; k < 14 + 30 * big; k++) spray(e.x, e.y - 0.4 - Math.random() * 2.5 * big, e.z, 1, 0, 0.5, 1, 2.4);
    splashSound(e.speed);
  });
  m.rules.events.on('stroke', (e) => {
    const b = m.body;
    if (!b?.swim) return;
    const f = Math.sin(b.yaw),
      g = Math.cos(b.yaw);
    const x = b.pos.x + f * 0.6,
      z = b.pos.z + g * 0.6,
      y = ctx.site?.sea ? ctx.site.sea.height(x, z) : b.swim.level;
    spray(x, y, z, e.style === 'crawl' ? 5 : 3, 1.4, 0.45, 0, 0.6);
    strokeSound(e.speed);
  });
  m.rules.events.on('swim', (e) => {
    const b = m.body;
    if (!b) return;
    if (e.how === 'dive' && b.swim) {
      ring(b.pos.x, ctx.site?.sea ? ctx.site.sea.height(b.pos.x, b.pos.z) : b.swim.level, b.pos.z, 0.9, 1.1);
      splashSound(3);
    }
    if (e.how === 'walk') told = Math.min(told, 0);
  });
  m.rules.events.on('breath', (e) => {
    if (e.out) m.say('Out of breath: up for air', 2500);
  });
}

onFrame(
  'swim',
  (dt) => {
    const m = ctx.mover,
      site = ctx.site;
    if (!m?.rules || !site) return;
    if (m.rules !== seenRules) hookRules(m);
    if (site !== seenSite) {
      seenSite = site;
      water = null;
      lookT = 0;
      bob = 0;
      ctx.scene.add(ensureFx());
    }
    // the water is known once the place stands; a pond's sheet comes a little after the ground
    if (!water && site.opened && (lookT -= dt) <= 0) {
      lookT = 1;
      water = waterOf(site);
    }
    m.rules.water = withBuilt(site, water);
    const b = m.on ? m.body : null,
      run = m.paused ? 0 : Math.min(dt, 0.1);
    const S = b?.state === 'swim' ? b.swim : null;
    const sea = site.sea;
    stepFx(run, S ? S.level : (sea?.level ?? -1e9), sea ? (x, z) => sea.height(x, z) : undefined);
    breathBar(!!S && (S.under || S.air < 0.98), S ? S.air : 1);
    // bubbles from his mouth now and then under water
    if (S?.under && run > 0 && Math.random() < run * (S.move ? 9 : 3))
      spray(b.pos.x, b.pos.y + SWIM.mid + 0.4, b.pos.z, (1 + Math.random() * 2) | 0, 0, 0.05, 1, 1.8);
    // on the sea he rides the swell: the figure goes up and down with it, his rules keep the mean level
    const want = S && !S.under && site.sea ? site.sea.height(b.pos.x, b.pos.z) - site.sea.level : 0;
    bob += (want - bob) * Math.min(1, run * 6);
    m.group.position.y = bob;
    if (b && !m.paused) tell(m, b);
  },
  ORDER.body - 1, // before the body steps: the rules know where the water is from the first tick on
);
