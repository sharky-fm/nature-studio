// The slow part of a close tree, away from the picture (index.js)
import { buildCloseTree, transferable } from './build.js';
self.onmessage = ({ data }) => {
  try {
    const R = buildCloseTree(data);
    self.postMessage({ R }, transferable(R));
  } catch (e) {
    self.postMessage({ error: String(e?.stack || e) });
  }
};
