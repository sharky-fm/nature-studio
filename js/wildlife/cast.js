// Who lives where: the animals of animaJS (vendor/animajs, MIT) by the kind of ground they live on, and how many there are for
// each setting of the Wildlife switch. Plain data and two small lookups; no page, no meshes: runs in node.
//
//   castOf('meadow', 'some')      → [{ key, weight, pack, insect }] the animals that may live on open grass with "Some"
//   packOf('peacock')             → { pack: 'butterflies', insect: true } the file its model is in (animaJS's own packs)
//   AMOUNT.some                   → { total, radius, cap, ... } how many, how far
//
// Habitats are ours: what the ground is at a spot (js/wildlife/living.js asks the host): 'meadow' open grass, 'woodland' the forest
// floor, 'hedgerow' brush and thickets, 'water' a pond, creek or river, 'shore' the land beside it, 'town' houses and roads, 'alpine'
// steep open ground in the mountains, 'sea' the open sea, 'tropics' and 'tropicwater' a rain forest and its river. Each has its animaJS biome (BIOME): animaJS then
// says which of them are out at this hour, in this weather and month (its ecology.js), so the list below is who MAY be there.
// Tier 1 comes with "Some", tier 2 only with "Lots". Weight: how common, against the others of the same ground.
// Left out on purpose: farm animals and pets (they belong to a farm, not to the woods), and the big beasts of the far north and east
// (wolf, bear, lynx, bison, elk, reindeer), which no level here has. animaJS's animals are those of Central Europe; the rain forest
// gets only insects (its mammals and birds would be the wrong ones).
import { animalSpecies } from '../../vendor/animajs/animals.js';
import { insectSpecies } from '../../vendor/animajs/species.js';

// ---- the numbers one would want to change
export const AMOUNT = {
  off: null,
  // total: animals at once round the player; radius: m, the farthest any of them lives from him (small ones live nearer: SPAN);
  // cap: of one kind at once; small: share of the total for the little ones that live near him (insects, snails, frogs, fish);
  // packs: model files loaded at most (each 1 to 13 MB)
  some: { total: 26, radius: 55, cap: 4, small: 0.4, packs: 8 },
  lots: { total: 72, radius: 80, cap: 8, small: 0.4, packs: 24 },
};
// how far from the player a bird lives: its length (m, bill to tail) x SPAN, at least NEAREST, at most the radius above (a blackbird
// within 22 m, a heron anywhere); insects and snails within NEAREST m (js/wildlife/living.js reachOf)
export const SPAN = 90,
  NEAREST = 9;
export const MONTH = 6; // the game has no calendar: June, when nearly everything is out. Snow makes it January (js/world/wildlife-run.js)
export const HOUR = 16.5; // nor a clock: late afternoon, the hour of the sun of the look and of the weather (js/world/weather-run.js)

