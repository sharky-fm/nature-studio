import { Vector3 } from 'three';
import { TAU, mix, smooth, hash } from './core.js';
import { lattice, stem } from './seed-mesh.js';

const ease = (a, b, t) => smooth((t - a) / (b - a));

// The two embryonic leaves lie in nested scrolls inside the shell. Integrate
// the direction along each blade so the tips unroll without stretching the
// curve into a flat sheet. Their rounded edges have a small real thickness.
export function seedLeaf(group, material, inner) {
  const rows = 56, sides = 20;
  const leaf = lattice(group, material, inner ? 'Inner seed leaf' : 'Outer seed leaf', rows, sides, 2);
  const { points, data, mesh, finish } = leaf;
  const c = [], d = [];
  for (let j = 0; j < sides; j++) {
    c[j] = Math.cos(TAU * j / sides);
    d[j] = Math.sin(TAU * j / sides);
  }
  for (let i = 0; i < data.length / 4; i++) data[4 * i + 1] = c[i % sides];
  const center = new Vector3(), tip = new Vector3();
  function update(t, origin, azimuth, lifespan = 1, wilt = 0) {
    const born = .90 + .10 * ease(.124, .248, t);
    if (born * lifespan < .001) {
      mesh.visible = false;
      tip.copy(origin);
      return;
    }
    const open = ease(inner ? .498 : .455, inner ? .748 : .709, t);
    const uncurl = ease(inner ? .505 : .475, inner ? .753 : .729, t);
    const expand = ease(.481, inner ? .801 : .779, t);
    const length = mix(inner ? 6.45 : 9.53, inner ? 22.85 : 24.8, expand) * born * lifespan;
    const initial = inner ? .32 : -.15;
    const rest = inner ? -1.235 - .64 * wilt : 1.34 + .68 * wilt;
    const yaw = azimuth + (inner ? -.065 : .036) * open;
    const ax = Math.cos(yaw), az = Math.sin(yaw);
    const skew = (inner ? -.18 : .21) * (1 - open);
    center.copy(origin);
    center.y += .156 * (1 - ease(.10,.205,t)); center.z += skew;
    let out = 0;
    for (let i = 0; i <= rows; i++) {
      const s = i / rows;
      const a = Math.max(0, (i - .5) / rows);
      const rolled = initial + (inner ? 5.52 : 6.03) * a * (.72 + .28 * a);
      const relaxed = rest + (inner ? -1 : 1) * (.211 * a + .113 * Math.sin(5.7 * a));
      const bend = mix(rolled, relaxed, uncurl) + (inner ? -.7 : .36) * Math.sin(Math.PI * (open - uncurl));
      const dx = -Math.sin(bend), dy = Math.cos(bend);
      if (i) {
        const step = length / rows;
        center.x += ax * dx * step;
        center.y += dy * step;
        center.z += az * dx * step;
      }
      const twist = (inner ? .31 : -.32) * open * Math.sin(1.97 * s + .5);
      const cos = Math.cos(twist), sin = Math.sin(twist);
      const turn = 1 - s;
      const curve = Math.pow(Math.max(0, 1 - (2 * s - 1) ** 2), .41);
      const width = (.045 + curve * (.685 + .315 * ease(.0,.28,s))) *
        mix(inner ? 1.42 : 1.62, inner ? 2.93 : 3.04, expand) * born * lifespan;
      const depth = (.047 + .103 * curve + .045 * turn) * born * lifespan;
      for (let j = 0; j < sides; j++) {
        const across = c[j] * width;
        const rib = .057 * Math.exp(-40 * c[j] ** 2);
        const hollow = width * (.12 * c[j] ** 2 + .024 * Math.sin(3.8 * s));
        const thick = d[j] * (depth + rib * lifespan) + hollow;
        const side = across * cos - thick * sin, lift = thick * cos + across * sin;
        points[out++] = center.x - az * side + ax * dy * lift;
        points[out++] = center.y - dx * lift;
        points[out++] = center.z + ax * side + az * dy * lift;
      }
    }
    tip.copy(center);
    finish();
  }
  return { update, tip, mesh };
}

// First true leaves have a triangular outline with shallower divisions than
// the mature laceleaf. Serrations on either side point towards their vein.
const BORDER = [
  [0,1], [.12,.773], [.235,.646], [.346,.442], [.397,.362],
  [.569,.612], [.657,.746], [.797,.561], [.912,.402], [1.028,.258],
  [1.169,.367], [1.275,.44], [1.419,.318], [1.63,.196], [1.79,.067], [1.87,.022],
];

