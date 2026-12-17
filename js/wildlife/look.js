// The picture of the animals of js/wildlife/living.js: animaJS's own wildlife layer (vendor/animajs/wildlife-motion.js, MIT), which
// poses every animal the camera can see with its own gait and draws all of one kind in a few instanced draws, near ones with the full
// model and far ones with the light one, far poses reused for a few frames.
//
//   const models = new Map();                                       key → animaJS model, filled as packs arrive
//   const look = makeLivingLook({ parent: scene, living, models, groundAt, waterAt });
//   look.update(camera)            once a frame after living.step: → { visible, near, far, calls, triangles, culled, ... }
//   look.inView(x, z)              does the camera see the ground there (for living's host.inView)
//   look.dispose()                 takes it out of the scene (the models stay: they may be somebody else's too)
//
//   const loader = packLoader(base);                                base: the folder of the GLBs (assets/animals/)
//   await loader.load({ pack, insect }, models)                     puts every model of that pack into models
//
// Units: metres, Y up; x and z are the same as the host's. What it does not do: shadows (castShadow: true asks animaJS for them;
// they cost a pass per light), or load anything by itself.
import { Vector3 } from 'three';
import { makeAnimalView, makeSurface } from '../../vendor/animajs/index.js';
import { loadAnimalPack, loadInsectPack } from '../../vendor/animajs/loader.js';
import { makeWildlifeLayer } from '../../vendor/animajs/wildlife-motion.js';
import { AMOUNT } from './cast.js';

// ---- the numbers one would want to change
export const LOOK = {
  beyond: 15, // m: animals are drawn up to the living radius and this much more
  nearSpans: 16, // the full model up to this many times an animal's own length from the camera, the light one beyond
  closeSpans: 3, // fur and feathers (where the model has them) up to this many lengths
};

export function makeLivingLook({ parent, living, models, groundAt, waterAt = () => NaN, castShadow = false }) {
  const radius = AMOUNT[living.amount].radius,
    view = makeAnimalView({
      maxDistance: radius + LOOK.beyond,
      nearSpans: LOOK.nearSpans,
      closeSpans: LOOK.closeSpans,
    }),
    ground = makeSurface({ height: (x, z) => groundAt(x, z) }),
    water = makeSurface({
      height: (x, z) => {
        const w = waterAt(x, z);
        return Number.isFinite(w) ? w : groundAt(x, z);
      },
    }),
    layer = makeWildlifeLayer({ parent, world: living.world, models, ground, water, castShadow }),
    spot = new Vector3();
  let seen = false;
  return {
    layer,
    view,
    root: layer.root,
    stats: layer.stats,
    update(camera) {
      view.update(camera);
      seen = true;
      return layer.update(view);
    },
    inView(x, z) {
      return seen && view.visible(spot.set(x, groundAt(x, z) + 0.5, z), 0.6);
    },
    dispose() {
      layer.dispose();
      layer.root.removeFromParent();
    },
  };
}

// The packs of animaJS, each loaded once: an animal pack is animals-<pack>.glb with its light twin animals-<pack>-far.glb, an insect
// pack insects-<pack>.glb (the first eight: insects.glb). load() resolves when its models are in the map.
export function packLoader(base, { animals = (pack) => loadAnimalPack(base, pack) } = {}) {
  const asked = new Map();
  return {
    loaded: new Set(),
    load({ pack, insect }, models) {
      const k = (insect ? 'i:' : 'a:') + pack;
      if (!asked.has(k))
        asked.set(
          k,
          (insect ? loadInsectPack(base, pack) : animals(pack))
            .then((lib) => {
              this.loaded.add(k);
              return lib;
            })
            .catch((e) => {
              asked.delete(k);
              throw e;
            }),
        );
      return asked.get(k).then((lib) => {
        for (const [key, model] of lib) if (!models.has(key)) models.set(key, model);
        return lib;
      });
    },
  };
}
