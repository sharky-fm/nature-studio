// What only the new app loads: js/app.js imports this file unless ?classic=1, and puts every name below into NEW
// (js/ui/flags.js). Modules of the classic app use it as NEW.name after asking CLASSIC.value; modules that only the new
// app loads import each other directly.
export { eachTier, initQuality } from './render/quality.js';
export { initOverlay, setLayer } from './ui/overlay.js';
export { Label, markAt, pinAt } from './ui/label-atlas.js';
export { bodyCorners, floorEdge, groundRing, logEdge, rim, ropeMark } from './ui/marks.js';
export { progress, track } from './ui/loading.js';
export { closeOptions, refreshOptions, stopPlacing, toggleOptions } from './ui/options.js';
export { buildShell, drawHint, drawTray, foldIcon, panelDrawn, smallScreen, tidy } from './ui/shell.js';
export {
  brokenItemView,
  aboutView,
  courseView,
  designsView,
  ecoListView,
  itemView,
  noItemView,
  obstacleView,
  paramHtml,
  placeView,
  sceneView,
  scoreView,
  treeView,
  treeWords,
  whyView,
} from './ui/panels/views.js';
export { firstHelp } from './ui/first-help.js';
export { mergeParts } from './design/batch.js';
export { dress, swingRope } from './design/build.js';
export { obstacleLook, prepareBuild } from './world/props.js';
export {
  builtGroup,
  findStructure,
  hidePreview,
  moveStructure,
  parseBuildArm,
  placeStructure,
  previewStructure,
  rebuildStructures,
  renderBuildTab,
  selectStructure,
  structuresOf,
  turnHere,
} from './design/structures-edit.js'; // KonstruktJS structures (the Build menu)
export { isBuildDrawerOpen, kindName, syncBuildDrawer, toggleBuildDrawer } from './ui/build-drawer.js';
export { loadCatalogue, nameOfKind } from './konstrukt/recipe.js';
export { colourGate, courseMarks } from './design/course-marks.js';
export * as MODES from './move/modes.js';
import './move/blade-mode.js'; // a way to move registers itself
import './move/eagle-mode.js'; // playable golden eagle soaring mode (cdmx-eagle MIT)
import './move/tricks-ui.js'; // downhill breakdance-slide, aerial tricks, and skydive HUD/keys
import './move/devices/devices-page.js'; // controllers: an Xbox pad, a joystick, MIDI pads (the Maschine) as an instrument for dancing
import './move/tunnel-page.js'; // the wind tunnel, where there is one
import './move/circus-page.js'; // the circus at the foot of the ski hill, where there is one
import './move/zip-page.js'; // the trolley over him on a zip line
import './move/swim-page.js'; // swimming, where the water is deep enough
import './world/weather.js'; // the weather you choose (AllWeatherJS, MIT): fetched when it is not fair
import './world/wildlife.js'; // animals living round you (animaJS's wildlife, MIT): Off, Some, Lots; fetched when not Off
import './move/animal-mode.js'; // the horse and the big list of other animals (animaJS, MIT)
import './move/staff-mode.js'; // a wooden staff: vault on it, spin it, plant it and flip off it (js/move/staff.js)
import './ui/spawn-spots.js'; // site warp / spawn selector & built-in High Ropes Course loader
import './move/dig-mode.js'; // the dig site: a bulldozer and a backhoe, dirt to dig and pile (js/dig/, parts/digger)
export * as SQUIRREL from './move/squirrel-mode.js';
export { PlayHud } from './move/play-hud.js';
export * as TOGETHER from './net/together.js';
export { beginIntro, introDesign, introWanted, leaveIntro, replayIntro } from './ui/intro.js';
