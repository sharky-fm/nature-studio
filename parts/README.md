# Parts: pieces you can take into your own project

Nature Studio is one app, but some pieces of it are useful by themselves. Each one here has a short guide, the smallest page that
shows it, and a tool that copies it out with everything it needs and nothing else.

| Part | What | Copy it |
|---|---|---|
| [gibbon](gibbon/README.md) | swings hand over hand through any branches; rules, figure, fur | `node tools/parts.mjs copy gibbon <folder>` |

Before you use one: `CREDITS.md` and `THIRD-PARTY-LICENSES.md` say where everything came from, and both go with every copy.

## The rules of a part (for everybody who works on this repository)

A new feature that somebody else could want is built as a part from its first day. Copying the code afterwards is the expensive way.

1. **Rules, figure and switch are three things.** The rules (how it moves) know no page and no meshes and run in plain node. The
   figure (how it looks) only reads what the rules wrote. The switch (`*-mode.js`: buttons, help, sound, saving) is the only file
   that knows the app, and it stays behind when the part is taken.
2. **A part asks for what it needs.** The world comes in as an argument (`host.js` shows the smallest one), never from `js/ctx.js`
   or a global. It never imports `js/ui/`, `js/design/`, `js/net/` or the place that is open.
3. **Every main file begins with a header:** what it is for, how to call it in one to three lines, what comes in and goes out, the
   units (metres, seconds, radians, Y up), and what it does not do.
4. **The numbers one would want to change stand together at the top**, named, each with its unit.
5. **A folder `parts/<name>/` with** `README.md`, `host.js`, `example.html`, `example.js` and `part.json` (the files it needs).
   The example is written to be read: short lines, one step after the other, no tricks.
6. **`tests/parts.test.mjs` and `tests/parts-page.mjs` copy it into an empty folder and run it there.** They also fail when a part
   suddenly needs another file. Meant it? `node tools/parts.mjs update <name>`, and say why in the commit.
7. **Short lines:** one statement per line, about 120 characters. Prettier sees to that: `node tools/format.mjs` before a commit (the check
   looks). Whole words for names; that is up to you.
8. **Only what may be passed on.** Nothing from `assets/private/`; every model, picture and sound is in `CREDITS.md`.

**And speed?** Comments, names, short lines and extra files cost nothing while the game runs. What can cost something is a new layer
between things in code that runs thousands of times per picture. So the loops inside stay as tight as they are, and the clear, friendly
code stands around them, at the edge of the part. Where a tight loop is hard to read, a comment says what it works out, in plain words.

## What could be next

Measured 2026-12-14 by following the imports: how many files the rules of each feature pull in today.

| Feature | Files | How close |
|---|---|---|
| Rope swing physics (`js/sim.js`) | 1 | ready; needs a guide and an example |
| Trees for climbing (`js/world/grove-plan.js`) | 1 | ready; needs a guide and an example |
| Rocks in a creek (`js/world/creek/plan.js`) | 4 | ready; needs a guide and an example |
| Breakdance moves (`js/move/break.js`) | 4 | the rules are; the downloaded dance animations may not be passed on, the free set may |
| Squirrel (`js/move/squirrel.js`) | 10 | the rules are; a guide and an example are missing, and the example needs the close-up tree (31 files) |
| Rollerblades (`js/move/blade.js`) | 19 | the rules themselves are small, but they import the app's whole world file |
| Web swinging (`js/move/web.js`) | 20 | same; the method is from earthtojake/swing, which is the better place to take it from |
| Climbing rock walls (`js/move/climb-skin.js`) | 22 | leans on the athlete and on web swinging |
| The athlete (`js/anim/performer.js`) | 44 | the whole person, with his motion clips; the biggest job |
