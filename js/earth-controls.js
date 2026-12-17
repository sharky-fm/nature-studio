// Google Earth-style 3D landscape navigation for Nature Studio.
//
// Design mode ('earth'):
//   - Left-drag / 1-finger drag: grab the terrain 1:1 and pan smoothly with inertia
//   - Right-drag / Middle-drag / Shift+Left-drag / Ctrl+Left-drag: orbit & tilt around the grabbed point
//   - Mouse wheel / trackpad pinch: smooth zoom toward the cursor (terrain/tree under mouse)
//   - Double-click on terrain: smoothly fly closer to that point (Alt+dblclick or right-dblclick zooms out)
//   - Two-finger touch: pinch to zoom, twist to rotate heading, vertical drag to tilt
//   - Keyboard: WASD / Arrows to glide (Shift faster), Q/E rotate, T/G tilt, +/- zoom, N north-up, Space 2D/3D
//   - Terrain collision: camera never clips under the LiDAR ground, and target tracks terrain elevation
//
// Move mode ('orbit'):
//   - Left-drag / 1-finger drag / right-drag: orbit around the character
//   - Wheel / pinch: zoom in/out around the character
//   - Terrain collision still keeps the follow camera above hills!
//
// Drop-in compatible with OrbitControls surface used by app.js & move.js:
//   .target, .enabled, .update(dt), .addEventListener('start'|'change'|'end', fn)

import * as THREE from 'three';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const UP = new THREE.Vector3(0, 1, 0);

const _ray = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _hit = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

function shortestAngle(a, b) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

export class EarthControls {
  constructor(camera, domElement) {
    this.object = camera;
    this.domElement = domElement;
    this.target = new THREE.Vector3();
    this.enabled = true;

    this.navMode = 'earth'; // 'earth' (Design) | 'orbit' (Move)
    this.toolMode = 'pan'; // 'pan' (Google Earth default) | 'orbit' (left-drag orbits)
    this.minDistance = 2.2;
    this.maxDistance = 1200;
    this.minPolarAngle = 0.002; // ~0.1 deg (straight-down 2D map)
    this.maxPolarAngle = 84 * DEG; // ~84 deg (eye-level horizon)
    this.minGroundClearance = 1.25;
    this.rotateSpeed = 0.0052;
    this.zoomSpeed = 0.00125;
    this.inertiaDecay = 7.5;
    // In orbit (Move) mode, what the hand turned and zoomed since the follow camera last asked (js/move/follow.js byHand): a = azimuth,
    // e = elevation (rad), k = distance factor, n = how many. What was meant, before the lens was kept out of the ground
    this.turned = { a: 0, e: 0, k: 1, n: 0 };
    this.instantMode = false; // true in headless selftest/render for instant framing

    this._groundFn = null;
    this._bounds = null;
    this._terrainMesh = null;
    this._pickTargetsFn = null;
    this._canDblClickFn = null;
    this._keyEnabledFn = null;
    this._listeners = new Map();

    // Drag / gesture state
    this._pointers = new Map(); // pointerId -> { x, y, startX, startY, button }
    this._mode = 'none'; // 'none' | 'pan' | 'orbit' | 'touch2'
    this._grabPoint = new THREE.Vector3();
    this._grabPlaneY = 0;
    this._orbitPivot = null; // optional world-space pivot for cursor-anchored orbit (zero jump!)
    this._lastX = 0;
    this._lastY = 0;
    this._dragDist = 0;
    this._lastGestureWasDrag = false;
    this._lastGestureEndT = 0;
    this._multiTouched = false;

    // Two-finger touch state
    this._t2Dist = 0;
    this._t2Angle = 0;
    this._t2Mid = { x: 0, y: 0 };
    this._t2TwistActive = false;
    this._t2TiltActive = false;

    // Inertia & smooth velocities
    this._panVel = new THREE.Vector3();
    this._thetaVel = 0;
    this._phiVel = 0;
    this._zoomVel = 0;
    this._zoomAnchor = null;

    // Fly-to animation
    this._fly = null;
    this._savedTilt = 52 * DEG;

    // Keyboard navigation (Design mode)
    this._keys = new Set();
    this._lastTime = performance.now();

    this._bind();
  }

