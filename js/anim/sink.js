// The picture of the athlete: the skinned body of assets/character/ on the pose of a Performer (js/anim/performer.js).
// Materials come from the app's factory by role (athleteSkin, athleteClothes, ...), so a look, a fog or a shadow cascade that
// treats everything lit treats him too.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { defineMaterial, newMat } from '../render/materials.js';
import { quality } from '../render/quality.js';
import { setShadows } from '../render/shadows.js';
import { registerFlag } from '../ui/flags.js';
import { qlerp } from './quat.js';
import { dressRunnerMaterial } from './humanoit-look.js';
import { Extras } from './springs.js';

const cut = { alphaTest: 0.35, side: THREE.DoubleSide };
for (const [role, o] of Object.entries({ Skin: {}, Clothes: {}, Hair: cut }))
  defineMaterial('athlete' + role, { type: 'standard', ...o });
defineMaterial('athleteGhost', {
  type: 'standard',
  color: 0xb18cf0,
  transparent: true,
  opacity: 0.38,
  depthWrite: false,
  roughness: 0.6,
  shadow: 'none',
}); // a replayed run
const ROLES = { skin: 'athleteSkin', clothes: 'athleteClothes', hair: 'athleteHair' }; // three draw calls: shoes are on the sheet of the clothes, eyes and brows on that of the skin
const WHITE = new THREE.Color(0xffffff);
const KEEP = [
  'alphaTest',
  'side',
  'color',
  'map',
  'normalMap',
  'normalScale',
  'roughness',
  'metalness',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
];

// Who runs: a choice on the Move screen, changed while playing. Both have THE skeleton, the same clips and the same cost.
const heard = new Set();
export const PERSON = registerFlag({
  name: 'person',
  type: 'choice',
  def: 'he',
  label: 'Who you are',
  where: 'move',
  options: { he: 'Him', she: 'Her' },
  onChange: () => {
    for (const fn of heard) fn();
  },
});
const FILES = { he: 'athlete', she: 'athlete-b' };
// One file per page: the full body where the graphics card is strong, its pictures at half size on a middling one, the light one on a phone.
function fileFor(phone) {
  const tier = quality.tier;
  return { name: FILES[PERSON.value] + (phone || tier === 'low' ? '-lod1' : ''), half: tier === 'med' };
}
const files = new Map();
function loadBody(base, phone) {
  const { name, half } = fileFor(phone),
    key = name + (half ? '/2' : '');
  if (files.has(key)) return files.get(key);
  const p = new GLTFLoader().loadAsync(new URL(`character/${name}.glb`, base).href).then(async (g) => {
    if (half) await shrink(g.scene, 1024);
    return g.scene;
  });
  p.catch(() => files.delete(key));
  files.set(key, p);
  return p;
}
async function shrink(root, max) {
  const done = new Map();
  root.traverse((o) => {
    for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
      const t = o.material?.[k];
      if (t?.image?.width > max) done.set(t, null);
    }
  });
  for (const t of done.keys()) {
    const n = new THREE.Texture(
      await createImageBitmap(t.image, {
        resizeWidth: max,
        resizeHeight: Math.round((t.image.height * max) / t.image.width),
        resizeQuality: 'high',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      }),
    );
    t.image.close?.();
    t.source = n.source;
    t.needsUpdate = true;
  }
}
// → { main, small }: the same body for the runner and for the ghost of a recorded run
let where = null,
  first = null;
export async function loadBodies(base, phone = false) {
  where = [base, phone];
  first = PERSON.value;
  const main = await loadBody(base, phone);
  return { main, small: main };
}

