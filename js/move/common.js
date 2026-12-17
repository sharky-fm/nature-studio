// What every part of Move mode shares: the numbers of the moves, the names of the states, and a few small
// functions (angles, rounding, the change of frame between three.js and the scene JSON). No DOM, no meshes.
import * as THREE from 'three';
import { LEGACY } from './tuning.js';
import { SUB_DT } from '../clock.js';

export { SUB_DT }; // the rules' step (s), two per tick

// A placed line or bridge is walked as a balance line (state 'line'), as it always was; Lantern House's own crossing
// (js/treehouse/roost.js, component 'roost-crossing') is a walkway with rails and is run on like a floor.
export const isBalanceSpan = (s) => s?.kind === 'span' && !s.net && s.compId !== 'roost-crossing';

export const G0 = 9.81;
export const MOVE = LEGACY.move; // today's numbers; the world uses the size of the body (bodyR, bodyH, crawlH). The rules read their profile's own: js/move/tuning.js
export const STATES = [
  'ground',
  'air',
  'climb',
  'swing',
  'line',
  'vault',
  'mantle',
  'roll',
  'crawl',
  'balance',
  'stun',
  'slide',
  'web',
  'limb',
  'skin',
  'blade',
  'break',
  'bdslide',
  'skydive',
  'chute',
  'zip',
  'swim',
  'staff', // on a planted staff: js/move/staff.js
]; // index = the state code stored in a run frame
export const CRAWLY = new Set(['crawl', 'slide']),
  FOOTED = new Set(['ground', 'line', 'balance', 'crawl', 'slide']),
  SCRIPTED = new Set(['vault', 'mantle', 'roll', 'stun']);
export const GRAVITY_PRESETS = [
  ['Moon', 0.17],
  ['Mars', 0.38],
  ['Earth', 1],
  ['Heavy', 2],
];
export const RUN_HZ = 15,
  RUN_MAX_S = 180,
  RUNS_MAX = 12;
export const SIM_DT = 1 / 240; // the rope swing's step (s)

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const hsp = (v) => Math.hypot(v.x, v.z); // horizontal speed
export const r2 = (v) => Math.round(v * 100) / 100;
export function turnTo(a, b, k) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * Math.min(1, k);
}
export const ahead = (yaw) => new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)); // the way a body with this yaw faces
export const wishDir = (w, yaw) => (w.mag > 0.2 ? w.v.clone().normalize() : ahead(yaw)); // where the stick points, or else where the body faces

// three (X east, Y up, Z south) ↔ data (x east, y north, z up) — Tree Finder's local frame
export const toData = (v) => [r2(v.x), r2(-v.z), r2(v.y)];
export const fromData = (a, i = 0) => new THREE.Vector3(a[i], a[i + 2], -a[i + 1]);
// body yaw (three: forward = (sin yaw, 0, cos yaw)) ↔ compass bearing (deg clockwise from grid north)
export const yawToBearing = (yaw) => {
  let b = (Math.atan2(Math.sin(yaw), -Math.cos(yaw)) * 180) / Math.PI;
  return Math.round((b + 360) % 360);
};
export const bearingToYaw = (b) => {
  const r = (b * Math.PI) / 180;
  return Math.atan2(Math.sin(r), -Math.cos(r));
};
