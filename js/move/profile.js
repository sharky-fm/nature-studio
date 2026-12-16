// Which body: the choice on the Move screen (or ?profile=human|arcade|dials|legacy), and the sliders of 'dials'.
// The numbers are in js/move/tuning.js; this file only knows what the person chose. The rows are drawn by whoever draws the
// Move screen: renderFlagRows(box, 'move') of js/ui/flags.js. Classic has no rows and always runs legacy.
import { CLASSIC, registerFlag } from '../ui/flags.js';
import { PROFILES, DEFAULT_PROFILE, DIALS0, dialled } from './tuning.js';

const heard = new Set(),
  tell = () => {
    for (const fn of heard) fn();
  };
export const onProfile = (fn) => {
  heard.add(fn);
  return () => heard.delete(fn);
}; // called after every change by the person

const row = (o) => registerFlag({ ...o, where: 'move', label: CLASSIC.value ? undefined : o.label, onChange: tell });
export const PROFILE = row({
  name: 'profile',
  type: 'choice',
  def: DEFAULT_PROFILE,
  label: 'How you move',
  options: {
    human: 'Athlete: what a fit person can do',
    arcade: 'Arcade: faster, higher, forgiving',
    dials: 'Dials: set it yourself',
    legacy: 'Before December 2026',
  },
  help: 'Athlete is the real thing. Dials starts as the athlete; the sliders below change it.',
});
const shown = () => PROFILE.value === 'dials'; // the sliders only matter then
const dial = (key, o) => [key, row({ name: 'dial-' + key, type: 'number', def: DIALS0[key], when: shown, ...o })];
export const DIALS = Object.fromEntries([
  dial('gravity', { def: 1, min: 0.1, max: 2, step: 0.05, label: 'Gravity (× the design’s)' }),
  dial('speed', { min: 0.5, max: 2, step: 0.05, label: 'Speed ×' }),
  dial('grip', { min: 0.5, max: 3, step: 0.05, label: 'Grip: start, stop and turn ×' }),
  dial('jump', { min: 0.5, max: 4, step: 0.05, label: 'Jump height ×' }),
  dial('steer', { min: 0, max: 1, step: 0.05, label: 'Help: steering in the air' }),
  dial('magnet', { min: 0, max: 1, step: 0.05, label: 'Help: drawn to landing spots' }),
  dial('ledge', { type: 'switch', def: false, label: 'Help: catch ledges by yourself' }),
  dial('timing', { min: 0, max: 3, step: 0.1, label: 'Help: late and early presses ×' }),
  dial('roll', { min: 1.5, max: 6, step: 0.1, label: 'A roll is needed from (m)' }),
]);

export const dialValues = () =>
  Object.fromEntries(
    Object.entries(DIALS)
      .filter(([k]) => k !== 'gravity')
      .map(([k, f]) => [k, f.value]),
  );
export const gravityDial = (T) => (T.dials ? DIALS.gravity.value : 1);
// the profile of the choice as it stands now
export const tuningNow = () =>
  CLASSIC.value ? PROFILES.legacy : PROFILE.value === 'dials' ? dialled(dialValues()) : PROFILES[PROFILE.value];
