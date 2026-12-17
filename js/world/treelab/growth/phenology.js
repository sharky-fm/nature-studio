// A specimen year starts at the spring display. Dates are normalized art
// direction, independent of geographic calendar dates or specimen age.
const seasons = ['spring', 'summer', 'autumn', 'winter'];
const clamp = x => Math.max(0, Math.min(1, x));
const wrap = y => y >= 0 && y < 1 ? y : y - Math.floor(y);
function ease(x, a, b) {
  const u = clamp((x - a) / (b - a));
  return u * u * (3 - 2 * u);
}

// Integrate the per-leaf smoothstep over the two independent timing offsets.
// The garden can follow the same opening and fall without walking the mesh.
// These are the first and second integrals of smoothstep(0, 1, t).
function integral(t) {
  return t <= 0 ? 0 : t >= 1 ? t - 0.5 : t ** 3 * (1 - 0.5 * t);
}
function integral2(t) {
  return t <= 0 ? 0 : t >= 1 ? 0.5 * t * (t - 1) + 0.15 : t ** 4 * (0.25 - 0.1 * t);
}
function wave(first, last, duration, phase = 0.68) {
  const delay = (last - first - duration) / duration;
  const a = phase * delay, b = (1 - phase) * delay;
  const sum = (f, t) => f(t) - f(t - a) - f(t - b) + f(t - a - b);
  const peak = sum(integral, 0.5 * (1 + delay));
  return {
    fraction: y => y <= first ? 0 : y >= last ? 1 : clamp(sum(integral2, (y - first) / duration) / (a * b)),
    rate: y => y <= first || y >= last ? 0 : clamp(sum(integral, (y - first) / duration) / peak),
  };
}
const buds = wave(0.82, 0.99, 0.06);
const cherryLeaves = wave(0.03, 0.183, 0.053);
const petalDrop = wave(0.014, 0.13, 0.014);
const colour = wave(0.302, 0.5, 0.08, 0.26);
const leafDrop = wave(0.543, 0.736, 0.019);

// Kinds are deciduous foliage, cherry foliage, cherry flowers and evergreen
// foliage. The result is [expansion, detachment, autumn colour, summer colour].
// Detached blades contract over 0.019 year and petals over 0.014 year. The
// scene animates the corresponding long falls separately. Dormant geometry
// has zero expansion. Phase is per leaf, region varies over the crown.
export function phenology(year, phase = 0.5, region = 0.5, kind = 0) {
  const y = wrap(year);
  const flower = kind === 2, cherryLeaf = kind === 1;
  if (kind === 3) return [1, 0, ease(y, 0.25, 0.5), ease(y, 0, 0.25)];
  if (y >= 0.736 && y < 0.82) return [0, 0, 0, 0];
  if (y >= 0.25 && y <= 0.302) return flower ? [0, 0, 0, 0] : [1, 0, 0, 1];
  const shade = 1 - clamp(region);
  const delay = 0.68 * clamp(phase) + 0.32 * shade;
  if (y >= 0.82) {
    if (cherryLeaf) return [0, 0, 0, 0];
    const start = 0.82 + 0.11 * delay;
    return [ease(y, start, start + 0.06), 0, 0, 0];
  }
  if (flower) {
    if (y >= 0.13) return [0, 0, 0, 0];
    const start = 0.014 + 0.102 * delay;
    return [1, ease(y, start, start + 0.014), 0, 0];
  }
  if (y < 0.25) {
    const start = 0.03 + 0.1 * delay;
    const open = cherryLeaf ? ease(y, start, start + 0.053) : 1;
    return [open, 0, 0, ease(y, 0.025 + 0.06 * delay, 0.24)];
  }
  if (y < 0.5) {
    const start = 0.302 + 0.118 * (0.26 * clamp(phase) + 0.74 * shade);
    return [1, 0, ease(y, start, start + 0.08), 1];
  }
  const start = 0.543 + 0.174 * delay;
  return [1, ease(y, start, start + 0.019), 1, 1];
}

