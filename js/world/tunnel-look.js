// What one sees and hears of the wind tunnel (js/move/tunnel.js has the numbers): the glass tube over its net and its fan, the hood where the air turns,
// the room with its door, the ramp, the air itself as thin streaks, and the sound of it. Only loaded where there is one (js/move/tunnel-page.js).
//   const L = new TunnelLook(T);  scene.add(L.group);  L.frame(dt, u, level, eye, him);  L.dispose()   u: air speed (m/s), eye: the camera, him: where he is
//   const S = new TunnelSound(instrument);  S.frame(u, inside 0..1, far in m);  S.stop()
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { defineMaterial, mat, newMat } from '../render/materials.js';
import { setShadows } from '../render/shadows.js';
import { TUBE } from '../move/tunnel.js';

const { sin, cos, PI, hypot, max, min } = Math,
  both = THREE.DoubleSide;
defineMaterial('tunnelGlass', {
  type: 'standard',
  color: 0xbfe2ea,
  transparent: true,
  opacity: 0.17,
  roughness: 0.08,
  metalness: 0,
  side: both,
  depthWrite: false,
  shadow: 'none',
});
defineMaterial('tunnelSteel', { type: 'standard', color: 0xb9c2c8, roughness: 0.42, metalness: 0.55, shadow: 'both' });
defineMaterial('tunnelDark', { type: 'standard', color: 0x2a3034, roughness: 0.8, side: both, shadow: 'receive' });
defineMaterial('tunnelWall', { type: 'standard', color: 0xd9d6cd, roughness: 0.85, shadow: 'both' });
defineMaterial('tunnelFloor', { type: 'standard', color: 0x565d60, roughness: 0.9, shadow: 'receive' });
defineMaterial('tunnelOrange', { type: 'standard', color: 0xe8742c, roughness: 0.5, shadow: 'both' });
defineMaterial('tunnelLight', { type: 'basic', color: 0xfff0cf });
defineMaterial('tunnelNet', { type: 'line', color: 0x8d979c, transparent: true, opacity: 0.75 });
defineMaterial('tunnelSign', { type: 'basic' });
defineMaterial('tunnelAir', {
  type: 'shader',
  kind: 'helper',
  shadow: 'none',
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  fog: false,
});

const box = (w, h, d, x, y, z, ry = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  return g.translate(x, y, z);
};
// a post between two points
const bar = (ax, ay, az, bx, by, bz, r, n = 8) => {
  const a = new THREE.Vector3(ax, ay, az),
    d = new THREE.Vector3(bx, by, bz).sub(a),
    g = new THREE.CylinderGeometry(r, r, d.length(), n, 1);
  g.translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate(a.x, a.y, a.z);
};
const pane = (ax, az, bx, bz, lo, hi) => {
  const w = hypot(bx - ax, bz - az),
    g = new THREE.PlaneGeometry(w, hi - lo);
  g.rotateY(Math.atan2(-(bz - az), bx - ax));
  return g.translate((ax + bx) / 2, (lo + hi) / 2, (az + bz) / 2);
};
const join = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));

export class TunnelLook {
  constructor(T) {
    this.T = T;
    this.way = 0; // m: how far the air has gone
    const { R, H, door, room, ramp } = TUBE,
      G = (this.group = new THREE.Group()),
      low = T.low - T.F, // everything here is over the net
      add = (geo, role, more) => {
        const m = new THREE.Mesh(geo, more ? newMat(role, more) : mat(role));
        G.add(m);
        return m;
      };
    G.name = 'wind-tunnel';
    G.position.set(T.x, T.F, T.z);
    G.rotation.y = T.yaw;

    // ---- the plinth with the pit, the floor round the net
    const half = room.half + 0.1,
      back = -R - 0.45,
      slab = new THREE.Shape([
        new THREE.Vector2(-half, -room.to),
        new THREE.Vector2(half, -room.to),
        new THREE.Vector2(half, -back),
        new THREE.Vector2(-half, -back),
      ]);
    slab.holes.push(new THREE.Path().absarc(0, 0, R - 0.02, 0, PI * 2, true));
    const floor = new THREE.ExtrudeGeometry(slab, { depth: 0.1, bevelEnabled: false, curveSegments: 48 });
    floor.rotateX(-PI / 2).translate(0, -0.1, 0);
    add(floor, 'tunnelFloor');
    const long = room.to - back,
      mid = (room.to + back) / 2,
      t = 0.16;
    add(
      join([
        box(t, -low, long, -half + t / 2, low / 2 - 0.06, mid),
        box(t, -low, long, half - t / 2, low / 2 - 0.06, mid),
        box(half * 2, -low, t, 0, low / 2 - 0.06, back + t / 2),
        box(half * 2, -low, t, 0, low / 2 - 0.06, room.to - t / 2),
      ]),
      'tunnelWall',
    );
    const pit = new THREE.CylinderGeometry(R, R, 1.06, 48, 1, true).translate(0, -0.53, 0);
    add(join([pit, new THREE.CircleGeometry(R, 48).rotateX(-PI / 2).translate(0, -1.04, 0)]), 'tunnelDark');

    // ---- the fan under the net
    const blades = [new THREE.CylinderGeometry(0.42, 0.5, 0.34, 24)];
    for (let k = 0; k < 7; k++) {
      const b = new THREE.BoxGeometry(0.46, 0.035, R - 0.55);
      b.rotateZ(0.5);
      b.translate(0, 0, 0.42 + (R - 0.55) / 2);
      b.rotateY((k * PI * 2) / 7);
      blades.push(b);
    }
    this.fan = add(join(blades), 'tunnelSteel');
    this.fan.position.y = -0.72;

    // ---- the net
    const net = [],
      step = 0.15,
      r = R - 0.03;
    for (let a = -Math.floor(r / step) * step; a <= r; a += step) {
      const c = Math.sqrt(max(0, r * r - a * a));
      net.push(a, 0, -c, a, 0, c, -c, 0, a, c, 0, a);
    }
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.Float32BufferAttribute(net, 3));
    G.add(new THREE.LineSegments(lines, mat('tunnelNet')));

