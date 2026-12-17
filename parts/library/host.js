// The smallest Move Library: the athlete's skeleton, his recorded moves, the free breakdance moves, a player and favourites.
// No DOM, no meshes; runs in node and in the page.
//
//   const host = await openLibrary({ get, storage });   get(path) → Promise<Uint8Array>: a file of this folder, by its path
//   host.catalogue.list                                 every move: { id, name, cat, sub, source, open, dur, loop }
//   host.play('clip:jump_run');  host.tick(dt)          once a frame (s); host.player has speed, loop, mirror, scrub, step, chain
//   host.favourites.toggle(id)                          kept in storage (localStorage, or anything with getItem / setItem)
//   host.G                                              every joint in the world after the tick (js/anim/skeleton.js Globals)
//   host.body.pos                                       the hips (m), for a camera to follow
//
// Units: metres, seconds; Y up; he starts in the middle (0, 0, 0) facing +Z. This file is also the list of what the library asks
// of whoever runs it: the files below, a clock, and a place to keep favourites. The moves worked out by code (vaults, flips,
// skydive poses) come with the app, which adds them with buildCatalogue({ made }) (js/anim/library-made.js).
import { Vector3 } from 'three';
import { Rig, Pose, Globals } from '../../js/anim/skeleton.js';
import { ClipSet } from '../../js/anim/clips.js';
import { Book } from '../../js/move/break-book.js';
import { buildCatalogue } from '../../js/library/catalogue.js';
import { Favourites } from '../../js/library/favourites.js';
import { Player } from '../../js/library/player.js';
import { MovePoser } from '../../js/library/pose.js';

export const FILES = {
  rig: 'assets/character/athlete.json',
  clips: ['assets/anim/athlete-clips.glb', 'assets/anim/clips.json'],
  more: ['assets/anim/m2m-clips.glb', 'assets/anim/m2m-clips.json'], // Mesh2Motion's moves: swimming, ropes, a back flip
  dance: ['assets/break/break.glb', 'assets/break/break.json'], // the free breakdance moves
};
const json = (bytes) => JSON.parse(new TextDecoder().decode(bytes));

export async function openLibrary({ get, storage = null }) {
  const [rig, glb, clipsJson, more, moreJson, dance, danceJson] = await Promise.all(
    [FILES.rig, ...FILES.clips, ...FILES.more, ...FILES.dance].map((f) => get(f)),
  );
  const R = new Rig(json(rig)),
    clips = new ClipSet(glb, json(clipsJson), R);
  clips.add(more, json(moreJson));
  const book = new Book(json(danceJson), dance),
    poser = new MovePoser(R, clips).addBook(book);
  return new LibraryHost({ rig: R, clips, poser, catalogue: buildCatalogue({ clips, books: [book] }), storage });
}

export class LibraryHost {
  constructor({ rig, clips, poser, catalogue, storage }) {
    Object.assign(this, { rig, clips, poser, catalogue });
    this.player = new Player();
    this.favourites = new Favourites(storage);
    this.S = new Pose(rig);
    this.G = new Globals(rig);
    this.body = { pos: new Vector3(), bar: 0 };
    this.play(catalogue.list[0].id);
  }
  play(id) {
    const M = this.catalogue.byId.get(id);
    if (!M) throw new Error(`no move ${id}`);
    this.player.play(M);
    this.tick(0);
    return M;
  }
  tick(dt) {
    const P = this.player;
    P.tick(dt);
    const N = P.now;
    this.body.bar = this.poser.pose(N.move, N.t, this.S, N.mirror).bar;
    this.rig.fk(this.S, this.G);
    this.body.pos.set(this.S.p[0], this.S.p[1], this.S.p[2]);
  }
}
