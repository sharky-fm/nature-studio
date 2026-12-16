// Grows trees beside the page (js/world/forest/grow.js sends the orders): the models of the forest, its sprays, the list of
// what stands where and the modelled trees are plain sums, some three seconds of them, and the page should not stand still for that.
import { work } from './grow-work.js';

const buffers = (o, out = new Set()) => {
  if (ArrayBuffer.isView(o)) out.add(o.buffer);
  else if (o && typeof o === 'object') for (const k in o) buffers(o[k], out);
  return out;
};
onmessage = async ({ data: { id, order } }) => {
  try {
    const result = await work(order);
    postMessage({ id, result }, [...buffers(result)]);
  } catch (e) {
    postMessage({ id, error: String(e?.stack || e) });
  }
};