// This is the vertex-shader equivalent of phenology(), including the exact
// seasonal keyframes. The uniform year takes the same branch across a draw.
export const phenologyShader = /* glsl */ `
vec4 tlPhenology(float year, float phase, float region, float kind) {
  float y = fract(year);
  if (kind > 2.5) return vec4(1., 0., smoothstep(.25, .5, y), smoothstep(0., .25, y));
  if (y >= .736 && y < .82) return vec4(0.);
  bool flower = kind > 1.5;
  if (y >= .25 && y <= .302) return flower ? vec4(0.) : vec4(1., 0., 0., 1.);
  float shade = 1. - clamp(region, 0., 1.);
  float seedPhase = clamp(phase, 0., 1.);
  float delay = .68 * seedPhase + .32 * shade;
  if (y >= .82) {
    if (kind > .5 && !flower) return vec4(0.);
    float start = .82 + .11 * delay;
    return vec4(smoothstep(start, start + .06, y), 0., 0., 0.);
  }
  if (flower) {
    if (y >= .13) return vec4(0.);
    float start = .014 + .102 * delay;
    return vec4(1., smoothstep(start, start + .014, y), 0., 0.);
  }
  if (y < .25) {
    float start = .03 + .10 * delay;
    float opening = kind > .5 ? smoothstep(start, start + .053, y) : 1.;
    return vec4(opening, 0., 0., smoothstep(.025 + .06 * delay, .24, y));
  }
  if (y < .5) {
    float start = .302 + .118 * (.26 * seedPhase + .74 * shade);
    return vec4(1., 0., smoothstep(start, start + .08, y), 1.);
  }
  float releaseAt = .543 + .174 * delay;
  return vec4(1., smoothstep(releaseAt, releaseAt + .019, y), 1., 1.);
}
`;

// The four light weights sum to one. Autumn colour and winter snow follow
// their own clocks. Accumulated fall fractions stay at one through dormancy
// and reset before the next flush at 0.82, when both fall rates are zero.
export function seasonFrame(species, year) {
  const id = typeof species === 'string' ? species : species.id;
  const y = wrap(year), quarter = Math.floor(y * 4);
  const u = ease(y * 4, quarter, quarter + 1);
  const spring = quarter === 0 ? 1 - u : quarter === 3 ? u : 0;
  const summer = quarter === 0 ? u : quarter === 1 ? 1 - u : 0;
  const autumnLight = quarter === 1 ? u : quarter === 2 ? 1 - u : 0;
  const winter = quarter === 2 ? u : quarter === 3 ? 1 - u : 0;
  const cherry = id === 'sakura';
  const evergreen = id === 'pine' || id === 'sequoia' || id === 'banyan' || id === 'dragon';
  const snowy = id !== 'banyan' && id !== 'baobab' && id !== 'dragon';
  const abscission = !evergreen && y < 0.82 ? leafDrop.fraction(y) : 0;
  const petalShed = cherry && y < 0.82 ? petalDrop.fraction(y) : 0;
  const canopy = y >= 0.82 ? buds.fraction(y) : 1;
  const leaves = cherry ? (y < 0.82 ? cherryLeaves.fraction(y) : 0) : canopy;
  const leaf = evergreen ? 1 : leaves * (1 - abscission);
  const blossom = cherry ? canopy * (1 - petalShed) : 0;
  const autumn = colour.fraction(y) * (1 - ease(y, 0.676, 0.75));
  const fall = evergreen ? 0 : leafDrop.rate(y);
  const petalFall = cherry ? petalDrop.rate(y) : 0;
  const litter = evergreen ? 0 : ease(y, 0.39, 0.5) * (1 - ease(y, 0.656, 0.75));
  const snow = snowy ? ease(y, 0.676, 0.75) * (1 - ease(y, 0.84, 0.952)) : 0;
  return {
    year: year === 1 ? 1 : y, season: seasons[Math.round(y * 4) % 4],
    leaf, blossom, autumn, fall, petalFall, litter, snow, winter, spring, summer, autumnLight, abscission, petalShed,
  };
}
