# Nature Studio

A forest you can run through in the browser. You are a parkour runner beside a creek, and with one press a gibbon, a squirrel on a big oak, somebody on rollerblades, a breakdancer, or somebody who swings through the trees on a line. Send a friend the link of your room and you are there together.

**Play it: [play.sharky.fm](https://play.sharky.fm)** (or the same on [GitHub Pages](https://sharky-fm.github.io/nature-studio/)). For friends: Pause > Play together > Make a room, and send them the link.

Plain JavaScript modules and [three.js](https://threejs.org). No build step, nothing to install.

## Run it

```
node tools/dev-server.mjs
```

Then open http://localhost:8799/webapps/nature-studio/. It needs Node 20 or newer and a browser with WebGL 2.

**Playing together on one computer:** Pause > Play together > Make a room, and open the link in a second window.

## Put it on the internet

The rooms run on Cloudflare's free plan (one Durable Object for each room; `online/worker.js` is all of it). With a Cloudflare account of your own:

```
npx wrangler deploy
```

`wrangler.jsonc` says what goes up. Test it with `node tests/online-rooms.mjs --base https://<your address>/`.

## Take a part of it

Features are being made into parts that work in your own game: the rules, the picture and the switch are separate files, with a guide, a small example page and a test that copies the part out and runs it alone. The first one is the gibbon.

```
node tools/parts.mjs list
node tools/parts.mjs copy gibbon ../my-game/gibbon
```

How a part is made, and what could be the next one: [`parts/README.md`](parts/README.md).

## Where things are

| Folder | What is in it |
|---|---|
| `js/move/` | the rules of moving: running, vaulting, climbing, swinging, skating, the gibbon, the squirrel. No pictures in here |
| `js/anim/` | the bodies: every pose is worked out from the rules, some on top of motion capture ([README](js/anim/README.md)) |
| `js/world/` | ground, water, trees, rock |
| `js/render/` | light, air, shadows, quality levels |
| `js/net/`, `server/room.js` | playing together: what a player tells the others, and the room |
| `js/design/`, `js/ui/` | the design screen (the app began as a tool for designing gentle treehouses) and the play screen |
| `sites/`, `tree-finder/data/` | the places |
| `js/public.js` | which rooms a copy on a host with files only uses |

## The places

*Creek Valley* and *Hill Wood* are real ground and real trees, from public-domain airborne laser scans (USGS 3DEP) and aerial photos (USDA NAIP). Where they are is left out on purpose. *High Cliffs* is made up.

## Good to know

- This is a game. It says nothing about what a real body, branch or rope would do. The design screen guesses trunk sizes and wood strengths; it is no engineer's approval.
- The tests and the scripts that made the models are not in this copy yet. Ask in an issue if you want one.
- Whose work is in here: [`CREDITS.md`](CREDITS.md). What each asset file is made of: [`ASSETS.md`](ASSETS.md).
- Most of the code was written by AI agents, directed and play-tested by a person.

## Licence

The code and the models made for this project: MIT, see [`LICENSE`](LICENSE). Other people's work keeps its own licence: [`THIRD-PARTY-LICENSES.md`](THIRD-PARTY-LICENSES.md).
