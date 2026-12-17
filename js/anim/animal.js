// An animal instead of the person: a horse, a fox, a hare, ... out of animaJS (vendor/animajs, MIT, by Max Liebscher). Registered as 'animal';
// js/move/animal-mode.js makes one with makeAnimator('animal', parent, { key: 'horse' }). What the methods mean: js/anim/interface.js.
//
// The rules move the body as always (js/move/rules.js); this only puts the animal where the body is. animaJS's own wildlife layer has a
// sampler for one animal that something else steers (makeWildlifePose): it is handed an "actor" (where he is, which way he looks, how
// fast, how far he has gone, where in his stride he is) and gives the pose, with planted hooves and paws, the gait out of the speed
// (walk, trot, canter, gallop for a horse) and a blend from one gait into the next. The ground under each foot is ours (groundAt).
//
//   ANIMALS                   every animal that can be one, [{ key, name, pack, kind, speed, dash, flies, move, swims, fish, length }], in
//                             the order of the list
//
// Birds fly (flies: true): js/move/bird-mode.js steers them with js/move/bird-flight.js and writes body.bird { mode, wing, flap, glide,
// bank, pitch, height }; here that goes into animaJS's own bird rig (wildlife-motion.js birdRig): the wings open and fold, beat at the
// beat of the species or are held in a glide, the body banks and pitches, the feet walk and stand on the ground or a branch.
//   animalOf(key)             one of them
//   loadPack(pack)            the models of one pack (a promise, kept)
import * as THREE from 'three';
import { ctx } from '../ctx.js';
import { registerAnimator } from './interface.js';
import { animalSpecies, makeAnimalGroup, makeAnimalView, makeSurface } from '../../vendor/animajs/index.js';
import { loadAnimalPack, loadAnimalSculpt, sculptKeys } from '../../vendor/animajs/loader.js';
import { addCloseDetail } from '../../vendor/animajs/detail.js';
import { PUBLIC } from '../public.js';
import { makeWildlifePose } from '../../vendor/animajs/wildlife-motion.js';
import { wildlifeProfiles } from '../../vendor/animajs/life-profiles.js';
import { strideLength, pivotRadius } from '../../vendor/animajs/wildlife-gaits.js';
import { offset } from '../../vendor/animajs/frame.js';
import { SMALL } from './insect-list.js';
import { gamebirdKeys, yardSwimmers } from '../../vendor/animajs/gamebirds.js';

const BASE = new URL('../../assets/animals/', import.meta.url).href.replace(/\/$/, ''),
  SCULPTS = new URL('../../assets/sculpts/', import.meta.url).href;
