// Every number of how the body walks, runs, flies and lands, per profile. A profile is one plain object; the rules
// (js/move/rules.js) read it as this.T and have no such number of their own. Units: metres, seconds, radians.
//
//   human    the default: what a fit person can do (sources below). The rules of js/move/athlete.js.
//   arcade   fun on purpose: faster, higher, forgiving, steers in the air. The same rules, so it turns and stops as honestly.
//   dials    human with the sliders of js/move/profile.js laid over it
//   legacy   today's game, frozen (2026-12-12). ?classic=1 and the self-tests run with it: never change a value here.
//
// A profile with a `pace` group walks by js/move/athlete.js; without one (legacy) by the old code in rules.js and traverse.js.
export const LEGACY = {
  name: 'legacy',
  move: {
    walk: 2.5,
    run: 4.8,
    jumpV: 3.2,
    jumpRunV: 3.65,
    stepUp: 0.45,
    climb: 2.3,
    bodyR: 0.24,
    reach: 2.2, // reach = fingertips overhead, standing (1.75 m figure)
    // parkour (game tuning): obstacle step, body heights, crawl speed, vault / mantle reach, roll threshold + window, forgiveness timers
    obsStep: 0.3,
    bodyH: 1.75,
    crawlH: 0.6,
    crawl: 1.4,
    vaultMax: 1.25,
    mantleMax: 2.05,
    airMantleMax: 2.0,
    rollMin: 1.5,
    rollWin: 0.38,
    coyote: 0.14,
    jumpBuf: 0.16,
    maxSp: 6.8,
  },
  ground: {
    acc: 22,
    brake: 26,
    crawlAcc: 12, // m/s²: speeding up, stopping (stick released), crawling
    carryOver: 0.05,
    carryTurn: 7.5,
    carryBleed: 1.6, // faster than the wish (after a vault, roll, kick): from this much over, how fast it turns (1/s) and loses speed (m/s²)
    turn: 15, // 1/s: the body turns to where it goes
    lookTurn: 0.15,
    lookMin: 0.2, // first person: share of the way to the view per tick, above this speed
    bankGain: 0.14,
    bankMax: 0.32,
    bankRate: 10, // leaning into a turn (what the pose reads)
    flowRun: 0.15,
    flowRunMax: 6, // m/s more at a run per chained move, and for how many moves at most
    gradeLook: 0.4,
    gradeUp: 0.8,
    gradeDown: 0.25,
    gradeDownMax: 1.25,
    gradeMax: 1.6, // slope: how far ahead it is felt, how it slows and speeds, the steepest that can be walked up
    dropOff: 0.35, // a step down deeper than this is a fall
    squatEase: 1.35, // m/s: how fast the knees come back up after a landing
    duckMin: 0.6,
    duckLook: 0.35,
    duckLookV: 0.15,
    standLook: 0.6, // low branches: ducks from this speed, looking this far ahead (+ per m/s); stands up when none is this near.
    // legacy looks less far to stand up than to duck, so before a branch it goes up and down every step
    slideMin: 3.2,
    slideBleed: 2.2,
    slideTurn: 2.2,
    slideEnd: 1.3, // crouching above slideMin slides
    balanceWalk: 1.4,
    balanceRun: 2.6,
    balanceAcc: 14,
    balancePull: 8,
    balanceOffT: 0.25,
    balanceOffV: 1.6,
    balanceOffUp: 1.2,
    balanceFor: 2, // on a log; balanceFor = metres for the move to count
    vaultFrom: 2.4,
    vaultLook: 0.35,
    vaultLookV: 0.15, // running at something this fast vaults it, from this far (+ per m/s)
    pushT: 0.12, // s of pushing against a thing before the body reacts
  },
  stride: null, // null = the rule in rules.js stride(), which tests/gait-probe.mjs copies; or { base, perSpeed, crawl }: metres per gait cycle
  steps: { phase: 0, dustFrom: 3.5 }, // gait phase at which the left foot is said to land; speed from which steps raise dust
  jump: { runFrom: 2.8, predictRunFrom: 2.5, predictFrom: 1.2 }, // above runFrom a jump uses move.jumpRunV; the landing ring shows from predictFrom
  air: {
    steer: 4.8,
    yaw: 8,
    brake: 1.25, // 1/s: toward the wish, turning the body, slowing when the stick is let go after a jump
    magnet: 8,
    magnetR: 1.55,
    magnetMinT: 0.08, // 1/s: pull toward a small top near the landing point (0 = off), within this distance
    ledgeVy: 1.0,
    ledgeSp: 1, // catches ledges by itself once rising slower than this (-Infinity = never)
    reach: 1.9,
    bankEase: 6,
  },
  land: {
    squat: 0.042,
    squatMin: 0.07,
    squatMax: 0.28, // knee bend per m/s of fall
    keep: 0.85, // share of the speed kept
    netFrom: 2,
    netBounce: 0.55,
    rollT: 0.48,
    rollKeep: 0.96,
    rollMinV: 2.4,
    stunT: 0.45,
    stunKeep: 0.15,
    stunDamp: 6,
    precisionAir: 0.25,
    dustFrom: 2.2,
  },
};

