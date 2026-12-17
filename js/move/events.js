// What happens to the body, told once, as it happens. The rules emit; dust, messages, sound and the animator listen.
//
//   rules.events.on('land', (e) => ...)     called at once, in the middle of the step;  on('*', fn) hears all; returns off()
//   rules.events.list                       everything of the last tick (the animator gets it at the end of the tick)
//
// Every event is { type, t (the rules' clock, s), pos (a Vector3 of its own: the feet), ... }:
//   footstep  foot 'l' | 'r', speed, surface                a foot comes down (by the gait phase of the rules)
//   jump      vy, speed, run (a running jump), short (a tap), both (off both feet)        the feet leave the ground
//   bump      speed (what was lost, m/s), yaw (the way he ran)          ran into a rock or a trunk (not in legacy)
//   plant     foot, speed, dir {x, z} (the new way), surface        a foot is planted to turn right back (not in legacy)
//   land      drop (m, as a fall on Earth), vy (m/s, down, positive), speed, surface, how 'feet' | 'roll' | 'hard' | 'net', airT
//   vault     hand (Vector3 on top of the thing), up (m), speed, T (s), obstacle (its kind); not in legacy: out (m/s after), how 'hurdle' | 'step' | 'speed' | 'kong' | 'dash' | 'lazy'
//   grab      what 'ledge' | 'trunk' | 'rope'; ledge: up, T, to, low (a step up), how 'on' | 'press' | 'climbup' | 'slab' (up a round rock on hands and toes) | 'under' (along the boards from a trunk to the edge) | 'hang' (he stays hanging from an edge or a limb) (not in legacy); trunk: angle
//   release   what 'trunk' | 'rope' | 'ledge' (a limb too), how 'kick' | 'drop' | 'floor' | 'ground' | 'letgo', speed
//   slide     on true | false;  while it lasts also { on: 'go', speed } at random moments (the spray)
//   crouch    on true | false (crawling)
//   roll      speed, T
//   kick      from 'trunk' | 'rock' | 'wall' | 'climb' | 'limb', dir {x, z}, flip (a wall flip)
//   gibbon    what 'catch' | 'release' | 'miss' | 'leap' | 'land' | 'call', hand 'l' | 'r', limb (its id or null), speed     (js/move/gibbon.js)
//   squirrel  what 'leap' | 'land' | 'slip' | 'acorn' | 'chatter' | 'step', limb, speed     (js/move/squirrel.js)
//   move      m (the family in MOVE_NAMES), style (which kind of it: js/move/combo.js STYLE_NAMES, or null), pts, chain   a move was scored
//   hold, tire, breath, zip   on rock: a hand or foot takes hold { limb, kind, hold, at }, his arms give out { on }, he breathes { hard }, a line pulls him to an edge { at } (js/move/climb-skin.js)
//   hint      key 'vault' | 'pullup' | 'rope' | 'nothing', gap   something the person may want to know
// surface: 'ground' | 'wood' | 'net' | 'rope' | 'log' | 'stump' | 'rock' | 'block' (a stone wall)
export class Events {
  constructor() {
    this.list = [];
    this.ears = new Map();
  }
  on(type, fn) {
    const s = this.ears.get(type) || this.ears.set(type, new Set()).get(type);
    s.add(fn);
    return () => s.delete(fn);
  }
  begin() {
    this.list = [];
  }
  emit(e) {
    this.list.push(e);
    for (const fn of this.ears.get(e.type) || []) fn(e);
    for (const fn of this.ears.get('*') || []) fn(e);
    return e;
  }
}

export function surfaceOf(surf) {
  if (!surf) return 'ground';
  if (surf.kind === 'floor' || surf.kind === 'ramp' || surf.kind === 'helix') return 'wood'; // stairs and slides too
  if (surf.kind === 'span') return surf.net ? 'net' : 'rope';
  return surf.c.kind === 'boulder' ? 'rock' : surf.c.kind;
}
