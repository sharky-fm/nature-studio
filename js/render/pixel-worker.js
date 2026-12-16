// Reads pictures beside the page: js/render/textures.js asks, js/render/pixel-work.js does it.
import { readCutout, readPixels } from './pixel-work.js';
onmessage = async ({ data: { id, cutout, args } }) => {
  try {
    const result = await (cutout ? readCutout : readPixels)(...args);
    postMessage(
      { id, result },
      (cutout ? result : [result]).map((l) => l.data.buffer),
    );
  } catch (e) {
    postMessage({ id, error: e.message });
  }
};