  // ---- configuration
  setNavMode(m) {
    this.navMode = m === 'orbit' ? 'orbit' : 'earth';
    this.maxPolarAngle = (this.navMode === 'orbit' ? 175 : 84) * DEG; // in Move the view may look up at the sky: the lens below the point it looks at
    this.stopMotion();
    this._updateCursor();
  }
  setToolMode(m) {
    this.toolMode = m === 'orbit' ? 'orbit' : 'pan';
    this._updateCursor();
  }
  setGroundFn(fn) {
    this._groundFn = fn;
  }
  setBounds(bounds) {
    this._bounds = bounds;
    if (bounds) {
      const span = Math.hypot(bounds.x1 - bounds.x0, bounds.z1 - bounds.z0);
      this.maxDistance = Math.max(400, span * 2.2);
    }
  }
  setTerrainMesh(mesh) {
    this._terrainMesh = mesh;
  }
  setPickTargets(fn) {
    this._pickTargetsFn = fn;
  }
  setCanDblClick(fn) {
    this._canDblClickFn = fn;
  }
  setKeyEnabled(fn) {
    this._keyEnabledFn = fn;
  }

  // ---- events (OrbitControls-compatible)
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn);
  }
  _emit(type) {
    const s = this._listeners.get(type);
    if (s) for (const fn of s) fn({ type, target: this });
  }

  // ---- helpers
  wasDrag() {
    return this._lastGestureWasDrag || (performance.now() - this._lastGestureEndT < 120 && this._multiTouched);
  }
  stopMotion() {
    this._panVel.set(0, 0, 0);
    this._thetaVel = 0;
    this._phiVel = 0;
    this._zoomVel = 0;
    this._zoomAnchor = null;
    this._fly = null;
  }
  _groundAt(x, z) {
    if (!this._groundFn) return this.target.y;
    const y = this._groundFn(x, z);
    return Number.isFinite(y) ? y : this.target.y;
  }
  _spherical() {
    const off = _v1.copy(this.object.position).sub(this.target);
    const dist = Math.max(0.01, off.length());
    const phi = Math.acos(clamp(off.y / dist, -1, 1));
    const theta = Math.atan2(off.x, off.z);
    return { dist, phi, theta };
  }
  _setFromSpherical(dist, phi, theta) {
    dist = clamp(dist, this.minDistance, this.maxDistance);
    phi = clamp(phi, this.minPolarAngle, this.maxPolarAngle);
    const sp = Math.sin(phi);
    this.object.position.set(
      this.target.x + dist * sp * Math.sin(theta),
      this.target.y + dist * Math.cos(phi),
      this.target.z + dist * sp * Math.cos(theta),
    );
    this._clampCameraAboveGround();
    this.object.lookAt(this.target);
  }
  _clampTargetBounds() {
    const B = this._bounds;
    if (!B || this.navMode !== 'earth') return;
    const pad = 45;
    const nx = clamp(this.target.x, B.x0 - pad, B.x1 + pad);
    const nz = clamp(this.target.z, B.z0 - pad, B.z1 + pad);
    if (nx !== this.target.x || nz !== this.target.z) {
      this.object.position.x += nx - this.target.x;
      this.object.position.z += nz - this.target.z;
      this.target.x = nx;
      this.target.z = nz;
    }
  }
  _clampCameraAboveGround() {
    if (!this._groundFn) return;
    const clearance = this.navMode === 'orbit' ? 0.75 : this.minGroundClearance;
    const gy = this._groundAt(this.object.position.x, this.object.position.z);
    if (this.object.position.y < gy + clearance) {
      this.object.position.y = gy + clearance;
    }
  }
  _updateCursor() {
    const el = this.domElement;
    if (!el) return;
    if (this._mode === 'pan') el.style.cursor = 'grabbing';
    else if (this._mode === 'orbit') el.style.cursor = 'move';
    else if (this.navMode === 'earth' && this.toolMode === 'pan') el.style.cursor = 'grab';
    else el.style.cursor = 'default';
  }

  // ---- telemetry for Compass / HUD / Scale bar
  getHeading() {
    const { theta } = this._spherical();
    return (((-theta * RAD) % 360) + 360) % 360;
  }
  getTilt() {
    const { phi } = this._spherical();
    return phi * RAD;
  }
  getDistance() {
    return this.object.position.distanceTo(this.target);
  }
  getMetersPerPixel() {
    const d = this.getDistance();
    const h = Math.max(1, this.domElement.clientHeight || window.innerHeight);
    const fov = (this.object.fov || 55) * DEG;
    return (2 * d * Math.tan(fov / 2)) / h;
  }

  // ---- raycasting helpers
  _setRay(clientX, clientY) {
    const r = this.domElement.getBoundingClientRect();
    _ndc.set(((clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -((clientY - r.top) / Math.max(1, r.height)) * 2 + 1);
    _ray.setFromCamera(_ndc, this.object);
    return _ray;
  }
  _raycastWorld(clientX, clientY, { includeObjects = false, fallbackY = null } = {}) {
    this._setRay(clientX, clientY);
    if (includeObjects && this._pickTargetsFn) {
      const objs = this._pickTargetsFn();
      if (objs && objs.length) {
        const hits = _ray.intersectObjects(objs, true).filter((h) => !h.object.isSprite && h.object.visible !== false);
        if (hits.length) return { point: hits[0].point.clone(), distance: hits[0].distance, fromTerrain: false };
      }
    }
    if (this._terrainMesh) {
      const th = _ray.intersectObject(this._terrainMesh, false);
      if (th.length) return { point: th[0].point.clone(), distance: th[0].distance, fromTerrain: true };
    }
    const py = fallbackY != null ? fallbackY : this.target.y;
    _plane.set(UP, -py);
    if (_ray.ray.direction.y < -0.04 && _ray.ray.intersectPlane(_plane, _hit)) {
      const dist = _hit.distanceTo(this.object.position);
      if (dist < this.maxDistance * 4) return { point: _hit.clone(), distance: dist, fromTerrain: false };
    }
    return null;
  }
  _intersectHorizontal(clientX, clientY, y) {
    this._setRay(clientX, clientY);
    if (_ray.ray.direction.y >= -0.07) return null; // grazing horizon: use fallback pan
    _plane.set(UP, -y);
    return _ray.ray.intersectPlane(_plane, _hit) ? _hit.clone() : null;
  }

  // ---- high-level Google Earth actions
  flyTo({ target, position, heading, tilt, distance, duration = 0.52, instant = false } = {}) {
    const cur = this._spherical();
    const toTarget = target ? target.clone() : this.target.clone();
    let toDist = distance != null ? clamp(distance, this.minDistance, this.maxDistance) : cur.dist;
    let toPhi = tilt != null ? clamp(tilt * DEG, this.minPolarAngle, this.maxPolarAngle) : cur.phi;
    let toTheta = heading != null ? -heading * DEG : cur.theta;

    if (position) {
      const off = _v1.copy(position).sub(toTarget);
      toDist = clamp(off.length(), this.minDistance, this.maxDistance);
      toPhi = clamp(
        Math.acos(clamp(off.y / Math.max(0.01, off.length()), -1, 1)),
        this.minPolarAngle,
        this.maxPolarAngle,
      );
      toTheta = Math.atan2(off.x, off.z);
    }

    this.stopMotion();
    if (instant || this.instantMode || duration <= 0) {
      this.target.copy(toTarget);
      this._setFromSpherical(toDist, toPhi, toTheta);
      this._emit('change');
      return;
    }

    this._fly = {
      t: 0,
      dur: duration,
      fromTarget: this.target.clone(),
      toTarget,
      fromDist: cur.dist,
      toDist,
      fromPhi: cur.phi,
      toPhi,
      fromTheta: cur.theta,
      dTheta: shortestAngle(cur.theta, toTheta),
    };
  }

  resetNorth(instant = false) {
    this.flyTo({ heading: 0, duration: 0.45, instant });
  }
  toggle2D3D(instant = false) {
    const curTilt = this.getTilt();
    if (curTilt < 16) {
      this.flyTo({ tilt: clamp(this._savedTilt * RAD, 38, 68), duration: 0.5, instant });
    } else {
      this._savedTilt = clamp(curTilt * DEG, 38 * DEG, 68 * DEG);
      this.flyTo({ tilt: 0.2, duration: 0.5, instant });
    }
  }
  zoomStep(factor, instant = false) {
    const { dist } = this._spherical();
    this.flyTo({ distance: clamp(dist * factor, this.minDistance, this.maxDistance), duration: 0.28, instant });
  }
  tiltStep(deltaDeg, instant = false) {
    const cur = this.getTilt();
    this.flyTo({ tilt: clamp(cur + deltaDeg, 0.2, 83), duration: 0.25, instant });
  }

  // ---- core pan / orbit / zoom primitives
  _panScreenFallback(dxPx, dyPx) {
    const dist = this.getDistance();
    const mpp = this.getMetersPerPixel();
    const fwd = _v1.copy(this.target).sub(this.object.position).setY(0);
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const right = _v2.set(-fwd.z, 0, fwd.x);
    const scale = clamp(mpp * 1.15, 0.005, dist * 0.015);
    const move = new THREE.Vector3().addScaledVector(right, -dxPx * scale).addScaledVector(fwd, dyPx * scale);
    return move;
  }

  _applyPanDelta(dx, dz, trackTerrain = true) {
    const dist = this.getDistance();
    const maxStep = Math.max(8, dist * 0.6);
    const len = Math.hypot(dx, dz);
    if (len > maxStep) {
      const k = maxStep / len;
      dx *= k;
      dz *= k;
    }
    this.target.x += dx;
    this.target.z += dz;
    this.object.position.x += dx;
    this.object.position.z += dz;
    this._clampTargetBounds();
    if (trackTerrain && this._groundFn && this.navMode === 'earth') {
      const gy = this._groundAt(this.target.x, this.target.z);
      const dy = (gy - this.target.y) * 0.35;
      this.target.y += dy;
      this.object.position.y += dy;
    }
    this._clampCameraAboveGround();
    this.object.lookAt(this.target);
    this._emit('change');
  }

  _applyOrbitDelta(dTheta, dPhi, pivot = null) {
    if (this.navMode === 'orbit') {
      const H = this.turned;
      H.a += dTheta;
      H.e -= dPhi;
      H.n++;
    }
    if (pivot && this.navMode === 'earth') {
      // Rotate both camera and target around the exact world point grabbed (zero jump!)
      const relCam = _v1.copy(this.object.position).sub(pivot);
      const relTgt = _v2.copy(this.target).sub(pivot);
      // 1) Azimuth (around world UP)
      if (dTheta) {
        relCam.applyAxisAngle(UP, dTheta);
        relTgt.applyAxisAngle(UP, dTheta);
      }
      // 2) Polar / Tilt (around camera horizontal right axis, clamped cleanly)
      if (dPhi) {
        const curDist = Math.max(0.01, relCam.length());
        const curPhi = Math.acos(clamp(relCam.y / curDist, -1, 1));
        const nextPhi = clamp(curPhi + dPhi, this.minPolarAngle, this.maxPolarAngle);
        const actualDPhi = nextPhi - curPhi;
        if (Math.abs(actualDPhi) > 1e-6) {
          const right = new THREE.Vector3().crossVectors(UP, relCam);
          if (right.lengthSq() > 1e-6) {
            right.normalize();
            relCam.applyAxisAngle(right, actualDPhi);
            relTgt.applyAxisAngle(right, actualDPhi);
          }
        }
      }
      this.object.position.copy(pivot).add(relCam);
      this.target.copy(pivot).add(relTgt);
      this._clampTargetBounds();
      this._clampCameraAboveGround();
      this.object.lookAt(this.target);
      this._emit('change');
      return;
    }
    const { dist, phi, theta } = this._spherical();
    this._setFromSpherical(dist, phi + dPhi, theta + dTheta);
    this._emit('change');
  }

  _applyZoom(scale, anchor = null) {
    if (this.navMode === 'orbit') {
      this.turned.k *= scale;
      this.turned.n++;
    }
    const oldDist = this.getDistance();
    const newDist = clamp(oldDist * scale, this.minDistance, this.maxDistance);
    const actualScale = newDist / Math.max(0.01, oldDist);
    if (Math.abs(actualScale - 1) < 1e-6) return;

    if (anchor && this.navMode === 'earth') {
      // Google Earth zoom-to-cursor: shift both camera and target toward the cursor anchor
      const a = anchor;
      const dx = a.x - this.target.x;
      const dz = a.z - this.target.z;
      const maxShift = oldDist * 3.5;
      const dLen = Math.hypot(dx, dz);
      const frac = 1 - actualScale;
      if (dLen < maxShift) {
        this.object.position.x = a.x + (this.object.position.x - a.x) * actualScale;
        this.object.position.y = a.y + (this.object.position.y - a.y) * actualScale;
        this.object.position.z = a.z + (this.object.position.z - a.z) * actualScale;
        this.target.x += dx * frac;
        this.target.z += dz * frac;
        if (this._groundFn) {
          const gy = this._groundAt(this.target.x, this.target.z);
          this.target.y += (gy - this.target.y) * clamp(Math.abs(frac) * 1.5, 0.15, 0.65);
        } else {
          this.target.y += (a.y - this.target.y) * frac;
        }
        this._clampTargetBounds();
        // Enforce distance bounds cleanly after anchor shift
        const { dist, phi, theta } = this._spherical();
        this._setFromSpherical(dist, phi, theta);
        this._emit('change');
        return;
      }
    }

    const { phi, theta } = this._spherical();
    this._setFromSpherical(newDist, phi, theta);
    this._emit('change');
  }

  // ---- DOM listeners
  _bind() {
    const el = this.domElement;
    el.style.touchAction = 'none';
    this._updateCursor();

    this._onContextMenu = (e) => {
      e.preventDefault();
    };
    this._onPointerDown = (e) => {
      if (!this.enabled) return;
      this.stopMotion();
      this._pointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        button: e.button,
      });
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
      this._lastGestureWasDrag = false;

      if (this._pointers.size === 2) {
        this._multiTouched = true;
        this._startTouch2();
        this._emit('start');
        return;
      }
      if (this._pointers.size > 2) return;

      this._multiTouched = false;
      this._dragDist = 0;
      this._lastX = e.clientX;
      this._lastY = e.clientY;

      // Choose pan vs orbit (Google Earth mapping)
      let wantOrbit = false;
      if (this.navMode === 'orbit') {
        wantOrbit = true;
      } else {
        const rightOrMid = e.button === 2 || e.button === 1;
        const modKey = e.shiftKey || e.ctrlKey || e.metaKey || e.altKey;
        wantOrbit = rightOrMid || modKey || (e.button === 0 && this.toolMode === 'orbit');
      }

      if (wantOrbit) {
        this._mode = 'orbit';
        this._orbitPivot = null;
        // Google Earth feel: Right/Middle/Shift-drag pivots around the grabbed terrain/tree point without jumping!
        if (this.navMode === 'earth') {
          const hit = this._raycastWorld(e.clientX, e.clientY, { includeObjects: true });
          const curDist = this.getDistance();
          if (hit && hit.distance < curDist * 2.8 && hit.distance > 1.5) {
            this._orbitPivot = hit.point.clone();
          }
        }
      } else if (e.button === 0) {
        this._mode = 'pan';
        const hit = this._raycastWorld(e.clientX, e.clientY, { includeObjects: false });
        if (hit) {
          this._grabPoint.copy(hit.point);
          this._grabPlaneY = hit.point.y;
        } else {
          this._grabPoint.copy(this.target);
          this._grabPlaneY = this.target.y;
        }
      }
      this._updateCursor();
      this._emit('start');
    };

    this._onPointerMove = (e) => {
      if (!this.enabled || !this._pointers.has(e.pointerId)) return;
      const p = this._pointers.get(e.pointerId);
      const dxPx = e.clientX - this._lastX;
      const dyPx = e.clientY - this._lastY;
      p.x = e.clientX;
      p.y = e.clientY;

      if (this._pointers.size === 2 && this._mode === 'touch2') {
        this._moveTouch2();
        return;
      }
      if (this._pointers.size !== 1) return;

      this._dragDist += Math.hypot(dxPx, dyPx);
      if (this._dragDist > 5) this._lastGestureWasDrag = true;

      if (this._mode === 'pan') {
        const nowHit = this._intersectHorizontal(e.clientX, e.clientY, this._grabPlaneY);
        let mdx, mdz;
        if (nowHit) {
          mdx = this._grabPoint.x - nowHit.x;
          mdz = this._grabPoint.z - nowHit.z;
          // Sanity check against horizon blowup
          const stepLim = Math.max(5, this.getDistance() * 0.45);
          if (Math.hypot(mdx, mdz) > stepLim) {
            const fb = this._panScreenFallback(dxPx, dyPx);
            mdx = fb.x;
            mdz = fb.z;
          }
        } else {
          const fb = this._panScreenFallback(dxPx, dyPx);
          mdx = fb.x;
          mdz = fb.z;
        }
        this._applyPanDelta(mdx, mdz, true);
        // Track velocity for silky Google Earth flick-pan inertia
        this._panVel.x = this._panVel.x * 0.55 + mdx * 60 * 0.45;
        this._panVel.z = this._panVel.z * 0.55 + mdz * 60 * 0.45;
      } else if (this._mode === 'orbit') {
        const dTheta = -dxPx * this.rotateSpeed;
        const dPhi = -dyPx * this.rotateSpeed;
        this._applyOrbitDelta(dTheta, dPhi, this._orbitPivot);
        this._thetaVel = this._thetaVel * 0.5 + dTheta * 60 * 0.5;
        this._phiVel = this._phiVel * 0.5 + dPhi * 60 * 0.5;
      }

      this._lastX = e.clientX;
      this._lastY = e.clientY;
    };

    this._onPointerUp = (e) => {
      if (!this._pointers.has(e.pointerId)) return;
      this._pointers.delete(e.pointerId);
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {}

      if (this._pointers.size === 1) {
        // One finger left after 2-finger gesture: seamlessly transition without jumping
        const rem = [...this._pointers.values()][0];
        this._lastX = rem.x;
        this._lastY = rem.y;
        this._mode = 'none';
        this._lastGestureWasDrag = true;
      } else if (this._pointers.size === 0) {
        if (this._dragDist <= 5 && !this._multiTouched) {
          this._panVel.set(0, 0, 0);
          this._thetaVel = 0;
          this._phiVel = 0;
        }
        this._mode = 'none';
        this._lastGestureEndT = performance.now();
        this._updateCursor();
        this._emit('end');
      }
    };

    this._onWheel = (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this._fly = null;
      this._emit('start');
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 24;
      else if (e.deltaMode === 2) dy *= 400;
      dy = clamp(dy, -220, 220);

      // Ctrl+wheel on trackpad pinch-to-zoom is sharper
      const mult = e.ctrlKey ? 2.2 : 1.0;
      const scale = Math.exp(dy * this.zoomSpeed * mult);

      let anchor = null;
      if (this.navMode === 'earth') {
        const hit = this._raycastWorld(e.clientX, e.clientY, { includeObjects: true });
        if (hit) anchor = hit.point;
      }
      this._applyZoom(scale, anchor);
      this._emit('end');
    };

    this._onDblClick = (e) => {
      if (!this.enabled || this.navMode !== 'earth') return;
      if (this._canDblClickFn && !this._canDblClickFn(e)) return;
      const hit = this._raycastWorld(e.clientX, e.clientY, { includeObjects: false });
      if (!hit) return;
      const curDist = this.getDistance();
      const zoomOut = e.altKey || e.shiftKey;
      const nextDist = zoomOut
        ? clamp(curDist * 2.0, this.minDistance, this.maxDistance)
        : clamp(curDist * 0.45, 9, this.maxDistance);
      this.flyTo({ target: hit.point, distance: nextDist, duration: 0.55 });
    };

    this._onKeyDown = (e) => {
      if (!this.enabled || this.navMode !== 'earth') return;
      if (/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (this._keyEnabledFn && !this._keyEnabledFn()) return;
      const k = e.key.toLowerCase();
      if (
        [
          'w',
          'a',
          's',
          'd',
          'q',
          'e',
          't',
          'g',
          'arrowup',
          'arrowdown',
          'arrowleft',
          'arrowright',
          'shift',
          '+',
          '=',
          '-',
          '_',
        ].includes(k)
      ) {
        this._keys.add(k);
        this._fly = null;
      } else if (k === 'n' && !e.repeat) {
        this.resetNorth();
      } else if (k === ' ' && !e.repeat && e.target === document.body) {
        e.preventDefault();
        this.toggle2D3D();
      }
    };
    this._onKeyUp = (e) => {
      this._keys.delete(e.key.toLowerCase());
    };
    this._onBlur = () => {
      this._keys.clear();
      this._pointers.clear();
      this._mode = 'none';
    };

    el.addEventListener('contextmenu', this._onContextMenu);
    el.addEventListener('pointerdown', this._onPointerDown);
    el.addEventListener('pointermove', this._onPointerMove);
    el.addEventListener('pointerup', this._onPointerUp);
    el.addEventListener('pointercancel', this._onPointerUp);
    el.addEventListener('wheel', this._onWheel, { passive: false });
    el.addEventListener('dblclick', this._onDblClick);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
  }

  _startTouch2() {
    const [a, b] = [...this._pointers.values()];
    this._mode = 'touch2';
    this._t2Dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
    this._t2Angle = Math.atan2(b.y - a.y, b.x - a.x);
    this._t2Mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    this._t2TwistActive = false;
    this._t2TiltActive = false;
    this._panVel.set(0, 0, 0);
  }

  _moveTouch2() {
    const [a, b] = [...this._pointers.values()];
    const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };

    const ratio = this._t2Dist / dist;
    const dAng = shortestAngle(this._t2Angle, angle);
    const dMidX = mid.x - this._t2Mid.x;
    const dMidY = mid.y - this._t2Mid.y;

    // 1) Pinch to zoom toward midpoint
    if (Math.abs(ratio - 1) > 0.002) {
      const hit = this.navMode === 'earth' ? this._raycastWorld(mid.x, mid.y) : null;
      this._applyZoom(clamp(ratio, 0.75, 1.35), hit?.point || null);
    }

    if (this.navMode === 'earth') {
      // 2) Two-finger twist rotates heading (Google Earth mobile!)
      if (Math.abs(dAng) > 0.006) this._t2TwistActive = true;
      if (this._t2TwistActive && Math.abs(dAng) < 0.6) {
        this._applyOrbitDelta(dAng * 1.05, 0);
      }
      // 3) Two-finger vertical drag tilts pitch (Google Maps / Earth 2-finger tilt!)
      const pinchingHard = Math.abs(ratio - 1) > 0.035;
      if (!pinchingHard && Math.abs(dMidY) > Math.abs(dMidX) * 1.15 && Math.abs(dMidY) > 1.2) {
        this._applyOrbitDelta(0, -dMidY * 0.0065);
      } else if (Math.hypot(dMidX, dMidY) > 0.5) {
        const fb = this._panScreenFallback(dMidX, dMidY);
        this._applyPanDelta(fb.x, fb.z, true);
      }
    }

    this._t2Dist = dist;
    this._t2Angle = angle;
    this._t2Mid = mid;
  }

  // ---- per-frame update
  update(dtArg) {
    const now = performance.now();
    const dt = dtArg != null ? clamp(dtArg, 0.001, 0.1) : clamp((now - this._lastTime) / 1000, 0.001, 0.1);
    this._lastTime = now;

    // 1) Smooth fly-to animation
    if (this._fly) {
      const F = this._fly;
      F.t += dt;
      const u = clamp(F.t / F.dur, 0, 1);
      // Smooth cubic ease-in-out
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      this.target.lerpVectors(F.fromTarget, F.toTarget, e);
      // Logarithmic distance interpolation feels much smoother like Google Earth!
      const dist = F.fromDist * Math.pow(F.toDist / Math.max(0.01, F.fromDist), e);
      const phi = F.fromPhi + (F.toPhi - F.fromPhi) * e;
      const theta = F.fromTheta + F.dTheta * e;
      this._setFromSpherical(dist, phi, theta);
      this._emit('change');
      if (u >= 1) this._fly = null;
      return;
    }

    // 2) Keyboard exploration in Design mode
    if (this.enabled && this.navMode === 'earth' && this._keys.size) {
      const k = this._keys;
      const fast = k.has('shift') ? 2.2 : 1;
      const fwdIn = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
      const strIn = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
      if (fwdIn || strIn) {
        const speed = clamp(this.getDistance() * 0.72, 6, 110) * fast;
        const fwd = _v1.copy(this.target).sub(this.object.position).setY(0);
        if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
        fwd.normalize();
        const right = _v2.set(-fwd.z, 0, fwd.x);
        const mx = (fwd.x * fwdIn + right.x * strIn) * speed * dt;
        const mz = (fwd.z * fwdIn + right.z * strIn) * speed * dt;
        this._applyPanDelta(mx, mz, true);
      }
      const rotIn = (k.has('e') ? 1 : 0) - (k.has('q') ? 1 : 0);
      const tiltIn = (k.has('g') ? 1 : 0) - (k.has('t') ? 1 : 0);
      if (rotIn || tiltIn) {
        this._applyOrbitDelta(rotIn * 1.45 * dt, tiltIn * 1.1 * dt);
      }
      const zoomIn = (k.has('+') || k.has('=') ? -1 : 0) + (k.has('-') || k.has('_') ? 1 : 0);
      if (zoomIn) {
        this._applyZoom(Math.exp(zoomIn * 1.35 * dt));
      }
    }

    // 3) Smooth inertia after releasing drag
    if (this._mode === 'none' && this.enabled) {
      const decay = Math.exp(-this.inertiaDecay * dt);
      if (this._panVel.lengthSq() > 0.002) {
        this._applyPanDelta(this._panVel.x * dt, this._panVel.z * dt, true);
        this._panVel.multiplyScalar(decay);
      } else {
        this._panVel.set(0, 0, 0);
      }
      if (Math.abs(this._thetaVel) > 0.0008 || Math.abs(this._phiVel) > 0.0008) {
        this._applyOrbitDelta(this._thetaVel * dt, this._phiVel * dt, this._orbitPivot);
        this._thetaVel *= decay;
        this._phiVel *= decay;
      } else {
        this._thetaVel = 0;
        this._phiVel = 0;
      }
    }

    // 4) Always keep camera looking cleanly at target & above terrain
    this._clampCameraAboveGround();
    this.object.lookAt(this.target);
  }
}
