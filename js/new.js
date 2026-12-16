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
export { colourGate, courseMarks } from './design/course-marks.js';
export * as MODES from './move/modes.js';
import './move/blade-mode.js'; // a way to move registers itself
export * as SQUIRREL from './move/squirrel-mode.js';
export { PlayHud } from './move/play-hud.js';
export * as TOGETHER from './net/together.js';
export { beginIntro, introDesign, introWanted, leaveIntro, replayIntro } from './ui/intro.js';
