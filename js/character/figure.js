// The stylized 3D explorer: its meshes, and the smooth blend from the last joints to the new ones.
// Takes the joint dictionary that js/character/pose.js makes (any other source of those joints will do).
import * as THREE from 'three';
import { JOINT_KEYS } from './pose.js';

const UP = new THREE.Vector3(0, 1, 0);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Build a limb mesh oriented along +Y from y=0 to y=1 so scaling Y = length aligns cleanly between two joints.
function unitLimb(rTop, rBot, mat) {
  const g = new THREE.CylinderGeometry(rTop, rBot, 1, 10, 1);
  g.translate(0, 0.5, 0);
  return new THREE.Mesh(g, mat);
}

export class StylizedFigure {
  constructor({ ghost = false, accent = 0x2f8a82 } = {}) {
    this.ghost = ghost;
    this.group = new THREE.Group();
    this.smoothJ = null;

    const mk = (color, roughness = 0.72) => {
      if (ghost) {
        return new THREE.MeshLambertMaterial({
          color: 0xc8a2ff,
          transparent: true,
          opacity: 0.44,
          depthWrite: false,
        });
      }
      return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05 });
    };

    const mJacket = mk(accent, 0.65); // forest-teal athletic jacket
    const mJacketDark = mk(0x1f5a56, 0.72); // collar / cuffs / shoulder trim
    const mPants = mk(0x323b37, 0.8); // charcoal climbing pants
    const mSkin = mk(0xf0c7a2, 0.68); // warm skin
    const mHair = mk(0x3b2a1e, 0.85); // dark brown hair
    const mCap = mk(0xd88c3a, 0.72); // warm ochre-gold explorer cap & pack
    const mPackDark = mk(0x523c2a, 0.82); // pack trim / belt
    const mShoe = mk(0xd96841, 0.7); // terracotta trail shoes
    const mSole = mk(0xebe5d6, 0.85); // light shoe soles
    const mEye = mk(0x1b1f1c, 0.4);

    // ---- Torso assembly (oriented with pelvis -> chest & facing direction)
    this.torso = new THREE.Group();
    const chestMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.22, 6, 12), mJacket);
    chestMesh.scale.set(1.18, 1.0, 0.82);
    chestMesh.position.set(0, 0.34, 0);
    this.torso.add(chestMesh);

    const waistMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.13, 0.18, 10), mJacketDark);
    waistMesh.scale.set(1.12, 1, 0.82);
    waistMesh.position.set(0, 0.14, 0);
    this.torso.add(waistMesh);

    const pelvisMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.135, 0.08, 5, 10), mPants);
    pelvisMesh.scale.set(1.14, 0.9, 0.84);
    pelvisMesh.position.set(0, 0.03, 0);
    this.torso.add(pelvisMesh);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.105, 0.06, 10), mJacketDark);
    collar.position.set(0, 0.5, 0);
    this.torso.add(collar);

    // Compact outdoor daypack on back (-Z in torso local space where +Z is forward!)
    if (!ghost) {
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.12), mCap);
      pack.position.set(0, 0.31, -0.155);
      this.torso.add(pack);
      const packTop = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.13), mPackDark);
      packTop.position.set(0, 0.44, -0.155);
      this.torso.add(packTop);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.32, 0.02), mCap);
      stripe.position.set(0, 0.32, 0.13);
      this.torso.add(stripe);
    }
    this.group.add(this.torso);

    // ---- Head assembly (oriented with neck -> head & look direction)
    this.headGrp = new THREE.Group();
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.118, 14, 12), mSkin);
    skull.scale.set(0.94, 1.06, 0.98);
    this.headGrp.add(skull);

    // Hair / cap dome + forward brim so facing direction is unmistakable from every angle
    const capDome = new THREE.Mesh(new THREE.SphereGeometry(0.123, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), mCap);
    capDome.position.set(0, 0.015, -0.005);
    this.headGrp.add(capDome);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.018, 0.11), mCap);
    brim.position.set(0, 0.042, 0.11);
    brim.rotation.x = 0.14;
    this.headGrp.add(brim);

    if (!ghost) {
      const hairBack = new THREE.Mesh(
        new THREE.SphereGeometry(0.116, 10, 8, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.45),
        mHair,
      );
      hairBack.position.set(0, -0.01, -0.018);
      this.headGrp.add(hairBack);
      for (const sx of [-0.042, 0.042]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 7, 6), mEye);
        eye.position.set(sx, 0.008, 0.106);
        this.headGrp.add(eye);
      }
    }
    this.group.add(this.headGrp);

    // ---- Tapered limbs (cylinders scaled along joint-to-joint vectors)
    this.limbs = [
      { a: 'neck', b: 'head', m: unitLimb(0.046, 0.052, mSkin) },
      { a: 'lSh', b: 'lEl', m: unitLimb(0.044, 0.055, mJacket) },
      { a: 'rSh', b: 'rEl', m: unitLimb(0.044, 0.055, mJacket) },
      { a: 'lEl', b: 'lHa', m: unitLimb(0.036, 0.044, mSkin) },
      { a: 'rEl', b: 'rHa', m: unitLimb(0.036, 0.044, mSkin) },
      { a: 'lHip', b: 'lKn', m: unitLimb(0.058, 0.074, mPants) },
      { a: 'rHip', b: 'rKn', m: unitLimb(0.058, 0.074, mPants) },
      { a: 'lKn', b: 'lFt', m: unitLimb(0.044, 0.057, mPants) },
      { a: 'rKn', b: 'rFt', m: unitLimb(0.044, 0.057, mPants) },
    ];
    for (const L of this.limbs) this.group.add(L.m);

    // Rounded joint caps (shoulders, elbows, hands, knees)
    this.caps = [
      ['lSh', 0.058, mJacket],
      ['rSh', 0.058, mJacket],
      ['lEl', 0.043, mJacketDark],
      ['rEl', 0.043, mJacketDark],
      ['lHa', 0.042, mSkin],
      ['rHa', 0.042, mSkin],
      ['lKn', 0.058, mPants],
      ['rKn', 0.058, mPants],
    ].map(([k, r, mat]) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 9, 7), mat);
      this.group.add(m);
      return { k, m };
    });

    // Sculpted trail shoes at feet
    const makeShoe = () => {
      const g = new THREE.Group();
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.075, 0.23), mShoe);
      upper.position.set(0, 0.045, 0.045);
      g.add(upper);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.026, 0.24), mSole);
      sole.position.set(0, 0.013, 0.045);
      g.add(sole);
      return g;
    };
    this.lShoe = makeShoe();
    this.rShoe = makeShoe();
    this.group.add(this.lShoe, this.rShoe);

    this.group.traverse((o) => {
      o.userData.moveFigure = true;
    });
  }

  // Smoothly blend toward target joint dictionary J (or snap immediately if snap=true), and draw it
  update(J, o = {}) {
    this.blend(J, o);
    this.place(this.smoothJ, o);
  }
  blend(J, { dt = 1 / 60, snap = false, blendRate = 18 } = {}) {
    // → this.smoothJ, nothing is drawn
    if (!this.smoothJ || snap) {
      this.smoothJ = {};
      for (const k of JOINT_KEYS) this.smoothJ[k] = (J[k] || J.pelvis).clone();
      if (this.lastPelvis) this.lastPelvis.copy(J.pelvis); // only ever set by ?gait=fix, see below
    } else {
      const a = 1 - Math.exp(-blendRate * clamp(dt, 0.001, 0.08));
      // ?gait=fix: computePose marks its walk pose (J.legRate). Two things then change in this blend, and both ease in
      // and out over about 0.1 s so a change of pose kind does not snap anything:
      //   1. it is done in a frame that travels with the pelvis target instead of in world space. The world-space blend
      //      kept the whole figure a fixed time behind the body (14 cm at 2.5 m/s, 27 cm at a run) while a planted foot,
      //      which does not move, caught up with its target: the leg was drawn stretched forward and the foot crept.
      //   2. knees and feet follow at J.legRate, faster than the rest, so a foot is still where it landed while the
      //      pelvis keeps its slower, softer rise and fall.
      // Without the mark (switch off) this is the one world-space blend it always was.
      let aLeg = a;
      if (J.legRate !== undefined || this.legRate !== undefined) {
        const on = J.legRate !== undefined,
          e = clamp(dt, 0.001, 0.08),
          k = 1 - Math.exp(-10 * e);
        this.legRate =
          this.legRate === undefined ? blendRate : this.legRate + ((on ? J.legRate : blendRate) - this.legRate) * k;
        this.follow = (this.follow || 0) + ((on ? 1 : 0) - (this.follow || 0)) * k;
        aLeg = 1 - Math.exp(-this.legRate * e);
        if (this.lastPelvis && J.pelvis && this.follow > 1e-4) {
          const dx = (J.pelvis.x - this.lastPelvis.x) * this.follow,
            dz = (J.pelvis.z - this.lastPelvis.z) * this.follow;
          for (const k2 of JOINT_KEYS) {
            this.smoothJ[k2].x += dx;
            this.smoothJ[k2].z += dz;
          }
        }
        if (J.pelvis) (this.lastPelvis || (this.lastPelvis = new THREE.Vector3())).copy(J.pelvis);
      }
      for (const k of JOINT_KEYS) {
        if (J[k]) this.smoothJ[k].lerp(J[k], k === 'lFt' || k === 'rFt' || k === 'lKn' || k === 'rKn' ? aLeg : a);
      }
    }
  }
  place(S, { yaw = 0, lookYaw = null } = {}) {
    // the meshes onto the joints S
    const d = new THREE.Vector3();

    // 1) Update limb segments
    for (const L of this.limbs) {
      const A = S[L.a],
        B = S[L.b];
      d.subVectors(B, A);
      const len = d.length() || 1e-4;
      L.m.position.copy(A);
      L.m.scale.set(1, len, 1);
      L.m.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / len));
    }

    // 2) Update joint caps
    for (const c of this.caps) c.m.position.copy(S[c.k]);

    // 3) Orient Torso from pelvis -> neck and lSh -> rSh
    const upAxis = new THREE.Vector3().subVectors(S.neck, S.pelvis);
    const spineLen = upAxis.length() || 0.5;
    upAxis.multiplyScalar(1 / spineLen);
    // Note: in our body frame, right = (-sin(yaw) wait: r = (-f.z, 0, f.x)) -> let's derive basis directly from lSh->rSh!
    const shAxis = new THREE.Vector3().subVectors(S.rSh, S.lSh);
    if (shAxis.lengthSq() < 1e-5) shAxis.set(Math.cos(yaw), 0, -Math.sin(yaw));
    shAxis.normalize();
    // Forward = upAxis × shAxis? Let's verify:
    // If facing +Z (yaw=0): f = (0,0,1), r = (-f.z, 0, f.x) = (-1, 0, 0) (wait: in Three.js RH coords, looking +Z, character's RIGHT is -X!).
    // Indeed: at(P, df, dr, du) puts rSh at dr = +0.19 along r = (-1, 0, 0) = (-0.19, 0, 0) and lSh at (+0.19, 0, 0).
    // So lSh -> rSh = (-1, 0, 0) = -X!
    // Then cross(up (0,1,0), (-1,0,0)) = (0,0,+1) = +Z (FORWARD)!
    // And X_local (left-to-right for Three.js where +Z is forward) is cross(up, fwd) = (1,0,0) = -shAxis!
    const fwdAxis = new THREE.Vector3().crossVectors(upAxis, shAxis);
    if (fwdAxis.lengthSq() < 1e-5) fwdAxis.set(Math.sin(yaw), 0, Math.cos(yaw));
    fwdAxis.normalize();
    const xAxis = new THREE.Vector3().crossVectors(upAxis, fwdAxis).normalize();
    const rotMat = new THREE.Matrix4().makeBasis(xAxis, upAxis, fwdAxis);
    this.torso.position.copy(S.pelvis);
    this.torso.quaternion.setFromRotationMatrix(rotMat);
    this.torso.scale.set(1, clamp(spineLen / 0.5, 0.72, 1.25), 1);

    // 4) Orient Head smoothly (with subtle look-ahead yaw)
    this.headGrp.position.copy(S.head);
    const hy = lookYaw != null ? lookYaw : Math.atan2(fwdAxis.x, fwdAxis.z);
    const headFwd = new THREE.Vector3(Math.sin(hy), fwdAxis.y * 0.45, Math.cos(hy)).normalize();
    const headX = new THREE.Vector3().crossVectors(UP, headFwd);
    if (headX.lengthSq() < 1e-5) headX.copy(xAxis);
    headX.normalize();
    const headUp = new THREE.Vector3().crossVectors(headFwd, headX).normalize();
    this.headGrp.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(headX, headUp, headFwd));

    // 5) Orient Trail Shoes at feet
    const footFwd = new THREE.Vector3(fwdAxis.x, 0, fwdAxis.z);
    if (footFwd.lengthSq() < 1e-4) footFwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    footFwd.normalize();
    const footYaw = Math.atan2(footFwd.x, footFwd.z);
    this.lShoe.position.copy(S.lFt);
    this.rShoe.position.copy(S.rFt);
    this.lShoe.rotation.set(0, footYaw, 0);
    this.rShoe.rotation.set(0, footYaw, 0);
  }
}
