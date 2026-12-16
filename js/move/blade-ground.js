// How smooth the ground is under the wheels, and where the water is, from the maps of the site (js/world/site-bundle.js). Runs in node.
//   Object.assign(world, await groundFor(bundle))      → { firm(x, z) 0..1, wet(x, z) m into the water (negative: on land) }
// The LiDAR sees a path in two ways: as trodden or hard ground (class 6, and 7 a bridge), and, where leaves hide that, as a level band.
// The park road, the wide path along the creek, shows from end to end.
const clamp = (x) => Math.max(0, Math.min(1, x));
export async function groundFor(bundle) {
  const [G, S, W] = await Promise.all(
    ['ground', 'slope', 'water'].map(async (n) => {
      try {
        return await bundle.raster(n);
      } catch {
        return null;
      }
    }),
  );
  const k = bundle.info.frames?.park_terrain_shift || {},
    dx = k.dx || 0,
    dz = k.dz || 0; // the app's ground lies a little beside the maps
  return {
    firm: (x, z) => {
      x -= dx;
      z -= dz;
      const c = G ? G.at(x, z) : 1;
      if (c === 6 || c === 7) return 1;
      if (c === 5) return 0;
      const flat = S ? clamp((7 - S.value(x, z)) / 3.5) : 0.6;
      return c === 3 ? flat * 0.4 : flat;
    },
    wet: (x, z) => (W ? W.value(x - dx, z - dz) : -9),
  };
}
