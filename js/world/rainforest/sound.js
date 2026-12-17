// What one hears in the rain forest, over the steps, the wind and the water that js/audio.js plays everywhere: the choir of cicadas, frogs and
// hidden birds (assets/sound/jungle.ogg), louder up in the crowns, and now and then, from far away, the song of other gibbons. Both are made by
// tools/assets/jungle.py.   jungle(site) → { play(I, camera, facing, quiet): every frame, stop() }
const rnd = (a, b) => a + (b - a) * Math.random(),
  clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const kept = new Map();
const load = (I, name) => {
  const k = name;
  if (!kept.has(k))
    kept.set(
      k,
      fetch(`./assets/sound/${name}.ogg`)
        .then((r) => r.arrayBuffer())
        .then((b) => I.ac.decodeAudioData(b))
        .catch((e) => {
          console.warn(`sound ${name}: ${e.message}`);
          return null;
        }),
    );
  return kept.get(k);
};
export function jungle(site) {
  let on = null,
    gone = false,
    next = 0;
  const play = (I, camera, facing, quiet) => {
    if (gone) return;
    if (on?.I !== I) {
      stop(false);
      const g = I.gain(0),
        me = (on = { I, g, loop: null, song: null });
      g.connect(I.dry);
      next = I.ac.currentTime + rnd(14, 30);
      load(I, 'jungle').then((b) => {
        if (!b || on !== me || gone) return;
        me.loop = I.ac.createBufferSource();
        me.loop.buffer = b;
        me.loop.loop = true;
        me.loop.connect(g);
        me.loop.start(0, Math.random() * b.duration);
      });
      load(I, 'gibbon-song').then((b) => (me.song = b));
    }
    const t = I.ac.currentTime,
      up = camera.position.y - site.groundAtWorld(camera.position.x, camera.position.z);
    on.g.gain.setTargetAtTime(quiet ? 0 : 0.34 + 0.3 * clamp(up / 28, 0, 1), t, 0.8);
    if (!quiet && on.song && t > next) {
      next = t + rnd(55, 120);
      const a = rnd(0, Math.PI * 2),
        s = I.ac.createBufferSource(),
        g = I.gain(rnd(0.5, 0.9)),
        p = I.ac.createStereoPanner();
      s.buffer = on.song;
      s.playbackRate.value = rnd(0.94, 1.05);
      p.pan.value = clamp(Math.sin(a) * facing.z - Math.cos(a) * facing.x, -1, 1) * 0.7;
      s.connect(g).connect(p).connect(I.dry);
      s.start();
    }
  };
  const stop = (end = true) => {
    if (end) gone = true;
    if (!on) return;
    try {
      on.loop?.stop();
    } catch {
      /* was never started */
    }
    on.g.disconnect();
    on = null;
  };
  return { play, stop };
}