// ---------------------------------------------------------------- human
// Where the figures come from (looked up 2026-12-12). [S] = measured, in the source; [E] = an estimate of ours, no source found.
//   walk 1.4 m/s       [E] the usual textbook value; Bohannon & Andrews 2011 (Physiotherapy 97:182, 41 studies) pools it by age, table not read
//   walk → run ~2 m/s  [S] 7.2 to 7.4 km/h, trained and untrained men alike: pubmed.ncbi.nlm.nih.gov/16286854
//   speeding up        [S] v(t) = vtop (1 - e^(-t/tau)), so the push falls in a straight line with speed (Samozino 2016, doi 10.1111/sms.12490).
//                          First push 7 to 10 N/kg and top speed 7.5 to 11 m/s in national-team men, 6 to 9 and 6 to 9.5 in women: PMC6655540.
//                          Here 7 m/s² and 7.4 m/s: the low end, a fit person in trail shoes
//   braking            [S] from 7.4 to 7.8 m/s to a stand: 4.4 m/s² on average over 1.5 s and 6.9 m, 6.0 in the late part, 8.5 at the peak
//                          (Harper 2020, in the review PMC9474351); turning back 180 degrees 4.4 to 6.8 on average (Zamparo, same review).
//                          Here 6.5, and 8 against the stick: between the average and the peak, so that stopping still feels sure
//   turning            [E] 0.8 g at most. Sprinters are slower on every flat curve than straight on (Chang & Kram 2007, doi 10.1242/jeb.02728),
//                          and have to brake hard to turn (Jindrich): the figure itself is ours
//   jump on the spot   [S] 59 cm with arm swing, and 2.83 m standing long jump, in 130 traceurs: pubmed.ncbi.nlm.nih.gov/26267256.
//                          Here 45 cm: the body's rise of a good amateur
//   running jump       [E] 4 to 5 m at a sprint follows from 3.25 m/s up and 6.6 m/s ahead; taking off costs speed (the gain upward is paid
//                          in speed ahead: long-jump studies, ojs.ub.uni-konstanz.de/cpa/article/view/2396)
//   landing            [S] traceurs went over from landing on two feet to a roll at boxes between 0.6 and 2.3 m, the stronger jumpers later, and
//                          4 of 11 never rolled: PMC5611495. Hence: a roll helps from 1.2 m, and above 2.5 m a landing without one ends badly
//   climbing a trunk   [E] no measured speed found (Venkataraman 2013, PMC3557098, describes how the Twa do it, not how fast)
//   climb-up, vaults   [E] 1.5 to 2.5 s by height, and 60 to 85 % of the speed kept: the plan's figures, none found in print
//   slopes                 gravity along the slope taken off the push. Nothing else is put in: 10 % up gives 86 % of top speed, 50 % gives 37 %
export const HUMAN = {
  name: 'human',
  move: {
    walk: 1.4,
    run: 4.8,
    jumpV: 2.97,
    jumpRunV: 3.25,
    stepUp: 0.45,
    climb: 0.6,
    climbFast: 0.85,
    bodyR: 0.24,
    reach: 2.2, // jumpV: 0.45 m; stepUp: just under the knee, taken in stride
    obsStep: 0.45,
    bodyH: 1.75,
    crawlH: 0.6,
    crawl: 1.1,
    vaultMax: 1.25,
    mantleMax: 2.45,
    airMantleMax: 2.1,
    rollMin: 1.2,
    rollWin: 0.36,
    coyote: 0.1,
    jumpBuf: 0.25,
    grabBuf: 0.25,
    maxSp: 7.4,
  },
  // how far the stick is pushed → m/s. `run`: with the Run button or key (a key is a full push); `tilt`: a real stick without it
  pace: {
    walk: 1.4,
    jog: 3,
    run: 4.8,
    sprint: 7.1,
    runCurve: [
      [0, 0],
      [0.6, 3],
      [0.9, 4.8],
      [1, 7.1],
    ],
    tilt: [
      [0, 0],
      [0.35, 1.4],
      [0.5, 1.4],
      [0.7, 3],
      [0.9, 4.8],
      [1, 7.1],
    ],
  },
  ground: {
    acc: 7,
    top: 7.4, // m/s² from rest, falling in a straight line to 0 at `top`
    brake: 6.5,
    ease: 4,
    lateral: 7.8, // m/s²: stick let go; slower but onward; sideways (0.8 g)
    plantBrake: 8,
    plantFrom: 2,
    plantCos: -0.34,
    plantHold: 0.05,
    plantSink: 0.26,
    brakeSink: 0.12, // turning back (more than 110 degrees) above plantFrom: brake on a planted foot, stand on it this long, push off
    pivot: 1.2,
    faceMin: 0.5,
    cutFree: 0.45, // below `pivot` the feet go anywhere; setting off backward pushes this share; turns up to cutFree (rad) cost no speed
    turn: 14,
    turnMax: 9,
    lead: 0.3, // the body turns to where it goes: 1/s, and rad/s at most; in a turn it is this far (rad) ahead of the feet
    up: 1,
    down: 0.3,
    steepest: 1.1,
    downMax: 1.06,
    steepWalk: 1.2,
    steepWalkMin: 0.5,
    careful: 0.35,
    gradeRate: 12,
    brakeMin: 2.5, // slopes: share of gravity felt uphill and helping downhill; top speed downhill; walking slows by this per unit of grade; grade from which downhill is taken with care; steepest: above this grade (48 degrees) the feet find no hold
    lookTurn: 0.15,
    lookMin: 0.2,
    dropOff: 0.5,
    climbRate: 3.2,
    stepRate: 16,
    stepLook: 0.09, // a deeper step down is a fall; the body is lifted over a step at most this fast (m/s), eased (1/s), from this long before it (s)
    leanAcc: 0.55,
    leanGrade: 0.4,
    leanMax: 0.42,
    leanRate: 14,
    bankGain: 0.6,
    bankMax: 0.45, // what the pose reads: lean into pushing, braking, the slope and turning, as a share of the true angle
    slideMin: 3.2,
    slideBleed: 3.4,
    slideTurn: 1.2,
    slideEnd: 1.2, // leaf litter: friction about 0.35
    duckMin: 0.6,
    duckLook: 0.35,
    duckLookV: 0.15,
    standLook: 0.6,
    standLookV: 0.15,
    balanceWalk: 0.9,
    balanceRun: 1.9,
    balanceAcc: 5,
    balancePull: 8,
    balanceOffT: 0.25,
    balanceOffV: 1.4,
    balanceOffUp: 0.6,
    balanceFor: 2,
    balanceLow: 0.3, // logs lower than balanceLow are just stepped on
    bankIn: 1.15,
    bankOut: 0.95,
    bankMax: 2,
    scramble: 0.8,
    bankGrip: 0.55,
    bankTop: 6, // banks: from 49 degrees he cannot stand (until it is under 43.5); up to 63 he gets up on hands and knees, m/s; sliding down: friction, top speed
    vaultFrom: 2.2,
    vaultLook: 0.36,
    vaultLookV: 0.2,
    pushT: 0.1,
    flowRun: 0,
    flowRunMax: 0,
    meetV: 2.2,
    meetBrake: 18, // running straight at a trunk or a wall: he sees it, and comes to it no faster than this (m/s), braking this hard (m/s); the arms take the rest
  },
  stride: {
    cycle: [
      [0, 1.1],
      [1.4, 1.54],
      [2.1, 1.84],
      [2.5, 1.88],
      [3, 2.18],
      [4.8, 3.3],
      [7.1, 3.9],
    ],
    crawl: 0.9,
    narrow: [
      [0, 0.7],
      [0.9, 0.95],
      [1.9, 1.6],
      [3.2, 2.2],
    ],
  }, // metres per gait cycle: the cadences of tests/reference/gait; narrow: on a log or a line
  steps: { phase: 0, dustFrom: 3 },
  jump: {
    dipStand: 0.12,
    dipRun: 0.05,
    dipDepth: 0.34,
    dipAcc: 0.3, // s of bending before the feet leave (on the spot, at speed), how deep (as `squat`), share of the push left meanwhile
    runAt: 4.5,
    keep: 0.94,
    tap: 0.66,
    tapWin: 0.1, // from this speed the full running jump; share of speed kept; a tap leaves with this share of the upward speed, let go within tapWin s of leaving
    standOut: 2.6,
    predictFrom: 1.2,
    bothFrom: 1.6, // m/s ahead when jumping off the spot with the stick pushed; slower than bothFrom he jumps off both feet
    aim: { cone: 0.3, both: 3.6, less: 0.72, more: 1.07, before: 0.34 }, // at a small top within this angle: the m/s off both feet at most, the share of a run he takes out or puts in; his hips land this far before the middle and come over it
  },
  air: {
    nudge: 0.35,
    yaw: 1.5,
    stop: 0,
    tuck: 0.3,
    magnet: 0,
    magnetR: 1.2,
    magnetMinT: 0.08,
    ledge: false,
    ledgeVy: 1,
    ledgeSp: 1,
    reach: 2.2,
    bankEase: 5,
    kicks: 1,
  }, // nudge: m/s² of steering (3 % of a sprint over a whole jump); tuck: the feet come up this far over an edge
  land: {
    easy: 0.35,
    keepPer: 0.17,
    keepMin: 0.55, // up to this drop nothing is lost, then this share of speed per metre
    depth: 0.08,
    perDrop: 0.2,
    depthMax: 0.46,
    down: 0.22,
    absorbT: 0.2,
    absorbPer: 0.22,
    soft: 0.8, // knee bend, and how long it takes to come up again, by drop; how much push is missing at the deepest
    rollNeed: 2.5,
    rollT: 0.82,
    rollKeep: 0.82,
    rollMinV: 2,
    rollMax: 5,
    netFrom: 2,
    netBounce: 0.45, // above rollMax a roll no longer saves the landing
    stunT: 0.9,
    stunPer: 0.2,
    stunMax: 1.7,
    stunKeep: 0.72,
    stunBrake: 5.5,
    lateRoll: 0.2, // a hard landing: s, s per metre more, at most; share of the speed kept, and how he stumbles it off (m/s²); a roll still saves it this long after
    stickV: 4.8,
    stickIn: 0.32,
    stickT: 0.62,
    stickDepth: 0.22,
    stickHold: 0.22,
    precisionAir: 0.25,
    dustFrom: 2.2,
  },
  acts: {
    // Ways over a thing, the first that fits is taken (js/move/traverse.js, chooseVault). Each condition is [from, to]: up (top over the feet, m), sp (m/s),
    // deep (m across, the way he goes), ang (degrees off square to a log). look: he leaves the ground a + b * speed before it; over: his hips over its top as he
    // crosses it (m); keep: share of the speed (plan A2, R6: never more than he came with); hand: where the hands go, as a share of the way (0 = none); foot: 'outer' = the foot
    // away from a thing met at an angle, 'near' = the one on the side where the thing is; land: on the foot that jumped ('same') or on the 'other'
    vaults: {
      lazy: {
        up: [0.62, 1.12],
        sp: [3.2, 99],
        ang: [24, 62],
        deep: [0, 1.5],
        look: [0.2, 0.13],
        over: 0.3,
        keep: 0.92,
        hand: 0.5,
        foot: 'outer',
        land: 'other',
      },
      dash: {
        up: [0.66, 1.05],
        sp: [3.4, 99],
        ang: [0, 90],
        deep: [1.1, 2.3],
        look: [0.25, 0.15],
        over: 0.2,
        keep: 0.93,
        hand: 0.5,
        foot: 'any',
        land: 'other',
      },
      hurdle: {
        up: [0.45, 0.66],
        sp: [3.4, 99],
        ang: [0, 90],
        deep: [0, 1.1],
        look: [0.3, 0.15],
        over: 0.55,
        keep: 1,
        hand: 0,
        foot: 'any',
        land: 'other',
      },
      speed: {
        up: [0.45, 0.98],
        sp: [3.4, 99],
        ang: [0, 64],
        deep: [0, 1.1],
        look: [0.3, 0.16],
        over: 0.34,
        keep: 0.95,
        hand: 0.54,
        foot: 'near',
        land: 'other',
      },
      kong: {
        up: [0.9, 1.3],
        sp: [3.4, 99],
        ang: [0, 64],
        deep: [0, 2.3],
        look: [0.35, 0.19],
        over: 0.48,
        keep: 0.9,
        hand: 0.6,
        foot: 'any',
        land: 'other',
      },
      step: {
        up: [0.45, 1.3],
        sp: [0, 3.6],
        ang: [0, 64],
        deep: [0, 1.7],
        look: [0.25, 0.14],
        over: 0.42,
        keep: 0.7,
        hand: 0.45,
        foot: 'near',
        land: 'same',
      },
    },
    // The moves one asks for (2026-12-17; js/move/traverse.js), as the vaults above. [E]: estimates from how they are taught, none measured.
    //   divekong: Jump at a sprint faster than sp, farther than `far` m before a kong would leave the ground; looked for up to 0.6 + reach * speed m
    //   reverse, palm, wallspin: Grab running at something low (family 'spin': they score together); underbar: Grab at a low bar, arc: his feet's way up
    //   wallflip: Jump facing a wall in the air: out m/s away from it, up m/s, the push in pushT s, the flip in dur s
    styles: {
      divekong: {
        up: [0.85, 1.3],
        sp: 4.6,
        far: 0.3,
        reach: 0.36,
        over: 0.62,
        keep: 0.92,
        hand: 0.66,
        foot: 'any',
        land: 'other',
        look: [0.35, 0.19],
      },
      reverse: { over: 0.5, keep: 0.82, hand: 0.42, foot: 'near', land: 'other', family: 'spin' },
      palm: { over: 0.36, keep: 0.85, hand: 0.45, foot: 'near', land: 'other', family: 'spin' },
      wallspin: { over: 0.42, keep: 0.8, hand: 0.5, foot: 'any', land: 'other', family: 'spin' },
      underbar: { keep: 0.86, arc: 0.34 },
      wallflip: { out: 3, up: 5.4, pushT: 0.12, dur: 0.78 },
      // wallrun: along a wall at least minLong m long, faster than minSp, coming at it no steeper than slant (share of the speed into it):
      // T s on it, keep of the speed along, up m/s to begin, grav the share of gravity, a foot every stepT s, gap m from the face;
      // off it: out m/s from the wall, offUp m/s
      wallrun: {
        minLong: 3,
        minSp: 3.8,
        slant: 0.28,
        T: 0.55,
        keep: 0.95,
        up: 2.6,
        grav: 0.45,
        stepT: 0.17,
        gap: 0.55,
        out: 2.4,
        offUp: 3.2,
      },
    },
    vaultMinT: 0.34,
    vaultDrop: 0.5,
    vaultKeepAll: 0, // vaultDrop: ground behind it this much lower: he goes over and falls from there (three times as much only when Jump was pressed: he does not run off a deck by himself); vaultKeepAll: 1 = nothing is lost (arcade)
    runUpMax: 0.95,
    stepOnT: 0.26,
    stepOnPer: 0.3,
    stepOnKeep: 0.68, // up onto something low with a foot or a hand: s + s per metre
    pressT: 0.65,
    pressPer: 0.6,
    pressKeep: 0.6,
    climbUp: 1.3,
    climbUpT: 1.5,
    climbUpPer: 0.87,
    climbUpMax: 2.5,
    outV: 1.2,
    wallFrom: 2.4,
    wallT: 0.84,
    wallKeep: 0.36,
    wallMax: 2.95,
    wallLook: 0.82,
    wallLookV: 0.08,
    muscle: 0.62, // hip to chest high: one press; from climbUp m: hang, pull, press: 1.5 s there, 2.5 s at 2.45 m. From a run (faster than wallFrom) a foot goes on the wall first: wallT of that time, up to wallMax m, off the ground wallLook + wallLookV * speed before it; muscle: Jump again on the way: the rest in this share
    slabOn: 0.3,
    slabT: 0.36,
    slabPer: 0.62,
    slabKeep: 0.42, // up a round rock on hands and toes: s until he is on it from standing, then s + s per metre of rock; share of the speed he comes with that he has on top
    underAt: 2.34,
    hang: 2.08,
    underT: 0.2,
    underPer: 0.3,
    hungT: 0.78,
    kipT: 0.6, // under boards: from this near he reaches up to them; how far his feet are below the top while he hangs; s, and s per metre, hand over hand to the edge; hungT, kipT: the climb-up of one who hangs there, and of one who comes swinging along under the boards, in this share of the time
    shimmy: 0.55,
    kickOut: 2.3,
    kickOutV: 0.25,
    kickUp: 2.4,
    kickKeep: 0.85,
    kickT: 0.11,
    ticLook: 0.9,
    ticLookV: 0.2,
    spin: 10,
    trunkOut: 2.2,
    trunkUp: 2.2,
    trunkHop: 0.42, // trunkHop: he springs onto a trunk: his feet come onto the bark this high
  },
};

