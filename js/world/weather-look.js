// What the weather does to the default look, as plain numbers: no three.js, no page, so tests/weather.test.mjs runs it in node.
//   lookOf(state, out)   state = AllWeatherJS's weather state (vendor/allweatherjs/weather.js: clouds, rain, snow, fog, storm,
//                        speed, charge), out = the numbers js/world/weather-run.js lays over the look every frame (below).
// "Fair" is the look as it was before there was weather: every number then leaves the picture exactly as it is.
export const WEATHERS = {
  fair: 'Fair (as it was)',
  clear: 'Clear',
  cloudy: 'Cloudy',
  fog: 'Fog',
  drizzle: 'Drizzle',
  rain: 'Rain',
  storm: 'Storm',
  snow: 'Snow',
};
export const FAIR = { clouds: 0.42, speed: 4.6 }; // AllWeatherJS's fair weather: the clouds and wind of the look as it was

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)),
  smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };

export function lookOf(s, o = {}) {
  const rain = clamp(s.rain ?? 0),
    snow = clamp(s.snow ?? 0),
    fog = clamp(s.fog ?? 0),
    storm = clamp(s.storm ?? 0),
    clouds = clamp(s.clouds ?? FAIR.clouds),
    overcast = smooth(0.52, 0.98, clouds); // AllWeatherJS's own measure (weather/solar.js)
  o.overcast = overcast;
  // the sky: -1 no clouds at all, 0 those of the look, 1 a grey lid; darker the more it rains
  o.cover = clamp((clouds - FAIR.clouds) / 0.5, -1, 1);
  o.dark = clamp(0.35 * overcast + 0.45 * rain + 0.35 * storm - 0.2 * snow);
  o.flash = clamp(s.charge ?? 0);
  // the sun, as AllWeatherJS dims it (weather/solar.js sunlight without the time of day): 1 at fair weather
  o.sun = (1 - 0.82 * overcast) * (1 - 0.88 * rain) * (1 - 0.77 * snow) * (1 - 0.92 * fog);
  // the light of the sky: a little less under a grey lid and in rain, more over snow; a flash lights everything
  o.sky = (1 - 0.22 * overcast) * (1 - 0.3 * rain - 0.15 * storm + 0.2 * snow) + 2.5 * o.flash;
  // the eye opens a little under a dark sky, as a camera would
  o.exposure = 1 + 0.35 * overcast + 0.25 * fog + 0.2 * rain;
  // haze: thicker everywhere in rain and snow (x m⁻¹ on top of the look's), and a fog that lies on the ground and fills the valley
  o.hazeAll = 0.0025 * rain + 0.003 * snow + 0.0012 * overcast;
  o.fogLow = 0.045 * fog * fog + 0.0015 * rain;
  o.fogFall = fog; // 0: the look's own thinning upward; 1: hardly any, the fog stands high
  o.clearFrom = 1 - 0.85 * fog; // share of the clear metres in front of the eye that stay
  // its colour: from the look's blue to a grey as light as the sky under the clouds, and no glow towards the sun
  o.grey = clamp(Math.max(overcast, fog, 0.8 * rain, 0.8 * snow));
  o.greyLevel = (0.72 - 0.3 * o.dark + 0.12 * snow) * (1 + 0.6 * o.flash);
  o.wind = clamp((s.speed ?? FAIR.speed) / FAIR.speed, 0.4, 3.2); // times the wind in the leaves
  return o;
}

// The numbers of fair weather: what lookOf gives for it is the look unchanged (the test holds it to that)
export const UNCHANGED = {
  cover: 0,
  dark: 0,
  flash: 0,
  sun: 1,
  sky: 1,
  exposure: 1,
  hazeAll: 0,
  fogLow: 0,
  grey: 0,
  wind: 1,
};
