// The small animals one can be in "Other animal…": every insect of animaJS (vendor/animajs, MIT, by Max Liebscher; 63 of the
// insect models adapt geometry by xr843's Insect World, MIT), the glow-worms, the earthworm, the snail and the slug, the frogs
// and the salamanders. js/anim/animal.js adds them to its list; js/anim/insect.js is their figure, js/move/insect-mode.js and
// js/move/insect-rules.js how they move. Only data: no three.js, nothing loaded.
//
//   SMALL       [{ key, name, latin, pack, kind, small: true, list, how, motion, walk, fly, leap, up, speed, dash, flies, length }]
//   smallOf(key)
//
// how: 'fly' | 'walk' | 'hop' | 'frog' | 'creep' (js/move/insect-rules.js); list: the group it is shown under.
// walk, fly: m/s at a full stick; leap: m of the long leap (Space). Speeds are the animals' own, times PACE.
import { animalSpecies } from '../../vendor/animajs/animals.js';

// ---- the numbers one would want to change
export const PACE = 2; // everything crawls this many times as fast as the real animal (Shift: 2.2 times more)
// how far a crawler gets in a second, in lengths of its own body, by its motion in animaJS
const CRAWL = {
  walk: 3,
  scurry: 8,
  trail: 6,
  leaf: 2.5,
  stalk: 2,
  sway: 1.2,
  roost: 2,
  tucked: 3,
  glow: 3,
  leap: 2.5,
  jump: 3,
  spring: 3,
  skate: 8,
  skim: 10,
  dive: 5,
  glimmer: 1,
  burrow: 0.25,
  glide: 0.25,
  crawl: 0.5,
  hop: 0,
};
// how fast a flier flies, m/s, by its motion (butterflies flutter at 2, a dragonfly patrols at 6)
const FLY = {
  flutter: 2,
  silk: 1.5,
  feeding: 4,
  forage: 3,
  flower: 3.5,
  search: 1.5,
  patrol: 6,
  dart: 4,
  lace: 0.8,
  drift: 0.8,
  sally: 2.5,
  hover: 3,
  reed: 1.5,
  roof: 1.5,
  swarm: 0.8,
  signal: 1,
};
// the long leap (Space), m: the grasshoppers and crickets far, a treehopper less, a click beetle straight up, the frogs
const LEAP = {
  locust: [1.2, 0.4],
  katydid: [0.9, 0.3],
  cricket: [0.9, 0.3],
  'great-green': [1, 0.33],
  treehopper: [0.5, 0.2],
  'click-beetle': [0.06, 0.25],
  'common-frog': [0.9, 0.3],
  'tree-frog': [0.8, 0.3],
  'marsh-frog': [1.1, 0.35],
};
const HOP = new Set(['leap', 'jump', 'spring']);

// the groups of the list, in this order: readable names, whatever animaJS's packs are
const GROUPS = [
  ['Butterflies & moths', ['flutter', 'silk', 'feeding']],
  ['Bees, wasps & hornets', ['bumblebee', 'honeybee', 'red-mason-bee', 'hornet', 'european-hornet', 'ichneumon-wasp']],
  ['Dragonflies & damselflies', ['dragonfly', 'damselfly']],
  [
    'Flies, gnats & lacewings',
    [
      'hoverfly',
      'robber-fly',
      'crane-fly',
      'mosquito',
      'house-fly',
      'common-mosquito',
      'common-midge',
      'lacewing',
      'mantidfly',
      'dobsonfly',
      'caddisfly',
    ],
  ],
  ['Fireflies & glow-worms', ['firefly', 'glow-worm', 'lesser-glow-worm']],
  ['Grasshoppers & crickets', ['locust', 'katydid', 'cricket', 'great-green', 'treehopper', 'mole-cricket']],
  ['Water insects', ['water-strider', 'pond-skater', 'diving-beetle', 'water-scavenger', 'whirligig-beetle']],
  [
    'Ants, bugs & crawlers',
    [
      'ant',
      'garden-ant',
      'termite-soldier',
      'earwig',
      'common-earwig',
      'cockroach',
      'firebug',
      'assassin-bug',
      'stick-insect',
      'mantis',
      'orchid-mantis',
      'cicada',
    ],
  ],
  ['Beetles', []], // every other insect: they all are beetles
  ['Snails, slugs & worms', ['roman-snail', 'red-slug', 'earthworm']],
  ['Frogs & salamanders', ['common-frog', 'tree-frog', 'marsh-frog', 'fire-salamander', 'alpine-salamander']],
];
const groupOf = (e) => {
  for (const [name, keys] of GROUPS) if (keys.includes(e.key) || keys.includes(e.motion)) return name;
  return e.kind === 'insect' ? 'Beetles' : null;
};
function row(e) {
  const list = groupOf(e),
    fly = FLY[e.motion] || 0,
    how =
      e.motion === 'hop'
        ? 'frog'
        : fly
          ? 'fly'
          : HOP.has(e.motion)
            ? 'hop'
            : ['glide', 'burrow', 'crawl', 'glimmer'].includes(e.motion)
              ? 'creep'
              : 'walk',
    [leap, up] = LEAP[e.key] || [0.05, 0.03];
  return {
    key: e.key,
    name: e.name,
    latin: e.latin,
    pack: e.pack,
    kind: e.kind,
    small: true,
    list,
    group: list,
    how,
    motion: e.motion,
    fly,
    crawl: (fly ? 1.5 : (CRAWL[e.motion] ?? 2)) * PACE, // lengths a second; js/anim/insect.js turns it into m/s with the model's span
    leap,
    up,
    flies: false, // not a bird: js/move/bird-mode.js leaves it alone
    speed: 0.1,
    dash: 0.5,
  };
}
// insects, the glow-worm and the earthworm, the snail and the slug, the frogs and the salamanders; not the bat (it is a mammal
// that flies like a bird) and not the fish
const KINDS = new Set(['insect', 'annelid', 'mollusc', 'amphibian']);
export const SMALL = Object.values(animalSpecies)
  .filter((e) => KINDS.has(e.kind) && groupOf(e))
  .map(row)
  .sort(
    (a, b) =>
      GROUPS.findIndex(([g]) => g === a.list) - GROUPS.findIndex(([g]) => g === b.list) || a.name.localeCompare(b.name),
  );
const BY = new Map(SMALL.map((a) => [a.key, a]));
export const smallOf = (key) => BY.get(key) || null;
