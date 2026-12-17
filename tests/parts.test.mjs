// Each part (parts/) needs only the files it names, and still works when those files are all there is: it is copied into an empty
// folder and runs there in plain node.
//   node tests/parts.test.mjs
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyPart, partNames, problemsOf } from '../tools/parts.mjs';

let fails = 0;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}  ${typeof info === 'string' ? info : JSON.stringify(info)}`);
  if (!cond) fails++;
};

// What each part has to do on its own. Runs in the copied folder; prints one line of JSON.
const ALONE = {
  gibbon: `
    const { GibbonHost, straightBranch } = await import('./parts/gibbon/host.js');
    const heard = {}, onEvent = (e) => { const k = e.what || e.type; heard[k] = (heard[k] || 0) + 1; };
    const branches = Array.from({ length: 40 }, (_, i) => straightBranch('bar' + i, [-3, 6, i * 1.5], [3, 6, i * 1.5]));
    const host = new GibbonHost({ branches, onEvent });
    host.hang(0, 3);
    let low = Infinity;
    for (let i = 0; i < 600; i++) { host.tick({ z: 1, swing: true }); low = Math.min(low, host.body.pos.y); }
    console.log(JSON.stringify({ metres: +host.body.pos.z.toFixed(1), low: +low.toFixed(1), caught: heard.catch }));`,
  ocean: `
    const { OceanHost } = await import('./parts/ocean/host.js');
    const calm = new OceanHost({ wind: 4 }), storm = new OceanHost({ wind: 16 });
    let lo = Infinity, hi = -Infinity, rmsCalm = 0, rmsStorm = 0;
    for (let i = 0; i < 600; i++) { calm.tick(1 / 60); storm.tick(1 / 60); lo = Math.min(lo, storm.body.pos.y); hi = Math.max(hi, storm.body.pos.y);
      rmsCalm += calm.height(i * 0.7, 3) ** 2; rmsStorm += storm.height(i * 0.7, 3) ** 2; }
    console.log(JSON.stringify({ calm: +Math.sqrt(rmsCalm / 600).toFixed(2), storm: +Math.sqrt(rmsStorm / 600).toFixed(2), buoy: +(hi - lo).toFixed(2) }));`,
  library: `
    const { readFileSync } = await import('node:fs');
    const { openLibrary } = await import('./parts/library/host.js');
    const disk = new Map(), storage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) };
    const host = await openLibrary({ get: async (f) => new Uint8Array(readFileSync(f)), storage });
    const L = host.catalogue.list, ids = new Set(L.map((M) => M.id));
    host.play('break:windmill'); host.player.speed = 0.5;
    let far = 0, was = host.body.pos.clone(), bad = 0;
    for (let i = 0; i < 240; i++) { host.tick(1 / 60); far += host.body.pos.distanceTo(was); was.copy(host.body.pos); if (!host.G.p.every(Number.isFinite)) bad++; }
    host.favourites.toggle('clip:roll');
    const again = await openLibrary({ get: async (f) => new Uint8Array(readFileSync(f)), storage });
    console.log(JSON.stringify({ moves: L.length, once: ids.size === L.length, cats: Object.keys(host.catalogue.counts.cat).length, own: host.catalogue.counts.own, far: +far.toFixed(2), bad, kept: again.favourites.has('clip:roll') }));`,
  digger: `
    const { DiggerHost } = await import('./parts/digger/host.js');
    const host = new DiggerHost(), F = host.site.field, D = host.site.dozer;
    for (let i = 0; i < 60 * 8; i++) host.tick(1 / 60, host.autopilot(i / 60));
    let pile = 0;
    for (let k = 0; k < 7; k += 0.25) pile = Math.max(pile, F.over(D.x + Math.sin(D.yaw) * k, D.z + Math.cos(D.yaw) * k));
    host.drive('backhoe');
    const H = host.site.backhoe;
    for (const [s, h] of [[1.5, { dig: true, lift: -1 }], [1.2, { dig: true, lift: -1, curl: 1 }]]) for (let i = 0; i < s * 60; i++) host.tick(1 / 60, h);
    const tip = H.arm.tip, hole = F.over(tip[0], tip[2]);
    console.log(JSON.stringify({ pile: +pile.toFixed(2), hole: +hole.toFixed(2), kept: Math.abs(F.volume() + H.load) < 1e-6, walk: +(host.groundAt(D.x, D.z + 3) - host.site.base(D.x, D.z + 3)).toFixed(2) }));`,
  staff: `
    const { StaffHost } = await import('./parts/staff/host.js');
    const host = new StaffHost({ boxes: [{ x: 0, z: 8, w: 4, d: 0.4, h: 1.2 }] });
    host.put(0, 0, 0);
    let jumped = false;
    for (let i = 0; i < 300; i++) { const b = host.body, jump = !jumped && b.pos.z > 5.5; if (jump) jumped = true; host.tick({ z: 1, run: true, jump }); }
    const z = host.body.pos.z;
    for (let i = 0; i < 400; i++) host.tick({ trick: i === 10 ? 2 : i === 80 ? 6 : 0, action: i === 200 });
    console.log(JSON.stringify({ z: +z.toFixed(1), moves: host.moves.join(' ') }));`,
  wildlife: `
    const { WildlifeHost } = await import('./parts/wildlife/host.js');
    const host = new WildlifeHost(), W = host.living.world;
    for (let i = 0; i < 60 * 20; i++) host.tick(1 / 60);
    const was = new Map(W.actors.map((a) => [a.id, [a.x, a.z]]));
    for (let i = 0; i < 60 * 4; i++) host.tick(1 / 60);
    const moved = W.actors.filter((a) => was.has(a.id) && Math.hypot(a.x - was.get(a.id)[0], a.z - was.get(a.id)[1]) > 0.05).length;
    const wet = W.actors.filter((a) => W.profiles[a.key].water).every((a) => host.world.habitatAt(a.x, a.z) === 'water');
    console.log(JSON.stringify({ animals: W.actors.length, kinds: new Set(W.actors.map((a) => a.key)).size, moved, wet, packs: host.living.wanted.length }));`,
  konstrukt: `
    const { KonstruktHost, KINDS } = await import('./parts/konstrukt/host.js');
    const ground = (x, z) => 0.04 * x, host = await KonstruktHost.open({ ground });
    const bridge = host.place({ kind: 'archBridge', at: [0, 0] }), walk = host.place({ kind: 'boardwalk', at: [0, 8] }), pool = host.place({ kind: 'basin', at: [12, 0] });
    host.walk([[-6, -8], [6, -8], [6, 0], [-6, 0]]);
    let high = 0; for (let i = 0; i < 600; i++) { host.tick(1 / 60); high = Math.max(high, host.body.pos.y - ground(host.body.pos.x, host.body.pos.z)); }
    console.log(JSON.stringify({ kinds: KINDS.length, solids: bridge.solids.length + walk.solids.length, high: +high.toFixed(2), water: Number.isFinite(host.waterAt(12.7, 0)) }));`,
};
const GOOD = {
  gibbon: (r) => r.metres > 20 && r.low > 3 && r.caught > 10,
  ocean: (r) => r.storm > 2 * r.calm && r.calm > 0.03 && r.buoy > 0.5,
  library: (r) => r.moves > 70 && r.once && r.cats >= 6 && r.own === 0 && r.far > 0.2 && !r.bad && r.kept,
  digger: (r) => r.pile > 0.5 && r.hole < -0.2 && r.kept,
  staff: (r) => r.z > 9 && r.moves === 'staffvault helicopter polekick plantback',
  wildlife: (r) => r.animals >= 20 && r.kinds >= 8 && r.moved >= 6 && r.wet && r.packs >= 4,
  konstrukt: (r) => r.kinds === 94 && r.solids > 50 && r.high > 0.8 && r.water,
};

for (const name of partNames()) {
  const bad = problemsOf(name);
  ok(`${name}: needs only what parts/${name}/part.json says`, !bad.length, bad.join('; '));
  if (bad.length) continue;
  if (!ALONE[name]) {
    ok(`${name}: has a try-out in tests/parts.test.mjs`, false);
    continue;
  }
  const folder = mkdtempSync(join(tmpdir(), 'ns-part-'));
  try {
    const { files, bytes } = copyPart(name, folder);
    const run = spawnSync(
      process.execPath,
      ['--import', './tools/resolve-three.mjs', '--input-type=module', '-e', ALONE[name]],
      { cwd: folder, encoding: 'utf8', windowsHide: true },
    );
    const result = run.status === 0 ? JSON.parse(run.stdout) : null;
    ok(
      `${name}: works in a folder of its own (${files} files, ${(bytes / 1e6).toFixed(1)} MB)`,
      !!result && GOOD[name](result),
      result || run.stderr.slice(0, 600),
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
process.exit(fails ? 1 : 0);
