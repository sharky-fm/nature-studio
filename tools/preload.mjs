// The list of modules the browser should fetch at once, written into index.html between the "preload" marks: without it
// each file is only asked for when the file that imports it has arrived, ten steps deep.
//   node tools/preload.mjs           write it (run it after modules were added or taken out)
//   node tools/preload.mjs --check   exit 1 when a listed file is gone; says which modules are not listed yet (that only costs time)
// It follows the static imports from js/app.js: the files of ?classic=1, as plain links. What only the new app loads is
// imported later, with import(), from the files in LATER below; those and what they import go into a script that writes
// their links unless ?classic=1. A file imported later that is not in LATER is just not fetched ahead.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LATER = [
  'js/new.js',
  'js/audio.js',
  'js/render/look.js',
  'js/world/site-look.js',
  'js/world/tree-look.js',
  'js/world/sun-shafts.js',
  'js/world/forest-floor.js',
  'js/world/forest/index.js',
  'js/anim/athlete.js',
  'js/anim/sink.js',
  'js/move/blockers.js',
];
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  FILE = join(ROOT, 'index.html'),
  html = readFileSync(FILE, 'utf8');
const map = JSON.parse(/<script\s+type="importmap"\s*>([\s\S]*?)<\/script>/.exec(html)[1]).imports;
let seen = [];
const find = (spec, from) =>
  spec.startsWith('.')
    ? resolve(dirname(from), spec)
    : Object.entries(map)
        .map(([k, v]) =>
          spec === k
            ? join(ROOT, v)
            : k.endsWith('/') && spec.startsWith(k)
              ? join(ROOT, v, spec.slice(k.length))
              : null,
        )
        .find(Boolean);
const old = [];
function walk(file) {
  if (!file || seen.includes(file) || old.includes(file) || !existsSync(file)) return;
  seen.push(file);
  if (/\.min\.js$/.test(file)) return;
  const src = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  for (const m of src.matchAll(/(?:^|[;\n}])\s*(?:import|export)\s*(?:[\w*\s{},$]+?\s*from\s*)?['"]([^'"]+)['"]/g))
    walk(find(m[1], file));
}
walk(join(ROOT, 'js', 'app.js'));
old.push(...seen);
seen = [];
for (const f of LATER) walk(join(ROOT, f));
const later = seen;

const A = '<!-- preload: node tools/preload.mjs -->',
  Z = '<!-- /preload -->',
  nl = html.includes('\r\n') ? '\r\n' : '\n';
const url = (f) => './' + relative(ROOT, f).replace(/\\/g, '/');
const want = [
  ...old.map((f) => `<link rel="modulepreload" href="${url(f)}">`),
  '<script>/* not for ?classic=1 */',
  "if (document.documentElement.classList.contains('new')) document.write([",
  ...later.map((f) => `  '${url(f)}',`),
  '].map((f) => `<link rel="modulepreload" href="${f}">`).join(\'\'));',
  '</script>',
];
const i = html.indexOf(A),
  k = html.indexOf(Z);
if (i < 0 || k < 0) {
  console.error('index.html has no preload marks');
  process.exit(1);
}
const files = (lines) => lines.map((l) => /(?:href="|^\s*')(\.\/[^"'$]+)["']/.exec(l)?.[1]).filter(Boolean);
if (process.argv.includes('--check')) {
  const text = html.slice(i + A.length, k),
    cut = text.indexOf('<script>'),
    plain = files(text.slice(0, cut < 0 ? undefined : cut).split(/\r?\n/)),
    have = files(text.split(/\r?\n/));
  const gone = have.filter((f) => !existsSync(join(ROOT, f))),
    missing = [...old, ...later].map(url).filter((f) => !have.includes(f)),
    classic = old.map(url),
    wrong = plain.filter((f) => !classic.includes(f));
  console.log(
    `${have.length} listed, ${gone.length} gone, ${missing.length} not listed, ${wrong.length} fetched by ?classic=1 for nothing`,
  );
  for (const l of [...gone, ...missing, ...wrong]) console.log('  ' + l);
  if (!gone.length && !wrong.length)
    console.log('PASS  every listed module is there, and ?classic=1 fetches none it does not use');
  process.exit(gone.length || wrong.length ? 1 : 0);
}
writeFileSync(FILE, html.slice(0, i + A.length) + nl + want.join(nl) + nl + html.slice(k));
console.log(`${old.length} modules listed, ${later.length} more for the new app`);
