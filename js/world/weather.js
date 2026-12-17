// The weather you choose: fair (the look as it was), clear, cloudy, fog, drizzle, rain, storm or snow. One row "Weather" in the
// pause sheet of Play (under Picture and sound) and in the settings of the design screen; kept on this device; ?weather=rain in
// the address opens with it. Importing this file is all it takes (js/new.js). It only registers the row: the weather itself
// (AllWeatherJS in vendor/allweatherjs, js/world/weather-run.js) is fetched the first time something other than fair is chosen.
import { registerFlag } from '../ui/flags.js';
import { WEATHERS } from './weather-look.js';

let run = null; // the module, once it is loaded
const want = (name) => {
  if (name === 'fair' && !run) return; // nothing to undo, nothing to fetch
  import('./weather-run.js')
    .then((m) => {
      run = m;
      m.setWeather(name);
    })
    .catch((e) => console.warn('the weather could not be loaded: ' + e.message));
};

export const WEATHER = registerFlag({
  name: 'weather',
  type: 'choice',
  options: WEATHERS,
  def: 'fair',
  label: 'Weather',
  where: ['move', 'settings'],
  onChange: (v) => want(v),
});
// the weather of the address or of the last visit, as soon as the page is up (weather-run.js waits for the stage itself)
if (typeof window !== 'undefined' && WEATHER.value !== 'fair') want(WEATHER.value);
