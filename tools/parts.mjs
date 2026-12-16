// Parts: pieces of Nature Studio that somebody can take into another project. What a part is: parts/README.md.
//
//   node tools/parts.mjs                        what parts there are
//   node tools/parts.mjs check [gibbon]         does each part still need only the files it says it needs? (a step of tools/check.mjs)
//   node tools/parts.mjs update gibbon          writes the files it needs now into parts/gibbon/part.json, after you meant to change them
//   node tools/parts.mjs copy gibbon <folder>   everything the part needs, and nothing else, into a new folder
//
// The files come from following the imports from the part's own files, also the ones written import('./x.js').
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAPERS = ['CREDITS.md', 'THIRD-PARTY-LICENSES.md', 'ASSETS.md', 'tools/resolve-three.mjs']; // go with every copy
// A part belongs to itself: it never reaches into the screen, the design tools or the place that is open.
const APP_ONLY = /^js\/(ui|design|net)\/|^js\/(app|boot|new|loop|move)\.js$|^js\/world\/site/;

const slashes = (path) => path.replace(/\\/g, '/');
const inRepo = (file) => slashes(relative(ROOT, file));

export const partNames = () =>
  readdirSync(join(ROOT, 'parts'), { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(ROOT, 'parts', d.name, 'part.json')))
    .map((d) => d.name);

export const readPart = (name) => JSON.parse(readFileSync(join(ROOT, 'parts', name, 'part.json'), 'utf8'));

function importMap() {
  const page = readFileSync(join(ROOT, 'index.html'), 'utf8');
  return JSON.parse(/<script\s+type="importmap"\s*>([\s\S]*?)<\/script>/.exec(page)[1]).imports;
}

function findImport(name, from, map) {
  if (name.startsWith('.')) return resolve(dirname(from), name);
  for (const [key, path] of Object.entries(map)) {
    if (name === key) return join(ROOT, path);
    if (key.endsWith('/') && name.startsWith(key)) return join(ROOT, path, name.slice(key.length));
  }
  return null;
}

// Every file that is imported, straight or through another one, from `entries`. → sorted paths in the repo
export function filesOf(entries) {
  const map = importMap(),
    seen = new Set(),
    missing = [];
  const visit = (file, from) => {
    if (seen.has(file)) return;
    if (!existsSync(file)) {
      missing.push(`${inRepo(file)} (asked for by ${inRepo(from)})`);
      return;
    }
    seen.add(file);
    if (file.endsWith('.min.js')) return;
    const code = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const straight = code.matchAll(/(?:^|[;\n}])\s*(?:import|export)\s*(?:[\w*\s{},$]+?\s*from\s*)?['"]([^'"]+)['"]/g);
    const later = code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g);
    for (const [, name] of [...straight, ...later]) {
      const next = findImport(name, file, map);
      if (next) visit(next, file);
      else if (!name.startsWith('node:')) missing.push(`${name} (asked for by ${inRepo(file)})`);
    }
  };
  for (const entry of entries) visit(join(ROOT, entry), ROOT);
  return { files: [...seen].map(inRepo).sort(), missing };
}

const ownFiles = (name) => readdirSync(join(ROOT, 'parts', name)).map((f) => `parts/${name}/${f}`);
export const needs = (name) => filesOf([...readPart(name).entries, ...ownFiles(name).filter((f) => f.endsWith('.js'))]);

// → a list of what is wrong, empty when all is well
export function problemsOf(name) {
  const part = readPart(name),
    { files, missing } = needs(name),
    bad = missing.map((m) => `not there: ${m}`);
  for (const f of files)
    if (!part.files.includes(f)) bad.push(`now also needs ${f}. Meant? node tools/parts.mjs update ${name}`);
  for (const f of part.files)
    if (!files.includes(f)) bad.push(`no longer needs ${f}. Run node tools/parts.mjs update ${name}`);
  for (const f of files) if (APP_ONLY.test(f)) bad.push(`reaches into the app itself: ${f}`);
  for (const f of [...part.assets, ...['README.md', 'example.html'].map((x) => `parts/${name}/${x}`)])
    if (!existsSync(join(ROOT, f))) bad.push(`not there: ${f}`);
  for (const f of [...files, ...part.assets]) if (/assets\/private\//.test(f)) bad.push(`may not be passed on: ${f}`);
  return bad;
}

export function copyPart(name, folder) {
  const to = resolve(folder);
  if (existsSync(to) && readdirSync(to).length) throw new Error(`${to} is not empty`);
  const bad = problemsOf(name);
  if (bad.length) throw new Error(`${name}: ${bad.join('; ')}`);
  const list = [...new Set([...needs(name).files, ...ownFiles(name), ...readPart(name).assets, ...PAPERS])];
  for (const f of list) {
    mkdirSync(dirname(join(to, f)), { recursive: true });
    cpSync(join(ROOT, f), join(to, f));
  }
  writeFileSync(
    join(to, 'package.json'),
    JSON.stringify({ name: `nature-studio-${name}`, private: true, type: 'module' }, null, 2) + '\n',
  );
  // node finds three.js through the import map of this page; it also leads to the example
  writeFileSync(
    join(to, 'index.html'),
    '<!doctype html>\n<script type="importmap">' +
      JSON.stringify({ imports: importMap() }) +
      `</script>\n<meta http-equiv="refresh" content="0; url=./parts/${name}/example.html">\n`,
  );
  return { to, files: list.length + 2, bytes: list.reduce((sum, f) => sum + statSync(join(ROOT, f)).size, 0) };
}

function main([what = 'list', name, folder]) {
  if (what === 'list') {
    for (const n of partNames()) console.log(`${n.padEnd(12)} ${readPart(n).what}`);
    return 0;
  }
  if (what === 'check') {
    let failed = 0;
    for (const n of name ? [name] : partNames()) {
      const bad = problemsOf(n);
      console.log(`${bad.length ? 'FAIL' : 'PASS'}  ${n}: ${needs(n).files.length} files`);
      for (const b of bad) console.log(`      ${b}`);
      failed += bad.length;
    }
    return failed ? 1 : 0;
  }
  if (what === 'update' && name) {
    const part = readPart(name);
    part.files = needs(name).files;
    writeFileSync(join(ROOT, 'parts', name, 'part.json'), JSON.stringify(part, null, 2) + '\n');
    console.log(`${name}: ${part.files.length} files written down`);
    return 0;
  }
  if (what === 'copy' && name && folder) {
    const r = copyPart(name, folder);
    console.log(
      `${r.files} files, ${(r.bytes / 1e6).toFixed(1)} MB → ${r.to}\nServe that folder over http and open it (python -m http.server).`,
    );
    return 0;
  }
  console.error('node tools/parts.mjs [list | check [part] | update <part> | copy <part> <new folder>]');
  return 2;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exit(main(process.argv.slice(2)));