    // ---- the tube: panes of glass between steel posts, rings round it, the hood on top
    const panes = T.panes(),
      glass = panes.map(([a, b]) => pane(R * sin(a), R * cos(a), R * sin(b), R * cos(b), 0, H)),
      steel = [],
      ring = (y, rad, thick) =>
        steel.push(new THREE.TorusGeometry(rad, thick, 8, 64).rotateX(PI / 2).translate(0, y, 0));
    glass.push(pane(-door.half, T.sill, door.half, T.sill, door.high, H));
    for (const [a] of panes)
      if (a !== panes[0][0]) steel.push(bar(R * sin(a), 0, R * cos(a), R * sin(a), H, R * cos(a), 0.022, 6));
    for (const y of [H * 0.25, H * 0.5, H * 0.75]) ring(y, R + 0.02, 0.028);
    ring(0.02, R + 0.02, 0.05);
    ring(H, R + 0.03, 0.07);
    const frame = [];
    for (const s of [-1, 1]) frame.push(bar(s * door.half, 0, T.sill, s * door.half, door.high, T.sill, 0.034));
    frame.push(bar(-door.half, door.high, T.sill, door.half, door.high, T.sill, 0.034));
    const hood = new THREE.LatheGeometry(
      [
        [R, 0],
        [R + 0.12, 0.35],
        [R + 0.46, 0.8],
        [R + 0.5, 1.05],
      ].map((p) => new THREE.Vector2(...p)),
      64,
    ).translate(0, H, 0);
    add(hood, 'tunnelWall', { side: both });
    const vanes = [];
    for (let k = 0; k < 24; k++) {
      const a = (k * PI) / 12;
      vanes.push(box(0.05, 0.52, 0.55, (R + 0.2) * sin(a), H + 1.3, (R + 0.2) * cos(a), a + 0.6));
    }
    add(join(vanes), 'tunnelSteel');
    add(
      join([
        new THREE.CylinderGeometry(R + 0.5, R + 0.5, 0.3, 64).translate(0, H + 1.75, 0),
        new THREE.ConeGeometry(R * 0.8, 0.9, 48).rotateX(PI).translate(0, H + 1.2, 0),
      ]),
      'tunnelOrange',
    );
    // a ring of light under the hood, and one at the net
    add(
      join([
        new THREE.TorusGeometry(R - 0.05, 0.03, 6, 64).rotateX(PI / 2).translate(0, H - 0.12, 0),
        new THREE.TorusGeometry(R + 0.08, 0.018, 6, 64).rotateX(PI / 2).translate(0, 0.09, 0),
      ]),
      'tunnelLight',
    );