// the twelve textured sculpts of animaJS (assets/sculpts): only in this copy, not in the one on the internet (their surfaces began as
// AI-made meshes, see assets/sculpts/README.md; whether they may go out is not decided)
export const hasSculpt = (key) => !PUBLIC && sculptKeys.includes(key);
// mammals, reptiles and amphibians: what walks on the ground; the birds and the bat, which fly; the fish, which swim (insects and snails
// are another story)
// tried one by one (tests/animal-page.mjs) and left out: they do not walk when steered
const NOT = new Set(['common-frog', 'tree-frog', 'marsh-frog', 'alpine-salamander', 'fire-salamander']); // frogs hop only in animaJS's own simulation; the salamanders barely stir
// all 70 birds of animaJS (a pack of about 8 MB is loaded when one of its birds is chosen), how each one gets about (js/move/bird-mode.js):
// 'fly' the ones that fly well; 'short' poultry and game birds, which walk and run and only flap up for a short way; water birds also
// swim (swims: animaJS's habitat 'swim'). The bat flies and never lands ('bat'); the two fish swim under water ('fish').
function moveOf(e) {
  if (e.kind === 'fish') return 'fish';
  if (e.motion === 'hawking') return 'bat';
  if (e.kind !== 'bird') return null;
  return gamebirdKeys.has(e.key) || yardSwimmers.has(e.key) ? 'short' : 'fly';
}
const ORDER = [
  'equines',
  'deer',
  'carnivores',
  'predators',
  'raptors',
  'riverside',
  'streets',
  'waterbirds',
  'hedges',
  'treetops',
  'farmland',
  'gamebirds',
  'poultry',
  'companions',
  'cats',
  'cattle',
  'flock',
  'farmyard',
  'boars',
  'highlands',
  'woodlandEdge',
  'burrows',
  'mustelids',
  'riverbank',
  'mammals',
  'reptiles',
  'amphibians',
  'twilight',
  'freshwater',
];
const KINDS = { mammal: 'Mammals', reptile: 'Reptiles', amphibian: 'Amphibians', bird: 'Birds', fish: 'Fish' };
export const ANIMALS = Object.values(animalSpecies)
  .filter((e) => wildlifeProfiles[e.key] && KINDS[e.kind] && !NOT.has(e.key))
  .map((e) => ({
    key: e.key,
    name: e.name,
    latin: e.latin,
    pack: e.pack,
    kind: e.kind,
    group: KINDS[e.kind],
    speed: wildlifeProfiles[e.key].speed,
    dash: wildlifeProfiles[e.key].dash,
    flies: e.kind === 'bird' || e.motion === 'hawking',
    move: moveOf(e),
    swims: e.kind === 'bird' && e.habitat === 'swim',
    fish: e.kind === 'fish',
    length: e.length,
  }))
  .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
// the order of the groups in the list: the ones most likely wanted first
function rank(a) {
  const i = ORDER.indexOf(a.pack);
  return i < 0 ? ORDER.length : i;
}
ANIMALS.push(...SMALL); // and the insects, frogs, snails and worms, after them (js/anim/insect.js is their figure)
const BY = new Map(ANIMALS.map((a) => [a.key, a]));
export const animalOf = (key) => BY.get(key) || null;
// what an animal can do standing still (keys 1 to 4, js/move/animal-mode.js): its own actions in animaJS, [action, its name], asked
// of the pose through actor.act (a line of ours in vendor/animajs/wildlife-motion.js). Moving again ends it. The shake (a wet
// mustelid drying off) and the listening of hares, rabbits and squirrels (each ear turns to a sound, then the head) came in 0.5.1.
const PIGS = new Set(['wild-boar', 'wild-sow', 'boar-piglet', 'pig', 'saddleback-pig', 'piglet']);
export function actionsOf(key) {
  const e = animalSpecies[key];
  if (!e || !BY.has(key)) return [];
  if (e.motion === 'hoof')
    return [
      ['alert', 'Alert'],
      PIGS.has(key) ? ['root', 'Root'] : ['graze', 'Graze'],
      ['rest', 'Rest'],
      ...(key === 'red-deer' ? [['roar', 'Roar']] : []),
    ];
  if (e.motion === 'stride')
    return [
      ['sit', 'Sit'],
      ['groom', 'Groom'],
      ['sleep', 'Sleep'],
    ];
  if (e.motion === 'prowl')
    return [
      ['alert', 'Alert'],
      ['forage', key === 'badger' ? 'Dig' : 'Forage'],
      ['rest', 'Rest'],
      ['shake', 'Shake'],
    ];
  if (e.motion === 'bound')
    return [
      ['alert', 'Listen'],
      ['forage', 'Forage'],
      ['idle', 'Sit still'],
    ];
  if (key === 'hedgehog')
    return [
      ['forage', 'Forage'],
      ['curl', 'Curl up'],
    ];
  return [];
}

