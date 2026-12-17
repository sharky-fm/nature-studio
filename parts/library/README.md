# The move library

Every move of a character in one list: sorted by kind, with where each came from, a search, favourites that stay on the device,
and a player that plays any of them slowly, backwards frame by frame, mirrored, round again, or several in a chain.
No engine, no build step: plain ES modules; three.js only for the picture in the example.

## Try it

From the repository: serve the folder over http and open `parts/library/example.html`.

Take it with you, without the rest of Nature Studio:

    node tools/parts.mjs copy library ../my-library

## Use it in your own game

1. **The moves.** `buildCatalogue({ clips, books, made })` (`js/library/catalogue.js`) makes one list of everything you give it:
   the clips of a `ClipSet` (`js/anim/clips.js`, the athlete's `assets/anim/*.glb` and `*.json`), breakdance books
   (`js/move/break-book.js`), and moves of your own code as plain objects `{ id, name, cat, sub, dur, loop }`.
   A move that brings its own `category` and `subcategory` keeps them; the others are sorted by the one table in `js/library/kinds.js`.
2. **The clock.** `new Player()` (`js/library/player.js`): `play(move)`, `tick(dt)` once a frame, `speed`, `loop`, `mirror`,
   `pause()`, `scrub(share)`, `step(frames)`, and `add(move)` + `playChain()`. `player.now` says which move, at what moment,
   and a `key` that changes whenever your figure should blend.
3. **The pose.** `new MovePoser(rig, clips).addBook(book)` (`js/library/pose.js`) fills a `Pose` for any recorded move at any moment,
   on a stage: the middle of it at (0, 0, 0), Y up, facing +Z.
4. **Favourites.** `new Favourites(localStorage)` (`js/library/favourites.js`) keeps ids under its own key and touches no other.

`host.js` does all four for the athlete in about forty lines; `example.js` draws him as sticks.

## Which file does what

| File | What | Needs |
|---|---|---|
| `js/library/catalogue.js` | the list: every move once, sorted, counted; `pick()` searches and filters it | `kinds.js` |
| `js/library/kinds.js` | the categories and sources, and the table that sorts the athlete's clips | nothing |
| `js/library/player.js` | time: play, loop, speed, pause, scrub, step, chain | nothing |
| `js/library/favourites.js` | the liked moves, on the device | a storage |
| `js/library/pose.js` | the pose of a recorded move at a moment | `js/anim/clips.js`, `quat.js` |

## Good to know

- In Nature Studio the library is a way to move ("Move library"): `js/move/library-mode.js` is its switch (the panel, the floor,
  the camera), and `js/anim/library.js` puts the moves on the real athlete with the game's dead blending between them. The moves
  his code works out (vaults, climb-ups, flips, the skydive and parachute poses) are listed by `js/anim/library-made.js`; they stay
  with the app, because the plans they come from lean on the app's athlete.
- Breakdance moves that may not be passed on live in a folder git ignores; the app adds them when they are there. This copy has
  only the free ones.
- Where every clip comes from, and under which licence: `CREDITS.md` and `assets/anim/LICENSE-clips.txt`.
