// The shared state of Nature Studio, in one object. Every module imports this same `ctx`.
//
//   import { ctx } from './ctx.js';
//   ctx.design.components ...
//
// Rules: read fields when you need them (they are replaced when a site or a design is loaded, so do not keep a copy
// across frames or callbacks). State that only one module needs stays private in that module, not here.
// Materials are not here: js/render/materials.js hands them out by role.
export const ctx = {
  // ---- the page
  SHOT: false, // a picture or a test run: instant camera moves, the drawing buffer is kept, the loop stops by itself
  SELFTEST: false, // ?selftest=...: light ground cover, no questions asked
  RENDER: null, // ?render=overview,eye,...: the list of pictures to make (render mode), else null

  // ---- drawing (made once at start; draw a frame with stage.render(), js/render/stage.js)
  renderer: null,
  scene: null,
  camera: null,
  controls: null,
  sun: null,
  fill: null,
  skyDome: null,
  groundDetailTex: null,
  foliage: null, // js/foliage.js: grass, ferns, stones around the camera
  mover: null, // js/move.js: Move mode, the body you control

  // ---- the site (replaced by loadSite)
  site: null, // { list, name, title, park, sw, origin, trees: Map, hammocks, terrainH, groundAtWorld, extent, bounds }
  siteGroup: null, // everything below hangs in this group
  terrainMesh: null,
  cloudPts: null,
  treeGroup: null,
  hamGroup: null,
  compGroup: null,
  obsGroup: null,
  courseGroup: null,
  selGroup: null,
  hoverGroup: null,
  bundleReady: null, // a promise for the site's bundle (js/world/site-bundle.js); null with ?classic=1
  openForest: null, // async fn(site): stands the forest on a site (js/world/forest/index.js); null with ?classic=1
  forest: null, // the standing forest: { plan, trunks, group, setLeaves(on), ... }
  forestReady: null, // a promise for it (null when the site has no forest)
  imageryReady: null, // the aerial photo's promise (render mode waits for it)

  // ---- the design (js/design/)
  design: null, // the scene JSON (nature-studio/scene@1); after changing it call commit() (js/design/edits.js)
  bootDesign: null, // ?design=<path>: a saved design opened by link
  evals: new Map(), // component id → evaluation
  suggest: null, // last "Design it for me" result

  // ---- what the 3D view holds for the design
  pickables: [], // meshes the tap ray can hit
  courseGates: [], // gate meshes in running order

  // ---- what the person is doing
  mode: 'design', // 'design' | 'move'
  tab: 'tree', // the open panel tab
  view: { img: true, grass: true, cloud: true, ham: true }, // the top-bar layer buttons
  sel: { trees: [], comp: null, obs: null, course: null, build: null }, // build: a KonstruktJS structure (js/design/structures-edit.js)
  armed: null, // what the next tap places: a component type, 'obs:<kind>', 'course:<part>' or 'kon:<kind>:<preset>'
  pending: [], // trees tapped so far for the armed component
  pairPick: false, // the next tree tap picks a second tree
  moveMode: null, // { id, need, picked }: a component being moved to other trees
  obsMove: null, // id of the obstacle being moved
  buildMove: null, // id of the KonstruktJS structure being moved
  palCat: 'struct', // bottom dock category: 'struct' | 'obs' | 'course'
  previewRotOffset: 0, // R key rotates obstacle placement preview
  hoverInfo: { treeId: null, compId: null, groundElev: null, point: null },
  manualTicks: false, // the self-tests drive the body with fixed steps, so the loop leaves it alone
};
