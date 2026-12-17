// Animals living round you, on their own: Off, Some or Lots. One row "Wildlife" in the pause sheet of Play (under Picture and sound)
// and in the settings of the design screen, kept on this device; ?wildlife=off|some|lots in the address opens with it. Importing this
// file is all it takes (js/new.js). It only registers the row: the animals themselves (js/world/wildlife-run.js, which loads animaJS's
// wildlife and its models) are fetched the first time something other than Off is chosen, so Off costs nothing at all.
// Pictures and self-tests (?shot, ?selftest, ?render) open with Off unless the address asks, so they stay as they were.
import { Q, registerFlag } from '../ui/flags.js';

export const AMOUNTS = { off: 'Off', some: 'Some', lots: 'Lots' };
let run = null; // the module, once it is loaded
const want = (amount) => {
  if (amount === 'off' && !run) return; // nothing to undo, nothing to fetch
  import('./wildlife-run.js')
    .then((m) => {
      run = m;
      m.setWildlife(amount);
    })
    .catch((e) => console.warn('the wildlife could not be loaded: ' + e.message));
};

export const WILDLIFE = registerFlag({
  name: 'wildlife',
  type: 'choice',
  options: AMOUNTS,
  def: Q.has('shot') || Q.has('selftest') || Q.has('render') ? 'off' : 'some',
  label: 'Wildlife',
  help: 'Birds, deer, butterflies, fish … living round you. Off if the game runs slowly',
  where: ['move', 'settings'],
  onChange: (v) => want(v),
});
if (typeof window !== 'undefined' && WILDLIFE.value !== 'off') want(WILDLIFE.value);