// a copy of `base` with some numbers changed, group by group
export function derive(base, name, changes) {
  const out = { name };
  for (const k of new Set([...Object.keys(base), ...Object.keys(changes)]))
    if (k !== 'name')
      out[k] =
        changes[k] === undefined
          ? base[k]
          : changes[k] && base[k] && typeof changes[k] === 'object'
            ? { ...base[k], ...changes[k] }
            : changes[k];
  return out;
}

// ---------------------------------------------------------------- arcade
export const ARCADE = derive(HUMAN, 'arcade', {
  move: {
    walk: 2.2,
    run: 6,
    jumpV: 4,
    jumpRunV: 4.4,
    climb: 2.2,
    climbFast: 3,
    crawl: 1.6,
    mantleMax: 2.6,
    airMantleMax: 2.2,
    rollMin: 1.5,
    rollWin: 0.45,
    coyote: 0.16,
    jumpBuf: 0.21,
    maxSp: 9,
  }, // jumps 0.8 and 1 m up
  pace: {
    walk: 2.2,
    jog: 4,
    run: 6,
    sprint: 8.4,
    runCurve: [
      [0, 0],
      [0.6, 4],
      [0.9, 6],
      [1, 8.4],
    ],
    tilt: [
      [0, 0],
      [0.35, 2.2],
      [0.5, 2.2],
      [0.7, 4],
      [0.9, 6],
      [1, 8.4],
    ],
  },
  ground: {
    meetV: 2.4,
    meetBrake: 26,
    acc: 16,
    top: 9,
    brake: 14,
    ease: 6,
    lateral: 15,
    plantBrake: 17,
    plantHold: 0.03,
    faceMin: 0.7,
    turn: 18,
    turnMax: 14,
    up: 0.6,
    steepWalk: 0.8,
    scramble: 1.6,
    slideBleed: 2,
    slideTurn: 2.2,
    balanceWalk: 1.5,
    balanceRun: 3.2,
    balanceAcc: 12,
    leanAcc: 0.3,
    bankGain: 0.35,
    flowRun: 0.15,
    flowRunMax: 6,
  },
  jump: { dipStand: 0, dipRun: 0, keep: 1, standOut: 4, tapWin: 0.14 }, // no dip: the feet leave in the tick of the press
  air: { nudge: 9, yaw: 8, stop: 1.8, magnet: 8, magnetR: 2.2, ledge: true, kicks: 2 },
  land: {
    keepPer: 0.06,
    keepMin: 0.8,
    absorbT: 0.12,
    absorbPer: 0.08,
    soft: 0.4,
    rollNeed: 3.2,
    rollT: 0.48,
    rollKeep: 1,
    rollMax: 99,
    netBounce: 0.55,
    stunT: 0.45,
    stunPer: 0.05,
    stunMax: 0.7,
  },
  acts: {
    vaultKeepAll: 1,
    vaultMinT: 0.28,
    stepOnT: 0.2,
    stepOnPer: 0.2,
    stepOnKeep: 0.85,
    pressT: 0.46,
    pressPer: 0.22,
    pressKeep: 0.8,
    climbUpT: 0.62,
    climbUpPer: 0.2,
    climbUpMax: 0.9,
    outV: 2.4,
    wallKeep: 0.5,
    wallMax: 3.6,
    slabOn: 0.16,
    slabT: 0.22,
    slabPer: 0.3,
    slabKeep: 0.6,
    underT: 0.2,
    underPer: 0.2,
    hungT: 1.25,
    kipT: 1.25,
    shimmy: 1.45,
    kickOut: 2.8,
    kickOutV: 0.4,
    kickUp: 4,
    kickKeep: 0.95,
    kickT: 0.07,
    spin: 16,
    trunkOut: 3,
    trunkUp: 3.8,
    trunkHop: 0.5,
  },
});

