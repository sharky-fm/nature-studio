// Shader hooks: how a feature adds GLSL to a built-in three.js material.
//
// three.js gives a material ONE onBeforeCompile slot, so two features that both assign it overwrite each other. Here
// every feature adds its own named link to a chain instead:
//
//   addShaderHook(mat, 'wind-v1', (shader) => {
//     shader.uniforms.uTime = time;                               // a { value } object shared with your own code
//     injectAfter(shader, 'vertex', 'common', 'uniform float uTime;');
//     injectAfter(shader, 'vertex', 'begin_vertex', 'transformed.x += sin(uTime) * position.y;');
//   });
//
// Rules:
//   - Never assign mat.onBeforeCompile or mat.customProgramCacheKey yourself. (A callback that is already there when
//     the first hook is added is kept as the first link.)
//   - The id names the GLSL you inject. Two materials with the same ids share one compiled program, so the same id
//     must always mean the same code; put variants in the id ('detail-aerial-v1'). Uniform VALUES may differ freely.
//   - Links run in `order`, then in the order they were added. Adding an id again replaces that link.
//   - mat.clone() does not copy hooks (three.js rule): call copyShaderHooks(from, to).

const chains = new WeakMap(); // material → [{ id, fn, order }]

function chainOf(mat) {
  let chain = chains.get(mat);
  if (chain) return chain;
  chain = [];
  if (Object.hasOwn(mat, 'onBeforeCompile')) {
    const fn = mat.onBeforeCompile,
      id = Object.hasOwn(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey() : fn.toString();
    chain.push({ id, fn, order: 0 });
  }
  chains.set(mat, chain);
  mat.onBeforeCompile = (shader, renderer) => {
    for (const h of chain) h.fn.call(mat, shader, renderer);
  };
  mat.customProgramCacheKey = () => chain.map((h) => h.id).join('|');
  return chain;
}

export function addShaderHook(mat, id, fn, { order = 0 } = {}) {
  const chain = chainOf(mat),
    link = { id, fn, order },
    k = chain.findIndex((h) => h.id === id);
  if (k >= 0) chain[k] = link;
  else chain.push(link);
  chain.sort((a, b) => a.order - b.order); // a stable sort: equal orders keep the order they were added in
  mat.needsUpdate = true;
  return mat;
}

export function removeShaderHook(mat, id) {
  const chain = chains.get(mat),
    k = chain ? chain.findIndex((h) => h.id === id) : -1;
  if (k >= 0) {
    chain.splice(k, 1);
    mat.needsUpdate = true;
  }
  return mat;
}

export const shaderHookIds = (mat) => (chains.get(mat) || []).map((h) => h.id);

export function copyShaderHooks(from, to) {
  for (const h of chains.get(from) || []) addShaderHook(to, h.id, h.fn, { order: h.order });
  return to;
}

// Apply edits in order, including edits to GLSL inserted by an earlier hook.
// Use literal replacement text (GLSL can contain dollar signs).
export function patchShader(source, ...edits) {
  for (const [mark, code] of edits) {
    if (!source.includes(mark)) throw new Error(`shader patch: missing "${mark}"`);
    source = source.replace(mark, () => code);
  }
  return source;
}

// Put `code` right after `#include <chunk>` ('common', 'begin_vertex', 'map_fragment', ...). The include stays in
// place, so several hooks can use the same one; the link that ran last ends up nearest to the include.
// A chunk the shader does not have is a mistake worth hearing about: it throws.
export function injectAfter(shader, stage, chunk, code) {
  const key = stage === 'vertex' ? 'vertexShader' : 'fragmentShader',
    mark = `#include <${chunk}>`;
  if (!shader[key].includes(mark))
    throw new Error(`shader hook: no ${mark} in the ${stage} shader of ${shader.shaderName || 'this material'}`);
  shader[key] = shader[key].replace(mark, () => `${mark}\n${code}`);
}
