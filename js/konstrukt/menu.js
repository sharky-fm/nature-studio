// The groups of the Structures menu in Design mode: every structure KonstruktJS can build (vendor/konstruktjs/, MIT, Max
// Liebscher), each in one group. Pure data: no three.js, no page. The names, the presets and the settings of each kind come from
// KonstruktJS's own studio catalogue (vendor/konstruktjs/demo/catalog.js, read by js/konstrukt/recipe.js); this file only sorts.
//
//   GROUPS      [{ id, label, kinds: [kind, ...] }, ...]   in the order the menu shows them
//   KINDS       every kind once (tests/konstrukt.test.mjs checks that it is the library's own list)
//   groupOf(kind) → the group's id
//   ROUND       kinds whose first point is their middle, sized by their own settings and not by the length of their path

export const GROUPS = [
  {
    id: 'play',
    label: 'Play',
    kinds: ['playFrame', 'playTower', 'ladder', 'climbingNet', 'slide', 'balanceBeam', 'sandbox', 'labyrinth'],
  },
  {
    id: 'paths',
    label: 'Paths & steps',
    kinds: [
      'stonePath',
      'stepping',
      'paving',
      'plaza',
      'platform',
      'ramp',
      'hillside',
      'stoneStairs',
      'stairs',
      'terraceStairs',
      'radialSteps',
      'edging',
    ],
  },
  {
    id: 'walls',
    label: 'Walls & gates',
    kinds: [
      'wall',
      'dryStone',
      'polygonal',
      'gabion',
      'boulders',
      'bondedWall',
      'courtWall',
      'vineyardWall',
      'balustrade',
      'arcade',
      'gardenPortal',
    ],
  },
  {
    id: 'fences',
    label: 'Fences',
    kinds: [
      'picket',
      'pointed',
      'privacy',
      'horizontal',
      'ranch',
      'rope',
      'cross',
      'palisade',
      'chestnut',
      'post-rail',
      'skigard',
      'worm',
      'stake',
      'hybrid',
      'yardFence',
      'estateFence',
      'terraceRail',
    ],
  },
  {
    id: 'hedges',
    label: 'Hedges & woven',
    kinds: ['hedge', 'deadHedge', 'wattle', 'hurdle', 'livingWillow', 'fascine'],
  },
  {
    id: 'bridges',
    label: 'Bridges & crossings',
    kinds: [
      'archBridge',
      'suspensionBridge',
      'timberBridge',
      'boardwalk',
      'steppingLogs',
      'ropeRail',
      'shoreRamp',
      'culvert',
      'vault',
      'revetment',
    ],
  },
  { id: 'water', label: 'Water', kinds: ['pool', 'poolCoping', 'basin', 'rainBarrel'] },
  {
    id: 'garden',
    label: 'Garden',
    kinds: ['roseArch', 'trellis', 'wireTrellis', 'vineArbor', 'planter', 'raisedBed', 'bedEdge', 'compostBin'],
  },
  { id: 'seats', label: 'Seats & shade', kinds: ['bench', 'table', 'lounge', 'parasol', 'shadeSail', 'clothesline'] },
  {
    id: 'roofs',
    label: 'Roofs & frames',
    kinds: ['pergola', 'arborGate', 'pavilion', 'gazebo', 'rotunda', 'shelter', 'greenhouse'],
  },
  { id: 'roads', label: 'Roads & site works', kinds: ['road', 'roadJunction', 'roundabout', 'driveway', 'drain'] },
];

export const KINDS = GROUPS.flatMap((g) => g.kinds);
const GROUP = new Map(GROUPS.flatMap((g) => g.kinds.map((k) => [k, g.id])));
export const groupOf = (kind) => GROUP.get(kind) || null;
export const isKind = (kind) => GROUP.has(kind);

// Their path is [middle, a point on the way in]: the studio's own rule (demo/catalog.js example()).
export const ROUND = new Set(['rotunda', 'gazebo', 'labyrinth', 'roundabout', 'radialSteps']);

// A few in the row at the bottom, with a short name; the rest are one tap away in the menu
export const FEATURED = [
  ['playFrame', 'Swing'],
  ['playTower', 'Play tower'],
  ['archBridge', 'Bridge'],
  ['terraceStairs', 'Steps'],
  ['wall', 'Wall'],
  ['picket', 'Fence'],
  ['pergola', 'Pergola'],
  ['pool', 'Pool'],
];