function margin(angle, seed) {
  const a = Math.abs(angle);
  let i = 1;
  while (i < BORDER.length - 1 && a > BORDER[i][0]) i++;
  const [x, start] = BORDER[i - 1], [y, end] = BORDER[i];
  const r = mix(start, end, (a - x) / (y - x));
  const p = a * 13.8 + .69 * Math.sin(a * 7.18 + seed) + .23 * Math.sin(a * 17.7 + seed);
  const tooth = p - Math.floor(p);
  const spike = tooth < .22 ? tooth / .22 : (1 - tooth) / .78;
  const depth = ease(.02,.17,a) * (1 - ease(1.32,1.81,a));
  return r * (1 + .024 * Math.sin(seed + angle * 7.2)) +
    depth * .070 * (spike - .51) * (.82 + .23 * Math.cos(51 * a + seed));
}

export function firstLeaf(group, material, back, seed) {
  const rows = 14, columns = 248;
  const side = back ? -1 : 1;
  const blade = lattice(group, material, back ? 'True leaf · far' : 'True leaf · near', rows, columns, 3, false);
  const petiole = stem(group, material, 'First leaf stalk', 14, 8, 4);
  const { points, data, mesh, finish } = blade;
  const phase = TAU * hash(seed ^ (back ? 91 : 43)) / 4294967296;
  const profile = [], ca = [], sa = [], fold = [], vein = [];
  for (let j = 0; j <= columns; j++) {
    const v = (2 * j / columns - 1) * 1.87;
    const a = Math.abs(v);
    const rib = Math.min(a, Math.abs(a - .657), Math.abs(a - 1.275));
    const q = margin(v, phase);
    ca[j] = Math.cos(v); sa[j] = Math.sin(v);
    profile[j] = q;
    fold[j] = .5 - .5 * Math.cos(rib * 9.71);
    vein[j] = Math.exp(-rib * rib * 576);
    for (let i = 0; i <= rows; i++) {
      const k = 4 * (i * (columns + 1) + j);
      data[k] = (i / rows) * q;
      data[k + 1] = v;
      data[k + 2] = i / rows;
    }
  }
  const center = new Vector3(), tip = new Vector3();
  function update(t, base, azimuth, lifespan = 1, wilt = 0) {
    const bud = ease(back ? .691 : .673, back ? .856 : .827, t);
    const expand = ease(back ? .744 : .723, back ? .999 : .97, t);
    if (bud * lifespan < .001) {
      mesh.visible = petiole.mesh.visible = false;
      tip.copy(base);
      return;
    }
    const opening = ease(back ? .761 : .738, back ? .986 : .959, t);
    const scale = lifespan * (.228 * bud + .772 * expand);
    const reach = (back ? 19.9 : 22.95) * scale;
    const stalk = (back ? 8.95 : 10.27) * bud * lifespan;
    const yaw = azimuth + .5 * Math.PI + (back ? -.064 : .036);
    const fx = Math.cos(yaw) * side, fz = Math.sin(yaw) * side;
    const pitch = mix(1.46, back ? .683 : .417, opening) - wilt * .56;
    const span = Math.cos(pitch) * stalk, lift = Math.sin(pitch) * stalk;
    petiole.update((q,p) => {
      const along = span * q, flex = q * (1 - q) * stalk;
      p.set(base.x + fx * along - fz * flex * .12,
        base.y + lift * q + .37 * flex, base.z + fz * along + fx * flex * .12);
      return (.226 + .148 * (1 - q) ** 3 + .096 * q ** 4) * bud * lifespan;
    });
    center.copy(petiole.knots.at(-1));
    const flare = .108 + .892 * ease(.16,.96,opening);
    const raise = mix(1.373, back ? .194 : -.164, opening) - .74 * wilt;
    const roll = -side * (.135 + .412 * opening);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    let index = 0;
    for (let i = 0; i <= rows; i++) {
      const u = .006 + .994 * i / rows;
      const slope = raise + opening * .21;
      const dc = Math.cos(slope), ds = Math.sin(slope);
      for (let j = 0; j <= columns; j++) {
        const r = u * profile[j], scaleR = reach * r;
        const pleat = .024 * (1 - flare) + .040;
        const across = scaleR * sa[j] * flare;
        const surface = flare * (.006 * vein[j] + (fold[j] - .38) * pleat) +
          sa[j] * sa[j] * (.095 + .164 * (1 - flare)) * flare +
          .0095 * Math.sin(phase + 13 * r) * r * flare;
        const depth = (surface - opening * .442 * r * ca[j] * ca[j]) * scaleR;
        const width = across * cr - depth * sr;
        const height = across * sr + depth * cr;
        const along = scaleR * ca[j] * dc - height * ds;
        const y = scaleR * ca[j] * ds + height * dc;
        points[index++] = center.x + fx * along + fz * width;
        points[index++] = center.y + y;
        points[index++] = center.z + fz * along - fx * width;
        if (i === rows && j === columns / 2) tip.set(points[index-3],points[index-2],points[index-1]);
      }
    }
    finish();
  }
  return { update, tip, mesh };
}
