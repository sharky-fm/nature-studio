// Where rain and snow stop before the ground, as AllWeatherJS's precipitation asks (roofAt(x, z) → the height of a roof's upper
// side, or null for open sky; vendor/allweatherjs/precipitation-core.js hides every drop below it). Plain code, no page: node
// tests/weather.test.mjs runs it on the wind tunnel.
//   const R = makeRoofs(() => world, groundAt)   world: js/move/world.js (null: no roofs); groundAt(x, z): the terrain
//   R.roofAt(x, z), R.clear() (a new place), R.found (how many columns had a roof)
// A roof is what can be stood on above the ground there (world.support: decks, platforms, the floor and roof of the tunnel's
// room) and a lid one cannot stand on (the tunnel's hood), if it is more than ROOF_OVER metres over the terrain. One answer per
// half metre, kept until the world makes its solids again (a change of the design or the place): it is asked thousands of
// times a frame. One height per column: a drop under a high deck stops on the deck, as AllWeatherJS knows no stacked rooms.
export const ROOF_CELL = 0.5,
  ROOF_OVER = 0.6;

export function makeRoofs(worldOf, groundAt) {
  const roofs = new Map(),
    best = { y: 0, surf: null },
    near = {};
  let of = null;
  const R = {
    found: 0,
    clear() {
      roofs.clear();
    },
    roofAt(x, z) {
      const w = worldOf();
      if (!w) return null;
      const made = w.solids();
      if (made !== of) {
        roofs.clear();
        of = made;
      }
      const i = Math.floor(x / ROOF_CELL),
        j = Math.floor(z / ROOF_CELL),
        k = i * 131072 + j;
      let r = roofs.get(k);
      if (r !== undefined) return r;
      const cx = (i + 0.5) * ROOF_CELL,
        cz = (j + 0.5) * ROOF_CELL,
        g = groundAt(cx, cz);
      let top = -Infinity;
      try {
        top = w.support(cx, cz, Infinity, Infinity, best).y;
        for (const c of w.near(cx, cz))
          if (c.lid && c.topMax > g + 1 && c.near(cx, cz, near).d <= 0) top = Math.max(top, near.y1);
      } catch {
        top = -Infinity; // a solid that cannot answer here: open sky
      }
      r = top > g + ROOF_OVER ? top : null;
      if (r !== null) R.found++;
      if (roofs.size > 200000) roofs.clear();
      roofs.set(k, r);
      return r;
    },
  };
  return R;
}
