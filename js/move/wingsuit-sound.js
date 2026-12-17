// The sound of the wingsuit, made here from noise (js/audio.js): the air past the head, a roar that rises in loudness and pitch with
// speed; the cloth's flutter at the trailing edges (the roar beaten at about 14 times a second, harder in a dive); and the rush of
// the ground or a wall going by when it is near (T.near, js/move/wingsuit.js). Silent out of the suit.
//   import('./wingsuit-sound.js')      starts itself: one hook a frame, nothing at all till the suit is spread once
import { ctx } from '../ctx.js';
import { onFrame, ORDER } from '../loop.js';
import { sound } from '../audio.js';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
let S = null;

function build(I) {
  const out = I.gain(0),
    wet = I.gain(0.05),
    roar = I.loop(I.brown),
    hiss = I.loop(I.hiss),
    low = I.filter('lowpass', 500, 0.6),
    band = I.filter('bandpass', 1800, 0.5),
    beat = I.gain(1),
    lfo = I.ac.createOscillator(),
    depth = I.gain(0),
    pass = I.filter('highpass', 1400, 0.5),
    nearG = I.gain(0);
  roar.connect(low).connect(beat);
  hiss.connect(band).connect(beat);
  beat.connect(out);
  lfo.frequency.value = 14;
  lfo.connect(depth).connect(beat.gain); // the flutter: the air beaten by the cloth
  lfo.start();
  I.loop(I.hiss).connect(pass).connect(nearG).connect(out); // the ground going by
  out.connect(I.dry);
  out.connect(wet).connect(I.wet);
  return { I, out, low, band, depth, lfo, nearG };
}

onFrame(
  'wingsuit-sound',
  () => {
    const I = sound.instrument,
      b = ctx.mover?.on && ctx.mode === 'move' ? ctx.mover.body : null,
      T = b?.state === 'skydive' && b.trick?.suit ? b.trick : null;
    if (!I || (!T && !S)) return;
    if (!S || S.I !== I) S = build(I);
    const t = I.ac.currentTime,
      v = T ? T.speed : 0,
      k = clamp((v - 8) / 55),
      near = T && T.near < 999 ? clamp(1 - T.near / Math.max(30, v * 2.5)) : 0;
    S.out.gain.setTargetAtTime(T && !ctx.mover.paused ? 0.55 * k ** 1.3 * (T.suit || 0) : 0, t, 0.15);
    S.low.frequency.setTargetAtTime(260 + 900 * k, t, 0.2);
    S.band.frequency.setTargetAtTime(900 + 2600 * k, t, 0.2);
    S.depth.gain.setTargetAtTime(0.12 + 0.25 * clamp(T?.stick || 0), t, 0.2);
    S.lfo.frequency.setTargetAtTime(11 + 7 * k, t, 0.3);
    S.nearG.gain.setTargetAtTime(0.6 * near * near, t, 0.08);
  },
  ORDER.hud,
);
