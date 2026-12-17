// The two cameras of Move mode: a follow camera on the app's orbit controls and first person. Also says which way "forward on
// the stick" is. How the follow camera moves is in js/move/follow.js; followClassic() is the one of ?classic=1.
// The follow camera moves in ticks, like the body (it decides which way forward is, so it may not depend on the screen):
//   hold()       start of a frame: back to where the last tick left it (plus whatever the person turned since)
//   tick(dt)     after each tick
//   draw(alpha)  end of the frame: between the last two ticks. First person is placed here, on the drawn head.
import * as THREE from 'three';
import { clamp } from './common.js';
import { CLASSIC } from '../ui/flags.js';

const Follow = CLASSIC.value ? null : (await import('./follow.js')).Follow; // ?classic=1 does not even load it
const suitCam = CLASSIC.value ? null : (await import('./wingsuit-cam.js')).suitCam; // the wingsuit's camera, nor this

const FOV = 55;

export class CameraRig {
  constructor(m) {
    // m = the Mover
    this.m = m;
    this.cam = 'follow';
    this.look = { yaw: 0, pitch: -0.1 }; // look: first person
    this.camAnchor = new THREE.Vector3();
    this.camFov = FOV;
    this.autoCam = true;
    this.lastOrbit = -1e9; // helper camera on / off; the last time the view was turned by hand (s, on the Mover's own clock)
    this.from = { target: new THREE.Vector3(), position: new THREE.Vector3() };
    this.moved = false; // where the last tick started
    this.true = { target: new THREE.Vector3(), position: new THREE.Vector3() };
    this.drawn = { target: new THREE.Vector3(), position: new THREE.Vector3() };
    this.lags = false; // the last tick's camera, and the one on the screen
    this.chase = Follow && new Follow(this);
    m.api.controls.addEventListener('start', () => {
      this.lastOrbit = m.time;
    });
  }
  forward() {
    // a new unit vector each call
    if (this.cam === 'first') return new THREE.Vector3(Math.sin(this.look.yaw), 0, Math.cos(this.look.yaw));
    if (this.chase?.on) {
      const a = this.chase.heading();
      return new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a));
    }
    const fwd = this.m.api.controls.target.clone().sub(this.m.api.camera.position).setY(0);
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    return fwd.normalize();
  }
  root() {
    const b = this.m.body;
    return b
      ? this.m.posed
        ? this.m.animator.anchor('pelvis')
        : b.pos.clone().add(new THREE.Vector3(0, 0.95, 0))
      : null;
  }
  resetFov() {
    const { camera } = this.m.api;
    if (Math.abs(camera.fov - FOV) > 0.05) {
      camera.fov = FOV;
      camera.updateProjectionMatrix();
    }
    this.camFov = FOV;
  }
  applyCam(reset = false) {
    const m = this.m,
      { camera, controls } = m.api,
      b = m.body;
    if (!m.on) return;
    this.hold();
    this.moved = false;
    if (this.cam === 'first' && b) {
      controls.enabled = false;
      if (m.animator.firstPerson) {
        m.fig.group.visible = true;
        m.animator.firstPerson(true);
      } else m.fig.group.visible = false; // the athlete looks down on himself
      if (reset) this.look.yaw = b.yaw;
    } else {
      controls.enabled = true;
      if (b) m.fig.group.visible = true;
      m.animator.firstPerson?.(false);
      if (b && reset) {
        controls.stopMotion?.();
        if (this.chase) {
          this.lastOrbit = -1e9;
          this.chase.reset(b.yaw);
          camera.lookAt(controls.target);
          return;
        }
        const r = this.root(),
          back = new THREE.Vector3(Math.sin(b.yaw), 0, Math.cos(b.yaw)).multiplyScalar(-6.0);
        this.camAnchor.copy(r).add(new THREE.Vector3(0, 0.55, 0));
        controls.target.copy(this.camAnchor);
        camera.position
          .copy(this.camAnchor)
          .add(back)
          .add(new THREE.Vector3(0, 2.2, 0));
        const gy = m.terrainY(camera.position.x, camera.position.z);
        if (camera.position.y < gy + 1.35) camera.position.y = gy + 1.35;
        controls.update();
      }
    }
  }
  setCam(mode) {
    this.cam = mode;
    this.applyCam(true);
    this.m.api.onPanel();
  }
  applyGhostCam(P) {
    // a replay without a body: look at where it starts
    const { camera, controls } = this.m.api;
    controls.target.copy(P).add(new THREE.Vector3(0, 1.2, 0));
    camera.position.copy(P).add(new THREE.Vector3(6, 4, 6));
    controls.update();
  }

  hold() {
    if (!this.lags) return;
    this.lags = false;
    const now = { target: this.m.api.controls.target, position: this.m.api.camera.position },
      turned = ['target', 'position'].some((k) => now[k].distanceToSquared(this.drawn[k]) > 1e-14);
    for (const k of ['target', 'position'])
      if (turned) now[k].add(this.true[k]).sub(this.drawn[k]);
      else now[k].copy(this.true[k]); // copied, not added up: the same to the last bit at every frame rate
  }
  tick(dt) {
    if (this.cam === 'first') return this.padLook(dt);
    const { camera, controls } = this.m.api;
    this.padLook(dt);
    this.from.target.copy(controls.target);
    this.from.position.copy(camera.position);
    this.moved = true;
    this.follow(dt);
  }
  // the right stick of a gamepad turns the view, like a drag with the mouse
  padLook(dt) {
    const g = this.m.pad.gamepad;
    if (this.m.pad.today || !g.on || !(g.lx || g.ly)) return;
    const curve = (v) => v * (0.35 + 0.65 * Math.abs(v)),
      yaw = -curve(g.lx) * 3.2 * dt,
      pitch = curve(g.ly) * 2 * dt;
    if (this.cam === 'first') {
      this.look.yaw += yaw;
      this.look.pitch = clamp(this.look.pitch - pitch, -1.3, 1.3);
      return;
    }
    const { camera, controls } = this.m.api;
    if (this.chase?.on && controls.turned) {
      // the follow camera takes it as a turn by hand, and looks up at the sky past him when the lens is down at the ground (js/move/follow.js byHand)
      const H = controls.turned;
      H.a += yaw;
      H.e += pitch;
      H.n++;
      this.lastOrbit = this.m.time;
      return;
    }
    const o = camera.position.clone().sub(controls.target),
      r = o.length(),
      az = Math.atan2(o.x, o.z) + yaw,
      el = clamp(Math.asin(clamp(o.y / r, -1, 1)) + pitch, -0.15, 1.35);
    camera.position.set(
      controls.target.x + Math.sin(az) * Math.cos(el) * r,
      controls.target.y + Math.sin(el) * r,
      controls.target.z + Math.cos(az) * Math.cos(el) * r,
    );
    this.lastOrbit = this.m.time;
  }
  draw(alpha) {
    if (this.cam === 'first') return this.firstPerson();
    if (!this.moved) return;
    for (const [k, v] of [
      ['target', this.m.api.controls.target],
      ['position', this.m.api.camera.position],
    ]) {
      this.true[k].copy(v);
      if (alpha < 1) v.lerpVectors(this.from[k], this.true[k], alpha);
      this.drawn[k].copy(v);
    }
    this.lags = true;
  }
  followCam(dt = 1 / 60) {
    this.hold();
    if (this.cam === 'first') this.firstPerson();
    else this.follow(dt);
  } // one step at once, drawn as it is

  follow(dt) {
    const b = this.m.body;
    if (!b) return;
    if (this.studio) return this.studio(this, dt); // the Move Library looks at its stage (js/move/library-mode.js)
    if (suitCam && b.state === 'skydive' && b.trick?.suit) {
      if (!this.inSuit) this.inSuit = this.suitFresh = true;
      return suitCam(this, dt); // in the wingsuit: behind him along his path (js/move/wingsuit-cam.js)
    }
    if (this.inSuit) {
      this.inSuit = false;
      this.chase?.reset(b.yaw);
    }
    if (this.chase) this.chase.step(dt);
    else this.followClassic(dt);
  }
  followClassic(dt) {
    const m = this.m,
      { camera, controls } = m.api,
      b = m.body;
    // Critically-damped spring follow anchor: rock-solid horizontally with gentle look-ahead,
    // softly damped vertically over uneven LiDAR terrain so micro-bumps never shake the horizon!
    const sp = b.state === 'swing' ? b.swing?.sim?.live?.speed || 0 : Math.hypot(b.vel.x, b.vel.z);
    const want = this.root()
      .clone()
      .add(new THREE.Vector3(0, 0.55, 0));
    if (sp > 0.6 && b.state !== 'climb') {
      const la = clamp((sp - 0.6) * 0.12, 0, 0.55);
      want.x += Math.sin(b.yaw) * la;
      want.z += Math.cos(b.yaw) * la;
    }
    const axz = 1 - Math.exp(-16 * clamp(dt, 0.001, 0.08));
    const ay = 1 - Math.exp(-(b.state === 'air' || b.state === 'swing' ? 14 : 8.5) * clamp(dt, 0.001, 0.08));
    const nextAnchor = new THREE.Vector3(
      this.camAnchor.x + (want.x - this.camAnchor.x) * axz,
      this.camAnchor.y + (want.y - this.camAnchor.y) * ay,
      this.camAnchor.z + (want.z - this.camAnchor.z) * axz,
    );
    const delta = nextAnchor.clone().sub(this.camAnchor);
    this.camAnchor.copy(nextAnchor);
    controls.target.add(delta);
    camera.position.add(delta);

    // Dynamic speed FOV kick (55° → 62.5° when sprinting/swinging/chaining flow!)
    const targetFov =
      FOV + clamp((sp - 2.6) * 1.9, 0, 6.5) + (m.flow.chain > 1 ? Math.min(2.0, m.flow.chain * 0.4) : 0);
    const nextFov = this.camFov + (targetFov - this.camFov) * (1 - Math.exp(-5 * clamp(dt, 0.001, 0.08)));
    if (Math.abs(nextFov - this.camFov) > 0.04) {
      this.camFov = nextFov;
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }

    // Helper camera: gently glides behind you as you run/steer; a manual orbit drag wins for 1.8 s
    const w = m.intent || m.pad.wish();
    if (
      this.autoCam &&
      sp > 0.9 &&
      w.mag > 0.25 &&
      m.time - this.lastOrbit > 1.8 &&
      b.state !== 'swing' &&
      b.state !== 'climb'
    ) {
      const o = camera.position.clone().sub(controls.target),
        az = Math.atan2(o.x, o.z),
        wantAz = Math.atan2(-Math.sin(b.yaw), -Math.cos(b.yaw));
      const align = w.y > 0.1 ? 2.1 : 0.75;
      const d =
        Math.atan2(Math.sin(wantAz - az), Math.cos(wantAz - az)) * Math.min(1, align * dt * Math.min(1, sp / 3));
      const c = Math.cos(d),
        s2 = Math.sin(d),
        x = o.x * c + o.z * s2,
        z = -o.x * s2 + o.z * c;
      o.x = x;
      o.z = z;
      const L = o.length();
      if (m.run && (L > 10.5 || L < 4.2)) o.multiplyScalar(clamp(L, 4.2, 10.5) / L);
      camera.position.copy(controls.target).add(o);
    }
    const gy = m.terrainY(camera.position.x, camera.position.z);
    if (camera.position.y < gy + 1.15) camera.position.y = gy + 1.15;
  }
  firstPerson() {
    // the body turns to the view in the rules (intent.look)
    const m = this.m,
      { camera } = m.api,
      b = m.body;
    if (!b) return;
    const eye = m.posed ? m.animator.anchor('eyes') : b.pos.clone().add(new THREE.Vector3(0, 1.65, 0));
    camera.position.copy(eye);
    const d = new THREE.Vector3(
      Math.sin(this.look.yaw) * Math.cos(this.look.pitch),
      Math.sin(this.look.pitch),
      Math.cos(this.look.yaw) * Math.cos(this.look.pitch),
    );
    if (this.chase) {
      const sp = Math.hypot(b.vel.x, b.vel.z),
        wide = this.chase.fovBase() + 9 + 5 * clamp((sp - 3.4) / 4, 0, 1);
      this.camFov += (wide - this.camFov) * 0.05;
      if (Math.abs(camera.fov - this.camFov) > 0.02) {
        camera.fov = this.camFov;
        camera.updateProjectionMatrix();
      }
    }
    camera.lookAt(eye.clone().add(d));
  }
}
