// The pose of a recorded move of the Move Library at a moment: the athlete's clips (assets/anim) and the moves of the breakdance
// books (assets/break, and assets/private where somebody has put it). Plain numbers, no three.js, no page; runs in node.
//
//   const poser = new MovePoser(rig, clips);   poser.addBook(book)         rig: js/anim/skeleton.js Rig; clips: js/anim/clips.js ClipSet
//   poser.can(move)                       → can this move be posed here (is its clip or its book loaded)
//   poser.pose(move, t, S, mirror)        fills the Pose S; → { bar } (m: the height of a bar the hands hold, 0 when none)
// S is in the frame of a stage: metres, Y up, the middle of the stage at 0, he faces +Z at the start, his left is +X.
// A move that travels (a running jump, the root of a one-shot clip) travels on the stage; one that goes round stays on the spot.
// What it does not do: put hands and feet on anything, keep the body out of the floor (js/anim/library.js does that in the app).
import { ClipSet } from '../anim/clips.js';
import { qaxis, qmul } from '../anim/quat.js';

export const STAGE = {
  bar: 2.3, // m: how high the hands hang when a clip was recorded hanging from them (clips.json origin: 'hands')
  lie: 0.36, // m: the hips of a swimming stroke, lying on the floor
};

const Q = new Float64Array(4);
export class MovePoser {
  constructor(rig, clips) {
    this.rig = rig;
    this.clips = clips;
    this.books = new Map(); // 'free' | 'private' → { book, clips, takes }
    this.mid = new Map(); // where the hips of a move of a book are at its start, to be put in the middle of the stage
    this.T = null;
  }
  addBook(book) {
    const names = book.clips.filter((c) => !c.of).map((c) => [c.name, {}]);
    this.books.set(book.private ? 'private' : 'free', {
      book,
      clips: new ClipSet(book.bytes, { clips: Object.fromEntries(names) }, this.rig),
      takes: new Map(book.clips.map((c) => [c.name, c])),
    });
    this.mid.clear();
    return this;
  }
  can(M) {
    if (M.kind === 'clip') return !!this.clips?.has(M.ref);
    if (M.kind === 'break') return !!this.books.get(M.ref.set)?.takes.has(M.ref.clip);
    return false;
  }
  pose(M, t, S, mirror = false) {
    if (M.kind === 'break') return this.danced(M, t, S, mirror);
    const C = this.clips,
      name = M.ref;
    C.sample(name, t, S, mirror);
    if (M.travel) {
      // a one-shot that goes somewhere: its root, turned and moved
      const [x, z, yaw] = C.root(name, t),
        side = mirror ? -1 : 1;
      turnAbout(S, yaw * side);
      S.p[0] += x * side;
      S.p[2] += z;
    }
    if (M.lie) S.p[1] = STAGE.lie; // a stroke is recorded lying in the water, at the height of a standing man's hips: down onto the floor
    if (M.hang) {
      S.p[1] += STAGE.bar;
      return { bar: STAGE.bar };
    }
    return { bar: 0 };
  }
  // a move of a breakdance book: its part of the clip, on the stage of the clip, moved so that the move starts in the middle
  danced(M, t, S, mirror) {
    const R = M.ref,
      B = this.books.get(R.set),
      c = B.takes.get(R.clip),
      base = c.of || c.name,
      flip = !!c.of !== !!mirror,
      at = R.a + Math.max(0, t);
    const key = `${M.id}${flip ? '~' : ''}`;
    let mid = this.mid.get(key);
    if (!mid) {
      this.T ||= { r: new Float64Array(S.r.length), p: new Float64Array(3) };
      B.clips.sample(base, R.a, this.T, flip);
      this.mid.set(key, (mid = [this.T.p[0], this.T.p[2]]));
    }
    B.clips.sample(base, at, S, flip);
    S.p[0] -= mid[0];
    S.p[2] -= mid[1];
    return { bar: 0 };
  }
}

// the whole body turned about the up axis through the middle of the stage (rad, to his left)
function turnAbout(S, yaw) {
  if (!yaw) return;
  const s = Math.sin(yaw),
    c = Math.cos(yaw),
    x = S.p[0],
    z = S.p[2];
  qaxis(Q, 0, 0, 1, 0, yaw);
  qmul(S.r, 4, Q, 0, S.r, 4);
  S.p[0] = c * x + s * z;
  S.p[2] = -s * x + c * z;
}