export class Sink {
  constructor(rig, scene, parent, { ghost = false } = {}) {
    this.rig = rig;
    this.group = parent;
    this.isGhost = ghost;
    this.r = new Float64Array(rig.n * 4);
    this.head = true;
    this.dress(scene);
    // changed again while a file was on its way: only what was asked for last is put on
    let asked = 0;
    this.swap = () => {
      if (!where) return null;
      const mine = ++asked;
      return loadBody(...where)
        .then((s) => {
          if (this.swap && mine === asked && s !== this.scene) {
            this.undress();
            this.dress(s);
          }
        })
        .catch((e) => console.warn('the other person could not be loaded: ' + e.message));
    };
    heard.add(this.swap);
    if (where && PERSON.value !== first) this.swap(); // the choice moved on while the first file was loading
  }
  dress(scene) {
    const { rig, isGhost: ghost } = this;
    this.scene = scene;
    this.root = clone(scene);
    this.bones = rig.names.map(() => null);
    this.faces = [];
    const all = [];
    const own = new Map(),
      shade = ghost ? newMat('athleteGhost') : null;
    this.root.traverse((o) => {
      const i = rig.names.indexOf(o.name);
      if (o.isBone) {
        all.push(o);
        if (i >= 0) this.bones[i] = o;
      }
      if (!o.isMesh) return;
      o.frustumCulled = false; // its box is that of the rest pose at the origin
      const name = o.material.name;
      const role = ROLES[name] || 'athleteSkin';
      o.material =
        shade ||
        own.get(name) ||
        own
          .set(
            name,
            dressRunnerMaterial(
              newMat(
                role,
                Object.fromEntries(KEEP.filter((k) => o.material[k] != null).map((k) => [k, o.material[k]])),
              ),
              role,
            ),
          )
          .get(name);
      if (name === 'hair') {
        if (ghost) o.visible = false;
        else this.faces.push(o);
      }
    });
    if (this.bones.some((b) => !b))
      throw new Error('the body has no bone ' + rig.names[this.bones.findIndex((b) => !b)]);
    this.mats = shade ? [shade] : [...own.values()];
    this.own = own;
    setShadows(this.root, ghost ? 'none' : null);
    this.group.add(this.root);
    this.bones[0].position.set(0, 0, 0);
    this.extras = new Extras(all, rig);
    this.showHead(this.head);
    if (this.colour) this.tint(this.colour);
  }
  undress() {
    this.group.remove(this.root);
    for (const m of this.mats) {
      for (const k of KEEP) if (m[k]?.isTexture) m[k].dispose();
      m.dispose();
    }
  } // the graphics card lets go of the pictures; the files stay in memory
  // the pose between two ticks: P0 (a = 0) to P1 (a = 1). The group stands at the pelvis, so the skinning sums stay small
  show(P0, P1, a = 1) {
    const r = this.r,
      g = this.root.position;
    g.set(P0.p[0] + (P1.p[0] - P0.p[0]) * a, 0, P0.p[2] + (P1.p[2] - P0.p[2]) * a);
    this.bones[1].position.set(0, P0.p[1] + (P1.p[1] - P0.p[1]) * a, 0);
    for (let i = 1, k = 4; i < this.bones.length; i++, k += 4) {
      if (a >= 1) {
        r[k] = P1.r[k];
        r[k + 1] = P1.r[k + 1];
        r[k + 2] = P1.r[k + 2];
        r[k + 3] = P1.r[k + 3];
      } else qlerp(r, k, P0.r, k, P1.r, k, a);
      this.bones[i].quaternion.set(r[k], r[k + 1], r[k + 2], r[k + 3]);
    }
    this.extras.show(r, Math.min(1, a));
  }
  tint(colour) {
    this.colour = colour;
    const m = this.own.get('clothes');
    if (m) {
      m.color.set(colour).lerp(WHITE, 0.15);
      m.color.multiplyScalar(1.5);
    }
  } // another player's clothes
  // once per tick, after the pose: what hangs loose (js/anim/springs.js). Without it the cloth and the hair just sit still
  tick(G, dt, snap, wind = 0) {
    this.extras.tick(G, dt, snap, wind);
  }
  showHead(on) {
    this.head = on;
    for (const o of this.faces) o.visible = on;
    this.bones[this.rig.b.head].scale.setScalar(on ? 1 : 1e-4);
  }
  dispose() {
    heard.delete(this.swap);
    this.swap = null;
    this.undress();
  }
}