// what animaJS calls each of our habitats
export const BIOME = {
  meadow: 'meadow',
  woodland: 'woodland',
  hedgerow: 'hedgerow',
  water: 'pond',
  shore: 'pond',
  town: 'town',
  alpine: 'alpine',
  sea: 'river',
  tropics: 'garden',
  tropicwater: 'pond',
};
// [key, tier, weight, how many come together]
const T = {
  meadow: [
    ['peacock', 1, 3],
    ['small-white', 1, 3],
    ['common-blue', 1, 2],
    ['meadow-brown', 1, 2],
    ['bumblebee', 1, 3],
    ['honeybee', 1, 3],
    ['brown-hare', 1, 2],
    ['wild-rabbit', 1, 2, 2],
    ['goldfinch', 1, 1],
    ['red-admiral', 2, 2],
    ['brimstone', 2, 1],
    ['small-tortoiseshell', 2, 1],
    ['marbled-white', 2, 1],
    ['old-world-swallowtail', 2, 1],
    ['orange-tip', 2, 1],
    ['hoverfly', 2, 2],
    ['ladybird', 2, 1],
    ['red-mason-bee', 2, 1],
    ['great-green', 2, 1],
    ['rose-chafer', 2, 1],
    ['skylark', 2, 2],
    ['yellowhammer', 2, 1],
    ['starling', 2, 2, 3],
    ['white-wagtail', 2, 1],
    ['barn-swallow', 2, 2],
    ['linnet', 2, 1],
    ['pheasant', 2, 1],
    ['carrion-crow', 2, 1],
    ['magpie', 2, 1],
    ['kestrel', 2, 1],
    ['buzzard', 2, 1],
    ['red-kite', 2, 1],
    ['common-vole', 2, 1],
    ['red-fox', 2, 1],
    ['roe-deer', 2, 1],
    ['roe-doe', 2, 1],
    ['sand-lizard', 2, 1],
  ],
  woodland: [
    ['roe-deer', 1, 2],
    ['roe-doe', 1, 2, 2],
    ['red-squirrel', 1, 3],
    ['red-fox', 1, 1],
    ['blackbird', 1, 2],
    ['robin', 1, 2],
    ['chaffinch', 1, 2],
    ['speckled-wood', 1, 2],
    ['roe-fawn', 2, 1],
    ['red-deer', 2, 1],
    ['red-hind', 2, 1, 2],
    ['fallow-deer', 2, 1],
    ['fallow-doe', 2, 1],
    ['wild-boar', 2, 1],
    ['wild-sow', 2, 1],
    ['boar-piglet', 2, 1, 3],
    ['badger', 2, 1],
    ['pine-marten', 2, 1],
    ['hedgehog', 2, 1],
    ['wood-mouse', 2, 1],
    ['common-shrew', 2, 1],
    ['wren', 2, 1],
    ['blue-tit', 2, 1],
    ['great-tit', 2, 1],
    ['jay', 2, 1],
    ['great-spotted-woodpecker', 2, 1],
    ['green-woodpecker', 2, 1],
    ['nuthatch', 2, 1],
    ['song-thrush', 2, 1],
    ['wood-pigeon', 2, 1],
    ['comma', 2, 1],
    ['european-hornet', 2, 1],
    ['european-stag', 2, 1],
    ['slow-worm', 2, 1],
    // after rain (animaJS lets them out only when the ground is damp)
    ['earthworm', 2, 2],
    ['roman-snail', 1, 2],
    ['red-slug', 1, 2],
    ['fire-salamander', 2, 1],
    ['common-frog', 2, 1],
  ],
  hedgerow: [
    ['blackbird', 1, 2],
    ['robin', 1, 2],
    ['wren', 1, 1],
    ['brimstone', 1, 2],
    ['bumblebee', 1, 2],
    ['goldfinch', 2, 1],
    ['blue-tit', 2, 1],
    ['great-tit', 2, 1],
    ['bullfinch', 2, 1],
    ['hedgehog', 2, 1],
    ['brown-hare', 2, 1],
    ['red-mason-bee', 2, 1],
    ['hoverfly', 2, 1],
    ['comma', 2, 1],
    ['peacock', 2, 1],
    ['slow-worm', 2, 1],
    ['roman-snail', 2, 1],
    ['red-slug', 2, 1],
  ],
  water: [
    ['mallard', 1, 3, 2],
    ['coot', 1, 2],
    ['roach', 1, 3, 3],
    ['stickleback', 1, 2, 3],
    ['dragonfly', 1, 2],
    ['damselfly', 1, 2],
    ['moorhen', 2, 1],
    ['mute-swan', 2, 1],
    ['tufted-duck', 2, 1],
    ['great-crested-grebe', 2, 1],
    ['greylag-goose', 2, 1, 2],
    ['pond-skater', 2, 2],
    ['common-midge', 2, 1],
  ],
  shore: [
    ['common-frog', 1, 2],
    ['grey-heron', 2, 1],
    ['kingfisher', 2, 1],
    ['marsh-frog', 2, 1],
    ['water-vole', 2, 1],
    ['eurasian-beaver', 2, 1],
    ['otter', 2, 1],
    ['white-wagtail', 2, 1],
    ['grass-snake', 2, 1],
    ['dragonfly', 2, 1],
  ],
  town: [
    ['house-sparrow', 1, 3, 2],
    ['feral-pigeon', 1, 2, 2],
    ['collared-dove', 2, 1],
    ['jackdaw', 2, 1],
    ['black-redstart', 2, 1],
    ['swift', 2, 1],
    ['house-martin', 2, 1],
    ['blackbird', 2, 1],
  ],
  alpine: [
    ['chamois', 1, 2, 2],
    ['alpine-ibex', 1, 2],
    ['alpine-marmot', 1, 2],
    ['mountain-hare', 2, 1],
    ['rock-ptarmigan', 2, 1],
    ['black-grouse', 2, 1],
    ['jackdaw', 2, 1],
    ['peregrine', 2, 1],
  ],
  sea: [
    ['black-headed-gull', 1, 3],
    ['common-tern', 1, 2],
    ['cormorant', 2, 1],
  ],
  tropics: [
    ['old-world-swallowtail', 1, 2],
    ['red-admiral', 1, 2],
    ['hawk-moth', 1, 1],
    ['hoverfly', 1, 1],
    ['european-hornet', 2, 1],
    ['european-stag', 2, 1],
    ['rose-chafer', 2, 1],
  ],
  tropicwater: [
    ['dragonfly', 1, 2],
    ['damselfly', 1, 2],
  ],
};
export const HABITATS = Object.keys(T);

// the file a model is in: animaJS's animal packs (assets/animals/animals-<pack>.glb) or its insect packs (insects-<pack>.glb)
export function packOf(key) {
  const i = insectSpecies[key];
  if (i) return { pack: i.pack, insect: true };
  const a = animalSpecies[key];
  return a ? { pack: a.pack, insect: false } : null;
}
const CAST = {};
for (const level of ['some', 'lots'])
  CAST[level] = Object.fromEntries(
    HABITATS.map((h) => [
      h,
      T[h]
        .filter(([, tier]) => tier === 1 || level === 'lots')
        .map(([key, , weight, group = 1]) => ({ key, weight, group, ...packOf(key) })),
    ]),
  );
export const castOf = (habitat, level) => CAST[level]?.[habitat] || [];
// every animal the switch can bring, once (for the tests and the credits)
export const everyone = () => [...new Set(Object.values(T).flatMap((list) => list.map(([key]) => key)))];