const packs = new Map();
const sculpts = new Map();
export function loadSculpt(key) {
  if (!sculpts.has(key))
    sculpts.set(
      key,
      loadAnimalSculpt(SCULPTS, key).catch((e) => {
        sculpts.delete(key);
        throw e;
      }),
    );
  return sculpts.get(key);
}
export function loadPack(pack) {
  if (!packs.has(pack))
    packs.set(
      pack,
      loadAnimalPack(BASE, pack).catch((e) => {
        packs.delete(pack);
        throw e;
      }),
    );
  return packs.get(pack);
}

const UP = new THREE.Vector3(0, 1, 0),
  V = new THREE.Vector3(),
  TAU = Math.PI * 2,
  wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)),
  lerpAngle = (a, b, k) => a + wrap(b - a) * k;
// the facing of the body (yaw: ahead is (sin, 0, cos)) as animaJS's heading (ahead is (cos, 0, sin))
const headingOf = (yaw) => Math.PI / 2 - yaw;
// what is the same in each tick and between two ticks
const STEP = ['x', 'y', 'z', 'vx', 'vz', 'distance', 'stridePhase', 'floor', 'bank', 'pitch', 'wing'];

export class AnimalFigure {
  constructor(parent, { key = 'horse', groundAt = null, sculpt = true } = {}) {
    const a = animalOf(key);
    if (!a) throw new Error(`no animal "${key}"`);
    this.info = a;
    this.key = key;
    this.actions = a.flies ? [] : actionsOf(key);
    this.groundAt = groundAt || ((x, z) => ctx.site?.groundAtWorld?.(x, z) ?? 0);
    this.legLength = 0.5;
    this.fig = { group: new THREE.Group() };
    this.ghost = { group: new THREE.Group() };
    this.fig.group.name = 'animal ' + key;
    for (const f of [this.fig, this.ghost]) {
      f.group.visible = false;
      parent.add(f.group);
    }
    this.model = this.group = this.sampler = null;
    this.alpha = 1;
    this.time = 0;
    this.dt = 1 / 60;
    this.posed = false;
    this.pose = null;
    this.yaw = 0;
    this.pos = new THREE.Vector3();
    this.world = {
      profiles: wildlifeProfiles,
      time: 0,
      site: { hour: 14, sunrise: 6, sunset: 19, weather: 'sun', artificialLight: false },
      get: () => null,
    };
    // the animal as animaJS sees it, steered by us; was = the same at the tick before (draw() is between the two)
    this.actor = {
      id: 1,
      key,
      x: 0,
      y: 0,
      z: 0,
      heading: 0,
      turnRate: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      distance: 0,
      stridePhase: 0,
      phase: 0,
      state: 'wander',
      since: 0,
      age: 5,
      rigScale: 1,
      rigLength: 1,
      alert: 0,
      attack: null,
      captor: null,
      hop: null,
      wing: 0,
      bank: 0,
      pitch: 0,
      moving: 0,
      floor: 0, // a bird: the height of what he stands on or flies over (his own ground: a rock, a log, a branch)
      hidden: false,
      grewFrom: null,
      act: null, // standing still: one of this.actions (act())
    };
    this.was = { ...this.actor, t: 0 };
    this.now = { ...this.actor, t: 0 };
    const me = this;
    // our ground under every foot; animaJS's x and z are ours
    this.steered = a.flies || a.fish; // js/move/bird-mode.js moves it and writes body.bird
    this.surface = makeSurface({ height: (x, z) => (me.steered ? me.actor.floor : me.groundAt(x, z)) });
    this.sculpt = false;
    this.wantSculpt = sculpt;
    this.canSculpt = hasSculpt(key);
    const plain = () => loadPack(a.pack).then((lib) => lib.get(key)),
      model =
        sculpt && hasSculpt(key)
          ? loadSculpt(key)
              .then((lib) => {
                this.sculpt = true;
                return lib.get(key);
              })
              .catch((e) => {
                console.warn(`animal: no sculpt of ${key} (${e.message}), the plain one`);
                return plain();
              })
          : plain();
    this.ready = model
      .then((found) => {
        if (this.gone) return false;
        if (!found) throw new Error(`${key} is not in ${a.pack}`);
        // fur or feathers close up: one animal, near the camera all the time (animaJS's close level; made once per model)
        this.model = addCloseDetail(found);
        this.group = makeAnimalGroup(this.fig.group, this.model, 1);
        for (const p of this.group.parts || []) if (p.mesh) p.mesh.castShadow = !p.side;
        this.view = makeAnimalView({ closeSpans: 3.65, nearSpans: 40, maxDistance: 400 });
        this.sampler = makeWildlifePose({
          world: this.world,
          actor: this.actor,
          model: this.model,
          ground: this.surface,
        });
        // a water bird on land: animaJS has it afloat only (the body low in the water, the feet paddling); on land it is lifted onto its feet
        if (a.swims) this.stand = Math.max(0, -this.model.foot - this.model.anchors.width[1] * 0.26);
        const h = this.model.anchors?.height || this.model.span * 0.6;
        this.height = h;
        this.legLength = Math.max(0.05, -this.model.foot || h * 0.6);
        return true;
      })
      .catch((e) => {
        console.warn('animal: ' + e.message);
        return false;
      });
  }
  get span() {
    return this.model?.span || 1;
  }
  // once per tick, after the rules: where the body is now, as an actor
  update(b, { dt = 1 / 60, snap = false } = {}) {
    if (!b?.pos) return;
    const p = this.profile || (this.profile = wildlifeProfiles[this.key]),
      n = this.now,
      ground = this.groundAt(b.pos.x, b.pos.z),
      heading = headingOf(b.yaw),
      sp = Math.hypot(b.vel.x, b.vel.z);
    this.dt = dt;
    this.time += dt;
    if (snap || !this.posed) {
      Object.assign(n, { x: b.pos.x, z: b.pos.z, heading, distance: 0, stridePhase: 0, turnRate: 0 });
      Object.assign(this.was, n);
    } else Object.assign(this.was, n);
    const B = this.steered ? b.bird : null,
      floor = B ? b.pos.y - (B.height || 0) : ground,
      travelled = snap ? 0 : Math.hypot(b.pos.x - n.x, b.pos.z - n.z),
      turnRate = snap ? 0 : wrap(heading - n.heading) / dt;
    n.distance += travelled;
    // a turn on the spot also needs footfalls (as animaJS's own simulation counts them)
    const tread = Math.hypot(travelled, dt * turnRate * pivotRadius(p));
    if (tread > 0) n.stridePhase += tread / strideLength(this.key, p, b.crouch ? 'stalk' : 'wander', travelled / dt);
    Object.assign(n, {
      x: b.pos.x,
      z: b.pos.z,
      y: Math.max(0, b.pos.y - floor) + (B?.mode === 'ground' ? this.stand || 0 : 0), // in the air: the whole animal is lifted, the legs go on
      floor,
      vx: b.vel.x,
      vz: b.vel.z,
      heading,
      turnRate: Math.abs(turnRate) < 40 ? turnRate : 0,
      t: this.time,
      sp,
    });
    this.state = b.crouch && this.info.kind === 'mammal' ? 'stalk' : 'wander';
    if (this.actor.act && sp > 0.35) this.actor.act = null; // he moves: the action is over
    if (B) this.fly(B, sp, snap);
    this.yaw = b.yaw;
    this.pos.copy(b.pos);
    this.posed = true;
    this.alpha = 1;
  }
  // standing still: do one of this.actions (its key in animaJS; anything else or null: none) → the one being done, or null
  act(name) {
    this.actor.act = name && this.actions.some(([a]) => a === name) ? name : null;
    this.actor.since = this.time;
    return this.actor.act;
  }
  // a bird: what the flight wrote (js/move/bird-flight.js) as animaJS's actor. A glide is its 'dive' (wings held, primaries swept); the
  // beat is the species' own and the wings open and fold at the speed animaJS gives them
  fly(B, sp, snap) {
    const n = this.now,
      glide = B.mode === 'fly' && B.glide > 0.5;
    // a game bird or a hen going up: animaJS's own burst off the ground (the flush), the first half second
    this.state = glide ? 'dive' : this.info.move === 'short' && B.mode === 'fly' && B.since < 0.6 ? 'flush' : 'wander';
    n.wing = B.mode === 'fly' ? 1 : 0;
    n.bank = B.bank;
    n.pitch = B.pitch;
    n.moving = B.mode === 'fly' ? 0 : sp;
    if (snap) Object.assign(this.was, { wing: n.wing, bank: n.bank, pitch: n.pitch, floor: n.floor });
    if (this.state !== this.lastState) this.actor.since = this.time;
    this.lastState = this.state;
  }
  // once per frame: the actor between the last two ticks, and the pose of it
  draw(alpha = 1) {
    if (!this.sampler || !this.posed) return;
    this.alpha = alpha;
    const a = this.actor,
      w = this.was,
      n = this.now;
    for (const k of STEP) a[k] = w[k] + (n[k] - w[k]) * alpha;
    a.heading = lerpAngle(w.heading, n.heading, alpha);
    a.turnRate = n.turnRate;
    a.state = this.state;
    if (this.steered) a.moving = n.moving || 0;
    const t = w.t + (n.t - w.t) * alpha;
    this.world.time = t;
    let pose = null;
    try {
      pose = this.sampler(t);
    } catch (e) {
      if (!this.warned) console.warn('animal pose: ' + e.message);
      this.warned = true;
    }
    if (pose) this.pose = pose;
    const cam = ctx.camera;
    if (cam) this.view.update(cam);
    // a steered bird or fish has its own camera (js/move/bird-mode.js), set after this: not culled by the one of the moment
    this.group.reset(cam && !this.steered ? this.view : null);
    if (this.pose && this.fig.group.visible) this.group.place(this.pose);
    this.group.finish();
  }
  // a point of the model (its own metres: ahead, up, across) where it is now
  at(name, out) {
    const P = this.pose,
      A = this.model?.anchors?.[name];
    if (P && Array.isArray(A)) return offset(out, P, A[0], A[1], A[2]);
    const h = this.height || 1,
      f = this.span * 0.4;
    out.copy(this.pos);
    if (name === 'head' || name === 'eyes')
      return out.add(V.set(Math.sin(this.yaw) * f, h * 0.9, Math.cos(this.yaw) * f));
    if (name === 'hips') return out.addScaledVector(UP, h * 0.55);
    return out.addScaledVector(UP, h * 0.6);
  }
  anchor(name) {
    const o = new THREE.Vector3();
    switch (name) {
      case 'pelvis':
        return this.at('hips', o);
      case 'chest':
        return this.at('chest', o);
      case 'head':
        return this.at('head', o);
      case 'eyes':
        return this.at('eyes', o).y ? o : this.at('head', o);
      case 'lHand':
      case 'rHand':
        return this.at('chest', o);
      case 'lFoot':
      case 'rFoot':
        return o.copy(this.pos);
      default:
        throw new Error(`no anchor "${name}"`);
    }
  }
  joints() {
    const j = {};
    for (const k of ['pelvis', 'chest', 'head']) j[k] = this.anchor(k);
    j.neck = j.chest.clone();
    j.lFt = this.pos.clone();
    j.rFt = this.pos.clone();
    return j;
  }
  updateGhost() {
    this.ghost.group.visible = false;
  }
  firstPerson(on) {
    this.fig.group.visible = !on;
  }
  dispose() {
    this.gone = true;
    this.group?.dispose?.();
    this.fig.group.removeFromParent();
    this.ghost.group.removeFromParent();
  }
}
registerAnimator('animal', (parent, opts) => new AnimalFigure(parent, opts));
export { TAU };
