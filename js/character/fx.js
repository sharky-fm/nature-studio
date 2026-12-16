// Two small effects at the figure's feet: the contact shadow on the ground and the pooled motion dust.
import * as THREE from 'three';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

function makeShadowTexture() {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 64;
  const cx = cv.getContext('2d');
  const g = cx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(8, 14, 10, 0.56)');
  g.addColorStop(0.55, 'rgba(8, 14, 10, 0.28)');
  g.addColorStop(1, 'rgba(8, 14, 10, 0)');
  cx.fillStyle = g;
  cx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  return t;
}
let SHADOW_TEX = null;

function sheet(m, size, n) {
  // a fine flat net instead of one square
  m.geometry?.dispose();
  const geo = (m.geometry = new THREE.PlaneGeometry(size, size, n, n).rotateX(-Math.PI / 2)),
    p = geo.attributes.position;
  m.userData.base = Float32Array.from({ length: p.count * 2 }, (_, i) => (i % 2 ? p.getZ(i >> 1) : p.getX(i >> 1)));
  m.frustumCulled = false;
  m.renderOrder = 2;
  Object.assign(m.material, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
}
function lay(m, x, y, z, X, Z, size, height) {
  // every knot of it onto the ground, but no more than steeply down over an edge
  const p = m.geometry.attributes.position,
    b = m.userData.base;
  for (let i = 0; i < p.count; i++) {
    const dx = b[i * 2] * size,
      dz = b[i * 2 + 1] * size,
      most = 0.1 + 2.2 * Math.hypot(dx, dz);
    p.setXYZ(i, dx, clamp(height(X + dx, Z + dz) - y, -most, most) + 0.03, dz);
  }
  p.needsUpdate = true;
}
// ------------------------------------------------------------------ Ground Contact Shadow
export class ContactShadow {
  constructor(parent) {
    SHADOW_TEX = SHADOW_TEX || makeShadowTexture();
    const mat = new THREE.MeshBasicMaterial({
      map: SHADOW_TEX,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2), mat);
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }
  update(x, z, footY, groundY, visible) {
    this.mesh.visible = visible;
    if (!visible) return;
    const h = Math.max(0, footY - groundY);
    this.mesh.position.set(x, groundY + 0.035, z);
    const scale = clamp(1 - h * 0.08, 0.35, 1.15);
    this.mesh.scale.setScalar(scale);
    this.mesh.material.opacity = clamp(0.85 - h * 0.11, 0.1, 0.85);
  }
  // The same shadow laid over what is there: height(x, z) → the ground under each point of it, so on a hill, a log or an edge it bends with it.
  // feet: [[x, z, how near the ground 0..1], ...] gives each foot a small dark patch of its own. Still one object, this.mesh, for whoever hides it.
  drape(x, z, footY, groundY, visible, height, feet = []) {
    const M = this.mesh;
    if (!this.soles) {
      sheet(M, 1.3, 12);
      this.soles = feet.map(() => {
        const m = new THREE.Mesh(undefined, M.material.clone());
        sheet(m, 0.46, 5);
        M.add(m);
        return m;
      });
    }
    M.visible = visible;
    if (!visible) return;
    const h = Math.max(0, footY - groundY);
    lay(M, x, groundY, z, x, z, clamp(1 - h * 0.08, 0.35, 1.15), height);
    M.position.set(x, groundY, z);
    M.material.opacity = clamp(0.8 - h * 0.14, 0.08, 0.8);
    this.soles.forEach((m, i) => {
      const [fx, fz, near] = feet[i];
      m.visible = near > 0.02;
      if (m.visible) {
        lay(m, fx, groundY, fz, fx, fz, 1, height);
        m.position.set(fx - x, 0, fz - z);
        m.material.opacity = 0.75 * near;
      }
    });
  }
}

// ------------------------------------------------------------------ Pooled Dust / Motion Juice Particles
export class DustPool {
  constructor(parent, count = 36, rand = Math.random) {
    this.rand = rand;
    this.group = new THREE.Group();
    const geo = new THREE.SphereGeometry(0.11, 6, 5);
    this.pool = [];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xe6dec8, transparent: true, opacity: 0, depthWrite: false });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      this.group.add(m);
      this.pool.push({ m, vel: new THREE.Vector3(), age: 9, life: 1, s0: 0.5, s1: 1.8 });
    }
    this.idx = 0;
    parent.add(this.group);
  }
  burst(pos, n = 5, { color = 0xe4dcc6, speed = 1.6, up = 1.2, life = 0.48, s0 = 0.45, s1 = 1.9 } = {}) {
    const { rand } = this;
    for (let i = 0; i < n; i++) {
      const p = this.pool[this.idx++ % this.pool.length];
      const ang = rand() * Math.PI * 2;
      const spd = speed * (0.4 + 0.6 * rand());
      p.m.position.set(pos.x + (rand() - 0.5) * 0.22, pos.y + 0.08, pos.z + (rand() - 0.5) * 0.22);
      p.vel.set(Math.cos(ang) * spd, up * (0.5 + 0.7 * rand()), Math.sin(ang) * spd);
      p.age = 0;
      p.life = life * (0.75 + 0.4 * rand());
      p.s0 = s0;
      p.s1 = s1;
      p.m.material.color.setHex(color);
      p.m.visible = true;
    }
  }
  tick(dt) {
    for (const p of this.pool) {
      if (!p.m.visible) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.m.visible = false;
        continue;
      }
      const u = p.age / p.life;
      p.m.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-4.5 * dt));
      p.vel.y += 0.4 * dt;
      p.m.scale.setScalar(p.s0 + (p.s1 - p.s0) * u);
      p.m.material.opacity = (1 - u) * (1 - u) * 0.55;
    }
  }
  clear() {
    for (const p of this.pool) p.m.visible = false;
  }
}