// ---------------------------------------------------------------- dials
// What each slider is at the start (= human), and what it does to the numbers. js/move/profile.js shows them.
export const DIALS0 = { speed: 1, grip: 1, jump: 1, steer: 0, magnet: 0, ledge: false, timing: 1, roll: 2.5 };
export function dialled(d = {}) {
  const v = { ...DIALS0, ...d },
    H = HUMAN,
    k = (c) => c.map(([x, y]) => [x, y * v.speed]),
    root = Math.sqrt(v.jump); // jump: × the height
  return derive(H, 'dials', {
    move: {
      walk: H.move.walk * v.speed,
      run: H.move.run * v.speed,
      maxSp: H.move.maxSp * v.speed,
      jumpV: H.move.jumpV * root,
      jumpRunV: H.move.jumpRunV * root,
      coyote: H.move.coyote * v.timing,
      jumpBuf: H.move.jumpBuf * v.timing,
      rollWin: H.move.rollWin * v.timing,
    },
    pace: {
      walk: H.pace.walk * v.speed,
      jog: H.pace.jog * v.speed,
      run: H.pace.run * v.speed,
      sprint: H.pace.sprint * v.speed,
      runCurve: k(H.pace.runCurve),
      tilt: k(H.pace.tilt),
    },
    ground: {
      top: H.ground.top * v.speed,
      acc: H.ground.acc * v.grip,
      brake: H.ground.brake * v.grip,
      plantBrake: H.ground.plantBrake * v.grip,
      lateral: H.ground.lateral * v.grip,
    },
    air: {
      nudge: H.air.nudge + 9 * v.steer,
      yaw: H.air.yaw + 6 * v.steer,
      stop: 1.2 * v.steer,
      magnet: 8 * v.magnet,
      ledge: v.ledge,
    },
    land: { rollNeed: v.roll, rollMax: Math.max(H.land.rollMax, v.roll + 1) },
    dials: v,
  });
}

export const PROFILES = { human: HUMAN, arcade: ARCADE, dials: dialled(), legacy: LEGACY };
export const DEFAULT_PROFILE = 'human'; // what ?play opens with when nobody says otherwise (classic is always legacy)
// A tape names its profile, and for the dials it also holds where they stood.
export const profileOf = (name, dials = null) => (name === 'dials' && dials ? dialled(dials) : PROFILES[name]);