    // ---- the room: glass round it, posts at the corners, a bench, helmets, the desk with the wind in hand
    const { from, to, high, gap } = room,
      w = room.half,
      chord = Math.sqrt(R * R - from * from);
    for (const s of [-1, 1]) {
      glass.push(
        pane(s * chord, from, s * w, from, 0, high),
        pane(s * w, from, s * w, to, 0, high),
        pane(s * w, to, s * gap, to, 0, high),
      );
      for (const z of [from, (from + to) / 2, to]) steel.push(bar(s * w, 0, z, s * w, high, z, 0.035));
      steel.push(bar(s * w, high, from, s * w, high, to, 0.035));
      frame.push(bar(s * gap, 0, to, s * gap, high, to, 0.04));
    }
    glass.push(new THREE.PlaneGeometry(w * 2, to - from).rotateX(-PI / 2).translate(0, high, (from + to) / 2));
    for (const z of [from, (from + to) / 2, to]) steel.push(bar(-w, high, z, w, high, z, 0.035));
    add(join(glass), 'tunnelGlass').renderOrder = 3;
    // the two orange door frames stand where the eye goes to watch him: they fade when it comes close (frame(), eye)
    this.frames = add(join(frame), 'tunnelOrange', { transparent: true });
    this.doors = [new THREE.Vector3(0, door.high / 2, T.sill), new THREE.Vector3(0, high / 2, to)];
    this.eye = new THREE.Vector3();
    this.him = new THREE.Vector3();
    this.way3 = new THREE.Vector3();
    this.at3 = new THREE.Vector3();
    const bench = [box(0.42, 0.06, 2.6, w - 0.36, 0.46, 4.9)];
    for (const z of [3.8, 6]) bench.push(box(0.36, 0.44, 0.06, w - 0.36, 0.22, z));
    add(join(bench), 'wood');
    const hats = [];
    for (const [k, z] of [4.1, 4.75, 5.4].entries())
      hats.push(
        new THREE.SphereGeometry(0.135, 20, 12, 0, PI * 2, 0, PI * 0.62).rotateY(k).translate(w - 0.36, 0.56, z),
      );
    add(join(hats), 'tunnelOrange');
    add(join([box(0.5, 0.95, 1.1, -w + 0.4, 0.475, 3.1), box(0.56, 0.05, 1.2, -w + 0.42, 0.97, 3.1)]), 'tunnelDark');
    this.dial = sign(512, 128);
    const dial = add(new THREE.PlaneGeometry(0.9, 0.225), 'tunnelSign', { map: this.dial.map });
    dial.position.set(-w + 0.44, 1.2, 3.1);
    dial.rotation.set(0, PI / 2, 0);
    dial.rotation.order = 'YXZ';
    dial.rotation.x = -0.35;

    // ---- the ramp and the sign over the way in
    const R0 = T.foot - T.F,
      rise = hypot(ramp.long, R0),
      tilt = Math.atan2(-R0, ramp.long);
    const slope = new THREE.BoxGeometry(ramp.half * 2, 0.12, rise);
    slope.rotateX(tilt).translate(0, R0 / 2 - 0.06, to + ramp.long / 2);
    add(slope, 'tunnelFloor');
    for (const s of [-1, 1]) {
      const x = s * ramp.half;
      steel.push(
        bar(x, 0.95, to, x, R0 + 0.95, to + ramp.long, 0.028),
        bar(x, -0.1, to, x, 0.95, to, 0.028),
        bar(x, R0 - 0.1, to + ramp.long, x, R0 + 0.95, to + ramp.long, 0.028),
        bar(x, R0 / 2 - 0.1, to + ramp.long / 2, x, R0 / 2 + 0.95, to + ramp.long / 2, 0.028),
      );
    }
    add(join(steel), 'tunnelSteel');
    this.name = sign(1024, 160);
    this.name.draw('WIND TUNNEL', '#f4f1e8', '#20272b');
    const board = add(new THREE.PlaneGeometry(3.2, 0.5), 'tunnelSign', { map: this.name.map });
    board.position.set(0, high + 0.32, to + 0.02);

