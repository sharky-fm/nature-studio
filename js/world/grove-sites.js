// Where the gibbon's trees stand on each site, and what is in their way there. Plain data, runs in node (tests/grove.test.mjs).
// The seeds were chosen with tools/grove/pick.mjs: of several, the grove that is travelled best. `first`: which of plan.starts he begins
// at, one with ten holds in a row after the first jump, from which a gibbon who only holds Swing and the stick goes far (tools/grove/first.mjs).
export const GROVES = {
  'creek-valley': { x: 152, z: 176, radius: 22.5, seed: 1, first: 8 }, // on the gentle bank across the creek from the end of the intro course
  'hill-wood': { x: 160, z: 226, radius: 22.5, seed: 2, first: 4 }, // the thin wood beside the creek
  'left-out-a': { x: 197, z: -71, radius: 22.5, seed: 1, first: 7 }, // both banks of the small creek, limbs over the water
  'left-out-b': { x: 42, z: -112, radius: 22.5, seed: 1, first: 13 }, // no water on this site: where the meadow meets the wood
};
// What planGrove() asks for, from a site's bundle (js/world/site-bundle.js): the app's own ground and what no trunk may stand in.
// The trees the app models itself (a design can hang on them) stay where they are.
export async function groveGround(bundle, name = bundle.site) {
  const G = GROVES[name];
  if (!G) return null;
  const water = bundle.info.rasters.water ? await bundle.raster('water') : null,
    kind = await bundle.raster('ground'),
    { dx, dz } = bundle.info.frames.park_terrain_shift,
    B = bundle.bounds;
  const own = bundle.forest.crowns
    .filter((c) => c.app && Math.hypot(c.app.x - G.x, c.app.z - G.z) < G.radius + 12)
    .map((c) => c.app);
  return {
    seed: G.seed,
    first: G.first,
    radius: G.radius,
    at: { x: G.x, z: G.z },
    bounds: B,
    groundAt: bundle.parkHeight,
    blocked: (x, z, r) =>
      x < B.x0 + 2 ||
      x > B.x1 - 2 ||
      z < B.z0 + 2 ||
      z > B.z1 - 2 ||
      (water !== null && water.value(x - dx, z - dz) > -r) ||
      [4, 5, 7].includes(kind.at(x - dx, z - dz)) ||
      own.some((t) => Math.hypot(t.x - x, t.z - z) < r + 1.2),
  };
}
