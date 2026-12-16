// Lets plain node import this repo's modules, which use the bare specifiers 'three' and
// 'three/addons/...'. Zero dependencies. The browser resolves them with the import map in
// index.html; this file reads THAT SAME import map and applies it in node, so there is one
// mapping, not two.
//
//   node --import ./tools/resolve-three.mjs your-script.mjs          (run from the repo root)
//   node --import ./tools/resolve-three.mjs -e "import('./js/th-model.js').then(() => import('three')).then((T) => console.log(T.REVISION))"
//
// or, inside a script (the hook must be in place before the modules load, so import them
// dynamically afterwards):
//
//   import '../tools/resolve-three.mjs';
//   const TH = await import('../js/th-model.js');
//
// Only bare specifiers named in the import map are touched; everything else resolves as node
// would resolve it. Needs node 20.6 or later (22.15+ uses the in-thread registerHooks).
// A module that needs a browser (document, window, WebGL) still cannot run in node.
import { readFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread } from 'node:worker_threads';
import * as nodeModule from 'node:module';

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..');

// The import map of index.html, with every target turned into a file: URL.
function readImportMap() {
  const html = readFileSync(resolvePath(ROOT, 'index.html'), 'utf8');
  const m = /<script\s+type="importmap"\s*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('tools/resolve-three.mjs: index.html has no <script type="importmap">');
  const imports = JSON.parse(m[1]).imports || {};
  if (!imports.three) throw new Error('tools/resolve-three.mjs: the import map in index.html has no "three" entry');
  const base = pathToFileURL(ROOT + '/');
  return Object.entries(imports).map(([key, target]) => [key, new URL(target, base).href]);
}
const MAP = readImportMap();

// 'three' -> file:///.../vendor/three.module.min.js ; 'three/addons/x/Y.js' -> file:///.../vendor/addons/x/Y.js ;
// anything else -> null. Same rule as a browser import map: an exact key, or the longest key that ends in '/'.
export function resolveThree(specifier) {
  let best = null;
  for (const [key, target] of MAP) {
    if (key === specifier) return target;
    if (key.endsWith('/') && specifier.startsWith(key) && (!best || key.length > best[0].length)) best = [key, target];
  }
  return best ? new URL(specifier.slice(best[0].length), best[1]).href : null;
}

// The hook itself. Works for both node APIs: registerHooks (synchronous) and register (asynchronous);
// in both, nextResolve returns what this must return.
export function resolve(specifier, context, nextResolve) {
  const url = resolveThree(specifier);
  return url ? { url, shortCircuit: true } : nextResolve(specifier, context);
}

// Install it once. With module.register node loads this file a second time on its hooks thread, where
// isMainThread is false, so it does not register itself again from there.
const FLAG = Symbol.for('nature-studio.resolve-three.installed');
if (isMainThread && !globalThis[FLAG]) {
  globalThis[FLAG] = true;
  if (typeof nodeModule.registerHooks === 'function') nodeModule.registerHooks({ resolve });
  else if (typeof nodeModule.register === 'function') nodeModule.register(import.meta.url);
  else throw new Error('tools/resolve-three.mjs needs node 20.6 or later');
}
