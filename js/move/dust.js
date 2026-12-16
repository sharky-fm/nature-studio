// The dust each event of js/move/events.js raises: [where (Vector3), how many, how (DustPool.burst)] or nothing.
import { clamp } from './common.js';

const EARTH = 0xf4dfba,
  NET = 0x9fe0d0;
export function dustFor(e, T) {
  switch (e.type) {
    case 'footstep':
      return e.state === 'ground' && e.speed > T.steps.dustFrom
        ? [e.pos, 2, { speed: 0.9, up: 0.55, life: 0.32, s0: 0.3, s1: 1.0 }]
        : undefined;
    case 'slide':
      return e.on === 'go' ? [e.pos, 1, { speed: 0.7, up: 0.45, life: 0.32, s0: 0.35, s1: 1.1 }] : undefined;
    case 'web':
      return undefined;
    case 'hold':
      return e.speed > 3.5 && e.limb.endsWith('Foot')
        ? [e.at, 1, { speed: 0.6, up: 0.2, life: 0.3, s0: 0.2, s1: 0.8 }]
        : undefined;
    case 'jump':
      return [e.pos, 4, { speed: 1.4, up: 0.7, life: 0.35 }];
    case 'vault':
      return [e.hand, 4, { color: EARTH, speed: 1.3, up: 0.9, life: 0.35 }];
    case 'kick':
      return e.from === 'climb'
        ? [e.pos, 5, { speed: 1.8, up: 1.2 }]
        : [e.pos, 5, { color: EARTH, speed: 2.0, up: 1.1, life: 0.38 }];
    case 'roll':
      return [e.pos, 8, { color: EARTH, speed: 2.2, up: 1.1, life: 0.5 }];
    case 'land':
      if (e.how === 'net') return [e.pos, 5, { color: NET, speed: 1.5, up: 1.4 }];
      return e.vy > T.land.dustFrom
        ? [
            e.pos,
            clamp(Math.round(e.vy * 1.4), 4, 10),
            { speed: 1.4 + e.vy * 0.16, up: 0.75 + e.vy * 0.08, life: 0.44 },
          ]
        : undefined;
  }
}