    setShadows(G);
    this.air = this.streaks();
    G.add(this.air);
  }
  // thin lines that go up with the air: their places are worked out on the graphics card from how far the air has gone
  streaks(n = 150) {
    const { R, H } = TUBE,
      at = [],
      how = [];
    for (let k = 0; k < n; k++) {
      const a = k * 2.39996,
        d = (R - 0.12) * Math.sqrt((k + 0.5) / n),
        f = (k * 0.61803) % 1,
        v = 0.75 + 0.5 * ((k * 0.7548) % 1);
      for (const end of [0, 1]) {
        at.push(d * sin(a), 0, d * cos(a));
        how.push(f, v, end);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute('how', new THREE.Float32BufferAttribute(how, 3));
    const m = newMat('tunnelAir', {
        uniforms: { uWay: { value: 0 }, uFast: { value: 0 }, uHigh: { value: H } },
        vertexShader: `attribute vec3 how; uniform float uWay, uFast, uHigh; varying float vA;
          void main() {
            float y = fract( how.x + uWay * how.y / uHigh ) * uHigh, l = how.z * ( 0.25 + 1.5 * uFast );
            vec3 p = position; p.y = min( y + l, uHigh );
            vA = ( 1.0 - how.z ) * smoothstep( 0.0, 1.2, y ) * ( 1.0 - smoothstep( uHigh - 2.5, uHigh - 0.2, y ) ) * uFast;
            gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
          }`,
        fragmentShader:
          'varying float vA; void main() { gl_FragColor = vec4( vec3( 0.75, 0.88, 0.95 ) * vA * 0.75, vA ); }',
      }),
      L = new THREE.LineSegments(g, m);
    L.frustumCulled = false;
    L.raycast = () => {};
    return L;
  }
  frame(dt, u, level, eye, him) {
    if (eye) {
      const e = this.group.worldToLocal(this.eye.copy(eye)),
        h = him && this.group.worldToLocal(this.him.copy(him)),
        // how far a door is from the eye, or from the line between the eye and him where it stands between them
        off = (d) => {
          let n = d.distanceTo(e);
          if (h) {
            const v = this.way3.subVectors(h, e),
              t = v.dot(this.at3.subVectors(d, e)) / max(1e-6, v.lengthSq());
            if (t > 0 && t < 1) n = min(n, e.clone().addScaledVector(v, t).distanceTo(d) + 0.4);
          }
          return n;
        },
        near = min(...this.doors.map(off)),
        o = min(1, max(0.12, (near - 1.6) / 1.6)),
        F = this.frames.material;
      if (o !== F.opacity) {
        F.opacity = o;
        F.depthWrite = o > 0.99;
      }
    }
    this.way = (this.way + u * 0.32 * dt) % 1e4; // a third of its real speed: the eye can follow that
    const q = this.air.material.uniforms;
    q.uWay.value = this.way;
    q.uFast.value = min(1, u / 52);
    this.air.visible = u > 3;
    this.fan.rotation.y += u * 0.42 * dt;
    const words = level ? `${Math.round(u * 3.6)} km/h` : 'OFF';
    if (words !== this.words) {
      this.words = words;
      this.dial.draw(words, '#ffb65c', '#101517');
    }
  }
  dispose() {
    this.group.parent?.remove(this.group);
    this.group.traverse((o) => {
      o.geometry?.dispose();
    });
    this.air.material.dispose();
    this.frames.material.dispose();
    this.dial.map.dispose();
    this.name.map.dispose();
  }
}
function sign(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d'),
    map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return {
    map,
    draw(text, ink, paper) {
      x.fillStyle = paper;
      x.fillRect(0, 0, w, h);
      x.fillStyle = ink;
      x.font = `700 ${Math.round(h * 0.62)}px system-ui, -apple-system, sans-serif`;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(text, w / 2, h * 0.54, w * 0.92);
      map.needsUpdate = true;
    },
  };
}

// The sound: a deep roar and a rush over it. In the tube it is all round him; from outside it comes dull through the glass.
export class TunnelSound {
  constructor(I) {
    this.I = I;
    this.out = I.gain(0.9);
    this.out.connect(I.dry);
    const add = (buffer, ...f) => {
      const s = I.loop(buffer),
        g = I.gain(0);
      let x = s;
      for (const n of f) {
        x.connect(n);
        x = n;
      }
      x.connect(g).connect(this.out);
      return { s, f, g };
    };
    this.roar = add(I.brown, I.filter('lowpass', 260, 0.6));
    this.rush = add(I.hiss, I.filter('bandpass', 900, 0.45));
    this.hum = add(I.brown, I.filter('bandpass', 96, 7)); // the fan's own note
  }
  frame(u, inside, far) {
    const set = (p, v) => p.setTargetAtTime(v, this.I.ac.currentTime, 0.12),
      k = u / 50,
      near = inside ? 1 : 0.34 / (1 + (max(0, far - 2.4) / 4) ** 2);
    set(this.roar.g.gain, 0.62 * k * k * near);
    set(this.roar.f[0].frequency, inside ? 240 + 210 * k : 170);
    set(this.rush.g.gain, inside ? 0.26 * k * k * k : 0.03 * k * near);
    set(this.rush.f[0].frequency, 500 + 800 * k);
    set(this.hum.g.gain, 0.5 * Math.min(1, k) * near);
    set(this.hum.f[0].frequency, 42 + 58 * k);
  }
  stop() {
    for (const x of [this.roar, this.rush, this.hum]) {
      try {
        x.s.stop();
      } catch {
        /* not started */
      }
    }
    this.out.disconnect();
  }
}
