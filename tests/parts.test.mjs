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
};
const GOOD = { gibbon: (r) => r.metres > 20 && r.low > 3 && r.caught > 10 };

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
